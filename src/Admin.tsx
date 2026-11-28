import { useState } from "react";
import { Field, Form, Select, Table } from "./components";
import { cents, money, imagePath, type State, type Run } from "./model";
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
export function Catalog({
  s,
  run,
  ingredients = false,
}: {
  s: State;
  run: Run;
  ingredients?: boolean;
}) {
  const [id, select] = useState(""),
    [focus, highlight] = useState(""),
    [photo, pickPhoto] = useState("latte");
  const p = s.products.find((x) => x.id === id),
    item = s.items.find((x) => x.id === id);
  const photos = [
    "latte",
    "cafe",
    "agua",
    "te",
    "papas",
    "cola",
    "pastel",
    "galletas",
  ];
  const components = s.items.map((i) => {
    const r = s.recipe.find((r) => r.product === id && r.item === i.id);
    return { i, qty: r?.qty || 0 };
  });
  return (
    <>
      <label>
        Editar registro
        <select
          value={id}
          onChange={(e) => {
            select(e.target.value);
            pickPhoto(
              s.products.find((p) => p.id === e.target.value)?.image || "latte",
            );
          }}
        >
          <option value="">Crear nuevo</option>
          {(ingredients ? s.items : s.products).map((x) => (
            <option value={x.id} key={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      {ingredients ? (
        <Form
          key={id}
          title="Ingrediente o insumo"
          submit={(d) =>
            run("item", {
              ...Object.fromEntries(d),
              id: id || crypto.randomUUID(),
              factor: Number(d.get("factor")),
              minimum: Number(d.get("minimum")),
            })
          }
        >
          <Field name="name" label="Nombre" initial={item?.name} />
          <Select
            name="unit"
            label="Unidad base"
            initial={item?.unit}
            choices={["g", "ml", "pza"].map((x) => [x, x])}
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
      ) : (
        <div className="editor">
          <figure>
            <img
              src={imagePath({ image: photo } as (typeof s.products)[number])}
              alt={p?.name || "Fotografía elegida"}
            />
            <figcaption>{p ? p.name : "Nuevo producto"}</figcaption>
          </figure>
          <Form
            key={id}
            title="Producto y receta"
            submit={(d) =>
              run("product", {
                ...Object.fromEntries(d),
                id: id || crypto.randomUUID(),
                price: cents(String(d.get("price"))),
                active: d.get("active") === "on",
                image: photo,
                recipe: s.items
                  .map((i) => ({
                    item: i.id,
                    qty: Number(d.get("qty-" + i.id)),
                  }))
                  .filter((r) => r.qty > 0),
              })
            }
          >
            <Field name="name" label="Nombre" initial={p?.name} />
            <Field name="category" label="Categoría" initial={p?.category} />
            <Field name="size" label="Presentación" initial={p?.size} />
            <Field
              name="price"
              label="Precio MXN"
              type="number"
              min=".01"
              step=".01"
              initial={p ? p.price / 100 : ""}
            />
            <Select
              name="kind"
              label="Tipo"
              initial={p?.kind}
              choices={[
                ["Reventa", "Reventa"],
                ["Preparado", "Preparado"],
              ]}
            />
            <label>
              Fotografía
              <select value={photo} onChange={(e) => pickPhoto(e.target.value)}>
                {photos.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                name="active"
                defaultChecked={p ? !!p.active : true}
              />{" "}
              Disponible para venta
            </label>
            <h3>Consumo por unidad vendida</h3>
            {components.map(({ i, qty }) => (
              <label
                className={"ingredient " + (focus === i.id ? "selected" : "")}
                key={i.id}
              >
                <img
                  hidden={
                    !["grano", "leche", "vaso", "te", ...photos].includes(i.id)
                  }
                  alt=""
                  src={
                    ["grano", "leche", "vaso", "te"].includes(i.id)
                      ? "/media/ingredientes/" +
                        (i.id === "te" ? "bolsa-te" : i.id) +
                        ".webp"
                      : photos.includes(i.id)
                        ? "/media/productos/" + i.id + ".webp"
                        : "/media/ingredientes/vaso.webp"
                  }
                />
                {i.name} ({i.unit})
                <input
                  type="number"
                  min="0"
                  step="1"
                  name={"qty-" + i.id}
                  defaultValue={qty}
                  onFocus={() => highlight(i.id)}
                />
              </label>
            ))}
          </Form>
        </div>
      )}
      {!ingredients && (
        <Table
          headers={[
            "Producto",
            "Categoría",
            "Presentación",
            "Precio",
            "Estado",
          ]}
          rows={s.products.map((p) => [
            p.name,
            p.category,
            p.size,
            money(p.price),
            p.active ? "Activo" : "Inactivo",
          ])}
        />
      )}
    </>
  );
}
