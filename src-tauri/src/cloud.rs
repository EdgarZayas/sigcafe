use crate::{
    storage::{self, now},
    store,
};
use anyhow::{ensure, Result};
use redb::Database;
use reqwest::blocking::Client;
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader},
    path::PathBuf,
    thread,
    time::Duration,
};
use uuid::Uuid;

pub fn is_configured() -> bool {
    ["SIGCAFE_API", "SIGCAFE_BOX_TOKEN"].iter().all(|key| {
        std::env::var(key).is_ok_and(|value| !value.trim().is_empty())
    })
}

pub fn initialize(db: &Database) -> Result<bool> {
    let local = storage::read(db)?;
    let pristine = local.users.is_empty()
        && local.queue.is_empty()
        && local.operations.sales.is_empty()
        && local.operations.lines.is_empty()
        && local.operations.shifts.is_empty()
        && local.operations.movements.is_empty()
        && local.operations.withdrawals.is_empty()
        && local.operations.refunds.is_empty();
    if !pristine || !is_configured() {
        return Ok(false);
    }
    let (endpoint, token, client) = connection()?;
    let version = fetch_version(&client, &endpoint, &token)?;
    if version["exists"] != true || version["ready"] != true {
        return Ok(false);
    }
    let snapshot = fetch_snapshot(&client, &endpoint, &token)?
        .ok_or_else(|| anyhow::anyhow!("La copia central no está disponible"))?;
    let box_id = version["box"].as_str()
        .ok_or_else(|| anyhow::anyhow!("La caja no está autorizada"))?;
    ensure!(snapshot["box"] == box_id, "La credencial apunta a otra caja");
    apply_cloud_inner(db, &snapshot, true)?;
    Ok(true)
}

pub fn provision_admin(args: &Value) -> Result<String> {
    let name = store::field(args, "name")?;
    let password = store::field(args, "password")?;
    let (endpoint, token, client) = connection()?;
    let response = client
        .post(endpoint.join("/api/auth/bootstrap")?)
        .bearer_auth(token)
        .json(&json!({"name":name,"password":password}))
        .send()?;
    if !response.status().is_success() {
        let status = response.status();
        let body: Value = response.json().unwrap_or(Value::Null);
        anyhow::bail!(body["error"].as_str().map(str::to_owned)
            .unwrap_or_else(|| format!("No se pudo activar la caja ({status})")));
    }
    let result: Value = response.json()?;
    ensure!(
        result["role"] == "Administrador"
            && result["user"].as_str() == Some(name)
            && result["box"].as_str().is_some_and(|box_id| !box_id.is_empty()),
        "Respuesta de activación inválida"
    );
    Ok(result["box"].as_str().unwrap().to_owned())
}

pub fn desktop_has_users() -> Result<bool> {
    let (endpoint, token, client) = connection()?;
    let response = client
        .get(endpoint.join("/api/auth/desktop-status")?)
        .bearer_auth(token)
        .send()?;
    if !response.status().is_success() {
        let status = response.status();
        let body: Value = response.json().unwrap_or(Value::Null);
        anyhow::bail!(body["error"].as_str().map(str::to_owned)
            .unwrap_or_else(|| format!("No se pudo verificar la caja ({status})")));
    }
    let result: Value = response.json()?;
    ensure!(result["box"].as_str().is_some_and(|box_id| !box_id.is_empty()), "Caja no autorizada");
    result["hasUsers"].as_bool()
        .ok_or_else(|| anyhow::anyhow!("Estado de cuentas inválido"))
}

pub fn verify_desktop_user(args: &Value) -> Result<Option<(String, String, String)>> {
    let name = store::field(args, "name")?;
    let password = store::field(args, "password")?;
    let (endpoint, token, client) = connection()?;
    let response = client
        .post(endpoint.join("/api/auth/desktop-login")?)
        .bearer_auth(token)
        .json(&json!({"name":name,"password":password}))
        .send()?;
    if response.status() == reqwest::StatusCode::UNAUTHORIZED {
        return Ok(None);
    }
    if !response.status().is_success() {
        let status = response.status();
        let body: Value = response.json().unwrap_or(Value::Null);
        anyhow::bail!(body["error"].as_str().map(str::to_owned)
            .unwrap_or_else(|| format!("No se pudo validar el usuario ({status})")));
    }
    let result: Value = response.json()?;
    let box_id = result["box"].as_str().filter(|value| !value.is_empty())
        .ok_or_else(|| anyhow::anyhow!("Caja inválida en la respuesta"))?.to_owned();
    let user = result["user"].as_str().filter(|value| !value.is_empty())
        .ok_or_else(|| anyhow::anyhow!("Usuario inválido en la respuesta"))?.to_owned();
    let role = result["role"].as_str().filter(|value| ["Cajero", "Encargado", "Administrador"].contains(value))
        .ok_or_else(|| anyhow::anyhow!("Permiso inválido en la respuesta"))?.to_owned();
    Ok(Some((box_id, user, role)))
}

pub fn is_network_unavailable(error: &anyhow::Error) -> bool {
    error.chain().any(|cause| {
        cause.downcast_ref::<reqwest::Error>()
            .is_some_and(|request| request.is_connect() || request.is_timeout())
    })
}

pub fn watch_updates(app: tauri::AppHandle) {
    if !is_configured() {
        return;
    }
    thread::spawn(move || loop {
        let result = (|| -> Result<()> {
            let url = std::env::var("SIGCAFE_API")
                .map_err(|_| anyhow::anyhow!("Sin conexión central configurada"))?;
            let endpoint = reqwest::Url::parse(&url)?;
            ensure!(
                endpoint.scheme() == "https"
                    || (endpoint.scheme() == "http"
                        && matches!(endpoint.host_str(), Some("localhost" | "127.0.0.1"))),
                "Se requiere HTTPS"
            );
            let token = std::env::var("SIGCAFE_BOX_TOKEN")
                .map_err(|_| anyhow::anyhow!("Falta la credencial de caja"))?;
            let client = Client::builder()
                .timeout(None)
                .connect_timeout(Duration::from_secs(12))
                .redirect(reqwest::redirect::Policy::none())
                .build()?;
            let response = client
                .get(endpoint.join("/api/updates")?)
                .bearer_auth(token)
                .send()?;
            ensure!(response.status().is_success(), "Avisos centrales no disponibles");
            let mut stream = BufReader::new(response);
            let mut line = String::new();
            let mut changed = false;
            loop {
                line.clear();
                if stream.read_line(&mut line)? == 0 {
                    break;
                }
                if line.starts_with("event: changed") {
                    changed = true;
                } else if line.trim().is_empty() && changed {
                    let _ = tauri::Emitter::emit(&app, "cloud-changed", ());
                    changed = false;
                }
            }
            Ok(())
        })();
        if result.is_err() {
            thread::sleep(Duration::from_secs(5));
        }
    });
}

pub fn apply_cloud(db: &Database, source: &Value) -> Result<()> {
    apply_cloud_inner(db, source, false)
}

fn apply_cloud_inner(db: &Database, source: &Value, adopt_box: bool) -> Result<()> {
    let box_id = source["box"]
        .as_str()
        .ok_or_else(|| anyhow::anyhow!("Copia central inválida"))?
        .to_owned();
    let version = source["version"]
        .as_i64()
        .filter(|v| *v >= 0)
        .ok_or_else(|| anyhow::anyhow!("Versión central inválida"))?;
    let remote = &source["state"];
    let users = source["users"]
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("Usuarios centrales inválidos"))?;
    let events = source["events"]
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("Operaciones centrales inválidas"))?;
    storage::update(db, |data| {
        if adopt_box {
            ensure!(
                data.users.is_empty()
                    && data.queue.is_empty()
                    && data.operations.sales.is_empty()
                    && data.operations.lines.is_empty()
                    && data.operations.shifts.is_empty()
                    && data.operations.movements.is_empty()
                    && data.operations.withdrawals.is_empty()
                    && data.operations.refunds.is_empty(),
                "La caja local ya contiene datos; se conservó sin reemplazarla"
            );
            data.config.insert("box".into(), box_id.clone());
        } else {
            ensure!(data.box_id() == box_id, "La copia central pertenece a otra caja");
        }
        ensure!(
            data.queue.iter().all(|event| !event["sent"].is_null()),
            "Hay operaciones locales pendientes; se conservan sin reemplazarlas"
        );
        for key in ["items", "products", "recipe", "sales", "lines", "shifts", "movements", "withdrawals", "refunds"] {
            ensure!(remote[key].is_array(), "La copia central está incompleta");
        }
        ensure!(events.len() as i64 == version, "La secuencia central está incompleta");
        data.catalog.items = remote["items"].as_array().unwrap().clone();
        data.catalog.products = remote["products"].as_array().unwrap().clone();
        data.catalog.recipe = remote["recipe"].as_array().unwrap().clone();
        data.operations.sales = remote["sales"].as_array().unwrap().iter().rev().cloned().collect();
        data.operations.lines = remote["lines"].as_array().unwrap().clone();
        data.operations.shifts = remote["shifts"].as_array().unwrap().iter().rev().cloned().collect();
        data.operations.movements = remote["movements"].as_array().unwrap().iter().rev().cloned().collect();
        data.operations.withdrawals = remote["withdrawals"].as_array().unwrap().iter().rev().cloned().collect();
        data.operations.refunds = remote["refunds"].as_array().unwrap().clone();
        data.users = users
            .iter()
            .map(|user| {
                ensure!(
                    user["name"].as_str().is_some_and(|name| !name.trim().is_empty())
                        && user["hash"].as_str().is_some_and(|hash| hash.starts_with("$argon2"))
                        && ["Cajero", "Encargado", "Administrador"].contains(&user["role"].as_str().unwrap_or("")),
                    "Usuario central inválido"
                );
                Ok(json!({"name":user["name"],"role":user["role"],"hash":user["hash"]}))
            })
            .collect::<Result<Vec<_>>>()?;
        data.queue = events
            .iter()
            .enumerate()
            .map(|(index, event)| {
                ensure!(
                    event["seq"].as_i64() == Some(index as i64 + 1)
                        && event["id"].as_str().is_some()
                        && event["action"].as_str().is_some()
                        && event["actor"].as_str().is_some()
                        && event["time"].as_str().is_some(),
                    "Operación central inválida"
                );
                Ok(json!({
                    "seq":event["seq"],"id":event["id"],"action":event["action"],
                    "actor":event["actor"],"time":event["time"],
                    "payload":serde_json::to_string(&event["payload"])? ,"sent":event["time"]
                }))
            })
            .collect::<Result<Vec<_>>>()?;
        if let Some(folder) = remote["backupFolder"].as_str() {
            data.config.insert("backupFolder".into(), folder.into());
        }
        if let Some(backup) = remote["lastBackup"].as_str() {
            data.config.insert("lastBackup".into(), backup.into());
        }
        Ok(())
    })
}

pub fn send(db: &Database) -> Result<Value> {
    let (endpoint, token, client) = connection()?;
    let initial = storage::read(db)?;
    let has_pending = initial.queue.iter().any(|event| event["sent"].is_null());
    let local_version = initial.queue.last().and_then(|event| event["seq"].as_i64()).unwrap_or(0);
    let remote = fetch_version(&client, &endpoint, &token)?;
    let bootstrap = remote["exists"] != true;
    if !has_pending && !bootstrap && remote["ready"] == true {
        let remote_version = remote["version"].as_i64().unwrap_or(-1);
        ensure!(remote_version >= local_version, "La copia central está atrasada; la caja local no se reemplazó");
        if remote_version == local_version {
            return Ok(json!({"box":initial.box_id(),"version":local_version,"accepted":0,"unchanged":true}));
        }
        let snapshot = fetch_snapshot(&client, &endpoint, &token)?
            .ok_or_else(|| anyhow::anyhow!("La copia central cambió durante la descarga"))?;
        ensure!(snapshot["version"].as_i64().is_some_and(|version| version >= remote_version), "La versión central está atrasada; la caja local no se reemplazó");
        apply_cloud(db, &snapshot)?;
        return Ok(json!({"box":initial.box_id(),"version":remote_version,"accepted":0,"updated":true}));
    }
    let snapshot = storage::read(db)?;
    let box_id = snapshot.box_id();
    let events: Vec<_> = snapshot
        .queue
        .iter()
        .filter(|e| bootstrap || e["sent"].is_null())
        .collect();
    let version = snapshot
        .queue
        .last()
        .and_then(|e| e["seq"].as_i64())
        .unwrap_or(0);
    let heartbeat = version > 0 && events.is_empty();
    let users: Vec<_> = snapshot.users.iter()
        .map(|user| json!({"name":user["name"],"role":user["role"]}))
        .collect();
    let state = json!({
        "box":box_id,
        "products":snapshot.catalog.products,
        "items":snapshot.catalog.items,
        "recipe":snapshot.catalog.recipe,
        "sales":snapshot.operations.sales,
        "lines":snapshot.operations.lines,
        "shifts":snapshot.operations.shifts,
        "movements":snapshot.operations.movements,
        "users":users,
        "refunds":snapshot.operations.refunds,
        "withdrawals":snapshot.operations.withdrawals,
        "pending":snapshot.queue.iter().filter(|event| event["sent"].is_null()).count(),
        "lastSync":snapshot.queue.iter().filter_map(|event| event["sent"].as_str()).max(),
        "readAt":now(),
        "lastBackup":snapshot.config.get("lastBackup"),
        "backupFolder":snapshot.config.get("backupFolder")
    });
    let packet = if heartbeat {
        json!({"box":box_id,"version":version,"users":&snapshot.users,"state":state})
    } else {
        json!({
            "box":box_id,
            "version":version,
            "report":store::report(&snapshot),
            "events":events,
            "users":&snapshot.users,
            "state":state
        })
    };
    let response = client
        .post(endpoint.join(if heartbeat {
            "/api/heartbeat"
        } else {
            "/api/sync"
        })?)
        .bearer_auth(token)
        .json(&packet)
        .send()?;
    if !response.status().is_success() {
        let status = response.status();
        let body: Value = response.json().unwrap_or(Value::Null);
        let message = body["error"].as_str().map(str::to_owned).unwrap_or_else(|| {
            if status.as_u16() == 409 {
                "La versión central es distinta; las operaciones locales se conservan".into()
            } else {
                "Error de sincronización".into()
            }
        });
        anyhow::bail!(message);
    }
    let response: Value = response.json()?;
    ensure!(
        response["box"] == packet["box"]
            && response["version"] == version
            && response["accepted"] == events.len(),
        "Acuse inválido"
    );
    if !events.is_empty() {
        storage::update(db, |data| {
            ensure!(
                data.box_id() == box_id,
                "La caja cambió durante la sincronización"
            );
            let sent = now();
            for row in &mut data.queue {
                if row["seq"].as_i64().is_some_and(|seq| seq <= version) && row["sent"].is_null() {
                    row["sent"] = json!(sent);
                }
            }
            Ok(())
        })?;
    }
    if storage::read(db)?.queue.iter().all(|event| !event["sent"].is_null()) {
        let _ = pull(db)?;
    }
    Ok(response)
}

fn connection() -> Result<(reqwest::Url, String, Client)> {
    let url = std::env::var("SIGCAFE_API")
        .map_err(|_| anyhow::anyhow!("Sin conexión central configurada"))?;
    let endpoint = reqwest::Url::parse(&url)?;
    ensure!(
        endpoint.scheme() == "https"
            || (endpoint.scheme() == "http"
                && matches!(endpoint.host_str(), Some("localhost" | "127.0.0.1"))),
        "Se requiere HTTPS"
    );
    let token = std::env::var("SIGCAFE_BOX_TOKEN")
        .map_err(|_| anyhow::anyhow!("Falta la credencial de caja"))?;
    let client = Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()?;
    Ok((endpoint, token, client))
}

fn pull(db: &Database) -> Result<bool> {
    let (endpoint, token, client) = connection()?;
    let current = storage::read(db)?;
    ensure!(
        current.queue.iter().all(|event| !event["sent"].is_null()),
        "Hay operaciones locales pendientes; no se reemplazaron"
    );
    let Some(remote) = fetch_snapshot(&client, &endpoint, &token)? else { return Ok(false) };
    ensure!(remote["box"] == current.box_id(), "La copia central pertenece a otra caja");
    let remote_version = remote["version"].as_i64().unwrap_or(-1);
    let local_version = current.queue.last().and_then(|event| event["seq"].as_i64()).unwrap_or(0);
    ensure!(remote_version >= local_version, "La copia central está atrasada; la caja local no se reemplazó");
    apply_cloud(db, &remote)?;
    Ok(true)
}

fn fetch_snapshot(client: &Client, endpoint: &reqwest::Url, token: &str) -> Result<Option<Value>> {
    let response = client
        .get(endpoint.join("/api/pull")?)
        .bearer_auth(token)
        .send()?;
    if response.status() == reqwest::StatusCode::NOT_FOUND { return Ok(None); }
    if !response.status().is_success() {
        let status = response.status();
        let body: Value = response.json().unwrap_or(Value::Null);
        let message = body["error"].as_str().map(str::to_owned).unwrap_or_else(|| {
            if status.as_u16() == 409 { "No se pudo descargar la copia central".into() }
            else { "Error de descarga central".into() }
        });
        anyhow::bail!(message);
    }
    Ok(Some(response.json()?))
}

fn fetch_version(client: &Client, endpoint: &reqwest::Url, token: &str) -> Result<Value> {
    let response = client
        .get(endpoint.join("/api/version")?)
        .bearer_auth(token)
        .send()?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(json!({"exists":false,"version":0,"ready":false}));
    }
    if !response.status().is_success() {
        let status = response.status();
        let body: Value = response.json().unwrap_or(Value::Null);
        anyhow::bail!(body["error"].as_str().map(str::to_owned).unwrap_or_else(|| format!("Error al consultar versión central ({status})")));
    }
    Ok(response.json()?)
}

pub fn backup(db: &Database, folder: &str) -> Result<String> {
    let dir = PathBuf::from(folder);
    ensure!(
        dir.is_absolute() && dir.is_dir(),
        "Indica una carpeta existente con ruta absoluta"
    );
    let path = dir.join(format!("SIGCafe-{}.redb", Uuid::new_v4()));
    storage::backup(&path, &storage::read(db)?)?;
    storage::update(db, |data| {
        data.config.insert("lastBackup".into(), now());
        data.config.insert("backupFolder".into(), folder.into());
        Ok(())
    })?;
    Ok(path.to_string_lossy().into_owned())
}

pub fn restore(db: &Database, args: &Value) -> Result<String> {
    let source = storage::read_backup(&PathBuf::from(store::field(args, "path")?))?;
    let actor = store::login(&source, args)?;
    ensure!(
        store::role(&source, &actor)? == "Administrador",
        "Se requiere el administrador del respaldo"
    );
    storage::update(db, |data| {
        ensure!(
            data.queue.is_empty() && data.users.is_empty(),
            "La restauración requiere una caja nueva"
        );
        *data = source;
        Ok(actor)
    })
}
