import { useState } from "react";
import { Field, Form, Select, Table } from "./components";
import type { State, Run } from "./model";
export function Users({ s, run }: { s: State; run: Run }) {
  return (
    <>
      <Form
        title="Crear o actualizar usuario"
        submit={(d) => run("user", Object.fromEntries(d))}
      >
        <Field name="name" label="Nombre de acceso" />
        <Select
          name="role"
          label="Rol"
          choices={["Cajero", "Encargado", "Administrador"].map((r) => [r, r])}
        />
        <Field
          name="password"
          type="password"
          label="Nueva contraseña (10 caracteres mínimo)"
        />
      </Form>
      <Table
        headers={["Usuario", "Rol"]}
        rows={s.users.map((u) => [u.name, u.role])}
      />
    </>
  );
}
export function Ingredients({ s, run }: { s: State; run: Run }) {
  const [id, select] = useState("");
  const item = s.items.find((entry) => entry.id === id);
  return (
    <>
      <label>
        Editar registro
        <select value={id} onChange={(event) => select(event.target.value)}>
          <option value="">Crear nuevo</option>
          {s.items.map((entry) => (
            <option value={entry.id} key={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>
      <Form
        key={id}
        title="Ingrediente o insumo"
        submit={(data) =>
          run("item", {
            ...Object.fromEntries(data),
            id: id || crypto.randomUUID(),
            factor: Number(data.get("factor")),
            minimum: Number(data.get("minimum")),
          })
        }
      >
        <Field name="name" label="Nombre" initial={item?.name} />
        <Select
          name="unit"
          label="Unidad base"
          initial={item?.unit}
          choices={["g", "ml", "pza"].map((unit) => [unit, unit])}
        />
        <Field
          name="pack"
          label="Presentación de compra"
          initial={item?.pack}
        />
        <Field
          name="factor"
          label="Unidades base por presentación"
          type="number"
          min="1"
          initial={item?.factor ?? 1}
        />
        <Field
          name="minimum"
          label="Mínimo de reposición"
          type="number"
          initial={item?.minimum ?? 0}
        />
      </Form>
    </>
  );
}
