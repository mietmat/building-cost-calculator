import { NextRequest, NextResponse } from "next/server";
import { ParcelInfo, Site, Terrain, centroid, parcelLabel, parseUldk, parseWktRing, polygonArea, toLocal, wgsTo2180 } from "@/lib/site";

// Działka z Usługi Lokalizacji Działek Katastralnych (ULDK) i wysokości z NMT – publiczne usługi GUGiK.
export const runtime = "nodejs";

const ULDK = "https://uldk.gugik.gov.pl/";
const NMT = "https://services.gugik.gov.pl/nmt/";
const INFO = ["id", "parcel", "region", "commune", "county", "voivodeship"];

async function uldk(params: Record<string, string>): Promise<string> {
  const url = ULDK + "?" + new URLSearchParams(params).toString();
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`ULDK ${r.status}`);
  return r.text();
}

function toInfo(r: Record<string, string>): ParcelInfo {
  return { id: r.id, parcel: r.parcel, region: r.region, commune: r.commune, county: r.county, voivodeship: r.voivodeship };
}

async function terrainFor(ring: [number, number][], center: [number, number]): Promise<Terrain | null> {
  const local = toLocal(ring, center);
  const margin = 40; // z zapasem na budynki sąsiadów
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of local) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  x0 -= margin; x1 += margin; z0 -= margin; z1 += margin;
  const step = Math.max(2, Math.ceil(Math.max(x1 - x0, z1 - z0) / 40));
  const nx = Math.ceil((x1 - x0) / step) + 1, nz = Math.ceil((z1 - z0) / step) + 1;
  const pts: string[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const e = center[0] + x0 + i * step, n = center[1] - (z0 + j * step);
    pts.push(`${n.toFixed(2)} ${e.toFixed(2)}`); // NMT: x = northing, y = easting
  }
  const h: number[] = [];
  // po ~500 punktów na zapytanie
  for (let k = 0; k < pts.length; k += 500) {
    // POST – lista punktów jest za długa na adres URL (414)
    const body = new URLSearchParams({ request: "GetHByPointList", list: pts.slice(k, k + 500).join(",") });
    const r = await fetch(NMT, { method: "POST", body, cache: "no-store", signal: AbortSignal.timeout(30000) });
    if (!r.ok) return null;
    const text = (await r.text()).trim();
    const vals = text.split(",").map((t) => parseFloat(t.trim().split(/\s+/)[2]));
    if (vals.length !== Math.min(500, pts.length - k) || vals.some((v) => !isFinite(v))) return null;
    h.push(...vals);
  }
  const ci = Math.round((0 - x0) / step), cj = Math.round((0 - z0) / step);
  const h0 = h[cj * nx + ci] ?? h[0];
  return { x0, z0, step, nx, nz, h: h.map((v) => Math.round((v - h0) * 100) / 100), h0: Math.round(h0 * 100) / 100 };
}

function round6(x: number) {
  return Math.round(x * 1e6) / 1e6;
}

/** Działka narysowana na mapie (jeszcze bez numeru – np. przed podziałem): granica w WGS84 [lat, lng]. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { wgs?: unknown } | null;
  const wgs = Array.isArray(body?.wgs) ? (body!.wgs as unknown[]) : [];
  const pts = wgs.filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number" && isFinite(v)));
  if (pts.length < 3 || pts.length > 100 || pts.length !== wgs.length) return NextResponse.json({ error: "Narysuj co najmniej 3 narożniki działki." }, { status: 400 });
  if (pts.some(([lat, lng]) => lat < 48.9 || lat > 55 || lng < 14 || lng > 24.2)) return NextResponse.json({ error: "Działka musi leżeć w Polsce." }, { status: 400 });
  const ring = pts.map(([lat, lng]) => wgsTo2180(lat, lng));
  const area = polygonArea(ring);
  if (area < 100 || area > 200000) return NextResponse.json({ error: "Działka powinna mieć od 100 m² do 20 ha." }, { status: 400 });
  const c = centroid(ring);
  const center: [number, number] = [Math.round(c[0] * 100) / 100, Math.round(c[1] * 100) / 100];
  // gmina z ewidencji w środku narysowanej działki (jeśli jest)
  let commune = "";
  try {
    const t = await uldk({ request: "GetParcelByXY", xy: `${center[0]},${center[1]},2180`, result: "commune" });
    commune = parseUldk(t, ["commune"])[0]?.commune ?? "";
  } catch { /* bez gminy */ }
  const info: ParcelInfo = { id: `szkic-${center[0].toFixed(0)}-${center[1].toFixed(0)}-${Math.round(area)}`, parcel: "szkic", region: "", commune, county: "", voivodeship: "" };
  const terrain = await terrainFor(ring, center).catch(() => null);
  const site: Site = { info, center, polygon: toLocal(ring, center), area: Math.round(area), terrain, wgs: pts.map(([lat, lng]) => [round6(lat), round6(lng)]) };
  return NextResponse.json({ site, label: parcelLabel(info) });
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim();
  const lon = req.nextUrl.searchParams.get("lon");
  const lat = req.nextUrl.searchParams.get("lat");
  try {
    let text: string;
    if (lon && lat) {
      const [x, y] = [parseFloat(lon), parseFloat(lat)];
      if (!isFinite(x) || !isFinite(y)) return NextResponse.json({ error: "Złe współrzędne." }, { status: 400 });
      text = await uldk({ request: "GetParcelByXY", xy: `${x},${y},4326`, result: [...INFO, "geom_wkt"].join(","), srid: "2180" });
    } else if (q) {
      if (q.length > 120) return NextResponse.json({ error: "Za długi numer." }, { status: 400 });
      text = await uldk({ request: "GetParcelByIdOrNr", id: q, result: [...INFO, "geom_wkt"].join(","), srid: "2180" });
    } else return NextResponse.json({ error: "Podaj numer działki albo wskaż ją na mapie." }, { status: 400 });

    const rows = parseUldk(text, [...INFO, "geom_wkt"]);
    if (!rows.length) {
      return NextResponse.json({ error: lon ? "W tym miejscu nie ma działki w ewidencji." : "Nie znaleziono działki. Podaj pełny identyfikator (np. 146510_8.0502.56/2) albo „obręb numer” (np. Zabierzów 100)." }, { status: 404 });
    }
    if (rows.length > 1) {
      return NextResponse.json({ candidates: rows.slice(0, 20).map((r) => ({ ...toInfo(r), label: parcelLabel(toInfo(r)) })) });
    }
    const r = rows[0];
    const ring = parseWktRing(r.geom_wkt);
    if (ring.length < 3) return NextResponse.json({ error: "Brak geometrii działki." }, { status: 502 });
    const c = centroid(ring);
    const center: [number, number] = [Math.round(c[0] * 100) / 100, Math.round(c[1] * 100) / 100];
    const [terrain, wgs] = await Promise.all([
      terrainFor(ring, center).catch(() => null),
      uldk({ request: "GetParcelById", id: r.id, result: "geom_wkt", srid: "4326" })
        .then((t) => parseWktRing(parseUldk(t, ["geom_wkt"])[0]?.geom_wkt ?? "").map(([lng, lat]) => [round6(lat), round6(lng)] as [number, number]))
        .catch(() => undefined),
    ]);
    const site: Site = { info: toInfo(r), center, polygon: toLocal(ring, center), area: Math.round(polygonArea(ring)), terrain, wgs };
    return NextResponse.json({ site, label: parcelLabel(site.info) });
  } catch (e) {
    return NextResponse.json({ error: `Usługa GUGiK nie odpowiada (${e instanceof Error ? e.message : "błąd"}). Spróbuj za chwilę.` }, { status: 502 });
  }
}
