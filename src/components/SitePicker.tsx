"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as LMap, Layer } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Side } from "@/lib/massing";
import type { SiteContext } from "@/lib/neighbors";
import { Site, extentsAt, parcelAlignment, parcelLabel, siteSlope } from "@/lib/site";

interface Candidate { id: string; label: string }

/** Wybór działki: numer z ewidencji albo kliknięcie na mapie (granice działek z Geoportalu). */
export function SitePicker({ site, onSite, entrance = "S", onApplyRules }: {
  site: Site | undefined;
  onSite: (s: Site | undefined) => void;
  entrance?: Side;
  /** Wpisz wytyczne z planu / sąsiedztwa do briefu (nadpisując). */
  onApplyRules?: (ctx: SiteContext) => void;
}) {
  const [q, setQ] = useState("");
  const [ctxBusy, setCtxBusy] = useState(false);
  const [ctxError, setCtxError] = useState<string | null>(null);
  const siteRef = useRef(site);
  siteRef.current = site;
  const asked = useRef<string | null>(null);

  // plan miejscowy i analiza sąsiedztwa – po wybraniu działki (ok. 30 s)
  async function loadContext(force = false) {
    const s = siteRef.current;
    if (!s || (!force && (s.context || asked.current === s.info.id))) return;
    asked.current = s.info.id;
    setCtxBusy(true);
    setCtxError(null);
    try {
      const r = await fetch("/api/site/context", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ center: s.center, polygon: s.polygon, entrance }),
      });
      const ctx = (await r.json()) as SiteContext;
      if (!r.ok || !ctx.summary) throw new Error();
      const now = siteRef.current;
      if (now && now.info.id === s.info.id) onSite({ ...now, context: ctx });
    } catch {
      setCtxError("Nie udało się pobrać planu miejscowego i sąsiedztwa.");
    } finally {
      setCtxBusy(false);
    }
  }
  useEffect(() => {
    loadContext();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site?.info.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [showMap, setShowMap] = useState(false);

  async function lookup(params: Record<string, string> | { wgs: [number, number][] }) {
    setBusy(true);
    setError(null);
    setCandidates([]);
    try {
      const r = "wgs" in params
        ? await fetch("/api/site", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(params) })
        : await fetch("/api/site?" + new URLSearchParams(params).toString());
      const data = await r.json();
      if (!r.ok) setError(data.error ?? "Nie udało się pobrać działki.");
      else if (data.candidates) setCandidates(data.candidates);
      else onSite(data.site as Site);
    } catch {
      setError("Brak połączenia z usługą działek.");
    } finally {
      setBusy(false);
    }
  }

  const slope = site ? siteSlope(site) : null;
  const ext = site ? extentsAt(site.polygon, parcelAlignment(site.polygon)) : null;

  return (
    <div className="space-y-3 sm:col-span-2">
      <div className="flex flex-wrap gap-2">
        <input
          className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2 text-sm"
          placeholder="Numer działki, np. Zabierzów 100 albo 120616_2.0022.100"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) lookup({ q: q.trim() }); }}
        />
        <button className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={busy || !q.trim()} onClick={() => lookup({ q: q.trim() })}>
          {busy ? "Szukam…" : "Szukaj"}
        </button>
        <button className="rounded-lg border border-line px-3 py-2 text-sm" onClick={() => setShowMap((v) => !v)}>
          {showMap ? "Ukryj mapę" : "Wybierz na mapie"}
        </button>
      </div>
      {error && <p className="text-xs text-red-700">{error}</p>}
      {candidates.length > 0 && (
        <div className="rounded-lg border border-line bg-white p-2 text-sm">
          <p className="mb-1 text-xs text-muted">Kilka działek o tym numerze – wybierz właściwą:</p>
          {candidates.map((c) => (
            <button key={c.id} className="block w-full rounded px-2 py-1 text-left hover:bg-accent/10" onClick={() => lookup({ q: c.id })}>{c.label}</button>
          ))}
        </div>
      )}
      {showMap && <ParcelMap site={site} busy={busy} onPick={(lat, lng) => lookup({ lon: String(lng), lat: String(lat) })} onDraw={(wgs) => lookup({ wgs })} />}
      {site && (
        <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-sm">
          <div>
            <p className="font-medium">{parcelLabel(site.info)}</p>
            <p className="text-xs text-muted">
              {site.area} m² · ok. {ext!.ew.toFixed(0)} × {ext!.ns.toFixed(0)} m
              {site.terrain ? ` · ${site.terrain.h0.toFixed(0)} m n.p.m.` : ""}
              {slope && slope.percent >= 1 ? ` · spadek ${slope.percent.toString().replace(".", ",")}% (różnica ${slope.drop.toString().replace(".", ",")} m)` : site.terrain ? " · teren płaski" : " · brak danych o terenie"}
            </p>
          </div>
          <button className="text-xs text-muted underline" onClick={() => onSite(undefined)}>Usuń działkę</button>
        </div>
      )}
      {site && <ContextCard ctx={site.context} busy={ctxBusy} error={ctxError} onRetry={() => loadContext(true)} onApply={onApplyRules} />}
    </div>
  );
}

function ContextCard({ ctx, busy, error, onRetry, onApply }: { ctx?: SiteContext; busy: boolean; error: string | null; onRetry: () => void; onApply?: (c: SiteContext) => void }) {
  if (busy) return <p className="rounded-lg border border-line bg-white px-3 py-2 text-xs text-muted">Sprawdzam plan miejscowy i analizuję zabudowę sąsiedztwa (wysokości z lotniczego skanowania)… to trwa do pół minuty.</p>;
  if (!ctx) return error ? <p className="text-xs text-red-700">{error} <button className="underline" onClick={onRetry}>Spróbuj ponownie</button></p> : null;
  const m = ctx.mpzp, s = ctx.summary;
  return (
    <div className="space-y-2 rounded-lg border border-line bg-white px-3 py-2 text-sm">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Plan miejscowy</p>
        {m.status === "plan" ? (
          <p>
            <span className="font-medium">{m.symbol}</span> – {m.purpose}
            <span className="block text-xs text-muted">„{m.name}”, uchwała {m.resolution}{m.date ? ` (od ${m.date})` : ""}
              {m.url && <> · <a className="underline" href={m.url} target="_blank" rel="noreferrer">treść planu</a></>}</span>
            {m.residential === false && <span className="block text-xs text-red-700">To przeznaczenie nie wygląda na zabudowę mieszkaniową.</span>}
          </p>
        ) : m.status === "brak" ? (
          <p className="text-xs">Brak planu miejscowego – dom na podstawie <b>decyzji o warunkach zabudowy</b>. Gmina ustali je z analizy sąsiedztwa (poniżej).</p>
        ) : (
          <p className="text-xs text-muted">Gmina nie udostępnia planów w krajowej usłudze – sprawdź w geoportalu gminy. Poniżej analiza sąsiedztwa.</p>
        )}
      </div>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Sąsiedztwo (promień {s.radius} m)</p>
        {s.houses ? (
          <ul className="grid gap-x-4 text-xs sm:grid-cols-2">
            <li>Domów: <b>{s.houses}</b></li>
            {s.front && <li>Elewacja frontowa: <b>{fmt(s.front.avg)} m</b> (WZ: {fmt(s.front.min)}–{fmt(s.front.max)})</li>}
            {s.eave && <li>Okap: <b>{fmt(s.eave.avg)} m</b> ({fmt(s.eave.min)}–{fmt(s.eave.max)})</li>}
            {s.ridge && <li>Kalenica: <b>{fmt(s.ridge.avg)} m</b> (do {fmt(s.ridge.max)})</li>}
            {s.pitch && <li>Dachy strome: <b>{Math.round((s.pitchedShare ?? 0) * 100)}%</b>, ok. {s.pitch.avg}° ({s.pitch.min}–{s.pitch.max}°)</li>}
            {s.coverage && <li>Zabudowa działek: <b>{Math.round(s.coverage.avg * 100)}%</b></li>}
            {s.maxStoreys && <li>Kondygnacji: do <b>{s.maxStoreys}</b></li>}
          </ul>
        ) : <p className="text-xs text-muted">Brak domów w okolicy w ewidencji budynków.</p>}
      </div>
      {ctx.notes.filter((n) => !n.startsWith("Bez planu") && !n.startsWith("Dla porównania") && !n.startsWith("Działka w planie")).map((n) => <p key={n} className="text-xs text-muted">{n}</p>)}
      <div className="flex flex-wrap gap-3 text-xs">
        {onApply && <button className="rounded border border-accent px-2 py-1 font-medium text-accent" onClick={() => onApply(ctx)}>Wpisz wytyczne do briefu</button>}
        <button className="text-muted underline" onClick={onRetry}>Odśwież</button>
      </div>
      <p className="text-[11px] text-muted">Szacunek z danych GUGiK (budynki z ewidencji, wysokości z modelu pokrycia terenu). Wiążące są zapisy planu albo decyzja WZ.</p>
    </div>
  );
}

const fmt = (x: number) => x.toFixed(1).replace(".", ",");

function ParcelMap({ site, busy, onPick, onDraw }: { site: Site | undefined; busy: boolean; onPick: (lat: number, lng: number) => void; onDraw: (wgs: [number, number][]) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState(false);
  const [pts, setPts] = useState<[number, number][]>([]);
  const drawRef = useRef(false);
  drawRef.current = drawing;
  const sketch = useRef<Layer | null>(null);
  const map = useRef<LMap | null>(null);
  const outline = useRef<Layer | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const [addr, setAddr] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !host.current) return;
      const m = L.map(host.current, { center: [52.1, 19.4], zoom: 6, maxZoom: 21 });
      const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 21, maxNativeZoom: 19, attribution: "© OpenStreetMap" });
      const orto = L.tileLayer.wms("https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution", {
        layers: "Raster", format: "image/jpeg", maxZoom: 21, attribution: "Ortofotomapa © GUGiK",
      });
      const parcels = L.tileLayer.wms("https://integracja.gugik.gov.pl/cgi-bin/KrajowaIntegracjaEwidencjiGruntow", {
        layers: "dzialki,numery_dzialek", format: "image/png", transparent: true, minZoom: 15, maxZoom: 21, attribution: "Działki © GUGiK (KIEG)",
      });
      osm.addTo(m);
      parcels.addTo(m);
      L.control.layers({ Mapa: osm, Ortofotomapa: orto }, { "Granice działek": parcels }).addTo(m);
      m.on("click", (e) => {
        if (drawRef.current) {
          setPts((p) => [...p, [e.latlng.lat, e.latlng.lng]]);
          return;
        }
        if (m.getZoom() < 15) {
          m.setView(e.latlng, Math.min(17, m.getZoom() + 3));
          return;
        }
        pick.current(e.latlng.lat, e.latlng.lng);
      });
      map.current = m;
      setReady(true);
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // obrys wybranej działki
  useEffect(() => {
    (async () => {
      const m = map.current;
      if (!m) return;
      const L = (await import("leaflet")).default;
      if (outline.current) { m.removeLayer(outline.current); outline.current = null; }
      if (site?.wgs?.length) {
        const poly = L.polygon(site.wgs, { color: "#c2410c", weight: 3, fillOpacity: 0.12 });
        poly.addTo(m);
        outline.current = poly;
        m.fitBounds(poly.getBounds(), { maxZoom: 19, padding: [40, 40] });
      }
    })();
  }, [site, ready]);

  // szkic rysowanej działki
  useEffect(() => {
    (async () => {
      const m = map.current;
      if (!m) return;
      const L = (await import("leaflet")).default;
      if (sketch.current) { m.removeLayer(sketch.current); sketch.current = null; }
      if (drawing && pts.length) {
        const layer = L.layerGroup([
          L.polygon(pts, { color: "#2563eb", weight: 2, dashArray: "6 4", fillOpacity: 0.1 }),
          ...pts.map((p) => L.circleMarker(p, { radius: 4, color: "#2563eb", fillOpacity: 1 })),
        ]);
        layer.addTo(m);
        sketch.current = layer;
      }
    })();
  }, [pts, drawing, ready]);

  async function findAddress() {
    if (!addr.trim() || !map.current) return;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=pl&q=${encodeURIComponent(addr.trim())}`);
      const res = (await r.json()) as { lat: string; lon: string }[];
      if (res[0]) map.current.setView([parseFloat(res[0].lat), parseFloat(res[0].lon)], 18);
    } catch {
      /* brak wyniku – użytkownik może przesunąć mapę ręcznie */
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2 text-sm" placeholder="Miejscowość, ulica…" value={addr}
          onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") findAddress(); }} />
        <button className="rounded-lg border border-line px-3 py-2 text-sm" onClick={findAddress}>Pokaż</button>
      </div>
      <div className="relative">
        <div ref={host} className="h-[360px] w-full overflow-hidden rounded-lg border border-line" />
        <p className="pointer-events-none absolute bottom-2 left-2 z-[500] rounded bg-white/90 px-2 py-1 text-xs text-muted">
          {busy ? "Pobieram działkę i teren…" : drawing ? `Klikaj kolejne narożniki działki (${pts.length})` : "Przybliż mapę i kliknij w działkę"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {!drawing ? (
          <button className="rounded border border-line px-2 py-1" onClick={() => { setPts([]); setDrawing(true); }}>
            Narysuj działkę (nie ma jej jeszcze w ewidencji, np. przed podziałem)
          </button>
        ) : (
          <>
            <button className="rounded bg-accent px-2 py-1 font-medium text-white disabled:opacity-50" disabled={pts.length < 3 || busy}
              onClick={() => { onDraw(pts); setDrawing(false); setPts([]); }}>Gotowe – użyj tej działki</button>
            <button className="rounded border border-line px-2 py-1 disabled:opacity-50" disabled={!pts.length} onClick={() => setPts((p) => p.slice(0, -1))}>Cofnij punkt</button>
            <button className="rounded border border-line px-2 py-1" onClick={() => { setDrawing(false); setPts([]); }}>Anuluj</button>
          </>
        )}
      </div>
    </div>
  );
}
