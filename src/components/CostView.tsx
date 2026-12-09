"use client";
import { CostResult, STAGE_LABELS, Stage, RESERVE_RATE } from "@/lib/costs";
import { fmt, pln } from "@/lib/storage";
import { BarList, Card, Stat } from "./ui";

export function CostView({ c, usableArea, onPrice, onToggle }: {
  c: CostResult; usableArea: number; onPrice: (id: string, v: number | null) => void; onToggle: (ids: string[], on: boolean) => void;
}) {
  const off = c.items.filter((i) => !i.enabled);
  const stages = Array.from(new Set(c.items.map((i) => i.stage))) as Stage[];
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Koszt budowy brutto" value={pln(c.gross)} sub={`netto ${pln(c.net)} + VAT ${Math.round(c.vatRate * 1000) / 10}%`} />
        <Stat label="Za m² p.u. (brutto)" value={pln(c.perM2Gross)} sub={`${fmt(usableArea, 1)} m² powierzchni użytkowej`} />
        <Stat label="Rezerwa" value={pln(c.reserve)} sub={`${RESERVE_RATE * 100}% na nieprzewidziane`} />
      </div>

      <Card title="Koszt według etapów (netto)">
        <BarList rows={c.byStage.map((s) => ({ key: s.stage, label: s.label, value: s.net, note: `${Math.round((s.net / c.net) * 100)}%` }))} format={pln} />
      </Card>

      <Card title="Kosztorys szczegółowy" aside={<span className="text-xs text-muted">Ceny netto – kliknij cenę, aby ją zmienić; odznacz pozycję, której nie chcesz liczyć</span>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
                <th className="w-8 py-2 pr-2 font-medium"><span className="sr-only">Wliczaj</span></th>
                <th className="py-2 pr-2 font-medium">Pozycja</th>
                <th className="py-2 pr-2 text-right font-medium">Ilość</th>
                <th className="py-2 pr-2 text-right font-medium">Cena jedn.</th>
                <th className="py-2 text-right font-medium">Wartość</th>
              </tr>
            </thead>
            {stages.map((s) => (
              <tbody key={s}>
                <tr>
                  <td className="pt-4 pb-1">
                    <input type="checkbox" aria-label={`Wliczaj cały etap: ${STAGE_LABELS[s]}`} className="accent-[var(--color-accent)]"
                      checked={c.items.some((i) => i.stage === s && i.enabled)}
                      onChange={(e) => onToggle(c.items.filter((i) => i.stage === s).map((i) => i.id), e.target.checked)} />
                  </td>
                  <td colSpan={4} className="pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-accent">{STAGE_LABELS[s]}</td>
                </tr>
                {c.items.filter((i) => i.stage === s).map((i) => (
                  <tr key={i.id} className={`border-b border-line/60 ${i.enabled ? "" : "text-muted"}`}>
                    <td className="py-1.5 pr-2">
                      <input type="checkbox" aria-label={`Wliczaj: ${i.name}`} className="accent-[var(--color-accent)]" checked={i.enabled} onChange={(e) => onToggle([i.id], e.target.checked)} />
                    </td>
                    <td className={`py-1.5 pr-2 ${i.enabled ? "" : "line-through"}`}>{i.name}</td>
                    <td className="num py-1.5 pr-2 text-right whitespace-nowrap">{fmt(i.quantity, 1)} {i.unit}</td>
                    <td className="py-1.5 pr-2 text-right">
                      <input
                        type="number" min={0}
                        className={`num w-24 rounded border px-2 py-1 text-right ${i.unitPrice !== i.defaultUnitPrice ? "border-accent bg-accent-soft" : "border-transparent hover:border-line"}`}
                        value={i.unitPrice}
                        onChange={(e) => onPrice(i.id, e.target.value === "" ? null : Number(e.target.value))}
                        title={`Domyślnie ${fmt(i.defaultUnitPrice)} zł`}
                      />
                    </td>
                    <td className={`num py-1.5 text-right whitespace-nowrap ${i.enabled ? "" : "line-through"}`}>{pln(i.value)}</td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              {off.length > 0 && <tr><td colSpan={4} className="pt-3 text-right text-muted">Wyłączone pozycje ({off.length}) – nie wliczone</td><td className="num pt-3 text-right text-muted line-through">{pln(off.reduce((a, i) => a + i.value, 0))}</td></tr>}
              <tr><td colSpan={4} className="pt-3 text-right text-muted">Rezerwa {RESERVE_RATE * 100}%</td><td className="num pt-3 text-right">{pln(c.reserve)}</td></tr>
              <tr><td colSpan={4} className="text-right text-muted">VAT</td><td className="num text-right">{pln(c.vat)}</td></tr>
              <tr className="font-semibold"><td colSpan={4} className="pt-1 text-right">Razem brutto</td><td className="num pt-1 text-right">{pln(c.gross)}</td></tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-4 text-xs text-muted">
          Ceny orientacyjne (materiał + robocizna, średnia krajowa 2026). Standard „do zamieszkania” obejmuje kuchnię z AGD, zabudowy, meble, oświetlenie, ogrodzenie, podjazd i ogród – bez ceny samej działki. Zakres zmienisz w zakładce Dane budynku (standard wykończenia).
          VAT 8% dla budynku mieszkalnego do 300 m² p.u.
        </p>
      </Card>
    </div>
  );
}
