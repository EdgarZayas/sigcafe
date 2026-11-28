import {
  asDate,
  localDate,
  operationZone,
  type Item,
  type Line,
  type Movement,
  type Sale,
  type Shift,
  type State,
} from "./model";

export type Report = Pick<
  State,
  "box" | "sales" | "lines" | "items" | "shifts" | "movements"
> &
  Partial<Pick<State, "refunds">>;
export type DateRange = { from: string; to: string };
export type ReportFilters = {
  period: "today" | "week" | DateRange;
  shift: string;
};
export const initialReportFilters: ReportFilters = {
  period: "today",
  shift: "",
};

export type Drilldown =
  | { kind: "sales" | "cancellations" | "stock" }
  | { kind: "interval" | "cut" | "product" | "waste"; key: string }
  | { kind: "payment"; method: "Efectivo" | "Tarjeta"; refunded: boolean }
  | { kind: "chart"; page: number };

const dayMs = 86_400_000;
const hourFormat = new Intl.DateTimeFormat("es-MX", {
  timeZone: operationZone,
  hour: "2-digit",
  hourCycle: "h23",
});
const chartDayFormat = new Intl.DateTimeFormat("es-MX", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
});
const fullDayFormat = new Intl.DateTimeFormat("es-MX", {
  timeZone: "UTC",
  dateStyle: "long",
});

function calendarDate(day: string) {
  return new Date(day + "T00:00:00Z");
}

export function addReportDays(day: string, step: number) {
  return new Date(calendarDate(day).getTime() + step * dayMs)
    .toISOString()
    .slice(0, 10);
}

export function reportRange(
  period: ReportFilters["period"],
  today: string,
): DateRange {
  if (typeof period === "object") return period;
  return {
    from: period === "week" ? addReportDays(today, -6) : today,
    to: today,
  };
}

export function reportDayLabel(day: string) {
  return fullDayFormat.format(calendarDate(day));
}

export function validReportRange(range: DateRange) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(range.from) &&
    /^\d{4}-\d{2}-\d{2}$/.test(range.to) &&
    range.from <= range.to
  );
}

function intervalKey(stamp: string, hourly: boolean) {
  const date = asDate(stamp);
  const day = localDate(date);
  return hourly ? `${day}T${hourFormat.format(date)}:00` : day;
}

export function matchingShifts(
  shifts: Shift[],
  range: DateRange,
  today: string,
) {
  return shifts
    .filter(
      (shift) =>
        localDate(shift.opened) <= range.to &&
        (shift.closed ? localDate(shift.closed) : today) >= range.from,
    )
    .sort((a, b) => (b.closed ?? b.opened).localeCompare(a.closed ?? a.opened));
}

export type RankedProduct = {
  key: string;
  name: string;
  size: string;
  units: number;
  amount: number;
  sales: Map<string, Sale>;
};
export type WasteGroup = {
  key: string;
  item: string;
  name: string;
  reason: string;
  unit: string;
  quantity: number;
  movements: Movement[];
};
export type PaymentRow = { sale: Sale; time: string };
type IntervalSales = { amount: number; sales: Sale[] };

export function summarizeReport(
  report: Report,
  range: DateRange,
  shift: Shift | undefined,
) {
  const inRange = (stamp: string) => {
    const day = localDate(stamp);
    return range.from <= day && day <= range.to;
  };
  const inScope = (record: { time: string; shift: string }) =>
    inRange(record.time) && (!shift || record.shift === shift.id);
  const sales = report.sales.filter(inScope);
  const active = sales.filter((sale) => !sale.approved);
  const salesById = new Map(report.sales.map((sale) => [sale.id, sale]));
  const activeById = new Map(active.map((sale) => [sale.id, sale]));
  const cancellations = sales.filter((sale) => sale.approved);
  const hourly = range.from === range.to;
  const byInterval = new Map<string, IntervalSales>();
  let total = 0;
  for (const sale of active) {
    total += sale.total;
    const key = intervalKey(sale.time, hourly);
    const entry = byInterval.get(key) ?? { amount: 0, sales: [] };
    entry.amount += sale.total;
    entry.sales.push(sale);
    byInterval.set(key, entry);
  }

  const refunds = (report.refunds ?? []).filter(inScope);
  const payments = (["Efectivo", "Tarjeta"] as const).map((method) => ({
    method,
    charged: sales
      .filter((sale) => sale.method === method)
      .map((sale): PaymentRow => ({ sale, time: sale.time })),
    refunded: refunds.flatMap((refund): PaymentRow[] => {
      const sale = salesById.get(refund.sale);
      return sale?.method === method ? [{ sale, time: refund.time }] : [];
    }),
  }));

  const products = new Map<string, RankedProduct>();
  const linesBySale = new Map<string, Line[]>();
  for (const line of report.lines) {
    const lines = linesBySale.get(line.sale) ?? [];
    lines.push(line);
    linesBySale.set(line.sale, lines);
    const sale = activeById.get(line.sale);
    if (!sale) continue;
    const key = JSON.stringify([line.product, line.size]);
    const entry = products.get(key) ?? {
      key,
      name: line.name,
      size: line.size,
      units: 0,
      amount: 0,
      sales: new Map<string, Sale>(),
    };
    entry.sales.set(sale.id, sale);
    entry.units += line.qty;
    entry.amount += line.qty * line.price;
    products.set(key, entry);
  }

  const itemsById = new Map(report.items.map((item) => [item.id, item]));
  const waste = new Map<string, WasteGroup>();
  const opened = shift ? asDate(shift.opened).getTime() : -Infinity;
  const closed = shift?.closed ? asDate(shift.closed).getTime() : Infinity;
  for (const movement of report.movements) {
    if (movement.kind !== "Merma" || !inRange(movement.time)) continue;
    const time = asDate(movement.time).getTime();
    if (time < opened || time > closed) continue;
    const key = JSON.stringify([movement.item, movement.reason]);
    const item = itemsById.get(movement.item);
    const entry = waste.get(key) ?? {
      key,
      item: movement.item,
      name: item?.name ?? movement.item,
      reason: movement.reason,
      unit: item?.unit ?? "",
      quantity: 0,
      movements: [],
    };
    entry.quantity -= movement.qty;
    entry.movements.push(movement);
    waste.set(key, entry);
  }

  const stock = report.items
    .filter((item) => item.stock <= item.minimum)
    .sort(replenishmentOrder);
  return {
    total,
    active,
    cancellations,
    byInterval,
    payments,
    linesBySale,
    products: [...products.values()].sort(
      (a, b) =>
        b.units - a.units ||
        b.amount - a.amount ||
        a.name.localeCompare(b.name, "es-MX"),
    ),
    waste: [...waste.values()].sort(
      (a, b) =>
        a.name.localeCompare(b.name, "es-MX") ||
        a.reason.localeCompare(b.reason, "es-MX"),
    ),
    stock,
  };
}

export function replenishmentOrder(a: Item, b: Item) {
  const urgency = (item: Item) =>
    item.stock <= 0
      ? 0
      : item.stock < item.minimum
        ? 1
        : item.stock === item.minimum
          ? 2
          : 3;
  return urgency(a) - urgency(b) || a.name.localeCompare(b.name, "es-MX");
}

export type ReportSummary = ReturnType<typeof summarizeReport>;
export type ChartInterval = {
  key: string;
  label: string;
  shortLabel: string;
  amount: number;
  tickets: number;
  state: "known" | "future" | "unknown";
};
const daysPerPage = 31;

export function chartPageCount(range: DateRange) {
  const days =
    (calendarDate(range.to).getTime() - calendarDate(range.from).getTime()) /
      dayMs +
    1;
  return Math.ceil(days / daysPerPage);
}

export function chartIntervals(
  range: DateRange,
  page: number,
  entries: Map<string, IntervalSales>,
  asOf: string | null,
  now: string,
): ChartInterval[] {
  const hourly = range.from === range.to;
  const total = hourly
    ? 24
    : Math.min(
        daysPerPage,
        (calendarDate(range.to).getTime() -
          calendarDate(range.from).getTime()) /
          dayMs -
          page * daysPerPage +
          1,
      );
  const through = asOf ? intervalKey(asOf, hourly) : "";
  const current = intervalKey(now, hourly);
  return Array.from({ length: total }, (_, index) => {
    const day = hourly
      ? range.from
      : addReportDays(range.from, page * daysPerPage + index);
    const hour = `${String(index).padStart(2, "0")}:00`;
    const key = hourly ? `${day}T${hour}` : day;
    const entry = entries.get(key);
    return {
      key,
      label: hourly ? hour : reportDayLabel(day),
      shortLabel: hourly ? hour : chartDayFormat.format(calendarDate(day)),
      amount: entry?.amount ?? 0,
      tickets: entry?.sales.length ?? 0,
      state: entry
        ? "known"
        : key > current
          ? "future"
          : key <= through
            ? "known"
            : "unknown",
    };
  });
}
