// Analiza sąsiedztwa (jak analiza urbanistyczna do decyzji o warunkach zabudowy) i plan miejscowy.
// Czyste funkcje: parsowanie danych GUGiK i obliczenia; pobieranie jest w /api/site/context.

import type { Brief } from "./brief";
import type { Side } from "./massing";
import { extentsAt, parcelAlignment, pointInPolygon, polygonArea, rotY } from "./site";

export interface NeighborBuilding {
  id: string;
  /** Obrys w układzie lokalnym działki [x = wschód, z = południe]. */
  polygon: [number, number][];
  area: number;
  /** Prostokąt opisany: środek, wymiary i obrót (jak rotation.y w three.js). */
  box: { x: number; z: number; w: number; d: number; rot: number };
  /** Teren przy budynku względem h0 działki. */
  ground: number;
  /** Wysokość okapu i kalenicy nad terenem (z modelu pokrycia terenu); null – brak danych. */
  eave: number | null;
  ridge: number | null;
  pitched: boolean | null;
  pitch: number | null;
  storeys: number | null;
  /** Dom (a nie budynek gospodarczy / garaż). */
  house: boolean;
  /** Szerokość elewacji frontowej (wzdłuż ulicy). */
  front: number;
  /** Stoi na analizowanej działce. */
  onSite: boolean;
  /** Wskaźnik zabudowy działki, na której stoi (powierzchnia budynków / powierzchnia działki). */
  coverage: number | null;
}

export interface NeighborSummary {
  radius: number;
  houses: number;
  front: Range | null;
  eave: Range | null;
  ridge: Range | null;
  pitch: Range | null;
  pitchedShare: number | null;
  coverage: Range | null;
  maxStoreys: number | null;
}

/** Średnia i dopuszczalny zakres (±20%, jak w analizie do WZ). */
export interface Range { avg: number; min: number; max: number }

export interface Mpzp {
  status: "plan" | "brak" | "niedostepny";
  name?: string;
  symbol?: string;
  purpose?: string;
  resolution?: string;
  date?: string;
  url?: string;
  /** Teren pozwala na zabudowę mieszkaniową jednorodzinną. */
  residential?: boolean;
  message?: string;
}

export interface SiteContext {
  mpzp: Mpzp;
  buildings: NeighborBuilding[];
  summary: NeighborSummary;
  notes: string[];
}

// ---------------------------------------------------------------------------
// Siatka wysokości (Arc/Info ASCII Grid z WCS)

export interface Grid { ncols: number; nrows: number; xll: number; yll: number; cell: number; nodata: number; v: Float32Array }

export function parseAsciiGrid(text: string): Grid | null {
  const i = text.indexOf("ncols");
  if (i < 0) return null;
  const end = text.indexOf("--wcs", i);
  const tokens = text.slice(i, end > 0 ? end : undefined).split(/\s+/).filter(Boolean);
  const h: Record<string, number> = {};
  let k = 0;
  while (k < tokens.length - 1 && /^[a-z_]+$/i.test(tokens[k])) {
    h[tokens[k].toLowerCase()] = parseFloat(tokens[k + 1]);
    k += 2;
  }
  const ncols = h.ncols, nrows = h.nrows;
  if (!ncols || !nrows) return null;
  const v = new Float32Array(ncols * nrows);
  for (let n = 0; n < v.length && k + n < tokens.length; n++) v[n] = parseFloat(tokens[k + n]);
  return { ncols, nrows, xll: h.xllcorner ?? h.xllcenter, yll: h.yllcorner ?? h.yllcenter, cell: h.cellsize, nodata: h.nodata_value ?? -9999, v };
}

/** Wartości siatki w środkach komórek leżących w wielokącie [E, N]. */
function samplesIn(g: Grid, poly: [number, number][], pred?: (e: number, n: number) => boolean): number[] {
  let [e0, e1, n0, n1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [e, n] of poly) { e0 = Math.min(e0, e); e1 = Math.max(e1, e); n0 = Math.min(n0, n); n1 = Math.max(n1, n); }
  const out: number[] = [];
  const top = g.yll + g.nrows * g.cell;
  const i0 = Math.max(0, Math.floor((e0 - g.xll) / g.cell)), i1 = Math.min(g.ncols - 1, Math.ceil((e1 - g.xll) / g.cell));
  const j0 = Math.max(0, Math.floor((top - n1) / g.cell)), j1 = Math.min(g.nrows - 1, Math.ceil((top - n0) / g.cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const e = g.xll + (i + 0.5) * g.cell, n = top - (j + 0.5) * g.cell;
    if (!pointInPolygon(e, n, poly)) continue;
    if (pred && !pred(e, n)) continue;
    const val = g.v[j * g.ncols + i];
    if (val !== g.nodata && isFinite(val)) out.push(val);
  }
  return out;
}

const pct = (xs: number[], p: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))];
};

function distToEdge(e: number, n: number, poly: [number, number][]): number {
  let min = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((e - ax) * dx + (n - ay) * dy) / (dx * dx + dy * dy || 1)));
    min = Math.min(min, Math.hypot(e - ax - t * dx, n - ay - t * dy));
  }
  return min;
}

/** Wysokości budynku z modelu pokrycia terenu: kalenica (górne wartości), okap (przy ścianach). */
export function roofFromDsm(dsm: Grid, poly: [number, number][], groundAbs: number): Pick<NeighborBuilding, "eave" | "ridge" | "pitched" | "pitch"> & { short: number } {
  const all = samplesIn(dsm, poly);
  const ext = obb(poly);
  const short = Math.min(ext.w, ext.d);
  if (all.length < 6) return { eave: null, ridge: null, pitched: null, pitch: null, short };
  const edge = samplesIn(dsm, poly, (e, n) => distToEdge(e, n, poly) < 1.2);
  const ridge = pct(all, 0.95) - groundAbs;
  const eave = pct(edge.length >= 4 ? edge : all, 0.2) - groundAbs;
  if (!(ridge > 1.5) || ridge > 40) return { eave: null, ridge: null, pitched: null, pitch: null, short };
  const rise = ridge - eave;
  const pitched = rise > 1.0;
  const pitch = pitched ? Math.round((Math.atan(rise / Math.max(1, short / 2 - 0.6)) * 180) / Math.PI) : 0;
  return { eave: round1(Math.max(2.2, eave)), ridge: round1(ridge), pitched, pitch: Math.min(60, pitch), short };
}

/** Najmniejszy prostokąt opisany (środek, wymiary, obrót). */
export function obb(poly: [number, number][]): { x: number; z: number; w: number; d: number; rot: number } {
  const a = parcelAlignment(poly);
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of poly) {
    const [u, v] = rotY(x, z, -a);
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const [cx, cz] = rotY((u0 + u1) / 2, (v0 + v1) / 2, a);
  return { x: round2(cx), z: round2(cz), w: round2(u1 - u0), d: round2(v1 - v0), rot: a };
}

export function storeysFrom(eave: number | null, ridge: number | null, pitched: boolean | null): number | null {
  if (eave == null || ridge == null) return null;
  const base = eave < 4.3 ? 1 : eave < 7.3 ? 2 : 3;
  // wysoki dach nad parterem – poddasze użytkowe
  return base === 1 && pitched && ridge - eave > 3.2 ? 2 : base;
}

// ---------------------------------------------------------------------------
// Obrysy budynków z warstwy budynków (EGiB) – kontury na przezroczystym tle

/**
 * Punkty wewnątrz budynków narysowanych konturami: wypełnij tło od krawędzi obrazu,
 * to, co zostało zamknięte konturem, to wnętrza budynków. Zwraca piksele (środki wnętrz).
 */
export function buildingSeeds(rgba: Uint8Array | Buffer, w: number, h: number, minPixels = 30): [number, number][] {
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) ink[i] = rgba[i * 4 + 3] > 40 ? 1 : 0;
  const outside = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (i: number) => { if (!ink[i] && !outside[i]) { outside[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i / w) | 0;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }
  const seen = new Uint8Array(w * h);
  const seeds: [number, number][] = [];
  for (let s = 0; s < w * h; s++) {
    if (ink[s] || outside[s] || seen[s]) continue;
    const comp: number[] = [];
    const st = [s];
    seen[s] = 1;
    while (st.length) {
      const i = st.pop()!;
      comp.push(i);
      const x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && !ink[j] && !outside[j] && !seen[j]) { seen[j] = 1; st.push(j); }
      }
    }
    if (comp.length < minPixels) continue;
    const cx = comp.reduce((a, i) => a + (i % w), 0) / comp.length;
    const cy = comp.reduce((a, i) => a + ((i / w) | 0), 0) / comp.length;
    let best = comp[0], bd = Infinity;
    for (const i of comp) {
      const d = (i % w - cx) ** 2 + (((i / w) | 0) - cy) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    seeds.push([best % w, (best / w) | 0]);
  }
  return seeds;
}

// ---------------------------------------------------------------------------
// Podsumowanie jak w analizie urbanistycznej

const range = (xs: number[], tol = 0.2, r: (x: number) => number = round1): Range | null => {
  if (!xs.length) return null;
  const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
  return { avg: r(avg), min: r(avg * (1 - tol)), max: r(avg * (1 + tol)) };
};

export function summarize(buildings: NeighborBuilding[], radius: number): NeighborSummary {
  const houses = buildings.filter((b) => b.house && !b.onSite);
  const withH = houses.filter((b) => b.ridge != null);
  const pitchedOnes = withH.filter((b) => b.pitched);
  const pitches = pitchedOnes.map((b) => b.pitch!).filter((p) => p >= 10);
  const pitchAvg = pitches.length ? pitches.reduce((a, b) => a + b, 0) / pitches.length : null;
  return {
    radius,
    houses: houses.length,
    front: range(houses.map((b) => b.front)),
    eave: range(withH.map((b) => b.eave!)),
    ridge: range(withH.map((b) => b.ridge!)),
    pitch: pitchAvg == null ? null : { avg: Math.round(pitchAvg), min: Math.max(10, Math.round(pitchAvg - 7)), max: Math.min(55, Math.round(pitchAvg + 7)) },
    pitchedShare: withH.length ? round2(pitchedOnes.length / withH.length) : null,
    coverage: range(houses.map((b) => b.coverage).filter((c): c is number => c != null && c > 0.02 && c < 0.9), 0.2, (x) => Math.round(x * 1000) / 1000),
    // pojedyncze wyższe budynki (albo drzewa nad dachem) nie wyznaczają reguły – 80. percentyl
    maxStoreys: withH.length ? pct(withH.map((b) => b.storeys ?? 1), 0.8) : null,
  };
}

/** Wytyczne do briefu: z planu miejscowego, a gdy go nie ma – z analizy sąsiedztwa. */
export function rulesFromContext(ctx: SiteContext): { rules: Partial<Brief["rules"]>; notes: string[] } {
  const notes: string[] = [];
  const rules: Partial<Brief["rules"]> = {};
  if (ctx.mpzp.status === "plan") {
    notes.push(`Działka w planie miejscowym „${ctx.mpzp.name}” (${ctx.mpzp.symbol}: ${ctx.mpzp.purpose}). Parametry zabudowy (wysokość, dach, wskaźniki, linie zabudowy) sprawdź w uchwale ${ctx.mpzp.resolution ?? ""}${ctx.mpzp.url ? ` – ${ctx.mpzp.url}` : ""}.`);
    if (ctx.mpzp.residential === false) notes.push(`Uwaga: przeznaczenie ${ctx.mpzp.symbol} nie wygląda na zabudowę mieszkaniową – dom może być niedozwolony.`);
  }
  const s = ctx.summary;
  if (s.houses >= 2) {
    const src = ctx.mpzp.status === "plan" ? "Dla porównania sąsiedztwo" : `Bez planu miejscowego – wytyczne jak w analizie do WZ (${s.houses} domów w promieniu ${s.radius} m)`;
    const bits: string[] = [];
    if (s.front) bits.push(`elewacja frontowa ${pl(s.front.min)}–${pl(s.front.max)} m`);
    if (s.eave) bits.push(`okap ${pl(s.eave.min)}–${pl(s.eave.max)} m`);
    if (s.ridge) bits.push(`kalenica do ${pl(s.ridge.max)} m`);
    if (s.pitch && (s.pitchedShare ?? 0) >= 0.5) bits.push(`dach stromy ${s.pitch.min}–${s.pitch.max}°`);
    else if (s.pitchedShare != null && s.pitchedShare < 0.4) bits.push("dachy płaskie / niskie");
    if (s.coverage) bits.push(`zabudowa ${Math.round(s.coverage.min * 100)}–${Math.round(s.coverage.max * 100)}% działki`);
    notes.push(`${src}: ${bits.join(", ")}.`);
    if (ctx.mpzp.status !== "plan") {
      if (s.ridge) rules.maxRidgeHeight = Math.round(s.ridge.max * 2) / 2;
      if (s.pitch && (s.pitchedShare ?? 0) >= 0.6) {
        rules.roofType = "dwuspadowy";
        rules.minPitch = s.pitch.min;
        rules.maxPitch = s.pitch.max;
      } else if (s.pitchedShare != null && s.pitchedShare <= 0.3) rules.roofType = "plaski";
      if (s.maxStoreys) rules.maxStoreys = Math.min(3, s.maxStoreys);
    }
  } else if (ctx.mpzp.status !== "plan") {
    notes.push("Bez planu miejscowego i z mało zabudowanym sąsiedztwem – warunki zabudowy ustali gmina; zasada dobrego sąsiedztwa może być trudna do spełnienia.");
  }
  return { rules, notes };
}

/** Czy wytyczne w briefie są nietknięte (wartości domyślne). */
export function rulesUntouched(r: Brief["rules"]): boolean {
  return !r.maxRidgeHeight && r.roofType === "dowolny" && !r.minPitch && !r.maxPitch && !r.maxStoreys;
}

/** Wpisz wytyczne z kontekstu do briefu (force – nadpisz istniejące) i dopisz ustalenia. */
export function applyContext(b: Brief, ctx: SiteContext, force = false): Brief {
  const out = structuredClone(b);
  const { rules, notes } = rulesFromContext(ctx);
  if (force || rulesUntouched(out.rules)) Object.assign(out.rules, rules);
  for (const n of notes) if (!out.notes.includes(n)) out.notes.push(n);
  return out;
}

// ---------------------------------------------------------------------------
// Plan miejscowy (Krajowa Integracja MPZP, GetFeatureInfo w HTML)

export function parseMpzp(html: string): Mpzp {
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  if (/brak wyniku/i.test(text)) return { status: "brak", message: text.trim().slice(0, 200) };
  if (/server error|exception|invalid layer/i.test(text) || !/<t[hd]/i.test(html)) return { status: "niedostepny" };
  // tabela: wiersz nagłówków (th) i wiersz wartości (td)
  const table = html.match(/<table[\s\S]*?<\/table>/i)?.[0] ?? html;
  const cells = (tag: string) => [...table.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "gi"))].map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
  const th = cells("th"), td = cells("td");
  if (!th.length || !td.length) return { status: "niedostepny" };
  const rec: Record<string, string> = {};
  th.forEach((h, i) => { rec[h.toLowerCase()] = td[i] ?? ""; });
  const get = (...keys: string[]) => keys.map((k) => Object.entries(rec).find(([h]) => h.includes(k))?.[1]).find((v) => v);
  const symbol = get("oznaczenie", "symbol");
  const purpose = get("opis_oznac", "opis", "przeznaczenie", "rodzaj oznaczenia");
  const url = get("www", "link", "url") ?? html.match(/href="(https?:[^"]+)"/i)?.[1];
  const prefix = (symbol ?? "").toUpperCase();
  const residential = /^(\d+\s*)?(MN|MW|MU|M\b|MR|RM|ML)/.test(prefix) || /mieszkani/i.test(purpose ?? "");
  return {
    status: "plan",
    name: get("nazwa mpzp", "nazwa planu", "nazwa"),
    symbol,
    purpose,
    resolution: get("uchwalenie", "uchwała", "nr uchwały"),
    date: get("data obowiązywania", "data uchwalenia"),
    url,
    residential,
  };
}

// ---------------------------------------------------------------------------

export function frontWidth(poly: [number, number][], parcelAlign: number, entrance: Side): number {
  const ext = extentsAt(poly, parcelAlign);
  return round1(entrance === "N" || entrance === "S" ? ext.ew : ext.ns);
}

export { polygonArea };

const pl = (x: number) => String(x).replace(".", ",");

function round1(x: number) {
  return Math.round(x * 10) / 10;
}
function round2(x: number) {
  return Math.round(x * 100) / 100;
}
