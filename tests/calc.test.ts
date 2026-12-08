import { describe, expect, it } from "vitest";
import { exampleBuilding, deriveMissing } from "@/lib/model";
import { computeEnergy, uFromLayers, lifeCycleCost } from "@/lib/energy";
import { computeCosts, vatRate } from "@/lib/costs";

describe("U z warstw", () => {
  it("liczy U ściany (silikat 24 cm + 20 cm EPS 0,031)", () => {
    const U = uFromLayers([
      { name: "tynk", thicknessM: 0.015, lambda: 0.82 },
      { name: "silikat", thicknessM: 0.24, lambda: 0.56 },
      { name: "EPS", thicknessM: 0.2, lambda: 0.031 },
    ], "wall");
    expect(U).toBeGreaterThan(0.13);
    expect(U).toBeLessThan(0.15);
  });
  it("jest bezstanowy – kolejne wywołania dają ten sam wynik (błąd starego Calculator.cs)", () => {
    const layers = [{ name: "EPS", thicknessM: 0.2, lambda: 0.04 }];
    expect(uFromLayers(layers, "wall")).toBe(uFromLayers(layers, "wall"));
  });
});

describe("energia – dom przykładowy", () => {
  const r = computeEnergy(exampleBuilding());
  it("EU w realistycznym zakresie dla domu WT2021", () => {
    expect(r.EU).toBeGreaterThan(25);
    expect(r.EU).toBeLessThan(90);
  });
  it("brak zapotrzebowania latem", () => {
    expect(r.monthly[6].demand).toBe(0);
  });
  it("moc projektowa 3–10 kW", () => {
    expect(r.designLoadKW).toBeGreaterThan(3);
    expect(r.designLoadKW).toBeLessThan(10);
  });
  it("pompa ciepła spełnia WT2021, ogrzewanie elektryczne nie", () => {
    const pc = r.sources.find((s) => s.id === "pc_powietrze")!;
    const el = r.sources.find((s) => s.id === "elektryczne")!;
    expect(pc.meetsWT2021).toBe(true);
    expect(el.meetsWT2021).toBe(false);
    expect(pc.annualCost).toBeLessThan(el.annualCost);
  });
  it("gorsza izolacja = większe zapotrzebowanie", () => {
    const b = exampleBuilding();
    b.walls.U = 0.5;
    expect(computeEnergy(b).EU).toBeGreaterThan(r.EU);
  });
});

describe("LCC", () => {
  it("bez kosztów rocznych równa się nakładowi pomniejszonemu o wartość rezydualną", () => {
    expect(lifeCycleCost(1000, 0, 20)).toBeCloseTo(1000, 5);
  });
});

describe("kosztorys", () => {
  it("koszt m² stanu deweloperskiego w realistycznym zakresie (2026)", () => {
    const c = computeCosts(exampleBuilding());
    expect(c.perM2Gross).toBeGreaterThan(4000);
    expect(c.perM2Gross).toBeLessThan(8000);
  });
  it("pod klucz droższy niż deweloperski, a ten niż SSZ", () => {
    const b = exampleBuilding();
    const dew = computeCosts(b).gross;
    const klucz = computeCosts({ ...b, finish: "pod_klucz" }).gross;
    const ssz = computeCosts({ ...b, finish: "ssz" }).gross;
    expect(klucz).toBeGreaterThan(dew);
    expect(dew).toBeGreaterThan(ssz);
  });
  it("nadpisanie ceny działa", () => {
    const base = computeCosts(exampleBuilding());
    const over = computeCosts(exampleBuilding(), { okna: 3000 });
    expect(over.net).toBeGreaterThan(base.net);
  });
  it("VAT 8% do 300 m², mieszany powyżej", () => {
    expect(vatRate(exampleBuilding())).toBe(0.08);
    expect(vatRate({ ...exampleBuilding(), usableArea: 400 })).toBeGreaterThan(0.08);
  });
});

describe("uzupełnianie danych", () => {
  it("wylicza brakujące pola z powierzchni zabudowy", () => {
    const b = deriveMissing({ ...exampleBuilding(), perimeter: 0, heatedVolume: 0, walls: { area: 0, U: 0.2 }, roof: { area: 0, U: 0.15 } });
    expect(b.perimeter).toBeGreaterThan(30);
    expect(b.walls.area).toBeGreaterThan(100);
    expect(b.roof.area).toBeGreaterThan(100);
  });
});
