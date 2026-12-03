import { useState } from "react";
import { Field, Table } from "./components";
import {
  CutDetail,
  cutStatus,
  displayMoney,
  ReportStatus,
} from "./DashboardDetails";
import {
  cents,
  money,
  shiftDifference,
  shiftExpected,
  when,
  type Run,
  type Shift,
  type State,
} from "./model";
import "./Shifts.css";

export function Shifts({
  s,
  run,
  initial = "",
}: {
  s: State;
  run: Run;
  initial?: string;
}) {
  const active = s.shifts.find((shift) => !shift.closed);
  const cuts = s.shifts.filter(
    (shift): shift is Shift & { closed: string } => !!shift.closed,
  );
  const [selected, setSelected] = useState(initial);
  const cut = cuts.find((shift) => shift.id === selected) ?? cuts[0];

  return (
    <div className="shifts-view report-theme">
      <div className="shifts-overview">
        <section
          className="report-panel shift-current"
          aria-labelledby="shift-current-title"
        >
          <div className="report-panel-head">
            <h2 id="shift-current-title">Turno actual</h2>
            <ReportStatus
              text={active ? "Abierto" : "Sin turno abierto"}
              tone={active ? "good" : "neutral"}
            />
          </div>
          {active ? (
            <>
              <p className="report-muted">
                {active.actor} · Apertura {when(active.opened)}
              </p>
              <dl className="shift-metrics">
                <div>
                  <dt>Efectivo esperado</dt>
                  <dd>{displayMoney(shiftExpected(active))}</dd>
                </div>
                <div>
                  <dt>Cobros con tarjeta</dt>
                  <dd>{money(active.card)}</dd>
                </div>
              </dl>
              <dl className="shift-breakdown">
                <div>
                  <dt>Fondo inicial</dt>
                  <dd>{money(active.opening)}</dd>
                </div>
                <div>
                  <dt>Cobros en efectivo</dt>
                  <dd>{money(active.cash)}</dd>
                </div>
                <div>
                  <dt>Devoluciones</dt>
                  <dd>{money(active.refunds)}</dd>
                </div>
                <div>
                  <dt>Retiros</dt>
                  <dd>{money(active.withdrawn)}</dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="report-muted">
              Abre un turno con el efectivo inicial de la caja.
            </p>
          )}
        </section>
        <section
          className="report-panel shift-actions"
          aria-labelledby="shift-actions-title"
        >
          <h2 id="shift-actions-title">
            {active ? "Cerrar turno" : "Abrir turno"}
          </h2>
          {active ? (
            <OpenShiftActions
              key={active.id}
              shift={active}
              run={run}
              canWithdraw={s.role !== "Cajero"}
              onClosed={setSelected}
            />
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void run("open", {
                  opening: cents(String(data.get("opening"))),
                });
              }}
            >
              <Field
                name="opening"
                label="Fondo inicial (MXN)"
                type="number"
                step=".01"
              />
              <button className="primary" type="submit">
                Abrir caja
              </button>
            </form>
          )}
        </section>
      </div>
      <div className="shifts-history">
        <section
          className="report-panel shift-cut-list"
          aria-labelledby="shift-history-title"
        >
          <div className="report-panel-head">
            <h2 id="shift-history-title">Historial de cortes</h2>
            <span className="report-muted">
              {cuts.length} {cuts.length === 1 ? "corte" : "cortes"}
            </span>
          </div>
          <Table
            label="Cortes guardados"
            headers={["Cierre", "Responsable", "Estado", "Diferencia"]}
            rowHeader
            numeric={[3]}
            rowKeys={cuts.map(({ id }) => id)}
            empty="Aún no hay cortes guardados"
            rows={cuts.map((shift) => [
              <button
                className="report-action shift-cut-button"
                type="button"
                aria-current={cut?.id === shift.id ? "true" : undefined}
                aria-controls="shift-cut-detail"
                onClick={() => setSelected(shift.id)}
              >
                {when(shift.closed)}
              </button>,
              shift.actor,
              <ReportStatus {...cutStatus(shift)} />,
              <span data-tone={cutStatus(shift).tone}>
                {displayMoney(shiftDifference(shift))}
              </span>,
            ])}
          />
        </section>
        <section
          id="shift-cut-detail"
          className="report-panel shift-cut-detail"
          aria-labelledby="shift-cut-detail-title"
        >
          <div className="report-panel-head">
            <h2 id="shift-cut-detail-title">Detalle del corte</h2>
            {cut && <ReportStatus {...cutStatus(cut)} />}
          </div>
          {cut ? (
            <div key={cut.id} className="shift-cut-body">
              <CutDetail shift={cut} />
            </div>
          ) : (
            <p className="report-empty">
              El desglose aparecerá al guardar un corte.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function OpenShiftActions({
  shift,
  run,
  canWithdraw,
  onClosed,
}: {
  shift: Shift;
  run: Run;
  canWithdraw: boolean;
  onClosed: (id: string) => void;
}) {
  const [counted, setCounted] = useState("");
  const amount = cents(counted);
  const expected = shiftExpected(shift);
  const difference =
    counted && Number.isFinite(amount) && amount >= 0 && expected !== null
      ? amount - expected
      : null;
  const tone =
    difference === 0
      ? "good"
      : difference !== null && difference < 0
        ? "bad"
        : "warn";

  return (
    <>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (difference === null) return;
          if (await run("close", { counted: amount })) onClosed(shift.id);
        }}
      >
        <label>
          Efectivo contado (MXN)
          <input
            type="number"
            name="counted"
            min="0"
            step=".01"
            inputMode="decimal"
            required
            value={counted}
            onChange={(event) => setCounted(event.target.value)}
          />
        </label>
        <div className="shift-count-preview" role="status">
          {difference === null ? (
            <span className="report-muted">
              La diferencia se calcula al capturar el efectivo.
            </span>
          ) : (
            <>
              <span>
                {difference === 0
                  ? "Cuadrado"
                  : difference < 0
                    ? "Faltante"
                    : "Sobrante"}
              </span>
              <strong data-tone={tone}>{money(difference)}</strong>
            </>
          )}
        </div>
        <button className="primary" type="submit">
          Confirmar corte
        </button>
      </form>
      {canWithdraw && (
        <details className="shift-withdraw">
          <summary>Autorizar retiro</summary>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const data = new FormData(form);
              if (
                await run("withdraw", {
                  amount: cents(String(data.get("amount"))),
                  reason: data.get("reason"),
                })
              ) {
                form.reset();
                const details = form.closest("details");
                if (details) details.open = false;
              }
            }}
          >
            <Field
              name="amount"
              label="Importe del retiro (MXN)"
              type="number"
              min=".01"
              step=".01"
            />
            <Field name="reason" label="Motivo" />
            <button type="submit">Registrar retiro</button>
          </form>
        </details>
      )}
    </>
  );
}
