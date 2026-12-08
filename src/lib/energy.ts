/**
 * Uproszczona metoda miesięczna (wg idei PN-EN ISO 13790 / metodologii
 * świadectw charakterystyki energetycznej). Wynik ma charakter szacunkowy.
 */
import { Building, DOOR_AREA, HeatSourceId, Layer, Partition, round } from "./model";
import {
  CLIMATE, DAYS_IN_MONTH, ECONOMICS, ELECTRICITY_PRICE, ELECTRICITY_WI,
  EP_MAX_WT2021, HEAT_SOURCES, HeatSource, PV, SOLAR_VERTICAL,
} from "./reference";

const THETA_INT = 20; // temperatura wewnętrzna [°C]
const Q_INT = 5.0; // zyski wewnętrzne [W/m²] (budynek mieszkalny)
const THERMAL_CAPACITY = 165_000; // J/(m²K) – budynek o średniej masie
const THERMAL_BRIDGE_DU = 0.05; // dodatek na mostki cieplne [W/(m²K)]
const DHW_LITRES = 40; // l/(os·doba), 55°C
const FRAME_FACTOR = 0.7;
const SHADING = 0.9;

export type Surface = "wall" | "roof" | "floor";
const RS: Record<Surface, [number, number]> = { wall: [0.13, 0.04], roof: [0.1, 0.04], floor: [0.17, 0] };

/** U z warstw: U = 1 / (Rsi + Σ d/λ + Rse). */
export function uFromLayers(layers: Layer[], surface: Surface): number {
  const [rsi, rse] = RS[surface];
  const r = layers.reduce((s, l) => s + (l.lambda > 0 ? l.thicknessM / l.lambda : 0), 0);
  return round(1 / (rsi + r + rse), 3);
}

export function effectiveU(p: Partition, surface: Surface): number {
  return p.layers && p.layers.length > 0 ? uFromLayers(p.layers, surface) : p.U;
}

export interface HeatLossItem { name: string; area: number; U: number; H: number }

export interface EnergyResult {
  items: HeatLossItem[];
  Htr: number; // W/K
  Hve: number; // W/K
  designLoadKW: number;
  monthly: { month: number; loss: number; gain: number; eta: number; demand: number }[];
  QhNd: number; // zapotrzebowanie na ciepło użytkowe do ogrzewania [kWh/rok]
  QwNd: number; // c.w.u. [kWh/rok]
  EU: number; // kWh/(m²·rok)
  sources: SourceResult[];
  epMax: number;
}

export interface SourceResult {
  id: HeatSourceId;
  name: string;
  finalEnergy: number; // EK·Af [kWh/rok]
  auxEnergy: number; // kWh/rok
  pvUsed: number; // energia z PV zaliczona na pokrycie potrzeb budynku [kWh/rok]
  EK: number;
  EP: number;
  meetsWT2021: boolean;
  annualCost: number; // PLN/rok brutto (energia + opłaty stałe + serwis)
  energyCost: number;
  investment: number; // PLN netto
  lcc: number; // koszt cyklu życia (NPV kosztów) [PLN]
}

export function computeEnergy(b: Building, priceOverrides: Partial<Record<HeatSourceId, number>> = {}): EnergyResult {
  const climate = CLIMATE[b.zone];
  const Af = b.heatedArea || b.usableArea;

  const doorArea = b.doors.count * DOOR_AREA;
  const wallNet = Math.max(0, b.walls.area - b.windows.area - doorArea);
  const items: HeatLossItem[] = [
    { name: "Ściany zewnętrzne", area: wallNet, U: effectiveU(b.walls, "wall"), H: 0 },
    { name: "Dach / stropodach", area: b.roof.area, U: effectiveU(b.roof, "roof"), H: 0 },
    // podłoga na gruncie – uproszczony współczynnik redukcyjny 0.6 dla gruntu
    { name: "Podłoga na gruncie", area: b.floor.area, U: effectiveU(b.floor, "floor"), H: 0 },
    { name: "Okna", area: b.windows.area, U: b.windows.U, H: 0 },
    { name: "Drzwi zewnętrzne", area: doorArea, U: b.doors.U, H: 0 },
  ];
  for (const it of items) {
    const groundFactor = it.name.startsWith("Podłoga") ? 0.6 : 1;
    it.H = round(it.area * (it.U + (it.name.startsWith("Okna") || it.name.startsWith("Drzwi") ? 0 : THERMAL_BRIDGE_DU)) * groundFactor, 2);
  }
  const Htr = items.reduce((s, i) => s + i.H, 0);

  // wentylacja: 0.5 wymiany/h higieniczne, + infiltracja 0.15/h przy mechanicznej
  const V = b.heatedVolume;
  const Hve = b.ventilation === "mechaniczna"
    ? 0.34 * V * (0.5 * (1 - clamp(b.heatRecovery, 0, 0.95)) + 0.15)
    : 0.34 * V * 0.6;

  const H = Htr + Hve;
  const tau = (THERMAL_CAPACITY * Af) / 3600 / H; // stała czasowa [h]
  const a = 1 + tau / 15;
  const solarAperture = b.windows.area * b.windows.g * FRAME_FACTOR * SHADING;

  const monthly = climate.monthlyTemp.map((te, m) => {
    const hours = DAYS_IN_MONTH[m] * 24;
    const loss = Math.max(0, (H * (THETA_INT - te) * hours) / 1000);
    const gain = (Q_INT * Af * hours) / 1000 + solarAperture * SOLAR_VERTICAL[m];
    const gamma = loss > 0 ? gain / loss : Infinity;
    const eta = !isFinite(gamma) ? 0 : gamma === 1 ? a / (a + 1) : (1 - gamma ** a) / (1 - gamma ** (a + 1));
    const demand = Math.max(0, loss - eta * gain);
    return { month: m + 1, loss: round(loss, 0), gain: round(gain, 0), eta: round(eta, 3), demand: round(demand, 0) };
  });
  const QhNd = monthly.reduce((s, x) => s + x.demand, 0);
  const QwNd = (DHW_LITRES / 1000) * b.occupants * 1.163 * 45 * 365;

  const designLoadKW = round((H * (THETA_INT - climate.designTemp)) / 1000, 1);
  const epMax = EP_MAX_WT2021[b.type];

  const sources = Object.values(HEAT_SOURCES).map((src) =>
    evaluateSource(src, b, Af, QhNd, QwNd, designLoadKW, epMax, priceOverrides[src.id]),
  );

  return {
    items, Htr: round(Htr, 1), Hve: round(Hve, 1), designLoadKW, monthly,
    QhNd: round(QhNd, 0), QwNd: round(QwNd, 0), EU: round((QhNd + QwNd) / Af, 1), sources, epMax,
  };
}

function evaluateSource(
  src: HeatSource, b: Building, Af: number, QhNd: number, QwNd: number,
  designLoadKW: number, epMax: number, priceOverride?: number,
): SourceResult {
  // sprawność przesyłu, regulacji i akumulacji
  const etaDist = src.hydronic ? 0.93 : 0.97;
  const etaDhwDist = 0.85;
  const finalEnergy = QhNd / (src.effHeating * etaDist) + QwNd / (src.effDhw * etaDhwDist);
  const auxEnergy = Af * ((src.hydronic ? 1.5 : 0) + (b.ventilation === "mechaniczna" ? 2.5 : 0));
  const isElectric = src.carrier === "energia elektryczna";
  const electricDemand = auxEnergy + (isElectric ? finalEnergy : 0);
  const pvProduction = (b.pvKWp || 0) * PV.yieldPerKWp;
  // rozbieżność sezonowa: w bilansie EP zaliczamy połowę energii z PV, która pokrywa potrzeby budynku
  const pvUsed = 0.5 * Math.min(pvProduction, electricDemand);

  const EK = (finalEnergy + auxEnergy) / Af;
  const EP = (finalEnergy * src.wi + auxEnergy * ELECTRICITY_WI - pvUsed * ELECTRICITY_WI) / Af;

  const price = priceOverride ?? src.pricePerKWh;
  const elPrice = isElectric ? price : ELECTRICITY_PRICE;
  const selfUsed = Math.min(pvProduction * PV.selfConsumption, electricDemand);
  const pvSavings = selfUsed * elPrice + (pvProduction - selfUsed) * PV.exportValue;
  const energyCost = (isElectric ? 0 : finalEnergy * price) + electricDemand * elPrice - pvSavings;
  const annualCost = energyCost + src.fixedPerYear + src.servicePerYear;
  const investment = sourceInvestment(src, designLoadKW);
  const lcc = lifeCycleCost(investment * 1.08, annualCost, src.lifetimeYears);

  return {
    id: src.id, name: src.name,
    finalEnergy: round(finalEnergy, 0), auxEnergy: round(auxEnergy, 0), pvUsed: round(pvUsed, 0),
    EK: round(EK, 1), EP: round(EP, 1), meetsWT2021: EP <= epMax,
    annualCost: round(annualCost, 0), energyCost: round(energyCost, 0),
    investment: round(investment, 0), lcc: round(lcc, 0),
  };
}

/** Koszt źródła skalowany mocą: cena katalogowa dotyczy ok. 8 kW. */
export function sourceInvestment(src: HeatSource, designLoadKW: number): number {
  const scale = Math.max(0.8, Math.pow(Math.max(designLoadKW, 3) / 8, 0.6));
  return src.investment * scale + src.connection;
}

/**
 * Koszt cyklu życia: nakład + zdyskontowane koszty roczne z eskalacją cen
 * i odtworzeniem źródła po upływie jego żywotności w okresie analizy.
 */
export function lifeCycleCost(investment: number, annualCost: number, lifetime: number, e = ECONOMICS): number {
  let npv = investment;
  for (let t = 1; t <= e.years; t++) {
    const cost = annualCost * (1 + e.energyEscalation) ** (t - 1);
    npv += cost / (1 + e.discountRate) ** t;
    if (t % lifetime === 0 && t < e.years) npv += investment / (1 + e.discountRate) ** t;
  }
  // wartość rezydualna urządzenia na koniec okresu
  const remaining = (lifetime - (e.years % lifetime)) % lifetime;
  npv -= (investment * (remaining / lifetime)) / (1 + e.discountRate) ** e.years;
  return npv;
}

function clamp(x: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, x));
}
