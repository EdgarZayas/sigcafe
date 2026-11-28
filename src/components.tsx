import type { ReactNode, FormEvent } from "react";
export function Table({
  headers,
  rows,
}: {
  headers: string[];
  rows: ReactNode[][];
}) {
  return (
    <div className="tablewrap">
      {rows.length ? (
        <table>
          <thead>
            <tr>
              {headers.map((h) => (
                <th scope="col" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">Sin registros</p>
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
}: {
  label: string;
  name: string;
  type?: string;
  initial?: string | number;
  min?: string;
  step?: string;
  required?: boolean;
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
        autoComplete={type === "password" ? "new-password" : "off"}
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
