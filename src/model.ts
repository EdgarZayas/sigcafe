import { invoke } from "@tauri-apps/api/core";
export type Product = {
  id: string;
  name: string;
  category: string;
  size: string;
  price: number;
  kind: string;
  active: number;
  image: string;
};
export type Item = {
  id: string;
  name: string;
  unit: string;
  pack: string;
  factor: number;
  minimum: number;
  stock: number;
};
export type Sale = {
  id: string;
  shift: string;
  actor: string;
  time: string;
  method: string;
  total: number;
  received: number;
  reason: string | null;
  requested: string | null;
  approved: string | null;
  returned: number | null;
};
export type Line = {
  sale: string;
  product: string;
  name: string;
  size: string;
  price: number;
  qty: number;
};
export type Shift = {
  id: string;
  actor: string;
  opened: string;
  opening: number;
  closed: string | null;
  counted: number | null;
  expected: number | null;
  cash: number;
  refunds: number;
  withdrawn: number;
  card: number;
};
export type Movement = {
  seq: number;
  item: string;
  qty: number;
  balance: number;
  kind: string;
  reason: string;
  actor: string;
  sale: string | null;
  time: string;
};
export type State = {
  box: string;
  user: string;
  role: string;
  products: Product[];
  items: Item[];
  recipe: { product: string; item: string; qty: number }[];
  sales: Sale[];
  lines: Line[];
  shifts: Shift[];
  movements: Movement[];
  users: { name: string; role: string }[];
  pending: number;
  lastSync: string | null;
  lastBackup: string | null;
  backupPath?: string;
  backupFolder?:string;
  refunds:{sale:string,shift:string,time:string}[];
};
export type Run = (
  action: string,
  args?: Record<string, unknown>,
  id?: string,
) => Promise<boolean>;
export const rpc = <T>(
  action: string,
  args: Record<string, unknown> = {},
  id = crypto.randomUUID() as string,
) => invoke<T>("operate", { action, args, id });
export const money = (n: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(
    n / 100,
  );
export const cents = (n: string) => Math.round(Number(n) * 100);
export const localDate = (stamp: string) =>
  new Date(stamp.replace(" ", "T") + "Z").toLocaleDateString("sv-SE");
export const when = (stamp: string) =>
  new Date(stamp.replace(" ", "T") + "Z").toLocaleString("es-MX");
export const imagePath = (p: Product) =>
  "/media/productos/" + encodeURIComponent(p.image) + ".webp";
