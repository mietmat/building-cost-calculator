import { NextRequest } from "next/server";

// Ortofotomapa (Geoportal, PZGiK) jako tekstura terenu – przez nasz serwer, żeby WebGL mógł jej użyć.
export const runtime = "nodejs";

const WMS = "https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution";

export async function GET(req: NextRequest) {
  const bbox = (req.nextUrl.searchParams.get("bbox") ?? "").split(",").map(Number);
  const w = Math.min(2048, Math.max(64, parseInt(req.nextUrl.searchParams.get("w") ?? "1024", 10) || 1024));
  const h = Math.min(2048, Math.max(64, parseInt(req.nextUrl.searchParams.get("h") ?? "1024", 10) || 1024));
  const [e0, n0, e1, n1] = bbox;
  // tylko rozsądny fragment Polski w EPSG:2180, do 2 km
  if (bbox.length !== 4 || bbox.some((v) => !isFinite(v)) || e1 <= e0 || n1 <= n0 || e1 - e0 > 2000 || n1 - n0 > 2000 || e0 < 100000 || e1 > 900000 || n0 < 100000 || n1 > 900000) {
    return new Response("zły bbox", { status: 400 });
  }
  // WMS 1.1.1: BBOX w kolejności E, N (w 1.3.0 dla EPSG:2180 byłoby N, E)
  const url = `${WMS}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=Raster&STYLES=&SRS=EPSG:2180&BBOX=${e0},${n0},${e1},${n1}&WIDTH=${w}&HEIGHT=${h}&FORMAT=image/jpeg`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    const type = r.headers.get("content-type") ?? "";
    if (!r.ok || !type.startsWith("image/")) return new Response("brak ortofotomapy", { status: 502 });
    return new Response(await r.arrayBuffer(), { headers: { "content-type": type, "cache-control": "public, max-age=604800, s-maxage=604800" } });
  } catch {
    return new Response("brak ortofotomapy", { status: 502 });
  }
}
