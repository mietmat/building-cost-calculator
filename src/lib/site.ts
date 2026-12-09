// Działka z ewidencji gruntów (ULDK GUGiK) i teren (NMT GUGiK).
// Układ lokalny: x = wschód, z = południe (jak w bryle), środek = środek ciężkości działki.
// Współrzędne państwowe: EPSG:2180 (PUWG 1992), E = easting, N = northing.

import type { Layout, Massing, Side } from "./massing";
import { garageRect } from "./massing";
import type { SiteContext } from "./neighbors";

export interface ParcelInfo {
  id: string;
  parcel: string;
  region: string;
  commune: string;
  county: string;
  voivodeship: string;
}

export interface Terrain {
  /** Lewy górny róg siatki (x min, z min) w układzie lokalnym. */
  x0: number;
  z0: number;
  step: number;
  nx: number;
  nz: number;
  /** Wysokości względem h0, wiersz po wierszu (z rośnie), w wierszu x rośnie. */
  h: number[];
  /** Wysokość odniesienia (m n.p.m.) – środek działki. */
  h0: number;
}

export interface Site {
  info: ParcelInfo;
  /** Środek układu lokalnego w EPSG:2180. */
  center: [number, number];
  /** Granica działki w układzie lokalnym [x, z]. */
  polygon: [number, number][];
  area: number;
  terrain: Terrain | null;
  /** Granica w WGS84 [lat, lng] – do mapy. */
  wgs?: [number, number][];
  /** Plan miejscowy i analiza sąsiedztwa (pobierane po wybraniu działki). */
  context?: SiteContext;
}

/** Położenie budynku na działce: przesunięcie środka bryły i dodatkowy obrót (stopnie). */
export interface Placement { x: number; z: number; rot: number }

export const SITE_SETBACK = 4; // m – ściana z oknami od granicy działki (WT §12)
export const SITE_SETBACK_BLIND = 3; // m – ściana bez okien

export function parcelLabel(i: ParcelInfo): string {
  if (i.id.startsWith("szkic")) return `działka narysowana na mapie${i.commune ? `, gm. ${i.commune}` : ""}`;
  return `dz. ${i.parcel}, obręb ${i.region}, gm. ${i.commune}${i.county ? `, ${i.county}` : ""}`;
}

/** Odpowiedź ULDK: pierwsza linia to liczba wyników (lub -1 z komunikatem), dalej rekordy rozdzielone "|". */
export function parseUldk(text: string, fields: string[]): Record<string, string>[] {
  const lines = text.trim().split(/\r?\n/);
  const status = parseInt(lines[0], 10);
  if (!(status >= 0)) return [];
  return lines.slice(1).filter(Boolean).map((l) => {
    const parts = l.split("|");
    return Object.fromEntries(fields.map((f, i) => [f, (parts[i] ?? "").trim()]));
  });
}

/** Zewnętrzny pierścień z WKT POLYGON / MULTIPOLYGON (pierwszy wielokąt), współrzędne [E, N]. */
export function parseWktRing(wkt: string): [number, number][] {
  const s = wkt.replace(/^SRID=\d+;/i, "");
  const m = s.match(/\(\(+([^()]+)\)/);
  if (!m) return [];
  const pts = m[1].split(",").map((p) => p.trim().split(/\s+/).map(Number) as [number, number]);
  const ring = pts.filter((p) => p.length >= 2 && isFinite(p[0]) && isFinite(p[1]));
  if (ring.length > 1) {
    const [a, b] = [ring[0], ring[ring.length - 1]];
    if (a[0] === b[0] && a[1] === b[1]) ring.pop();
  }
  return ring;
}

export function polygonArea(p: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

export function centroid(p: [number, number][]): [number, number] {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    const f = x1 * y2 - x2 * y1;
    a += f;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-9) return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
  return [cx / (3 * a), cy / (3 * a)];
}

/** Pierścień [E, N] → układ lokalny [x = wschód, z = południe] względem środka. */
export function toLocal(ring: [number, number][], center: [number, number]): [number, number][] {
  return ring.map(([e, n]) => [round2(e - center[0]), round2(-(n - center[1]))]);
}

export function pointInPolygon(x: number, z: number, p: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i];
    const [xj, zj] = p[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function distPointSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** Najmniejsza odległość między obrysem budynku (wielokąty) a granicą działki; ujemna, gdy wychodzi poza działkę. */
export function boundaryClearance(footprint: [number, number][][], parcel: [number, number][]): number {
  let min = Infinity;
  for (const poly of footprint) {
    for (const [x, z] of poly) {
      if (!pointInPolygon(x, z, parcel)) return -1;
      for (let i = 0; i < parcel.length; i++) {
        const [a, b] = [parcel[i], parcel[(i + 1) % parcel.length]];
        min = Math.min(min, distPointSeg(x, z, a[0], a[1], b[0], b[1]));
      }
    }
    // wierzchołki działki wchodzące w budynek (działka wklęsła)
    for (const [x, z] of parcel) {
      if (pointInPolygon(x, z, poly)) return -1;
      for (let i = 0; i < poly.length; i++) {
        const [a, b] = [poly[i], poly[(i + 1) % poly.length]];
        min = Math.min(min, distPointSeg(x, z, a[0], a[1], b[0], b[1]));
      }
    }
  }
  return min;
}

/** Obrót bryły (radiany, jak rotation.y w three.js) dla strony ogrodowej. */
export const FACING_ROT: Record<Side, number> = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };

/** Punkt bryły (x, z w układzie skrzydeł, środek bryły w 0) → świat, obrót jak three.js rotation.y. */
export function rotY(x: number, z: number, a: number): [number, number] {
  const c = Math.cos(a), s = Math.sin(a);
  return [x * c + z * s, -x * s + z * c];
}

/**
 * Kierunek działki: kąt obrotu bryły (radiany, w przedziale (-π/4, π/4]), przy którym jej osie
 * są równoległe do boków najmniejszego prostokąta opisanego na działce.
 */
export function parcelAlignment(p: [number, number][]): number {
  let best = { area: Infinity, a: 0 };
  for (let i = 0; i < p.length; i++) {
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.5) continue;
    const phi = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const ext = extentsAt(p, -phi);
    const area = ext.ew * ext.ns;
    if (area < best.area - 1e-6) best = { area, a: normQuarter(-phi) };
  }
  return best.a;
}

function normQuarter(a: number): number {
  const q = Math.PI / 2;
  let r = ((a % q) + q) % q;
  if (r > q / 2) r -= q;
  return r;
}

/** Wymiary działki wzdłuż osi bryły obróconej o kąt a: ew – wzdłuż osi x bryły, ns – wzdłuż osi z. */
export function extentsAt(p: [number, number][], a: number): { ew: number; ns: number } {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of p) {
    // świat → bryła: obrót o -a
    const [u, v] = rotY(x, z, -a);
    x0 = Math.min(x0, u); x1 = Math.max(x1, u);
    z0 = Math.min(z0, v); z1 = Math.max(z1, v);
  }
  return { ew: x1 - x0, ns: z1 - z0 };
}

/** Wysokość terenu (względem h0) w punkcie lokalnym, interpolacja dwuliniowa. */
export function heightAt(t: Terrain | null | undefined, x: number, z: number): number {
  if (!t) return 0;
  const fx = Math.max(0, Math.min(t.nx - 1.0001, (x - t.x0) / t.step));
  const fz = Math.max(0, Math.min(t.nz - 1.0001, (z - t.z0) / t.step));
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const h = (ii: number, jj: number) => t.h[jj * t.nx + ii];
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}

/** Spadek terenu na działce: różnica wysokości i średnie nachylenie w %. */
export function siteSlope(site: Site): { drop: number; percent: number; downhill: Side | null } {
  const t = site.terrain;
  if (!t) return { drop: 0, percent: 0, downhill: null };
  const hs: number[] = [];
  let gx = 0, gz = 0, n = 0;
  for (let j = 0; j < t.nz; j++) for (let i = 0; i < t.nx; i++) {
    const x = t.x0 + i * t.step, z = t.z0 + j * t.step;
    if (!pointInPolygon(x, z, site.polygon)) continue;
    hs.push(t.h[j * t.nx + i]);
    if (i + 1 < t.nx && j + 1 < t.nz) {
      gx += (t.h[j * t.nx + i + 1] - t.h[j * t.nx + i]) / t.step;
      gz += (t.h[(j + 1) * t.nx + i] - t.h[j * t.nx + i]) / t.step;
      n++;
    }
  }
  if (!hs.length || !n) return { drop: 0, percent: 0, downhill: null };
  gx /= n; gz /= n;
  const percent = Math.hypot(gx, gz) * 100;
  // spadek w stronę, w którą teren obniża się najszybciej
  const downhill: Side = Math.abs(gx) > Math.abs(gz) ? (gx < 0 ? "E" : "W") : gz < 0 ? "S" : "N";
  return { drop: round2(Math.max(...hs) - Math.min(...hs)), percent: Math.round(percent * 10) / 10, downhill: percent < 1 ? null : downhill };
}

/** Prostokąty obrysu bryły (skrzydła + garaż) w układzie skrzydeł, ze środkiem bryły w (0, 0). */
export function footprintRects(layout: Layout): [number, number, number, number][] {
  const m = layout.massing;
  const [cx, cz] = [layout.metrics.totalWidth / 2, m.depth / 2];
  const rects: [number, number, number, number][] = layout.wings.map((w) => [w.x0 - cx, w.z0 - cz, w.x1 - cx, w.z1 - cz]);
  const g = garageRect(m);
  if (g) rects.push([g.x0 - cx, g.z0 - cz, g.x1 - cx, g.z1 - cz]);
  return rects;
}

/** Całkowity obrót bryły na działce (radiany). */
export function buildingRotation(m: Massing): number {
  return FACING_ROT[m.gardenFacing ?? "S"] + ((m.placement?.rot ?? 0) * Math.PI) / 180;
}

/** Obrys budynku w układzie lokalnym działki. */
export function footprintOnSite(layout: Layout, placement: Placement = layout.massing.placement ?? { x: 0, z: 0, rot: 0 }): [number, number][][] {
  const a = FACING_ROT[layout.massing.gardenFacing ?? "S"] + (placement.rot * Math.PI) / 180;
  return footprintRects(layout).map(([x0, z0, x1, z1]) =>
    ([[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as [number, number][]).map(([x, z]) => {
      const [u, v] = rotY(x, z, a);
      return [u + placement.x, v + placement.z] as [number, number];
    }),
  );
}

const SIDE_VEC: Record<Side, [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };

/**
 * Najlepsze położenie budynku na działce: wszędzie co najmniej 4 m od granic,
 * możliwie blisko wjazdu (krótki podjazd, duży ogród z drugiej strony).
 */
export function bestPlacement(layout: Layout, site: Site, rot: number, entrance: Side | null): { placement: Placement; clearance: number } {
  const [ex, ez] = entrance ? SIDE_VEC[entrance] : [0, 0];
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of site.polygon) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const span = Math.max(x1 - x0, z1 - z0);
  const step = Math.max(0.5, span / 60);
  const frontMax = Math.max(...site.polygon.map(([px, pz]) => px * ex + pz * ez));
  const setback = layout.massing.frontSetback ?? 0;
  let best: { p: Placement; c: number; score: number } | null = null;
  for (let x = x0; x <= x1; x += step) for (let z = z0; z <= z1; z += step) {
    const p = { x: round2(x), z: round2(z), rot };
    const fp = footprintOnSite(layout, p);
    const c = boundaryClearance(fp, site.polygon);
    // odsunięcie od granicy od strony wjazdu (parking przed domem, linia zabudowy)
    const front = entrance ? frontMax - Math.max(...fp.flat().map(([px, pz]) => px * ex + pz * ez)) : Infinity;
    const okFront = front >= setback - 0.05;
    // ponad 6 m od granic – lepiej (linia zabudowy, dojazd), potem jak najbliżej wjazdu
    const tier = c >= 6 ? 2 : c >= SITE_SETBACK ? 1 : 0;
    const score = (okFront ? 1e7 : -front * 1e3) + tier * 1e6 + (tier > 0 ? (x * ex + z * ez) * 10 - Math.hypot(x, z) * 0.1 : c * 100);
    if (!best || score > best.score) best = { p, c, score };
  }
  return best ? { placement: best.p, clearance: round2(best.c) } : { placement: { x: 0, z: 0, rot }, clearance: -1 };
}

/** Ostrzeżenia dla położenia budynku na działce. */
export function siteWarnings(layout: Layout, site: Site): string[] {
  const out: string[] = [];
  const c = boundaryClearance(footprintOnSite(layout), site.polygon);
  if (c < 0) out.push("Budynek wychodzi poza granice działki – przesuń go lub zmniejsz bryłę.");
  else if (c < SITE_SETBACK_BLIND) out.push(`Budynek stoi ${fmt(c)} m od granicy działki – minimum to 3 m (ściana bez okien) i 4 m (ściana z oknami).`);
  else if (c < SITE_SETBACK) out.push(`Budynek stoi ${fmt(c)} m od granicy – ściana od tej strony nie może mieć okien ani drzwi (min. 4 m).`);
  const t = site.terrain;
  if (t) {
    const hs = footprintOnSite(layout).flat().map(([x, z]) => heightAt(t, x, z));
    const d = Math.max(...hs) - Math.min(...hs);
    if (d > 1.5 && !layout.massing.lower) out.push(`Pod budynkiem teren opada o ${fmt(d)} m – warto dodać użytkową kondygnację w stoku (Położenie na działce).`);
    else if (d > 0.6) out.push(`Pod budynkiem teren opada o ${fmt(d)} m – wyższa podmurówka od niższej strony.`);
  }
  return out;
}

/** Krótki opis działki dla architekta (bez geometrii). */
export function siteSummary(site: Site): string {
  const ext = extentsAt(site.polygon, parcelAlignment(site.polygon));
  const s = siteSlope(site);
  const names: Record<Side, string> = { N: "północ", S: "południe", E: "wschód", W: "zachód" };
  return `${parcelLabel(site.info)}; powierzchnia ${site.area} m²; ok. ${Math.round(ext.ew)} × ${Math.round(ext.ns)} m (wsch.–zach. × płn.–płd.)` +
    (site.terrain ? `; ${site.terrain.h0.toFixed(0)} m n.p.m.; ` + (s.percent >= 1 ? `spadek ok. ${s.percent}% w stronę: ${names[s.downhill ?? "S"]} (różnica ${s.drop} m)` : "teren płaski") : "") +
    (site.context?.notes.length ? `. ${site.context.notes.join(" ")}` : "");
}

/** WGS84 (stopnie) → PL-1992 / EPSG:2180 [E, N] – odwzorowanie Gaussa-Krügera na GRS80. */
export function wgsTo2180(lat: number, lon: number): [number, number] {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9993;
  const e2 = f * (2 - f), e4 = e2 * e2, e6 = e4 * e2, ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180, dl = ((lon - 19) * Math.PI) / 180;
  const s = Math.sin(phi), c = Math.cos(phi), t = Math.tan(phi);
  const N = a / Math.sqrt(1 - e2 * s * s), T = t * t, C = ep2 * c * c, A = dl * c;
  const M = a * ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi - ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi)
    + ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) - ((35 * e6) / 3072) * Math.sin(6 * phi));
  const x = k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5) / 120);
  const y = k0 * (M + N * t * (A * A / 2 + ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 + ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6) / 720));
  return [500000 + x, y - 5300000];
}

/** Ile procent działki zajmuje budynek. */
export function coverage(layout: Layout, site: Site): number {
  const fp = footprintRects(layout).reduce((a, [x0, z0, x1, z1]) => a + (x1 - x0) * (z1 - z0), 0);
  return site.area > 0 ? Math.round((fp / site.area) * 1000) / 10 : 0;
}

function round2(x: number) {
  return Math.round(x * 100) / 100;
}
function fmt(x: number) {
  return (Math.round(x * 10) / 10).toString().replace(".", ",");
}
