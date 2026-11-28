import { useState } from "react";
import { Field, Form, Table, Select } from "./components";
import { cents, money, shiftDifference, shiftExpected, when, type State, type Run } from "./model";
export function Shifts({ s, run, initial = "" }: { s: State; run: Run; initial?: string }) {
  const sh = s.shifts.find((x) => !x.closed);
  const selected = s.shifts.find((x) => x.id === initial);
  return (
    <>
      {selected && (
        <section>
          <h2>Turno seleccionado</h2>
          <p>{selected.actor} · {when(selected.opened)}</p>
          <Table headers={["Estado", "Esperado", "Contado", "Diferencia"]} rows={[[
            selected.closed ? "Cerrado" : "Abierto",
            amountOrDash(shiftExpected(selected)), amountOrDash(selected.counted), amountOrDash(shiftDifference(selected)),
          ]]} />
        </section>
      )}
      {sh ? (
        <>
          <div className="metrics">
            {[
              ["Fondo", sh.opening],
              ["Efectivo", sh.cash],
              ["Devoluciones", sh.refunds],
              ["Retiros", sh.withdrawn],
              ["Esperado", shiftExpected(sh)],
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
        rows={s.shifts.map((x) => {
          const difference = shiftDifference(x);
          return [when(x.opened), x.actor, x.closed ? "Cerrado" : "Abierto", amountOrDash(shiftExpected(x)), amountOrDash(x.counted),
            difference == null ? "—" : <span className={difference === 0 ? "balanced" : "difference"}>
              {difference === 0 ? "Cuadrado" : difference < 0 ? "Faltante" : "Sobrante"} · {money(difference)}
            </span>,
          ];
        })}
      />
    </>
  );
}
const amountOrDash = (value: number | null) => value == null ? "—" : money(value);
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
