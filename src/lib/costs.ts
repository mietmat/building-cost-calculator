/**
 * Kosztorys elementowy (szacunkowy) całej budowy.
 * Ceny jednostkowe: PLN netto, materiał + robocizna, średnia krajowa 2026 r.
 */
import { Building, DOOR_AREA, round } from "./model";
import { HEAT_SOURCES, PV } from "./reference";
import { sourceInvestment } from "./energy";

export type Stage = "przygotowanie" | "sso" | "ssz" | "instalacje" | "deweloperski" | "pod_klucz" | "wyposazenie" | "dzialka" | "inne";

export const STAGE_LABELS: Record<Stage, string> = {
  przygotowanie: "Przygotowanie i formalności",
  sso: "Stan surowy otwarty",
  ssz: "Stan surowy zamknięty",
  instalacje: "Instalacje i źródło ciepła",
  deweloperski: "Stan deweloperski",
  pod_klucz: "Wykończenie pod klucz",
  wyposazenie: "Kuchnia, zabudowy i wyposażenie",
  dzialka: "Zagospodarowanie działki i wprowadzenie się",
  inne: "Rezerwa",
};

export interface CostItem {
  id: string;
  stage: Stage;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number; // netto, po współczynniku regionalnym
  defaultUnitPrice: number;
  /** Wartość wliczona do sumy (0, gdy pozycja wyłączona). */
  net: number;
  /** Wartość pozycji niezależnie od wyłączenia. */
  value: number;
  enabled: boolean;
}

export interface CostResult {
  items: CostItem[];
  byStage: { stage: Stage; label: string; net: number }[];
  net: number;
  reserve: number;
  vatRate: number;
  vat: number;
  gross: number;
  perM2Gross: number;
}

interface ItemDef {
  id: string;
  stage: Stage;
  name: string;
  unit: string;
  price: number;
  qty: (b: Building, ctx: Ctx) => number;
}

interface Ctx {
  wallNet: number;
  doorArea: number;
  hasChimney: boolean;
  heatSourceCost: number;
}

export const RESERVE_RATE = 0.08;

const ITEMS: ItemDef[] = [
  { id: "projekt", stage: "przygotowanie", name: "Projekt, adaptacja, mapa, kierownik budowy, nadzór", unit: "kpl", price: 22000, qty: () => 1 },
  { id: "przylacza", stage: "przygotowanie", name: "Przyłącza (prąd, woda, kanalizacja), zaplecze budowy", unit: "kpl", price: 30000, qty: () => 1 },
  { id: "ziemne", stage: "sso", name: "Roboty ziemne", unit: "m³", price: 75, qty: (b) => b.perimeter * 1.3 * 0.9 },
  { id: "kondygnacja_dolna", stage: "sso", name: "Kondygnacja w stoku: ściany żelbetowe, hydroizolacja, drenaż, strop", unit: "m²", price: 2300, qty: (b) => b.lowerArea ?? 0 },
  { id: "wykop", stage: "sso", name: "Wykop i niwelacja terenu pod dom, parking i podjazd (z wywozem nadmiaru)", unit: "m³", price: 65, qty: (b) => b.cutVolume ?? 0 },
  { id: "nasyp", stage: "sso", name: "Nasyp zagęszczany warstwami, skarpy (podjazd, parking, taras)", unit: "m³", price: 85, qty: (b) => b.fillVolume ?? 0 },
  { id: "fundamenty", stage: "sso", name: "Ławy i ściany fundamentowe z izolacją", unit: "mb", price: 1150, qty: (b) => b.perimeter * 1.3 },
  { id: "podloga_grunt", stage: "sso", name: "Podłoga na gruncie z izolacją termiczną", unit: "m²", price: 330, qty: (b) => b.floor.area },
  { id: "sciany_zewn", stage: "sso", name: "Ściany zewnętrzne konstrukcyjne", unit: "m²", price: 340, qty: (_, c) => c.wallNet },
  { id: "sciany_wewn", stage: "sso", name: "Ściany wewnętrzne nośne i działowe", unit: "m²", price: 230, qty: (b) => b.usableArea * 0.8 },
  { id: "stropy", stage: "sso", name: "Stropy", unit: "m²", price: 430, qty: (b) => b.footprintArea * Math.max(0, b.storeys - 1) },
  { id: "schody", stage: "sso", name: "Schody wewnętrzne (konstrukcja)", unit: "szt", price: 12000, qty: (b) => Math.max(0, b.storeys - 1) },
  { id: "kominy", stage: "sso", name: "Komin / kanały wentylacyjne", unit: "szt", price: 7000, qty: (b, c) => (c.hasChimney || b.ventilation === "grawitacyjna" ? 1 : 0) },
  { id: "dach", stage: "sso", name: "Konstrukcja dachu i pokrycie", unit: "m²", price: 540, qty: (b) => b.roof.area },
  { id: "rynny", stage: "sso", name: "Rynny i obróbki blacharskie", unit: "mb", price: 190, qty: (b) => b.perimeter * 1.1 },
  { id: "taras", stage: "deweloperski", name: "Taras (podbudowa, deska kompozytowa / płyty, schody)", unit: "m²", price: 750, qty: (b) => b.terraceArea ?? 0 },
  { id: "taras_dach", stage: "ssz", name: "Zadaszenie tarasu (konstrukcja, słupy, pokrycie)", unit: "m²", price: 1300, qty: (b) => (b.terraceCovered ? b.terraceArea ?? 0 : 0) },
  { id: "garaz", stage: "ssz", name: "Garaż w bryle (fundamenty, ściany, strop, posadzka, brama)", unit: "m²", price: 2600, qty: (b) => b.garageArea ?? 0 },
  { id: "okna", stage: "ssz", name: "Okna i drzwi balkonowe (U ≤ 0,9) z montażem", unit: "m²", price: 1650, qty: (b) => b.windows.area },
  { id: "drzwi_zewn", stage: "ssz", name: "Drzwi zewnętrzne", unit: "szt", price: 6500, qty: (b) => b.doors.count },
  { id: "ocieplenie_dachu", stage: "ssz", name: "Ocieplenie dachu / stropodachu", unit: "m²", price: 150, qty: (b) => b.roof.area },
  { id: "elewacja", stage: "ssz", name: "Ocieplenie ścian i elewacja (ETICS)", unit: "m²", price: 270, qty: (_, c) => c.wallNet },
  { id: "elektryka", stage: "instalacje", name: "Instalacja elektryczna", unit: "m²", price: 175, qty: (b) => b.usableArea },
  { id: "wodkan", stage: "instalacje", name: "Instalacja wodno-kanalizacyjna", unit: "m²", price: 155, qty: (b) => b.usableArea },
  { id: "co", stage: "instalacje", name: "Instalacja grzewcza (ogrzewanie podłogowe)", unit: "m²", price: 165, qty: (b) => (HEAT_SOURCES[b.heatSource].hydronic ? b.heatedArea : 0) },
  { id: "zrodlo", stage: "instalacje", name: "Źródło ciepła z montażem", unit: "kpl", price: 0, qty: () => 1 },
  { id: "rekuperacja", stage: "instalacje", name: "Wentylacja mechaniczna z rekuperacją", unit: "m²", price: 175, qty: (b) => (b.ventilation === "mechaniczna" ? b.usableArea : 0) },
  { id: "pv", stage: "instalacje", name: "Instalacja fotowoltaiczna", unit: "kWp", price: PV.pricePerKWp, qty: (b) => b.pvKWp || 0 },
  { id: "tynki", stage: "deweloperski", name: "Tynki wewnętrzne", unit: "m²", price: 58, qty: (b) => b.usableArea * 3 },
  { id: "wylewki", stage: "deweloperski", name: "Wylewki", unit: "m²", price: 80, qty: (b) => b.usableArea },
  { id: "parapety", stage: "deweloperski", name: "Parapety wewnętrzne i zewnętrzne", unit: "m² okien", price: 120, qty: (b) => b.windows.area },
  { id: "posadzki", stage: "pod_klucz", name: "Podłogi i okładziny", unit: "m²", price: 260, qty: (b) => b.usableArea },
  { id: "malowanie", stage: "pod_klucz", name: "Gładzie i malowanie", unit: "m²", price: 45, qty: (b) => b.usableArea * 3 },
  { id: "lazienki", stage: "pod_klucz", name: "Łazienki i WC: płytki, biały montaż, armatura", unit: "szt", price: 28000, qty: (b) => b.bathrooms ?? Math.max(1, Math.ceil(b.usableArea / 70)) },
  { id: "drzwi_wewn", stage: "pod_klucz", name: "Drzwi wewnętrzne z montażem", unit: "szt", price: 1600, qty: (b) => Math.max(2, Math.ceil(b.usableArea / 15)) },
  { id: "osprzet", stage: "pod_klucz", name: "Osprzęt elektryczny, oświetlenie podstawowe", unit: "m²", price: 60, qty: (b) => b.usableArea },
  // do wprowadzenia się: kuchnia, zabudowy, wyposażenie
  { id: "kuchnia", stage: "wyposazenie", name: "Meble kuchenne na wymiar z blatem (z wyspą, jeśli jest)", unit: "mb", price: 5200, qty: (b) => b.kitchenRun ?? 4.5 },
  { id: "agd", stage: "wyposazenie", name: "AGD do zabudowy: płyta, piekarnik, zmywarka, lodówka, okap, mikrofala", unit: "kpl", price: 24000, qty: () => 1 },
  { id: "zabudowy", stage: "wyposazenie", name: "Szafy i garderoby na wymiar (wiatrołap, sypialnie, garderoby)", unit: "mb", price: 3600, qty: (b) => b.wardrobeRun ?? 6 },
  { id: "lazienki_meble", stage: "wyposazenie", name: "Meble łazienkowe, lustra, kabiny, akcesoria", unit: "szt", price: 6500, qty: (b) => b.bathrooms ?? Math.max(1, Math.ceil(b.usableArea / 70)) },
  { id: "kominek", stage: "wyposazenie", name: "Kominek: wkład z płaszczem, obudowa, komin systemowy", unit: "kpl", price: 26000, qty: (b) => (b.fireplace ? 1 : 0) },
  { id: "oswietlenie", stage: "wyposazenie", name: "Oświetlenie: lampy, LED w zabudowach, oświetlenie zewnętrzne", unit: "m²", price: 75, qty: (b) => b.usableArea },
  { id: "oslony", stage: "wyposazenie", name: "Osłony okienne: rolety, żaluzje, zasłony", unit: "m² okien", price: 380, qty: (b) => b.windows.area },
  { id: "meble", stage: "wyposazenie", name: "Meble ruchome: łóżka z materacami, sofa, stół z krzesłami, biurka, szafki", unit: "m²", price: 420, qty: (b) => b.usableArea },
  // działka i przeprowadzka
  { id: "ogrodzenie", stage: "dzialka", name: "Ogrodzenie z podmurówką, furtka, skrzynka i domofon", unit: "mb", price: 420, qty: (b) => b.plotPerimeter ?? 100 },
  { id: "brama", stage: "dzialka", name: "Brama wjazdowa z automatem", unit: "szt", price: 14000, qty: () => 1 },
  { id: "podjazd", stage: "dzialka", name: "Podjazd, dojście i opaska z kostki", unit: "m²", price: 230, qty: (b) => b.pavedArea ?? 45 + (b.garageArea ? 25 : 0) },
  { id: "ogrod", stage: "dzialka", name: "Niwelacja terenu, trawnik, nasadzenia, nawadnianie", unit: "m²", price: 38, qty: (b) => Math.max(150, (b.plotArea ?? 800) - b.footprintArea - (b.terraceArea ?? 0) - 70) },
  { id: "odbiory", stage: "dzialka", name: "Inwentaryzacja geodezyjna, odbiory, świadectwo energetyczne", unit: "kpl", price: 6000, qty: () => 1 },
  { id: "przeprowadzka", stage: "dzialka", name: "Sprzątanie po budowie i przeprowadzka", unit: "kpl", price: 7000, qty: () => 1 },
];

const STAGE_ORDER: Stage[] = ["przygotowanie", "sso", "ssz", "instalacje", "deweloperski", "pod_klucz", "wyposazenie", "dzialka", "inne"];

function stageIncluded(stage: Stage, b: Building): boolean {
  if (stage === "deweloperski") return b.finish !== "ssz";
  if (stage === "pod_klucz") return b.finish === "pod_klucz" || b.finish === "do_zamieszkania";
  if (stage === "wyposazenie" || stage === "dzialka") return b.finish === "do_zamieszkania";
  return true;
}

/** VAT: 8% dla domu do 300 m² p.u. (mieszkania do 150 m²), nadwyżka 23% – proporcjonalnie. */
export function vatRate(b: Building): number {
  const limit = b.type === "jednorodzinny" ? 300 : Infinity;
  if (b.usableArea <= limit) return 0.08;
  const share = limit / b.usableArea;
  return round(0.08 * share + 0.23 * (1 - share), 4);
}

export function computeCosts(b: Building, overrides: Record<string, number> = {}, designLoadKW = 8, disabled: string[] = []): CostResult {
  const doorArea = b.doors.count * DOOR_AREA;
  const src = HEAT_SOURCES[b.heatSource];
  const ctx: Ctx = {
    doorArea,
    wallNet: Math.max(0, b.walls.area - b.windows.area - doorArea),
    hasChimney: src.needsChimney,
    heatSourceCost: sourceInvestment(src, designLoadKW),
  };

  const items: CostItem[] = ITEMS.filter((d) => stageIncluded(d.stage, b)).map((d) => {
    const def = d.id === "zrodlo" ? round(ctx.heatSourceCost, 0) : round(d.price * b.regionalFactor, 2);
    const unitPrice = overrides[d.id] ?? def;
    const quantity = round(d.qty(b, ctx), 2);
    const value = round(quantity * unitPrice, 0);
    const enabled = !disabled.includes(d.id);
    return { id: d.id, stage: d.stage, name: d.id === "zrodlo" ? `Źródło ciepła: ${src.name}` : d.name, unit: d.unit, quantity, unitPrice, defaultUnitPrice: def, value, enabled, net: enabled ? value : 0 };
  }).filter((i) => i.quantity > 0);

  const subtotal = items.reduce((s, i) => s + i.net, 0);
  const reserve = round(subtotal * RESERVE_RATE, 0);
  const net = subtotal + reserve;
  const rate = vatRate(b);
  const vat = round(net * rate, 0);
  const gross = net + vat;

  const byStage = STAGE_ORDER.map((stage) => ({
    stage, label: STAGE_LABELS[stage],
    net: stage === "inne" ? reserve : items.filter((i) => i.stage === stage).reduce((s, i) => s + i.net, 0),
  })).filter((s) => s.net > 0);

  return { items, byStage, net, reserve, vatRate: rate, vat, gross, perM2Gross: round(gross / b.usableArea, 0) };
}
