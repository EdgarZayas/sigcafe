import { useState } from "react";
import { Field, Form, Table, Select } from "./components";
import { cents, money, when, type State, type Run } from "./model";
export function Shifts({ s, run }: { s: State; run: Run }) {
  const sh = s.shifts.find((x) => !x.closed);
  return (
    <>
      {sh ? (
        <>
          <div className="metrics">
            {[
              ["Fondo", sh.opening],
              ["Efectivo", sh.cash],
              ["Devoluciones", sh.refunds],
              ["Retiros", sh.withdrawn],
              ["Esperado", sh.opening + sh.cash - sh.refunds - sh.withdrawn],
              ["Tarjeta", sh.card],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <strong>{money(Number(v))}</strong>
              </div>
            ))}
          </div>
          <div className="columns">
            <Form
              title="Cerrar turno"
              label="Confirmar corte"
              submit={(d) =>
                run("close", { counted: cents(String(d.get("counted"))) })
              }
            >
              <Field
                label="Efectivo contado (MXN)"
                name="counted"
                type="number"
                step=".01"
              />
            </Form>
            {s.role !== "Cajero" && (
              <Form
                title="Autorizar retiro"
                submit={(d) =>
                  run("withdraw", {
                    amount: cents(String(d.get("amount"))),
                    reason: d.get("reason"),
                  })
                }
              >
                <Field
                  name="amount"
                  label="Importe (MXN)"
                  type="number"
                  step=".01"
                />
                <Field name="reason" label="Motivo" />
              </Form>
            )}
          </div>
        </>
      ) : (
        <Form
          title="Abrir turno"
          label="Abrir caja"
          submit={(d) =>
            run("open", { opening: cents(String(d.get("opening"))) })
          }
        >
          <Field
            name="opening"
            label="Fondo inicial (MXN)"
            type="number"
            step=".01"
          />
        </Form>
      )}
      <h2>Historial de cortes</h2>
      <Table
        headers={[
          "Apertura",
          "Responsable",
          "Estado",
          "Esperado",
          "Contado",
          "Diferencia",
        ]}
        rows={s.shifts.map((x) => [
          when(x.opened),
          x.actor,
          x.closed ? "Cerrado" : "Abierto",
          money(x.expected ?? x.opening + x.cash - x.refunds - x.withdrawn),
          x.counted === null ? "—" : money(x.counted),
          x.closed ? (
            <span
              className={x.counted === x.expected ? "balanced" : "difference"}
            >
              {x.counted === x.expected
                ? "Cuadrado"
                : x.counted! < x.expected!
                  ? "Faltante"
                  : "Sobrante"}{" "}
              · {money(x.counted! - x.expected!)}
            </span>
          ) : (
            "—"
          ),
        ])}
      />
    </>
  );
}
export function Tickets({
  s,
  run,
  initial = "",
}: {
  s: State;
  run: Run;
  initial?: string;
}) {
  const [q, search] = useState(initial),
    [id, select] = useState(initial),
    sale = s.sales.find((x) => x.id === id);
  return (
    <>
      <input
        aria-label="Buscar folio"
        placeholder="Buscar por folio"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      <Table
        headers={["Folio", "Fecha", "Total", "Estado"]}
        rows={s.sales
          .filter((x) => x.id.includes(q))
          .map((x) => [
            <button onClick={() => select(x.id)}>{x.id}</button>,
            when(x.time),
            money(x.total),
            x.approved ? "Cancelada" : x.requested ? "Solicitada" : "Vigente",
          ])}
      />
      {sale && (
        <>
          <article className="ticket">
            <h2>SIGCafe</h2>
            <p>
              {sale.id}
              <br />
              {when(sale.time)}
              <br />
              Caja {s.box} · {sale.actor}
            </p>
            {s.lines
              .filter((l) => l.sale === id)
              .map((l) => (
                <p key={l.product}>
                  {l.qty} × {l.name} · {l.size}
                  <br />
                  {money(l.price)} c/u · {money(l.qty * l.price)}
                </p>
              ))}
            <strong>
              {money(sale.total)} · {sale.method}
            </strong>
            {sale.approved && <p>Cancelada · {sale.reason}</p>}
          </article>
          <button onClick={() => window.print()}>Imprimir ticket</button>
          {!sale.requested && (
            <Form
              title="Solicitar cancelación"
              submit={(d) =>
                run("request", { sale: id, reason: d.get("reason") })
              }
            >
              <Field name="reason" label="Motivo" />
            </Form>
          )}
          {sale.requested && !sale.approved && s.role !== "Cajero" && (
            <Form
              title="Autorizar devolución"
              label="Autorizar cancelación"
              submit={(d) =>
                run("approve", {
                  sale: id,
                  returned: d.get("returned") === "sí",
                })
              }
            >
              <p>
                {sale.requested} · {sale.reason} · {money(sale.total)}
              </p>
              <Select
                name="returned"
                label="Productos de reventa"
                choices={[
                  ["sí", "Recuperados en buen estado"],
                  ["no", "Desechados"],
                ]}
              />
            </Form>
          )}
        </>
      )}
    </>
  );
}
export function Inventory({
  s,
  run,
  ticket,
}: {
  s: State;
  run: Run;
  ticket: (id: string) => void;
}) {
  const [focus, set] = useState("");
  return (
    <>
      <Form
        title="Registrar movimiento"
        submit={(d) =>
          run("stock", { ...Object.fromEntries(d), qty: Number(d.get("qty")) })
        }
      >
        <Select
          label="Artículo"
          name="item"
          choices={s.items.map((i) => [
            i.id,
            i.name + " · " + i.pack + " = " + i.factor + " " + i.unit,
          ])}
        />
        <Select
          name="kind"
          label="Movimiento"
          choices={[
            ["Compra", "Compra · presentaciones recibidas"],
            ["Merma", "Merma · unidades base perdidas"],
            ["Conteo", "Autorizar ajuste · existencia física en unidad base"],
          ]}
        />
        <Field name="qty" label="Cantidad" type="number" />
        <Field name="reason" label="Motivo" />
      </Form>
      <h2>Existencias</h2>
      <Table
        headers={["Artículo", "Saldo", "Mínimo", "Estado"]}
        rows={s.items.map((i) => [
          <button onClick={() => set(i.id)}>{i.name}</button>,
          i.stock + " " + i.unit,
          i.minimum + " " + i.unit,
          i.stock <= i.minimum ? "Reponer" : "Disponible",
        ])}
      />
      <h2>Historial</h2>
      <select
        aria-label="Filtrar artículo"
        value={focus}
        onChange={(e) => set(e.target.value)}
      >
        <option value="">Todos los artículos</option>
        {s.items.map((i) => (
          <option value={i.id} key={i.id}>
            {i.name}
          </option>
        ))}
      </select>
      <Table
        headers={[
          "Fecha",
          "Artículo",
          "Origen",
          "Movimiento",
          "Saldo",
          "Responsable",
          "Motivo o folio",
        ]}
        rows={s.movements
          .filter((m) => !focus || m.item === focus)
          .map((m) => {
            const i = s.items.find((i) => i.id === m.item)!;
            return [
              when(m.time),
              i.name,
              m.kind,
              m.qty + " " + i.unit,
              m.balance + " " + i.unit,
              m.actor,
              m.sale ? (
                <button onClick={() => ticket(m.sale!)}>{m.sale}</button>
              ) : (
                m.reason
              ),
            ];
          })}
      />
    </>
  );
}
