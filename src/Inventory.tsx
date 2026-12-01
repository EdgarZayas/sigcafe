import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Table } from "./components";
import { StockMovementForm } from "./StockMovementForm";
import { ReportStatus } from "./DashboardDetails";
import { localDate, when, type Item, type Run, type State } from "./model";
import { replenishmentOrder } from "./report";
import "./Inventory.css";

const stockStatuses = {
  out: { text: "Agotado", tone: "bad" },
  low: { text: "Por reponer", tone: "warn" },
  available: { text: "Disponible", tone: "good" },
};
const filters = [
  {
    id: "out",
    label: "Agotados",
    tone: "bad",
    empty: "Sin artículos agotados",
  },
  {
    id: "low",
    label: "Por reponer",
    tone: "warn",
    empty: "Sin artículos por reponer",
  },
  {
    id: "waste",
    label: "Mermas de hoy",
    tone: "warn",
    empty: "Sin mermas registradas hoy",
  },
] as const;
type StockFilter = (typeof filters)[number]["id"];

function stockState(item: Item) {
  if (item.stock <= 0) return "out";
  return item.stock <= item.minimum ? "low" : "available";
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
  const [registerOpen, setRegisterOpen] = useState(false);
  const [filter, setFilter] = useState<StockFilter | null>(null);
  const [today, setToday] = useState(() => localDate(new Date()));
  const heading = useRef<HTMLHeadingElement>(null);
  const origin = useRef<HTMLButtonElement | HTMLElement | null>(null);
  const register = useRef<HTMLDetailsElement>(null);
  const registerButton = useRef<HTMLElement>(null);
  const item = s.items.find((entry) => entry.id === selection);
  const showHistory = selection === "" || !!item;
  const items = s.items.slice().sort(replenishmentOrder);
  const itemsById = new Map(s.items.map((entry) => [entry.id, entry]));
  const wasteToday = useMemo(() => {
    const totals = new Map<string, number>();
    for (const movement of s.movements) {
      if (movement.kind !== "Merma" || localDate(movement.time) !== today)
        continue;
      totals.set(
        movement.item,
        (totals.get(movement.item) ?? 0) - movement.qty,
      );
    }
    return totals;
  }, [s.movements, today]);
  const filteredItems = {
    out: items.filter((entry) => stockState(entry) === "out"),
    low: items.filter((entry) => stockState(entry) === "low"),
    waste: items.filter((entry) => wasteToday.has(entry.id)),
  };
  const visibleItems = filter ? filteredItems[filter] : items;
  const activeFilter = filters.find(({ id }) => id === filter);
  const showWaste = filter === "waste";
  const movements = showHistory
    ? s.movements.filter((m) => !item || m.item === item.id)
    : [];

  useLayoutEffect(() => {
    if (showHistory) heading.current?.focus();
  }, [selection, showHistory]);

  useEffect(() => {
    const timer = window.setInterval(
      () => setToday(localDate(new Date())),
      30_000,
    );
    return () => window.clearInterval(timer);
  }, []);

  function openHistory(id: string, button: HTMLButtonElement) {
    origin.current = button;
    if (selection === id) heading.current?.focus();
    select(id);
  }

  return (
    <div className="inventory report-theme">
      <div
        className="inventory-filters"
        role="group"
        aria-label="Filtrar existencias"
      >
        {filters.map(({ id, label, tone }) => (
          <button
            key={id}
            type="button"
            className="report-metric inventory-filter"
            aria-pressed={filter === id}
            aria-controls="inventory-stock"
            onClick={() => {
              const next = filter === id ? null : id;
              setFilter(next);
              if (
                item &&
                next &&
                !filteredItems[next].some(({ id }) => id === item.id)
              )
                select(null);
            }}
          >
            <span>{label}</span>
            <strong data-tone={tone}>{filteredItems[id].length}</strong>
            <small>
              {filteredItems[id].length === 1 ? "artículo" : "artículos"}
            </small>
          </button>
        ))}
      </div>
      <div className="inventory-layout" data-detail={showHistory}>
        <section
          id="inventory-stock"
          className="report-panel inventory-stock"
          aria-labelledby="inventory-stock-title"
        >
          <div className="report-panel-head">
            <div>
              <h2 id="inventory-stock-title" tabIndex={-1}>
                Existencias
              </h2>
              {s.readAt && <p>Última lectura de caja · {when(s.readAt)}</p>}
              {activeFilter && (
                <p role="status">
                  {activeFilter.label} · {visibleItems.length}{" "}
                  {visibleItems.length === 1 ? "artículo" : "artículos"}
                </p>
              )}
            </div>
            {filter && (
              <button
                className="report-action"
                type="button"
                onClick={(event) => {
                  const activeButton = event.currentTarget
                    .closest(".inventory")
                    ?.querySelector<HTMLButtonElement>(
                      ".inventory-filter[aria-pressed='true']",
                    );
                  setFilter(null);
                  activeButton?.focus();
                }}
              >
                Ver todos
              </button>
            )}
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
            headers={[
              "Artículo",
              "Existencia",
              "Mínimo",
              ...(showWaste ? ["Merma de hoy"] : []),
              "Estado",
            ]}
            numeric={showWaste ? [1, 2, 3] : [1, 2]}
            rowHeader
            rowKeys={visibleItems.map(({ id }) => id)}
            empty={activeFilter?.empty ?? "Sin artículos de inventario"}
            rows={visibleItems.map((entry) => [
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
              ...(showWaste
                ? [`${wasteToday.get(entry.id)} ${entry.unit}`]
                : []),
              <ReportStatus {...stockStatuses[stockState(entry)]} />,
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
                  <ReportStatus {...stockStatuses[stockState(item)]} />
                </dd>
              </div>
            </dl>
          )}
          {item && (
            <button
              type="button"
              className="report-action"
              onClick={() => {
                const panel = register.current;
                if (!panel) return;
                if (panel.open)
                  panel
                    .querySelector<HTMLInputElement>(
                      'input[name="qty"], input[type="search"]',
                    )
                    ?.focus();
                else panel.open = true;
              }}
            >
              Registrar movimiento de este artículo
            </button>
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
      <details
        ref={register}
        className="report-panel inventory-register"
        onToggle={(event) => setRegisterOpen(event.currentTarget.open)}
      >
        <summary ref={registerButton}>Registrar movimiento</summary>
        {registerOpen && (
          <StockMovementForm
            items={s.items}
            initial={item?.id}
            save={async (data) => {
              if (await run("stock", data)) {
                if (register.current) register.current.open = false;
                origin.current = registerButton.current;
                if (selection === data.item) heading.current?.focus();
                select(data.item);
              }
            }}
          />
        )}
      </details>
    </div>
  );
}
