// Wnętrza na rzutach: otwarta strefa dzienna, ścianki działowe z drzwiami i ustawienie mebli.
// Wszystko w układzie skrzydeł (x = wschód, z = południe), jak pokoje w Layout.

import type { FloorPlan, Massing, Room } from "./massing";
import { PARTITION } from "./massing";

export type ItemKind = "bed" | "storage" | "sofa" | "table" | "chair" | "kitchen" | "bath" | "tech" | "desk" | "other";

export interface Item {
  name: string;
  kind: ItemKind;
  x0: number; z0: number; x1: number; z1: number;
  /** Wysokość mebla (na rzucie przycinana do wysokości przekroju). */
  h: number;
}

/** Ścianka działowa: odcinek na linii x = const (axis "z") albo z = const (axis "x"). */
export interface Partition { axis: "x" | "z"; line: number; a: number; b: number }

/** Drzwi wewnętrzne: przerwa w ściance; hinge – zawias na końcu a lub b; into – strona, w którą otwiera się skrzydło (+1/-1). */
export interface Door { axis: "x" | "z"; line: number; a: number; b: number; hinge: "a" | "b"; into: 1 | -1; room: string }

export interface FloorInterior {
  partitions: Partition[];
  doors: Door[];
  items: Item[];
  /** Pomieszczenia otwartej strefy dziennej (bez ścian między sobą). */
  open: Set<string>;
}

interface FurnSize { name: string; w: number; d: number; kind: ItemKind; h: number; center?: boolean; seats?: number }

// Wymiary jak w katalogu mebli briefu (powtórzone, żeby rzut działał też dla programu typowego).
const F: Record<string, FurnSize> = {
  lozko_90: { name: "Łóżko 90", w: 0.9, d: 2.0, kind: "bed", h: 0.45 },
  lozko_140: { name: "Łóżko 140", w: 1.4, d: 2.0, kind: "bed", h: 0.45 },
  lozko_160: { name: "Łóżko 160", w: 1.6, d: 2.0, kind: "bed", h: 0.45 },
  lozko_180: { name: "Łóżko 180", w: 1.8, d: 2.0, kind: "bed", h: 0.45 },
  lozeczko: { name: "Łóżeczko", w: 0.6, d: 1.2, kind: "bed", h: 0.8 },
  szafa_100: { name: "Szafa", w: 1.0, d: 0.6, kind: "storage", h: 2.2 },
  szafa_200: { name: "Szafa", w: 2.0, d: 0.6, kind: "storage", h: 2.2 },
  komoda: { name: "Komoda", w: 1.0, d: 0.5, kind: "storage", h: 0.85 },
  toaletka: { name: "Toaletka", w: 1.0, d: 0.5, kind: "desk", h: 0.75 },
  biurko: { name: "Biurko", w: 1.4, d: 0.7, kind: "desk", h: 0.75 },
  biurko_2: { name: "Biurko", w: 2.4, d: 0.8, kind: "desk", h: 0.75 },
  biblioteczka: { name: "Regał", w: 2.0, d: 0.35, kind: "storage", h: 2.0 },
  sofa_3: { name: "Sofa", w: 2.2, d: 0.95, kind: "sofa", h: 0.8 },
  naroznik: { name: "Narożnik", w: 2.9, d: 2.0, kind: "sofa", h: 0.8 },
  fotel: { name: "Fotel", w: 0.9, d: 0.9, kind: "sofa", h: 0.8 },
  tv: { name: "RTV", w: 1.8, d: 0.45, kind: "storage", h: 0.5 },
  kominek: { name: "Kominek", w: 1.2, d: 0.7, kind: "tech", h: 1.2 },
  fortepian: { name: "Fortepian", w: 1.5, d: 1.9, kind: "other", h: 1.0, center: true },
  pianino: { name: "Pianino", w: 1.5, d: 0.6, kind: "other", h: 1.2 },
  stol_4: { name: "Stół", w: 1.2, d: 0.8, kind: "table", h: 0.75, center: true, seats: 4 },
  stol_6: { name: "Stół", w: 1.8, d: 0.9, kind: "table", h: 0.75, center: true, seats: 6 },
  stol_8: { name: "Stół", w: 2.4, d: 1.0, kind: "table", h: 0.75, center: true, seats: 8 },
  stol_12: { name: "Stół", w: 3.6, d: 1.1, kind: "table", h: 0.75, center: true, seats: 12 },
  zabudowa_3m: { name: "Zabudowa kuchenna", w: 3.0, d: 0.6, kind: "kitchen", h: 0.9 },
  zabudowa_4m: { name: "Zabudowa kuchenna", w: 4.0, d: 0.6, kind: "kitchen", h: 0.9 },
  zabudowa_5m: { name: "Zabudowa kuchenna", w: 5.0, d: 0.65, kind: "kitchen", h: 0.9 },
  wyspa: { name: "Wyspa", w: 2.0, d: 1.0, kind: "kitchen", h: 0.9, center: true },
  regal_spizarnia: { name: "Regały", w: 2.0, d: 0.4, kind: "storage", h: 2.0 },
  wanna: { name: "Wanna", w: 1.7, d: 0.75, kind: "bath", h: 0.55 },
  wanna_wolnostojaca: { name: "Wanna", w: 1.7, d: 0.8, kind: "bath", h: 0.55, center: true },
  prysznic: { name: "Prysznic", w: 1.2, d: 0.9, kind: "bath", h: 0.05 },
  umywalka: { name: "Umywalka", w: 0.6, d: 0.5, kind: "bath", h: 0.85 },
  umywalka_2: { name: "Umywalka", w: 1.4, d: 0.55, kind: "bath", h: 0.85 },
  wc: { name: "WC", w: 0.4, d: 0.6, kind: "bath", h: 0.45 },
  pralka: { name: "Pralka", w: 0.6, d: 0.6, kind: "tech", h: 0.85 },
  suszarka: { name: "Suszarka", w: 0.6, d: 0.6, kind: "tech", h: 0.85 },
  zlew_gosp: { name: "Zlew", w: 1.2, d: 0.6, kind: "kitchen", h: 0.9 },
  kociol: { name: "Pompa ciepła", w: 0.6, d: 0.6, kind: "tech", h: 1.8 },
  zasobnik: { name: "Zasobnik", w: 0.6, d: 0.6, kind: "tech", h: 1.8 },
  rekuperator: { name: "Rekuperator", w: 1.0, d: 0.6, kind: "tech", h: 0.7 },
  szafa_wiatrolap: { name: "Szafa", w: 1.5, d: 0.6, kind: "storage", h: 2.2 },
  lawka: { name: "Ławka", w: 1.2, d: 0.4, kind: "other", h: 0.45 },
  biezania: { name: "Bieżnia", w: 0.8, d: 2.0, kind: "other", h: 0.3 },
  atlas: { name: "Atlas", w: 2.0, d: 1.5, kind: "other", h: 1.8 },
  sauna: { name: "Sauna", w: 1.5, d: 1.5, kind: "other", h: 2.0 },
  stol_warsztat: { name: "Stół warsztatowy", w: 2.0, d: 0.8, kind: "desk", h: 0.9 },
};

/** Etykieta z katalogu briefu → id mebla (program z wywiadu trzyma etykiety). */
const LABEL_TO_ID: [RegExp, string][] = [
  [/^Łóżko 90/, "lozko_90"], [/^Łóżko 140/, "lozko_140"], [/^Łóżko 160/, "lozko_160"], [/^Łóżko 180/, "lozko_180"], [/^Łóżeczko/, "lozeczko"],
  [/^Szafa 100/, "szafa_100"], [/^Szafa 200/, "szafa_200"], [/^Szafa wnękowa/, "szafa_wiatrolap"], [/^Komoda/, "komoda"], [/^Toaletka/, "toaletka"],
  [/^Biurko na 2/, "biurko_2"], [/^Biurko/, "biurko"], [/^Biblioteczka/, "biblioteczka"], [/^Sofa/, "sofa_3"], [/^Narożnik/, "naroznik"],
  [/^Fotel/, "fotel"], [/^Szafka RTV/, "tv"], [/^Kominek/, "kominek"], [/^Fortepian/, "fortepian"], [/^Pianino/, "pianino"],
  [/^Stół na 4/, "stol_4"], [/^Stół na 6/, "stol_6"], [/^Stół na 8/, "stol_8"], [/^Stół na 12/, "stol_12"], [/^Stół warsztatowy/, "stol_warsztat"],
  [/^Zabudowa kuchenna 3/, "zabudowa_3m"], [/^Zabudowa kuchenna 4/, "zabudowa_4m"], [/^Zabudowa kuchenna 5/, "zabudowa_5m"], [/^Wyspa/, "wyspa"],
  [/^Regały spiż/, "regal_spizarnia"], [/^Wanna wolno/, "wanna_wolnostojaca"], [/^Wanna/, "wanna"], [/^Prysznic/, "prysznic"],
  [/^Umywalka podwójna/, "umywalka_2"], [/^Umywalka/, "umywalka"], [/^Miska WC/, "wc"], [/^Pralka/, "pralka"], [/^Suszarka/, "suszarka"],
  [/^Zlew/, "zlew_gosp"], [/^Pompa ciepła/, "kociol"], [/^Zasobnik/, "zasobnik"], [/^Rekuperator/, "rekuperator"], [/^Ławka/, "lawka"],
  [/^Bieżnia/, "biezania"], [/^Atlas/, "atlas"], [/^Sauna/, "sauna"],
];

/** Meble typowe wg nazwy pomieszczenia (gdy brak programu z wywiadu). */
function defaultFurniture(name: string, m: Massing): string[] {
  const n = name.toLowerCase();
  if (n.startsWith("salon")) return m.fireplace ? ["kominek", "sofa_3", "fotel", "tv"] : ["sofa_3", "fotel", "tv"];
  if (n.startsWith("jadalnia")) return ["stol_6"];
  if (n.startsWith("kuchnia")) return m.openKitchen ? ["zabudowa_4m", "wyspa"] : ["zabudowa_4m", "stol_4"];
  if (n.startsWith("sypialnia")) return ["lozko_160", "szafa_200", "komoda"];
  if (n.startsWith("pokój dziecka") || /^pokój \d/.test(n)) return ["lozko_90", "biurko", "szafa_100"];
  if (n.startsWith("pokój gościnny") || n.startsWith("pokój dodatkowy")) return ["lozko_140", "szafa_100"];
  if (n.startsWith("gabinet")) return ["biurko", "biblioteczka"];
  if (n.startsWith("pokój rekreacyjny")) return ["naroznik", "tv"];
  if (n.startsWith("łazienka gościnna") || n.includes("z prysznicem") || n.startsWith("łazienka przy")) return ["prysznic", "umywalka", "wc"];
  if (n.startsWith("łazienka")) return ["wanna", "prysznic", "umywalka_2", "wc"];
  if (n === "wc") return ["wc", "umywalka"];
  if (n.startsWith("wiatrołap")) return ["szafa_wiatrolap", "lawka"];
  if (n.startsWith("garderoba")) return ["szafa_200", "szafa_200"];
  if (n.startsWith("spiżarnia")) return ["regal_spizarnia"];
  if (n.startsWith("pralnia")) return ["pralka", "suszarka", "zlew_gosp"];
  if (n.startsWith("pom. techniczne")) return n.includes("pralnia") ? ["kociol", "zasobnik", "pralka"] : ["kociol", "zasobnik", "rekuperator"];
  return [];
}

function furnitureFor(r: Room, m: Massing): FurnSize[] {
  const prog = m.program?.find((p) => p.name === r.name);
  const ids = prog
    ? prog.furniture.map((label) => LABEL_TO_ID.find(([re]) => re.test(label))?.[1]).filter((x): x is string => !!x)
    : defaultFurniture(r.name, m);
  if (m.fireplace && r.floor === 0 && r.name.startsWith("Salon") && !ids.includes("kominek")) ids.unshift("kominek");
  return ids.map((id) => F[id]).filter(Boolean);
}

const isDayOpen = (r: Room, m: Massing) => {
  const n = r.name.toLowerCase();
  return r.floor === 0 && (n.startsWith("salon") || n.startsWith("jadalnia") || (n.startsWith("kuchnia") && (m.openKitchen || n.includes("otwarta"))));
};
const isCirculation = (r: Room) => r.kind === "komunikacja" && !r.name.startsWith("Wiatrołap");

/** Pary pomieszczeń bez ściany: strefa dzienna + hol/korytarz/schody. */
function openPair(a: Room, b: Room, open: Set<string>): boolean {
  const ao = open.has(a.id) || isCirculation(a);
  const bo = open.has(b.id) || isCirculation(b);
  if (!ao || !bo) return false;
  // korytarz z korytarzem, korytarz ze strefą dzienną, strefa dzienna ze sobą
  return true;
}

export function planInterior(fl: FloorPlan, m: Massing): FloorInterior {
  const rooms = fl.rooms.filter((r) => !r.unheated);
  const open = new Set(rooms.filter((r) => isDayOpen(r, m)).map((r) => r.id));
  if (open.size < 2) open.clear();
  const idx = new Map(rooms.map((r, i) => [r.id, i]));
  const at = (x: number, z: number) => rooms.find((q) => x > q.x0 + 1e-6 && x < q.x1 - 1e-6 && z > q.z0 + 1e-6 && z < q.z1 - 1e-6);

  const partitions: Partition[] = [];
  // kandydaci na drzwi: wspólne odcinki ścian pokój ↔ sąsiad
  const shared: { r: Room; q: Room; axis: "x" | "z"; line: number; a: number; b: number; into: 1 | -1 }[] = [];
  const step = 0.1;
  for (const r of rooms) {
    const edges: { axis: "x" | "z"; line: number; a: number; b: number; out: 1 | -1 }[] = [
      { axis: "x", line: r.z0, a: r.x0, b: r.x1, out: -1 },
      { axis: "x", line: r.z1, a: r.x0, b: r.x1, out: 1 },
      { axis: "z", line: r.x0, a: r.z0, b: r.z1, out: -1 },
      { axis: "z", line: r.x1, a: r.z0, b: r.z1, out: 1 },
    ];
    for (const e of edges) {
      let cur: { q: Room; a: number; b: number } | null = null;
      const flush = () => {
        if (!cur) return;
        const q = cur.q;
        if (!openPair(r, q, open) && idx.get(r.id)! < idx.get(q.id)!) partitions.push({ axis: e.axis, line: e.line, a: cur.a, b: cur.b });
        shared.push({ r, q, axis: e.axis, line: e.line, a: cur.a, b: cur.b, into: (-e.out) as 1 | -1 });
        cur = null;
      };
      for (let t = e.a; t < e.b - 1e-6; t += step) {
        const mid = Math.min(t + step / 2, e.b);
        const off = e.out * (PARTITION + 0.1);
        const q = e.axis === "x" ? at(mid, e.line + off) : at(e.line + off, mid);
        const end = Math.min(t + step, e.b);
        if (q && cur && cur.q === q) cur.b = end;
        else {
          flush();
          if (q) cur = { q, a: t, b: end };
        }
      }
      flush();
    }
  }

  // drzwi: każde zamknięte pomieszczenie dostaje jedne drzwi – najlepiej do holu/korytarza
  const doors: Door[] = [];
  for (const r of rooms) {
    if (open.has(r.id) || isCirculation(r)) continue;
    const opts = shared.filter((s) => s.r === r && s.b - s.a >= 1.0 && !openPair(r, s.q, open));
    const rank = (s: (typeof opts)[number]) =>
      (isCirculation(s.q) ? 0 : open.has(s.q.id) ? (r.kind === "sanitarna" || r.kind === "nocna" ? 3 : 1) : s.q.name.startsWith("Wiatrołap") ? 2 : 4) +
      // garderoba i łazienka przy sypialni – z sypialni
      (r.name.startsWith("Garderoba") && s.q.name.startsWith("Sypialnia") ? -1 : 0);
    opts.sort((p, q) => rank(p) - rank(q) || q.b - q.a - (p.b - p.a));
    const s = opts[0];
    if (!s) continue;
    if (r.name.startsWith("Wiatrołap") && !isCirculation(s.q) && !open.has(s.q.id)) continue;
    const w = r.kind === "sanitarna" || r.kind === "techniczna" ? 0.8 : 0.9;
    // drzwi przy narożniku, od strony bliższej środkowi sąsiedniego pomieszczenia
    const qMid = s.axis === "x" ? (s.q.x0 + s.q.x1) / 2 : (s.q.z0 + s.q.z1) / 2;
    const nearA = Math.abs(s.a - qMid) < Math.abs(s.b - qMid);
    const a = nearA ? s.a + 0.15 : s.b - 0.15 - w;
    doors.push({ axis: s.axis, line: s.line, a, b: a + w, hinge: nearA ? "a" : "b", into: s.into, room: r.id });
  }

  // ścianki minus otwory drzwiowe
  const cut: Partition[] = [];
  for (const p of partitions) {
    let pieces: [number, number][] = [[p.a, p.b]];
    for (const d of doors) {
      if (d.axis !== p.axis || Math.abs(d.line - p.line) > 0.01) continue;
      pieces = pieces.flatMap(([a, b]) => (d.b <= a || d.a >= b ? [[a, b]] : [[a, d.a], [d.b, b]].filter(([x, y]) => y - x > 0.02)) as [number, number][]);
    }
    for (const [a, b] of pieces) cut.push({ ...p, a, b });
  }

  const items = rooms.flatMap((r) => furnish(r, furnitureFor(r, m), doors.filter((d) => d.room === r.id || touchesRoom(d, r)), shared.filter((s) => s.r === r && openPair(r, s.q, open))));
  return { partitions: cut, doors, items, open };
}

function touchesRoom(d: Door, r: Room): boolean {
  return d.axis === "x"
    ? (Math.abs(d.line - r.z0) < 0.01 || Math.abs(d.line - r.z1) < 0.01) && d.a < r.x1 && d.b > r.x0
    : (Math.abs(d.line - r.x0) < 0.01 || Math.abs(d.line - r.x1) < 0.01) && d.a < r.z1 && d.b > r.z0;
}

// ---------------------------------------------------------------------------
// Ustawienie mebli

type Rect = { x0: number; z0: number; x1: number; z1: number };
const overlap = (a: Rect, b: Rect, gap = 0) => a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.z0 < b.z1 + gap && a.z1 > b.z0 - gap;

interface Wall { side: "N" | "S" | "W" | "E"; len: number; windows: number; open: number }

/**
 * Prosty układ mebli: duże meble przyścienne (łóżko wezgłowiem do ściany bez okien, szafy, zabudowa kuchenna),
 * stoły i wyspa na środku, sofa naprzeciw RTV. Nic nie zasłania drzwi; czego nie da się zmieścić, pomijamy.
 */
function furnish(r: Room, list: FurnSize[], doors: Door[], openEdges: { axis: "x" | "z"; line: number; a: number; b: number }[]): Item[] {
  const inset = 0.08;
  const R: Rect = { x0: r.x0 + inset, z0: r.z0 + inset, x1: r.x1 - inset, z1: r.z1 - inset };
  const W = R.x1 - R.x0, D = R.z1 - R.z0;
  if (W < 0.6 || D < 0.6 || !list.length) return [];
  const placed: Item[] = [];
  // strefy drzwi (skrzydło + przejście)
  const blocked: Rect[] = doors.map((d) => {
    const reach = 1.0;
    if (d.axis === "x") {
      const inside = Math.abs(d.line - r.z0) < 0.01 ? [d.line, d.line + reach] : [d.line - reach, d.line];
      return { x0: d.a - 0.1, x1: d.b + 0.1, z0: inside[0], z1: inside[1] };
    }
    const inside = Math.abs(d.line - r.x0) < 0.01 ? [d.line, d.line + reach] : [d.line - reach, d.line];
    return { z0: d.a - 0.1, z1: d.b + 0.1, x0: inside[0], x1: inside[1] };
  });
  const free = (q: Rect, gap = 0.02) =>
    q.x0 >= R.x0 - 1e-6 && q.x1 <= R.x1 + 1e-6 && q.z0 >= R.z0 - 1e-6 && q.z1 <= R.z1 + 1e-6 &&
    !placed.some((p) => overlap(p, q, gap)) && !blocked.some((b) => overlap(b, q));

  const walls: Wall[] = (["N", "S", "W", "E"] as const).map((side) => {
    const horiz = side === "N" || side === "S";
    const line = side === "N" ? r.z0 : side === "S" ? r.z1 : side === "W" ? r.x0 : r.x1;
    const openLen = openEdges.filter((e) => (e.axis === "x") === horiz && Math.abs(e.line - line) < 0.01).reduce((a, e) => a + e.b - e.a, 0);
    return { side, len: horiz ? W : D, windows: r.windows.filter((w) => w.side === side).reduce((a, w) => a + w.width, 0), open: openLen };
  });

  /** Mebel przy ścianie: w – wzdłuż ściany, d – w głąb pokoju. pos – położenie wzdłuż ściany od początku (x0 lub z0). */
  const rectAt = (side: Wall["side"], pos: number, w: number, d: number): Rect => {
    switch (side) {
      case "N": return { x0: R.x0 + pos, x1: R.x0 + pos + w, z0: R.z0, z1: R.z0 + d };
      case "S": return { x0: R.x0 + pos, x1: R.x0 + pos + w, z0: R.z1 - d, z1: R.z1 };
      case "W": return { z0: R.z0 + pos, z1: R.z0 + pos + w, x0: R.x0, x1: R.x0 + d };
      default: return { z0: R.z0 + pos, z1: R.z0 + pos + w, x0: R.x1 - d, x1: R.x1 };
    }
  };
  const put = (f: FurnSize, q: Rect) => placed.push({ name: f.name, kind: f.kind, h: f.h, ...q });

  /** Szukaj miejsca przy ścianach w podanej kolejności; centred – od środka ściany. */
  const atWall = (f: FurnSize, order: Wall[], centred = false, w = f.w, d = f.d): Rect | null => {
    for (const wall of order) {
      if (wall.len < w) continue;
      const positions: number[] = [];
      for (let p = 0; p <= wall.len - w + 1e-6; p += 0.05) positions.push(p);
      if (centred) positions.sort((a, b) => Math.abs(a + w / 2 - wall.len / 2) - Math.abs(b + w / 2 - wall.len / 2));
      for (const p of positions) {
        const q = rectAt(wall.side, p, w, d);
        if (free(q)) return q;
      }
    }
    return null;
  };

  // ściany: najpierw pełne (bez okien i bez otwarcia na strefę dzienną), dłuższe pierwsze
  const solid = [...walls].sort((a, b) => a.open - b.open || a.windows - b.windows || b.len - a.len);
  const byLength = [...walls].filter((w) => w.open < w.len * 0.5).sort((a, b) => b.len - a.len);

  const order = [...list].sort((a, b) => rank(a) - rank(b));
  let tvWall: Wall["side"] | null = null;
  for (const f of order) {
    if (f.kind === "bed") {
      // wezgłowie do ściany, łóżko w głąb pokoju, wyśrodkowane
      const q = atWall({ ...f }, solid, true, f.w, f.d);
      if (q) put(f, q);
      continue;
    }
    if (f.kind === "kitchen" && !f.center) {
      // zabudowa wzdłuż ściany; gdy ściana za krótka – w L na sąsiednią
      let rest = f.w;
      for (const wall of byLength) {
        if (rest <= 0.3) break;
        const len = Math.min(rest, wall.len);
        const q = atWall(f, [wall], false, len, f.d);
        if (q) { put(f, q); rest -= len; }
      }
      continue;
    }
    if (f.name === "Kominek" || (f.name === "RTV" && !tvWall)) {
      // punkt skupienia salonu: kominek (albo RTV), wyśrodkowany na pełnej ścianie
      const q = atWall(f, solid, true);
      if (q) { put(f, q); tvWall = (["N", "S", "W", "E"] as const).find((s) => near(q, R, s)) ?? null; }
      continue;
    }
    if (f.kind === "sofa" && f.name === "Sofa" && tvWall) {
      // sofa naprzeciw kominka / RTV, ok. 2,6 m, ze stolikiem kawowym
      const tv = placed.find((p) => p.name === "Kominek") ?? placed.find((p) => p.name === "RTV")!;
      const horizWall = tvWall === "N" || tvWall === "S";
      const dist = 2.6;
      const c = horizWall ? (tv.x0 + tv.x1) / 2 : (tv.z0 + tv.z1) / 2;
      const dir = tvWall === "N" || tvWall === "W" ? 1 : -1;
      const base = horizWall ? (dir > 0 ? tv.z1 : tv.z0) : dir > 0 ? tv.x1 : tv.x0;
      const front = base + dir * dist;
      const back = front + dir * f.d;
      const q: Rect = horizWall
        ? { x0: c - f.w / 2, x1: c + f.w / 2, z0: Math.min(front, back), z1: Math.max(front, back) }
        : { z0: c - f.w / 2, z1: c + f.w / 2, x0: Math.min(front, back), x1: Math.max(front, back) };
      if (free(q)) {
        put(f, q);
        const t1 = base + dir * 1.2, t2 = base + dir * 1.8;
        const table: Rect = horizWall
          ? { x0: c - 0.6, x1: c + 0.6, z0: Math.min(t1, t2), z1: Math.max(t1, t2) }
          : { z0: c - 0.6, z1: c + 0.6, x0: Math.min(t1, t2), x1: Math.max(t1, t2) };
        if (free(table)) put({ name: "Stolik", w: 1.2, d: 0.6, kind: "table", h: 0.4 }, table);
        continue;
      }
    }
    if (f.center) {
      // stół / wyspa na środku wolnej części, dłuższym bokiem wzdłuż pokoju
      const along = W >= D;
      const [fw, fd] = along ? [f.w, f.d] : [f.d, f.w];
      const ring = f.seats ? 0.65 : f.kind === "kitchen" ? 1.0 : 0.6;
      const cands: Rect[] = [];
      for (let dx = -1.5; dx <= 1.5; dx += 0.25) for (let dz = -1.5; dz <= 1.5; dz += 0.25) {
        const cx = (R.x0 + R.x1) / 2 + dx, cz = (R.z0 + R.z1) / 2 + dz;
        cands.push({ x0: cx - fw / 2, x1: cx + fw / 2, z0: cz - fd / 2, z1: cz + fd / 2 });
      }
      cands.sort((a, b) => Math.hypot((a.x0 + a.x1) / 2 - (R.x0 + R.x1) / 2, (a.z0 + a.z1) / 2 - (R.z0 + R.z1) / 2) - Math.hypot((b.x0 + b.x1) / 2 - (R.x0 + R.x1) / 2, (b.z0 + b.z1) / 2 - (R.z0 + R.z1) / 2));
      const q = cands.find((c) => free({ x0: c.x0 - ring, x1: c.x1 + ring, z0: c.z0 - ring, z1: c.z1 + ring }, 0)) ?? cands.find((c) => free(c, 0.3));
      if (!q) continue;
      put(f, q);
      if (f.seats) chairs(q, f.seats, along).forEach((c) => put({ name: "Krzesło", w: 0.45, d: 0.45, kind: "chair", h: 0.45 }, c));
      continue;
    }
    // reszta przy ścianach, od narożników
    const q = atWall(f, solid) ?? atWall({ ...f }, solid, false, f.d, f.w);
    if (q) put(f, q);
  }
  return placed;
}

function rank(f: FurnSize): number {
  if (f.kind === "bed") return 0;
  if (f.kind === "kitchen" && !f.center) return 1;
  if (f.kind === "bath" && f.w >= 1.2) return 1;
  if (f.name === "Kominek") return 2;
  if (f.name === "RTV") return 2.5;
  if (f.kind === "sofa" && f.name !== "Fotel") return 3;
  if (f.center) return 4;
  if (f.kind === "storage") return 5;
  return 6;
}

function near(q: Rect, R: Rect, s: "N" | "S" | "W" | "E"): boolean {
  const e = 0.01;
  return s === "N" ? Math.abs(q.z0 - R.z0) < e : s === "S" ? Math.abs(q.z1 - R.z1) < e : s === "W" ? Math.abs(q.x0 - R.x0) < e : Math.abs(q.x1 - R.x1) < e;
}

function chairs(t: Rect, seats: number, along: boolean): Rect[] {
  const out: Rect[] = [];
  const s = 0.45, gap = 0.1;
  const perSide = Math.floor(seats / 2);
  const [L0, L1] = along ? [t.x0, t.x1] : [t.z0, t.z1];
  const len = L1 - L0;
  for (let i = 0; i < perSide; i++) {
    const c = L0 + (len * (i + 0.5)) / perSide;
    if (along) {
      out.push({ x0: c - s / 2, x1: c + s / 2, z0: t.z0 - gap - s, z1: t.z0 - gap });
      out.push({ x0: c - s / 2, x1: c + s / 2, z0: t.z1 + gap, z1: t.z1 + gap + s });
    } else {
      out.push({ z0: c - s / 2, z1: c + s / 2, x0: t.x0 - gap - s, x1: t.x0 - gap });
      out.push({ z0: c - s / 2, z1: c + s / 2, x0: t.x1 + gap, x1: t.x1 + gap + s });
    }
  }
  return out;
}
