use crate::{
    storage::{self, now},
    store,
};
use anyhow::{ensure, Result};
use redb::Database;
use reqwest::blocking::Client;
use serde_json::{json, Value};
use std::{path::PathBuf, time::Duration};
use uuid::Uuid;

pub fn send(db: &Database) -> Result<Value> {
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
    let snapshot = storage::read(db)?;
    let box_id = snapshot.box_id();
    let events: Vec<_> = snapshot
        .queue
        .iter()
        .filter(|e| e["sent"].is_null())
        .collect();
    let version = snapshot
        .queue
        .last()
        .and_then(|e| e["seq"].as_i64())
        .unwrap_or(0);
    let heartbeat = version > 0 && events.is_empty();
    let packet = if heartbeat {
        json!({"box":box_id,"version":version})
    } else {
        json!({"box":box_id,"version":version,"report":store::report(&snapshot),"events":events})
    };
    let response: Value = Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()?
        .post(endpoint.join(if heartbeat {
            "/api/heartbeat"
        } else {
            "/api/sync"
        })?)
        .bearer_auth(token)
        .json(&packet)
        .send()?
        .error_for_status()?
        .json()?;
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
    Ok(response)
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
