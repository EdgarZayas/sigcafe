import { useRef, useState } from "react";
import { money, cents, imagePath, type State, type Run } from "./model";
export function Checkout({ s, run }: { s: State; run: Run }) {
  const [cart, setCart] = useState<Record<string, number>>({}),
    [method, pay] = useState("Efectivo"),
    [received, cash] = useState(""),
    [approved, approve] = useState(false),
    [category, categoryTo] = useState("Todos"),
    [query, search] = useState("");
  const request = useRef(crypto.randomUUID()),
    shift = s.shifts.find((x) => !x.closed);
  const products = s.products.filter((p) => p.active),
    lines = products.filter((p) => cart[p.id] > 0);
  const matches = products.filter(
    (p) =>
      (category === "Todos" || p.category === category) &&
      p.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const total = lines.reduce((n, p) => n + p.price * cart[p.id], 0);
  function change(id: string, d: number) {
    request.current = crypto.randomUUID();
    setCart((old) => ({
      ...old,
      [id]: Math.min(999, Math.max(0, (old[id] || 0) + d)),
    }));
  }
  async function charge() {
    if (
      await run(
        "sell",
        {
          method,
          received: cents(received),
          confirmed: approved,
          lines: lines.map((p) => ({ product: p.id, qty: cart[p.id] })),
        },
        request.current,
      )
    ) {
      setCart({});
      cash("");
      approve(false);
      request.current = crypto.randomUUID();
    }
  }
  return (
    <div className="pos">
      <section>
        <div className="toolbar">
          <input
            placeholder="Buscar un producto…"
            aria-label="Buscar producto"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <div className="chips">
          {["Todos", ...new Set(products.map((p) => p.category))].map((c) => (
            <button
              aria-pressed={category === c}
              key={c}
              onClick={() => categoryTo(c)}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="grid" key={category}>
          {!matches.length && <p>Sin productos para esta búsqueda.</p>}
          {matches.map((p) => (
            <button
              className="product"
              key={p.id}
              onClick={() => change(p.id, 1)}
            >
              <img loading="lazy" src={imagePath(p)} alt="" />
              <small>{p.size}</small>
              <strong>{p.name}</strong>
              <span>
                {money(p.price)} <b>＋</b>
              </span>
            </button>
          ))}
        </div>
      </section>
      <aside className="basket">
        <h2>Venta actual</h2>
        {!lines.length && (
          <p className="empty">Agrega un producto del catálogo.</p>
        )}
        {lines.map((p) => (
          <div className="line" key={p.id}>
            <strong>{p.name}</strong>
            <small>
              {money(p.price)} × {cart[p.id]}
            </small>
            <div>
              <button
                aria-label={"Reducir " + p.name}
                onClick={() => change(p.id, -1)}
              >
                −
              </button>{" "}
              <button
                aria-label={"Agregar " + p.name}
                onClick={() => change(p.id, 1)}
              >
                ＋
              </button>{" "}
              <button onClick={() => change(p.id, -cart[p.id])}>Quitar</button>
            </div>
            <b>{money(p.price * cart[p.id])}</b>
          </div>
        ))}
        <div className="total">
          Total <strong key={total}>{money(total)}</strong>
        </div>
        <div className="chips">
          {["Efectivo", "Tarjeta"].map((m) => (
            <button key={m} aria-pressed={method === m} onClick={() => pay(m)}>
              {m}
            </button>
          ))}
        </div>
        {method === "Efectivo" ? (
          <>
            <label>
              Importe recibido
              <input
                inputMode="decimal"
                value={received}
                onChange={(e) => cash(e.target.value)}
              />
            </label>
            <div className="keys">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"].map(
                (k) => (
                  <button
                    key={k}
                    onClick={() =>
                      cash(k === "⌫" ? received.slice(0, -1) : received + k)
                    }
                  >
                    {k}
                  </button>
                ),
              )}
            </div>
            <p>
              Cambio <b>{money(Math.max(0, (cents(received) || 0) - total))}</b>
            </p>
          </>
        ) : (
          <label>
            <input
              type="checkbox"
              checked={approved}
              onChange={(e) => approve(e.target.checked)}
            />{" "}
            Pago aprobado en la terminal bancaria
          </label>
        )}
        <button
          className="primary"
          disabled={
            !shift ||
            !total ||
            (method === "Efectivo" ? !(cents(received) >= total) : !approved)
          }
          onClick={charge}
        >
          Cobrar {money(total)}
        </button>
        {!shift && <small>Abre un turno para cobrar.</small>}
      </aside>
    </div>
  );
}
