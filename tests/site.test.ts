import { describe, expect, it } from "vitest";
import { emptyBrief, proposeMassing } from "@/lib/brief";
import { computeLayout } from "@/lib/massing";
import {
  Site, boundaryClearance, centroid, extentsAt, footprintOnSite, heightAt, parcelAlignment, parseUldk, parseWktRing, polygonArea, siteSlope, toLocal,
} from "@/lib/site";

const ULDK = `1
146510_8.0502.56/2|56/2|5-05-02|Warszawa (miasto)|powiat Warszawa|mazowieckie|SRID=2180;POLYGON((637529.8 486588.3,637558.3 486516.5,637577.0 486520.5,637552.6 486593.9,637529.8 486588.3))`;

/** Prostokątna działka 30 × 50 m obrócona o kąt a (stopnie), teren opadający na południe. */
function site(a = 0, slope = 0): Site {
  const r = (a * Math.PI) / 180;
  const pts: [number, number][] = [[-15, -25], [15, -25], [15, 25], [-15, 25]].map(([x, z]) => [x * Math.cos(r) - z * Math.sin(r), x * Math.sin(r) + z * Math.cos(r)]);
  const step = 2, x0 = -50, z0 = -50, n = 51;
  const h: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h.push(-(z0 + j * step) * slope);
  return {
    info: { id: "t", parcel: "1", region: "Test", commune: "Test", county: "", voivodeship: "" },
    center: [500000, 500000], polygon: pts, area: 1500,
    terrain: { x0, z0, step, nx: n, nz: n, h, h0: 200 },
  };
}

describe("działka z ewidencji", () => {
  it("parsuje odpowiedź ULDK i WKT", () => {
    const rows = parseUldk(ULDK, ["id", "parcel", "region", "commune", "county", "voivodeship", "geom_wkt"]);
    expect(rows).toHaveLength(1);
    expect(rows[0].parcel).toBe("56/2");
    const ring = parseWktRing(rows[0].geom_wkt);
    expect(ring).toHaveLength(4);
    expect(polygonArea(ring)).toBeGreaterThan(1000);
    const local = toLocal(ring, centroid(ring));
    // północ ma ujemne z
    const north = ring.reduce((a, p, i) => (p[1] > ring[a][1] ? i : a), 0);
    expect(local[north][1]).toBeLessThan(0);
    expect(parseUldk("-1 brak wyników", ["id"])).toEqual([]);
  });

  it("wyznacza kierunek i wymiary obróconej działki", () => {
    const s = site(20);
    const a = parcelAlignment(s.polygon);
    const ext = extentsAt(s.polygon, a);
    expect(Math.min(ext.ew, ext.ns)).toBeCloseTo(30, 0);
    expect(Math.max(ext.ew, ext.ns)).toBeCloseTo(50, 0);
  });

  it("liczy spadek i wysokość terenu", () => {
    const s = site(0, 0.05);
    expect(heightAt(s.terrain, 0, 10)).toBeCloseTo(-0.5, 2);
    const sl = siteSlope(s);
    expect(sl.percent).toBeCloseTo(5, 0);
    expect(sl.downhill).toBe("S");
  });

  it("stawia budynek na działce co najmniej 4 m od granic, bliżej wjazdu", () => {
    for (const a of [0, 25]) {
      const s = site(a);
      const b = emptyBrief();
      b.plot.entranceSide = "N";
      const { massing } = proposeMassing(b, s);
      expect(massing.site).toBeDefined();
      const l = computeLayout(massing);
      const c = boundaryClearance(footprintOnSite(l), s.polygon);
      expect(c).toBeGreaterThanOrEqual(4);
      // bliżej północnej granicy (wjazd) niż środka działki
      const fp = footprintOnSite(l).flat();
      const cz = fp.reduce((acc, p) => acc + p[1], 0) / fp.length;
      if (a === 0) expect(cz).toBeLessThan(0);
    }
  });

  it("wykrywa wyjście poza działkę", () => {
    const s = site(0);
    const sq: [number, number][][] = [[[10, 0], [20, 0], [20, 5], [10, 5]]];
    expect(boundaryClearance(sq, s.polygon)).toBeLessThan(0);
  });
});

import { wgsTo2180 } from "@/lib/site";
it("WGS84 → PL-1992 zgodne z ULDK (cm)", () => {
  const [e, n] = wgsTo2180(50.1162220498547, 19.7620883946495);
  expect(Math.abs(e - 554468.232750532)).toBeLessThan(0.05);
  expect(Math.abs(n - 250164.770337305)).toBeLessThan(0.05);
});

import { computeGrading } from "@/lib/grading";
import { applyLayout } from "@/lib/massing";
import { exampleBuilding } from "@/lib/model";
import { computeCosts } from "@/lib/costs";
describe("dom na stoku", () => {
  it("dodaje użytkową kondygnację w stoku od niższej strony, z oknami tylko tam", () => {
    const b = emptyBrief();
    b.plot.entranceSide = "N";
    const { massing, reasons } = proposeMassing(b, site(0, 0.2));
    expect(massing.lower?.side).toBe("S"); // ogród na południe, teren opada na południe
    const l = computeLayout(massing);
    expect(l.lower?.rooms.some((r) => r.name === "Sala rekreacyjna")).toBe(true);
    expect(l.lower!.rooms.flatMap((r) => r.windows).every((w) => w.side === "S")).toBe(true);
    expect(reasons.join(" ")).toMatch(/kondygnacja w stoku/);
    const bld = applyLayout(exampleBuilding(), l);
    expect(bld.lowerArea).toBeGreaterThan(50);
    expect(bld.cutVolume).toBeGreaterThan(50);
    const ids = computeCosts(bld, {}, 8).items.filter((i) => i.net > 0).map((i) => i.id);
    expect(ids).toContain("kondygnacja_dolna");
    expect(ids).toContain("wykop");
  });

  it("parking przed domem: odsunięcie od wjazdu i nasyp na płaskim tylko symbolicznie", () => {
    const b = emptyBrief();
    b.plot.entranceSide = "N";
    b.preferences.parking = 2;
    const { massing } = proposeMassing(b, site(0, 0));
    expect(massing.lower).toBeUndefined();
    const l = computeLayout(massing);
    // północny skraj domu co najmniej 8,5 m od północnej granicy (z = -25)
    const north = Math.min(...footprintOnSite(l).flat().map(([, z]) => z));
    expect(north - -25).toBeGreaterThanOrEqual(8.4);
    const g = computeGrading(l)!;
    expect(g.pads.some((p) => p.kind === "parking")).toBe(true);
    expect(g.fill + g.cut).toBeLessThan(60);
  });

  it("garaż w stoku, gdy teren opada w stronę wjazdu", () => {
    const b = emptyBrief();
    b.plot.entranceSide = "S"; // wjazd od dołu stoku
    b.preferences.garage = 1;
    const { massing } = proposeMassing(b, site(0, 0.2));
    expect(massing.lower).toEqual({ side: "N", garage: true });
    const l = computeLayout(massing);
    expect(l.lower!.rooms.some((r) => r.name.startsWith("Garaż") && r.unheated)).toBe(true);
    expect(l.metrics.garageArea).toBeGreaterThan(14);
  });
});

describe("teren bez zmian", () => {
  it("wyłączona niwelacja: brak wypłaszczeń i robót ziemnych w kosztorysie", () => {
    const b = emptyBrief();
    const { massing } = proposeMassing(b, site(0, 0.2));
    const l = computeLayout({ ...massing, keepTerrain: true });
    expect(computeGrading(l)).toBeNull();
    const bld = applyLayout(exampleBuilding(), l);
    expect(bld.cutVolume).toBe(0);
    expect(bld.fillVolume).toBe(0);
  });
});
