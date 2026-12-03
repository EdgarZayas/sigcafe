use super::*;
use uuid::Uuid;
#[test]
fn acceptance() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let path = temp.path().join("original");
    std::fs::create_dir(&path)?;
    let register = Register {
        db: Arc::new(storage::open(&path)?),
        user: Mutex::new(None),
        cloud_session: Mutex::new(None),
    };
    let run = |a: &str, v: Value| dispatch(&register, a, v, &Uuid::new_v4().to_string());
    let pw = Uuid::new_v4().to_string();
    run("setup", json!({"name":"admin","password":pw}))?;
    for (name, role) in [("operator", "Cajero"), ("manager", "Encargado")] {
        run("user", json!({"name":name,"password":pw,"role":role}))?;
    }
    run("login", json!({"name":"manager","password":pw}))?;
    assert!(run("user", json!({})).is_err());
    for item in ["agua", "grano", "leche", "vaso"] {
        run(
            "stock",
            json!({"item":item,"kind":"Compra","qty":2,"reason":"Inicial"}),
        )?;
    }
    run("login", json!({"name":"operator","password":pw}))?;
    assert!(run("stock", json!({})).is_err());
    run("open", json!({"opening":50000}))?;
    assert!(run("open", json!({"opening":0})).is_err());
    let id = Uuid::new_v4().to_string();
    let order = json!({"method":"Efectivo","received":7500,"lines":[{"product":"agua","qty":1},{"product":"latte","qty":2}]});
    let mut invalid = order.clone();
    invalid["received"] = json!(1);
    assert!(run("sell", invalid).is_err());
    for _ in 0..2 {
        dispatch(&register, "sell", order.clone(), &id)?;
    }
    run("logout", json!({}))?;
    let s = run("login", json!({"name":"manager","password":pw}))?;
    assert_eq!(s["sales"].as_array().unwrap().len(), 1);
    assert_eq!(s["sales"][0]["total"], 7500);
    assert_eq!(s["shifts"][0]["cash"], 7500);
    for (item, qty) in [("agua", 1), ("grano", 36), ("leche", 400), ("vaso", 2)] {
        let used: i64 = s["movements"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|m| m["sale"] == id && m["item"] == item)
            .map(|m| -m["qty"].as_i64().unwrap())
            .sum();
        assert_eq!(used, qty);
    }
    run(
        "stock",
        json!({"kind":"Merma","item":"leche","qty":100,"reason":"Caducidad"}),
    )?;
    let result = run("close", json!({"counted":57000}))?;
    assert_eq!(result["shifts"][0]["expected"], 57500);
    assert_eq!(result["shifts"][0]["counted"], 57000);
    assert_eq!(result["sales"][0]["id"], id);
    assert_eq!(
        result["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] == "leche")
            .unwrap()["stock"],
        1500
    );
    drop(register);
    // A new register instance reads the persisted sale from disk after restart.
    let reboot = Register {
        db: Arc::new(storage::open(&path)?),
        user: Mutex::new(None),
        cloud_session: Mutex::new(None),
    };
    let persisted = dispatch(&reboot, "login", json!({"name":"admin","password":pw}), "")?;
    assert_eq!(persisted["lines"], result["lines"]);
    assert_eq!(persisted["sales"], result["sales"]);
    let backup = dispatch(&reboot, "backup", json!({"folder":temp.path()}), "")?;
    let backup_path = backup["backupPath"].as_str().unwrap();
    let replacement_dir = temp.path().join("replacement");
    std::fs::create_dir(&replacement_dir)?;
    let replacement = Register {
        db: Arc::new(storage::open(&replacement_dir)?),
        user: Mutex::new(None),
        cloud_session: Mutex::new(None),
    };
    let restored = dispatch(
        &replacement,
        "restore",
        json!({"path":backup_path,"name":"admin","password":pw}),
        "",
    )?;
    for key in ["shifts", "sales", "items", "lines", "recipe"] {
        assert_eq!(restored[key], persisted[key]);
    }
    std::fs::remove_file(backup_path)?;
    if let Ok(box_id) = std::env::var("SIGCAFE_E2E_BOX") {
        storage::update(&reboot.db, |data| {
            data.config.insert("box".into(), box_id);
            Ok(())
        })?;
        cloud::send(&reboot.db)?;
        // Simulate a lost acknowledgement and replay exactly the queued identifiers.
        storage::update(&reboot.db, |data| {
            for event in &mut data.queue {
                event["sent"] = Value::Null;
            }
            Ok(())
        })?;
        cloud::send(&reboot.db)?;
        assert_eq!(cloud::send(&reboot.db)?["accepted"], 0);
    }
    let run = |a: &str, v: Value| dispatch(&reboot, a, v, &Uuid::new_v4().to_string());
    run("open", json!({"opening":0}))?;
    let s = run("sell", order.clone())?;
    let second = s["sales"][0]["id"].clone();
    run("request", json!({"sale":second,"reason":"Error"}))?;
    run("login", json!({"name":"admin","password":pw}))?;
    run(
        "product",
        json!({"id":"latte","name":"Latte","kind":"Preparado","category":"Café","size":"Mediano","price":3100,"image":"latte","active":true,"recipe":[{"item":"leche","qty":180}]}),
    )?;
    let s = run("approve", json!({"sale":second,"returned":true}))?;
    assert!(run("approve", json!({"sale":second,"returned":true})).is_err());
    assert_eq!(
        s["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] == "leche")
            .unwrap()["stock"],
        1100
    );
    assert_eq!(
        s["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] == "agua")
            .unwrap()["stock"],
        1
    );
    Ok(())
}
