import { MilkSpill } from "./login/MilkSpill";
import { LoginHero } from "./login/LoginHero";
import { Brand } from "./Brand";
import { useEffect, useRef, useState } from "react";
import "@fontsource-variable/manrope/wght.css";
import "@fontsource-variable/dm-sans/wght.css";
import { rpc, type State, type Run, when } from "./model";
import { Checkout } from "./Checkout";
import { Tickets, Shifts } from "./Operations";
import { Inventory } from "./Inventory";
import { Ingredients, Users } from "./Admin";
import { ProductCatalog } from "./ProductCatalog";
import { Dashboard } from "./Dashboard";
import { initialReportFilters, type ReportFilters } from "./report";
import { Field, Form } from "./components";
import "./App.css";
import { Confirm } from "./Confirm";
import { invoke } from "@tauri-apps/api/core";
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
    [setup, first] = useState(false),
    [ready, loaded] = useState(false),
    [section, go] = useState<Section>(modules[0].label),
    [moduleFocus, focusModule] = useState(""),
    [returnToReport, setReturnToReport] = useState(false),
    [returnToInventory, setReturnToInventory] = useState<string | null>(null),
    [reportFilters, setReportFilters] = useState<ReportFilters>(initialReportFilters),
    [notice, say] = useState(""),
    [busy, working] = useState(false),
    lock = useRef(false),
    stateVersion = useRef(0);
  useEffect(() => {
    rpc<{ setup: boolean }>("status")
      .then((v) => {
        first(v.setup);
        loaded(true);
      })
      .catch(() =>
        say(
          "Abre SIGCafe desde la aplicación de escritorio para acceder a la caja local.",
        ),
      );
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
    working(true);
    stateVersion.current += 1;
    try {
      const next = await rpc<State | null>(action, args, id);
      set(withReadTime(next));
      first(false);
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
    sending = useRef(false);
  const [restore, restoreMode] = useState(false);
  const signed = s?.user;
  async function synchronize() {
    if (!signed || sending.current) return;
    sending.current = true;
    try {
      await invoke("synchronize");
      setConnection("Conectada");
      if (!lock.current) {
        const version = stateVersion.current;
        const fresh = await rpc<State>("state");
        set((prev) => prev?.user === fresh.user && !lock.current && version === stateVersion.current ? withReadTime(fresh) : prev);
      }
    } catch (e) {
      setConnection(
        String(e).includes("configurada") ? "Sin configurar" : "Desconectada",
      );
    } finally {
      sending.current = false;
    }
  }
  useEffect(() => {
    if (!signed) return;
    void synchronize();
    const timer = setInterval(synchronize, 30000);
    window.addEventListener("online", synchronize);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", synchronize);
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
                ? "Crea la cuenta administradora de esta caja."
                : "Ingresa a tu espacio de trabajo."}
            </p>
            <fieldset disabled={!ready || busy}>
              <Form
                title=""
                label={
                  setup
                    ? restore
                      ? "Restaurar y abrir"
                      : "Crear cuenta administradora"
                    : "Iniciar sesión"
                }
                submit={(d) =>
                  run(
                    setup ? (restore ? "restore" : "setup") : "login",
                    Object.fromEntries(d),
                  )
                }
              >
                {setup && restore && (
                  <Field name="path" label="Ruta del respaldo redb" />
                )}
                <div className="login-credentials">
                  <Field name="name" label="Usuario" />
                  <Field
                    name="password"
                    label={
                      setup ? "Contraseña · mínimo 10 caracteres" : "Contraseña"
                    }
                    type="password"
                  />
                </div>
              </Form>
            </fieldset>
            {setup && (
              <button onClick={() => restoreMode(!restore)}>
                {restore ? "Crear caja nueva" : "Restaurar desde respaldo"}
              </button>
            )}
          </div>
          <small>SIGCafe · Punto de venta local</small>
        </div>
        <LoginHero />
        {feedback}
      </main>
    );
  const manager = s.role === "Encargado" || s.role === "Administrador",
    admin = s.role === "Administrador";
  const links = modules.filter(
    (_, i) => i < 3 || (i < 5 && manager) || (i >= 5 && admin),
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
            <h1 className={activeSection === "Productos y recetas" ? "product-workspace-title" : undefined}>{activeSection}</h1>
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
              <button onClick={synchronize}>Sincronizar ahora</button>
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
