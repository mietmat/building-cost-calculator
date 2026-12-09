import { describe, expect, it } from "vitest";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { Brief, briefSchema, emptyBrief, proposeMassing, roomRequirement } from "@/lib/brief";
import { computeLayout } from "@/lib/massing";

const brief = (fn: (b: Brief) => void = () => {}) => {
  const b = emptyBrief();
  fn(b);
  return b;
};

describe("wymagania z mebli", () => {
  it("fortepian powiększa minimalny salon", () => {
    const b = brief();
    const salon = b.rooms.find((r) => r.type === "salon")!;
    const before = roomRequirement(salon).minArea;
    salon.furniture.push("fortepian");
    expect(roomRequirement(salon).minArea).toBeGreaterThan(before + 3);
  });
  it("sypialnia z łóżkiem 160 ma min. ok. 12–17 m²", () => {
    const s = brief().rooms.find((r) => r.type === "sypialnia_glowna")!;
    const r = roomRequirement(s);
    expect(r.minArea).toBeGreaterThanOrEqual(12);
    expect(r.minArea).toBeLessThan(17);
    expect(r.minWidth).toBeGreaterThanOrEqual(2.6);
  });
  it("mebel spoza katalogu jest liczony", () => {
    const b = brief();
    const room = b.rooms.find((r) => r.type === "salon")!;
    const before = roomRequirement(room).minArea;
    room.customFurniture.push({ name: "Stół bilardowy", width: 2.5, depth: 1.4, clearance: 1.5 });
    expect(roomRequirement(room).minArea).toBeGreaterThan(before);
  });
});

describe("propozycja bryły", () => {
  const roomsFit = (b: Brief) => {
    const { massing } = proposeMassing(b);
    const l = computeLayout(massing);
    const names = l.floors.flatMap((f) => f.rooms.map((r) => r.name));
    for (const r of b.rooms) expect(names, r.name).toContain(r.name);
    return { massing, l };
  };

  it("rodzina 2+2: wszystkie pomieszczenia z briefu są w układzie i mają wymaganą powierzchnię", () => {
    const b = brief();
    const { massing, l } = roomsFit(b);
    for (const f of l.floors) for (const r of f.rooms) {
      const req = massing.program?.find((p) => p.name === r.name);
      if (req) expect(r.counted, r.name).toBeGreaterThanOrEqual(req.minArea - 0.3);
    }
  });

  it("plan miejscowy z 1 kondygnacją wymusza dom parterowy", () => {
    const b = brief((x) => { x.rules.maxStoreys = 1; x.preferences.storeys = "dowolnie"; });
    expect(proposeMassing(b).massing.storeyMode).toBe("parterowy");
  });

  it("osoba o ograniczonej sprawności → parter", () => {
    const b = brief((x) => { x.household.reducedMobility = true; });
    expect(proposeMassing(b).massing.storeyMode).toBe("parterowy");
  });

  it("dach i kąt z planu miejscowego są zachowane", () => {
    const b = brief((x) => { x.rules.roofType = "czterospadowy"; x.rules.minPitch = 25; x.rules.maxPitch = 30; x.preferences.storeys = "pietrowy"; });
    const m = proposeMassing(b).massing;
    expect(m.roofType).toBe("czterospadowy");
    expect(m.roofPitch).toBeGreaterThanOrEqual(25);
    expect(m.roofPitch).toBeLessThanOrEqual(30);
  });

  it("limit wysokości obniża kąt dachu", () => {
    const free = proposeMassing(brief((x) => { x.preferences.storeys = "poddasze"; }));
    const limited = proposeMassing(brief((x) => { x.preferences.storeys = "poddasze"; x.rules.maxRidgeHeight = 8; x.rules.minPitch = 25; }));
    expect(limited.massing.roofPitch).toBeLessThan(free.massing.roofPitch);
  });

  it("widok na zachód obraca stronę ogrodową na zachód, garaż i duże okna", () => {
    const b = brief((x) => { x.plot.viewSide = "W"; x.preferences.garage = 2; x.preferences.bigWindows = true; });
    const { massing, l } = roomsFit(b);
    expect(massing.gardenFacing).toBe("W");
    expect(l.metrics.garageArea).toBeGreaterThan(30);
    const salon = l.floors[0].rooms.find((r) => r.name === "Salon")!;
    expect(salon.windows.some((w) => w.height >= 2.4)).toBe(true);
  });

  it("za mała działka daje ostrzeżenie", () => {
    const b = brief((x) => { x.plot.width = 14; x.plot.depth = 20; x.preferences.storeys = "parterowy"; });
    expect(proposeMassing(b).reasons.some((r) => r.startsWith("Uwaga"))).toBe(true);
  });
});

describe("schemat odpowiedzi modelu", () => {
  it("da się zamienić na format structured outputs", () => {
    expect(() => betaZodOutputFormat(briefSchema)).not.toThrow();
    expect(briefSchema.safeParse(emptyBrief()).success).toBe(true);
  });
});
