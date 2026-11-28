import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Table } from "./components";
import {
  cutStatus,
  DashboardDetails,
  displayMoney,
  ReportStatus,
  type ReportLinks,
} from "./DashboardDetails";
import {
  asDate,
  localDate,
  money,
  shiftDifference,
  shiftExpected,
  when,
  type Shift,
} from "./model";
import { SalesChart } from "./SalesChart";
import { SidebarIcon } from "./SidebarIcon";
import {
  chartIntervals,
  chartPageCount,
  matchingShifts,
  reportDayLabel,
  reportRange,
  summarizeReport,
  validReportRange,
  type DateRange,
  type Drilldown,
  type Report,
  type ReportFilters,
  type ReportSummary,
} from "./report";
import "./Dashboard.css";

export type ReportContext =
  | {
      origin: "local";
      readAt: string;
      connection: string;
      pending: number;
      lastSync: string | null;
      user: string;
      role: string;
    }
  | { origin: "remote"; receivedAt: string | null; lastContact: string };

function DetailButton({
  children,
  onClick,
  accent = false,
}: {
  children: ReactNode;
  onClick: () => void;
  accent?: boolean;
}) {
  return (
    <button
      type="button"
      className={`report-action${accent ? " report-action--accent" : ""}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function ReportHeading({
  box,
  context,
  range,
  now,
}: {
  box: string;
  context: ReportContext;
  range: DateRange;
  now: string;
}) {
  const stale =
    context.origin === "remote" &&
    asDate(now).getTime() - asDate(context.lastContact).getTime() > 90_000;
  return (
    <div className="report-hero">
      <div className="report-hero-light" aria-hidden="true" />
      <div className="report-hero-title">
        <h1>Resumen de operación</h1>
        <p>
          {reportDayLabel(range.from)}
          {range.to !== range.from ? ` – ${reportDayLabel(range.to)}` : ""}
        </p>
      </div>
      <div className="report-hero-context">
        <div className="report-hero-state">
          <strong title={box}>
            Caja{" "}
            {context.origin === "remote" ? box : box.slice(-6).toUpperCase()}
          </strong>
          {context.origin === "local" ? (
            <ReportStatus
              text={context.connection}
              tone={
                context.connection === "Conectada"
                  ? "good"
                  : context.pending
                    ? "warn"
                    : "neutral"
              }
            />
          ) : (
            <ReportStatus
              text={stale ? "Actualización pendiente" : "Contacto reciente"}
              tone={stale ? "warn" : "good"}
            />
          )}
        </div>
        {context.origin === "local" ? (
          <div className="report-hero-meta">
            <span>
              Datos guardados en esta caja · {context.pending}{" "}
              {context.pending === 1
                ? "movimiento pendiente"
                : "movimientos pendientes"}
            </span>
            <span>
              {context.lastSync
                ? `Última sincronización · ${when(context.lastSync)}`
                : "Sin envíos confirmados"}
            </span>
            <span>
              {context.user} · {context.role}
            </span>
          </div>
        ) : (
          <div className="report-hero-meta">
            <span>
              {context.receivedAt
                ? `Datos recibidos · ${when(context.receivedAt)}`
                : "Hora de recepción no disponible"}
            </span>
            <span>Último contacto · {when(context.lastContact)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function ReportFilterBar({
  filters,
  change,
  range,
  shifts,
  boxControl,
}: {
  filters: ReportFilters;
  change: (filters: ReportFilters) => void;
  range: DateRange;
  shifts: Shift[];
  boxControl?: ReactNode;
}) {
  const [draft, setDraft] = useState<DateRange | null>(null);
  const [error, setError] = useState(false);
  const editing = draft ?? range;
  return (
    <div className="report-filters">
      {boxControl}
      <div className="report-presets" aria-label="Período rápido" role="group">
        {(["today", "week"] as const).map((period) => (
          <button
            key={period}
            type="button"
            aria-pressed={filters.period === period}
            onClick={() => {
              change({ ...filters, period });
              setDraft(null);
              setError(false);
            }}
          >
            {period === "today" ? "Hoy" : "Últimos 7 días"}
          </button>
        ))}
      </div>
      <form
        className="report-date-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!validReportRange(editing)) {
            setError(true);
            return;
          }
          change({ ...filters, period: editing });
          setDraft(null);
          setError(false);
        }}
      >
        <label>
          Desde
          <input
            type="date"
            value={editing.from}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "report-period-error" : undefined}
            onChange={(event) => {
              setDraft({ ...editing, from: event.target.value });
              setError(false);
            }}
          />
        </label>
        <label>
          Hasta
          <input
            type="date"
            value={editing.to}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "report-period-error" : undefined}
            onChange={(event) => {
              setDraft({ ...editing, to: event.target.value });
              setError(false);
            }}
          />
        </label>
        <button type="submit">Aplicar</button>
        {error && (
          <p
            id="report-period-error"
            className="report-filter-error"
            role="alert"
          >
            Elige un rango válido. La fecha inicial debe ser igual o anterior a
            la final.
          </p>
        )}
      </form>
      <label className="report-shift-select">
        Turno
        <select
          value={filters.shift}
          onChange={(event) =>
            change({ ...filters, shift: event.target.value })
          }
        >
          <option value="">Todos los turnos</option>
          {shifts.map((shift) => (
            <option key={shift.id} value={shift.id}>
              {shift.actor} · {when(shift.opened)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function Metrics({
  summary,
  covered,
  open,
}: {
  summary: ReportSummary;
  covered: boolean;
  open: (detail: Drilldown) => void;
}) {
  const known =
    covered || summary.active.length > 0 || summary.cancellations.length > 0;
  const metrics = [
    {
      name: "Ventas netas",
      value: known ? money(summary.total) : "—",
      icon: "chart",
      action: "Ver ventas",
      kind: "sales",
    },
    {
      name: "Tickets vigentes",
      value: known ? summary.active.length : "—",
      icon: "file",
    },
    {
      name: "Ticket promedio",
      value: !known
        ? "Sin datos"
        : summary.active.length
          ? money(Math.round(summary.total / summary.active.length))
          : "Sin ventas",
      icon: "coins",
    },
    {
      name: "Cancelaciones",
      value: known ? summary.cancellations.length : "—",
      icon: "book",
      action: "Ver cancelaciones",
      kind: "cancellations",
    },
  ] as const;
  return (
    <dl className="report-metrics">
      {metrics.map((metric, index) => (
        <div
          className="report-metric"
          data-featured={index === 0}
          key={metric.name}
        >
          <dt>
            {metric.name}
            <span className="report-metric-icon">
              <SidebarIcon name={metric.icon} />
            </span>
          </dt>
          <dd>{metric.value}</dd>
          {"kind" in metric && (
            <dd className="report-metric-action">
              <DetailButton onClick={() => open({ kind: metric.kind })}>
                {metric.action} <span aria-hidden="true">↗</span>
              </DetailButton>
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

function RegisterPanel({
  shift,
  scope,
  open,
}: {
  shift?: Shift;
  scope: string;
  open: (detail: Drilldown) => void;
}) {
  const previous = useRef<{ scope: string; signature: string } | null>(null);
  const [flash, setFlash] = useState(0);
  const signature = shift
    ? [shift.id, shift.closed, shiftExpected(shift), shift.counted].join(":")
    : "";
  useEffect(() => {
    if (
      previous.current?.scope === scope &&
      previous.current.signature !== signature &&
      signature
    )
      setFlash((version) => version + 1);
    previous.current = { scope, signature };
  }, [scope, signature]);

  return (
    <section className="report-panel report-register">
      {flash > 0 && (
        <span
          className="report-register-flash"
          aria-hidden="true"
          key={flash}
        />
      )}
      <div className="report-panel-head">
        <h2>Estado de caja</h2>
        {shift && <ReportStatus {...cutStatus(shift)} />}
      </div>
      {shift ? (
        <>
          <p className="report-register-meta">
            {shift.actor} ·{" "}
            {shift.closed
              ? `Cierre ${when(shift.closed)}`
              : `Apertura ${when(shift.opened)}`}
          </p>
          <dl className="report-cash">
            <div>
              <dt>Esperado</dt>
              <dd>{displayMoney(shiftExpected(shift))}</dd>
            </div>
            <div>
              <dt>Contado</dt>
              <dd>{displayMoney(shift.counted)}</dd>
            </div>
            <div>
              <dt>Diferencia</dt>
              <dd data-tone={cutStatus(shift).tone}>
                {displayMoney(shiftDifference(shift))}
              </dd>
            </div>
          </dl>
          <div className="report-panel-foot">
            <span>
              {shift.closed ? "Turno completo" : "Pendiente de conteo"}
            </span>
            <DetailButton onClick={() => open({ kind: "cut", key: shift.id })}>
              Ver corte <span aria-hidden="true">↗</span>
            </DetailButton>
          </div>
        </>
      ) : (
        <p className="report-empty">Sin cortes en el período</p>
      )}
    </section>
  );
}

function Replenishment({
  summary,
  hasItems,
  asOf,
  remote,
  open,
}: {
  summary: ReportSummary;
  hasItems: boolean;
  asOf: string | null;
  remote: boolean;
  open: () => void;
}) {
  const { stock } = summary;
  return (
    <section className="report-panel report-replenishment">
      <div className="report-panel-head">
        <h2>Reposición prioritaria</h2>
        {stock.length > 0 && (
          <ReportStatus
            text={`${stock.length} ${stock.length === 1 ? "artículo" : "artículos"}`}
            tone="warn"
          />
        )}
      </div>
      {stock.length ? (
        <ul className="report-stock-list">
          {stock.slice(0, 2).map((item) => (
            <li key={item.id}>
              <span className="report-stock-icon">
                <SidebarIcon name="package" />
              </span>
              <span className="report-stock-name">
                <strong>{item.name}</strong>
                <small>
                  Mínimo {item.minimum} {item.unit}
                </small>
              </span>
              <b data-tone={item.stock <= 0 ? "bad" : "warn"}>
                {item.stock} {item.unit}
              </b>
            </li>
          ))}
        </ul>
      ) : (
        <p className="report-empty">
          {hasItems ? "Existencias al día" : "Sin datos de inventario"}
        </p>
      )}
      <div className="report-panel-foot">
        <span>
          {asOf
            ? `${remote ? "Recepción" : "Lectura"} · ${when(asOf)}`
            : "Hora de recepción no disponible"}
        </span>
        {stock.length > 0 && (
          <DetailButton onClick={open}>
            Ver existencias <span aria-hidden="true">↗</span>
          </DetailButton>
        )}
      </div>
    </section>
  );
}

function ReportTables({
  summary,
  cuts,
  covered,
  filteredByShift,
  open,
}: {
  summary: ReportSummary;
  cuts: Shift[];
  covered: boolean;
  filteredByShift: boolean;
  open: (detail: Drilldown) => void;
}) {
  return (
    <div className="report-tables">
      <section className="report-panel report-table-cuts">
        <div className="report-panel-head">
          <div>
            <h2>Cortes de caja</h2>
            <p>Los importes corresponden al turno completo.</p>
          </div>
        </div>
        <Table
          label="Cortes del período"
          headers={[
            "Responsable",
            "Apertura / cierre",
            "Estado",
            "Esperado",
            "Contado",
            "Diferencia",
          ]}
          numeric={[3, 4, 5]}
          rowHeader
          rowKeys={cuts.map(({ id }) => id)}
          empty="Sin cortes en el período"
          rows={cuts.map((shift) => [
            <DetailButton onClick={() => open({ kind: "cut", key: shift.id })}>
              {shift.actor} <span aria-hidden="true">↗</span>
            </DetailButton>,
            <span className="report-table-date">
              {when(shift.opened)}
              {shift.closed && <small>{when(shift.closed)}</small>}
            </span>,
            <ReportStatus {...cutStatus(shift)} />,
            displayMoney(shiftExpected(shift)),
            displayMoney(shift.counted),
            <span data-tone={cutStatus(shift).tone}>
              {displayMoney(shiftDifference(shift))}
            </span>,
          ])}
        />
      </section>
      <section className="report-panel report-table-payments">
        <div className="report-panel-head">
          <h2>Formas de pago</h2>
          <SidebarIcon name="coins" />
        </div>
        <Table
          label="Cobros y devoluciones"
          headers={["Medio", "Cobrado", "Devuelto"]}
          numeric={[1, 2]}
          rowHeader
          rows={summary.payments.map(({ method, charged, refunded }) => [
            method,
            charged.length ? (
              <DetailButton
                onClick={() =>
                  open({ kind: "payment", method, refunded: false })
                }
              >
                {money(charged.reduce((sum, row) => sum + row.sale.total, 0))}
              </DetailButton>
            ) : covered ? (
              money(0)
            ) : (
              "—"
            ),
            refunded.length ? (
              <DetailButton
                onClick={() =>
                  open({ kind: "payment", method, refunded: true })
                }
              >
                {money(refunded.reduce((sum, row) => sum + row.sale.total, 0))}
              </DetailButton>
            ) : covered ? (
              money(0)
            ) : (
              "—"
            ),
          ])}
        />
      </section>
      <section className="report-panel">
        <div className="report-panel-head">
          <h2>Productos más vendidos</h2>
          <SidebarIcon name="package" />
        </div>
        <Table
          label="Productos más vendidos"
          headers={["Producto", "Unidades", "Importe"]}
          numeric={[1, 2]}
          rowHeader
          rowKeys={summary.products.map(({ key }) => key)}
          empty="Sin productos vendidos"
          rows={summary.products.map((product) => [
            <DetailButton
              onClick={() => open({ kind: "product", key: product.key })}
            >
              {[product.name, product.size].filter(Boolean).join(" · ")}{" "}
              <span aria-hidden="true">↗</span>
            </DetailButton>,
            product.units,
            money(product.amount),
          ])}
        />
      </section>
      <section className="report-panel">
        <div className="report-panel-head">
          <div>
            <h2>Mermas</h2>
            {filteredByShift && <p>Durante el horario del turno.</p>}
          </div>
        </div>
        <Table
          label="Mermas registradas"
          headers={["Artículo", "Motivo", "Cantidad"]}
          numeric={[2]}
          rowHeader
          rowKeys={summary.waste.map(({ key }) => key)}
          empty="Sin mermas en el período"
          rows={summary.waste.map((waste) => [
            <DetailButton
              onClick={() => open({ kind: "waste", key: waste.key })}
            >
              {waste.name} <span aria-hidden="true">↗</span>
            </DetailButton>,
            waste.reason,
            `${waste.quantity} ${waste.unit}`,
          ])}
        />
      </section>
    </div>
  );
}

export function Dashboard({
  report,
  context,
  filters,
  onFiltersChange,
  links,
  boxControl,
  notice,
}: {
  report: Report;
  context: ReportContext;
  filters: ReportFilters;
  onFiltersChange: (filters: ReportFilters) => void;
  links?: ReportLinks;
  boxControl?: ReactNode;
  notice?: ReactNode;
}) {
  const [now, setNow] = useState(() => new Date().toISOString());
  const [detail, setDetail] = useState<Drilldown | null>(null);
  const [filterChanges, setFilterChanges] = useState(0);
  const [chartPage, setChartPage] = useState<{
    scope: string;
    page: number;
  } | null>(null);
  useEffect(() => {
    const timer = window.setInterval(
      () => setNow(new Date().toISOString()),
      30_000,
    );
    return () => window.clearInterval(timer);
  }, []);

  const today = localDate(now);
  const range = useMemo(
    () => reportRange(filters.period, today),
    [filters.period, today],
  );
  const shifts = useMemo(
    () => matchingShifts(report.shifts, range, today),
    [report.shifts, range, today],
  );
  const shift = shifts.find((entry) => entry.id === filters.shift);
  const cuts = shift ? [shift] : shifts;
  const displayCut = cuts.find((entry) => !entry.closed) ?? cuts[0];
  const summary = useMemo(
    () => summarizeReport(report, range, shift),
    [report, range, shift],
  );
  const scope = `${report.box}/${range.from}/${range.to}/${shift?.id ?? ""}`;
  const asOf = context.origin === "local" ? context.readAt : context.receivedAt;
  const covered = !!asOf && localDate(asOf) >= range.from;
  const pages = chartPageCount(range);
  const page = chartPage?.scope === scope ? chartPage.page : pages - 1;
  const intervals = chartIntervals(range, page, summary.byInterval, asOf, now);
  const max = useMemo(() => {
    let peak = 0;
    for (const interval of summary.byInterval.values())
      peak = Math.max(peak, interval.amount);
    return peak;
  }, [summary.byInterval]);

  useEffect(() => {
    if (filters.shift && !shift) onFiltersChange({ ...filters, shift: "" });
  }, [filters, shift, onFiltersChange]);

  return (
    <div className="report-dashboard">
      <ReportHeading
        box={report.box}
        context={context}
        range={range}
        now={now}
      />
      {notice}
      <ReportFilterBar
        filters={{ ...filters, shift: shift?.id ?? "" }}
        change={(next) => {
          setFilterChanges((count) => count + 1);
          onFiltersChange(next);
        }}
        range={range}
        shifts={shifts}
        boxControl={boxControl}
      />
      <Metrics summary={summary} covered={covered} open={setDetail} />
      <div className="report-overview">
        <SalesChart
          intervals={intervals}
          max={max}
          hasSales={summary.active.length > 0}
          hourly={range.from === range.to}
          coverage={asOf}
          remote={context.origin === "remote"}
          page={page}
          pages={pages}
          setPage={(next) => {
            setFilterChanges((count) => count + 1);
            setChartPage({ scope, page: next });
          }}
          updated={filterChanges > 0}
          scope={`${scope}/${page}`}
          openTickets={(key) => setDetail({ kind: "interval", key })}
          openTable={() => setDetail({ kind: "chart", page })}
        />
        <RegisterPanel shift={displayCut} scope={scope} open={setDetail} />
        <Replenishment
          summary={summary}
          hasItems={report.items.length > 0}
          asOf={asOf}
          remote={context.origin === "remote"}
          open={() => setDetail({ kind: "stock" })}
        />
      </div>
      <ReportTables
        summary={summary}
        cuts={cuts}
        covered={covered}
        filteredByShift={!!shift}
        open={setDetail}
      />
      <DashboardDetails
        detail={detail}
        close={() => setDetail(null)}
        summary={summary}
        cuts={cuts}
        range={range}
        asOf={asOf}
        now={now}
        links={links}
      />
    </div>
  );
}
