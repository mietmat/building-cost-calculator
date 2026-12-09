"use client";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { Layout, Massing, SHAPES, STOREY_MODES, ShapeId, computeLayout, normalizeMassing, shapePreset } from "@/lib/massing";
import { fmt } from "@/lib/storage";
import { bestPlacement, coverage, parcelLabel, siteWarnings } from "@/lib/site";
import { computeGrading, downhillSide } from "@/lib/grading";
import { Card, NumField, SelectField } from "./ui";
import type { ViewMode } from "./MassingViewer";
import { KIND_COLORS, KIND_LABELS } from "./MassingViewer";

const MassingViewer = dynamic(() => import("./MassingViewer"), {
  ssr: false,
  loading: () => <div className="flex h-[460px] items-center justify-center rounded-xl border border-line text-sm text-muted sm:h-[540px]">Ładuję podgląd 3D…</div>,
});

export function MassingPanel({ massing, applied, notes, onChange, onBackToBrief }: {
  massing: Massing; applied: boolean; notes?: string[]; onChange: (m: Massing) => void; onBackToBrief: () => void;
}) {
  const layout = useMemo(() => computeLayout(massing), [massing]);
  const m = layout.massing;
  const [view, setView] = useState<ViewMode>("bryla");
  const set = (patch: Partial<Massing>) => onChange(normalizeMassing({ ...m, ...patch }));
  const viewValid = view === "bryla" || view < layout.floors.length || (view === -1 && !!layout.lower);
  const grading = useMemo(() => computeGrading(layout), [layout]);
  const allFloors = layout.lower ? [layout.lower, ...layout.floors] : layout.floors;
  const v: ViewMode = viewValid ? view : "bryla";

  return (
    <div className="space-y-5">
      {notes && notes.length > 0 && m.program && (
        <Card title="Dlaczego taka bryła" aside={<button className="text-sm text-accent underline underline-offset-2" onClick={onBackToBrief}>← Wróć do wywiadu</button>}>
          <ul className="list-disc space-y-1 pl-5 text-sm">{notes.map((n, i) => <li key={i} className={n.startsWith("Uwaga") ? "text-warn" : ""}>{n}</li>)}</ul>
          <p className="mt-3 text-xs text-muted">To punkt wyjścia – poniżej możesz zmienić kształt, wymiary i dach, a układ pomieszczeń przeliczy się od razu.</p>
        </Card>
      )}
      <Card title="Bryła budynku" aside={<span className="text-xs text-muted">Wejście od północy, ogród od południa</span>}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Kształt bryły">
          {SHAPES.map((s) => (
            <button key={s.id} role="radio" aria-checked={m.shape === s.id} onClick={() => onChange(shapePreset(m, s.id))}
              className={`flex items-start gap-3 rounded-lg border p-3 text-left ${m.shape === s.id ? "border-accent bg-accent-soft" : "border-line bg-white hover:border-accent/50"}`}>
              <ShapeIcon shape={s.id} active={m.shape === s.id} />
              <span>
                <span className="block text-sm font-medium">{s.label}</span>
                <span className="block text-xs text-muted">{s.description}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <NumField label="Szerokość (wsch.–zach.)" unit="m" step={0.1} value={m.width} onChange={(x) => set({ width: x })} />
          <NumField label="Głębokość (płn.–płd.)" unit="m" step={0.1} value={m.depth} onChange={(x) => set({ depth: x })} />
          {m.shape !== "prostokat" && (
            <>
              <NumField label="Głębokość skrzydła głównego" unit="m" step={0.1} value={m.barDepth} onChange={(x) => set({ barDepth: x })} hint="Zwykle 8–11 m" />
              <NumField label={m.shape === "T" ? "Szerokość przybudówki" : "Szerokość skrzydła bocznego"} unit="m" step={0.1} value={m.wingWidth} onChange={(x) => set({ wingWidth: x })} hint="Zwykle 6–9 m" />
            </>
          )}
          <SelectField label="Kondygnacje" value={m.storeyMode} onChange={(x) => set({ storeyMode: x, roofPitch: x === "poddasze" && m.roofPitch < 35 ? 40 : m.roofPitch })}
            options={STOREY_MODES.map((s) => ({ value: s.id, label: s.label }))} />
          <NumField label="Wysokość kondygnacji (brutto)" unit="m" step={0.05} value={m.storeyHeight} onChange={(x) => set({ storeyHeight: x })} hint="W świetle ok. 0,3 m mniej" />
          <SelectField label="Dach" value={m.roofType} onChange={(x) => set({ roofType: x, roofPitch: x === "jednospadowy" ? 12 : x === "plaski" ? m.roofPitch : Math.max(m.roofPitch, m.storeyMode === "poddasze" ? 40 : 30) })}
            options={[
              { value: "dwuspadowy", label: "Dwuspadowy" },
              { value: "czterospadowy", label: "Czterospadowy" },
              { value: "jednospadowy", label: "Jednospadowy" },
              ...(m.storeyMode === "poddasze" ? [] : [{ value: "plaski" as const, label: "Płaski" }]),
            ]} />
          {m.roofType !== "plaski" && <NumField label="Kąt dachu" unit="°" step={1} value={m.roofPitch} onChange={(x) => set({ roofPitch: x })} />}
          <SelectField label="Ogród / widok od strony" value={m.gardenFacing ?? "S"} onChange={(x) => set({ gardenFacing: x })}
            options={[{ value: "S", label: "Południe" }, { value: "E", label: "Wschód" }, { value: "W", label: "Zachód" }, { value: "N", label: "Północ" }]} />
          <SelectField label="Garaż" value={m.garage ?? 0} onChange={(x) => set({ garage: x })}
            options={[{ value: 0 as const, label: "Bez garażu" }, { value: 1 as const, label: "1 stanowisko" }, { value: 2 as const, label: "2 stanowiska" }]} />
          <SelectField label="Taras" value={!m.terrace ? "brak" : m.terrace.covered ? "zadaszony" : "otwarty"}
            onChange={(x) => set({ terrace: x === "brak" ? undefined : { depth: m.terrace?.depth ?? 3.5, covered: x === "zadaszony" } })}
            options={[{ value: "brak", label: "Bez tarasu" }, { value: "otwarty", label: "Otwarty" }, { value: "zadaszony", label: "Zadaszony" }]} />
          <SelectField label="Styl" value={m.style ?? "klasyczny"}
            onChange={(x) => set(x === "gorski" ? { style: x, roofType: m.roofType === "plaski" || m.roofType === "jednospadowy" ? "dwuspadowy" : m.roofType, roofPitch: Math.max(m.roofPitch, 42) } : { style: x })}
            options={[{ value: "klasyczny" as const, label: "Klasyczny" }, { value: "gorski" as const, label: "Górski" }]} />
          <SelectField label="Kominek" value={m.fireplace ? "tak" : "nie"} onChange={(x) => set({ fireplace: x === "tak" })}
            options={[{ value: "nie", label: "Bez kominka" }, { value: "tak", label: "Kominek w salonie" }]} />
          {m.terrace && <NumField label="Głębokość tarasu" unit="m" step={0.5} value={m.terrace.depth} onChange={(x) => set({ terrace: { ...m.terrace!, depth: Math.max(1.5, Math.min(8, x)) } })} />}
          <SelectField label="Okna od ogrodu" value={m.bigWindows ? "duze" : "zwykle"} onChange={(x) => set({ bigWindows: x === "duze" })}
            options={[{ value: "zwykle", label: "Zwykłe (min. 1/8 podłogi)" }, { value: "duze", label: "Duże przeszklenia od podłogi" }]} />
          {m.storeyMode !== "parterowy" && (
            <SelectField label="Schody" value={(m.stairsWidth ?? 2.8) > 3.2 ? "repr" : "zwykle"} onChange={(x) => set({ stairsWidth: x === "repr" ? 3.8 : 2.8 })}
              options={[{ value: "zwykle", label: "Zwykłe" }, { value: "repr", label: "Reprezentacyjne (szersze)" }]} />
          )}
          {m.storeyMode === "poddasze" && <NumField label="Ścianka kolankowa" unit="m" step={0.1} value={m.kneeWall} onChange={(x) => set({ kneeWall: x })} hint="Zwykle 0,8–1,2 m" />}
        </div>
      </Card>

      <Card title="Program funkcjonalny">
        {m.program ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <p>Program z wywiadu: <strong>{m.program.length}</strong> pomieszczeń; minimalne powierzchnie wynikają z mebli, które mają się w nich zmieścić.</p>
            <span className="flex gap-3">
              <button className="text-accent underline underline-offset-2" onClick={onBackToBrief}>Zmień w wywiadzie</button>
              <button className="text-muted underline underline-offset-2" onClick={() => set({ program: undefined })}>Użyj programu typowego</button>
            </span>
          </div>
        ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <NumField label="Sypialnie (z główną)" step={1} value={m.bedrooms} onChange={(x) => set({ bedrooms: x })} />
          <SelectField label="Kuchnia" value={m.openKitchen ? "otwarta" : "zamknieta"} onChange={(x) => set({ openKitchen: x === "otwarta" })}
            options={[{ value: "otwarta", label: "Otwarta na jadalnię" }, { value: "zamknieta", label: "Zamknięta (osobne pomieszczenie)" }]} />
          <SelectField label="Gabinet" value={m.office ? "tak" : "nie"} onChange={(x) => set({ office: x === "tak" })}
            options={[{ value: "nie", label: "Nie" }, { value: "tak", label: "Tak" }]} />
        </div>
        )}
        <p className="mt-3 text-xs text-muted">
          Układ jest propozycją wg zasad: strefa dzienna na parterze i od ogrodu, sypialnie w strefie nocnej (piętro, poddasze albo osobne skrzydło),
          pomieszczenia obsługi (wiatrołap, WC, kuchnia, techniczne) od strony wejścia, korytarz w środku skrzydła, okna w pokojach min. 1/8 powierzchni podłogi.
        </p>
      </Card>

      <Card
        title="Podgląd 3D"
        aside={
          <div className="flex gap-1 rounded-lg border border-line bg-white p-1 text-sm" role="tablist">
            {(["bryla", ...allFloors.map((f) => f.index)] as ViewMode[]).map((x) => (
              <button key={String(x)} role="tab" aria-selected={v === x} onClick={() => setView(x)}
                className={`rounded-md px-3 py-1 ${v === x ? "bg-accent text-white" : "text-muted hover:text-ink"}`}>
                {x === "bryla" ? "Bryła" : `Rzut: ${(x === -1 ? layout.lower! : layout.floors[x]).name.toLowerCase()}`}
              </button>
            ))}
          </div>
        }
      >
        <MassingViewer layout={layout} view={v} />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
          <span>Obracanie: lewy przycisk myszy · przesuwanie: prawy · przybliżanie: kółko</span>
          {v !== "bryla" && (
            <span className="flex flex-wrap gap-3">
              {Object.entries(KIND_LABELS).map(([k, l]) => (
                <span key={k} className="flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-sm" style={{ background: KIND_COLORS[k as keyof typeof KIND_COLORS] }} />{l}</span>
              ))}
            </span>
          )}
        </div>
      </Card>

      {!applied && (
        <div className="rounded-xl border border-warn/40 bg-white p-4 text-sm">
          Bryła nie jest jeszcze użyta w obliczeniach. Zmień dowolny parametr albo kliknij{" "}
          <button className="font-medium text-accent underline underline-offset-2" onClick={() => onChange(m)}>Użyj tej bryły w kosztorysie</button>.
        </div>
      )}

      {m.site && (
        <Card title="Położenie na działce" aside={<span className="text-xs text-muted">{parcelLabel(m.site.info)}</span>}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <NumField label="Przesunięcie na wschód" unit="m" step={0.5} value={m.placement?.x ?? 0} onChange={(x) => set({ placement: { ...(m.placement ?? { x: 0, z: 0, rot: 0 }), x } })} hint="Ujemne – na zachód" />
            <NumField label="Przesunięcie na południe" unit="m" step={0.5} value={m.placement?.z ?? 0} onChange={(z) => set({ placement: { ...(m.placement ?? { x: 0, z: 0, rot: 0 }), z } })} hint="Ujemne – na północ" />
            <NumField label="Obrót" unit="°" step={1} value={m.placement?.rot ?? 0} onChange={(rot) => set({ placement: { ...(m.placement ?? { x: 0, z: 0, rot: 0 }), rot } })} hint="Do granic działki" />
            <div className="flex flex-col justify-end gap-1">
              <button className="rounded-lg border border-line px-3 py-2 text-sm hover:border-accent" onClick={() => {
                const entrance = ({ S: "N", N: "S", E: "W", W: "E" } as const)[m.gardenFacing ?? "S"];
                set({ placement: bestPlacement(layout, m.site!, m.placement?.rot ?? 0, entrance).placement });
              }}>Ustaw automatycznie</button>
              <span className="text-xs text-muted">Zabudowa {String(coverage(layout, m.site)).replace(".", ",")}% działki ({m.site.area} m²)</span>
            </div>
            <NumField label="Odległość od granicy od wjazdu" unit="m" step={0.5} value={m.frontSetback ?? 0}
              onChange={(x) => {
                const next = normalizeMassing({ ...m, frontSetback: Math.max(0, x) });
                const entrance = ({ S: "N", N: "S", E: "W", W: "E" } as const)[m.gardenFacing ?? "S"];
                onChange({ ...next, placement: bestPlacement(computeLayout(next), m.site!, m.placement?.rot ?? 0, entrance).placement });
              }} hint="Min. – np. miejsce na parking przed domem; dom przestawi się sam" />
            <SelectField label="Parking przed domem" value={m.parking ?? 0} onChange={(x) => set({ parking: x })}
              options={[0, 1, 2, 3, 4].map((n) => ({ value: n, label: n === 0 ? "Bez parkingu" : `${n} ${n === 1 ? "miejsce" : "miejsca"}` }))} />
            <SelectField label="Kondygnacja w stoku" value={m.lower ? m.lower.side : "brak"}
              onChange={(x) => set({ lower: x === "brak" ? undefined : { side: x, garage: m.lower?.garage ?? false } })}
              options={[{ value: "brak" as const, label: "Brak (bez podpiwniczenia)" }, { value: "S" as const, label: "Okna od ogrodu" }, { value: "N" as const, label: "Okna od wejścia" }, { value: "W" as const, label: "Okna od boku (lewy)" }, { value: "E" as const, label: "Okna od boku (prawy)" }]} />
            {m.lower ? (
              <SelectField label="Garaż" value={m.lower.garage ? "dol" : "parter"} onChange={(x) => set({ lower: { ...m.lower!, garage: x === "dol" }, garage: x === "dol" && !m.garage ? 1 : m.garage })}
                options={[{ value: "parter" as const, label: "Przy parterze / bez" }, { value: "dol" as const, label: "W kondygnacji w stoku" }]} />
            ) : (() => {
              const dh = downhillSide(layout);
              return dh && dh.depth >= 1.2 ? <p className="self-end text-xs text-muted">Teren opada o {fmt(dh.depth, 1)} m – można dodać użytkową kondygnację w stoku.</p> : null;
            })()}
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!m.keepTerrain} onChange={(e) => set({ keepTerrain: !e.target.checked })} />
            Niwelacja terenu (wypłaszczenia, nasyp, wykop, parking i podjazd)
          </label>
          {m.keepTerrain && <p className="mt-1 text-xs text-muted">Teren bez zmian – taki jak w danych z Geoportalu; kosztorys bez wykopu i nasypu.</p>}
          {grading && (
            <p className="mt-1 text-xs text-muted">
              Niwelacja terenu: wykop ok. <b>{fmt(grading.cut, 0)} m³</b>, nasyp ok. <b>{fmt(grading.fill, 0)} m³</b> (skarpy 1:1,5), utwardzenia {fmt(grading.paved, 0)} m²
              {grading.drivewaySlope > 0 ? `, spadek podjazdu ${grading.drivewaySlope}%` : ""}. Ilości trafiają do kosztorysu.
            </p>
          )}
        </Card>
      )}
      <Metrics layout={layout} />
      {m.site && [...siteWarnings(layout, m.site), ...(grading?.warnings ?? [])].length > 0 && (
        <Card title="Działka">
          <ul className="list-disc space-y-1 pl-5 text-sm text-warn">{[...siteWarnings(layout, m.site), ...(grading?.warnings ?? [])].map((w, i) => <li key={i}>{w}</li>)}</ul>
        </Card>
      )}
      {layout.warnings.length > 0 && (
        <Card title="Uwagi do układu">
          <ul className="list-disc space-y-1 pl-5 text-sm text-warn">{layout.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </Card>
      )}
      <Rooms layout={layout} />
    </div>
  );
}

function Metrics({ layout }: { layout: Layout }) {
  const x = layout.metrics;
  const rows: [string, string][] = [
    ["Powierzchnia zabudowy", `${fmt(x.footprint, 1)} m²`],
    ["Powierzchnia użytkowa", `${fmt(x.usable, 1)} m²`],
    ["w tym pokoje", `${fmt(x.habitable, 1)} m²`],
    ["Obwód", `${fmt(x.perimeter, 1)} m`],
    ["Ściany zewnętrzne", `${fmt(x.wallArea)} m²`],
    ["Dach (połacie)", `${fmt(x.roofArea)} m²`],
    ["Okna", `${fmt(x.windowArea, 1)} m²`],
    ["Kubatura ogrzewana", `${fmt(x.volume)} m³`],
    ["Wysokość do kalenicy", `${fmt(x.ridgeHeight, 2)} m`],
    ...(x.garageArea > 0 ? [["Garaż (nieogrzewany)", `${fmt(x.garageArea, 1)} m²`] as [string, string]] : []),
    ...(x.terraceArea > 0 ? [[layout.terrace?.covered ? "Taras zadaszony" : "Taras", `${fmt(x.terraceArea, 1)} m²`] as [string, string]] : []),
    ["Współczynnik kształtu A/V", `${fmt(x.compactness, 2)} 1/m`],
  ];
  return (
    <Card title="Parametry bryły" aside={<span className="text-xs text-muted">Te wartości trafiają do danych budynku</span>}>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-5">
        {rows.map(([k, v]) => (
          <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="num font-medium">{v}</dd></div>
        ))}
      </dl>
    </Card>
  );
}

function Rooms({ layout }: { layout: Layout }) {
  return (
    <Card title="Zestawienie pomieszczeń">
      <div className="grid gap-6 lg:grid-cols-2">
        {(layout.lower ? [layout.lower, ...layout.floors] : layout.floors).map((f) => {
          const sum = f.rooms.filter((r) => !r.unheated).reduce((a, r) => a + r.counted, 0);
          const prog = layout.massing.program;
          const rooms = [...f.rooms].sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind));
          return (
            <div key={f.index}>
              <h3 className="mb-2 text-sm font-semibold">{f.name}</h3>
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted">
                  <tr><th className="py-1 font-normal">Pomieszczenie</th><th className="py-1 font-normal">Wymiary</th>{prog && <th className="py-1 text-right font-normal">Wymagane</th>}<th className="py-1 text-right font-normal">Pow. [m²]</th></tr>
                </thead>
                <tbody>
                  {rooms.map((r) => {
                    const req = prog?.find((p) => p.name === r.name);
                    const short = req && r.counted < req.minArea - 0.2;
                    return (
                    <tr key={r.id} className="border-t border-line" title={req?.furniture.length ? `Meble: ${req.furniture.join(", ")}` : undefined}>
                      <td className="py-1.5"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: KIND_COLORS[r.kind] }} />{r.name}{r.unheated && <span className="ml-1 text-xs text-muted">(nieogrzewany)</span>}</td>
                      <td className="num py-1.5 text-muted">{fmt(r.x1 - r.x0, 1)} × {fmt(r.z1 - r.z0, 1)}</td>
                      {prog && <td className="num py-1.5 text-right text-muted">{req ? fmt(req.minArea, 1) : ""}</td>}
                      <td className={`num py-1.5 text-right ${short ? "font-medium text-bad" : ""}`}>
                        {fmt(r.counted, 1)}
                        {f.attic && r.counted !== r.area && <span className="ml-1 text-xs text-muted">({fmt(r.area, 1)})</span>}
                      </td>
                    </tr>
                    );
                  })}
                  <tr className="border-t border-ink/30 font-medium"><td className="py-1.5">Razem (ogrzewane)</td><td />{prog && <td />}<td className="num py-1.5 text-right">{fmt(sum, 1)}</td></tr>
                </tbody>
              </table>
              {f.attic && <p className="mt-1 text-xs text-muted">Na poddaszu powierzchnię pod skosami liczy się: poniżej 1,4 m – 0%, 1,4–2,2 m – 50%, powyżej – 100%. W nawiasie powierzchnia podłogi.</p>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

const kindOrder = (k: string) => ["dzienna", "nocna", "sanitarna", "techniczna", "komunikacja"].indexOf(k);

function ShapeIcon({ shape, active }: { shape: ShapeId; active: boolean }) {
  const paths: Record<ShapeId, string> = {
    prostokat: "M4 9h32v22H4z",
    L: "M4 6h32v14H18v16H4z",
    T: "M4 6h32v14H26v16H14V20H4z",
    U: "M4 6h32v30H25V20H15v16H4z",
  };
  return (
    <svg viewBox="0 0 40 40" className="h-10 w-10 shrink-0" aria-hidden>
      <path d={paths[shape]} fill={active ? "var(--color-accent)" : "#cfd6cf"} />
    </svg>
  );
}
