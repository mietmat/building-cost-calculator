"use client";
import { Building, HeatSourceId } from "@/lib/model";
import { EnergyResult } from "@/lib/energy";
import { ECONOMICS, HEAT_SOURCES } from "@/lib/reference";
import { fmt, pln } from "@/lib/storage";
import { BarList, Card, MonthBars, Stat } from "./ui";

export function EnergyView({ e, b, prices, onPrice, onPickSource }: {
  e: EnergyResult; b: Building;
  prices: Partial<Record<HeatSourceId, number>>;
  onPrice: (id: HeatSourceId, v: number | null) => void;
  onPickSource: (id: HeatSourceId) => void;
}) {
  const sel = e.sources.find((s) => s.id === b.heatSource)!;
  const best = [...e.sources].sort((a, z) => a.lcc - z.lcc)[0];
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="EU – energia użytkowa" value={`${fmt(e.EU, 1)} kWh/m²·rok`} sub={`ogrzewanie ${fmt(e.QhNd)} + c.w.u. ${fmt(e.QwNd)} kWh/rok`} />
        <Stat label="EP – energia pierwotna" value={`${fmt(sel.EP, 1)} kWh/m²·rok`} sub={sel.meetsWT2021 ? `Spełnia WT 2021 (max ${e.epMax})` : `Przekracza WT 2021 (max ${e.epMax})`} tone={sel.meetsWT2021 ? "good" : "bad"} />
        <Stat label="Moc grzewcza" value={`${fmt(e.designLoadKW, 1)} kW`} sub="obciążenie projektowe" />
        <Stat label="Koszt eksploatacji" value={`${pln(sel.annualCost)}/rok`} sub={`${pln(sel.annualCost / 12)}/mies. – ${sel.name}`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Zapotrzebowanie na ciepło do ogrzewania">
          <MonthBars values={e.monthly.map((m) => m.demand)} unit="kWh" />
        </Card>
        <Card title="Straty ciepła (współczynnik H)">
          <BarList
            rows={[...e.items.map((i) => ({ key: i.name, label: i.name, value: i.H, note: `U ${fmt(i.U, 2)}` })), { key: "vent", label: "Wentylacja", value: e.Hve }]}
            format={(v) => `${fmt(v, 1)} W/K`}
          />
        </Card>
      </div>

      <Card title="Porównanie źródeł ciepła" aside={<span className="text-xs text-muted">LCC: {ECONOMICS.years} lat, stopa dyskonta {ECONOMICS.discountRate * 100}%, wzrost cen energii {ECONOMICS.energyEscalation * 100}%/rok</span>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
                <th className="py-2 pr-2 font-medium">Źródło</th>
                <th className="py-2 pr-2 text-right font-medium">Cena energii</th>
                <th className="py-2 pr-2 text-right font-medium">EK</th>
                <th className="py-2 pr-2 text-right font-medium">EP</th>
                <th className="py-2 pr-2 text-right font-medium">Inwestycja</th>
                <th className="py-2 pr-2 text-right font-medium">Koszt roczny</th>
                <th className="py-2 pr-2 text-right font-medium">LCC</th>
                <th className="py-2"></th>
              </tr>
            </thead>
            <tbody>
              {e.sources.map((s) => (
                <tr key={s.id} className={`border-b border-line/60 ${s.id === b.heatSource ? "bg-accent-soft/60" : ""}`}>
                  <td className="py-2 pr-2">{s.name}{s.id === best.id && <span className="ml-2 rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">najtańsze w {ECONOMICS.years} lat</span>}</td>
                  <td className="py-2 pr-2 text-right">
                    <input type="number" step={0.01} min={0} className="num w-20 rounded border border-transparent px-2 py-1 text-right hover:border-line"
                      value={prices[s.id] ?? HEAT_SOURCES[s.id].pricePerKWh} onChange={(ev) => onPrice(s.id, ev.target.value === "" ? null : Number(ev.target.value))} />
                    <span className="text-xs text-muted"> zł/kWh</span>
                  </td>
                  <td className="num py-2 pr-2 text-right">{fmt(s.EK, 1)}</td>
                  <td className={`num py-2 pr-2 text-right ${s.meetsWT2021 ? "" : "text-bad"}`}>{fmt(s.EP, 1)}{s.meetsWT2021 ? "" : " ✕"}</td>
                  <td className="num py-2 pr-2 text-right">{pln(s.investment)}</td>
                  <td className="num py-2 pr-2 text-right">{pln(s.annualCost)}</td>
                  <td className="num py-2 pr-2 text-right font-medium">{pln(s.lcc)}</td>
                  <td className="py-2 text-right">
                    {s.id === b.heatSource ? <span className="text-xs text-accent">wybrane</span> :
                      <button className="text-xs text-accent underline underline-offset-2" onClick={() => onPickSource(s.id)}>wybierz</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-medium">Całkowity koszt w {ECONOMICS.years} lat (inwestycja + eksploatacja, wartość bieżąca)</h3>
          <BarList rows={[...e.sources].sort((a, z) => a.lcc - z.lcc).map((s) => ({ key: s.id, label: s.name, value: s.lcc }))} format={pln} highlight={b.heatSource} />
        </div>
        <p className="mt-4 text-xs text-muted">
          EP z ✕ przekracza limit WT 2021 ({e.epMax} kWh/m²·rok). Koszt roczny obejmuje energię, opłaty stałe, serwis i energię pomocniczą (pompy, wentylator),
          pomniejszony o efekt fotowoltaiki ({fmt(b.pvKWp, 1)} kWp). Metoda uproszczona – nie zastępuje świadectwa charakterystyki energetycznej.
        </p>
      </Card>
    </div>
  );
}
