import type { Extraction } from "./extraction-schema";
import { Building, ClimateZone, deriveMissing } from "./model";

/** Nakłada dane z PDF na budynek bazowy; pola, których brak, są wyliczane lub zostają domyślne. */
export function applyExtraction(base: Building, x: Extraction): { building: Building; filled: string[] } {
  const b = structuredClone(base);
  const filled: string[] = [];
  const set = <K extends keyof Building>(key: K, val: Building[K] | undefined, label: string) => {
    if (val !== undefined && val !== null && (typeof val !== "number" || val > 0)) {
      b[key] = val;
      filled.push(label);
    }
  };

  // pola geometryczne zerujemy, aby brakujące zostały wyliczone z danych z PDF zamiast z przykładu
  if (x.footprintArea || x.usableArea) {
    b.perimeter = 0; b.heatedVolume = 0; b.walls.area = 0; b.roof.area = 0; b.floor.area = 0; b.heatedArea = 0;
  }

  set("name", x.name, "nazwa");
  set("type", x.type, "typ budynku");
  set("location", x.location, "lokalizacja");
  set("zone", (x.zone && x.zone >= 1 && x.zone <= 5 ? x.zone : undefined) as ClimateZone | undefined, "strefa klimatyczna");
  set("usableArea", x.usableArea, "powierzchnia użytkowa");
  set("heatedArea", x.heatedArea, "powierzchnia ogrzewana");
  set("footprintArea", x.footprintArea, "powierzchnia zabudowy");
  set("perimeter", x.perimeter, "obwód");
  set("storeys", x.storeys, "kondygnacje");
  set("storeyHeight", x.storeyHeight, "wysokość kondygnacji");
  set("heatedVolume", x.heatedVolume, "kubatura");
  set("roofType", x.roofType, "rodzaj dachu");
  set("ventilation", x.ventilation, "wentylacja");
  set("heatSource", x.heatSource, "źródło ciepła");
  if (x.pvKWp !== undefined) { b.pvKWp = x.pvKWp; filled.push("fotowoltaika"); }

  if (x.roofArea) { b.roof.area = x.roofArea; filled.push("powierzchnia dachu"); }
  if (x.wallArea) { b.walls.area = x.wallArea; filled.push("powierzchnia ścian"); }
  if (x.wallU) { b.walls.U = x.wallU; filled.push("U ścian"); }
  if (x.roofU) { b.roof.U = x.roofU; filled.push("U dachu"); }
  if (x.floorU) { b.floor.U = x.floorU; filled.push("U podłogi"); }
  if (x.windowArea) { b.windows.area = x.windowArea; filled.push("powierzchnia okien"); }
  if (x.windowU) { b.windows.U = x.windowU; filled.push("U okien"); }
  if (x.doorCount) { b.doors.count = x.doorCount; filled.push("drzwi zewnętrzne"); }
  if (x.wallLayers?.length) { b.walls.layers = x.wallLayers; filled.push("warstwy ściany"); }

  return { building: deriveMissing(b), filled };
}
