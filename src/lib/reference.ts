/**
 * Dane referencyjne. Wartości są orientacyjne (stan na 2026 r.) i każdą można
 * nadpisać w aplikacji. Przed użyciem do celów formalnych należy je zweryfikować.
 */
import type { ClimateZone, HeatSourceId } from "./model";

export interface ClimateData {
  name: string;
  station: string;
  designTemp: number; // projektowa temperatura zewnętrzna wg PN-EN 12831
  monthlyTemp: number[]; // średnie miesięczne temperatury [°C], sty–gru
}

/** Strefy klimatyczne Polski – reprezentatywne stacje (uśrednione dane wieloletnie). */
export const CLIMATE: Record<ClimateZone, ClimateData> = {
  1: { name: "Strefa I", station: "Szczecin", designTemp: -16, monthlyTemp: [-0.4, 0.4, 3.6, 8.2, 13.2, 16.5, 18.6, 18.2, 14.0, 9.1, 4.3, 1.0] },
  2: { name: "Strefa II", station: "Poznań / Warszawa", designTemp: -18, monthlyTemp: [-1.0, 0.1, 3.6, 8.6, 13.9, 17.1, 19.4, 18.8, 14.2, 9.0, 3.9, 0.3] },
  3: { name: "Strefa III", station: "Kraków / Kielce", designTemp: -20, monthlyTemp: [-2.0, -0.9, 2.9, 8.2, 13.3, 16.4, 18.4, 17.8, 13.3, 8.3, 3.3, -0.8] },
  4: { name: "Strefa IV", station: "Białystok", designTemp: -22, monthlyTemp: [-3.5, -2.6, 1.4, 7.4, 13.0, 16.0, 18.0, 17.3, 12.6, 7.3, 2.1, -1.9] },
  5: { name: "Strefa V", station: "Zakopane / Suwałki", designTemp: -24, monthlyTemp: [-4.6, -3.8, -0.6, 4.3, 9.4, 12.6, 14.5, 14.1, 10.3, 6.0, 1.1, -3.0] },
};

/** Średnie miesięczne nasłonecznienie płaszczyzny pionowej (uśrednione dla orientacji) [kWh/m²]. */
export const SOLAR_VERTICAL = [15, 25, 45, 60, 75, 75, 78, 70, 50, 32, 16, 11];

export const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Maksymalne EP wg WT 2021 [kWh/(m²·rok)] – ogrzewanie, wentylacja i c.w.u. */
export const EP_MAX_WT2021 = { jednorodzinny: 70, wielorodzinny: 65 } as const;

/** Maksymalne U wg WT 2021 [W/(m²K)]. */
export const U_MAX_WT2021 = { walls: 0.2, roof: 0.15, floor: 0.3, windows: 0.9, doors: 1.3 } as const;

export interface HeatSource {
  id: HeatSourceId;
  name: string;
  carrier: string;
  /** Sprawność wytwarzania lub SCOP dla ogrzewania. */
  effHeating: number;
  /** Sprawność wytwarzania lub SCOP dla ciepłej wody. */
  effDhw: number;
  /** Współczynnik nakładu nieodnawialnej energii pierwotnej nośnika. */
  wi: number;
  /** Cena energii końcowej [PLN brutto / kWh]. */
  pricePerKWh: number;
  /** Stałe opłaty roczne (abonament, opłaty przesyłowe stałe, moc zamówiona) [PLN]. */
  fixedPerYear: number;
  /** Koszt urządzenia z montażem (bez instalacji wewnętrznej) [PLN netto]. */
  investment: number;
  /** Przyłącze / dodatkowe elementy (komin, magazyn paliwa, odwierty) [PLN netto]. */
  connection: number;
  /** Roczny koszt serwisu [PLN]. */
  servicePerYear: number;
  lifetimeYears: number;
  needsChimney: boolean;
  /** Czy źródło zasila wodną instalację grzewczą (np. podłogówkę). */
  hydronic: boolean;
}

export const HEAT_SOURCES: Record<HeatSourceId, HeatSource> = {
  pc_powietrze: {
    id: "pc_powietrze", name: "Pompa ciepła powietrze–woda", carrier: "energia elektryczna",
    effHeating: 3.3, effDhw: 2.6, wi: 2.5, pricePerKWh: 1.0, fixedPerYear: 0,
    investment: 42000, connection: 0, servicePerYear: 400, lifetimeYears: 18, needsChimney: false, hydronic: true,
  },
  pc_grunt: {
    id: "pc_grunt", name: "Gruntowa pompa ciepła", carrier: "energia elektryczna",
    effHeating: 4.3, effDhw: 3.2, wi: 2.5, pricePerKWh: 1.0, fixedPerYear: 0,
    investment: 45000, connection: 30000, servicePerYear: 350, lifetimeYears: 22, needsChimney: false, hydronic: true,
  },
  gaz_kondensacyjny: {
    id: "gaz_kondensacyjny", name: "Kocioł gazowy kondensacyjny", carrier: "gaz ziemny",
    effHeating: 0.97, effDhw: 0.9, wi: 1.1, pricePerKWh: 0.32, fixedPerYear: 650,
    investment: 14000, connection: 7000, servicePerYear: 450, lifetimeYears: 18, needsChimney: true, hydronic: true,
  },
  pellet: {
    id: "pellet", name: "Kocioł na pellet", carrier: "biomasa",
    effHeating: 0.87, effDhw: 0.8, wi: 0.2, pricePerKWh: 0.33, fixedPerYear: 0,
    investment: 28000, connection: 4000, servicePerYear: 700, lifetimeYears: 18, needsChimney: true, hydronic: true,
  },
  elektryczne: {
    id: "elektryczne", name: "Ogrzewanie elektryczne bezpośrednie", carrier: "energia elektryczna",
    effHeating: 0.99, effDhw: 0.95, wi: 2.5, pricePerKWh: 1.0, fixedPerYear: 0,
    investment: 14000, connection: 0, servicePerYear: 0, lifetimeYears: 20, needsChimney: false, hydronic: false,
  },
  cieplo_systemowe: {
    id: "cieplo_systemowe", name: "Ciepło systemowe (węzeł)", carrier: "ciepło sieciowe",
    effHeating: 0.98, effDhw: 0.95, wi: 1.0, pricePerKWh: 0.45, fixedPerYear: 1100,
    investment: 12000, connection: 12000, servicePerYear: 200, lifetimeYears: 25, needsChimney: false, hydronic: true,
  },
};

export const ELECTRICITY_WI = 2.5;
export const ELECTRICITY_PRICE = 1.0;

/** Fotowoltaika: roczny uzysk, autokonsumpcja i wartość energii oddanej (net-billing). */
export const PV = { yieldPerKWp: 1000, selfConsumption: 0.35, exportValue: 0.45, pricePerKWp: 4500 };

/** Parametry analizy ekonomicznej. */
export const ECONOMICS = {
  years: 20,
  discountRate: 0.05,
  energyEscalation: 0.03,
};
