import { MilkSpill } from "./login/MilkSpill";
import { LoginHero } from "./login/LoginHero";
import { Brand } from "./Brand";
import { useEffect, useRef, useState } from "react";
import "@fontsource-variable/manrope/wght.css";
import "@fontsource-variable/dm-sans/wght.css";
import { rpc, isDesktop, ApiError, type State, type Run, when } from "./model";
import { Checkout } from "./Checkout";
import { Shifts } from "./Operations";
import { Tickets } from "./Tickets";
import { Inventory } from "./Inventory";
import { Ingredients, Users } from "./Admin";
import { ProductCatalog } from "./ProductCatalog";
import { Dashboard } from "./Dashboard";
import { initialReportFilters, type ReportFilters } from "./report";
import { Field, Form, Select } from "./components";
import "./App.css";
import { Confirm } from "./Confirm";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { SidebarIcon } from "./SidebarIcon";

const modules = [
  { label: "Punto de venta", icon: "shopping-bag" },
  { label: "Turnos y cortes", icon: "coins" },
  { label: "Tickets", icon: "file" },
  { label: "Inventario", icon: "package" },
  { label: "Dashboard", icon: "chart" },
  { label: "Productos y recetas", icon: "book" },
  { label: "Ingredientes", icon: "coffee-beans" },
  { label: "Usuarios", icon: "users" },
  { label: "Sincronización", icon: "cloud-sync" },
] as const;
type Section = (typeof modules)[number]["label"];

function withReadTime(state: State | null) {
  return state && { ...state, readAt: state.readAt ?? new Date().toISOString() };
}

export default function App() {
  const [s, set] = useState<State | null>(null),
    [webBoxes, setWebBoxes] = useState<string[]>([]),
    [setup, first] = useState(false),
    [cloudReady, setCloudReady] = useState(!isDesktop),
    [ready, loaded] = useState(false),
    [section, go] = useState<Section>(modules[0].label),
    [moduleFocus, focusModule] = useState(""),
    [returnToReport, setReturnToReport] = useState(false),
    [returnToInventory, setReturnToInventory] = useState<string | null>(null),
    [reportFilters, setReportFilters] = useState<ReportFilters>(initialReportFilters),
    [notice, say] = useState(""),
    [busy, working] = useState(false),
    lock = useRef(false),
    stateVersion = useRef(0),
    operationIds = useRef(new Map<string, string>());
  useEffect(() => {
    if (!isDesktop) {
      let stopped = false;
      async function startWebSession() {
        try {
          const [boxesResponse, sessionResponse] = await Promise.all([
            fetch("/api/auth/boxes", { cache: "no-store" }),
            fetch("/api/auth/me", { cache: "no-store", credentials: "same-origin" }),
          ]);
          if (!boxesResponse.ok) throw new Error("Servicio central no disponible");
          const available: unknown = await boxesResponse.json();
          if (!Array.isArray(available) || available.some((box) => typeof box !== "string"))
            throw new Error("Lista de cajas inválida");
          if (stopped) return;
          setWebBoxes(available);
          if (sessionResponse.ok) {
            const state = await rpc<State>("state");
            if (!stopped) {
              set(withReadTime(state));
              first(false);
              setConnection("Conectada");
            }
          }
        } catch (error) {
          if (!stopped) say(error instanceof Error ? error.message : "Servicio central no disponible");
        } finally {
          if (!stopped) loaded(true);
        }
      }
      void startWebSession();
      return () => { stopped = true; };
    }
    rpc<{ setup: boolean; cloudReady?: boolean; cloudError?: string }>("status")
      .then((v) => {
        first(v.setup);
        setCloudReady(v.cloudReady ?? false);
        if (v.cloudError) say(`No se pudo consultar la nube: ${v.cloudError}`);
        loaded(true);
      })
      .catch(() => {
        say("No se pudo revisar la caja local. Reinicia SIGCafe e inténtalo de nuevo.");
        loaded(true);
      });
  }, []);
  const [confirmation, ask] = useState<{
    title: string;
    detail: string;
    finish: (ok: boolean) => void;
  } | null>(null);
  const run: Run = async (action, args = {}, id) => {
    if (lock.current) return false;
    lock.current = true;
    if (["approve", "close", "withdraw", "restore"].includes(action)) {
      const info: Record<string, [string, string]> = {
        approve: [
          "Autorizar cancelación",
          "Se registrará la devolución y el destino de la mercancía.",
        ],
        close: [
          "Cerrar turno",
          "El efectivo contado quedará asentado en el corte.",
        ],
        withdraw: [
          "Autorizar retiro",
          "El importe se descontará del efectivo esperado.",
        ],
        restore: [
          "Restaurar caja",
          "Se recuperarán las cuentas y operaciones del archivo elegido.",
        ],
      };
      const ok = await new Promise<boolean>((finish) =>
        ask({ title: info[action][0], detail: info[action][1], finish }),
      );
      ask(null);
      if (!ok) {
        lock.current = false;
        return false;
      }
    }
    const operationKey = JSON.stringify([action, args]);
    const operationId = id ?? operationIds.current.get(operationKey) ?? crypto.randomUUID();
    if (!id) operationIds.current.set(operationKey, operationId);
    working(true);
    stateVersion.current += 1;
    try {
      const next = await rpc<State | null>(action, args, operationId);
      operationIds.current.delete(operationKey);
      set(withReadTime(next));
      first(false);
      if (!isDesktop) setConnection("Conectada");
      say(
        action === "logout" || action === "state"
          ? ""
          : action === "sell"
            ? "Venta guardada. El ticket está disponible en el historial."
            : "Operación completada.",
      );
      if (action === "logout") {
        navigate(modules[0].label);
        setReportFilters(initialReportFilters);
      }
      return true;
    } catch (e) {
      say(String(e));
      if (!isDesktop) {
        if (e instanceof ApiError && e.status === 401) set(null);
        else if (e instanceof ApiError && e.status !== 409) setConnection("Conectada");
        else if (e instanceof ApiError && e.status === 409) {
          try {
            const fresh = await rpc<State>("state");
            set(withReadTime(fresh));
          } catch { /* Retain the last state while the server is unavailable. */ }
        } else {
          setConnection("Desconectada");
        }
      }
      return false;
    } finally {
      lock.current = false;
      working(false);
    }
  };
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => say(""), 8000);
    return () => clearTimeout(timer);
  }, [notice]);
  const [connection, setConnection] = useState("Sin verificar"),
    [syncing, setSyncing] = useState(false),
    sending = useRef(false),
    refreshQueued = useRef(false);
  const [restore, restoreMode] = useState(false);
  const signed = s?.user;
  async function synchronize(manual = false) {
    if (!signed) return;
    if (sending.current) {
      if (!manual) refreshQueued.current = true;
      return;
    }
    sending.current = true;
    setSyncing(true);
    try {
      if (isDesktop) await invoke("synchronize");
      setConnection("Conectada");
      if (manual) say("Sincronización completada. La caja está actualizada.");
      if (!lock.current) {
        const version = stateVersion.current;
        const fresh = await rpc<State>("state");
        set((prev) => prev?.user === fresh.user && !lock.current && version === stateVersion.current ? withReadTime(fresh) : prev);
      }
    } catch (e) {
      if (!isDesktop && String(e).includes("Inicia sesión")) set(null);
      setConnection(
        String(e).includes("configurada") ? "Sin configurar" : "Desconectada",
      );
      if (manual) say(`No se pudo sincronizar: ${String(e)}`);
    } finally {
      sending.current = false;
      setSyncing(false);
      if (refreshQueued.current) {
        refreshQueued.current = false;
        void synchronize();
      }
    }
  }
  useEffect(() => {
    if (!signed) return;
    const onOnline = () => { void synchronize(); };
    let refreshTimer: number | undefined;
    const onChanged = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => { void synchronize(); }, 350);
    };
    const onSessionExpired = () => { set(null); };
    const updates = isDesktop ? null : new EventSource("/api/updates");
    let unlistenDesktop: (() => void) | undefined;
    let disposed = false;
    if (isDesktop) {
      void listen("cloud-changed", onChanged).then((unlisten) => {
        if (disposed) unlisten();
        else unlistenDesktop = unlisten;
      });
    }
    void synchronize();
    const timer = setInterval(synchronize, isDesktop ? 60000 : 300000);
    window.addEventListener("online", onOnline);
    updates?.addEventListener("changed", onChanged);
    updates?.addEventListener("session-expired", onSessionExpired);
    return () => {
      disposed = true;
      unlistenDesktop?.();
      clearInterval(timer);
      window.clearTimeout(refreshTimer);
      window.removeEventListener("online", onOnline);
      updates?.removeEventListener("changed", onChanged);
      updates?.removeEventListener("session-expired", onSessionExpired);
      updates?.close();
    };
  }, [signed]);
  function navigate(next: Section, focus = "", fromReport = false) {
    if (next === "Dashboard" || fromReport) window.scrollTo(0, 0);
    go(next);
    focusModule(focus);
    setReturnToReport(fromReport);
    setReturnToInventory(null);
  }
  const feedback = (
    <>
      {confirmation && (
        <Confirm {...confirmation} onChoose={confirmation.finish} />
      )}{" "}
      {notice && (
        <div className="toast" role="status">
          {notice}
          <button aria-label="Cerrar aviso" onClick={() => say("")}>
            ×
          </button>
        </div>
      )}
    </>
  );
  if (!s)
    return (
      <main className="login">
        <div className="loginbody">
          {!setup && <MilkSpill />}
          <Brand full />
          <div>
            <h1>{setup ? "Configura tu caja" : "Bienvenido"}</h1>
            <p>
              {setup
                ? "La cuenta inicial se activa en la nube y requiere una caja autorizada."
                : "Ingresa a tu espacio de trabajo."}
            </p>
            {!isDesktop && webBoxes.length === 0 ? (
              ready ? (
                <p role="status">No hay usuarios de encargado disponibles. Sincroniza una cuenta desde la caja de escritorio.</p>
              ) : <p role="status">Conectando con SIGCafe…</p>
            ) : isDesktop && setup && !cloudReady && !restore ? (
              <p role="status">Esta instalación no está autorizada para conectarse a la nube. Pide al administrador que configure SIGCAFE_API y SIGCAFE_BOX_TOKEN en este equipo, o restaura un respaldo autorizado.</p>
            ) : <fieldset disabled={!ready || busy}>
              <Form
                title=""
                label={
                  setup
                    ? restore
                      ? "Restaurar y abrir"
                      : "Activar cuenta administradora"
                    : "Iniciar sesión"
                }
                submit={(d) =>
                  run(
                    setup ? (restore ? "restore" : "setup") : "login",
                    Object.fromEntries(d),
                  )
                }
              >
                {!isDesktop && webBoxes.length > 0 && (
                  <Select
                    name="box"
                    label="Caja"
                    choices={webBoxes.map((box) => [box, `Caja · ${box.slice(-6).toUpperCase()}`])}
                  />
                )}
                {setup && restore && (
                  <Field name="path" label="Ruta del respaldo redb" />
                )}
                <div className="login-credentials">
                  <Field name="name" label="Usuario" autoComplete="username" />
                  <Field
                    name="password"
                    label={
                      setup ? "Contraseña · mínimo 10 caracteres" : "Contraseña"
                    }
                    type="password"
                    autoComplete={setup ? "new-password" : "current-password"}
                  />
                </div>
              </Form>
            </fieldset>}
            {setup && (
              <button onClick={() => restoreMode(!restore)}>
                {restore ? "Volver a activación inicial" : "Restaurar desde respaldo"}
              </button>
            )}
          </div>
          <small>{isDesktop ? "SIGCafe · Punto de venta local" : "SIGCafe · Punto de venta web"}</small>
        </div>
        <LoginHero />
        {feedback}
      </main>
    );
  const manager = s.role === "Encargado" || s.role === "Administrador",
    admin = s.role === "Administrador";
  const links = modules.filter(
    (_, i) => (i < 3 || (i < 5 && manager) || (i >= 5 && admin)) && (isDesktop || i !== 8),
  );
  const activeSection = links.some(({ label }) => label === section) ? section : modules[0].label;
  const checkout = activeSection === "Punto de venta";
  const reporting = activeSection === "Dashboard";
  return (
    <main className="shell">
      <nav aria-label="Módulos de SIGCafe">
        <Brand />
        {links.map(({ label, icon }) => (
          <button aria-current={label === activeSection ? "page" : undefined} key={label} onClick={() => navigate(label)}>
            <SidebarIcon name={icon} />
            {label}
          </button>
        ))}
        <button className="exit" onClick={() => run("logout")}>
          <SidebarIcon name="door-open" />
          Salir de la caja
        </button>
      </nav>
      <div className={reporting ? "workspace report-theme" : "workspace"}>
        {!reporting && (
          <>
            {checkout && (
              <header>
                <span>Caja · {s.box.slice(-6).toUpperCase()}</span>
                <span>{s.shifts.some((x) => !x.closed) ? "● Turno abierto" : "○ Turno cerrado"}</span>
                <span>{connection}</span>
                <span>{s.pending} pendientes</span>
                <strong>{s.user} · {s.role}</strong>
              </header>
            )}
            <h1 className={activeSection === "Productos y recetas" ? "product-workspace-title" : activeSection === "Tickets" ? "tickets-title" : activeSection === "Turnos y cortes" ? "shifts-title" : undefined}>{activeSection}</h1>
            {returnToInventory !== null && manager ? (
              <button type="button" onClick={() => navigate("Inventario", returnToInventory, returnToReport)}>← Volver a existencias</button>
            ) : returnToReport && manager && <button type="button" onClick={() => navigate("Dashboard")}>← Volver al resumen</button>}
          </>
        )}
        <fieldset disabled={busy} className="content" key={activeSection}>
          {checkout ? (
            <Checkout s={s} run={run} />
          ) : activeSection === modules[1].label ? (
            <Shifts s={s} run={run} initial={moduleFocus} />
          ) : activeSection === modules[2].label ? (
            <Tickets s={s} run={run} initial={moduleFocus} />
          ) : activeSection === modules[3].label ? (
            <Inventory
              s={s}
              run={run}
              initial={moduleFocus}
              ticket={(id, item) => {
                navigate("Tickets", id, returnToReport);
                setReturnToInventory(item);
              }}
            />
          ) : reporting ? (
            <Dashboard
              report={s}
              context={{ origin: "local", readAt: s.readAt }}
              filters={reportFilters}
              onFiltersChange={setReportFilters}
              links={{
                ticket: (id) => navigate("Tickets", id, true),
                inventory: (id) => navigate("Inventario", id, true),
                shifts: (id) => navigate("Turnos y cortes", id, true),
              }}
            />
          ) : activeSection === modules[5].label ? (
            <ProductCatalog s={s} run={run} />
          ) : activeSection === modules[6].label ? (
            <Ingredients s={s} run={run} />
          ) : activeSection === modules[7].label ? (
            <Users s={s} run={run} />
          ) : (
            <section>
              <p>Identificador de caja · <code>{s.box}</code></p><p>Movimientos pendientes · {s.pending}</p>
              <p>
                Última sincronización ·{" "}
                {s.lastSync ? when(s.lastSync) : "Sin envíos confirmados"}
              </p>
              <p>La caja sincroniza al detectar cambios, al recuperar internet y cada minuto. Usa este botón para enviar pendientes y consultar la nube en ese momento.</p>
              <button disabled={syncing} onClick={() => void synchronize(true)}>
                {syncing ? "Sincronizando…" : "Sincronizar ahora"}
              </button>
              <Form
                title="Crear respaldo verificado"
                submit={(d) => run("backup", Object.fromEntries(d))}
              >
                <Field
                  name="folder"
                  initial={s.backupFolder||""} label="Ruta absoluta de la carpeta de destino"
                />
              </Form>
              <p>
                Último respaldo ·{" "}
                {s.lastBackup ? when(s.lastBackup) : "Sin respaldo verificado"}
              </p>
              {s.backupPath && <p>{s.backupPath}</p>}
            </section>
          )}
        </fieldset>
      </div>
      {feedback}
    </main>
  );
}
