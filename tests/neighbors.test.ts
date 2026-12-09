import { describe, expect, it } from "vitest";
import { emptyBrief } from "@/lib/brief";
import {
  NeighborBuilding, SiteContext, applyContext, buildingSeeds, parseAsciiGrid, parseMpzp, roofFromDsm, storeysFrom, summarize,
} from "@/lib/neighbors";

const house = (o: Partial<NeighborBuilding>): NeighborBuilding => ({
  id: "x", polygon: [[0, 0], [10, 0], [10, 12], [0, 12]], area: 120, box: { x: 5, z: 6, w: 10, d: 12, rot: 0 }, ground: 0,
  eave: 4, ridge: 8.5, pitched: true, pitch: 38, storeys: 2, house: true, front: 12, onSite: false, coverage: 0.2, ...o,
});

describe("analiza sąsiedztwa", () => {
  it("parsuje siatkę ASCII z odpowiedzi WCS (multipart)", () => {
    const g = parseAsciiGrid("--wcs\nContent-Type: image/x-aaigrid\n\nncols 2\nnrows 2\nxllcorner 100\nyllcorner 200\ncellsize 1\n1 2\n3 4\n--wcs--")!;
    expect(g.ncols).toBe(2);
    expect(g.xll).toBe(100);
    expect([...g.v]).toEqual([1, 2, 3, 4]);
  });

  it("odczytuje dach dwuspadowy z modelu pokrycia terenu", () => {
    // budynek 10 × 8 m (E 0–10, N 0–8), kalenica wzdłuż E na N=4, okap 3 m, kalenica 7 m nad terenem 100 m
    const ncols = 40, nrows = 32, cell = 0.5;
    const v = new Float32Array(ncols * nrows);
    for (let j = 0; j < nrows; j++) for (let i = 0; i < ncols; i++) {
      const e = -5 + (i + 0.5) * cell, n = 11 - (j + 0.5) * cell;
      const inside = e > 0 && e < 10 && n > 0 && n < 8;
      v[j * ncols + i] = inside ? 103 + 4 * (1 - Math.abs(n - 4) / 4) : 100;
    }
    const g = { ncols, nrows, xll: -5, yll: -5, cell, nodata: -9999, v };
    const r = roofFromDsm(g, [[0, 0], [10, 0], [10, 8], [0, 8]], 100);
    expect(r.pitched).toBe(true);
    expect(r.ridge!).toBeGreaterThan(6.5);
    expect(r.eave!).toBeLessThan(4.6);
    expect(r.pitch!).toBeGreaterThan(30);
    expect(storeysFrom(r.eave, r.ridge, r.pitched)).toBe(2); // parter + poddasze
  });

  it("znajduje wnętrza konturów budynków", () => {
    const w = 30, h = 20, rgba = new Uint8Array(w * h * 4);
    const ink = (x: number, y: number) => { rgba[(y * w + x) * 4 + 3] = 255; };
    for (let x = 5; x <= 15; x++) { ink(x, 4); ink(x, 14); }
    for (let y = 4; y <= 14; y++) { ink(5, y); ink(15, y); }
    const seeds = buildingSeeds(rgba, w, h, 10);
    expect(seeds).toHaveLength(1);
    expect(seeds[0][0]).toBeGreaterThan(5);
    expect(seeds[0][0]).toBeLessThan(15);
  });

  it("wyznacza zakresy ±20% i wytyczne, gdy nie ma planu", () => {
    const bs = [house({}), house({ eave: 4.4, ridge: 9.1, pitch: 40, front: 14 }), house({ ridge: 8, front: 10 }), house({ house: false, ridge: 3 })];
    const s = summarize(bs, 60);
    expect(s.houses).toBe(3);
    expect(s.front!.avg).toBe(12);
    expect(s.front!.max).toBeCloseTo(14.4, 1);
    const ctx: SiteContext = { mpzp: { status: "brak" }, buildings: bs, summary: s, notes: [] };
    const b = applyContext(emptyBrief(), ctx);
    expect(b.rules.roofType).toBe("dwuspadowy");
    expect(b.rules.maxRidgeHeight).toBeGreaterThan(9);
    expect(b.notes.join(" ")).toMatch(/analizie do WZ/);
    // ręcznie wpisanych wytycznych nie nadpisuje
    const own = emptyBrief();
    own.rules.roofType = "plaski";
    expect(applyContext(own, ctx).rules.roofType).toBe("plaski");
    expect(applyContext(own, ctx, true).rules.roofType).toBe("dwuspadowy");
  });

  it("czyta plan miejscowy z GetFeatureInfo", () => {
    const html = `<table><tr><th>Uchwalenie</th><th>Data obowiązywania</th><th>Oznaczenie</th><th>Nazwa MPZP</th><th>WWW</th><th>opis_oznac</th></tr>
      <tr><td>XCIX/2582/18</td><td>09.05.2018</td><td>MN.3</td><td>REJON ULICY RAJSKIEJ</td><td>http://bip.example/?dok=1</td><td>Tereny zabudowy mieszkaniowej jednorodzinnej</td></tr></table>`;
    const m = parseMpzp(html);
    expect(m.status).toBe("plan");
    expect(m.symbol).toBe("MN.3");
    expect(m.residential).toBe(true);
    expect(m.url).toContain("bip.example");
    expect(parseMpzp("m. Warszawa: brak wyniku dla wskazanego obszaru").status).toBe("brak");
    expect(parseMpzp("msWMSLoadGetMapParams(): WMS server error. Invalid layer(s)").status).toBe("niedostepny");
  });
});
