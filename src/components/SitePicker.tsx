"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as LMap, Layer } from "leaflet";
import "leaflet/dist/leaflet.css";
import { Site, extentsAt, parcelAlignment, parcelLabel, siteSlope } from "@/lib/site";

interface Candidate { id: string; label: string }

/** Wybór działki: numer z ewidencji albo kliknięcie na mapie (granice działek z Geoportalu). */
export function SitePicker({ site, onSite }: { site: Site | undefined; onSite: (s: Site | undefined) => void }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [showMap, setShowMap] = useState(false);

  async function lookup(params: Record<string, string>) {
    setBusy(true);
    setError(null);
    setCandidates([]);
    try {
      const r = await fetch("/api/site?" + new URLSearchParams(params).toString());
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
      {showMap && <ParcelMap site={site} busy={busy} onPick={(lat, lng) => lookup({ lon: String(lng), lat: String(lat) })} />}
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
    </div>
  );
}

function ParcelMap({ site, busy, onPick }: { site: Site | undefined; busy: boolean; onPick: (lat: number, lng: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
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
          {busy ? "Pobieram działkę i teren…" : "Przybliż mapę i kliknij w działkę"}
        </p>
      </div>
    </div>
  );
}
