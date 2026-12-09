import { PNG } from "pngjs";
import { z } from "zod";
import {
  Grid, NeighborBuilding, SiteContext, buildingSeeds, frontWidth, obb, parseAsciiGrid, parseMpzp, roofFromDsm, rulesFromContext, storeysFrom, summarize,
} from "@/lib/neighbors";
import { extentsAt, parcelAlignment, parseUldk, parseWktRing, pointInPolygon, polygonArea } from "@/lib/site";

// Kontekst działki: plan miejscowy i analiza sąsiedztwa (budynki z EGiB, wysokości z NMPT/NMT GUGiK).
export const runtime = "nodejs";
export const maxDuration = 60;

const MPZP = "https://mapy.geoportal.gov.pl/wss/ext/KrajowaIntegracjaMiejscowychPlanowZagospodarowaniaPrzestrzennego";
const KIEG = "https://integracja.gugik.gov.pl/cgi-bin/KrajowaIntegracjaEwidencjiGruntow";
const DSM = "https://mapy.geoportal.gov.pl/wss/service/PZGIK/NMPT/GRID1/WCS/DigitalSurfaceModel";
const ULDK = "https://uldk.gugik.gov.pl/";
const NMT = "https://services.gugik.gov.pl/nmt/";

const bodySchema = z.object({
  center: z.tuple([z.number(), z.number()]),
  polygon: z.array(z.tuple([z.number(), z.number()])).min(3).max(500),
  entrance: z.enum(["N", "S", "E", "W"]),
});

async function text(url: string, init: RequestInit & { timeout?: number } = {}): Promise<string> {
  const r = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(init.timeout ?? 20000) });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.text();
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (k < items.length) {
      const i = k++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Złe dane działki." }, { status: 400 });
  const { center, polygon, entrance } = parsed.data;
  const [cE, cN] = center;
  const toAbs = ([x, z]: [number, number]): [number, number] => [cE + x, cN - z];
  const toLocal = ([e, n]: [number, number]): [number, number] => [Math.round((e - cE) * 100) / 100, Math.round(-(n - cN) * 100) / 100];
  const parcelAbs = polygon.map(toAbs);
  const align = parcelAlignment(polygon);
  const ext = extentsAt(polygon, align);
  const front = entrance === "N" || entrance === "S" ? ext.ew : ext.ns;
  // obszar analizowany: 3× szerokość frontu, nie mniej niż 50 m (tu do 120 m – czas odpowiedzi usług)
  const radius = Math.round(Math.max(50, Math.min(120, 3 * front)));
  let [e0, e1, n0, n1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [e, n] of parcelAbs) { e0 = Math.min(e0, e); e1 = Math.max(e1, e); n0 = Math.min(n0, n); n1 = Math.max(n1, n); }
  [e0, e1, n0, n1] = [Math.floor(e0 - radius), Math.ceil(e1 + radius), Math.floor(n0 - radius), Math.ceil(n1 + radius)];
  const notes: string[] = [];

  // 1. plan miejscowy w środku działki (WMS 1.3.0, EPSG:2180: oś N, potem E)
  const mpzpP = text(`${MPZP}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetFeatureInfo&LAYERS=plany,wektor-pow&QUERY_LAYERS=plany,wektor-pow&CRS=EPSG:2180&BBOX=${cN - 50},${cE - 50},${cN + 50},${cE + 50}&WIDTH=101&HEIGHT=101&I=50&J=50&INFO_FORMAT=text/html&STYLES=`, { timeout: 25000 })
    .then(parseMpzp).catch(() => ({ status: "niedostepny" as const }));

  // 2. model pokrycia terenu (z budynkami) – najwolniejsza usługa, start od razu
  const scale = Math.max(e1 - e0, n1 - n0) > 260 ? 0.25 : 0.5;
  const dsmP: Promise<Grid | null> = text(`${DSM}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=DSM_PL-EVRF2007-NH&FORMAT=image/x-aaigrid&SUBSET=x(${e0},${e1})&SUBSET=y(${n0},${n1})&SCALEFACTOR=${scale}`, { timeout: 45000 })
    .then(parseAsciiGrid).catch(() => null);

  // 3. obrysy budynków z EGiB: kontury z WMS → punkty wewnątrz → dokładne obrysy z ULDK
  const px = 0.5;
  const w = Math.min(1600, Math.round((e1 - e0) / px)), h = Math.min(1600, Math.round((n1 - n0) / px));
  let seedsAbs: [number, number][] = [];
  try {
    const r = await fetch(`${KIEG}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=budynki&STYLES=&SRS=EPSG:2180&BBOX=${e0},${n0},${e1},${n1}&WIDTH=${w}&HEIGHT=${h}&FORMAT=image/png&TRANSPARENT=true`, { signal: AbortSignal.timeout(25000) });
    if (r.ok && (r.headers.get("content-type") ?? "").startsWith("image/png")) {
      const png = PNG.sync.read(Buffer.from(await r.arrayBuffer()));
      const minPx = Math.round(12 / ((e1 - e0) / png.width) ** 2);
      seedsAbs = buildingSeeds(png.data, png.width, png.height, minPx).map(([x, y]) => [
        e0 + ((x + 0.5) * (e1 - e0)) / png.width,
        n1 - ((y + 0.5) * (n1 - n0)) / png.height,
      ]);
    } else notes.push("Warstwa budynków z ewidencji jest niedostępna.");
  } catch {
    notes.push("Warstwa budynków z ewidencji nie odpowiada.");
  }
  // najbliższe działce najpierw, najwyżej 70
  const pc = [cE, cN];
  seedsAbs.sort((a, b) => Math.hypot(a[0] - pc[0], a[1] - pc[1]) - Math.hypot(b[0] - pc[0], b[1] - pc[1]));
  seedsAbs = seedsAbs.slice(0, 70);

  const found = await pool(seedsAbs, 8, async ([e, n]) => {
    try {
      const t = await text(`${ULDK}?request=GetBuildingByXY&xy=${e.toFixed(2)},${n.toFixed(2)},2180&result=geom_wkt,id&srid=2180`, { timeout: 12000 });
      const row = parseUldk(t, ["geom_wkt", "id"])[0];
      const ring = row ? parseWktRing(row.geom_wkt) : [];
      return ring.length >= 3 ? { id: row.id || `${e},${n}`, ring } : null;
    } catch {
      return null;
    }
  });
  const byId = new Map<string, [number, number][]>();
  for (const f of found) if (f && !byId.has(f.id)) byId.set(f.id, f.ring);
  const raw = [...byId.entries()].map(([id, ring]) => ({ id, ring, area: polygonArea(ring) })).filter((b) => b.area >= 8);

  // 4. działki domów (wskaźnik zabudowy) i teren przy budynkach
  const centroidOf = (ring: [number, number][]) => [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length] as [number, number];
  const big = raw.filter((b) => b.area >= 40);
  const parcels = new Map<string, { area: number; ring: [number, number][] }>();
  const parcelOf = new Map<string, string>();
  await pool(big, 8, async (b) => {
    const [e, n] = centroidOf(b.ring);
    try {
      const t = await text(`${ULDK}?request=GetParcelByXY&xy=${e.toFixed(2)},${n.toFixed(2)},2180&result=id,geom_wkt&srid=2180`, { timeout: 12000 });
      const row = parseUldk(t, ["id", "geom_wkt"])[0];
      if (!row) return;
      const ring = parseWktRing(row.geom_wkt);
      if (ring.length >= 3) { parcels.set(row.id, { area: polygonArea(ring), ring }); parcelOf.set(b.id, row.id); }
    } catch { /* bez wskaźnika */ }
  });
  const groundAbs = new Map<string, number>();
  if (raw.length) {
    try {
      const list = raw.map((b) => { const [e, n] = centroidOf(b.ring); return `${n.toFixed(2)} ${e.toFixed(2)}`; }).join(",");
      const t = await text(NMT, { method: "POST", body: new URLSearchParams({ request: "GetHByPointList", list }), timeout: 20000 });
      t.trim().split(",").forEach((s, i) => { const v = parseFloat(s.trim().split(/\s+/)[2]); if (isFinite(v)) groundAbs.set(raw[i].id, v); });
    } catch { /* bez terenu */ }
  }
  const h0 = groundAbs.size ? (await text(`${NMT}?request=GetHbyXY&x=${cN.toFixed(2)}&y=${cE.toFixed(2)}`, { timeout: 10000 }).then(parseFloat).catch(() => NaN)) : NaN;

  const [mpzp, dsm] = await Promise.all([mpzpP, dsmP]);
  if (!dsm) notes.push("Model wysokości budynków (NMPT) nie odpowiedział na czas – wysokości sąsiadów nieznane.");

  const buildings: NeighborBuilding[] = raw.map((b) => {
    const local = b.ring.map(toLocal);
    const g = groundAbs.get(b.id);
    const roof = dsm && g != null ? roofFromDsm(dsm, b.ring, g) : { eave: null, ridge: null, pitched: null, pitch: null };
    const [ce, cn] = centroidOf(b.ring);
    const onSite = pointInPolygon(ce, cn, parcelAbs);
    const pid = parcelOf.get(b.id);
    const parcel = pid ? parcels.get(pid) : undefined;
    const onParcel = parcel ? raw.filter((o) => { const [x, y] = centroidOf(o.ring); return pointInPolygon(x, y, parcel.ring); }).reduce((a, o) => a + o.area, 0) : 0;
    const house = b.area >= 50 && b.area <= 600 && (roof.ridge == null || roof.ridge >= 4.5);
    return {
      id: b.id,
      polygon: local,
      area: Math.round(b.area),
      box: obb(local),
      ground: g != null && isFinite(h0) ? Math.round((g - h0) * 100) / 100 : 0,
      eave: roof.eave,
      ridge: roof.ridge,
      pitched: roof.pitched,
      pitch: roof.pitch,
      storeys: storeysFrom(roof.eave, roof.ridge, roof.pitched),
      house,
      front: frontWidth(local, align, entrance),
      onSite,
      coverage: parcel ? Math.round((onParcel / parcel.area) * 1000) / 1000 : null,
    };
  });

  const ctx: SiteContext = { mpzp, buildings, summary: summarize(buildings, radius), notes };
  const { notes: ruleNotes } = rulesFromContext(ctx);
  ctx.notes = [...ruleNotes, ...notes];
  return Response.json(ctx);
}
