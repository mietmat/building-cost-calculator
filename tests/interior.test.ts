import { describe, expect, it } from "vitest";
import { planInterior } from "@/lib/interior";
import { computeLayout, defaultMassing, shapePreset, SHAPES, STOREY_MODES } from "@/lib/massing";
import { exampleBuilding } from "@/lib/model";

const base = defaultMassing(exampleBuilding());

describe("wnętrza na rzutach", () => {
  for (const s of SHAPES) for (const mode of STOREY_MODES) {
    it(`${s.id} ${mode.id}: drzwi do pokoi, meble w obrębie pomieszczeń i bez kolizji`, () => {
      const l = computeLayout({ ...shapePreset(base, s.id), storeyMode: mode.id, fireplace: true, terrace: { depth: 3.5, covered: true } });
      for (const fl of l.floors) {
        const inter = planInterior(fl, l.massing);
        // pokoje mieszkalne zamknięte (nie strefa dzienna) mają drzwi
        for (const r of fl.rooms.filter((r) => r.kind === "nocna" && !inter.open.has(r.id))) {
          expect(inter.doors.some((d) => d.room === r.id), `${fl.name}: ${r.name} bez drzwi`).toBe(true);
        }
        for (const it of inter.items) {
          const room = fl.rooms.find((r) => it.x0 >= r.x0 - 0.01 && it.x1 <= r.x1 + 0.01 && it.z0 >= r.z0 - 0.01 && it.z1 <= r.z1 + 0.01);
          expect(room, `${it.name} poza pomieszczeniem`).toBeDefined();
        }
        const solid = inter.items.filter((i) => i.kind !== "chair");
        for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
          const [a, b] = [solid[i], solid[j]];
          const hit = a.x0 < b.x1 - 0.01 && a.x1 > b.x0 + 0.01 && a.z0 < b.z1 - 0.01 && a.z1 > b.z0 + 0.01;
          expect(hit, `${a.name} nachodzi na ${b.name}`).toBe(false);
        }
      }
      // salon z kominkiem, ściany otwartej strefy dziennej usunięte
      const g = planInterior(l.floors[0], l.massing);
      expect(g.items.some((i) => i.name === "Kominek")).toBe(true);
      expect(g.open.size).toBeGreaterThanOrEqual(2);
    });
  }

  it("taras przy salonie od strony ogrodu, poza bryłą", () => {
    for (const s of SHAPES) {
      const l = computeLayout({ ...shapePreset(base, s.id), terrace: { depth: 3.5, covered: false } });
      expect(l.terrace, s.id).not.toBeNull();
      const t = l.terrace!;
      for (const w of l.wings) {
        const hit = t.x0 < w.x1 - 0.01 && t.x1 > w.x0 + 0.01 && t.z0 < w.z1 - 0.01 && t.z1 > w.z0 + 0.01;
        expect(hit, `${s.id}: taras w skrzydle`).toBe(false);
      }
      expect(l.metrics.terraceArea).toBeGreaterThan(8);
    }
  });
});

import { emptyBrief as eb, proposeMassing as pm } from "@/lib/brief";
import { computeLayout as cl } from "@/lib/massing";
it("styl górski: poddasze, stromy dach dwuspadowy, szeroki okap", () => {
  const b = eb();
  b.preferences.style = "gorski";
  const { massing } = pm(b);
  expect(massing.style).toBe("gorski");
  expect(massing.storeyMode).toBe("poddasze");
  expect(massing.roofType).toBe("dwuspadowy");
  expect(massing.roofPitch).toBeGreaterThanOrEqual(42);
  expect(cl(massing).floors.some((f) => f.attic)).toBe(true);
});
