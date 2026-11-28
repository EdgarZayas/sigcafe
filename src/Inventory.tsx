import { useLayoutEffect, useRef, useState } from "react";
import { Field, Form, Select, Table } from "./components";
import { ReportStatus } from "./DashboardDetails";
import { when, type Item, type Run, type State } from "./model";
import { replenishmentOrder } from "./report";
import "./Inventory.css";

function stockStatus(item: Item) {
  if (item.stock <= 0) return { text: "Agotado", tone: "bad" };
  if (item.stock <= item.minimum) return { text: "Por reponer", tone: "warn" };
  return { text: "Disponible", tone: "good" };
}

export function Inventory({
  s,
  run,
  ticket,
  initial = "",
}: {
  s: State;
  run: Run;
  ticket: (folio: string, item: string) => void;
  initial?: string;
}) {
  const [selection, select] = useState<string | null>(() =>
    s.items.some((item) => item.id === initial) ? initial : null,
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const origin = useRef<HTMLButtonElement | HTMLElement | null>(null);
  const register = useRef<HTMLDetailsElement>(null);
  const registerButton = useRef<HTMLElement>(null);
  const item = s.items.find((entry) => entry.id === selection);
  const showHistory = selection === "" || !!item;
  const items = s.items.slice().sort(replenishmentOrder);
  const itemsById = new Map(s.items.map((entry) => [entry.id, entry]));
  const movements = showHistory
    ? s.movements.filter((m) => !item || m.item === item.id)
    : [];

  useLayoutEffect(() => {
    if (showHistory) heading.current?.focus();
  }, [selection, showHistory]);

  function openHistory(id: string, button: HTMLButtonElement) {
    origin.current = button;
    if (selection === id) heading.current?.focus();
    select(id);
  }

  return (
    <div className="inventory report-theme">
      <div className="inventory-layout" data-detail={showHistory}>
        <section
          className="report-panel inventory-stock"
          aria-labelledby="inventory-stock-title"
        >
          <div className="report-panel-head">
            <div>
              <h2 id="inventory-stock-title" tabIndex={-1}>
                Existencias
              </h2>
              {s.readAt && <p>Última lectura de caja · {when(s.readAt)}</p>}
            </div>
            <button
              className="report-action"
              type="button"
              aria-controls="inventory-detail"
              aria-expanded={selection === ""}
              onClick={(event) => openHistory("", event.currentTarget)}
            >
              Historial general
            </button>
          </div>
          <Table
            label="Existencias por artículo"
            headers={["Artículo", "Existencia", "Mínimo", "Estado"]}
            numeric={[1, 2]}
            rowHeader
            rowKeys={items.map(({ id }) => id)}
            empty="Sin artículos de inventario"
            rows={items.map((entry) => [
              <button
                type="button"
                className="report-action inventory-item"
                aria-controls="inventory-detail"
                aria-expanded={selection === entry.id}
                onClick={(event) => openHistory(entry.id, event.currentTarget)}
              >
                {entry.name} <span aria-hidden="true">↗</span>
              </button>,
              `${entry.stock} ${entry.unit}`,
              `${entry.minimum} ${entry.unit}`,
              <ReportStatus {...stockStatus(entry)} />,
            ])}
          />
        </section>
        <aside
          id="inventory-detail"
          className="report-panel inventory-detail"
          aria-labelledby="inventory-detail-title"
          hidden={!showHistory}
        >
          <div className="report-panel-head">
            <h2 id="inventory-detail-title" ref={heading} tabIndex={-1}>
              {item?.name ?? "Historial general"}
            </h2>
            <button
              className="report-action"
              type="button"
              onClick={() => {
                select(null);
                (
                  origin.current ??
                  document.getElementById("inventory-stock-title")
                )?.focus();
              }}
            >
              Cerrar detalle
            </button>
          </div>
          {item && (
            <dl className="inventory-balances">
              <div>
                <dt>Existencia actual</dt>
                <dd>
                  {item.stock} {item.unit}
                </dd>
              </div>
              <div>
                <dt>Mínimo</dt>
                <dd>
                  {item.minimum} {item.unit}
                </dd>
              </div>
              <div>
                <dt>Estado</dt>
                <dd>
                  <ReportStatus {...stockStatus(item)} />
                </dd>
              </div>
            </dl>
          )}
          <h3>Movimientos</h3>
          {movements.length ? (
            <ul className="inventory-movements">
              {movements.map((movement) => {
                const article = itemsById.get(movement.item);
                const unit = article?.unit ?? "";
                const sale = movement.sale;
                return (
                  <li key={movement.seq}>
                    <div className="inventory-movement-line">
                      <strong>
                        {item
                          ? movement.kind
                          : `${article?.name ?? movement.item} · ${movement.kind}`}
                      </strong>
                      <b className="inventory-quantity">
                        {movement.qty > 0 ? "+" : ""}
                        {movement.qty} {unit}
                      </b>
                    </div>
                    <div className="inventory-movement-line report-muted">
                      <span>
                        {when(movement.time)} · {movement.actor}
                      </span>
                      <span>
                        Saldo {movement.balance} {unit}
                      </span>
                    </div>
                    {movement.reason && <p>{movement.reason}</p>}
                    {sale && (
                      <button
                        type="button"
                        className="report-action inventory-folio"
                        onClick={() => ticket(sale, movement.item)}
                      >
                        Ver folio {sale}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="report-empty">
              Sin movimientos {item ? "para este artículo" : "registrados"}.
            </p>
          )}
        </aside>
      </div>
      <details ref={register} className="report-panel inventory-register">
        <summary ref={registerButton}>Registrar movimiento</summary>
        <Form
          title="Compra, merma o conteo"
          submit={async (data) => {
            const id = String(data.get("item"));
            if (
              await run("stock", {
                ...Object.fromEntries(data),
                qty: Number(data.get("qty")),
              })
            ) {
              if (register.current) register.current.open = false;
              origin.current = registerButton.current;
              if (selection === id) heading.current?.focus();
              select(id);
            }
          }}
        >
          <Select
            key={item?.id}
            label="Artículo"
            name="item"
            initial={item?.id}
            choices={s.items.map((entry) => [
              entry.id,
              `${entry.name} · ${entry.pack} = ${entry.factor} ${entry.unit}`,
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
      </details>
    </div>
  );
}
