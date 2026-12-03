use crate::storage::{self, now, Data};
use anyhow::{anyhow, bail, ensure, Result};
use argon2::{
    password_hash::{PasswordHash, SaltString},
    Argon2, PasswordHasher, PasswordVerifier,
};
use rand_core::OsRng;
use base64::{engine::general_purpose::STANDARD, Engine};
use redb::Database;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

pub fn field<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() < 1024)
        .ok_or_else(|| anyhow!("Falta un valor válido para {k}"))
}

fn number(v: &Value, k: &str, min: i64) -> Result<i64> {
    v[k].as_i64()
        .filter(|n| (*n >= min) && *n <= 1_000_000_000)
        .ok_or_else(|| anyhow!("Cantidad inválida para {k}"))
}

fn integer(v: &Value) -> i64 {
    v.as_i64().expect("El registro debe contener un entero")
}

fn hash(v: &Value) -> Result<String> {
    let p = field(v, "password")?;
    ensure!(p.chars().count() >= 10, "Usa al menos diez caracteres");
    Argon2::default()
        .hash_password(p.as_bytes(), &SaltString::generate(&mut OsRng))
        .map(|x| x.to_string())
        .map_err(|_| anyhow!("Error al proteger contraseña"))
}

fn user_index(db: &Data, name: &str) -> Option<usize> {
    db.users.iter().position(|user| {
        user["name"]
            .as_str()
            .is_some_and(|n| n.eq_ignore_ascii_case(name))
    })
}

pub fn setup(db: &Database, args: &Value) -> Result<String> {
    let name = field(args, "name")?;
    storage::update(db, |data| {
        ensure!(data.users.is_empty(), "La caja ya está configurada");
        if let Some(box_id) = args["box"].as_str() {
            ensure!(!box_id.trim().is_empty() && box_id.len() <= 256, "Caja autorizada inválida");
            data.config.insert("box".into(), box_id.to_owned());
        }
        data.users
            .push(json!({"name":name,"hash":hash(args)?,"role":"Administrador"}));
        Ok(name.to_owned())
    })
}

pub fn cache_verified_user(db: &Database, args: &Value, name: &str, role: &str) -> Result<()> {
    ensure!(
        ["Cajero", "Encargado", "Administrador"].contains(&role),
        "Permiso remoto inválido"
    );
    let password_hash = hash(args)?;
    storage::update(db, |data| {
        if let Some(index) = user_index(data, name) {
            data.users[index]["name"] = json!(name);
            data.users[index]["role"] = json!(role);
            data.users[index]["hash"] = json!(password_hash);
        } else {
            data.users.push(json!({"name":name,"role":role,"hash":password_hash}));
        }
        Ok(())
    })
}

pub fn login(db: &Data, v: &Value) -> Result<String> {
    let name = field(v, "name")?;
    if let Some(i) = user_index(db, name) {
        let user = &db.users[i];
        if let Some(hash) = user["hash"]
            .as_str()
            .and_then(|h| PasswordHash::new(h).ok())
        {
            if Argon2::default()
                .verify_password(field(v, "password")?.as_bytes(), &hash)
                .is_ok()
            {
                return Ok(field(user, "name")?.to_owned());
            }
        }
    }
    bail!("Usuario o contraseña incorrectos")
}

pub fn role<'a>(db: &'a Data, name: &str) -> Result<&'a str> {
    let i = user_index(db, name).ok_or_else(|| anyhow!("Usuario desconocido"))?;
    field(&db.users[i], "role")
}

#[derive(Default)]
struct Totals {
    cash: i64,
    card: i64,
    refunds: i64,
    withdrawn: i64,
}

impl Totals {
    fn expected(&self, shift: &Value) -> i64 {
        integer(&shift["opening"]) + self.cash - self.refunds - self.withdrawn
    }
}

fn totals(db: &Data) -> HashMap<&str, Totals> {
    let mut totals = HashMap::<&str, Totals>::new();
    let mut cash_sales = HashMap::new();
    for sale in &db.operations.sales {
        let shift = sale["shift"].as_str().unwrap();
        let total = integer(&sale["total"]);
        let cut = totals.entry(shift).or_default();
        match sale["method"].as_str() {
            Some("Efectivo") => {
                cut.cash += total;
                cash_sales.insert(sale["id"].as_str().unwrap(), total);
            }
            Some("Tarjeta") => cut.card += total,
            _ => {}
        }
    }
    for refund in &db.operations.refunds {
        if let Some(total) = cash_sales.get(refund["sale"].as_str().unwrap()) {
            totals
                .entry(refund["shift"].as_str().unwrap())
                .or_default()
                .refunds += total;
        }
    }
    for withdrawal in &db.operations.withdrawals {
        totals
            .entry(withdrawal["shift"].as_str().unwrap())
            .or_default()
            .withdrawn += integer(&withdrawal["amount"]);
    }
    totals
}

pub fn report(db: &Data) -> Value {
    let ops = &db.operations;
    let totals = totals(db);
    let mut shifts = ops.shifts.clone();
    shifts.sort_by(|a, b| {
        (b["opened"].as_str(), b["id"].as_str()).cmp(&(a["opened"].as_str(), a["id"].as_str()))
    });
    for shift in &mut shifts {
        let empty = Totals::default();
        let cut = totals.get(shift["id"].as_str().unwrap()).unwrap_or(&empty);
        shift["cash"] = json!(cut.cash);
        shift["card"] = json!(cut.card);
        shift["refunds"] = json!(cut.refunds);
        shift["withdrawn"] = json!(cut.withdrawn);
    }
    let mut items = db.catalog.items.iter().collect::<Vec<_>>();
    items.sort_by_key(|i| i["name"].as_str());
    let mut withdrawals = ops.withdrawals.iter().collect::<Vec<_>>();
    withdrawals.sort_by_key(|w| std::cmp::Reverse(w["time"].as_str()));
    let mut refunds = ops.refunds.iter().collect::<Vec<_>>();
    refunds.sort_by_key(|r| r["time"].as_str());
    json!({
        "box": db.box_id(), "sales": ops.sales.iter().rev().collect::<Vec<_>>(),
        "lines": ops.lines, "shifts": shifts, "items": items,
        "movements": ops.movements.iter().rev().collect::<Vec<_>>(),
        "refunds": refunds, "withdrawals": withdrawals
    })
}

pub fn state(db: &Data, name: &str) -> Result<Value> {
    let role = role(db, name)?;
    let mut s = report(db);
    if role == "Cajero" {
        for key in ["movements", "items", "refunds", "withdrawals"] {
            s[key] = json!([]);
        }
        for key in ["shifts", "sales"] {
            s[key]
                .as_array_mut()
                .unwrap()
                .retain(|row| row["actor"] == name);
        }
        let visible: HashSet<String> = s["sales"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|r| r["id"].as_str().map(String::from))
            .collect();
        s["lines"]
            .as_array_mut()
            .unwrap()
            .retain(|row| row["sale"].as_str().is_some_and(|id| visible.contains(id)));
    }
    s["users"] = json!([]);
    s["recipe"] = json!([]);
    if role == "Administrador" {
        let mut users = db.users.iter().collect::<Vec<_>>();
        users.sort_by_key(|u| u["name"].as_str().unwrap_or("").to_ascii_lowercase());
        s["users"] = json!(users
            .iter()
            .map(|u| json!({"name":u["name"],"role":u["role"]}))
            .collect::<Vec<_>>());
        s["recipe"] = json!(db.catalog.recipe);
        s["backupFolder"] = json!(db.config.get("backupFolder"));
    }
    s["products"] = json!(db.catalog.products);
    s["pending"] = json!(db.queue.iter().filter(|e| e["sent"].is_null()).count());
    s["lastSync"] = json!(db.queue.iter().filter_map(|e| e["sent"].as_str()).max());
    s["readAt"] = json!(now());
    s["lastBackup"] = json!(db.config.get("lastBackup"));
    s["user"] = json!(name);
    s["role"] = json!(role);
    Ok(s)
}

fn move_stock(
    db: &mut Data,
    item: &str,
    delta: i64,
    kind: &str,
    reason: &str,
    actor: &str,
    sale: Option<&str>,
) -> Result<()> {
    let row = db
        .catalog
        .items
        .iter_mut()
        .find(|i| i["id"] == item)
        .ok_or_else(|| anyhow!("Insumo desconocido: {item}"))?;
    let balance = integer(&row["stock"])
        .checked_add(delta)
        .filter(|n| *n >= 0)
        .ok_or_else(|| anyhow!("Existencia insuficiente o fuera de rango para {item}"))?;
    row["stock"] = json!(balance);
    let seq = db
        .operations
        .movements
        .last()
        .map_or(1, |m| integer(&m["seq"]) + 1);
    db.operations.movements.push(json!({
        "seq":seq,"item":item,"qty":delta,"balance":balance,"kind":kind,
        "reason":reason,"actor":actor,"sale":sale,"time":now()
    }));
    Ok(())
}

fn open_shift(db: &Data, actor: &str, manager: bool) -> Result<usize> {
    db.operations
        .shifts
        .iter()
        .position(|s| s["closed"].is_null() && (manager || s["actor"] == actor))
        .ok_or_else(|| anyhow!("Se requiere un turno abierto autorizado"))
}

fn expected(db: &Data, shift: &Value) -> i64 {
    totals(db)
        .get(shift["id"].as_str().unwrap())
        .unwrap_or(&Totals::default())
        .expected(shift)
}

fn sell(db: &mut Data, v: &Value, id: &str, actor: &str, manager: bool) -> Result<()> {
    let shift = db.operations.shifts[open_shift(db, actor, manager)?]["id"].clone();
    let method = field(v, "method")?;
    ensure!(
        method == "Efectivo" || (method == "Tarjeta" && v["confirmed"] == true),
        "Confirma el pago en la terminal"
    );
    let basket = v["lines"]
        .as_array()
        .filter(|a| !a.is_empty() && a.len() <= 500)
        .ok_or_else(|| anyhow!("Carrito inválido"))?;
    let mut seen = HashSet::new();
    let mut total = 0;
    for line in basket {
        let id_product = field(line, "product")?;
        ensure!(seen.insert(id_product), "Producto repetido en el carrito");
        let qty = number(line, "qty", 1)?;
        ensure!(qty <= 999, "Máximo 999 unidades por partida");
        let product = db
            .catalog
            .products
            .iter()
            .find(|p| p["id"] == id_product && p["active"] == 1)
            .ok_or_else(|| anyhow!("Producto inactivo o desconocido"))?
            .clone();
        total += integer(&product["price"]) * qty;
        db.operations.lines.push(json!({
            "sale":id,"product":id_product,"name":product["name"],"size":product["size"],
            "price":product["price"],"qty":qty
        }));
        let ingredients = db
            .catalog
            .recipe
            .iter()
            .filter(|r| r["product"] == id_product)
            .cloned()
            .collect::<Vec<_>>();
        ensure!(
            !ingredients.is_empty(),
            "Configura los insumos del producto"
        );
        for row in ingredients {
            move_stock(
                db,
                field(&row, "item")?,
                -integer(&row["qty"]) * qty,
                field(&product, "kind")?,
                "Cobro",
                actor,
                Some(id),
            )?;
        }
    }
    let received = if method == "Efectivo" {
        number(v, "received", total)?
    } else {
        total
    };
    db.operations.sales.push(json!({
        "id":id,"shift":shift,"actor":actor,"time":now(),"method":method,"total":total,
        "received":received,"reason":null,"requested":null,"approved":null,"returned":null
    }));
    Ok(())
}

fn save_item(db: &mut Data, v: &Value) -> Result<()> {
    let id = field(v, "id")?;
    let unit = field(v, "unit")?;
    ensure!(["g", "ml", "pza"].contains(&unit), "Unidad inválida");
    let existing = db.catalog.items.iter().position(|i| i["id"] == id);
    let stock = if let Some(i) = existing {
        ensure!(
            db.catalog.items[i]["unit"] == unit,
            "La unidad del insumo no se puede cambiar"
        );
        integer(&db.catalog.items[i]["stock"])
    } else {
        0
    };
    let row = json!({
        "id":id,"name":field(v,"name")?,"unit":unit,"pack":field(v,"pack")?,
        "factor":number(v,"factor",1)?,"minimum":number(v,"minimum",0)?,"stock":stock
    });
    if let Some(i) = existing {
        db.catalog.items[i] = row;
    } else {
        db.catalog.items.push(row);
    }
    Ok(())
}

const WEBP_DATA: &str = "data:image/webp;base64,";
const MAX_IMAGE_DATA: usize = 128 * 1024;

fn product_image(v: &Value) -> Result<&str> {
    let image = v["image"].as_str().unwrap_or_default();
    let Some(encoded) = image.strip_prefix(WEBP_DATA) else {
        return field(v, "image");
    };
    ensure!(encoded.len() <= MAX_IMAGE_DATA, "La imagen del producto es demasiado grande");
    let bytes = STANDARD.decode(encoded).map_err(|_| anyhow!("Imagen del producto inválida"))?;
    ensure!(
        bytes.starts_with(b"RIFF") && matches!(bytes.get(8..16), Some(b"WEBPVP8 " | b"WEBPVP8L" | b"WEBPVP8X")),
        "Imagen del producto inválida"
    );
    Ok(image)
}

fn save_product(db: &mut Data, v: &Value, image: &str) -> Result<()> {
    let id = field(v, "id")?;
    let kind = field(v, "kind")?;
    ensure!(["Preparado", "Reventa"].contains(&kind), "Tipo inválido");
    let active = v["active"]
        .as_bool()
        .ok_or_else(|| anyhow!("Estado inválido"))?;
    let recipe = v["recipe"]
        .as_array()
        .filter(|a| !a.is_empty())
        .ok_or_else(|| anyhow!("Configura los insumos"))?;
    if kind == "Reventa" {
        ensure!(
            recipe.len() == 1 && recipe[0]["qty"] == 1,
            "Selecciona una unidad de reventa"
        );
    }
    let product = json!({
        "id":id,"name":field(v,"name")?,"category":field(v,"category")?,"size":field(v,"size")?,
        "price":number(v,"price",1)?,"kind":kind,"active":i64::from(active),"image":image
    });
    let mut seen = HashSet::new();
    db.catalog.recipe.retain(|r| r["product"] != id);
    for ingredient in recipe {
        let item = field(ingredient, "item")?;
        ensure!(seen.insert(item), "Insumo repetido en la receta");
        ensure!(
            db.catalog.items.iter().any(|i| i["id"] == item),
            "Insumo desconocido"
        );
        db.catalog
            .recipe
            .push(json!({"product":id,"item":item,"qty":number(ingredient,"qty",1)?}));
    }
    if let Some(row) = db.catalog.products.iter_mut().find(|p| p["id"] == id) {
        *row = product;
    } else {
        db.catalog.products.push(product);
    }
    Ok(())
}

fn approve(db: &mut Data, v: &Value, actor: &str) -> Result<()> {
    let id = field(v, "sale")?;
    let returned = v["returned"]
        .as_bool()
        .ok_or_else(|| anyhow!("Indica destino de mercancía"))?;
    let shift = db.operations.shifts[open_shift(db, actor, true)?]["id"].clone();
    let sale = db
        .operations
        .sales
        .iter_mut()
        .find(|s| s["id"] == id && !s["requested"].is_null() && s["approved"].is_null())
        .ok_or_else(|| anyhow!("Solicitud inválida o turno cerrado"))?;
    sale["approved"] = json!(actor);
    sale["returned"] = json!(i64::from(returned));
    db.operations
        .refunds
        .push(json!({"sale":id,"shift":shift,"time":now()}));
    if returned {
        let used = db
            .operations
            .movements
            .iter()
            .filter(|r| r["sale"] == id && r["kind"] == "Reventa")
            .cloned()
            .collect::<Vec<_>>();
        for row in used {
            move_stock(
                db,
                field(&row, "item")?,
                -integer(&row["qty"]),
                "Devolución",
                "Mercancía recuperada",
                actor,
                Some(id),
            )?;
        }
    }
    Ok(())
}

pub fn apply(db: &Database, actor: &str, action: &str, v: &Value, id: &str) -> Result<()> {
    Uuid::parse_str(id)?;
    storage::update(db, |data| {
        let role = role(data, actor)?;
        let admin = role == "Administrador";
        let manager = admin || role == "Encargado";
        let image = if admin && action == "product" { product_image(v)? } else { "" };
        let payload = if action == "user" {
            json!({"name":v["name"],"role":v["role"]}).to_string()
        } else if image.starts_with(WEBP_DATA) {
            let mut event = v.clone();
            event["image"] = json!(format!("sha256:{:x}", Sha256::digest(image.as_bytes())));
            event.to_string()
        } else {
            v.to_string()
        };
        if let Some(previous) = data.queue.iter().find(|row| row["id"] == id) {
            ensure!(
                previous["actor"] == actor
                    && previous["action"] == action
                    && previous["payload"] == payload,
                "Identificador ocupado"
            );
            return Ok(());
        }

        match action {
            "open" => {
                ensure!(
                    data.operations
                        .shifts
                        .iter()
                        .all(|s| !s["closed"].is_null()),
                    "La caja ya tiene un turno abierto"
                );
                data.operations.shifts.push(json!({
                    "id":id,"actor":actor,"opened":now(),"opening":number(v,"opening",0)?,
                    "closed":null,"counted":null,"expected":null
                }));
            }
            "close" => {
                let i = open_shift(data, actor, manager)?;
                let expected = expected(data, &data.operations.shifts[i]);
                let row = &mut data.operations.shifts[i];
                row["closed"] = json!(now());
                row["counted"] = json!(number(v, "counted", 0)?);
                row["expected"] = json!(expected);
            }
            "sell" => sell(data, v, id, actor, manager)?,
            "withdraw" if manager => {
                let shift = &data.operations.shifts[open_shift(data, actor, true)?];
                let amount = number(v, "amount", 1)?;
                ensure!(amount <= expected(data, shift), "Efectivo insuficiente");
                data.operations.withdrawals.push(json!({
                    "id":id,"shift":shift["id"],"amount":amount,"reason":field(v,"reason")?,"actor":actor,"time":now()
                }));
            }
            "request" => {
                let id_sale = field(v, "sale")?;
                let sale = data
                    .operations
                    .sales
                    .iter_mut()
                    .find(|s| {
                        s["id"] == id_sale
                            && s["requested"].is_null()
                            && (manager || s["actor"] == actor)
                    })
                    .ok_or_else(|| anyhow!("Venta no disponible para cancelación"))?;
                sale["requested"] = json!(actor);
                sale["reason"] = json!(field(v, "reason")?);
            }
            "approve" if manager => approve(data, v, actor)?,
            "stock" if manager => {
                let item = field(v, "item")?;
                let qty = number(v, "qty", 0)?;
                let kind = field(v, "kind")?;
                let row = data
                    .catalog
                    .items
                    .iter()
                    .find(|i| i["id"] == item)
                    .ok_or_else(|| anyhow!("Insumo desconocido"))?;
                let delta = match kind {
                    "Compra" if qty > 0 => qty * integer(&row["factor"]),
                    "Merma" if qty > 0 => -qty,
                    "Conteo" => qty - integer(&row["stock"]),
                    _ => bail!("Movimiento inválido"),
                };
                move_stock(data, item, delta, kind, field(v, "reason")?, actor, None)?;
            }
            "item" if admin => save_item(data, v)?,
            "product" if admin => save_product(data, v, image)?,
            "product_active" if admin => {
                let id = field(v, "id")?;
                let active = v["active"].as_bool().ok_or_else(|| anyhow!("Estado inválido"))?;
                let product = data.catalog.products.iter_mut().find(|p| p["id"] == id)
                    .ok_or_else(|| anyhow!("Producto desconocido"))?;
                product["active"] = json!(i64::from(active));
            }
            "user" if admin => {
                let name = field(v, "name")?;
                let next = field(v, "role")?;
                ensure!(
                    ["Cajero", "Encargado", "Administrador"].contains(&next),
                    "Rol inválido"
                );
                ensure!(
                    !name.eq_ignore_ascii_case(actor) || next == "Administrador",
                    "Conserva tu acceso administrativo"
                );
                let password = hash(v)?;
                if let Some(i) = user_index(data, name) {
                    data.users[i]["hash"] = json!(password);
                    data.users[i]["role"] = json!(next);
                } else {
                    data.users
                        .push(json!({"name":name,"role":next,"hash":password}));
                }
            }
            _ => bail!("Operación sin autorización"),
        }
        let seq = data.queue.last().map_or(1, |e| integer(&e["seq"]) + 1);
        data.queue.push(json!({"seq":seq,"id":id,"action":action,"actor":actor,"time":now(),"payload":payload,"sent":null}));
        Ok(())
    })
}
