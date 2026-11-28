import { MilkSpill } from "./login/MilkSpill";
import { LoginHero } from "./login/LoginHero";
import { Brand } from "./Brand";
import { useEffect, useRef, useState } from "react";
import "@fontsource-variable/manrope/wght.css";
import "@fontsource-variable/dm-sans/wght.css";
import { rpc, type State, type Run, when } from "./model";
import { Checkout } from "./Checkout";
import { Inventory, Tickets, Shifts } from "./Operations";
import { Catalog, Users } from "./Admin";
import { Dashboard } from "./Dashboard";
import { Field, Form } from "./components";
import "./App.css";
import { Confirm } from "./Confirm";
import { invoke } from "@tauri-apps/api/core";
const modules = [
  "Punto de venta",
  "Turnos y cortes",
  "Tickets",
  "Inventario",
  "Dashboard",
  "Productos y recetas",
  "Ingredientes",
  "Usuarios",
  "Sincronización",
];
export default function App() {
  const [s, set] = useState<State | null>(null),
    [setup, first] = useState(false),
    [ready, loaded] = useState(false),
    [section, go] = useState(modules[0]),
    [folio, find] = useState(""),
    [notice, say] = useState(""),
    [busy, working] = useState(false),
    lock = useRef(false);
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
    try {
      const next = await rpc<State | null>(action, args, id);
      set(next);
      first(false);
      say(
        action === "logout" || action === "state"
          ? ""
          : action === "sell"
            ? "Venta guardada. El ticket está disponible en el historial."
            : "Operación completada.",
      );
      if (action === "logout") go(modules[0]);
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
        const fresh = await rpc<State>("state");
        set((prev) => (prev?.user === fresh.user ? fresh : prev));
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
  const manager = s.role !== "Cajero",
    admin = s.role === "Administrador";
  const links = modules.filter(
    (_, i) => i < 3 || (i < 5 && manager) || (i >= 5 && admin),
  );
  return (
    <main className="shell">
      <nav>
        <Brand />
        {links.map((m, i) => (
          <button
            aria-current={m === section ? "page" : undefined}
            key={m}
            onClick={() => {
              go(m);
              find("");
            }}
          >
            <span aria-hidden>
              {["◉", "◷", "▤", "▦", "▥", "◈", "♧", "◎", "↻"][i]}
            </span>
            {m}
          </button>
        ))}
        <button className="exit" onClick={() => run("logout")}>
          Salir de la caja
        </button>
      </nav>
      <div className="workspace">
        <header>
          <span>Caja · {s.box.slice(-6).toUpperCase()}</span>
          <span>
            {s.shifts.some((x) => !x.closed)
              ? "● Turno abierto"
              : "○ Turno cerrado"}
          </span>
          <span>{connection}</span>
          <span>{s.pending} pendientes</span>
          <strong>
            {s.user} · {s.role}
          </strong>
        </header>
        <h1>{section}</h1>
        <fieldset disabled={busy} className="content" key={section}>
          {section === modules[0] ? (
            <Checkout s={s} run={run} />
          ) : section === modules[1] ? (
            <Shifts s={s} run={run} />
          ) : section === modules[2] ? (
            <Tickets s={s} run={run} initial={folio} />
          ) : section === modules[3] ? (
            <Inventory
              s={s}
              run={run}
              ticket={(id) => {
                find(id);
                go("Tickets");
              }}
            />
          ) : section === modules[4] ? (
            <Dashboard s={s} />
          ) : section === modules[5] || section === modules[6] ? (
            <Catalog s={s} run={run} ingredients={section === modules[6]} />
          ) : section === modules[7] ? (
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
