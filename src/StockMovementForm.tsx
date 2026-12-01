import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { Field } from "./components";
import type { Item } from "./model";

const resultsLimit = 8;
const kinds = ["Compra", "Merma", "Conteo"] as const;
type Kind = (typeof kinds)[number];
const formats = new Intl.NumberFormat("es-MX");
export const normalizeCatalogText = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-MX");

export function ArticleSearch({
  items,
  onPick,
  label = "Buscar artículo",
}: {
  items: Item[];
  onPick: (id: string) => void;
  label?: string;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(-1);
  const index = useMemo(
    () =>
      items.map((item) => ({
        item,
        text: normalizeCatalogText(`${item.name} ${item.pack}`),
      })),
    [items],
  );
  const results = useMemo(() => {
    const terms = normalizeCatalogText(query).trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const matches: Item[] = [];
    for (const entry of index) {
      if (terms.every((term) => entry.text.includes(term)))
        matches.push(entry.item);
      if (matches.length === resultsLimit) break;
    }
    return matches;
  }, [index, query]);
  const expanded = focused && results.length > 0;

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        if (!results.length) return;
        event.preventDefault();
        const direction = event.key === "ArrowDown" ? 1 : -1;
        setActive(
          !expanded || active === -1
            ? direction === 1
              ? 0
              : results.length - 1
            : Math.max(0, Math.min(active + direction, results.length - 1)),
        );
        setFocused(true);
        break;
      }
      case "Enter":
        event.preventDefault();
        if (expanded && results[active]) onPick(results[active].id);
        break;
      case "Escape":
        if (expanded) event.preventDefault();
        setFocused(false);
        setActive(-1);
        break;
    }
  }

  return (
    <div className="inventory-article-search">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name="article-search"
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? `${id}-results` : undefined}
        aria-activedescendant={
          expanded && results[active] ? `${id}-option-${active}` : undefined
        }
        autoFocus
        autoComplete="off"
        spellCheck={false}
        placeholder="Ej. leche o café"
        value={query}
        onKeyDown={handleKey}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setActive(-1);
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setFocused(true);
          setActive(-1);
        }}
      />
      <small className="report-muted" role="status">
        {items.length === 0
          ? "Sin artículos en inventario"
          : !query.trim()
            ? "Escribe el nombre o la presentación."
            : results.length === 0
              ? "Sin coincidencias."
              : results.length === resultsLimit
                ? "Hasta 8 coincidencias. Afina la búsqueda si hace falta."
                : `${results.length} ${results.length === 1 ? "coincidencia" : "coincidencias"}`}
      </small>
      {expanded && (
        <ul
          id={`${id}-results`}
          role="listbox"
          aria-label="Artículos encontrados"
          className="inventory-article-results"
        >
          {results.map((item, position) => (
            <li
              key={item.id}
              id={`${id}-option-${position}`}
              role="option"
              aria-selected={position === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(item.id)}
            >
              <span>
                <strong>{item.name}</strong>
                <small>
                  {item.pack} · {formats.format(item.factor)} {item.unit}
                </small>
              </span>
              <b>
                {formats.format(item.stock)} {item.unit}
              </b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function StockMovementForm({
  items,
  initial,
  save,
}: {
  items: Item[];
  initial?: string;
  save: (data: {
    item: string;
    kind: Kind;
    qty: number;
    reason: string;
  }) => void;
}) {
  const [selected, setSelected] = useState(initial ?? "");
  const [kind, setKind] = useState<Kind>("Compra");
  const [quantity, setQuantity] = useState("");
  const item = items.find((entry) => entry.id === selected);
  const isPurchase = kind === "Compra";
  const isCount = kind === "Conteo";
  const qty = Number(quantity);
  const minimum = isCount ? 0 : 1;
  const maximum =
    kind === "Merma" && item
      ? Math.min(item.stock, 1_000_000_000)
      : 1_000_000_000;
  const valid =
    quantity !== "" &&
    Number.isInteger(qty) &&
    qty >= minimum &&
    qty <= maximum;
  const delta =
    item && valid
      ? isPurchase
        ? qty * item.factor
        : isCount
          ? qty - item.stock
          : -qty
      : null;
  const signed = (n: number) => `${n > 0 ? "+" : ""}${formats.format(n)}`;

  if (!item) return <ArticleSearch items={items} onPick={setSelected} />;

  return (
    <form
      className="inventory-movement-form"
      onSubmit={(event) => {
        event.preventDefault();
        const reason = String(
          new FormData(event.currentTarget).get("reason"),
        ).trim();
        if (valid) save({ item: item.id, kind, qty, reason });
      }}
    >
      <div className="inventory-article-card">
        <div>
          <strong>{item.name}</strong>
          <small>
            Existencia actual · {formats.format(item.stock)} {item.unit}
          </small>
        </div>
        <button
          type="button"
          className="report-action"
          onClick={() => {
            setSelected("");
            setQuantity("");
          }}
        >
          Cambiar artículo
        </button>
      </div>
      <fieldset className="inventory-kind">
        <legend>Tipo de movimiento</legend>
        <div>
          {kinds.map((option) => (
            <label key={option}>
              <input
                type="radio"
                name="kind"
                value={option}
                checked={kind === option}
                onChange={() => {
                  setKind(option);
                  setQuantity("");
                }}
              />
              {option}
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        {isPurchase
          ? "Presentaciones recibidas"
          : isCount
            ? `Existencia física (${item.unit})`
            : `Cantidad perdida (${item.unit})`}
        <input
          autoFocus
          name="qty"
          type="number"
          inputMode="numeric"
          step="1"
          min={minimum}
          max={maximum}
          required
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
        />
      </label>
      {isPurchase && (
        <small className="report-muted">
          {item.pack} · {formats.format(item.factor)} {item.unit} por
          presentación
        </small>
      )}
      {kind === "Merma" && maximum === 0 && (
        <small className="report-muted">Este artículo está agotado.</small>
      )}
      {delta !== null && (
        <div
          className="inventory-movement-preview"
          aria-label="Vista previa del movimiento"
        >
          <div>
            <span>
              {isPurchase ? "Conversión de compra" : "Ajuste de existencia"}
            </span>
            <strong>
              {isPurchase &&
                `${formats.format(qty)} × ${formats.format(item.factor)} ${item.unit} → `}
              {signed(delta)} {item.unit}
            </strong>
          </div>
          <div>
            <span>Saldo después del movimiento</span>
            <strong>
              {formats.format(item.stock + delta)} {item.unit}
            </strong>
          </div>
        </div>
      )}
      <Field name="reason" label="Motivo" />
      <button className="primary" type="submit">
        Guardar movimiento
      </button>
    </form>
  );
}
