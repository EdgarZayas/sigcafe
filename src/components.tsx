import type { ReactNode, FormEvent } from "react";
export function Table({
  headers,
  rows,
  label,
  empty = "Sin registros",
  numeric = [],
  rowHeader = false,
  rowKeys,
}: {
  headers: string[];
  rows: ReactNode[][];
  label?: string;
  empty?: string;
  numeric?: number[];
  rowHeader?: boolean;
  rowKeys?: string[];
}) {
  return (
    <div className="tablewrap" role={label ? "region" : undefined} aria-label={label} tabIndex={label && rows.length ? 0 : undefined}>
      {rows.length ? (
        <table>
          <thead>
            <tr>
              {headers.map((h, index) => (
                <th scope="col" key={h} className={numeric.includes(index) ? "table-number" : undefined}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={rowKeys?.[i] ?? i}>
                {r.map((c, j) => j === 0 && rowHeader ? (
                  <th scope="row" key={j}>{c}</th>
                ) : (
                  <td key={j} className={numeric.includes(j) ? "table-number" : undefined}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">{empty}</p>
      )}
    </div>
  );
}
export function Form({
  title,
  children,
  submit,
  label = "Guardar",
}: {
  title: string;
  children: ReactNode;
  submit: (data: FormData) => void;
  label?: string;
}) {
  return (
    <form
      className="form"
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
    >
      <h2>{title}</h2>
      {children}
      <button className="primary">{label}</button>
    </form>
  );
}
export function Field({
  label,
  name,
  type = "text",
  initial = "",
  min = "0",
  step,
  required = true,
  autoComplete,
}: {
  label: string;
  name: string;
  type?: string;
  initial?: string | number;
  min?: string;
  step?: string;
  required?: boolean;
  autoComplete?: string;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        defaultValue={initial}
        min={min}
        step={step}
        required={required}
        autoComplete={autoComplete ?? (type === "password" ? "new-password" : "off")}
      />
    </label>
  );
}
export function Select({
  label,
  name,
  choices,
  initial,
}: {
  label: string;
  name: string;
  choices: [string, string][];
  initial?: string;
}) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={initial} required>
        {choices.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}
