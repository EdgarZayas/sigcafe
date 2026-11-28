import { useEffect, useState } from "react";
import { Dashboard, type Report } from "./Dashboard";
import { Form, Field } from "./components";
import { Brand } from "./Brand";
type Row = { box: string; updated: string; data: Report };
export default function Remote() {
  const [token, auth] = useState(""),
    [rows, set] = useState<Row[]>([]),
    [box, choose] = useState(""),
    [message, say] = useState(""),
    [ok, connected] = useState(false);
  useEffect(() => {
    if (!token) return;
    let active = true;
    async function refresh() {
      try {
        const r = await fetch("/api/reports", {
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
        });
        if (!r.ok)
          throw Error(
            r.status === 403
              ? "Acceso denegado"
              : "Consulta central no disponible",
          );
        const data: Row[] = await r.json();
        if (active) {
          set(data);
          connected(true);
          say("");
        }
      } catch (e) {
        if (active) {
          say(String(e));
          connected(false);
        }
      }
    }
    void refresh();
    const t = setInterval(refresh, 30000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [token]);
  const current = rows.find((r) => r.box === box) || rows[0];
  return (
    <main className="workspace">
      <header>
        <Brand full={!ok} />
        <b>Consulta central</b>
        {ok && (
          <button
            onClick={() => {
              auth("");
              set([]);
              connected(false);
            }}
          >
            Salir
          </button>
        )}
      </header>
      <h1>Dashboard remoto</h1>
      {!ok ? (
        <Form
          title="Acceso de consulta"
          label="Consultar"
          submit={(d) => auth(String(d.get("token")))}
        >
          <Field
            name="token"
            type="password"
            label="Credencial de encargado o administrador"
          />
        </Form>
      ) : (
        <>
          <label>
            Caja
            <select
              value={current?.box || ""}
              onChange={(e) => choose(e.target.value)}
            >
              {rows.map((r) => (
                <option key={r.box}>{r.box}</option>
              ))}
            </select>
          </label>
          {current ? (
            <>
              <p>
                Último contacto ·{" "}
                {new Date(current.updated).toLocaleString("es-MX")} ·{" "}
                {Date.now() - Date.parse(current.updated) > 90000
                  ? "Actualización pendiente"
                  : "Caja en línea"}
              </p>
              <Dashboard key={current.box} s={current.data} />
            </>
          ) : (
            <p>Todavía no hay cajas sincronizadas.</p>
          )}
        </>
      )}
      {message && <p role="alert">{message}</p>}
    </main>
  );
}
