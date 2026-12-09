import type { Brief } from "./brief";
import type { Massing } from "./massing";
import type { Site } from "./site";

/** Model budynku – wszystkie wielkości w jednostkach SI (m, m², m³, W/(m²K)). */

export type ClimateZone = 1 | 2 | 3 | 4 | 5;
export type RoofType = "dwuspadowy" | "czterospadowy" | "jednospadowy" | "plaski";
export type Ventilation = "grawitacyjna" | "mechaniczna";
export type FinishStandard = "ssz" | "deweloperski" | "pod_klucz" | "do_zamieszkania";
export type BuildingType = "jednorodzinny" | "wielorodzinny";
export type HeatSourceId =
  | "pc_powietrze"
  | "pc_grunt"
  | "gaz_kondensacyjny"
  | "pellet"
  | "elektryczne"
  | "cieplo_systemowe";

export interface Layer {
  name: string;
  thicknessM: number;
  lambda: number; // W/(mK)
}

export interface Partition {
  /** Powierzchnia brutto przegrody (dla ścian – razem z otworami). */
  area: number;
  /** Współczynnik przenikania U; ignorowany, gdy podano warstwy. */
  U: number;
  layers?: Layer[];
}

export interface Building {
  name: string;
  type: BuildingType;
  zone: ClimateZone;
  location: string;

  usableArea: number; // powierzchnia użytkowa
  heatedArea: number; // powierzchnia ogrzewana Af
  footprintArea: number; // powierzchnia zabudowy
  perimeter: number; // obwód zewnętrzny budynku
  storeys: number; // kondygnacje nadziemne (z poddaszem użytkowym)
  storeyHeight: number; // wysokość kondygnacji brutto
  heatedVolume: number; // kubatura ogrzewana

  roofType: RoofType;
  walls: Partition;
  roof: Partition;
  floor: Partition;
  windows: { area: number; U: number; g: number };
  doors: { count: number; U: number };

  ventilation: Ventilation;
  heatRecovery: number; // sprawność rekuperatora 0..1
  occupants: number;
  finish: FinishStandard;
  heatSource: HeatSourceId;
  /** Moc instalacji fotowoltaicznej [kWp], 0 = brak. */
  pvKWp: number;
  /** Współczynnik regionalny cen (1 = średnia krajowa). */
  regionalFactor: number;
  /** Garaż w bryle (nieogrzewany) – powierzchnia netto [m²]. */
  garageArea?: number;
  /** Taras (m²) i czy jest zadaszony. */
  terraceArea?: number;
  terraceCovered?: boolean;
  /** Z układu pomieszczeń: łazienki i WC, długość zabudowy kuchennej i szaf [mb], kominek. */
  bathrooms?: number;
  kitchenRun?: number;
  wardrobeRun?: number;
  fireplace?: boolean;
  /** Działka: powierzchnia [m²] i obwód (ogrodzenie) [m]. */
  plotArea?: number;
  plotPerimeter?: number;
  /** Kondygnacja w stoku (użytkowe podpiwniczenie) – powierzchnia zabudowy [m²]. */
  lowerArea?: number;
  /** Niwelacja terenu: wykop i nasyp [m³], utwardzenia (parking, podjazd, opaska) [m²]. */
  cutVolume?: number;
  fillVolume?: number;
  pavedArea?: number;
}

export interface Project {
  id: string;
  createdAt: string;
  updatedAt: string;
  building: Building;
  /** Nadpisane ceny jednostkowe (PLN netto) wg id pozycji kosztorysu. */
  priceOverrides: Record<string, number>;
  /** Pozycje kosztorysu wyłączone przez użytkownika (np. AGD, meble). */
  disabledCosts?: string[];
  /** Nadpisane ceny energii i parametry analizy. */
  energyPrices?: Partial<Record<HeatSourceId, number>>;
  extraction?: ExtractionResult;
  /** Bryła 3D z układem pomieszczeń; gdy jest, geometria budynku jest z niej liczona. */
  massing?: Massing;
  /** Brief z wywiadu z architektem i sama rozmowa. */
  brief?: Brief;
  chat?: { role: "user" | "assistant"; content: string }[];
  /** Działka z ewidencji (granice i teren). */
  site?: Site;
  /** Uzasadnienie zaproponowanej bryły. */
  designNotes?: string[];
}

export interface ExtractionResult {
  fields: Partial<Building>;
  confidence: "wysoka" | "srednia" | "niska";
  notes: string[];
  sourceFile: string;
}

export const DOOR_AREA = 2.2; // m² – typowe drzwi zewnętrzne

/** Przykładowy dom parterowy z poddaszem użytkowym ok. 140 m². */
export function exampleBuilding(): Building {
  return {
    name: "Dom jednorodzinny – przykład",
    type: "jednorodzinny",
    zone: 3,
    location: "",
    usableArea: 140,
    heatedArea: 140,
    footprintArea: 105,
    perimeter: 42,
    storeys: 2,
    storeyHeight: 2.9,
    heatedVolume: 380,
    roofType: "dwuspadowy",
    walls: { area: 230, U: 0.18 },
    roof: { area: 160, U: 0.14 },
    floor: { area: 105, U: 0.25 },
    windows: { area: 28, U: 0.9, g: 0.5 },
    doors: { count: 1, U: 1.3 },
    ventilation: "mechaniczna",
    heatRecovery: 0.8,
    occupants: 4,
    finish: "do_zamieszkania",
    heatSource: "pc_powietrze",
    pvKWp: 4,
    regionalFactor: 1,
  };
}

/** Uzupełnia brakujące wartości na podstawie znanych (np. po imporcie z PDF). */
export function deriveMissing(b: Building): Building {
  const out = structuredClone(b);
  if (!out.usableArea && out.footprintArea) out.usableArea = round(out.footprintArea * out.storeys * 0.75, 1);
  if (!out.footprintArea && out.usableArea) out.footprintArea = round(out.usableArea / (out.storeys * 0.75), 1);
  if (!out.heatedArea) out.heatedArea = out.usableArea;
  if (!out.perimeter && out.footprintArea) out.perimeter = round(4 * Math.sqrt(out.footprintArea) * 1.05, 1);
  if (!out.heatedVolume && out.heatedArea) out.heatedVolume = round(out.heatedArea * (out.storeyHeight - 0.3), 0);
  if (!out.walls.area && out.perimeter) out.walls.area = round(out.perimeter * out.storeys * out.storeyHeight, 0);
  if (!out.floor.area) out.floor.area = out.footprintArea;
  if (!out.roof.area && out.footprintArea) {
    const k = out.roofType === "plaski" ? 1.05 : out.roofType === "jednospadowy" ? 1.2 : 1.45;
    out.roof.area = round(out.footprintArea * k, 0);
  }
  return out;
}

export function round(x: number, d = 2): number {
  const p = 10 ** d;
  return Math.round(x * p) / p;
}
