import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ArticleSearch, normalizeCatalogText } from "./StockMovementForm";
import { Field } from "./components";
import {
  cents,
  imagePath,
  localProductImagePrefix,
  money,
  type Product,
  type Run,
  type State,
} from "./model";
import "./ProductCatalog.css";

const photos = [
  "latte",
  "cafe",
  "agua",
  "te",
  "papas",
  "cola",
  "pastel",
  "galletas",
];
const photoLabels = [
  "Latte",
  "Café americano",
  "Agua",
  "Té",
  "Papas",
  "Refresco",
  "Pastel",
  "Galletas",
];

const maxPhotoData = 128 * 1024;

async function readProductPhoto(file: File) {
  if (!/\.(jpe?g|png|webp)$/i.test(file.name) || file.size > 20 * 1024 * 1024) {
    throw new Error("Elige una imagen JPG, PNG o WebP de hasta 20 MB.");
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("No se pudo leer esa imagen. Elige otro archivo.");
  });
  try {
    const scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (context) {
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.65, 0.45]) {
        const image = canvas.toDataURL("image/webp", quality);
        if (
          image.startsWith(localProductImagePrefix) &&
          image.length - localProductImagePrefix.length <= maxPhotoData
        )
          return image;
      }
    }
    throw new Error(
      "No se pudo preparar la imagen. Prueba con otra más pequeña.",
    );
  } finally {
    bitmap.close();
  }
}

export function ProductCatalog({ s, run }: { s: State; run: Run }) {
  const [selected, setSelected] = useState(s.products[0]?.id ?? "");
  const [search, setSearch] = useState("");
  const editorTitle = useRef<HTMLHeadingElement>(null);
  const catalogSearch = useRef<HTMLInputElement>(null);
  const focusEditor = useRef(false);
  const product = s.products.find((entry) => entry.id === selected);
  const terms = normalizeCatalogText(search)
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const products = s.products.filter((entry) => {
    const text = normalizeCatalogText(
      `${entry.name} ${entry.category} ${entry.size}`,
    );
    return terms.every((term) => text.includes(term));
  });

  useLayoutEffect(() => {
    if (!focusEditor.current) return;
    focusEditor.current = false;
    editorTitle.current?.focus({ preventScroll: true });
  }, [selected]);

  function select(id: string) {
    if (selected === id) editorTitle.current?.focus({ preventScroll: true });
    else {
      focusEditor.current = true;
      setSelected(id);
    }
  }

  return (
    <div className="product-workspace report-theme">
      <div className="product-workspace-grid">
        <section
          className="report-panel product-catalog-list"
          aria-labelledby="product-list-title"
        >
          <div className="report-panel-head">
            <h2 id="product-list-title">Catálogo</h2>
            <button
              className="primary"
              type="button"
              onClick={() => select("")}
            >
              Nuevo producto
            </button>
          </div>
          <label>
            Buscar producto
            <input
              ref={catalogSearch}
              type="search"
              placeholder="Nombre, categoría o presentación"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <p className="report-muted" role="status">
            {products.length} {products.length === 1 ? "producto" : "productos"}
          </p>
          {products.length ? (
            <ul className="product-catalog-rows">
              {products.map((entry) => (
                <li key={entry.id}>
                  <button
                    className="product-catalog-row"
                    type="button"
                    aria-current={selected === entry.id ? "true" : undefined}
                    onClick={() => select(entry.id)}
                  >
                    <img
                      src={imagePath(entry)}
                      alt=""
                      width="44"
                      height="44"
                      loading="lazy"
                    />
                    <span className="product-catalog-name">
                      <strong>{entry.name}</strong>
                      <small>
                        {entry.size} · {entry.category}
                      </small>
                    </span>
                    <span className="product-catalog-price">
                      <b>{money(entry.price)}</b>
                      {!entry.active && <small>Inactivo</small>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="report-empty">
              {search.trim()
                ? "Sin coincidencias"
                : "El catálogo aún está vacío"}
            </p>
          )}
        </section>
        <ProductEditor
          key={selected}
          s={s}
          product={product}
          run={run}
          onCreated={(id) => {
            setSearch("");
            select(id);
          }}
          title={editorTitle}
          back={() => catalogSearch.current?.focus()}
        />
      </div>
    </div>
  );
}

function ProductEditor({
  s,
  product,
  run,
  onCreated,
  title,
  back,
}: {
  s: State;
  product?: Product;
  run: Run;
  onCreated: (id: string) => void;
  title: RefObject<HTMLHeadingElement | null>;
  back: () => void;
}) {
  const [photo, setPhoto] = useState(product?.image ?? photos[0]);
  const [photoError, setPhotoError] = useState("");
  const [loadingPhoto, setLoadingPhoto] = useState(false);
  const photoFile = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState(product?.kind ?? "Reventa");
  const [recipe, setRecipe] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      s.recipe
        .filter((line) => line.product === product?.id)
        .map((line) => [line.item, String(line.qty)]),
    ),
  );
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const lastAdded = useRef("");
  const itemsById = new Map(s.items.map((item) => [item.id, item]));
  const entries = Object.entries(recipe);
  const linked = new Set(entries.map(([id]) => id));
  const availableItems = adding
    ? s.items.filter((item) => !linked.has(item.id))
    : [];

  return (
    <form
      className="product-editor"
      aria-labelledby="product-fields-title"
      onSubmit={async (event) => {
        event.preventDefault();
        if (loadingPhoto) return;
        const data = new FormData(event.currentTarget);
        if (
          !entries.length ||
          (kind === "Reventa" &&
            (entries.length !== 1 || Number(entries[0][1]) !== 1))
        ) {
          setMessage(
            kind === "Reventa"
              ? "Vincula un solo insumo con cantidad 1 para un producto de reventa."
              : "Agrega al menos un ingrediente a la receta.",
          );
          addButton.current?.focus();
          return;
        }
        const id = product?.id ?? crypto.randomUUID();
        setMessage("");
        const saved = await run("product", {
          id,
          name: data.get("name"),
          category: data.get("category"),
          size: data.get("size"),
          price: cents(String(data.get("price"))),
          kind,
          active: product ? !!product.active : true,
          image: photo,
          recipe: entries.map(([item, qty]) => ({ item, qty: Number(qty) })),
        });
        if (saved && !product) onCreated(id);
      }}
    >
      <div className="product-editor-grid">
        <section
          className="report-panel product-fields"
          aria-labelledby="product-fields-title"
        >
          <div className="report-panel-head">
            <h3 id="product-fields-title" ref={title} tabIndex={-1}>
              Datos del producto
            </h3>
            <button
              className="report-action product-back"
              type="button"
              onClick={back}
            >
              Volver al catálogo
            </button>
          </div>
          <div className="product-fields-grid">
            <Field name="name" label="Nombre" initial={product?.name} />
            <Field
              name="category"
              label="Categoría"
              initial={product?.category}
            />
            <Field name="size" label="Presentación" initial={product?.size} />
            <Field
              name="price"
              label="Precio MXN"
              type="number"
              min=".01"
              step=".01"
              initial={product ? product.price / 100 : ""}
            />
            <label>
              Tipo
              <select
                name="kind"
                value={kind}
                onChange={(event) => {
                  setKind(event.target.value);
                  setMessage("");
                }}
              >
                <option value="Reventa">Reventa</option>
                <option value="Preparado">Preparado</option>
              </select>
            </label>
          </div>
          <div className="product-photo">
            <div className="product-photo-frame">
              <img
                key={photo}
                src={imagePath({ image: photo })}
                alt=""
                width="94"
                height="76"
              />
            </div>
            <div className="product-photo-controls">
              <label>
                Fotografía
                <select
                  value={photo.startsWith(localProductImagePrefix) ? "" : photo}
                  disabled={loadingPhoto}
                  onChange={(event) => {
                    setPhoto(event.target.value);
                    setPhotoError("");
                  }}
                >
                  {photo.startsWith(localProductImagePrefix) ? (
                    <option value="" disabled>
                      Imagen de este equipo
                    </option>
                  ) : (
                    !photos.includes(photo) && (
                      <option value={photo}>{photo}</option>
                    )
                  )}
                  {photos.map((key, index) => (
                    <option key={key} value={key}>
                      {photoLabels[index]}
                    </option>
                  ))}
                </select>
              </label>
              <input
                ref={photoFile}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                onChange={async (event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (!file) return;
                  setLoadingPhoto(true);
                  setPhotoError("");
                  try {
                    setPhoto(await readProductPhoto(file));
                  } catch (error) {
                    setPhotoError(
                      error instanceof Error
                        ? error.message
                        : "No se pudo cargar la imagen.",
                    );
                  } finally {
                    setLoadingPhoto(false);
                  }
                }}
              />
              <button
                className="report-action"
                type="button"
                disabled={loadingPhoto}
                onClick={() => photoFile.current?.click()}
              >
                {loadingPhoto
                  ? "Preparando imagen…"
                  : "Elegir imagen del equipo"}
              </button>
            </div>
          </div>
          {photoError && (
            <p className="product-validation" role="alert">
              {photoError}
            </p>
          )}
        </section>
        <section
          className="report-panel product-recipe"
          aria-labelledby="product-recipe-title"
        >
          <div className="report-panel-head">
            <h3 id="product-recipe-title">
              {kind === "Reventa" ? "Insumo de reventa" : "Receta"}
            </h3>
            <span className="report-muted">
              {entries.length} {entries.length === 1 ? "insumo" : "insumos"}
            </span>
          </div>
          <p className="report-muted">
            {kind === "Reventa"
              ? "Vincula una unidad del insumo que se descuenta por venta."
              : "Consumo de inventario por unidad vendida."}
          </p>
          {entries.length ? (
            <ul className="product-recipe-rows">
              {entries.map(([id, qty]) => {
                const item = itemsById.get(id);
                const name = item?.name ?? id;
                return (
                  <li key={id}>
                    <strong>{name}</strong>
                    <label className="product-recipe-quantity">
                      <span>{item?.unit}</span>
                      <input
                        type="number"
                        aria-label={`Cantidad de ${name}${item ? ` (${item.unit})` : ""}`}
                        min="1"
                        step="1"
                        max="1000000000"
                        required
                        autoFocus={lastAdded.current === id}
                        value={qty}
                        onChange={(event) => {
                          setRecipe({ ...recipe, [id]: event.target.value });
                          setMessage("");
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="report-action"
                      aria-label={`Quitar ${name}`}
                      onClick={() => {
                        setRecipe(
                          Object.fromEntries(
                            entries.filter(([key]) => key !== id),
                          ),
                        );
                        setMessage("");
                        addButton.current?.focus();
                      }}
                    >
                      Quitar
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="report-empty">Sin insumos vinculados</p>
          )}
          <button
            ref={addButton}
            className="report-action product-add"
            type="button"
            aria-expanded={adding}
            aria-controls="product-recipe-search"
            onClick={() => setAdding(!adding)}
          >
            {adding ? "Cerrar búsqueda" : "Añadir insumo"}
          </button>
          <div id="product-recipe-search" hidden={!adding}>
            {adding && (
              <ArticleSearch
                items={availableItems}
                label="Buscar insumo"
                onPick={(id) => {
                  lastAdded.current = id;
                  setRecipe({ ...recipe, [id]: "1" });
                  setAdding(false);
                  setMessage("");
                }}
              />
            )}
          </div>
          {message && (
            <p className="product-validation" role="alert">
              {message}
            </p>
          )}
        </section>
      </div>
      <div className="product-save">
        {product && (
          <button
            className="report-action"
            type="button"
            disabled={loadingPhoto}
            onClick={() =>
              run("product_active", { id: product.id, active: !product.active })
            }
          >
            {product.active ? "Dar de baja" : "Reactivar producto"}
          </button>
        )}
        <button className="primary" type="submit" disabled={loadingPhoto}>
          Guardar producto y receta
        </button>
      </div>
    </form>
  );
}
