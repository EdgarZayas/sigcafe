use anyhow::{anyhow, ensure, Result};
use chrono::Utc;
use redb::{Database, ReadableDatabase, ReadableTable, TableDefinition};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::BTreeMap, path::Path};
use uuid::Uuid;

const DATA: TableDefinition<&str, &[u8]> = TableDefinition::new("register");
const FORMAT: u32 = 1;

#[derive(Default, Serialize, Deserialize, PartialEq)]
pub struct Catalog {
    pub items: Vec<Value>,
    pub products: Vec<Value>,
    pub recipe: Vec<Value>,
}

#[derive(Default, Serialize, Deserialize, PartialEq)]
pub struct Operations {
    pub shifts: Vec<Value>,
    pub sales: Vec<Value>,
    pub lines: Vec<Value>,
    pub movements: Vec<Value>,
    pub withdrawals: Vec<Value>,
    pub refunds: Vec<Value>,
}

#[derive(Serialize, Deserialize, PartialEq)]
pub struct Data {
    pub format: u32,
    pub config: BTreeMap<String, String>,
    pub users: Vec<Value>,
    pub catalog: Catalog,
    pub operations: Operations,
    pub queue: Vec<Value>,
}

impl Data {
    fn new() -> Result<Self> {
        Ok(Self {
            format: FORMAT,
            config: BTreeMap::from([("box".into(), Uuid::new_v4().simple().to_string())]),
            users: Vec::new(),
            catalog: serde_json::from_str(include_str!("catalog.json"))?,
            operations: Operations::default(),
            queue: Vec::new(),
        })
    }

    pub fn box_id(&self) -> &str {
        &self.config["box"]
    }

    fn validate(&self) -> Result<()> {
        ensure!(self.format == FORMAT, "Versión de base incompatible");
        ensure!(
            self.config.get("box").is_some_and(|id| !id.is_empty()),
            "Caja sin identificador"
        );
        Ok(())
    }
}

pub fn now() -> String {
    Utc::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

fn load(table: &impl ReadableTable<&'static str, &'static [u8]>) -> Result<Option<Data>> {
    fn decode<T: serde::de::DeserializeOwned>(
        table: &impl ReadableTable<&'static str, &'static [u8]>,
        key: &str,
    ) -> Result<T> {
        let value = table
            .get(key)?
            .ok_or_else(|| anyhow!("Falta {key} en la base"))?;
        Ok(serde_json::from_slice(value.value())?)
    }
    if table.get("format")?.is_none() {
        return Ok(None);
    }
    let data = Data {
        format: decode(table, "format")?,
        config: decode(table, "config")?,
        users: decode(table, "users")?,
        catalog: decode(table, "catalog")?,
        operations: decode(table, "operations")?,
        queue: decode(table, "queue")?,
    };
    data.validate()?;
    Ok(Some(data))
}

fn write(table: &mut redb::Table<&str, &[u8]>, data: &Data) -> Result<()> {
    fn put(table: &mut redb::Table<&str, &[u8]>, key: &str, value: &impl Serialize) -> Result<()> {
        let bytes = serde_json::to_vec(value)?;
        if !table.get(key)?.is_some_and(|old| old.value() == bytes) {
            table.insert(key, bytes.as_slice())?;
        }
        Ok(())
    }
    data.validate()?;
    put(table, "format", &data.format)?;
    put(table, "config", &data.config)?;
    put(table, "users", &data.users)?;
    put(table, "catalog", &data.catalog)?;
    put(table, "operations", &data.operations)?;
    put(table, "queue", &data.queue)?;
    Ok(())
}

pub fn open(dir: &Path) -> Result<Database> {
    let path = dir.join("sigcafe.redb");
    let import = dir.join("sigcafe-import.json");
    let legacy = dir.join("sigcafe.sqlite");
    ensure!(
        path.exists() || import.is_file() || !legacy.is_file(),
        "Existe una caja SQLite. Ejecuta scripts/import_sqlite.py antes de iniciar la caja redb"
    );
    let db = Database::create(path)?;
    let tx = db.begin_write()?;
    {
        let mut table = tx.open_table(DATA)?;
        if load(&table)?.is_none() {
            let data = if import.is_file() {
                serde_json::from_reader(std::io::BufReader::new(std::fs::File::open(import)?))?
            } else {
                ensure!(!legacy.is_file(),
                    "Existe una caja SQLite. Ejecuta scripts/import_sqlite.py antes de iniciar la caja redb");
                Data::new()?
            };
            write(&mut table, &data)?;
        }
    }
    tx.commit()?;
    Ok(db)
}

pub fn read(db: &Database) -> Result<Data> {
    let tx = db.begin_read()?;
    load(&tx.open_table(DATA)?)?.ok_or_else(|| anyhow!("Base sin datos"))
}

pub fn update<T>(db: &Database, change: impl FnOnce(&mut Data) -> Result<T>) -> Result<T> {
    let tx = db.begin_write()?;
    let result = {
        let mut table = tx.open_table(DATA)?;
        let mut data = load(&table)?.ok_or_else(|| anyhow!("Base sin datos"))?;
        let result = change(&mut data)?;
        write(&mut table, &data)?;
        result
    };
    tx.commit()?;
    Ok(result)
}

pub fn backup(path: &Path, data: &Data) -> Result<()> {
    // Reserve the new destination without replacing any existing file.
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    let mut db = Database::create(path)?;
    let tx = db.begin_write()?;
    write(&mut tx.open_table(DATA)?, data)?;
    tx.commit()?;
    ensure!(
        db.check_integrity()?,
        "No se pudo verificar la integridad del respaldo"
    );
    drop(db);
    ensure!(&read_backup(path)? == data, "Respaldo incompleto");
    Ok(())
}

pub fn read_backup(path: &Path) -> Result<Data> {
    let db = redb::ReadOnlyDatabase::open(path)?;
    let tx = db.begin_read()?;
    load(&tx.open_table(DATA)?)?.ok_or_else(|| anyhow!("Respaldo sin datos"))
}
