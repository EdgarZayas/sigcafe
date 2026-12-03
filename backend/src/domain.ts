import { createHash } from "node:crypto";

export type Role = "Cajero" | "Encargado" | "Administrador";
export type Row = Record<string, unknown>;
export type RegisterState = {
  box: string;
  products: Row[];
  items: Row[];
  recipe: Row[];
  sales: Row[];
  lines: Row[];
  shifts: Row[];
  movements: Row[];
  withdrawals: Row[];
  refunds: Row[];
  users: Array<{ name: string; role: Role }>;
  pending: number;
  lastSync: string | null;
  readAt: string;
  lastBackup: string | null;
  backupFolder?: string | null;
};

const now = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const bad = (message: string): never => { throw new Error(message); };
const str = (value: unknown, key: string): string => {
  if (typeof value !== "string" || !value.trim() || value.trim().length >= 1024)
    return bad(`Falta un valor válido para ${key}`);
  return value.trim();
};
const num = (value: unknown, key: string, min: number): number => {
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > 1_000_000_000)
    return bad(`Cantidad inválida para ${key}`);
  return value as number;
};
const row = (value: unknown): Row => value as Row;
const own = (state: RegisterState, actor: string, manager: boolean) => {
  const index = state.shifts.findIndex(s => s.closed == null && (manager || s.actor === actor));
  if (index < 0) return bad("Se requiere un turno abierto autorizado");
  return index;
};

function totals(state: RegisterState) {
  const byShift = new Map<string, { cash: number; card: number; refunds: number; withdrawn: number }>();
  const cashSales = new Map<string, number>();
  const get = (id: string) => {
    let value = byShift.get(id);
    if (!value) { value = { cash: 0, card: 0, refunds: 0, withdrawn: 0 }; byShift.set(id, value); }
    return value;
  };
  for (const sale of state.sales) {
    const id = String(sale.shift), amount = Number(sale.total), cut = get(id);
    if (sale.method === "Efectivo") { cut.cash += amount; cashSales.set(String(sale.id), amount); }
    if (sale.method === "Tarjeta") cut.card += amount;
  }
  for (const refund of state.refunds) {
    const amount = cashSales.get(String(refund.sale));
    if (amount != null) get(String(refund.shift)).refunds += amount;
  }
  for (const withdrawal of state.withdrawals)
    get(String(withdrawal.shift)).withdrawn += Number(withdrawal.amount);
  return byShift;
}

function moveStock(
  state: RegisterState, itemId: string, delta: number, kind: string,
  reason: string, actor: string, sale: string | null, at = now(),
) {
  const item = state.items.find(i => i.id === itemId);
  if (!item) return bad(`Insumo desconocido: ${itemId}`);
  const balance = Number(item.stock) + delta;
  if (!Number.isSafeInteger(balance) || balance < 0 || balance > 1_000_000_000)
    return bad(`Existencia insuficiente o fuera de rango para ${itemId}`);
  item.stock = balance;
  const seq = state.movements.reduce((max, m) => Math.max(max, Number(m.seq) || 0), 0) + 1;
  state.movements.push({ seq, item: itemId, qty: delta, balance, kind, reason, actor, sale, time: at });
}

function sell(state: RegisterState, input: Row, id: string, actor: string, manager: boolean, at: string) {
  const shiftIndex = own(state, actor, manager), shift = String(state.shifts[shiftIndex].id);
  const method = str(input.method, "method");
  if (method !== "Efectivo" && !(method === "Tarjeta" && input.confirmed === true))
    return bad("Confirma el pago en la terminal");
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 500)
    return bad("Carrito inválido");
  const seen = new Set<string>();
  let total = 0;
  const saleLines: Row[] = [];
  const moves: Array<[string, number, string]> = [];
  for (const value of input.lines) {
    const line = row(value), productId = str(line.product, "product");
    if (seen.has(productId)) return bad("Producto repetido en el carrito");
    seen.add(productId);
    const qty = num(line.qty, "qty", 1);
    if (qty > 999) return bad("Máximo 999 unidades por partida");
    const product = state.products.find(p => p.id === productId && p.active === 1);
    if (!product) return bad("Producto inactivo o desconocido");
    total += num(product.price, "price", 1) * qty;
    saleLines.push({ sale: id, product: productId, name: product.name, size: product.size, price: product.price, qty });
    const ingredients = state.recipe.filter(r => r.product === productId);
    if (!ingredients.length) return bad("Configura los insumos del producto");
    for (const ingredient of ingredients)
      moves.push([str(ingredient.item, "item"), -num(ingredient.qty, "qty", 1) * qty, str(product.kind, "kind")]);
  }
  const received = method === "Efectivo" ? num(input.received, "received", total) : total;
  for (const [item, qty, kind] of moves) moveStock(state, item, qty, kind, "Cobro", actor, id, at);
  state.lines.push(...saleLines);
  state.sales.push({ id, shift, actor, time: at, method, total, received, reason: null, requested: null, approved: null, returned: null });
}

function saveItem(state: RegisterState, input: Row) {
  const id = str(input.id, "id"), unit = str(input.unit, "unit");
  if (!["g", "ml", "pza"].includes(unit)) return bad("Unidad inválida");
  const existing = state.items.find(i => i.id === id);
  if (existing && existing.unit !== unit) return bad("La unidad del insumo no se puede cambiar");
  const item = {
    id, name: str(input.name, "name"), unit, pack: str(input.pack, "pack"),
    factor: num(input.factor, "factor", 1), minimum: num(input.minimum, "minimum", 0),
    stock: existing ? existing.stock : 0,
  };
  if (existing) Object.assign(existing, item); else state.items.push(item);
}

function saveProduct(state: RegisterState, input: Row) {
  const id = str(input.id, "id"), kind = str(input.kind, "kind");
  if (!["Preparado", "Reventa"].includes(kind)) return bad("Tipo inválido");
  if (typeof input.active !== "boolean") return bad("Estado inválido");
  if (!Array.isArray(input.recipe) || input.recipe.length === 0) return bad("Configura los insumos");
  const recipe = input.recipe.map(row);
  if (kind === "Reventa" && (recipe.length !== 1 || recipe[0].qty !== 1))
    return bad("Selecciona una unidad de reventa");
  const image = typeof input.image === "string" ? input.image : "";
  if (image.startsWith("data:image/webp;base64,")) {
    const data = image.slice("data:image/webp;base64,".length);
    if (data.length > 128 * 1024) return bad("La imagen del producto es demasiado grande");
    const bytes = Buffer.from(data, "base64");
    const chunk = bytes.subarray(8, 16).toString("ascii");
    if (!bytes.subarray(0, 4).equals(Buffer.from("RIFF")) || !["WEBPVP8 ", "WEBPVP8L", "WEBPVP8X"].includes(chunk))
      return bad("Imagen del producto inválida");
  } else if (!image) return bad("Falta una imagen válida");
  const next = {
    id, name: str(input.name, "name"), category: str(input.category, "category"),
    size: str(input.size, "size"), price: num(input.price, "price", 1), kind,
    active: Number(input.active), image,
  };
  const seen = new Set<string>();
  const nextRecipe = recipe.map(ingredient => {
    const item = str(ingredient.item, "item");
    if (seen.has(item)) return bad("Insumo repetido en la receta");
    seen.add(item);
    if (!state.items.some(i => i.id === item)) return bad("Insumo desconocido");
    return { product: id, item, qty: num(ingredient.qty, "qty", 1) };
  });
  const index = state.products.findIndex(p => p.id === id);
  if (index < 0) state.products.push(next); else state.products[index] = next;
  state.recipe = [...state.recipe.filter(r => r.product !== id), ...nextRecipe];
}

export function projectState(source: RegisterState, actor: string, role: Role): RegisterState & { user: string; role: Role } {
  const state = structuredClone(source);
  const report = reportFromState(state);
  state.sales = report.sales;
  state.shifts = report.shifts;
  state.items = report.items;
  state.movements = report.movements;
  state.refunds = report.refunds;
  state.withdrawals = report.withdrawals;
  if (role === "Cajero") {
    state.movements = [];
    state.items = [];
    state.refunds = [];
    state.withdrawals = [];
    state.shifts = state.shifts.filter(s => s.actor === actor);
    state.sales = state.sales.filter(s => s.actor === actor);
    const visible = new Set(state.sales.map(s => s.id));
    state.lines = state.lines.filter(line => visible.has(String(line.sale)));
  }
  if (role !== "Administrador") { state.users = []; state.recipe = []; }
  state.readAt = now();
  return Object.assign(state, { user: actor, role });
}

export function reportFromState(state: RegisterState) {
  const summary = totals(state);
  const shifts = [...state.shifts].sort((a, b) =>
    `${b.opened}:${b.id}`.localeCompare(`${a.opened}:${a.id}`),
  ).map(shift => {
    const cut = summary.get(String(shift.id)) ?? { cash: 0, card: 0, refunds: 0, withdrawn: 0 };
    return { ...shift, ...cut };
  });
  const items = [...state.items].sort((a, b) => String(a.name).localeCompare(String(b.name), "es-MX"));
  const withdrawals = [...state.withdrawals].sort((a, b) => String(b.time).localeCompare(String(a.time)));
  const refunds = [...state.refunds].sort((a, b) => String(a.time).localeCompare(String(b.time)));
  return {
    box: state.box,
    sales: [...state.sales].sort((a, b) =>
      `${b.time}:${b.id}`.localeCompare(`${a.time}:${a.id}`),
    ),
    lines: state.lines,
    shifts,
    items,
    movements: [...state.movements].sort((a, b) =>
      (Number(b.seq) || 0) - (Number(a.seq) || 0),
    ),
    refunds,
    withdrawals,
  };
}

export function applyOperation(
  inputState: RegisterState, actor: string, role: Role,
  action: string, input: Row, id: string, timestamp = now(),
) {
  const state = structuredClone(inputState), admin = role === "Administrador", manager = admin || role === "Encargado";
  const at = timestamp;
  switch (action) {
    case "open": {
      if (state.shifts.some(s => s.closed == null)) return bad("La caja ya tiene un turno abierto");
      state.shifts.push({ id, actor, opened: at, opening: num(input.opening, "opening", 0), closed: null, counted: null, expected: null });
      break;
    }
    case "close": {
      const index = own(state, actor, manager), shift = state.shifts[index], cut = totals(state).get(String(shift.id));
      shift.closed = at;
      shift.counted = num(input.counted, "counted", 0);
      shift.expected = Number(shift.opening) + (cut?.cash ?? 0) - (cut?.refunds ?? 0) - (cut?.withdrawn ?? 0);
      break;
    }
    case "sell": sell(state, input, id, actor, manager, at); break;
    case "withdraw": {
      if (!manager) return bad("Operación sin autorización");
      const shift = state.shifts[own(state, actor, true)], cut = totals(state).get(String(shift.id));
      const expected = Number(shift.opening) + (cut?.cash ?? 0) - (cut?.refunds ?? 0) - (cut?.withdrawn ?? 0);
      const amount = num(input.amount, "amount", 1);
      if (amount > expected) return bad("Efectivo insuficiente");
      state.withdrawals.push({ id, shift: shift.id, amount, reason: str(input.reason, "reason"), actor, time: at });
      break;
    }
    case "request": {
      const saleId = str(input.sale, "sale");
      const sale = state.sales.find(s => s.id === saleId && s.requested == null && (manager || s.actor === actor));
      if (!sale) return bad("Venta no disponible para cancelación");
      sale.requested = actor;
      sale.reason = str(input.reason, "reason");
      break;
    }
    case "approve": {
      if (!manager) return bad("Operación sin autorización");
      const saleId = str(input.sale, "sale");
      if (typeof input.returned !== "boolean") return bad("Indica destino de mercancía");
      const shift = state.shifts[own(state, actor, true)];
      const sale = state.sales.find(s => s.id === saleId && s.requested != null && s.approved == null);
      if (!sale) return bad("Solicitud inválida o turno cerrado");
      sale.approved = actor;
      sale.returned = Number(input.returned);
      state.refunds.push({ sale: saleId, shift: shift.id, time: at });
      if (input.returned) {
        const recovered = state.movements.filter(m => m.sale === saleId && m.kind === "Reventa");
        for (const movement of recovered) {
          const quantity = Number(movement.qty);
          if (!Number.isSafeInteger(quantity) || quantity > 0) return bad("Movimiento de venta inválido");
          moveStock(state, str(movement.item, "item"), -quantity, "Devolución", "Mercancía recuperada", actor, saleId, at);
        }
      }
      break;
    }
    case "stock": {
      if (!manager) return bad("Operación sin autorización");
      const itemId = str(input.item, "item"), item = state.items.find(i => i.id === itemId);
      if (!item) return bad("Insumo desconocido");
      const qty = num(input.qty, "qty", 0), kind = str(input.kind, "kind");
      const delta = kind === "Compra" && qty > 0 ? qty * Number(item.factor)
        : kind === "Merma" && qty > 0 ? -qty
          : kind === "Conteo" ? qty - Number(item.stock) : null;
      if (delta == null) return bad("Movimiento inválido");
      moveStock(state, itemId, delta, kind, str(input.reason, "reason"), actor, null, at);
      break;
    }
    case "item":
      if (!admin) return bad("Operación sin autorización");
      saveItem(state, input);
      break;
    case "product":
      if (!admin) return bad("Operación sin autorización");
      saveProduct(state, input);
      break;
    case "product_active": {
      if (!admin) return bad("Operación sin autorización");
      const product = state.products.find(p => p.id === str(input.id, "id"));
      if (!product) return bad("Producto desconocido");
      if (typeof input.active !== "boolean") return bad("Estado inválido");
      product.active = Number(input.active);
      break;
    }
    case "user": {
      if (!admin) return bad("Operación sin autorización");
      const name = str(input.name, "name"), nextRole = str(input.role, "role");
      if (!["Cajero", "Encargado", "Administrador"].includes(nextRole)) return bad("Rol inválido");
      if (name.toLowerCase() === actor.toLowerCase() && nextRole !== "Administrador") return bad("Conserva tu acceso administrativo");
      const existing = state.users.find(u => u.name.toLowerCase() === name.toLowerCase());
      if (existing) existing.role = nextRole as Role; else state.users.push({ name, role: nextRole as Role });
      break;
    }
    default: return bad("Operación sin autorización");
  }
  return { state, at };
}

export function eventPayload(action: string, input: Row) {
  const payload = structuredClone(input);
  if (action === "user") return JSON.stringify({ name: payload.name, role: payload.role });
  if (action === "product" && typeof payload.image === "string" && payload.image.startsWith("data:image/webp;base64,"))
    payload.image = `sha256:${createHash("sha256").update(payload.image).digest("hex")}`;
  return JSON.stringify(payload);
}

export function validPassword(value: unknown): value is string {
  return typeof value === "string" && Array.from(value).length >= 10;
}
