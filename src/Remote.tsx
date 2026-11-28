import { useEffect, useState } from "react";
import { Dashboard } from "./Dashboard";
import { Form, Field } from "./components";
import { Brand } from "./Brand";
import {
  initialReportFilters,
  type Report,
  type ReportFilters,
} from "./report";

type Row = {
  box: string;
  updated: string;
  receivedAt?: string | null;
  data: Report;
};

function LoadingReport() {
  return (
    <div
      className="report-dashboard"
      aria-busy="true"
      aria-label="Consultando cajas"
    >
      <div className="report-panel report-placeholder">
        <p role="status">Consultando cajas…</p>
      </div>
      <div className="report-metrics" aria-hidden="true">
        {[1, 2, 3, 4].map((key) => (
          <div className="report-metric report-placeholder" key={key} />
        ))}
      </div>
      <div
        className="report-panel report-placeholder report-placeholder-panel"
        aria-hidden="true"
      />
    </div>
  );
}

export default function Remote() {
  const [token, setToken] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [box, choose] = useState("");
  const [filters, setFilters] = useState<ReportFilters>(initialReportFilters);
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const current = rows?.find((row) => row.box === box) ?? rows?.[0];

  useEffect(() => {
    if (!token) return;
    let stopped = false;
    let timer: number | undefined;
    let request: AbortController | undefined;
    async function refresh() {
      request = new AbortController();
      const controller = request;
      const deadline = window.setTimeout(() => controller.abort(), 12_000);
      try {
        const response = await fetch("/api/reports", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          signal: controller.signal,
        });
        if (stopped) return;
        if (response.status === 401 || response.status === 403) {
          stopped = true;
          setToken("");
          setRows(null);
          choose("");
          setFilters(initialReportFilters);
          setMessage(
            "Acceso denegado. Ingresa una credencial de consulta autorizada.",
          );
          return;
        }
        if (!response.ok) throw new Error("Consulta central no disponible");
        const data: Row[] = await response.json();
        if (!Array.isArray(data)) throw new Error("Informe central inválido");
        if (!stopped) {
          setRows(data);
          choose((selected) =>
            data.some((row) => row.box === selected) ? selected : (data[0]?.box ?? ""),
          );
          setMessage("");
        }
      } catch {
        if (!stopped) setMessage("Consulta central no disponible.");
      } finally {
        window.clearTimeout(deadline);
        if (!stopped) timer = window.setTimeout(refresh, 30_000);
      }
    }
    void refresh();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      request?.abort();
    };
  }, [token, retry]);

  const error = message && (
    <div className="report-notice" role="status">
      <p>
        {message}
        {current && " Se muestra la última lectura de esta sesión."}
      </p>
      {token && (
        <button
          type="button"
          className="report-action"
          onClick={() => setRetry((count) => count + 1)}
        >
          Reintentar
        </button>
      )}
    </div>
  );

  return (
    <main className="report-theme report-remote">
      <header className="report-remote-header">
        <Brand />
        <b>Consulta central · SIGCafe</b>
        {token && (
          <button
            type="button"
            className="report-action"
            onClick={() => {
              setToken("");
              setRows(null);
              choose("");
              setFilters(initialReportFilters);
              setMessage("");
            }}
          >
            Cerrar sesión
          </button>
        )}
      </header>
      {current ? (
        <Dashboard
          key={current.box}
          report={current.data}
          context={{
            origin: "remote",
            receivedAt: current.receivedAt ?? null,
            lastContact: current.updated,
          }}
          filters={filters}
          onFiltersChange={setFilters}
          notice={error}
          boxControl={
            rows &&
            rows.length > 1 && (
              <label className="report-box-select">
                Caja
                <select
                  value={current.box}
                  onChange={(event) => {
                    choose(event.target.value);
                    setFilters((previous) => ({ ...previous, shift: "" }));
                  }}
                >
                  {rows.map((row) => (
                    <option key={row.box} value={row.box}>
                      {row.box}
                    </option>
                  ))}
                </select>
              </label>
            )
          }
        />
      ) : token && !rows && !message ? (
        <LoadingReport />
      ) : (
        <div className="report-remote-entry">
          <h1>Resumen de operación</h1>
          {rows ? (
            <p>Sin cajas sincronizadas.</p>
          ) : (
            <Form
              title="Acceso de consulta"
              label="Consultar"
              submit={(data) => {
                setToken(String(data.get("token")).trim());
                setMessage("");
                setRetry((count) => count + 1);
              }}
            >
              <Field
                name="token"
                type="password"
                label="Credencial de encargado o administrador"
              />
            </Form>
          )}
          {error}
        </div>
      )}
    </main>
  );
}
