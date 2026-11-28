"""Export a legacy SIGCafe register for a one-time import into redb."""

import argparse
import json
import os
import sqlite3
import tempfile
from pathlib import Path


def export(source, target, replay):
    with sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN")
        if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("La base SQLite está dañada")
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("La base SQLite tiene referencias inconsistentes")

        def rows(table, order="rowid"):
            return [dict(row) for row in db.execute(f"SELECT * FROM {table} ORDER BY {order}")]

        config = {row["id"]: row["value"] for row in rows("config")}
        if config.pop("schema", None) != "1" or not config.get("box"):
            raise ValueError("Versión de caja SQLite incompatible")
        config.pop("catalogo_cafeteria", None)
        queue = rows("queue", "seq")
        if replay:
            for event in queue:
                event["sent"] = None
        snapshot = {
            "format": 1,
            "config": config,
            "users": rows("users"),
            "catalog": {name: rows(name) for name in ("items", "products", "recipe")},
            "operations": {
                **{name: rows(name) for name in ("shifts", "sales", "lines", "withdrawals", "refunds")},
                "movements": rows("movements", "seq"),
            },
            "queue": queue,
        }

    target.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=target, delete=False) as file:
        temp = Path(file.name)
        try:
            json.dump(snapshot, file, ensure_ascii=False)
            file.flush()
            os.fsync(file.fileno())
        except BaseException:
            file.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        os.link(temp, target / "sigcafe-import.json")
    finally:
        temp.unlink()


def main():
    default_dir = os.environ.get("SIGCAFE_DATA_DIR")
    if not default_dir and os.environ.get("LOCALAPPDATA"):
        default_dir = Path(os.environ["LOCALAPPDATA"]) / "mx.edu.uttecam.sigcafe"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=default_dir, required=not default_dir)
    parser.add_argument("--source", type=Path, help="SQLite original o respaldo")
    parser.add_argument("--replay", action="store_true", help="Reenviar el historial a una base central nueva")
    args = parser.parse_args()
    if (args.data_dir / "sigcafe.redb").exists():
        parser.error("El destino ya tiene una base redb. Usa una carpeta nueva para el ensayo.")
    source = args.source or args.data_dir / "sigcafe.sqlite"
    export(source, args.data_dir, args.replay)
    print("Importación preparada. Abre SIGCafe con este directorio de datos.")


if __name__ == "__main__":
    main()
