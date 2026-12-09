"use client";
import { Building, Layer } from "@/lib/model";
import { CLIMATE, HEAT_SOURCES, U_MAX_WT2021 } from "@/lib/reference";
import { uFromLayers } from "@/lib/energy";
import { Card, NumField, SelectField } from "./ui";

type Upd = (fn: (b: Building) => void) => void;

const MATERIALS: Layer[] = [
  { name: "Tynk cementowo-wapienny", thicknessM: 0.015, lambda: 0.82 },
  { name: "Bloczek silikatowy", thicknessM: 0.18, lambda: 0.56 },
  { name: "Pustak ceramiczny", thicknessM: 0.25, lambda: 0.3 },
  { name: "Beton komórkowy 600", thicknessM: 0.24, lambda: 0.16 },
  { name: "Styropian grafitowy", thicknessM: 0.2, lambda: 0.031 },
  { name: "Styropian biały", thicknessM: 0.2, lambda: 0.04 },
  { name: "Wełna mineralna", thicknessM: 0.2, lambda: 0.035 },
  { name: "Płyta PIR", thicknessM: 0.12, lambda: 0.022 },
  { name: "Tynk cienkowarstwowy", thicknessM: 0.005, lambda: 0.7 },
];

export function BuildingForm({ b, update }: { b: Building; update: Upd }) {
  const uWarn = (u: number, max: number) => (u > max ? `Powyżej WT 2021 (max ${max})` : undefined);
  const wallU = b.walls.layers?.length ? uFromLayers(b.walls.layers, "wall") : b.walls.U;

  return (
    <div className="space-y-5">
      <Card title="Ogólne">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block text-muted">Nazwa</span>
            <input className="w-full rounded-lg border border-line px-3 py-2" value={b.name} onChange={(e) => update((x) => { x.name = e.target.value; })} />
          </label>
          <SelectField label="Typ budynku" value={b.type} onChange={(v) => update((x) => { x.type = v; })}
            options={[{ value: "jednorodzinny", label: "Jednorodzinny" }, { value: "wielorodzinny", label: "Wielorodzinny" }]} />
          <SelectField label="Strefa klimatyczna" value={b.zone} onChange={(v) => update((x) => { x.zone = v; })}
            options={([1, 2, 3, 4, 5] as const).map((z) => ({ value: z, label: `${CLIMATE[z].name} – ${CLIMATE[z].station} (${CLIMATE[z].designTemp}°C)` }))} />
          <SelectField label="Standard wykończenia" value={b.finish} onChange={(v) => update((x) => { x.finish = v; })}
            options={[{ value: "ssz", label: "Stan surowy zamknięty + instalacje" }, { value: "deweloperski", label: "Stan deweloperski" }, { value: "pod_klucz", label: "Pod klucz" }, { value: "do_zamieszkania", label: "Do zamieszkania (z kuchnią, meblami, ogrodem)" }]} />
          <NumField label="Współczynnik regionalny cen" value={b.regionalFactor} step={0.05} onChange={(v) => update((x) => { x.regionalFactor = v || 1; })}
            hint="1,0 = średnia; duże miasta ok. 1,1–1,2" />
          <NumField label="Liczba mieszkańców" value={b.occupants} step={1} onChange={(v) => update((x) => { x.occupants = v; })} />
        </div>
      </Card>

      <Card title="Geometria">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <NumField label="Powierzchnia użytkowa" unit="m²" value={b.usableArea} onChange={(v) => update((x) => { x.usableArea = v; })} />
          <NumField label="Powierzchnia ogrzewana" unit="m²" value={b.heatedArea} onChange={(v) => update((x) => { x.heatedArea = v; })} />
          <NumField label="Powierzchnia zabudowy" unit="m²" value={b.footprintArea} onChange={(v) => update((x) => { x.footprintArea = v; })} />
          <NumField label="Obwód budynku" unit="m" value={b.perimeter} onChange={(v) => update((x) => { x.perimeter = v; })} />
          <NumField label="Kondygnacje nadziemne" value={b.storeys} step={1} onChange={(v) => update((x) => { x.storeys = Math.max(1, Math.round(v)); })} hint="Z poddaszem użytkowym" />
          <NumField label="Wysokość kondygnacji" unit="m" value={b.storeyHeight} onChange={(v) => update((x) => { x.storeyHeight = v; })} />
          <NumField label="Kubatura ogrzewana" unit="m³" value={b.heatedVolume} onChange={(v) => update((x) => { x.heatedVolume = v; })} />
          <SelectField label="Dach" value={b.roofType} onChange={(v) => update((x) => { x.roofType = v; })}
            options={[{ value: "dwuspadowy", label: "Dwuspadowy" }, { value: "czterospadowy", label: "Czterospadowy" }, { value: "jednospadowy", label: "Jednospadowy" }, { value: "plaski", label: "Płaski (stropodach)" }]} />
        </div>
      </Card>

      <Card title="Przegrody i stolarka">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <NumField label="Ściany zewn. (brutto)" unit="m²" value={b.walls.area} onChange={(v) => update((x) => { x.walls.area = v; })} />
          <NumField label="U ścian" unit="W/m²K" value={wallU} onChange={(v) => update((x) => { x.walls.U = v; x.walls.layers = undefined; })}
            warn={uWarn(wallU, U_MAX_WT2021.walls)} hint={b.walls.layers?.length ? "Wyliczone z warstw" : undefined} />
          <NumField label="Dach (połacie)" unit="m²" value={b.roof.area} onChange={(v) => update((x) => { x.roof.area = v; })} />
          <NumField label="U dachu" unit="W/m²K" value={b.roof.U} onChange={(v) => update((x) => { x.roof.U = v; })} warn={uWarn(b.roof.U, U_MAX_WT2021.roof)} />
          <NumField label="Podłoga na gruncie" unit="m²" value={b.floor.area} onChange={(v) => update((x) => { x.floor.area = v; })} />
          <NumField label="U podłogi" unit="W/m²K" value={b.floor.U} onChange={(v) => update((x) => { x.floor.U = v; })} warn={uWarn(b.floor.U, U_MAX_WT2021.floor)} />
          <NumField label="Okna i drzwi balkonowe" unit="m²" value={b.windows.area} onChange={(v) => update((x) => { x.windows.area = v; })} />
          <NumField label="U okien" unit="W/m²K" value={b.windows.U} onChange={(v) => update((x) => { x.windows.U = v; })} warn={uWarn(b.windows.U, U_MAX_WT2021.windows)} />
          <NumField label="Drzwi zewnętrzne" unit="szt" step={1} value={b.doors.count} onChange={(v) => update((x) => { x.doors.count = Math.round(v); })} />
          <NumField label="U drzwi" unit="W/m²K" value={b.doors.U} onChange={(v) => update((x) => { x.doors.U = v; })} warn={uWarn(b.doors.U, U_MAX_WT2021.doors)} />
        </div>
        <WallLayers b={b} update={update} />
      </Card>

      <Card title="Instalacje">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField label="Źródło ciepła" value={b.heatSource} onChange={(v) => update((x) => { x.heatSource = v; })}
            options={Object.values(HEAT_SOURCES).map((s) => ({ value: s.id, label: s.name }))} />
          <SelectField label="Wentylacja" value={b.ventilation} onChange={(v) => update((x) => { x.ventilation = v; })}
            options={[{ value: "mechaniczna", label: "Mechaniczna z rekuperacją" }, { value: "grawitacyjna", label: "Grawitacyjna" }]} />
          {b.ventilation === "mechaniczna" && (
            <NumField label="Sprawność odzysku ciepła" unit="%" step={1} value={Math.round(b.heatRecovery * 100)} onChange={(v) => update((x) => { x.heatRecovery = Math.min(95, v) / 100; })} />
          )}
          <NumField label="Fotowoltaika" unit="kWp" step={0.5} value={b.pvKWp} onChange={(v) => update((x) => { x.pvKWp = v; })} hint="0 = brak" />
        </div>
      </Card>
    </div>
  );
}

function WallLayers({ b, update }: { b: Building; update: Upd }) {
  const layers = b.walls.layers ?? [];
  return (
    <details className="mt-5 rounded-lg border border-line p-4" open={layers.length > 0}>
      <summary className="cursor-pointer text-sm font-medium">Policz U ściany z warstw</summary>
      <div className="mt-3 space-y-2">
        {layers.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_7rem_7rem_auto] items-end gap-2">
            <input className="rounded-lg border border-line px-3 py-2 text-sm" value={l.name} onChange={(e) => update((x) => { x.walls.layers![i].name = e.target.value; })} />
            <NumField label="Grubość [cm]" value={Math.round(l.thicknessM * 1000) / 10} step={0.5} onChange={(v) => update((x) => { x.walls.layers![i].thicknessM = v / 100; })} />
            <NumField label="λ [W/mK]" value={l.lambda} step={0.001} onChange={(v) => update((x) => { x.walls.layers![i].lambda = v; })} />
            <button className="mb-2 text-sm text-bad" aria-label="Usuń warstwę" onClick={() => update((x) => { x.walls.layers!.splice(i, 1); })}>Usuń</button>
          </div>
        ))}
        <select className="rounded-lg border border-line px-3 py-2 text-sm" value="" onChange={(e) => {
          const m = MATERIALS[Number(e.target.value)];
          if (m) update((x) => { x.walls.layers = [...(x.walls.layers ?? []), { ...m }]; });
        }}>
          <option value="">+ Dodaj warstwę…</option>
          {MATERIALS.map((m, i) => <option key={m.name} value={i}>{m.name} (λ {m.lambda})</option>)}
        </select>
        {layers.length > 0 && <p className="text-sm">U = <strong className="num">{uFromLayers(layers, "wall").toFixed(3)}</strong> W/m²K (Rsi 0,13, Rse 0,04)</p>}
      </div>
    </details>
  );
}
