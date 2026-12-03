import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Table } from "./components";
import {
  money,
  shiftDifference,
  shiftExpected,
  when,
  type Item,
  type Shift,
} from "./model";
import {
  chartIntervals,
  type DateRange,
  type Drilldown,
  type PaymentRow,
  type ReportSummary,
} from "./report";
import { chartValue } from "./SalesChart";

export type ReportLinks = {
  ticket: (id: string) => void;
  inventory: (id?: string) => void;
  shifts: (id: string) => void;
};

export const displayMoney = (amount: number | null) =>
  amount == null ? "—" : money(amount);
export function cutStatus(shift: Shift) {
  const difference = shiftDifference(shift);
  if (!shift.closed) return { text: "Turno abierto", tone: "neutral" };
  if (difference == null)
    return { text: "Sin diferencia registrada", tone: "neutral" };
  if (difference === 0) return { text: "Cuadrado", tone: "good" };
  return difference < 0
    ? { text: "Faltante", tone: "bad" }
    : { text: "Sobrante", tone: "warn" };
}

export function ReportStatus({ text, tone }: { text: string; tone: string }) {
  const mark =
    tone === "good" ? "✓" : tone === "warn" || tone === "bad" ? "!" : "•";
  return (
    <span className="report-status" data-tone={tone}>
      <span aria-hidden="true">{mark}</span>
      {text}
    </span>
  );
}

export function CutDetail({
  shift,
  openShifts,
}: {
  shift: Shift;
  openShifts?: ReportLinks["shifts"];
}) {
  return (
    <>
      <p className="report-muted">
        {shift.actor} · Apertura {when(shift.opened)}
        {shift.closed
          ? ` · Cierre ${when(shift.closed)}`
          : " · Pendiente de conteo"}
      </p>
      <div className="report-detail-cash">
        {(
          [
            ["Fondo inicial", shift.opening],
            ["Cobros en efectivo", shift.cash],
            ["Devoluciones en efectivo", shift.refunds],
            ["Retiros", shift.withdrawn],
            ["Efectivo esperado", shiftExpected(shift)],
            ["Efectivo contado", shift.counted],
            ["Diferencia", shiftDifference(shift)],
            ["Cobrado con tarjeta", shift.card],
          ] as const
        ).map(([label, amount]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{displayMoney(amount)}</strong>
          </div>
        ))}
      </div>
      {openShifts && (
        <button
          type="button"
          className="report-action report-action--accent"
          onClick={() => openShifts(shift.id)}
        >
          Ir a Turnos y cortes <span aria-hidden="true">↗</span>
        </button>
      )}
    </>
  );
}

function SalesDetail({
  rows,
  summary,
  dateLabel,
  empty,
  openTicket,
}: {
  rows: PaymentRow[];
  summary: ReportSummary;
  dateLabel: string;
  empty: string;
  openTicket?: ReportLinks["ticket"];
}) {
  const [selected, setSelected] = useState("");
  const ticketHeading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const lastFolio = useRef("");
  const sale = rows.find((row) => row.sale.id === selected)?.sale;
  useLayoutEffect(() => {
    if (selected) ticketHeading.current?.focus();
  }, [selected]);

  if (sale)
    return (
      <article className="report-ticket">
        <h2 ref={ticketHeading} tabIndex={-1}>
          Ticket {sale.id}
        </h2>
        <p className="report-muted">
          {when(sale.time)} · {sale.actor} · {sale.method}
        </p>
        <Table
          label="Partidas del ticket"
          headers={[
            "Producto",
            "Presentación",
            "Unidades",
            "Precio",
            "Importe",
          ]}
          numeric={[2, 3, 4]}
          rows={(summary.linesBySale.get(sale.id) ?? []).map((line) => [
            line.name,
            line.size,
            line.qty,
            money(line.price),
            money(line.qty * line.price),
          ])}
        />
        <p className="report-ticket-total">
          Total <strong>{money(sale.total)}</strong>
        </p>
        {sale.approved && (
          <p>
            Cancelada por {sale.approved}
            {sale.reason ? ` · ${sale.reason}` : ""}
          </p>
        )}
        {!sale.approved && sale.requested && (
          <p>
            Cancelación solicitada por {sale.requested}
            {sale.reason ? ` · ${sale.reason}` : ""}
          </p>
        )}
        {openTicket && (
          <button
            type="button"
            className="report-action report-action--accent"
            onClick={() => openTicket(sale.id)}
          >
            Abrir en Tickets <span aria-hidden="true">↗</span>
          </button>
        )}
        <button
          type="button"
          className="report-action"
          onClick={() => {
            setSelected("");
            requestAnimationFrame(() => trigger.current?.focus());
          }}
        >
          Volver a folios
        </button>
      </article>
    );

  return (
    <Table
      label="Folios del período"
      headers={["Folio", dateLabel, "Medio", "Importe", "Estado"]}
      numeric={[3]}
      rowKeys={rows.map(({ sale, time }) => `${sale.id}/${time}`)}
      empty={empty}
      rows={rows.map(({ sale: row, time }) => [
        <button
          key={row.id}
          ref={row.id === lastFolio.current ? trigger : undefined}
          type="button"
          className="report-action report-folio"
          onClick={() => {
            lastFolio.current = row.id;
            setSelected(row.id);
          }}
        >
          {row.id}
        </button>,
        when(time),
        row.method,
        money(row.total),
        row.approved
          ? `Cancelada por ${row.approved}${row.reason ? ` · ${row.reason}` : ""}`
          : row.requested
            ? "Cancelación solicitada"
            : "Vigente",
      ])}
    />
  );
}

function StockDetail({
  items,
  openInventory,
}: {
  items: Item[];
  openInventory?: ReportLinks["inventory"];
}) {
  return (
    <Table
      label="Artículos por reponer"
      headers={["Artículo", "Existencia", "Mínimo", "Estado"]}
      numeric={[1, 2]}
      rowHeader
      rowKeys={items.map(({ id }) => id)}
      empty="Ningún artículo requiere reposición"
      rows={items.map((item) => [
        openInventory ? (
          <button
            type="button"
            className="report-action"
            onClick={() => openInventory(item.id)}
          >
            {item.name} <span aria-hidden="true">↗</span>
          </button>
        ) : (
          item.name
        ),
        `${item.stock} ${item.unit}`,
        `${item.minimum} ${item.unit}`,
        <ReportStatus
          text={
            item.stock <= 0
              ? "Agotado"
              : item.stock < item.minimum
                ? "Bajo el mínimo"
                : "En el mínimo"
          }
          tone={item.stock <= 0 ? "bad" : "warn"}
        />,
      ])}
    />
  );
}

export function DashboardDetails({
  detail,
  close,
  summary,
  cuts,
  range,
  asOf,
  now,
  links,
}: {
  detail: Drilldown | null;
  close: () => void;
  summary: ReportSummary;
  cuts: Shift[];
  range: DateRange;
  asOf: string | null;
  now: string;
  links?: ReportLinks;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const open = detail !== null;
  useLayoutEffect(() => {
    if (open && dialog.current && !dialog.current.open)
      dialog.current.showModal();
  }, [open]);

  function sales(
    rows: PaymentRow[],
    title: string,
    empty: string,
    dateLabel = "Fecha del cobro",
  ) {
    return {
      title,
      body: (
        <SalesDetail
          rows={rows}
          summary={summary}
          dateLabel={dateLabel}
          empty={empty}
          openTicket={links?.ticket}
        />
      ),
    };
  }

  function content(): { title: string; body: ReactNode } {
    switch (detail?.kind) {
      case "sales":
        return sales(
          summary.active.map((sale) => ({ sale, time: sale.time })),
          "Ventas del período",
          "Sin ventas",
        );
      case "cancellations":
        return sales(
          summary.cancellations.map((sale) => ({ sale, time: sale.time })),
          "Cancelaciones",
          "Sin cancelaciones",
          "Fecha de venta original",
        );
      case "interval": {
        const rows = summary.byInterval.get(detail.key)?.sales ?? [];
        return sales(
          rows.map((sale) => ({ sale, time: sale.time })),
          `Tickets · ${detail.key.replace("T", " · ")}`,
          "Sin tickets en este intervalo",
        );
      }
      case "payment": {
        const payment = summary.payments.find(
          (entry) => entry.method === detail.method,
        );
        const rows = detail.refunded ? payment?.refunded : payment?.charged;
        return sales(
          rows ?? [],
          `${detail.refunded ? "Devoluciones" : "Cobros"} · ${detail.method}`,
          "Sin movimientos",
          detail.refunded ? "Fecha de devolución" : "Fecha del cobro",
        );
      }
      case "product": {
        const product = summary.products.find(
          (entry) => entry.key === detail.key,
        );
        return sales(
          Array.from(product?.sales.values() ?? [], (sale) => ({
            sale,
            time: sale.time,
          })),
          product ? `${product.name} · ${product.size}` : "Producto",
          "Sin ventas de este producto",
        );
      }
      case "cut": {
        const shift = cuts.find((entry) => entry.id === detail.key);
        return {
          title: "Detalle del turno",
          body: shift ? (
            <CutDetail shift={shift} openShifts={links?.shifts} />
          ) : (
            <p>Este turno ya no está en el período.</p>
          ),
        };
      }
      case "stock":
        return {
          title: "Existencias por reponer",
          body: (
            <StockDetail
              items={summary.stock}
              openInventory={links?.inventory}
            />
          ),
        };
      case "waste": {
        const waste = summary.waste.find((entry) => entry.key === detail.key);
        return {
          title: waste ? `Merma · ${waste.name}` : "Movimientos de merma",
          body: (
            <>
              <Table
                label="Movimientos de merma"
                headers={["Fecha", "Motivo", "Cantidad", "Responsable"]}
                numeric={[2]}
                empty="Sin mermas"
                rows={(waste?.movements ?? []).map((movement) => [
                  when(movement.time),
                  movement.reason,
                  `${-movement.qty} ${waste?.unit ?? ""}`,
                  movement.actor,
                ])}
              />
              {links && waste && (
                <button
                  type="button"
                  className="report-action report-action--accent"
                  onClick={() => links.inventory(waste.item)}
                >
                  Abrir en Inventario <span aria-hidden="true">↗</span>
                </button>
              )}
            </>
          ),
        };
      }
      case "chart": {
        const intervals = chartIntervals(
          range,
          detail.page,
          summary.byInterval,
          asOf,
          now,
        );
        return {
          title: "Datos de la gráfica",
          body: (
            <Table
              label="Ventas por intervalo"
              headers={[
                range.from === range.to ? "Hora" : "Día",
                "Ventas netas",
                "Tickets",
              ]}
              numeric={[1, 2]}
              rowHeader
              rows={intervals.map((interval) => [
                interval.label,
                chartValue(interval),
                interval.state === "known" ? interval.tickets : "—",
              ])}
            />
          ),
        };
      }
      default:
        return { title: "Detalle", body: null };
    }
  }

  const { title, body } = content();
  return (
    <dialog
      ref={dialog}
      className="report-dialog"
      aria-labelledby={heading}
      onClose={close}
    >
      <div className="report-dialog-head">
        <h1 id={heading}>{title}</h1>
        <form method="dialog">
          <button
            type="submit"
            className="report-action"
            aria-label="Cerrar detalle"
            autoFocus
          >
            ×
          </button>
        </form>
      </div>
      {body}
    </dialog>
  );
}
