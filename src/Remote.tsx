import { useEffect, useState } from "react";
import { Dashboard } from "./Dashboard";
import { Form, Field, Select } from "./components";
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
type Session = { box: string; user: string; role: "Encargado" | "Administrador" };

function LoadingReport() {
  return (
    <div
      className="report-dashboard"
      aria-busy="true"
      aria-label="Consultando caja"
    >
      <div className="report-panel report-placeholder">
        <p role="status">Consultando caja…</p>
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

async function responseMessage(response: Response, fallback: string) {
  const body = await response.json().catch(() => null);
  return typeof body?.error === "string" ? body.error : fallback;
}

export default function Remote() {
  const [session, setSession] = useState<Session | null>(null);
  const [boxes, setBoxes] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [filters, setFilters] = useState<ReportFilters>(initialReportFilters);
  const [message, setMessage] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [working, setWorking] = useState(false);
  const [retry, setRetry] = useState(0);
  const current = rows?.[0];

  useEffect(() => {
    let stopped = false;
    async function initialize() {
      try {
        const [boxResponse, sessionResponse] = await Promise.all([
          fetch("/api/auth/boxes", { cache: "no-store" }),
          fetch("/api/auth/me", { cache: "no-store", credentials: "same-origin" }),
        ]);
        if (!boxResponse.ok) throw new Error("No se pudo consultar las cajas disponibles");
        const available: unknown = await boxResponse.json();
        if (!Array.isArray(available) || available.some((box) => typeof box !== "string"))
          throw new Error("Respuesta de cajas inválida");
        if (!stopped) setBoxes(available);
        if (sessionResponse.ok) {
          const identity: Session = await sessionResponse.json();
          if (!stopped) setSession(identity);
        }
      } catch {
        if (!stopped) setMessage("No se pudo conectar con el servicio de SIGCafe.");
      } finally {
        if (!stopped) setAuthReady(true);
      }
    }
    void initialize();
    return () => { stopped = true; };
  }, []);

  useEffect(() => {
    if (!session) return;
    const sessionBox = session.box;
    let stopped = false;
    let timer: number | undefined;
    let request: AbortController | undefined;
    async function refresh() {
      request?.abort();
      request = new AbortController();
      const controller = request;
      const deadline = window.setTimeout(() => controller.abort(), 12_000);
      try {
        const response = await fetch("/api/reports", {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        });
        if (stopped) return;
        if (response.status === 401) {
          setSession(null);
          setRows(null);
          setMessage("La sesión venció. Inicia sesión de nuevo.");
          return;
        }
        if (!response.ok) throw new Error("Consulta central no disponible");
        const data: Row[] = await response.json();
        if (!Array.isArray(data) || data.some((row) => row.box !== sessionBox))
          throw new Error("Informe central inválido");
        if (!stopped) {
          setRows(data);
          setMessage("");
        }
      } catch {
        if (!stopped) setMessage("Consulta central no disponible.");
      } finally {
        window.clearTimeout(deadline);
        if (!stopped) timer = window.setTimeout(refresh, 30_000);
      }
    }
    window.addEventListener("online", refresh);
    void refresh();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      request?.abort();
      window.removeEventListener("online", refresh);
    };
  }, [session, retry]);

  async function login(data: FormData) {
    setWorking(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          box: String(data.get("box") ?? ""),
          name: String(data.get("name") ?? "").trim(),
          password: String(data.get("password") ?? ""),
        }),
      });
      if (!response.ok) throw new Error(await responseMessage(response, "No se pudo iniciar sesión"));
      const identity: { box: string; user: string; role: string } = await response.json();
      if (identity.role !== "Encargado" && identity.role !== "Administrador") {
        await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
        throw new Error("La consulta de reportes requiere una cuenta de encargado o administrador.");
      }
      setRows(null);
      setFilters(initialReportFilters);
      setSession({ ...identity, role: identity.role });
      setRetry((count) => count + 1);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo iniciar sesión.");
    } finally {
      setWorking(false);
    }
  }

  async function logout() {
    setWorking(true);
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("No se pudo cerrar la sesión en el servidor.");
      setSession(null);
      setRows(null);
      setFilters(initialReportFilters);
      setMessage("");
    } catch {
      setMessage("No se pudo cerrar la sesión. Revisa la conexión e inténtalo otra vez.");
    } finally {
      setWorking(false);
    }
  }

  const notice = message && (
    <div className="report-notice" role="status">
      <p>
        {message}
        {current && " Se conserva la última lectura mientras se recupera la conexión."}
      </p>
      {session && (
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
        {session && (
          <>
            <span>{session.user} · {session.role}</span>
            <button
              type="button"
              className="report-action"
              disabled={working}
              onClick={() => void logout()}
            >
              Cerrar sesión
            </button>
          </>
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
          notice={notice}
        />
      ) : session ? (
        <div className="report-remote-entry">
          <h1>Resumen de operación</h1>
          {rows ? <p>Esta caja aún no tiene reportes sincronizados.</p> : <LoadingReport />}
          {notice}
        </div>
      ) : (
        <div className="report-remote-entry">
          <h1>Resumen de operación</h1>
          {boxes.length ? (
            <fieldset disabled={!authReady || working}>
              <Form title="Acceso de consulta" label={working ? "Verificando…" : "Consultar"} submit={(data) => void login(data)}>
                <Select
                  name="box"
                  label="Caja"
                  choices={boxes.map((box) => [box, `Caja · ${box.slice(-6).toUpperCase()}`])}
                />
                <Field name="name" label="Usuario encargado o administrador" autoComplete="username" />
                <Field name="password" type="password" label="Contraseña" autoComplete="current-password" />
              </Form>
            </fieldset>
          ) : authReady ? (
            <p>Sin cajas habilitadas. Abre SIGCafe en el escritorio y sincroniza una cuenta de encargado o administrador.</p>
          ) : (
            <LoadingReport />
          )}
          {notice}
        </div>
      )}
    </main>
  );
}
