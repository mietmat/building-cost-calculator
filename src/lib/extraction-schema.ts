import { z } from "zod";

/** Pola, które Claude ma wyciągnąć z projektu budowlanego. Wszystkie opcjonalne. */
export const extractionSchema = z.object({
  name: z.string().optional().describe("Nazwa projektu / budynku"),
  type: z.enum(["jednorodzinny", "wielorodzinny"]).optional(),
  location: z.string().optional().describe("Miejscowość / adres inwestycji, jeśli podano"),
  zone: z.number().int().min(1).max(5).optional().describe("Strefa klimatyczna 1–5 (jeśli podana lub wynika z lokalizacji)"),
  usableArea: z.number().optional().describe("Powierzchnia użytkowa [m²]"),
  heatedArea: z.number().optional().describe("Powierzchnia ogrzewana [m²]"),
  footprintArea: z.number().optional().describe("Powierzchnia zabudowy [m²]"),
  perimeter: z.number().optional().describe("Obwód zewnętrzny budynku w rzucie [m]"),
  storeys: z.number().int().optional().describe("Liczba kondygnacji nadziemnych (łącznie z poddaszem użytkowym)"),
  storeyHeight: z.number().optional().describe("Wysokość kondygnacji brutto [m]"),
  heatedVolume: z.number().optional().describe("Kubatura ogrzewana [m³]"),
  roofType: z.enum(["dwuspadowy", "czterospadowy", "jednospadowy", "plaski"]).optional(),
  roofArea: z.number().optional().describe("Powierzchnia dachu (połaci) [m²]"),
  wallArea: z.number().optional().describe("Powierzchnia ścian zewnętrznych brutto [m²]"),
  wallU: z.number().optional().describe("U ścian zewnętrznych [W/m²K]"),
  roofU: z.number().optional().describe("U dachu/stropodachu [W/m²K]"),
  floorU: z.number().optional().describe("U podłogi na gruncie [W/m²K]"),
  windowArea: z.number().optional().describe("Łączna powierzchnia okien i drzwi balkonowych [m²]"),
  windowU: z.number().optional(),
  doorCount: z.number().int().optional().describe("Liczba drzwi zewnętrznych"),
  ventilation: z.enum(["grawitacyjna", "mechaniczna"]).optional(),
  heatSource: z.enum(["pc_powietrze", "pc_grunt", "gaz_kondensacyjny", "pellet", "elektryczne", "cieplo_systemowe"]).optional(),
  pvKWp: z.number().optional(),
  wallLayers: z.array(z.object({ name: z.string(), thicknessM: z.number(), lambda: z.number() })).optional()
    .describe("Warstwy ściany zewnętrznej od wewnątrz, z grubością w metrach i λ"),
  confidence: z.enum(["wysoka", "srednia", "niska"]),
  notes: z.array(z.string()).describe("Krótkie uwagi: skąd wzięto wartości, czego brakuje, co oszacowano"),
});

export type Extraction = z.infer<typeof extractionSchema>;
