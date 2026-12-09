// Niwelacja terenu wokół domu: wypłaszczenia (dom, kondygnacja w stoku, taras, parking, podjazd),
// skarpy 1:1,5 do terenu istniejącego, objętości wykopu i nasypu.

import { Layout, Side, garageRect } from "./massing";
import { buildingRotation, footprintOnSite, heightAt, pointInPolygon, rotY } from "./site";

/** Wypłaszczenie w układzie bryły (x – wzdłuż, z – od wejścia (0) do ogrodu); poziomy względem posadzki parteru. */
export interface Pad {
  kind: "wykop" | "dom" | "dolna" | "taras" | "parking" | "podjazd";
  x0: number; z0: number; x1: number; z1: number;
  /** Poziom; przy rampie – na początku (z0 dla osi z), y1 – na końcu. */
  y0: number;
  y1?: number;
}

export interface Grading {
  pads: Pad[];
  /** Rzędna posadzki parteru względem h0 terenu działki. */
  hb: number;
  cut: number;
  fill: number;
  /** Utwardzenia: parking, podjazd, opaska wokół domu [m²]. */
  paved: number;
  /** Spadek podjazdu [%]. */
  drivewaySlope: number;
  warnings: string[];
  /** Teren po niwelacji w układzie działki (jak Terrain.h – względem h0). */
  height: (x: number, z: number) => number;
}

const SLOPE = 1 / 1.5; // skarpa 1:1,5
const REACH = 14; // dalej od wypłaszczeń teren bez zmian
export const PARK_DEPTH = 5.5;
const PARK_GAP = 1.2;

/** Poziom posadzki parteru: najwyższy punkt terenu pod budynkiem + 15 cm. */
export function floorLevel(layout: Layout): number {
  const site = layout.massing.site;
  if (!site?.terrain) return 0;
  const pl = layout.massing.placement ?? { x: 0, z: 0, rot: 0 };
  return Math.max(...footprintOnSite(layout, pl).flat().map(([x, z]) => heightAt(site.terrain!, x, z))) + 0.15;
}

/** Przeliczenia między układem bryły a działki. */
export function frames(layout: Layout) {
  const m = layout.massing;
  const pl = m.placement ?? { x: 0, z: 0, rot: 0 };
  const rot = buildingRotation(m);
  const [cx, cz] = [layout.metrics.totalWidth / 2, m.depth / 2];
  return {
    toSite: (x: number, z: number): [number, number] => { const [u, v] = rotY(x - cx, z - cz, rot); return [u + pl.x, v + pl.z]; },
    toLocal: (sx: number, sz: number): [number, number] => { const [u, v] = rotY(sx - pl.x, sz - pl.z, -rot); return [u + cx, v + cz]; },
  };
}

/** Strona bryły (w jej układzie), od której teren jest najniżej, i jak nisko pod posadzką parteru. */
export function downhillSide(layout: Layout): { side: Side; depth: number } | null {
  const site = layout.massing.site;
  if (!site?.terrain) return null;
  const hb = floorLevel(layout);
  const { toSite } = frames(layout);
  const W = layout.massing.width, D = layout.massing.depth;
  const at = (x: number, z: number) => hb - heightAt(site.terrain!, ...toSite(x, z));
  const sides: [Side, number][] = [
    ["N", (at(W * 0.25, -0.5) + at(W * 0.75, -0.5)) / 2],
    ["S", (at(W * 0.25, D + 0.5) + at(W * 0.75, D + 0.5)) / 2],
    ["W", (at(-0.5, D * 0.3) + at(-0.5, D * 0.7)) / 2],
    ["E", (at(W + 0.5, D * 0.3) + at(W + 0.5, D * 0.7)) / 2],
  ];
  sides.sort((a, b) => b[1] - a[1]);
  return { side: sides[0][0], depth: Math.round(sides[0][1] * 100) / 100 };
}

const padLevel = (p: Pad, x: number, z: number) => {
  if (p.y1 == null) return p.y0;
  const t = Math.max(0, Math.min(1, (z - p.z0) / Math.max(0.01, p.z1 - p.z0)));
  return p.y0 + (p.y1 - p.y0) * t;
};
const distRect = (p: Pad, x: number, z: number) => Math.hypot(Math.max(p.x0 - x, 0, x - p.x1), Math.max(p.z0 - z, 0, z - p.z1));

export function computeGrading(layout: Layout): Grading | null {
  const m = layout.massing;
  const site = m.site;
  const t = site?.terrain;
  if (!site || !t || m.keepTerrain) return null;
  const hb = floorLevel(layout);
  const { toSite, toLocal } = frames(layout);
  const ground = (x: number, z: number) => heightAt(t, ...toSite(x, z)) - hb; // teren w układzie bryły
  const W = m.width, D = m.depth, TW = layout.metrics.totalWidth;
  const H = m.storeyHeight;
  const pads: Pad[] = [];
  const warnings: string[] = [];
  const g = garageRect(m);
  const exp = m.lower?.side;
  const lowY = -H - 0.15;

  // kondygnacja w stoku: plac przed odsłoniętą ścianą (przy garażu – miejsce na wjazd)
  if (exp) {
    const dep = m.lower!.garage && exp === "N" ? 7 : 4;
    const r = exp === "N" ? [0, -dep, W, 0] : exp === "S" ? [0, D, W, D + dep] : exp === "W" ? [-dep, 0, 0, D] : [W, 0, W + dep, D];
    pads.push({ kind: "dolna", x0: r[0], z0: r[1], x1: r[2], z1: r[3], y0: lowY });
  }
  // opaska wokół domu (1 m) na poziomie terenu przy posadzce, bez strony odsłoniętej
  const o = 1;
  pads.push({ kind: "dom", x0: exp === "W" ? 0 : -o, z0: exp === "N" ? 0 : -o, x1: (exp === "E" ? W : TW) + (exp === "E" ? 0 : o), z1: exp === "S" ? D : D + o, y0: -0.15 });

  // taras: na gruncie, gdy teren pod nim jest blisko (inaczej na słupach, bez nasypu)
  const T = layout.terrace;
  if (T && T.side !== exp) {
    const low = Math.min(ground(T.x0, T.z0), ground(T.x1, T.z0), ground(T.x0, T.z1), ground(T.x1, T.z1));
    if (low > -1.2) pads.push({ kind: "taras", x0: T.x0, z0: T.z0, x1: T.x1, z1: T.z1, y0: -0.15 });
  }

  // parking przed wejściem i podjazd do granicy działki (od strony wejścia: -z)
  const spaces = Math.max(0, Math.round(m.parking ?? 0));
  const parkLow = exp === "N" && !!m.lower?.garage;
  let paved = 2 * (TW + D) * o;
  let driveSlope = 0;
  if (spaces > 0 || g || parkLow) {
    const entry = layout.floors[0].rooms.find((r) => r.name === "Wiatrołap");
    const xc = entry ? (entry.x0 + entry.x1) / 2 : W / 2;
    const width = Math.max(spaces * 2.6, 3);
    let x0 = Math.max(-o, xc - width / 2), x1 = x0 + width;
    if (g) { x0 = Math.min(x0, g.x0); x1 = Math.max(x1, g.x1); }
    if (parkLow) { x0 = Math.min(x0, 0); x1 = Math.max(x1, Math.min(W, x0 + Math.max(width, 6))); }
    const zFront = parkLow ? -7 : -PARK_GAP;
    const y = parkLow ? lowY : -0.15;
    const park: Pad = { kind: "parking", x0, z0: zFront - PARK_DEPTH, x1, z1: zFront, y0: y };
    pads.push(park);
    paved += (x1 - x0) * PARK_DEPTH;
    // podjazd: od parkingu prosto do granicy działki
    const dc = (x0 + x1) / 2;
    const poly = site.polygon.map(([sx, sz]) => toLocal(sx, sz));
    let zb = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length];
      if ((ax - dc) * (bx - dc) > 0 || ax === bx) continue;
      const zz = az + ((dc - ax) / (bx - ax)) * (bz - az);
      if (zz < park.z0 && zz > zb) zb = zz;
    }
    if (isFinite(zb) && park.z0 - zb > 0.5) {
      driveSlope = Math.round(Math.abs(y - ground(dc, zb + 0.2)) / (park.z0 - zb) * 100);
      const yEnd = ground(dc, zb + 0.2);
      const drive: Pad = { kind: "podjazd", x0: dc - 1.75, z0: zb, x1: dc + 1.75, z1: park.z0, y0: yEnd, y1: y };
      pads.push(drive);
      paved += 3.5 * (park.z0 - zb);
      const slope = Math.abs(y - yEnd) / (park.z0 - zb) * 100;
      if (slope > 15 && Math.abs(y - yEnd) > 0.6) warnings.push(`Podjazd ma spadek ok. ${Math.round(slope)}% – za stromo (zalecane do 12–15%). Odsuń dom dalej od wjazdu albo obniż parking.`);
    }
  }

  const fp: [number, number, number, number][] = [...layout.wings.map((w) => [w.x0, w.z0, w.x1, w.z1] as [number, number, number, number]), ...(g ? [[g.x0, g.z0, g.x1, g.z1] as [number, number, number, number]] : [])];
  const inHouse = (x: number, z: number) => fp.some(([a, b, c, d]) => x > a && x < c && z > b && z < d);

  /** Teren po niwelacji w układzie bryły (względem posadzki parteru). */
  const gradedLocal = (x: number, z: number, orig: number) => {
    let best: { d: number; L: number } | null = null;
    for (const p of pads) {
      const d = distRect(p, x, z);
      if (d === 0) return padLevel(p, x, z);
      if (p.kind === "wykop") continue;
      if (d < REACH && (!best || d < best.d)) best = { d, L: padLevel(p, Math.max(p.x0, Math.min(p.x1, x)), Math.max(p.z0, Math.min(p.z1, z))) };
    }
    if (!best) return orig;
    return orig < best.L ? Math.max(orig, best.L - best.d * SLOPE) : Math.min(orig, best.L + best.d * SLOPE);
  };

  // objętości: siatka 0,5 m wokół wypłaszczeń, bez obrysu domu
  let cut = 0, fill = 0;
  const step = 0.5;
  const bx0 = Math.min(...pads.map((p) => p.x0)) - REACH, bx1 = Math.max(...pads.map((p) => p.x1)) + REACH;
  const bz0 = Math.min(...pads.map((p) => p.z0)) - REACH, bz1 = Math.max(...pads.map((p) => p.z1)) + REACH;
  for (let x = bx0; x < bx1; x += step) for (let z = bz0; z < bz1; z += step) {
    const [sx, sz] = toSite(x, z);
    if (!pointInPolygon(sx, sz, site.polygon) || inHouse(x, z)) continue;
    const orig = ground(x, z);
    const d = gradedLocal(x, z, orig) - orig;
    if (d > 0) fill += d * step * step; else cut -= d * step * step;
  }
  // wykop pod kondygnację w stoku (do spodu płyty)
  if (m.lower) {
    for (const [a, b, c, d] of fp) for (let x = a + 0.25; x < c; x += step) for (let z = b + 0.25; z < d; z += step) {
      cut += Math.max(0, ground(x, z) - (-H - 0.5)) * step * step;
    }
  }

  return {
    pads, hb, cut: Math.round(cut), fill: Math.round(fill), paved: Math.round(paved),
    drivewaySlope: driveSlope, warnings,
    height: (sx, sz) => {
      const orig = heightAt(t, sx, sz);
      const [x, z] = toLocal(sx, sz);
      return gradedLocal(x, z, orig - hb) + hb;
    },
  };
}
