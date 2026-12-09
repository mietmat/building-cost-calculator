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
