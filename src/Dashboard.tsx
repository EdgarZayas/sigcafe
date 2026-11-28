import { useState } from "react";
import { localDate, money, when, type State } from "./model";
import { Table } from "./components";
export type Report = Pick<
  State,
  "box" | "sales" | "lines" | "items" | "shifts" | "movements" | "refunds"
>;
export function Dashboard({ s }: { s: Report }) {
  const today = new Date().toLocaleDateString("sv-SE"),
    [from, start] = useState(today),
    [to, end] = useState(today),
    [shift, filter] = useState("");
  const inPeriod = (stamp: string) =>
    localDate(stamp) >= from && localDate(stamp) <= to;
  const sales = s.sales.filter(
      (x) => inPeriod(x.time) && (!shift || x.shift === shift),
    ),
    valid = sales.filter((x) => !x.approved),
    total = valid.reduce((n, x) => n + x.total, 0);
  const ids = new Set(valid.map((v) => v.id)),
    rank = new Map<string, { units: number; amount: number }>(),
    hours = new Map<string, number>();
  for (const line of s.lines.filter((l) => ids.has(l.sale))) {
    const r = rank.get(line.name) || { units: 0, amount: 0 };
    r.units += line.qty;
    r.amount += line.qty * line.price;
    rank.set(line.name, r);
  }
  for (const sale of valid) {
    const hour =
      new Date(sale.time.replace(" ", "T") + "Z")
        .getHours()
        .toString()
        .padStart(2, "0") + ":00";
    hours.set(hour, (hours.get(hour) || 0) + sale.total);
  }
  const refunded=new Set((s.refunds||[]).filter(r=>inPeriod(r.time)&&(!shift||r.shift===shift)).map(r=>r.sale));
  const cuts = s.shifts.filter(
    (x) => inPeriod(x.opened) && (!shift || shift === x.id),
  );
  const waste = new Map<string, number>();
  const selected = s.shifts.find((x) => x.id === shift);
  for (const m of s.movements.filter(
    (m) =>
      m.kind === "Merma" &&
      inPeriod(m.time) &&
      (!selected ||
        (m.time >= selected.opened &&
          (!selected.closed || m.time <= selected.closed))),
  )) {
    const i = s.items.find((i) => i.id === m.item);
    const k = (i?.name ?? m.item) + " (" + (i?.unit ?? "") + ") · " + m.reason;
    waste.set(k, (waste.get(k) || 0) - m.qty);
  }
  return (
    <>
      <div className="filters">
        <label>
          Desde
          <input
            type="date"
            value={from}
            onChange={(e) => start(e.target.value)}
          />
        </label>
        <label>
          Hasta
          <input type="date" value={to} onChange={(e) => end(e.target.value)} />
        </label>
        <label>
          Turno
          <select value={shift} onChange={(e) => filter(e.target.value)}>
            <option value="">Todos</option>
            {s.shifts.map((x) => (
              <option key={x.id} value={x.id}>
                {when(x.opened)} · {x.actor}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="metrics">
        {[
          ["Ventas netas", money(total)],
          ["Tickets vigentes", valid.length],
          [
            "Ticket promedio",
            valid.length ? money(total / valid.length) : "Sin ventas",
          ],
          ["Cancelaciones", sales.length - valid.length],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <div className="columns">
        <section>
          <h2>Ventas por hora</h2>
          {hours.size ? (
            [...hours].sort().map(([h, v]) => (
              <div className="bar" key={h}>
                <span>{h}</span>
                <meter
                  aria-label={h}
                  value={v}
                  max={Math.max(...hours.values())}
                />
                <b>{money(v)}</b>
              </div>
            ))
          ) : (
            <p>Sin ventas</p>
          )}
        </section>
        <section>
          <h2>Formas de pago</h2>
          <Table
            headers={["Medio", "Cobrado", "Devuelto"]}
            rows={["Efectivo", "Tarjeta"].map((m) => [
              m,
              money(
                sales
                  .filter((x) => x.method === m)
                  .reduce((n, x) => n + x.total, 0),
              ),
              money(
                s.sales
                  .filter((x) => x.method === m && refunded.has(x.id))
                  .reduce((n, x) => n + x.total, 0),
              ),
            ])}
          />
        </section>
      </div>
      <h2>Productos más vendidos</h2>
      <Table
        headers={["Producto", "Unidades", "Importe"]}
        rows={[...rank]
          .sort((a, b) => b[1].units - a[1].units)
          .map(([p, r]) => [p, r.units, money(r.amount)])}
      />
      <h2>Cortes de caja</h2>
      <Table
        headers={["Responsable", "Apertura", "Estado", "Diferencia"]}
        rows={cuts.map((x) => [
          x.actor,
          when(x.opened),
          x.closed ? "Cerrado" : "Abierto",
          x.closed ? money(x.counted! - x.expected!) : "—",
        ])}
      />
      <h2>Reposición al último registro</h2>
      <Table
        headers={["Artículo", "Existencia", "Mínimo"]}
        rows={s.items
          .filter((i) => i.stock <= i.minimum)
          .map((i) => [
            i.name,
            i.stock + " " + i.unit,
            i.minimum + " " + i.unit,
          ])}
      />
      <h2>Mermas</h2>
      <Table headers={["Artículo y motivo", "Cantidad"]} rows={[...waste]} />
    </>
  );
}
