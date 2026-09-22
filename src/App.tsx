import { FormEvent, useState } from "react";
import "./App.css";

const products = [
  { name: "Café ", category: "Bebidas calientes", price: 12, stock: 24, accent: "" },
  { name: "TÉ", category: "Botanas", price: 10, stock: 18, accent: "" },
  { name: "Papas sabritas habanero", category: "Bebidas calientes", price: 20, stock: 9, accent: "" },
  { name: "cocacola 600", category: "Panadería", price: 25, stock: 6, accent: "" },
  { name: "Rebanada de pastel", category: "Repostería", price: 30, stock: 3, accent: "" },
  { name: "Agua 600", category: "Bebidas frías", price: 15, stock: 12, accent: "" },
  { name: "Galletas Chokis Chokolate", category: "Botanas", price: 23, stock: 20, accent: "" },
];

function App() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [display, setDisplay] = useState("0");
  const [storedValue, setStoredValue] = useState<number | null>(null);
  const [operator, setOperator] = useState<string | null>(null);

  function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsLoggedIn(true);
  }

  function calculate(first: number, second: number, action: string) {
    if (action === "+") return first + second;
    if (action === "-") return first - second;
    if (action === "x") return first * second;
    return second === 0 ? 0 : first / second;
  }

  function handleCalculator(value: string) {
    if (value === "C") {
      setDisplay("0");
      setStoredValue(null);
      setOperator(null);
      return;
    }

    if (["+", "-", "x", "/"].includes(value)) {
      setStoredValue(Number(display));
      setOperator(value);
      setDisplay("0");
      return;
    }

    if (value === "=") {
      if (storedValue !== null && operator) {
        setDisplay(String(calculate(storedValue, Number(display), operator)));
        setStoredValue(null);
        setOperator(null);
      }
      return;
    }

    setDisplay(display === "0" ? value : display + value);
  }

  function selectProduct(price: number) {
    setDisplay(String(price));
    setStoredValue(null);
    setOperator(null);
  }

  if (isLoggedIn) {
    return (
      <main className="app-shell calculator-page">
        <header className="topbar">
          <div className="brand-mark" aria-hidden="true">S</div>
          <div>
            <p className="eyebrow">SIGCAFE</p>
            <h1>Punto de venta</h1>
          </div>
          <button className="logout-button" onClick={() => setIsLoggedIn(false)}>Salir</button>
        </header>
        <section className="sales-layout">
          <section className="inventory-panel" aria-labelledby="inventory-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">CATÁLOGO DE PRODUCTOS</p>
                <h2 id="inventory-title">Productos</h2>
              </div>
              <span className="product-count">{products.length} artículos</span>
            </div>
            <div className="inventory-summary">
              <span className="summary-icon">$</span>
              <div>
                <strong>Venta del día</strong>
                <span>Precios actualizados</span>
              </div>
              <b>$2,846</b>
            </div>
            <div className="product-list">
              {products.map((product) => (
                <article className="product-row" key={product.name}>
                  <div className="product-icon" aria-hidden="true">{product.accent}</div>
                  <div className="product-info">
                    <strong>{product.name}</strong>
                    <span>{product.category}</span>
                    <small className={product.stock < 5 ? "low-stock" : ""}>
                      {product.stock < 5 ? "Últimas piezas" : `${product.stock} disponibles`}
                    </small>
                  </div>
                  <div className="product-action">
                    <strong>${product.price}</strong>
                    <button onClick={() => selectProduct(product.price)}>Usar precio</button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="calculator-card" aria-label="Calculadora">
            <div className="calculator-heading">
              <div>
                <p className="eyebrow">NUEVA VENTA</p>
                <h2>Calculadora</h2>
              </div>
              <span className="ticket-label">Ticket #0248</span>
            </div>
            <div className="calculator-display" aria-live="polite"><span>$</span>{display}</div>
            <div className="calculator-grid">
              {["C", "/", "x", "-", "7", "8", "9", "+", "4", "5", "6", "=", "1", "2", "3", "0"].map((value) => (
                <button className={`calculator-key ${["C", "/", "x", "-", "+"].includes(value) ? "operator-key" : ""} ${value === "=" ? "equals-key" : ""} ${value === "0" ? "zero-key" : ""}`} key={value} onClick={() => handleCalculator(value)}>
                  {value}
                </button>
              ))}
            </div>
            <div className="calculator-footer">
              <span>Importe capturado</span>
              <strong>${display}</strong>
            </div>
          </section>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell login-page">
      <section className="login-panel">
        <div className="brand-mark large" aria-hidden="true">S</div>
        <p className="eyebrow">SIGCAFE</p>
        <h1>Bienvenido</h1>
        <p className="intro">Ingresa para abrir tu calculadora.</p>
        <form className="login-form" onSubmit={handleLogin}>
          <label htmlFor="username">Usuario</label>
          <input id="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Tu usuario" />
          <label htmlFor="password">Contraseña</label>
          <input id="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Tu contraseña" />
          <button className="primary-button" type="submit">Entrar</button>
        </form>
      </section>
    </main>
  );
}

export default App;
