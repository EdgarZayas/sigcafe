import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { money, when } from "./model";
import type { ChartInterval } from "./report";

const compactPesos = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
  notation: "compact",
  maximumFractionDigits: 1,
});

function axisLabel(value: number) {
  if (value === 0) return "$0";
  if (value < 100) return money(value);
  return compactPesos.format(value / 100);
}

function axisStep(max: number) {
  const raw = max / 4 || 2_500;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const factor =
    [1, 2, 2.5, 5, 10].find((value) => value * magnitude >= raw) ?? 10;
  return Math.max(1, Math.ceil(factor * magnitude));
}

export function chartValue(interval: ChartInterval) {
  if (interval.state === "future") return "Aún no inicia";
  if (interval.state === "unknown") return "Sin datos recibidos";
  return money(interval.amount);
}

export function SalesChart({
  intervals,
  max,
  hasSales,
  hourly,
  coverage,
  remote,
  page,
  pages,
  setPage,
  scope,
  updated,
  openTickets,
  openTable,
}: {
  intervals: ChartInterval[];
  max: number;
  hasSales: boolean;
  hourly: boolean;
  coverage: string | null;
  remote: boolean;
  page: number;
  pages: number;
  setPage: (page: number) => void;
  scope: string;
  updated: boolean;
  openTickets: (interval: string) => void;
  openTable: () => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState("");
  const [focused, setFocused] = useState("");
  const [pinned, setPinned] = useState<{ scope: string; key: string } | null>(
    null,
  );
  const remembered = pinned?.scope === scope ? pinned.key : "";
  const recent = intervals.slice().reverse();
  const preferred =
    recent.find((slot) => slot.tickets > 0) ??
    recent.find((slot) => slot.state === "known") ??
    recent.find((slot) => slot.state === "unknown");
  const active =
    intervals.find((slot) => slot.key === (hovered || focused || remembered)) ??
    preferred;
  const focusKey =
    intervals.find((slot) => slot.key === (focused || remembered))?.key ??
    preferred?.key;
  const step = axisStep(max);
  const ticks = [step * 4, step * 3, step * 2, step, 0];
  const pageHasSales = intervals.some((slot) => slot.tickets > 0);
  const missing = intervals.every((slot) => slot.state !== "known");
  const emptyLabel = intervals.every((slot) => slot.state === "future")
    ? "El período aún no inicia"
    : missing
      ? "Sin datos recibidos en este intervalo"
      : hasSales
        ? "Sin ventas en esta parte del período"
        : "Sin ventas en el período";

  useLayoutEffect(() => {
    const view = scroll.current;
    const target = view?.querySelector<HTMLButtonElement>(
      "[data-active='true']",
    );
    if (view && target) {
      view.scrollLeft =
        target.offsetLeft - (view.clientWidth - target.clientWidth) / 2;
    }
  }, [scope]);

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(
      scroll.current?.querySelectorAll<HTMLButtonElement>(
        "button:not(:disabled)",
      ) ?? [],
    );
    const current = buttons.indexOf(event.currentTarget);
    const delta = event.key === "ArrowLeft" ? -1 : 1;
    const next =
      event.key === "Home"
        ? buttons[0]
        : event.key === "End"
          ? buttons[buttons.length - 1]
          : buttons[current + delta];
    event.preventDefault();
    next?.focus();
  }

  return (
    <section
      className="report-panel report-chart"
      aria-label={hourly ? "Ventas por hora" : "Ventas por día"}
      data-updated={updated}
    >
      <div className="report-panel-head">
        <div>
          <h2>{hourly ? "Ventas por hora" : "Ventas por día"}</h2>
          <p className="report-legend">
            <span aria-hidden="true" />
            Ventas netas · MXN
          </p>
        </div>
        <button type="button" className="report-action" onClick={openTable}>
          Ver tabla
        </button>
      </div>
      <div className="report-chart-readout">
        {active && pageHasSales ? (
          <>
            <div className="report-chart-point">
              <span>{active.label}</span>
              <strong>{chartValue(active)}</strong>
              {active.state === "known" && (
                <span>
                  {active.tickets} {active.tickets === 1 ? "ticket" : "tickets"}
                </span>
              )}
            </div>
            {active.tickets > 0 && (
              <button
                type="button"
                className="report-action report-action--accent"
                onClick={() => openTickets(active.key)}
              >
                Ver tickets <span aria-hidden="true">↗</span>
              </button>
            )}
          </>
        ) : (
          <p>{emptyLabel}</p>
        )}
      </div>
      <div className="report-chart-frame">
        <div className="report-chart-axis" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick}>{axisLabel(tick)}</span>
          ))}
        </div>
        <div className="report-chart-scroll" ref={scroll}>
          <div
            className="report-chart-plot"
            style={{ "--intervals": intervals.length } as CSSProperties}
          >
            {intervals.map((slot, index) => (
              <button
                key={slot.key}
                type="button"
                className="report-chart-column"
                style={
                  {
                    "--bar-ratio": slot.amount / (step * 4),
                    "--bar-delay": `${Math.min(index * 7, 135)}ms`,
                  } as CSSProperties
                }
                data-active={slot.key === active?.key}
                data-state={slot.state}
                aria-label={`${slot.label}, ${chartValue(slot)}${slot.state === "known" ? `, ${slot.tickets} ${slot.tickets === 1 ? "ticket" : "tickets"}` : ""}`}
                aria-pressed={remembered === slot.key}
                tabIndex={slot.key === focusKey ? 0 : -1}
                disabled={slot.state === "future"}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") setHovered(slot.key);
                }}
                onPointerLeave={() => setHovered("")}
                onFocus={() => setFocused(slot.key)}
                onBlur={() => setFocused("")}
                onKeyDown={moveFocus}
                onClick={() => setPinned({ scope, key: slot.key })}
              >
                <span aria-hidden="true" className="report-chart-track">
                  {slot.amount > 0 && <span className="report-chart-bar" />}
                </span>
                <span
                  aria-hidden="true"
                  className="report-chart-tick"
                  data-major={
                    hourly
                      ? index % 3 === 0
                      : intervals.length <= 8 || index % 4 === 0
                  }
                >
                  {slot.shortLabel}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="report-chart-caption">
        <span>
          {remote
            ? `${coverage ? `Datos recibidos · ${when(coverage)}` : "Hora de recepción no disponible"} · Ciudad de México`
            : "Hora de operación · Ciudad de México"}
        </span>
        {pages > 1 && (
          <div
            className="report-chart-pages"
            aria-label="Páginas de la gráfica"
          >
            <button
              type="button"
              className="report-action"
              aria-label="Días anteriores"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              ←
            </button>
            <span>
              {page + 1} / {pages}
            </span>
            <button
              type="button"
              className="report-action"
              aria-label="Días siguientes"
              disabled={page === pages - 1}
              onClick={() => setPage(page + 1)}
            >
              →
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
