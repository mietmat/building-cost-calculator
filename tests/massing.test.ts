import { describe, expect, it } from "vitest";
import { exampleBuilding } from "@/lib/model";
import { Massing, SHAPES, STOREY_MODES, applyLayout, computeLayout, defaultMassing, insideFootprint, shapePreset } from "@/lib/massing";

const base = defaultMassing(exampleBuilding());

const overlap = (a: { x0: number; z0: number; x1: number; z1: number }, b: typeof a) =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.01 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.01;

describe("bryła i układ pomieszczeń", () => {
  for (const shape of SHAPES) {
    for (const mode of STOREY_MODES) {
      const m: Massing = { ...shapePreset(base, shape.id), storeyMode: mode.id };
      const l = computeLayout(m);
      it(`${shape.label} / ${mode.label}: pomieszczenia nie nachodzą na siebie i mieszczą się w obrysie`, () => {
        for (const f of l.floors) {
          for (const r of f.rooms) {
            expect(r.x1 - r.x0).toBeGreaterThan(0.3);
            expect(r.z1 - r.z0).toBeGreaterThan(0.3);
            expect(insideFootprint(l.wings, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2)).toBe(true);
          }
          for (let i = 0; i < f.rooms.length; i++)
            for (let j = i + 1; j < f.rooms.length; j++)
              expect(overlap(f.rooms[i], f.rooms[j]), `${f.rooms[i].name} / ${f.rooms[j].name}`).toBe(false);
        }
      });
      it(`${shape.label} / ${mode.label}: powierzchnia użytkowa w rozsądnym stosunku do zabudowy`, () => {
        const ratio = l.metrics.usable / (l.metrics.footprint * l.floors.length);
        expect(ratio).toBeGreaterThan(mode.id === "poddasze" ? 0.55 : 0.7);
        expect(ratio).toBeLessThan(0.95);
      });
      it(`${shape.label} / ${mode.label}: są sypialnie, łazienka i salon`, () => {
        const names = l.floors.flatMap((f) => f.rooms.map((r) => r.name));
        expect(names).toContain("Salon");
        expect(names).toContain("Sypialnia główna");
        expect(names.some((n) => n.startsWith("Łazienka"))).toBe(true);
      });
    }
  }

  it("schody są w tym samym miejscu na obu kondygnacjach", () => {
    const l = computeLayout({ ...shapePreset(base, "L"), storeyMode: "pietrowy" });
    const [a, b] = l.floors.map((f) => f.rooms.find((r) => r.name === "Schody")!);
    expect(a).toBeDefined();
    expect([a.x0, a.z0, a.x1, a.z1]).toEqual([b.x0, b.z0, b.x1, b.z1]);
  });

  it("poddasze ma mniejszą powierzchnię użytkową niż piętro (skosy)", () => {
    const pod = computeLayout({ ...base, storeyMode: "poddasze" });
    const pie = computeLayout({ ...base, storeyMode: "pietrowy" });
    const sum = (l: typeof pod) => l.floors[1].rooms.reduce((a, r) => a + r.counted, 0);
    expect(sum(pod)).toBeLessThan(sum(pie) * 0.9);
  });

  it("obwód bryły L liczony bez wspólnej krawędzi skrzydeł", () => {
    const l = computeLayout({ ...base, shape: "L", width: 16, depth: 15, barDepth: 9, wingWidth: 8 });
    expect(l.metrics.perimeter).toBeCloseTo(2 * (16 + 15), 5);
    expect(l.metrics.footprint).toBeCloseTo(16 * 9 + 8 * 6, 5);
  });

  it("okna pokoi mają co najmniej 1/8 powierzchni podłogi", () => {
    const l = computeLayout({ ...base, storeyMode: "parterowy" });
    for (const r of l.floors[0].rooms.filter((x) => x.habitable && x.exterior.length)) {
      const w = r.windows.reduce((a, x) => a + x.width * x.height, 0);
      expect(w, r.name).toBeGreaterThanOrEqual(r.area / 8 - 0.01);
    }
  });

  it("przepisuje geometrię do danych budynku", () => {
    const l = computeLayout(base);
    const b = applyLayout(exampleBuilding(), l);
    expect(b.footprintArea).toBe(l.metrics.footprint);
    expect(b.usableArea).toBe(l.metrics.usable);
    expect(b.windows.area).toBeGreaterThan(10);
  });
});
