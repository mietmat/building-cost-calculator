import { computeGrading } from "./grading";
/**
 * Bryła budynku i propozycja układu pomieszczeń.
 *
 * Układ współrzędnych (m): x rośnie na wschód, z na południe, y w górę.
 * Skrzydło główne leży od północy (strona wejścia), skrzydła boczne biegną
 * na południe, więc dziedziniec i ogród są od południa.
 */
import { Building, RoofType, round } from "./model";
import type { Placement, Site } from "./site";

export type ShapeId = "prostokat" | "L" | "T" | "U";
export type StoreyMode = "parterowy" | "poddasze" | "pietrowy";
export type RoomKind = "dzienna" | "nocna" | "sanitarna" | "komunikacja" | "techniczna";
export type Side = "N" | "S" | "W" | "E";

export interface Massing {
  shape: ShapeId;
  /** Szerokość całkowita (wschód–zachód). */
  width: number;
  /** Głębokość całkowita (północ–południe). */
  depth: number;
  /** Głębokość skrzydła głównego (północnego); bryły L, T, U. */
  barDepth: number;
  /** Szerokość skrzydła bocznego; bryły L, T, U. */
  wingWidth: number;
  storeyMode: StoreyMode;
  /** Wysokość kondygnacji brutto (od podłogi do podłogi). */
  storeyHeight: number;
  roofType: RoofType;
  /** Kąt nachylenia dachu w stopniach. */
  roofPitch: number;
  /** Ścianka kolankowa na poddaszu. */
  kneeWall: number;
  bedrooms: number;
  openKitchen: boolean;
  office: boolean;
  /** Program pomieszczeń z wywiadu z inwestorem; gdy brak – program typowy. */
  program?: ProgramRoom[];
  /** Garaż w bryle: liczba stanowisk. */
  garage?: 0 | 1 | 2;
  /** Strona świata, na którą wychodzi strona ogrodowa budynku (domyślnie południe). */
  gardenFacing?: Side;
  /** Duże przeszklenia od podłogi w pokojach od strony ogrodu/widoku. */
  bigWindows?: boolean;
  stairsWidth?: number;
  /** Wymiary działki w osiach świata: width – wschód–zachód, depth – północ–południe. */
  plot?: { width: number; depth: number };
  /** Rzeczywista działka z ewidencji (granice i teren). */
  site?: Site;
  /** Położenie budynku na działce (środek bryły w układzie działki, obrót w stopniach). */
  placement?: Placement;
  /** Taras od strony ogrodu przy strefie dziennej. */
  terrace?: { depth: number; covered: boolean };
  /** Kominek w salonie. */
  fireplace?: boolean;
  /** Styl architektoniczny: górski – stromy dach z naczółkami, duży okap z widocznymi krokwiami, drewniane szczyty z przeszkleniem i balkonem, kamień. */
  style?: Style;
  /** Użytkowa kondygnacja w stoku pod parterem: odsłonięta ściana (strona w układzie bryły) i czy jest w niej garaż. */
  lower?: { side: Side; garage: boolean };
  /** Miejsca parkingowe przed wejściem (utwardzony plac). */
  parking?: number;
  /** Minimalna odległość budynku od granicy od strony wjazdu [m] (miejsce na parking, linia zabudowy). */
  frontSetback?: number;
  /** Bez niwelacji: teren działki zostaje taki, jak w danych (bez nasypów, wykopów, utwardzeń). */
  keepTerrain?: boolean;
}

export type Style = "klasyczny" | "gorski";
/** Okap: w stylu górskim szeroki (ok. 1 m), jak w budownictwie podhalańskim. */
export const overhangOf = (m: Pick<Massing, "style">) => (m.style === "gorski" ? 1.1 : OVERHANG);

/** Pomieszczenie programu funkcjonalnego (np. z wywiadu) z wymaganiami wynikającymi z mebli. */
export interface ProgramRoom {
  name: string;
  kind: RoomKind;
  side: "P" | "S";
  floor: "parter" | "pietro" | "dowolnie";
  target: number;
  minArea: number;
  minWidth: number;
  habitable: boolean;
  flexible?: boolean;
  furniture: string[];
}

export const GARAGE_DEPTH = 6.8;
export const garageWidth = (n: number) => (n >= 2 ? 6.8 : n === 1 ? 4.4 : 0);

export interface Rect { x0: number; z0: number; x1: number; z1: number }

/** Garaż dostawiony do wschodniego szczytu skrzydła głównego, od strony wejścia. */
export function garageRect(m: Massing): Rect | null {
  if (m.lower?.garage) return null; // garaż w kondygnacji dolnej
  const gw = garageWidth(m.garage ?? 0);
  if (!gw) return null;
  return { x0: m.width, z0: 0, x1: m.width + gw, z1: Math.min(GARAGE_DEPTH, m.shape === "prostokat" ? m.depth : Math.max(m.barDepth, GARAGE_DEPTH)) };
}

export const WALL = 0.45; // ściana zewnętrzna z ociepleniem
export const PARTITION = 0.12; // ścianka działowa
export const CORRIDOR = 1.2;
export const STAIRS_WIDTH = 2.8;
export const OVERHANG = 0.6; // okap
const SLAB = 0.3; // strop z posadzką

export const SHAPES: { id: ShapeId; label: string; description: string }[] = [
  { id: "prostokat", label: "Prostokąt", description: "Zwarta bryła: najtańsza w budowie i najmniejsze straty ciepła" },
  { id: "L", label: "Litera L", description: "Skrzydło dzienne i nocne, osłonięty taras od południa" },
  { id: "T", label: "Litera T", description: "Skrzydło główne z przybudówką od ogrodu" },
  { id: "U", label: "Litera U", description: "Dziedziniec od południa; duży obwód, wyższy koszt" },
];

export const STOREY_MODES: { id: StoreyMode; label: string }[] = [
  { id: "parterowy", label: "Parterowy" },
  { id: "poddasze", label: "Z poddaszem użytkowym" },
  { id: "pietrowy", label: "Piętrowy" },
];

const PRESETS: Record<ShapeId, Pick<Massing, "width" | "depth" | "barDepth" | "wingWidth">> = {
  prostokat: { width: 13, depth: 9.5, barDepth: 9, wingWidth: 7 },
  L: { width: 16, depth: 15, barDepth: 9, wingWidth: 8 },
  T: { width: 18, depth: 15, barDepth: 9, wingWidth: 8 },
  U: { width: 21, depth: 15, barDepth: 8.5, wingWidth: 7.5 },
};

export function shapePreset(m: Massing, shape: ShapeId): Massing {
  return normalizeMassing({ ...m, shape, ...PRESETS[shape] });
}

/** Bryła startowa dopasowana do danych budynku (prostokąt o tej samej powierzchni zabudowy). */
export function defaultMassing(b: Building): Massing {
  const fp = b.footprintArea > 20 ? b.footprintArea : 110;
  const width = round(Math.sqrt(fp * 1.4), 1);
  const storeyMode: StoreyMode = b.storeys >= 2 ? (b.roofType === "plaski" ? "pietrowy" : "poddasze") : "parterowy";
  return normalizeMassing({
    shape: "prostokat",
    width,
    depth: round(fp / width, 1),
    barDepth: 9,
    wingWidth: 8,
    storeyMode,
    storeyHeight: b.storeyHeight || 3,
    roofType: b.roofType,
    roofPitch: b.roofType === "jednospadowy" ? 15 : storeyMode === "poddasze" ? 40 : 30,
    kneeWall: 1,
    bedrooms: Math.max(1, Math.min(6, (b.occupants || 3) - 1)),
    openKitchen: true,
    office: false,
  });
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(x) ? x : lo));

/** Pilnuje, żeby wymiary dawały sensowną bryłę (np. skrzydło nie szersze niż budynek). */
export function normalizeMassing(m: Massing): Massing {
  const out = { ...m };
  out.width = round(clamp(m.width, 6, 40), 2);
  out.depth = round(clamp(m.depth, 6, 40), 2);
  if (out.shape !== "prostokat") {
    out.depth = Math.max(out.depth, 8);
    out.barDepth = round(clamp(m.barDepth, 5, out.depth - 3), 2);
    const maxWing = out.shape === "U" ? (out.width - 3) / 2 : out.width - 3;
    out.wingWidth = round(clamp(m.wingWidth, 4, Math.max(4, maxWing)), 2);
    if (out.shape === "U") out.width = Math.max(out.width, out.wingWidth * 2 + 3);
  }
  out.storeyHeight = round(clamp(m.storeyHeight, 2.6, 4), 2);
  if (out.storeyMode === "poddasze" && out.roofType === "plaski") out.roofType = "dwuspadowy";
  out.roofPitch = round(clamp(m.roofPitch, out.roofType === "jednospadowy" ? 3 : 10, 55), 1);
  out.kneeWall = round(clamp(m.kneeWall, 0, 1.6), 2);
  out.bedrooms = Math.round(clamp(m.bedrooms, 1, 8));
  out.stairsWidth = round(clamp(m.stairsWidth ?? STAIRS_WIDTH, 2.4, 4.5), 2);
  return out;
}

// ---------------------------------------------------------------------------
// Skrzydła bryły

export interface Wing {
  x0: number; z0: number; x1: number; z1: number;
  /** Oś podłużna skrzydła (kalenica biegnie wzdłuż niej). */
  axis: "x" | "z";
  /** Kierunek (wzdłuż osi poprzecznej) strony „ogrodowej”: tam trafiają pokoje. */
  primaryDir: 1 | -1;
}

export function wings(m: Massing): Wing[] {
  const { width: W, depth: D, barDepth: a, wingWidth: b } = m;
  const main: Wing = { x0: 0, z0: 0, x1: W, z1: a, axis: "x", primaryDir: 1 };
  switch (m.shape) {
    case "prostokat":
      return [{ x0: 0, z0: 0, x1: W, z1: D, axis: W >= D ? "x" : "z", primaryDir: 1 }];
    case "L":
      return [main, { x0: 0, z0: a, x1: b, z1: D, axis: "z", primaryDir: 1 }];
    case "T":
      return [main, { x0: (W - b) / 2, z0: a, x1: (W + b) / 2, z1: D, axis: "z", primaryDir: 1 }];
    case "U":
      return [main, { x0: 0, z0: a, x1: b, z1: D, axis: "z", primaryDir: 1 }, { x0: W - b, z0: a, x1: W, z1: D, axis: "z", primaryDir: -1 }];
  }
}

const EPS = 1e-6;

export function insideFootprint(ws: Rect[], x: number, z: number): boolean {
  return ws.some((w) => x > w.x0 + EPS && x < w.x1 - EPS && z > w.z0 + EPS && z < w.z1 - EPS);
}

const OUT: Record<Side, [number, number]> = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };

function sideSegment(r: { x0: number; z0: number; x1: number; z1: number }, s: Side): [number, number, number, number] {
  switch (s) {
    case "N": return [r.x0, r.z0, r.x1, r.z0];
    case "S": return [r.x0, r.z1, r.x1, r.z1];
    case "W": return [r.x0, r.z0, r.x0, r.z1];
    case "E": return [r.x1, r.z0, r.x1, r.z1];
  }
}

/** Czy bok skrzydła w całości przylega do innego skrzydła (wtedy nie ma tam ściany zewnętrznej). */
function sideShared(ws: Wing[], w: Wing, s: Side): boolean {
  const [ax, az, bx, bz] = sideSegment(w, s);
  const [dx, dz] = OUT[s];
  for (let i = 0; i <= 10; i++) {
    const t = 0.02 + (0.96 * i) / 10;
    if (!insideFootprint(ws, ax + (bx - ax) * t + dx * 0.05, az + (bz - az) * t + dz * 0.05)) return false;
  }
  return true;
}

export function exteriorSides(ws: Wing[], w: Wing): Side[] {
  return (["N", "S", "W", "E"] as Side[]).filter((s) => !sideShared(ws, w, s));
}

function interior(ws: Wing[], w: Wing) {
  const ext = exteriorSides(ws, w);
  return {
    x0: w.x0 + (ext.includes("W") ? WALL : 0),
    x1: w.x1 - (ext.includes("E") ? WALL : 0),
    z0: w.z0 + (ext.includes("N") ? WALL : 0),
    z1: w.z1 - (ext.includes("S") ? WALL : 0),
  };
}

function touchingLength(p: Wing, q: Wing): number {
  const ox = Math.max(0, Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0));
  const oz = Math.max(0, Math.min(p.z1, q.z1) - Math.max(p.z0, q.z0));
  if (Math.abs(p.z1 - q.z0) < EPS || Math.abs(q.z1 - p.z0) < EPS) return ox;
  if (Math.abs(p.x1 - q.x0) < EPS || Math.abs(q.x1 - p.x0) < EPS) return oz;
  return 0;
}

// ---------------------------------------------------------------------------
// Program funkcjonalny

interface RoomSpec {
  name: string;
  kind: RoomKind;
  target: number;
  side: "P" | "S";
  habitable: boolean;
  /** Pomieszczenie o stałej szerokości (schody): to samo miejsce na każdej kondygnacji. */
  fixedWidth?: number;
  /** Może przejść na drugą stronę korytarza, gdy po jednej brakuje miejsca. */
  flexible?: boolean;
  minArea?: number;
  minWidth?: number;
}

const P = (name: string, kind: RoomKind, target: number, extra: Partial<RoomSpec> = {}): RoomSpec =>
  ({ name, kind, target, side: "P", habitable: kind === "dzienna" || kind === "nocna", ...extra });
const S = (name: string, kind: RoomKind, target: number, extra: Partial<RoomSpec> = {}): RoomSpec =>
  ({ name, kind, target, side: "S", habitable: false, ...extra });

function bedroomSpecs(m: Massing, size: number): RoomSpec[] {
  const out = [P("Sypialnia główna", "nocna", size + 3, { minArea: 8 })];
  for (let i = 1; i < m.bedrooms; i++) out.push(P(`Pokój ${i}`, "nocna", size, { minArea: 8, flexible: true }));
  return out;
}

function kitchen(m: Massing): RoomSpec {
  return m.openKitchen
    ? S("Kuchnia (otwarta)", "dzienna", 11, { flexible: true, minArea: 5 })
    : S("Kuchnia", "dzienna", 12, { flexible: true, minArea: 5, habitable: true });
}

/** Lista pomieszczeń dla kondygnacji, w kolejności strefa dzienna → nocna. */
const KIND_ORDER: Record<RoomKind, number> = { komunikacja: 0, dzienna: 1, techniczna: 2, sanitarna: 3, nocna: 4 };

function customProgram(m: Massing, floor: number, prog: ProgramRoom[]): RoomSpec[] {
  const two = m.storeyMode !== "parterowy";
  const floorOf = (r: ProgramRoom) => (!two ? 0 : r.floor === "parter" ? 0 : r.floor === "pietro" ? 1 : r.kind === "nocna" ? 1 : 0);
  const list: RoomSpec[] = prog
    .filter((r) => floorOf(r) === floor)
    .map((r) => ({ name: r.name, kind: r.kind, target: r.target, side: r.side, habitable: r.habitable, flexible: r.flexible, minArea: r.minArea, minWidth: r.minWidth }));
  if (list.some((r) => r.kind === "nocna") && !list.some((r) => r.kind === "sanitarna")) list.push(S("Łazienka", "sanitarna", 6, { minArea: 4 }));
  if (floor === 0 && !list.some((r) => r.kind === "sanitarna")) list.push(S("WC", "sanitarna", 2.5, { minArea: 2 }));
  list.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  if (two || m.lower) list.unshift(S(m.stairsWidth && m.stairsWidth > 3.2 ? "Schody reprezentacyjne" : "Schody", "komunikacja", 0, { fixedWidth: m.stairsWidth ?? STAIRS_WIDTH }));
  return list;
}

function program(m: Massing, floor: number): RoomSpec[] {
  if (m.program?.length) return customProgram(m, floor, m.program);
  const stairs = S("Schody", "komunikacja", 0, { fixedWidth: m.stairsWidth ?? STAIRS_WIDTH });
  if (m.storeyMode === "parterowy") {
    return [
      ...(m.lower ? [stairs] : []),
      S("Wiatrołap", "komunikacja", 5),
      S("WC", "sanitarna", 2.5),
      P("Salon", "dzienna", 26, { minArea: 16 }),
      P("Jadalnia", "dzienna", 12),
      kitchen(m),
      S("Spiżarnia", "techniczna", 3),
      S("Pom. techniczne / pralnia", "techniczna", 7),
      ...(m.office ? [P("Gabinet", "dzienna", 9, { flexible: true, minArea: 8 })] : []),
      ...bedroomSpecs(m, 11),
      S("Łazienka", "sanitarna", 7, { minArea: 3.5 }),
      S("Garderoba", "techniczna", 4),
    ];
  }
  if (floor === 0) {
    return [
      stairs,
      S("Wiatrołap", "komunikacja", 5),
      S("WC z prysznicem", "sanitarna", 4),
      P("Salon", "dzienna", 30, { minArea: 16 }),
      P("Jadalnia", "dzienna", 14),
      kitchen(m),
      S("Spiżarnia", "techniczna", 3),
      S("Pom. techniczne", "techniczna", 7),
      m.office
        ? P("Gabinet", "dzienna", 10, { flexible: true, minArea: 8 })
        : P("Pokój gościnny", "nocna", 11, { flexible: true, minArea: 8 }),
    ];
  }
  return [
    stairs,
    ...bedroomSpecs(m, 12),
    S("Łazienka", "sanitarna", 8, { minArea: 3.5 }),
    ...(m.bedrooms >= 3 ? [S("Łazienka przy sypialni", "sanitarna", 5)] : []),
    S("Garderoba", "techniczna", 5),
    S("Pralnia", "techniczna", 4),
  ];
}

/** Dodatkowe pomieszczenia, gdy bryła jest wyraźnie większa niż program. */
const EXTRAS: RoomSpec[] = [
  P("Pokój rekreacyjny", "dzienna", 14, { flexible: true }),
  S("Garderoba / schowek", "techniczna", 4),
  P("Pokój dodatkowy", "nocna", 11, { flexible: true }),
  S("Łazienka gościnna", "sanitarna", 4),
  S("Pom. gospodarcze", "techniczna", 6),
];

// ---------------------------------------------------------------------------
// Układ pomieszczeń

/** Okno w ścianie zewnętrznej; center – położenie środka wzdłuż ściany (x dla N/S, z dla W/E). */
export interface WindowSpec { side: Side; center: number; width: number; height: number; sill: number }

export interface Room {
  id: string;
  name: string;
  kind: RoomKind;
  floor: number;
  x0: number; z0: number; x1: number; z1: number;
  /** Powierzchnia netto (bez ścianek działowych). */
  area: number;
  /** Powierzchnia użytkowa wliczana (na poddaszu z uwzględnieniem skosów). */
  counted: number;
  /** Pomieszczenie nieogrzewane poza powierzchnią użytkową domu (garaż). */
  unheated?: boolean;
  habitable: boolean;
  exterior: Side[];
  windows: WindowSpec[];
}

export interface FloorPlan {
  index: number;
  name: string;
  /** Rzędna podłogi. */
  y: number;
  attic: boolean;
  rooms: Room[];
}

export interface MassingMetrics {
  footprint: number;
  perimeter: number;
  wallHeight: number;
  ridgeHeight: number;
  wallArea: number;
  roofArea: number;
  usable: number;
  habitable: number;
  volume: number;
  windowArea: number;
  compactness: number; // A/V
  garageArea: number;
  terraceArea: number;
  /** Wymiary całej bryły z garażem. */
  totalWidth: number;
  totalDepth: number;
}

/** Taras: prostokąt przy ścianie zewnętrznej (side – ściana budynku, przy której leży). */
export interface Terrace extends Rect { side: Side; covered: boolean }

export interface Layout {
  massing: Massing;
  wings: Wing[];
  floors: FloorPlan[];
  /** Kondygnacja w stoku pod parterem (index -1). */
  lower?: FloorPlan;
  terrace: Terrace | null;
  metrics: MassingMetrics;
  warnings: string[];
}

interface Segment {
  wing: number;
  side: "P" | "S";
  axis: "x" | "z";
  l0: number; l1: number; c0: number; c1: number;
  /** Odcinek bez ściany zewnętrznej – tylko pomieszczenia, które nie potrzebują okna. */
  dark?: boolean;
}

interface Bands {
  segs: Segment[];
  corridor: [number, number] | null;
  halls: { l0: number; l1: number; c0: number; c1: number }[];
  l0: number; l1: number;
}

/** Dzieli wnętrze skrzydła na pas pokoi od ogrodu, korytarz i pas pomieszczeń obsługi. */
function basicBands(ws: Wing[], wi: number): Bands {
  const w = ws[wi];
  const r = interior(ws, w);
  const [l0, l1, c0, c1] = w.axis === "x" ? [r.x0, r.x1, r.z0, r.z1] : [r.z0, r.z1, r.x0, r.x1];
  const D = c1 - c0;
  const seg = (side: "P" | "S", a: number, b: number): Segment => ({ wing: wi, side, axis: w.axis, l0, l1, c0: a, c1: b });
  const segs: Segment[] = [];
  let corridor: [number, number] | null = null;
  const prim = (d: number): [number, number] => (w.primaryDir > 0 ? [c1 - d, c1] : [c0, c0 + d]);
  if (D >= 7.6) {
    const pd = (D - CORRIDOR) * 0.55;
    const [p0, p1] = prim(pd);
    segs.push(seg("P", p0, p1));
    corridor = w.primaryDir > 0 ? [p0 - CORRIDOR, p0] : [p1, p1 + CORRIDOR];
    segs.push(w.primaryDir > 0 ? seg("S", c0, p0 - CORRIDOR) : seg("S", p1 + CORRIDOR, c1));
  } else if (D >= 4.2) {
    const [p0, p1] = prim(D - CORRIDOR);
    segs.push(seg("P", p0, p1));
    corridor = w.primaryDir > 0 ? [c0, p0] : [p1, c1];
  } else {
    segs.push(seg("P", c0, c1));
  }
  return { segs, corridor, halls: [], l0, l1 };
}

/** Pasy wszystkich skrzydeł; fragmenty pasów zasłonięte przez inne skrzydło są dzielone osobno. */
function allBands(ws: Wing[]): Bands[] {
  const basics = ws.map((_, i) => basicBands(ws, i));
  const corridors = basics.map((b, i) => (b.corridor ? rectOf(ws[i].axis, b.l0, b.l1, b.corridor[0], b.corridor[1]) : null));
  return basics.map((b, wi) => splitBlocked(ws, wi, b, corridors));
}

/**
 * Fragment pasa, który od zewnątrz przylega do innego skrzydła, nie ma okna. Dzielimy go na:
 * hol tam, gdzie dochodzi korytarz sąsiedniego skrzydła; pokój przy ścianie szczytowej (okno w szczycie);
 * do 1,5 m dla sąsiedniego pokoju z oknem; resztę dla pomieszczeń bez okien (garderoba, spiżarnia, łazienka).
 */
function splitBlocked(ws: Wing[], wi: number, basic: Bands, corridors: (Rect | null)[]): Bands {
  const w = ws[wi];
  const halls: Bands["halls"] = [];
  const out: Segment[] = [];
  const ends: Segment[] = [];
  const dark: Segment[] = [];
  for (const s of basic.segs) {
    const outward = s.side === "P" ? w.primaryDir : -w.primaryDir;
    const edge = outward > 0 ? s.c1 : s.c0;
    const probe = edge + outward * (WALL + 0.05);
    const blockedAt = (l: number) => (w.axis === "x" ? insideFootprint(ws, l, probe) : insideFootprint(ws, probe, l));
    const pieces: [number, number, boolean][] = [];
    const step = 0.1;
    for (let l = s.l0; l < s.l1 - EPS; l += step) {
      const b = blockedAt(Math.min(l + step / 2, s.l1));
      const last = pieces[pieces.length - 1];
      if (last && last[2] === b) last[1] = Math.min(l + step, s.l1);
      else pieces.push([l, Math.min(l + step, s.l1), b]);
    }
    type Kind = "free" | "hall" | "end" | "dark";
    const typed: [number, number, Kind][] = [];
    pieces.forEach(([a, b, blocked], i) => {
      if (!blocked) { typed.push([a, b, "free"]); return; }
      let h0 = Infinity, h1 = -Infinity;
      corridors.forEach((r, j) => {
        if (!r || j === wi) return;
        const [rl0, rl1, rc0, rc1] = w.axis === "x" ? [r.x0, r.x1, r.z0, r.z1] : [r.z0, r.z1, r.x0, r.x1];
        if (probe < rc0 - 0.01 || probe > rc1 + 0.01) return;
        const lo = Math.max(a, rl0), hi = Math.min(b, rl1);
        if (hi > lo) { h0 = Math.min(h0, lo); h1 = Math.max(h1, hi); }
      });
      if (h1 < h0) { h0 = (a + b) / 2 - 0.9; h1 = (a + b) / 2 + 0.9; }
      if (h1 - h0 < 1.8) { const mid = (h0 + h1) / 2; h0 = mid - 0.9; h1 = mid + 0.9; }
      h0 = Math.max(a, h0); h1 = Math.min(b, h1);
      const atStart = i === 0, atEnd = i === pieces.length - 1;
      // lewa reszta
      if (h0 - a > 0.3) {
        const len = h0 - a;
        if (atStart) { const k = Math.min(4.5, len); typed.push([a, a + k, "end"]); if (len - k > 0.3) typed.push([a + k, h0, "dark"]); else typed[typed.length - 1][1] = h0; }
        else { const k = Math.min(0.9, len); typed.push([a, a + k, "free"]); if (len - k > 0.3) typed.push([a + k, h0, "dark"]); else typed[typed.length - 1][1] = h0; }
      } else h0 = a;
      typed.push([h0, h1, "hall"]);
      // prawa reszta
      if (b - h1 > 0.3) {
        const len = b - h1;
        if (atEnd) { const k = Math.min(4.5, len); if (len - k > 0.3) typed.push([h1, b - k, "dark"]); typed.push([len - k > 0.3 ? b - k : h1, b, "end"]); }
        else { const k = Math.min(0.9, len); if (len - k > 0.3) typed.push([h1, b - k, "dark"]); typed.push([len - k > 0.3 ? b - k : h1, b, "free"]); }
      } else typed[typed.length - 1][1] = b;
    });
    const joined: [number, number, Kind][] = [];
    for (const p of typed) {
      const last = joined[joined.length - 1];
      if (last && last[2] === p[2] && p[2] !== "end") last[1] = p[1];
      else joined.push([...p] as [number, number, Kind]);
    }
    for (const [a, b, kind] of joined) {
      if (b - a < 0.3) continue;
      if (kind === "hall") halls.push({ l0: a, l1: b, c0: s.c0, c1: s.c1 });
      else if (kind === "dark") dark.push({ ...s, side: "S", dark: true, l0: a, l1: b });
      else (kind === "end" ? ends : out).push({ ...s, l0: a, l1: b });
    }
  }
  return { ...basic, segs: [...out, ...ends, ...dark], halls };
}

function rectOf(axis: "x" | "z", l0: number, l1: number, c0: number, c1: number) {
  return axis === "x" ? { x0: l0, x1: l1, z0: c0, z1: c1 } : { x0: c0, x1: c1, z0: l0, z1: l1 };
}

/** Rozkłada pomieszczenia jednej strony korytarza na odcinki (skrzydła). */
function fillSide(segs: Segment[], specs: RoomSpec[]): { spec: RoomSpec; seg: Segment; l0: number; l1: number }[] {
  if (!segs.length) return [];
  const avail = segs.map((s) => ({ ...s }));
  const out: { spec: RoomSpec; seg: Segment; l0: number; l1: number }[] = [];
  for (const spec of specs.filter((s) => s.fixedWidth)) {
    const s = avail[0];
    const w = Math.min(spec.fixedWidth!, s.l1 - s.l0);
    out.push({ spec, seg: s, l0: s.l0, l1: s.l0 + w });
    s.l0 += w;
  }
  const usable = avail.filter((s) => s.l1 - s.l0 > 0.5);
  if (!usable.length) return out;
  // odcinki bez okien: łazienki, garderoby, spiżarnie, techniczne (od końca listy – strefa nocna)
  let rest0 = specs.filter((s) => !s.fixedWidth);
  const groupsDark: [Segment, RoomSpec[]][] = [];
  const light = usable.filter((s) => !s.dark);
  if (light.length) {
    for (const seg of usable.filter((s) => s.dark)) {
      const cap = (seg.l1 - seg.l0) * (seg.c1 - seg.c0);
      const picked: RoomSpec[] = [];
      let sum = 0;
      let widthSum = 0;
      const segLen = seg.l1 - seg.l0;
      for (const spec of [...rest0].reverse()) {
        if (spec.habitable || (spec.kind !== "sanitarna" && spec.kind !== "techniczna")) continue;
        const mw = Math.max(spec.minWidth ?? 1.2, (spec.minArea ?? 0) / (seg.c1 - seg.c0), (seg.c1 - seg.c0) / 2.8);
        if ((spec.minArea ?? 0) > cap * 1.05 || sum + spec.target > cap * 1.3 || widthSum + mw > segLen + 0.05) continue;
        picked.unshift(spec);
        widthSum += mw;
        sum += spec.target;
        if (sum >= cap * 0.8) break;
      }
      rest0 = rest0.filter((s) => !picked.includes(s));
      groupsDark.push([seg, picked]);
    }
  }
  const lightSegs = light.length ? light : usable;
  out.push(...layoutGroups(groupsDark));
  const caps = lightSegs.map((s) => (s.l1 - s.l0) * (s.c1 - s.c0));
  const totalCap = caps.reduce((a, b) => a + b, 0);
  // minimalna szerokość: pokoje 2,7 m, pozostałe 1,5 m (wąskie pomieszczenia są nieużyteczne)
  const avgDepth = totalCap / lightSegs.reduce((a, s) => a + s.l1 - s.l0, 0);
  const rest = rest0.map((s) => ({ ...s, target: Math.max(s.target, (s.minWidth ?? (s.habitable ? 2.7 : 1.5)) * avgDepth) }));
  const groups = splitIntoSegments(rest, caps);
  out.push(...layoutGroups(lightSegs.map((s, i) => [s, groups[i]] as [Segment, RoomSpec[]])));
  return out;
}

/** Rozkłada pomieszczenia każdego odcinka wzdłuż niego (puste odcinki dostają pomieszczenie dodatkowe). */
function layoutGroups(groups: [Segment, RoomSpec[]][]): { spec: RoomSpec; seg: Segment; l0: number; l1: number }[] {
  const out: { spec: RoomSpec; seg: Segment; l0: number; l1: number }[] = [];
  groups.forEach(([s, grp]) => {
    const g = grp.length ? [...grp] : [s.side === "P" && !s.dark ? P("Pokój dodatkowy", "nocna", 1) : S("Schowek", "techniczna", 1)];
    // odcinek wyraźnie za duży na swoje pomieszczenia – dokładamy pomieszczenie zamiast rozciągać istniejące
    const cap = (s.l1 - s.l0) * (s.c1 - s.c0);
    const need = g.reduce((a, x) => a + x.target, 0);
    if (grp.length && cap > need * 1.8 && cap - need > 8) {
      const extra = cap - need * 1.2;
      const n = Math.max(1, Math.round(extra / ((s.c1 - s.c0) * 4)));
      for (let i = 0; i < n; i++) {
        const suffix = n > 1 ? ` ${i + 1}` : "";
        g.push(s.side === "P" && !s.dark ? P(`Pokój dodatkowy${suffix}`, "nocna", extra / n, { minArea: 8 }) : S(`Pom. gospodarcze${suffix}`, "techniczna", extra / n));
      }
    }
    const sum = g.reduce((a, x) => a + x.target, 0);
    const len = s.l1 - s.l0;
    // najpierw minimalne szerokości (meble, dobra praktyka), resztę długości dzielimy proporcjonalnie
    const mins = g.map((x) => Math.max(x.minWidth ?? (x.habitable ? 2.4 : 1.2), s.dark ? (s.c1 - s.c0) / 2.8 : 0));
    const minSum = mins.reduce((a, x) => a + x, 0);
    const widths = minSum <= len
      ? g.map((x, k) => mins[k] + Math.max(0, ((len * x.target) / sum - mins[k])) * ((len - minSum) / Math.max(EPS, g.reduce((a, y, q) => a + Math.max(0, (len * y.target) / sum - mins[q]), 0))))
      : g.map((x) => (len * x.target) / sum);
    let l = s.l0;
    g.forEach((spec, k) => {
      const next = k === g.length - 1 ? s.l1 : l + widths[k];
      out.push({ spec, seg: s, l0: l, l1: next });
      l = next;
    });
  });
  return out;
}

/**
 * Dzieli listę pomieszczeń (z zachowaniem kolejności stref) na kolejne odcinki tak,
 * żeby w każdym odcinku stosunek miejsca do potrzeb był możliwie bliski 1.
 */
function splitIntoSegments(rooms: RoomSpec[], caps: number[]): RoomSpec[][] {
  const n = rooms.length;
  const k = caps.length;
  const total = rooms.reduce((a, r) => a + r.target, 0) || 1;
  const capTotal = caps.reduce((a, b) => a + b, 0);
  const cost = (from: number, to: number, seg: number) => {
    if (from === to) return caps[seg] * 4; // pusty odcinek – kara, ale dopuszczalny
    const group = rooms.slice(from, to);
    const need = (group.reduce((a, r) => a + r.target, 0) * capTotal) / total;
    const ratio = caps[seg] / need;
    // minimalne powierzchnie (meble) są prawie twarde: brak miejsca kosztuje dużo
    const minNeed = group.reduce((a, r) => a + (r.minArea ?? 0), 0);
    const short = Math.max(0, minNeed - caps[seg]);
    return Math.log(ratio) ** 2 * need + short * short * 20;
  };
  // programowanie dynamiczne: best[i][j] – najlepszy koszt dla pierwszych j pokoi w pierwszych i odcinkach
  const best: number[][] = Array.from({ length: k + 1 }, () => Array(n + 1).fill(Infinity));
  const cut: number[][] = Array.from({ length: k + 1 }, () => Array(n + 1).fill(0));
  best[0][0] = 0;
  for (let i = 1; i <= k; i++) {
    for (let j = 0; j <= n; j++) {
      for (let p = 0; p <= j; p++) {
        const c = best[i - 1][p] + cost(p, j, i - 1);
        if (c < best[i][j]) { best[i][j] = c; cut[i][j] = p; }
      }
    }
  }
  const groups: RoomSpec[][] = [];
  let j = n;
  for (let i = k; i >= 1; i--) {
    const p = cut[i][j];
    groups.unshift(rooms.slice(p, j));
    j = p;
  }
  return groups;
}

/** Przenosi pomieszczenia między stronami korytarza i dokłada dodatkowe, żeby proporcje były rozsądne. */
function balance(specs: RoomSpec[], capP: number, capS: number): RoomSpec[] {
  let list = specs.map((s) => ({ ...s }));
  if (capS <= 0) return list.map((s) => ({ ...s, side: "P" as const }));
  const ratio = () => {
    const tp = list.filter((s) => s.side === "P" && !s.fixedWidth).reduce((a, s) => a + s.target, 0) || 1;
    const ts = list.filter((s) => s.side === "S" && !s.fixedWidth).reduce((a, s) => a + s.target, 0) || 1;
    return { rp: capP / tp, rs: capS / ts };
  };
  for (let guard = 0; guard < 6; guard++) {
    const { rp, rs } = ratio();
    if (rs > rp * 1.4) {
      const c = [...list].reverse().find((s) => s.side === "P" && s.flexible);
      if (!c) break;
      c.side = "S";
    } else if (rp > rs * 1.4) {
      const c = list.find((s) => s.side === "S" && s.flexible);
      if (!c) break;
      c.side = "P";
    } else break;
  }
  const extras = EXTRAS.map((e) => ({ ...e }));
  for (let guard = 0; guard < 8; guard++) {
    const { rp, rs } = ratio();
    const side = rp >= rs ? "P" : "S";
    if (Math.max(rp, rs) <= 1.35) break;
    const i = extras.findIndex((e) => e.side === side);
    if (i < 0) break;
    list = [...list, ...extras.splice(i, 1)];
  }
  return list;
}

const tan = (deg: number) => Math.tan((deg * Math.PI) / 180);

/** Część powierzchni pomieszczenia na poddaszu: wysokość < 1,4 m – 0%, 1,4–2,2 m – 50%, ≥ 2,2 m – 100%. */
function atticShares(m: Massing, w: Wing, c0: number, c1: number): { counted: number; full: number } {
  const [W0, W1] = w.axis === "x" ? [w.z0, w.z1] : [w.x0, w.x1];
  const t = tan(m.roofPitch);
  const steps = 40;
  let counted = 0;
  let full = 0;
  for (let i = 0; i < steps; i++) {
    const c = c0 + ((i + 0.5) * (c1 - c0)) / steps;
    const d = m.roofType === "jednospadowy" ? (w.primaryDir > 0 ? c - W0 : W1 - c) : Math.min(c - W0, W1 - c);
    const h = m.kneeWall + d * t;
    counted += h < 1.4 ? 0 : h < 2.2 ? 0.5 : 1;
    full += h >= 2.2 ? 1 : 0;
  }
  return { counted: counted / steps, full: full / steps };
}

export function floorY(m: Massing, floor: number): number {
  return floor * m.storeyHeight;
}

export function wallTop(m: Massing): number {
  if (m.storeyMode === "parterowy") return m.storeyHeight;
  if (m.storeyMode === "pietrowy") return 2 * m.storeyHeight;
  return m.storeyHeight + m.kneeWall;
}

export function computeLayout(input: Massing): Layout {
  const m = normalizeMassing(input);
  const ws = wings(m);
  const warnings: string[] = [];
  const nFloors = m.storeyMode === "parterowy" ? 1 : 2;
  const attic = m.storeyMode === "poddasze";

  const bands = allBands(ws);
  const segsP = bands.flatMap((b) => b.segs.filter((s) => s.side === "P"));
  const segsS = bands.flatMap((b) => b.segs.filter((s) => s.side === "S"));
  const area = (ss: Segment[]) => ss.reduce((a, s) => a + (s.l1 - s.l0) * (s.c1 - s.c0), 0);

  const makeFloor = (f: number, specs0: RoomSpec[], isAttic: boolean, name: string): { floor: FloorPlan; specs: RoomSpec[] } => {
    let specs = specs0;
    const stairsArea = specs.some((s) => s.fixedWidth) ? (m.stairsWidth ?? STAIRS_WIDTH) * ((segsS[0] ?? segsP[0]).c1 - (segsS[0] ?? segsP[0]).c0) : 0;
    specs = balance(specs, area(segsP), Math.max(0, area(segsS) - (segsS.length ? stairsArea : 0)));
    if (!segsS.length) specs.forEach((s) => (s.side = "P"));
    if (!segsS.length && specs.some((s) => s.fixedWidth)) {
      // schody muszą stać pierwsze w pasie pokoi, gdy skrzydło jest wąskie
      specs.sort((a, b) => Number(!!b.fixedWidth) - Number(!!a.fixedWidth));
    }
    const placed = [
      ...fillSide(segsP, specs.filter((s) => s.side === "P")),
      ...fillSide(segsS, specs.filter((s) => s.side === "S")),
    ];
    const rooms: Room[] = placed.map(({ spec, seg, l0, l1 }, i) =>
      makeRoom(m, ws, f, isAttic, `${f}-${i}`, spec.name, spec.kind, spec.habitable, seg.wing, rectOf(seg.axis, l0, l1, seg.c0, seg.c1)));
    bands.forEach((b, wi) => {
      if (!b.corridor) return;
      const r = rectOf(ws[wi].axis, b.l0, b.l1, b.corridor[0], b.corridor[1]);
      rooms.push(makeRoom(m, ws, f, isAttic, `${f}-k${wi}`, f === 0 ? "Hol / korytarz" : "Korytarz", "komunikacja", false, wi, r));
    });
    bands.forEach((b, wi) => b.halls.forEach((h, hi) => {
      rooms.push(makeRoom(m, ws, f, isAttic, `${f}-h${wi}-${hi}`, "Hol", "komunikacja", false, wi, rectOf(ws[wi].axis, h.l0, h.l1, h.c0, h.c1)));
    }));
    return { floor: { index: f, name, y: floorY(m, f), attic: isAttic, rooms }, specs };
  };
  const floors: FloorPlan[] = [];
  for (let f = 0; f < nFloors; f++) {
    const isAttic = attic && f === 1;
    const { floor, specs } = makeFloor(f, program(m, f), isAttic, f === 0 ? "Parter" : isAttic ? "Poddasze" : "Piętro");
    floors.push(floor);
    checkFloor(m, ws, floor, specs, warnings);
  }

  // kondygnacja w stoku: pokoje z oknami od odsłoniętej strony, techniczne i magazyny od strony skarpy
  let lower: FloorPlan | undefined;
  if (m.lower) {
    const exp = m.lower.side;
    const touches = (ss: Segment[]) => ss.reduce((a, s) => {
      const r = rectOf(s.axis, s.l0, s.l1, s.c0, s.c1);
      const w = ws[s.wing];
      const on = exp === "N" ? Math.abs(r.z0 - w.z0) < 0.01 : exp === "S" ? Math.abs(r.z1 - w.z1) < 0.01 : exp === "W" ? Math.abs(r.x0 - w.x0) < 0.01 : Math.abs(r.x1 - w.x1) < 0.01;
      return a + (on ? (s.l1 - s.l0) * (s.c1 - s.c0) : 0);
    }, 0);
    const light: "P" | "S" = segsS.length && touches(segsS) > touches(segsP) ? "S" : "P";
    const dark: "P" | "S" = segsS.length ? (light === "P" ? "S" : "P") : "P";
    const sp = (side: "P" | "S") => (name: string, kind: RoomKind, target: number, extra: Partial<RoomSpec> = {}): RoomSpec =>
      ({ name, kind, target, side, habitable: kind === "dzienna" || kind === "nocna", ...extra });
    const L = sp(light), Dk = sp(dark);
    const spaces = m.lower.garage ? Math.max(1, m.garage || 1) : 0;
    const garageName = `Garaż (${spaces} ${spaces === 1 ? "stanowisko" : "stanowiska"})`;
    const specs0: RoomSpec[] = [
      S("Schody", "komunikacja", 0, { fixedWidth: m.stairsWidth ?? STAIRS_WIDTH }),
      ...(spaces ? [L(garageName, "techniczna", spaces * 19, { habitable: false, minArea: spaces * 15, minWidth: spaces >= 2 ? 5.6 : 3.2 })] : []),
      L("Sala rekreacyjna", "dzienna", 22, { flexible: true, minArea: 12 }),
      L("Pokój gościnny", "nocna", 12, { flexible: true, minArea: 8 }),
      Dk("Łazienka", "sanitarna", 4.5, { minArea: 3 }),
      Dk("Kotłownia / pom. techniczne", "techniczna", 8),
      Dk("Pralnia i suszarnia", "techniczna", 6),
      Dk("Magazyn", "techniczna", 8, { flexible: true }),
    ];
    const { floor, specs } = makeFloor(-1, specs0, false, "Kondygnacja w stoku");
    for (const r of floor.rooms) {
      r.windows = r.windows.filter((w) => w.side === exp);
      if (r.name === garageName) { r.unheated = true; r.windows = []; r.habitable = false; }
      if (r.habitable && !r.windows.length) warnings.push(`Kondygnacja w stoku: ${r.name} bez okna – od tej strony jest skarpa.`);
    }
    checkFloor(m, ws, floor, specs, warnings);
    lower = floor;
  }

  const g = garageRect(m);
  if (g) {
    const r = { x0: g.x0 + 0.05, z0: g.z0 + WALL, x1: g.x1 - WALL, z1: g.z1 - WALL };
    const area = round((r.x1 - r.x0) * (r.z1 - r.z0), 1);
    floors[0].rooms.push({
      id: "garaz", name: `Garaż (${m.garage} ${m.garage === 1 ? "stanowisko" : "stanowiska"})`, kind: "techniczna", floor: 0, ...r,
      area, counted: area, unheated: true, habitable: false, exterior: ["N", "E", "S"], windows: [],
    });
  }

  if (m.storeyHeight - SLAB < 2.5) {
    warnings.push(`Wysokość pomieszczeń w świetle ${(m.storeyHeight - SLAB).toFixed(2)} m – WT wymagają min. 2,50 m w pokojach. Zwiększ wysokość kondygnacji.`);
  }
  if (attic && m.roofPitch < 30) warnings.push("Dach poniżej 30° mocno ogranicza poddasze użytkowe; zwykle stosuje się 35–45°.");
  for (const w of ws) {
    const d = w.axis === "x" ? w.z1 - w.z0 : w.x1 - w.x0;
    if (d > 13) warnings.push(`Skrzydło o głębokości ${round(d, 1)} m: środek budynku będzie słabo doświetlony (zalecane ≤ 12 m).`);
  }

  const terrace = terraceRect(m, ws, floors[0].rooms);
  if (m.terrace && !terrace) warnings.push("Taras: strefa dzienna nie ma ściany od strony ogrodu – taras pominięty.");
  const metrics = computeMetrics(m, ws, lower ? [...floors, lower] : floors);
  metrics.terraceArea = terrace ? round((terrace.x1 - terrace.x0) * (terrace.z1 - terrace.z0), 1) : 0;
  return { massing: m, wings: ws, floors, lower, terrace, metrics, warnings };
}

function makeRoom(m: Massing, ws: Wing[], floor: number, isAttic: boolean, id: string, name: string, kind: RoomKind,
  habitable: boolean, wi: number, r: { x0: number; z0: number; x1: number; z1: number }): Room {
  const w = ws[wi];
  const inner = interior(ws, w);
  const ded = (onWall: boolean) => (onWall ? 0 : PARTITION / 2);
  const netW = r.x1 - r.x0 - ded(Math.abs(r.x0 - inner.x0) < EPS) - ded(Math.abs(r.x1 - inner.x1) < EPS);
  const netD = r.z1 - r.z0 - ded(Math.abs(r.z0 - inner.z0) < EPS) - ded(Math.abs(r.z1 - inner.z1) < EPS);
  const area = Math.max(0, netW) * Math.max(0, netD);
  let counted = area;
  if (isAttic) {
    const [c0, c1] = w.axis === "x" ? [r.z0, r.z1] : [r.x0, r.x1];
    counted = area * atticShares(m, w, c0, c1).counted;
  }
  const spans: Partial<Record<Side, [number, number]>> = {};
  for (const s of ["N", "S", "W", "E"] as Side[]) {
    const g = floor === 0 ? garageRect(m) : null;
    const span = exteriorSpan(g ? [...ws, g] : ws, r, s);
    if (span) spans[s] = span;
  }
  const exterior = Object.keys(spans) as Side[];
  const room: Room = { id, name, kind, floor, ...r, area: round(area, 1), counted: round(counted, 1), habitable, exterior, windows: [] };
  // przy tarasie pokoje dzienne dostają przeszklenia od podłogi (wyjście na taras)
  const glazing = !!m.bigWindows || (!!m.terrace && floor === 0 && kind === "dzienna");
  room.windows = isAttic ? [] : planWindows(room, w, spans, glazing);
  return room;
}

/** Strona ogrodowa skrzydła. */
export function gardenSide(w: Wing): Side {
  return w.axis === "x" ? (w.primaryDir > 0 ? "S" : "N") : w.primaryDir > 0 ? "E" : "W";
}

/**
 * Taras przy salonie (i sąsiednich pokojach dziennych) od strony ogrodu, na całą ich długość,
 * przycięty do innych skrzydeł – w bryle L/U wchodzi w narożnik i jest osłonięty.
 */
function terraceRect(m: Massing, ws: Wing[], ground: Room[]): Terrace | null {
  if (!m.terrace || m.terrace.depth < 1) return null;
  const day = ground.filter((r) => r.kind === "dzienna" && r.habitable && !r.unheated);
  const wingOf = (r: Room) => ws.findIndex((w) => r.x0 >= w.x0 - 0.01 && r.x1 <= w.x1 + 0.01 && r.z0 >= w.z0 - 0.01 && r.z1 <= w.z1 + 0.01);
  const salon = [...day].sort((a, b) => Number(b.name.startsWith("Salon")) - Number(a.name.startsWith("Salon")) || b.area - a.area)
    .find((r) => { const wi = wingOf(r); return wi >= 0 && r.exterior.includes(gardenSide(ws[wi])); });
  if (!salon) return null;
  const w = ws[wingOf(salon)];
  const side = gardenSide(w);
  const horiz = side === "N" || side === "S";
  const line = side === "S" ? w.z1 : side === "N" ? w.z0 : side === "E" ? w.x1 : w.x0;
  // pokoje dzienne w tym samym pasie, stykające się z salonem
  const same = day.filter((r) => wingOf(r) === wingOf(salon) && r.exterior.includes(side));
  let [a, b] = horiz ? [salon.x0, salon.x1] : [salon.z0, salon.z1];
  for (let grow = true; grow;) {
    grow = false;
    for (const r of same) {
      const [ra, rb] = horiz ? [r.x0, r.x1] : [r.z0, r.z1];
      if (rb >= a - 0.3 && ra < a) { a = ra; grow = true; }
      if (ra <= b + 0.3 && rb > b) { b = rb; grow = true; }
    }
  }
  a -= WALL / 2; b += WALL / 2;
  const d = m.terrace.depth;
  const out = side === "S" || side === "E" ? 1 : -1;
  const [c0, c1] = out > 0 ? [line, line + d] : [line - d, line];
  // przytnij do innych skrzydeł i garażu
  const g = garageRect(m);
  const obstacles: Rect[] = [...ws.filter((o) => o !== w), ...(g ? [g] : [])];
  const mid = (a + b) / 2;
  for (const o of obstacles) {
    const [oa, ob, oc0, oc1] = horiz ? [o.x0, o.x1, o.z0, o.z1] : [o.z0, o.z1, o.x0, o.x1];
    if (oc1 <= c0 + 0.01 || oc0 >= c1 - 0.01 || ob <= a || oa >= b) continue;
    if (oa <= mid && ob >= mid) return null;
    if (ob <= mid) a = Math.max(a, ob);
    else b = Math.min(b, oa);
  }
  if (b - a < 2.4) return null;
  const r: Rect = horiz ? { x0: a, x1: b, z0: c0, z1: c1 } : { z0: a, z1: b, x0: c0, x1: c1 };
  return { ...r, side, covered: m.terrace.covered };
}

/** Najdłuższy odcinek boku pomieszczenia, za którym jest już tylko ściana zewnętrzna (współrzędne wzdłuż boku). */
function exteriorSpan(ws: Rect[], r: { x0: number; z0: number; x1: number; z1: number }, s: Side): [number, number] | null {
  const [ax, az, bx, bz] = sideSegment(r, s);
  const [dx, dz] = OUT[s];
  const horiz = s === "N" || s === "S";
  const [a, b] = horiz ? [ax, bx] : [az, bz];
  const n = Math.max(4, Math.ceil((b - a) / 0.1));
  let best: [number, number] | null = null;
  let start: number | null = null;
  for (let i = 0; i <= n; i++) {
    const t = a + ((b - a) * i) / n;
    const free = i < n && !insideFootprint(ws, (horiz ? t + (b - a) / n / 2 : ax) + dx * (WALL + 0.05), (horiz ? az : t + (b - a) / n / 2) + dz * (WALL + 0.05));
    if (free && start === null) start = t;
    if (!free && start !== null) {
      if (!best || t - start > best[1] - best[0]) best = [start, t];
      start = null;
    }
  }
  return best && best[1] - best[0] >= 1 ? best : null;
}

/** Okna: w pokojach min. 1/8 powierzchni podłogi (WT), w łazience/technicznym małe okno, w korytarzu brak. */
function planWindows(r: Room, w: Wing, spans: Partial<Record<Side, [number, number]>>, bigWindows: boolean): WindowSpec[] {
  if (!r.exterior.length || r.kind === "komunikacja") return [];
  const len = (s: Side) => spans[s]![1] - spans[s]![0];
  const center = (s: Side) => (spans[s]![0] + spans[s]![1]) / 2;
  const primarySide: Side = w.axis === "x" ? (w.primaryDir > 0 ? "S" : "N") : w.primaryDir > 0 ? "E" : "W";
  const sides = [...r.exterior].sort((a, b) => Number(b === primarySide) - Number(a === primarySide)).slice(0, 2);
  if (r.habitable || r.name.startsWith("Kuchnia")) {
    const need = (r.area / 8) * 1.15;
    const big = r.name === "Salon" || r.name === "Jadalnia";
    return sides.map((s, i) => {
      const panorama = bigWindows && s === primarySide && r.habitable;
      const height = panorama ? 2.4 : big && s === primarySide ? 2.2 : 1.5;
      const share = sides.length === 2 ? (i === 0 ? 0.65 : 0.35) : 1;
      const width = panorama
        ? Math.max(0.6, Math.min(len(s) - 0.8, Math.max((need * share) / height, len(s) * (r.kind === "dzienna" ? 0.75 : 0.5))))
        : Math.max(0.6, Math.min(len(s) - 0.8, (need * share) / height));
      return { side: s, center: center(s), width: round(width, 2), height, sill: height > 2 ? 0 : 0.85 };
    }).filter((x) => x.width > 0.5);
  }
  return [{ side: sides[0], center: center(sides[0]), width: Math.min(0.9, len(sides[0]) - 0.6), height: 0.6, sill: 1.5 }].filter((x) => x.width > 0.4);
}

function checkFloor(m: Massing, ws: Wing[], fl: FloorPlan, specs: RoomSpec[], warnings: string[]) {
  const label = `${fl.name}: `;
  for (const r of fl.rooms) {
    const spec = specs.find((s) => s.name === r.name);
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    if (spec?.minArea && r.counted < spec.minArea - 0.2) warnings.push(`${label}${r.name} ma ${r.counted} m², a ${m.program ? "meble wymagają" : "zalecane jest"} min. ${spec.minArea} m².`);
    if (spec?.minWidth && Math.min(w, d) < spec.minWidth - 0.05) warnings.push(`${label}${r.name}: szerokość ${round(Math.min(w, d), 2)} m, a meble wymagają min. ${spec.minWidth} m.`);
    if (r.habitable && Math.min(w, d) < 2.4) warnings.push(`${label}${r.name} ma tylko ${round(Math.min(w, d), 2)} m szerokości (zalecane min. 2,4 m).`);
    if (r.habitable && !fl.attic && !r.exterior.length) warnings.push(`${label}${r.name} nie ma ściany zewnętrznej, więc nie dostanie okna.`);
    if (r.habitable && fl.attic) {
      const wing = ws.find((wg) => r.x0 >= wg.x0 - EPS && r.x1 <= wg.x1 + EPS && r.z0 >= wg.z0 - EPS && r.z1 <= wg.z1 + EPS);
      if (wing) {
        const [c0, c1] = wing.axis === "x" ? [r.z0, r.z1] : [r.x0, r.x1];
        if (atticShares(m, wing, c0, c1).full < 0.5) warnings.push(`${label}${r.name}: mniej niż połowa powierzchni ma ≥ 2,2 m wysokości (skosy). Podnieś ściankę kolankową lub kąt dachu.`);
      }
    }
    if (r.area > 0 && Math.max(w, d) / Math.min(w, d) > 3 && r.kind !== "komunikacja") warnings.push(`${label}${r.name} jest bardzo wydłużony (${round(w, 1)} × ${round(d, 1)} m).`);
  }
}

function computeMetrics(m: Massing, ws: Wing[], floors: FloorPlan[]): MassingMetrics {
  const footprint = ws.reduce((a, w) => a + (w.x1 - w.x0) * (w.z1 - w.z0), 0);
  let shared = 0;
  for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) shared += touchingLength(ws[i], ws[j]);
  const perimeter = ws.reduce((a, w) => a + 2 * (w.x1 - w.x0 + w.z1 - w.z0), 0) - 2 * shared;
  const top = wallTop(m);
  const t = tan(m.roofPitch);
  const across = (w: Wing) => (w.axis === "x" ? w.z1 - w.z0 : w.x1 - w.x0);
  const rise = m.roofType === "plaski" ? 0.3 : Math.max(...ws.map((w) => across(w) * (m.roofType === "jednospadowy" ? 1 : 0.5) * t));

  let gables = 0;
  if (m.storeyMode === "poddasze" && (m.roofType === "dwuspadowy" || m.roofType === "jednospadowy")) {
    for (const w of ws) {
      const D = across(w);
      const ext = exteriorSides(ws, w);
      const ends = (w.axis === "x" ? ["W", "E"] : ["N", "S"]).filter((s) => ext.includes(s as Side)).length;
      if (m.roofType === "dwuspadowy") gables += ends * (D * D * t) / 4;
      else gables += ends * (D * D * t) / 2 + (w.axis === "x" ? w.x1 - w.x0 : w.z1 - w.z0) * D * t;
    }
  }
  const ov = overhangOf(m);
  const plan = footprint + perimeter * ov + 4 * ov * ov;
  const roofArea = m.roofType === "plaski" ? footprint : plan / Math.cos((m.roofPitch * Math.PI) / 180);
  const all = floors.flatMap((f) => f.rooms).filter((r) => !r.unheated);
  const usable = all.reduce((a, r) => a + r.counted, 0);
  const habitable = all.filter((r) => r.habitable).reduce((a, r) => a + r.counted, 0);
  const volume = floors.reduce((a, f) => a + f.rooms.reduce((s, r) => s + r.counted, 0) * (f.attic ? 2.5 : m.storeyHeight - SLAB), 0);
  // okna w ścianach + okna dachowe na poddaszu (1/8 powierzchni pokoi)
  const wallWindows = all.reduce((a, r) => a + r.windows.reduce((s, w) => s + w.width * w.height, 0), 0);
  const roofWindows = floors.filter((f) => f.attic).flatMap((f) => f.rooms).filter((r) => r.habitable).reduce((a, r) => a + r.area / 8, 0);
  // ściany kondygnacji w stoku: odsłonięta część (ok. 60%) jak ściana zewnętrzna
  const wallArea = perimeter * top + gables + (m.lower ? perimeter * m.storeyHeight * 0.6 : 0);
  return {
    footprint: round(footprint, 1),
    perimeter: round(perimeter, 1),
    wallHeight: round(top, 2),
    ridgeHeight: round(top + rise, 2),
    wallArea: round(wallArea, 0),
    roofArea: round(roofArea, 0),
    usable: round(usable, 1),
    habitable: round(habitable, 1),
    volume: round(volume, 0),
    windowArea: round(wallWindows + roofWindows, 1),
    compactness: round((wallArea + roofArea + footprint) / Math.max(1, volume), 2),
    garageArea: floors.flatMap((f) => f.rooms).filter((r) => r.unheated).reduce((a, r) => a + r.area, 0),
    terraceArea: 0,
    totalWidth: round(m.width + garageWidth(m.garage ?? 0), 2),
    totalDepth: round(m.depth, 2),
  };
}

/** Przepisuje geometrię bryły do danych budynku używanych w kosztorysie i bilansie energii. */
export function applyLayout(b: Building, layout: Layout): Building {
  const out = structuredClone(b);
  const { metrics: x, massing: m } = layout;
  out.footprintArea = x.footprint;
  out.perimeter = x.perimeter;
  out.storeys = (m.storeyMode === "parterowy" ? 1 : 2) + (layout.lower ? 1 : 0);
  out.lowerArea = layout.lower ? x.footprint : 0;
  out.storeyHeight = m.storeyHeight;
  out.roofType = m.roofType;
  out.usableArea = x.usable;
  out.heatedArea = x.usable;
  out.heatedVolume = x.volume;
  out.walls.area = x.wallArea;
  out.roof.area = x.roofArea;
  out.floor.area = x.footprint;
  out.windows.area = x.windowArea;
  out.garageArea = round(x.garageArea, 1);
  out.terraceArea = x.terraceArea;
  out.terraceCovered = !!layout.terrace?.covered;
  // z układu pomieszczeń
  const rooms = [...layout.floors, ...(layout.lower ? [layout.lower] : [])].flatMap((f) => f.rooms);
  out.bathrooms = Math.max(1, rooms.filter((r) => r.kind === "sanitarna").length);
  const furn = (re: RegExp) => (m.program ?? []).flatMap((p) => p.furniture).filter((f) => re.test(f));
  const runOf = (label: string) => parseFloat(label.match(/(\d+(?:[.,]\d+)?)\s*(m|cm)\b/)?.[1]?.replace(",", ".") ?? "0") * (/\bcm\b/.test(label) ? 0.01 : 1);
  const kitchen = furn(/^Zabudowa kuchenna/).reduce((a, f) => a + runOf(f), 0) + furn(/^Wyspa/).length * 2;
  out.kitchenRun = round(kitchen > 0 ? kitchen : m.openKitchen ? 6 : 4.5, 1);
  const bedrooms = rooms.filter((r) => r.kind === "nocna").length;
  const wardrobes = furn(/^Szafa/).reduce((a, f) => a + (runOf(f) || 1.5), 0);
  out.wardrobeRun = round(wardrobes > 0 ? wardrobes : bedrooms * 2 + 1.5, 1);
  out.fireplace = !!m.fireplace;
  const gr = computeGrading(layout);
  out.cutVolume = gr?.cut ?? 0;
  out.fillVolume = gr?.fill ?? 0;
  out.pavedArea = gr?.paved;
  if (m.site) {
    out.plotArea = m.site.area;
    out.plotPerimeter = round(m.site.polygon.reduce((a, p, i) => { const q = m.site!.polygon[(i + 1) % m.site!.polygon.length]; return a + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0), 0);
  } else if (m.plot) {
    out.plotArea = round(m.plot.width * m.plot.depth, 0);
    out.plotPerimeter = round(2 * (m.plot.width + m.plot.depth), 0);
  }
  return out;
}
