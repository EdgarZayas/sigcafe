mod cloud;
mod storage;
mod store;
#[cfg(test)]
mod tests;
use anyhow::{ensure, Result};
use redb::Database;
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::Manager;
struct Register {
    db: Arc<Database>,
    user: Mutex<Option<String>>,
}

fn dispatch(register: &Register, action: &str, args: Value, id: &str) -> Result<Value> {
    let mut user = register
        .user
        .lock()
        .map_err(|_| anyhow::anyhow!("Sesión no disponible"))?;
    let db = &register.db;
    match action {
        "status" => return Ok(json!({"setup":storage::read(db)?.users.is_empty()})),
        "restore" => *user = Some(cloud::restore(db, &args)?),
        "setup" => *user = Some(store::setup(db, &args)?),
        "login" => *user = Some(store::login(&storage::read(db)?, &args)?),
        "logout" => {
            *user = None;
            return Ok(Value::Null);
        }
        _ => {
            let actor = user
                .as_deref()
                .ok_or_else(|| anyhow::anyhow!("Inicia sesión"))?;
            if action == "backup" {
                ensure!(
                    store::role(&storage::read(db)?, actor)? == "Administrador",
                    "Sin autorización"
                );
                let path = cloud::backup(db, store::field(&args, "folder")?)?;
                let mut s = store::state(&storage::read(db)?, actor)?;
                s["backupPath"] = json!(path);
                return Ok(s);
            }
            if action != "state" {
                store::apply(db, actor, action, &args, id)?;
            }
        }
    }
    store::state(&storage::read(db)?, user.as_deref().unwrap())
}
#[tauri::command]
fn operate(
    register: tauri::State<Register>,
    action: String,
    mut args: Value,
    id: String,
) -> Result<Value, String> {
    if action == "status" {
        let local_setup = storage::read(&register.db)
            .map_err(|e| e.to_string())?.users.is_empty();
        let mut setup = local_setup;
        let mut cloud_error = None;
        if local_setup && cloud::is_configured() {
            match cloud::desktop_has_users() {
                Ok(has_users) => setup = !has_users,
                Err(error) => cloud_error = Some(error.to_string()),
            }
        }
        let mut result = dispatch(&register, &action, args, &id).map_err(|e| e.to_string())?;
        result["setup"] = json!(setup);
        result["cloudReady"] = json!(cloud::is_configured());
        if let Some(error) = cloud_error {
            result["cloudError"] = json!(error);
        }
        return Ok(result);
    }
    if action == "setup" {
        let local = storage::read(&register.db).map_err(|e| e.to_string())?;
        if !local.users.is_empty() {
            return Err("La caja ya está configurada".into());
        }
        let box_id = cloud::provision_admin(&args).map_err(|e| e.to_string())?;
        args["box"] = json!(box_id);
    }
    if action == "login" && cloud::is_configured() {
        match cloud::verify_desktop_user(&args) {
            Ok(Some((box_id, user, role))) => {
                let local = storage::read(&register.db).map_err(|e| e.to_string())?;
                let was_empty = local.users.is_empty();
                let initialized = cloud::initialize(&register.db).map_err(|e| e.to_string())?;
                let local = storage::read(&register.db).map_err(|e| e.to_string())?;
                if was_empty && !initialized {
                    return Err("La caja todavía no tiene datos sincronizados en la nube".into());
                }
                if local.box_id() != box_id {
                    return Err("La credencial y los datos locales pertenecen a cajas distintas".into());
                }
                args["name"] = json!(user);
                store::cache_verified_user(&register.db, &args, &user, &role)
                    .map_err(|e| e.to_string())?;
            }
            Ok(None) => return Err("Usuario o contraseña incorrectos".into()),
            Err(error) if cloud::is_network_unavailable(&error) => {}
            Err(error) => return Err(error.to_string()),
        }
    }
    dispatch(&register, &action, args, &id).map_err(|e| e.to_string())
}
#[tauri::command]
async fn synchronize(register: tauri::State<'_, Register>) -> Result<Value, String> {
    {
        let user = register.user.lock().map_err(|_| "Sesión no disponible")?;
        if user.is_none() {
            return Err("Inicia sesión".into());
        }
    }
    let db = Arc::clone(&register.db);
    tauri::async_runtime::spawn_blocking(move || cloud::send(&db).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = std::env::var_os("SIGCAFE_DATA_DIR")
                .map(PathBuf::from)
                .unwrap_or(app.path().app_local_data_dir()?);
            std::fs::create_dir_all(&dir)?;
            let db = Arc::new(storage::open(&dir)?);
            cloud::watch_updates(app.handle().clone());
            app.manage(Register {
                db,
                user: Mutex::new(None),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![operate, synchronize])
        .run(tauri::generate_context!())
        .expect("Error al iniciar SIGCafe");
}
