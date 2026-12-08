"use client";
import { ReactNode } from "react";

export function Card({ title, children, aside }: { title?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-card p-5 shadow-[0_1px_0_rgba(0,0,0,0.03)]">
      {(title || aside) && (
        <div className="mb-4 flex items-baseline justify-between gap-4">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function NumField({ label, value, onChange, unit, step = 0.01, hint, warn }: {
  label: string; value: number; onChange: (v: number) => void; unit?: string; step?: number; hint?: string; warn?: string;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-muted">{label}</span>
      <span className={`flex items-center rounded-lg border bg-white focus-within:border-accent ${warn ? "border-warn" : "border-line"}`}>
        <input
          type="number" inputMode="decimal" step={step} min={0}
          className="num w-full rounded-lg bg-transparent px-3 py-2 outline-none"
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
        />
        {unit && <span className="whitespace-nowrap pr-3 text-xs text-muted">{unit}</span>}
      </span>
      {warn ? <span className="mt-1 block text-xs text-warn">{warn}</span> : hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function SelectField<T extends string | number>({ label, value, onChange, options }: {
  label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[];
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-muted">{label}</span>
      <select
        className="w-full rounded-lg border border-line bg-white px-3 py-2 outline-none focus:border-accent"
        value={String(value)}
        onChange={(e) => {
          const opt = options.find((o) => String(o.value) === e.target.value);
          if (opt) onChange(opt.value);
        }}
      >
        {options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-xl border border-line bg-card p-4">
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className="num mt-1 text-2xl font-semibold">{value}</div>
      {sub && <div className={`mt-1 text-xs ${tone === "bad" ? "text-bad" : tone === "good" ? "text-accent" : "text-muted"}`}>{sub}</div>}
    </div>
  );
}

/** Pozioma belka – jedna seria, jeden kolor; wartości jako tekst obok. */
export function BarList({ rows, format, highlight }: {
  rows: { key: string; label: string; value: number; note?: string }[]; format: (v: number) => string; highlight?: string;
}) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-2" role="list">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(9rem,14rem)_1fr_9.5rem] items-center gap-3 text-sm" title={`${r.label}: ${format(r.value)}`}>
          <span className={r.key === highlight ? "font-semibold" : ""}>{r.label}</span>
          <span className="h-3 rounded-r-[4px] bg-line/60">
            <span
              className={`block h-3 rounded-r-[4px] ${r.key === highlight ? "bg-accent" : "bg-accent/45"}`}
              style={{ width: `${(r.value / max) * 100}%` }}
            />
          </span>
          <span className="num whitespace-nowrap text-right">{format(r.value)}{r.note && <span className="ml-2 text-xs text-muted">{r.note}</span>}</span>
        </li>
      ))}
    </ul>
  );
}

/** Wykres słupkowy miesięczny (jedna seria) z podpowiedzią po najechaniu. */
export function MonthBars({ values, unit }: { values: number[]; unit: string }) {
  const months = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
  const max = Math.max(...values, 1);
  return (
    <div>
      <div className="flex h-36 items-end gap-[2px] border-b border-line">
        {values.map((v, i) => (
          <div key={i} className="group relative flex h-full flex-1 items-end" title={`${months[i]}: ${Math.round(v)} ${unit}`}>
            <div className="w-full rounded-t-[4px] bg-accent/70 group-hover:bg-accent" style={{ height: `${(v / max) * 100}%` }} />
            <div className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-1.5 py-0.5 text-[11px] text-white group-hover:block">
              {Math.round(v)} {unit}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px] text-[11px] text-muted">
        {months.map((m) => <span key={m} className="flex-1 text-center">{m}</span>)}
      </div>
    </div>
  );
}
