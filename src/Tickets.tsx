import { useMemo, useRef, useState } from "react";
import { Field, Select, Table } from "./components";
import { ReportStatus } from "./DashboardDetails";
import { asDate, money, when, type Run, type Sale, type State } from "./model";
import "./Tickets.css";

function ticketStatus(sale: Sale) {
  if (sale.approved) return { text: "Cancelada", tone: "bad" };
  if (sale.requested) return { text: "Solicitada", tone: "warn" };
  return { text: "Vigente", tone: "good" };
}

function normalizeFolio(value: string) {
  return value.toLowerCase().replace(/[\s-]/g, "");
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
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState(initial);
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const sales = useMemo(() => {
    const folio = normalizeFolio(query);
    return s.sales.filter(
      (entry) =>
        normalizeFolio(entry.id).includes(folio) &&
        (!status || ticketStatus(entry).text === status),
    );
  }, [s.sales, query, status]);
  const sale = sales.find(({ id }) => id === selected) ?? sales[0];

  return (
    <div className="ticket-view report-theme">
      <div className="ticket-layout">
        <section
          className="report-panel ticket-history"
          aria-labelledby="ticket-history-title"
        >
          <div className="report-panel-head">
            <h2 id="ticket-history-title">Historial de ventas</h2>
            <span className="report-muted" role="status">
              {sales.length} {sales.length === 1 ? "ticket" : "tickets"}
            </span>
          </div>
          <div className="ticket-filters">
            <label>
              Buscar folio
              <input
                type="search"
                placeholder="Folio completo o últimos caracteres"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <label>
              Estado
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="">Todos</option>
                <option>Vigente</option>
                <option>Solicitada</option>
                <option>Cancelada</option>
              </select>
            </label>
          </div>
          <Table
            label="Tickets del historial"
            headers={["Folio", "Fecha", "Total", "Estado"]}
            numeric={[2]}
            rowHeader
            rowKeys={sales.map((entry) => entry.id)}
            empty={
              query || status
                ? "Sin tickets que coincidan con los filtros"
                : "Aún no hay tickets"
            }
            rows={sales.map((entry) => [
              <button
                type="button"
                className="report-action ticket-folio"
                title={entry.id}
                aria-label={`Ver ticket ${entry.id}`}
                aria-current={entry.id === sale?.id ? "true" : undefined}
                onClick={() => {
                  setSelected(entry.id);
                  detailTitle.current?.focus();
                }}
              >
                #{entry.id.slice(-8).toUpperCase()}
              </button>,
              <time dateTime={asDate(entry.time).toISOString()}>
                {when(entry.time)}
              </time>,
              money(entry.total),
              <ReportStatus {...ticketStatus(entry)} />,
            ])}
          />
        </section>
        <section
          className="report-panel ticket-details"
          aria-labelledby="ticket-detail-title"
        >
          <div className="report-panel-head">
            <h2 id="ticket-detail-title" tabIndex={-1} ref={detailTitle}>
              Comprobante
            </h2>
            {sale && (
              <button
                className="primary"
                type="button"
                onClick={() => window.print()}
              >
                Imprimir ticket
              </button>
            )}
          </div>
          {sale ? (
            <>
              <article className="ticket" key={`receipt-${sale.id}`}>
                <div className="ticket-brand">SIGCafe</div>
                <div className="ticket-meta">
                  <strong className="ticket-id" aria-label={`Folio ${sale.id}`}>
                    {sale.id}
                  </strong>
                  <span>{when(sale.time)}</span>
                  <span>
                    Caja {s.box} · {sale.actor}
                  </span>
                </div>
                <ul className="ticket-lines">
                  {s.lines
                    .filter((line) => line.sale === sale.id)
                    .map((line) => (
                      <li key={line.product}>
                        <span>
                          <strong>
                            {line.qty} × {line.name}
                            {line.size && ` · ${line.size}`}
                          </strong>
                          <small>{money(line.price)} c/u</small>
                        </span>
                        <b>{money(line.qty * line.price)}</b>
                      </li>
                    ))}
                </ul>
                <div className="ticket-total">
                  <span>
                    Total <small>{sale.method}</small>
                  </span>
                  <strong>{money(sale.total)}</strong>
                </div>
                {sale.approved && (
                  <p className="ticket-canceled" data-tone="bad">
                    Cancelada · {sale.reason}
                  </p>
                )}
              </article>
              <Cancellation
                key={`cancellation-${sale.id}`}
                sale={sale}
                canApprove={s.role !== "Cajero"}
                run={run}
              />
            </>
          ) : (
            <p className="report-empty">Sin comprobante para mostrar.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function Cancellation({
  sale,
  canApprove,
  run,
}: {
  sale: Sale;
  canApprove: boolean;
  run: Run;
}) {
  if (sale.approved)
    return (
      <p className="report-muted ticket-cancellation">
        Autorizó la cancelación: {sale.approved}
      </p>
    );
  if (sale.requested && !canApprove)
    return (
      <p className="ticket-cancellation">
        <ReportStatus {...ticketStatus(sale)} /> <span>{sale.reason}</span>
      </p>
    );

  return (
    <details
      key={sale.requested ? "approve" : "request"}
      className="ticket-cancellation"
    >
      <summary>
        {sale.requested
          ? "Revisar solicitud de cancelación"
          : "Solicitar cancelación"}
      </summary>
      {sale.requested ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void run("approve", {
              sale: sale.id,
              returned: data.get("returned") === "sí",
            });
          }}
        >
          <p className="report-muted">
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
          <button className="primary" type="submit">
            Autorizar cancelación
          </button>
        </form>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run("request", {
              sale: sale.id,
              reason: new FormData(event.currentTarget).get("reason"),
            });
          }}
        >
          <Field name="reason" label="Motivo" />
          <button type="submit">Enviar solicitud</button>
        </form>
      )}
    </details>
  );
}
