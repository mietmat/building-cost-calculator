/**
 * Brief inwestora – to, co architekt ustala w rozmowie z klientem – oraz
 * przełożenie go na program pomieszczeń (z meblami) i propozycję bryły.
 */
import { z } from "zod";
import type { RoomKind, Side } from "./massing";
import { Site, bestPlacement, extentsAt, parcelAlignment, parcelLabel, siteSlope } from "./site";
import { downhillSide } from "./grading";
import { rulesFromContext } from "./neighbors";
import { Massing, ProgramRoom, computeLayout, normalizeMassing } from "./massing";
import { round } from "./model";

// ---------------------------------------------------------------------------
// Katalog mebli i wyposażenia. Wymiary w metrach.
// side – wolne pasy po bokach (np. dojście do łóżka), front – strefa użytkowania przed meblem.

export interface FurnitureDef { label: string; w: number; d: number; side: number; front: number }

export const FURNITURE = {
  lozko_90: { label: "Łóżko 90×200", w: 0.9, d: 2.0, side: 0.3, front: 0.6 },
  lozko_140: { label: "Łóżko 140×200", w: 1.4, d: 2.0, side: 0.6, front: 0.6 },
  lozko_160: { label: "Łóżko 160×200", w: 1.6, d: 2.0, side: 0.6, front: 0.6 },
  lozko_180: { label: "Łóżko 180×200", w: 1.8, d: 2.0, side: 0.7, front: 0.7 },
  lozeczko: { label: "Łóżeczko dziecięce", w: 0.6, d: 1.2, side: 0.3, front: 0.6 },
  szafa_100: { label: "Szafa 100 cm", w: 1.0, d: 0.6, side: 0, front: 0.9 },
  szafa_200: { label: "Szafa 200 cm", w: 2.0, d: 0.6, side: 0, front: 0.9 },
  komoda: { label: "Komoda", w: 1.0, d: 0.5, side: 0, front: 0.8 },
  toaletka: { label: "Toaletka", w: 1.0, d: 0.5, side: 0, front: 0.8 },
  biurko: { label: "Biurko z krzesłem", w: 1.4, d: 0.7, side: 0, front: 1.0 },
  biurko_2: { label: "Biurko na 2 osoby", w: 2.4, d: 0.8, side: 0, front: 1.0 },
  biblioteczka: { label: "Biblioteczka / regał", w: 2.0, d: 0.35, side: 0, front: 0.9 },
  sofa_3: { label: "Sofa 3-osobowa ze stolikiem (odległość do TV)", w: 2.2, d: 0.95, side: 0, front: 2.4 },
  naroznik: { label: "Narożnik ze stolikiem", w: 2.9, d: 2.0, side: 0, front: 2.0 },
  fotel: { label: "Fotel", w: 0.9, d: 0.9, side: 0, front: 0.6 },
  tv: { label: "Szafka RTV", w: 1.8, d: 0.45, side: 0, front: 0.5 },
  kominek: { label: "Kominek", w: 1.2, d: 0.7, side: 0.3, front: 1.2 },
  fortepian: { label: "Fortepian", w: 1.5, d: 1.9, side: 0.3, front: 1.0 },
  pianino: { label: "Pianino", w: 1.5, d: 0.6, side: 0, front: 1.0 },
  stol_4: { label: "Stół na 4 osoby", w: 1.2, d: 0.8, side: 0.7, front: 1.4 },
  stol_6: { label: "Stół na 6 osób", w: 1.8, d: 0.9, side: 0.7, front: 1.4 },
  stol_8: { label: "Stół na 8 osób", w: 2.4, d: 1.0, side: 0.7, front: 1.4 },
  stol_12: { label: "Stół na 12 osób", w: 3.6, d: 1.1, side: 0.7, front: 1.4 },
  zabudowa_3m: { label: "Zabudowa kuchenna 3 m", w: 3.0, d: 0.6, side: 0, front: 1.2 },
  zabudowa_4m: { label: "Zabudowa kuchenna 4 m", w: 4.0, d: 0.6, side: 0, front: 1.2 },
  zabudowa_5m: { label: "Zabudowa kuchenna 5 m (z lodówką side-by-side)", w: 5.0, d: 0.65, side: 0, front: 1.2 },
  wyspa: { label: "Wyspa kuchenna", w: 2.0, d: 1.0, side: 0.9, front: 1.0 },
  regal_spizarnia: { label: "Regały spiżarniane", w: 2.0, d: 0.4, side: 0, front: 0.8 },
  wanna: { label: "Wanna 170", w: 1.7, d: 0.75, side: 0, front: 0.9 },
  wanna_wolnostojaca: { label: "Wanna wolnostojąca", w: 1.7, d: 0.8, side: 0.5, front: 0.9 },
  prysznic: { label: "Prysznic walk-in 120×90", w: 1.2, d: 0.9, side: 0, front: 0.9 },
  umywalka: { label: "Umywalka", w: 0.6, d: 0.5, side: 0, front: 0.9 },
  umywalka_2: { label: "Umywalka podwójna", w: 1.4, d: 0.55, side: 0, front: 0.9 },
  wc: { label: "Miska WC", w: 0.4, d: 0.6, side: 0.2, front: 0.8 },
  pralka: { label: "Pralka", w: 0.6, d: 0.6, side: 0, front: 0.9 },
  suszarka: { label: "Suszarka", w: 0.6, d: 0.6, side: 0, front: 0.9 },
  zlew_gosp: { label: "Zlew gospodarczy z blatem", w: 1.2, d: 0.6, side: 0, front: 0.9 },
  kociol: { label: "Pompa ciepła / kocioł (jedn. wewn.)", w: 0.6, d: 0.6, side: 0.2, front: 1.0 },
  zasobnik: { label: "Zasobnik c.w.u.", w: 0.6, d: 0.6, side: 0.2, front: 0.8 },
  rekuperator: { label: "Rekuperator", w: 1.0, d: 0.6, side: 0, front: 0.8 },
  szafa_wiatrolap: { label: "Szafa wnękowa na okrycia", w: 1.5, d: 0.6, side: 0, front: 0.9 },
  lawka: { label: "Ławka / siedzisko", w: 1.2, d: 0.4, side: 0, front: 0.6 },
  biezania: { label: "Bieżnia", w: 0.8, d: 2.0, side: 0.5, front: 0.8 },
  atlas: { label: "Atlas / stojak na ciężary", w: 2.0, d: 1.5, side: 0.5, front: 0.8 },
  sauna: { label: "Sauna 2-osobowa", w: 1.5, d: 1.5, side: 0, front: 0.9 },
  stol_warsztat: { label: "Stół warsztatowy", w: 2.0, d: 0.8, side: 0, front: 1.0 },
} satisfies Record<string, FurnitureDef>;

export type FurnitureId = keyof typeof FURNITURE;
export const FURNITURE_IDS = Object.keys(FURNITURE) as [FurnitureId, ...FurnitureId[]];

// ---------------------------------------------------------------------------
// Typy pomieszczeń

interface RoomTemplate {
  label: string;
  kind: RoomKind;
  side: "P" | "S";
  /** Minimalna powierzchnia niezależnie od mebli (dobra praktyka / WT). */
  min: number;
  habitable: boolean;
  defaultFloor: "parter" | "pietro" | "dowolnie";
  furniture: FurnitureId[];
}

export const ROOM_TYPES = {
  wiatrolap: { label: "Wiatrołap", kind: "komunikacja", side: "S", min: 4, habitable: false, defaultFloor: "parter", furniture: ["szafa_wiatrolap", "lawka"] },
  salon: { label: "Salon", kind: "dzienna", side: "P", min: 20, habitable: true, defaultFloor: "parter", furniture: ["sofa_3", "fotel", "fotel", "tv"] },
  jadalnia: { label: "Jadalnia", kind: "dzienna", side: "P", min: 9, habitable: true, defaultFloor: "parter", furniture: ["stol_6"] },
  kuchnia: { label: "Kuchnia", kind: "dzienna", side: "S", min: 7, habitable: false, defaultFloor: "parter", furniture: ["zabudowa_4m"] },
  spizarnia: { label: "Spiżarnia", kind: "techniczna", side: "S", min: 2.5, habitable: false, defaultFloor: "parter", furniture: ["regal_spizarnia"] },
  wc: { label: "WC", kind: "sanitarna", side: "S", min: 2, habitable: false, defaultFloor: "parter", furniture: ["wc", "umywalka"] },
  lazienka: { label: "Łazienka", kind: "sanitarna", side: "S", min: 4.5, habitable: false, defaultFloor: "pietro", furniture: ["wanna", "prysznic", "umywalka_2", "wc"] },
  lazienka_mala: { label: "Łazienka z prysznicem", kind: "sanitarna", side: "S", min: 3.5, habitable: false, defaultFloor: "dowolnie", furniture: ["prysznic", "umywalka", "wc"] },
  sypialnia_glowna: { label: "Sypialnia główna", kind: "nocna", side: "P", min: 12, habitable: true, defaultFloor: "pietro", furniture: ["lozko_160", "szafa_200", "komoda"] },
  pokoj_dziecka: { label: "Pokój dziecka", kind: "nocna", side: "P", min: 9, habitable: true, defaultFloor: "pietro", furniture: ["lozko_90", "biurko", "szafa_100"] },
  pokoj_goscinny: { label: "Pokój gościnny", kind: "nocna", side: "P", min: 9, habitable: true, defaultFloor: "parter", furniture: ["lozko_140", "szafa_100"] },
  gabinet: { label: "Gabinet", kind: "dzienna", side: "P", min: 8, habitable: true, defaultFloor: "dowolnie", furniture: ["biurko", "biblioteczka", "fotel"] },
  garderoba: { label: "Garderoba", kind: "techniczna", side: "S", min: 3, habitable: false, defaultFloor: "pietro", furniture: ["szafa_200", "szafa_200"] },
  pralnia: { label: "Pralnia", kind: "techniczna", side: "S", min: 3, habitable: false, defaultFloor: "dowolnie", furniture: ["pralka", "suszarka", "zlew_gosp"] },
  techniczne: { label: "Pom. techniczne", kind: "techniczna", side: "S", min: 5, habitable: false, defaultFloor: "parter", furniture: ["kociol", "zasobnik", "rekuperator"] },
  silownia: { label: "Siłownia", kind: "dzienna", side: "P", min: 10, habitable: true, defaultFloor: "dowolnie", furniture: ["biezania", "atlas"] },
  pracownia: { label: "Pracownia / hobby", kind: "dzienna", side: "P", min: 10, habitable: true, defaultFloor: "dowolnie", furniture: ["stol_warsztat", "biblioteczka"] },
  sauna: { label: "Sauna", kind: "sanitarna", side: "S", min: 4, habitable: false, defaultFloor: "dowolnie", furniture: ["sauna", "prysznic"] },
  inne: { label: "Inne pomieszczenie", kind: "dzienna", side: "P", min: 6, habitable: true, defaultFloor: "dowolnie", furniture: [] },
} satisfies Record<string, RoomTemplate>;

export type RoomType = keyof typeof ROOM_TYPES;
export const ROOM_TYPE_IDS = Object.keys(ROOM_TYPES) as [RoomType, ...RoomType[]];

// ---------------------------------------------------------------------------
// Schemat briefu (używany też jako format odpowiedzi modelu)

const sideEnum = z.enum(["N", "S", "E", "W"]);

export const briefRoomSchema = z.object({
  type: z.enum(ROOM_TYPE_IDS),
  name: z.string().describe("Nazwa pomieszczenia, np. 'Pokój Zosi'"),
  floor: z.enum(["parter", "pietro", "dowolnie"]),
  furniture: z.array(z.enum(FURNITURE_IDS)).describe("Meble z katalogu, które muszą się zmieścić (powtórz id, jeśli sztuk jest kilka)"),
  customFurniture: z.array(z.object({
    name: z.string(),
    width: z.number().describe("m"),
    depth: z.number().describe("m"),
    clearance: z.number().describe("Wolna strefa przed meblem, m"),
  })).describe("Meble spoza katalogu, z wymiarami"),
  notes: z.string(),
});

export const briefSchema = z.object({
  household: z.object({
    adults: z.number().int(),
    children: z.number().int(),
    guestsOften: z.boolean(),
    reducedMobility: z.boolean().describe("Ktoś starszy lub z ograniczoną sprawnością – sypialnia i łazienka na parterze"),
    workFromHome: z.number().int().describe("Ile osób pracuje z domu"),
  }),
  plot: z.object({
    width: z.number().describe("Szerokość działki (front) w m, 0 = nieznana"),
    depth: z.number().describe("Głębokość działki w m, 0 = nieznana"),
    entranceSide: sideEnum.describe("Strona działki, od której jest dojazd/wejście"),
    viewSide: z.enum(["N", "S", "E", "W", "brak"]).describe("Kierunek ładnego widoku, 'brak' jeśli nie ma"),
    slope: z.enum(["plaska", "lagodna", "stroma"]),
  }),
  rules: z.object({
    maxRidgeHeight: z.number().describe("Max wysokość budynku z MPZP/WZ w m, 0 = brak ograniczenia"),
    roofType: z.enum(["dowolny", "dwuspadowy", "czterospadowy", "jednospadowy", "plaski"]),
    minPitch: z.number().describe("Min kąt dachu z MPZP w stopniach, 0 = brak"),
    maxPitch: z.number().describe("Max kąt dachu z MPZP w stopniach, 0 = brak"),
    maxStoreys: z.number().int().describe("Max liczba kondygnacji nadziemnych, 0 = brak"),
  }),
  preferences: z.object({
    storeys: z.enum(["dowolnie", "parterowy", "poddasze", "pietrowy"]),
    shape: z.enum(["dowolny", "prostokat", "L", "T", "U"]),
    bigWindows: z.boolean().describe("Duże przeszklenia na widok/ogród"),
    stairs: z.enum(["zwykle", "reprezentacyjne"]),
    highCeilings: z.boolean(),
    openKitchen: z.boolean(),
    garage: z.number().int().describe("Liczba stanowisk w garażu w bryle: 0, 1 albo 2"),
    terrace: z.enum(["brak", "otwarty", "zadaszony"]).describe("Taras przy salonie od strony ogrodu/widoku"),
    fireplace: z.boolean().describe("Kominek w salonie (z kominem)"),
    parking: z.number().int().describe("Miejsca parkingowe przed domem (na utwardzonym placu), 0–4"),
    style: z.enum(["klasyczny", "gorski"]).describe("Styl: klasyczny albo górski (stromy dach z naczółkami, szeroki okap, drewno i kamień, przeszklone szczyty z balkonami)"),
    budget: z.enum(["ekonomiczny", "sredni", "wysoki"]),
  }),
  rooms: z.array(briefRoomSchema),
  notes: z.array(z.string()).describe("Inne ustalenia i uwagi, krótko"),
});

export type Brief = z.infer<typeof briefSchema>;
export type BriefRoom = z.infer<typeof briefRoomSchema>;

const room = (type: RoomType, name?: string, extra: Partial<BriefRoom> = {}): BriefRoom => ({
  type,
  name: name ?? ROOM_TYPES[type].label,
  floor: ROOM_TYPES[type].defaultFloor,
  furniture: [...ROOM_TYPES[type].furniture],
  customFurniture: [],
  notes: "",
  ...extra,
});

/** Typowy zestaw pomieszczeń dla danego gospodarstwa domowego. */
export function defaultRooms(h: Brief["household"], prefs: Brief["preferences"]): BriefRoom[] {
  const out: BriefRoom[] = [
    room("wiatrolap"),
    room("salon"),
    room("jadalnia", undefined, { furniture: [h.adults + h.children > 4 || h.guestsOften ? "stol_8" : "stol_6"] }),
    room("kuchnia", undefined, { notes: prefs.openKitchen ? "otwarta na jadalnię" : "zamknięta" }),
    room("spizarnia"),
    room("techniczne"),
    h.reducedMobility ? room("lazienka_mala", "Łazienka na parterze", { floor: "parter" }) : room("wc"),
    room("sypialnia_glowna", undefined, h.reducedMobility ? { floor: "parter" } : {}),
    room("garderoba"),
    room("lazienka"),
    room("pralnia"),
  ];
  for (let i = 0; i < h.children; i++) out.push(room("pokoj_dziecka", h.children > 1 ? `Pokój dziecka ${i + 1}` : "Pokój dziecka"));
  if (h.guestsOften) out.push(room("pokoj_goscinny"));
  for (let i = 0; i < Math.min(2, h.workFromHome); i++) out.push(room("gabinet", h.workFromHome > 1 ? `Gabinet ${i + 1}` : "Gabinet"));
  return out;
}

export function emptyBrief(): Brief {
  const household = { adults: 2, children: 2, guestsOften: false, reducedMobility: false, workFromHome: 0 };
  const preferences: Brief["preferences"] = {
    storeys: "dowolnie", shape: "dowolny", bigWindows: false, stairs: "zwykle", highCeilings: false, openKitchen: true, garage: 0, terrace: "otwarty", fireplace: false, parking: 2, style: "klasyczny", budget: "sredni",
  };
  return {
    household,
    plot: { width: 0, depth: 0, entranceSide: "N", viewSide: "brak", slope: "plaska" },
    rules: { maxRidgeHeight: 0, roofType: "dowolny", minPitch: 0, maxPitch: 0, maxStoreys: 0 },
    preferences,
    rooms: defaultRooms(household, preferences),
    notes: [],
  };
}

// ---------------------------------------------------------------------------
// Z mebli do powierzchni

const CIRCULATION = 1.3; // dojścia i swobodne przejścia między strefami mebli

interface Item { w: number; d: number; side: number; front: number }

function items(r: BriefRoom): Item[] {
  return [
    ...r.furniture.map((id) => FURNITURE[id]).filter(Boolean),
    ...r.customFurniture.map((c) => ({ w: c.width, d: c.depth, side: 0, front: c.clearance })),
  ];
}

/** Minimalna powierzchnia i szerokość pomieszczenia wynikające z mebli i z typu pomieszczenia. */
export function roomRequirement(r: BriefRoom): { minArea: number; minWidth: number; fromFurniture: number } {
  const t: RoomTemplate = ROOM_TYPES[r.type] ?? ROOM_TYPES.inne;
  const its = items(r);
  const zones = its.reduce((a, i) => a + (i.w + 2 * i.side) * (i.d + i.front), 0);
  const fromFurniture = round(zones * CIRCULATION, 1);
  const span = its.reduce((a, i) => Math.max(a, Math.min(i.w + 2 * i.side, i.d + i.front)), 0);
  const minWidth = round(Math.max(t.habitable ? 2.4 : 1.2, span), 2);
  return { minArea: round(Math.max(t.min, fromFurniture), 1), minWidth, fromFurniture };
}

/** Program pomieszczeń dla generatora układu. */
export function programFromBrief(b: Brief): ProgramRoom[] {
  // kominek w salonie – dopisz do mebli salonu (wpływa na jego minimalną wielkość)
  if (b.preferences.fireplace) {
    const salon = b.rooms.find((r) => r.type === "salon");
    if (salon && !salon.furniture.includes("kominek")) b = { ...b, rooms: b.rooms.map((r) => (r === salon ? { ...r, furniture: [...r.furniture, "kominek"] } : r)) };
  }
  return b.rooms.map((r) => {
    const t: RoomTemplate = ROOM_TYPES[r.type] ?? ROOM_TYPES.inne;
    const req = roomRequirement(r);
    return {
      name: r.name || t.label,
      kind: t.kind,
      side: t.side,
      floor: r.floor,
      minArea: req.minArea,
      minWidth: req.minWidth,
      target: round(req.minArea * 1.12, 1),
      habitable: t.habitable,
      flexible: t.habitable && t.kind === "nocna" || r.type === "gabinet" || r.type === "kuchnia",
      furniture: [...r.furniture.map((id) => FURNITURE[id]?.label ?? id), ...r.customFurniture.map((c) => c.name)],
    };
  });
}

// ---------------------------------------------------------------------------
// Propozycja bryły

const SETBACK = 4; // odległość budynku od granicy działki (ściana z oknami)

export interface Proposal { massing: Massing; reasons: string[] }

/** Wymiary i spadek działki z ewidencji do briefu (szerokość = front od strony wjazdu). */
export function plotFromSite(site: Site, entrance: Side): Pick<Brief["plot"], "width" | "depth" | "slope"> {
  const ext = extentsAt(site.polygon, parcelAlignment(site.polygon));
  const frontEW = entrance === "N" || entrance === "S";
  const s = siteSlope(site).percent;
  return {
    width: Math.round(frontEW ? ext.ew : ext.ns),
    depth: Math.round(frontEW ? ext.ns : ext.ew),
    slope: s < 3 ? "plaska" : s < 10 ? "lagodna" : "stroma",
  };
}

export function proposeMassing(b: Brief, site?: Site): Proposal {
  const reasons: string[] = [];
  const align = site ? parcelAlignment(site.polygon) : 0;
  if (site) {
    b = structuredClone(b);
    Object.assign(b.plot, plotFromSite(site, b.plot.entranceSide));
    const sl = siteSlope(site);
    reasons.push(`Działka ${parcelLabel(site.info)}: ${site.area} m², ok. ${b.plot.width} × ${b.plot.depth} m${sl.percent >= 1 ? `, spadek ${sl.percent}% (różnica ${sl.drop} m)` : ", teren płaski"}.`);
    if (site.context) reasons.push(...rulesFromContext(site.context).notes);
    if (Math.abs(align) > 0.05) reasons.push(`Bryła obrócona o ${Math.round((align * 180) / Math.PI)}°, równolegle do granic działki.`);
  }
  const program = programFromBrief(b);
  const total = program.reduce((a, r) => a + r.target, 0);
  // działka w osiach świata (szerokość działki to front od strony wjazdu)
  const frontEW = b.plot.entranceSide === "N" || b.plot.entranceSide === "S";
  const plotEW = frontEW ? b.plot.width : b.plot.depth;
  const plotNS = frontEW ? b.plot.depth : b.plot.width;
  const availW = b.plot.width > 0 ? b.plot.width - 2 * SETBACK : 0;
  const availD = b.plot.depth > 0 ? b.plot.depth - 2 * SETBACK : 0;

  // kondygnacje
  let storeyMode: Massing["storeyMode"];
  if (b.preferences.storeys !== "dowolnie") {
    storeyMode = b.preferences.storeys;
    reasons.push(`Kondygnacje: zgodnie z życzeniem (${b.preferences.storeys}).`);
  } else if (b.rules.maxStoreys === 1) {
    storeyMode = "parterowy";
    reasons.push("Dom parterowy – plan miejscowy dopuszcza jedną kondygnację.");
  } else if (b.household.reducedMobility && total < 200) {
    storeyMode = "parterowy";
    reasons.push("Dom parterowy – wszystko na jednym poziomie, bez schodów dla osoby o ograniczonej sprawności.");
  } else {
    const groundFp = (total * 1.2) / 0.78;
    const tooWide = availW > 0 && availD > 0 && groundFp > availW * availD * 0.8;
    storeyMode = total > 150 || tooWide ? (b.rules.roofType === "plaski" ? "pietrowy" : "poddasze") : "parterowy";
    reasons.push(storeyMode === "parterowy"
      ? `Dom parterowy – program (ok. ${Math.round(total)} m² pomieszczeń) mieści się na jednym poziomie.`
      : `Dom ${storeyMode === "poddasze" ? "z poddaszem" : "piętrowy"} – program (ok. ${Math.round(total)} m²) na jednym poziomie dałby za dużą zabudowę${tooWide ? " jak na tę działkę" : ""}.`);
  }
  if (b.rules.maxStoreys === 1 && storeyMode !== "parterowy") {
    storeyMode = "parterowy";
    reasons.push("Zmieniono na parterowy: plan miejscowy dopuszcza jedną kondygnację.");
  }

  // styl górski: poddasze pod stromym dachem dwuspadowym z naczółkami
  const gorski = b.preferences.style === "gorski";
  if (gorski && b.preferences.storeys === "dowolnie" && storeyMode === "pietrowy") storeyMode = "poddasze";
  if (gorski && b.preferences.storeys === "dowolnie" && storeyMode === "parterowy" && b.rules.maxStoreys !== 1 && !b.household.reducedMobility && total >= 100) {
    storeyMode = "poddasze";
    const k = reasons.findIndex((r) => r.startsWith("Dom parterowy"));
    if (k >= 0) reasons.splice(k, 1);
    reasons.push("W stylu górskim sypialnie na poddaszu pod stromym dachem – z balkonami w przeszklonych szczytach.");
  }
  // dach
  let roofType: Massing["roofType"] = b.rules.roofType !== "dowolny" ? b.rules.roofType : gorski ? "dwuspadowy" : storeyMode === "pietrowy" ? (b.preferences.budget === "wysoki" ? "plaski" : "czterospadowy") : "dwuspadowy";
  if (storeyMode === "poddasze" && roofType === "plaski") storeyMode = "pietrowy";
  let roofPitch = roofType === "jednospadowy" ? 12 : gorski ? 45 : storeyMode === "poddasze" ? 40 : 30;
  if (gorski) reasons.push("Styl górski: stromy dach z naczółkami i szerokim okapem na widocznych krokwiach, drewniane szczyty z przeszkleniem i balkonem, kamienne narożniki i cokół.");
  if (b.rules.minPitch > 0) roofPitch = Math.max(roofPitch, b.rules.minPitch);
  if (b.rules.maxPitch > 0) roofPitch = Math.min(roofPitch, b.rules.maxPitch);
  if (b.rules.roofType !== "dowolny") reasons.push(`Dach ${roofType}${roofType !== "plaski" ? `, ${roofPitch}°` : ""} – zgodnie z planem miejscowym.`);

  // podział programu na kondygnacje, żeby oszacować potrzebną zabudowę
  const floorOf = (r: ProgramRoom) => (storeyMode === "parterowy" ? 0 : r.floor === "parter" ? 0 : r.floor === "pietro" ? 1 : r.kind === "nocna" ? 1 : 0);
  const need = [0, 0];
  for (const r of program) need[floorOf(r)] += r.target;
  if (storeyMode !== "parterowy") { need[0] += 9; need[1] += 9; } // schody
  const atticFactor = storeyMode === "poddasze" ? 0.72 : 1;
  const footprintNeed = Math.max(need[0], need[1] / atticFactor) * 1.2 / 0.8; // korytarze + ściany

  // kształt
  let shape: Massing["shape"] = b.preferences.shape !== "dowolny" ? b.preferences.shape : "prostokat";
  if (b.preferences.shape === "dowolny") {
    const narrowPlot = availW > 0 && availW < 14;
    if (!narrowPlot && footprintNeed > 175) {
      shape = "L";
      reasons.push("Bryła w kształcie L – przy tej powierzchni prostokąt byłby za głęboki albo za długi; L oddziela strefę dzienną od nocnej i osłania taras.");
    } else {
      reasons.push(narrowPlot ? "Prostokąt – działka jest wąska." : "Prostokąt – najprostsza i najtańsza bryła, najmniejsze straty ciepła.");
    }
  } else reasons.push(`Bryła: ${shape === "prostokat" ? "prostokąt" : `litera ${shape}`} – zgodnie z życzeniem.`);

  const gardenFacing: Side = b.plot.viewSide !== "brak" ? b.plot.viewSide : opposite(b.plot.entranceSide);
  if (b.plot.viewSide !== "brak") reasons.push(`Strefa dzienna i sypialnie od strony widoku (${SIDE_NAMES[b.plot.viewSide]}).`);
  if (b.preferences.bigWindows) reasons.push("Duże przeszklenia (od podłogi) w pokojach od strony widoku/ogrodu.");
  if (b.preferences.stairs === "reprezentacyjne") reasons.push("Szersza, reprezentacyjna klatka schodowa w holu.");
  // taras: przy widoku większy i zadaszony (cień dla przeszkleń, siedzenie przy deszczu)
  const terracePref = b.preferences.terrace ?? "otwarty";
  const terrace = terracePref === "brak" ? undefined : {
    depth: b.plot.viewSide !== "brak" ? 4 : 3,
    covered: terracePref === "zadaszony" || b.plot.viewSide !== "brak",
  };
  if (terrace) {
    reasons.push(b.plot.viewSide !== "brak"
      ? `Taras widokowy ${terrace.depth} m głębokości${terrace.covered ? ", zadaszony" : ""} przy salonie – wyjście przez przeszklenia od podłogi, miejsce na stół i leżaki.`
      : `Taras ${terrace.depth} m przy salonie od strony ogrodu${terrace.covered ? ", zadaszony" : ""}, z wyjściem przez drzwi tarasowe.`);
  }
  if (b.preferences.fireplace) reasons.push("Kominek w salonie, naprzeciw sofy – komin wyprowadzony nad dach.");
  if (b.preferences.garage > 0) reasons.push(`Garaż na ${b.preferences.garage} ${b.preferences.garage === 1 ? "samochód" : "samochody"} dostawiony do bryły od strony wjazdu.`);

  // wymiary – start, potem powiększanie, aż pomieszczenia się zmieszczą
  const depth0 = footprintNeed > 150 ? 11 : 10;
  let m: Massing = normalizeMassing({
    shape,
    width: shape === "prostokat" ? footprintNeed / depth0 : Math.sqrt(footprintNeed * 1.3),
    depth: shape === "prostokat" ? depth0 : Math.sqrt(footprintNeed * 1.3) * 0.9,
    barDepth: 10,
    wingWidth: 8.5,
    storeyMode,
    storeyHeight: b.preferences.highCeilings ? 3.3 : 3.0,
    roofType,
    roofPitch,
    kneeWall: 1.0,
    bedrooms: program.filter((r) => r.kind === "nocna").length,
    openKitchen: b.preferences.openKitchen,
    office: program.some((r) => r.name.toLowerCase().startsWith("gabinet")),
    program,
    garage: Math.max(0, Math.min(2, Math.round(b.preferences.garage))) as 0 | 1 | 2,
    gardenFacing,
    bigWindows: b.preferences.bigWindows,
    stairsWidth: b.preferences.stairs === "reprezentacyjne" ? 3.8 : 2.8,
    plot: plotEW > 0 && plotNS > 0 ? { width: plotEW, depth: plotNS } : undefined,
    terrace,
    fireplace: !!b.preferences.fireplace,
    style: gorski ? "gorski" : "klasyczny",
    parking: Math.max(0, Math.min(4, Math.round(b.preferences.parking ?? 2))),
    // parking przed domem: 1,2 m dojścia + 5,5 m stanowiska + ok. 1,5 m do granicy
    frontSetback: (b.preferences.parking ?? 2) > 0 ? 8.5 : 6,
  });
  if (shape === "L" || shape === "U" || shape === "T") {
    // dopasuj powierzchnię skrzydeł do potrzeb
    const a = 10, wb = 8.5; // skrzydło główne 10 m: pokoje od ogrodu + korytarz + obsługa od wejścia
    const wings = shape === "U" ? 2 : 1;
    // skrzydło główne wyraźnie szersze od przybudówek, żeby pokoje od ogrodu miały okna
    const minW = shape === "U" ? 2 * wb + 7 : wb + (shape === "T" ? 10 : 7);
    const W = Math.max(minW, Math.min(26, Math.sqrt(footprintNeed * 1.4)));
    const B = a + Math.max(wb * 0.9, (footprintNeed - W * a) / (wb * wings));
    m = normalizeMassing({ ...m, width: W, depth: B, barDepth: a, wingWidth: wb });
  }

  // powiększaj, dopóki pomieszczenia nie mają wymaganej powierzchni; przerwij, gdy to nie pomaga
  const shortage = (mm: Massing) => {
    const l = computeLayout(mm);
    const s = l.floors.flatMap((f) => f.rooms).reduce((a, r) => {
      const spec = program.find((p) => p.name === r.name);
      return a + (spec ? Math.max(0, spec.minArea - 0.3 - r.counted) : 0);
    }, 0);
    return { s, usable: l.metrics.usable };
  };
  let cur = shortage(m);
  for (let i = 0; i < 12 && cur.s > 0; i++) {
    const next = grow(m, 1.06);
    const n = shortage(next);
    if (n.s >= cur.s - 0.05 || n.usable > total * 1.8) break;
    m = next;
    cur = n;
  }

  // ograniczenie wysokości z planu miejscowego
  if (b.rules.maxRidgeHeight > 0 && m.roofType !== "plaski") {
    let l = computeLayout(m);
    const minPitch = b.rules.minPitch > 0 ? b.rules.minPitch : 20;
    while (l.metrics.ridgeHeight > b.rules.maxRidgeHeight && m.roofPitch - 2 >= minPitch) {
      m = normalizeMassing({ ...m, roofPitch: m.roofPitch - 2 });
      l = computeLayout(m);
    }
    if (l.metrics.ridgeHeight > b.rules.maxRidgeHeight) reasons.push(`Uwaga: kalenica ${l.metrics.ridgeHeight} m przekracza dopuszczalne ${b.rules.maxRidgeHeight} m – rozważ dom parterowy lub niższe ścianki kolankowe.`);
    else if (m.roofPitch !== roofPitch) reasons.push(`Kąt dachu obniżony do ${m.roofPitch}°, żeby zmieścić się w wysokości ${b.rules.maxRidgeHeight} m.`);
  }

  if (site) {
    const l = computeLayout(m);
    const best = bestPlacement(l, site, (align * 180) / Math.PI, b.plot.entranceSide);
    m = { ...m, site, placement: best.placement };
    if ((m.parking ?? 0) > 0) reasons.push(`Przed wejściem parking na ${m.parking} ${m.parking === 1 ? "samochód" : "samochody"}; dom odsunięty min. ${String(m.frontSetback).replace(".", ",")} m od granicy od strony wjazdu.`);
    // dom na stoku: użytkowa kondygnacja pod parterem od niższej strony
    const dh = downhillSide(computeLayout(m));
    if (dh && dh.depth >= 1.6 && b.rules.maxStoreys !== 1) {
      const toLower = dh.side === "N" && (m.garage ?? 0) > 0;
      m = { ...m, lower: { side: dh.side, garage: toLower } };
      const names: Record<Side, string> = { N: "wejścia", S: "ogrodu", E: "boku (wschód bryły)", W: "boku (zachód bryły)" };
      reasons.push(`Dom na stoku: teren opada o ok. ${String(Math.round(dh.depth * 10) / 10).replace(".", ",")} m od strony ${names[dh.side]} – pod parterem użytkowa kondygnacja w stoku (sala rekreacyjna, pokój gościnny, łazienka, kotłownia, pralnia, magazyn) z oknami na dół stoku${toLower ? " i garażem z wjazdem od dołu" : ""}.`);
      // po zmianie bryły (garaż w dół) ustaw jeszcze raz
      const again = bestPlacement(computeLayout(m), site, (align * 180) / Math.PI, b.plot.entranceSide);
      m = { ...m, placement: again.placement };
    }
    if (best.clearance >= SETBACK) reasons.push(`Budynek ustawiony bliżej wjazdu (krótszy podjazd, większy ogród), ${String(Math.round(best.clearance * 10) / 10).replace(".", ",")} m od najbliższej granicy.`);
    else reasons.push(`Uwaga: na tej działce bryła nie mieści się 4 m od granic (najmniej ${String(Math.max(0, Math.round(best.clearance * 10) / 10)).replace(".", ",")} m). Rozważ piętro, inny kształt albo mniejszy program.`);
  } else if (plotEW > 0 && plotNS > 0) {
    const l = computeLayout(m);
    const turned = gardenFacing === "E" || gardenFacing === "W";
    const [ew, ns] = turned ? [l.metrics.totalDepth, l.metrics.totalWidth] : [l.metrics.totalWidth, l.metrics.totalDepth];
    const [fe, fn] = [plotEW - 2 * SETBACK, plotNS - 2 * SETBACK];
    if (ew > fe || ns > fn) reasons.push(`Uwaga: bryła ${round(ew, 1)} × ${round(ns, 1)} m (wsch.–zach. × płn.–płd.) nie mieści się na działce przy 4 m od granic (miejsce ok. ${round(fe, 1)} × ${round(fn, 1)} m). Rozważ piętro albo mniejszy program.`);
    else reasons.push(`Bryła mieści się na działce z zachowaniem 4 m od granic.`);
  }
  return { massing: m, reasons };
}

function grow(m: Massing, k: number): Massing {
  if (m.shape === "prostokat") {
    // najpierw głębokość do 12 m (dobre doświetlenie), potem długość
    if (m.depth < 11.5) return normalizeMassing({ ...m, depth: m.depth * Math.sqrt(k), width: m.width * Math.sqrt(k) });
    return normalizeMassing({ ...m, width: m.width * k });
  }
  return normalizeMassing({ ...m, width: m.width * Math.sqrt(k), depth: m.depth * Math.sqrt(k) });
}

const SIDE_NAMES: Record<Side, string> = { N: "północ", S: "południe", E: "wschód", W: "zachód" };
function opposite(s: Side): Side {
  return s === "N" ? "S" : s === "S" ? "N" : s === "E" ? "W" : "E";
}
