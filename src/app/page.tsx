"use client";
import { useEffect, useMemo, useState } from "react";
import { BuildingForm } from "@/components/BuildingForm";
import { CostView } from "@/components/CostView";
import { EnergyView } from "@/components/EnergyView";
import { ArchitectPanel } from "@/components/ArchitectPanel";
import { ImportPdf } from "@/components/ImportPdf";
import { MassingPanel } from "@/components/MassingPanel";
import { Stat } from "@/components/ui";
import { applyExtraction } from "@/lib/apply-extraction";
import { computeCosts } from "@/lib/costs";
import { computeEnergy } from "@/lib/energy";
import type { Extraction } from "@/lib/extraction-schema";
import { emptyBrief, plotFromSite, proposeMassing } from "@/lib/brief";
import { applyContext } from "@/lib/neighbors";
import { applyLayout, computeLayout, defaultMassing } from "@/lib/massing";
import { Building, Project, exampleBuilding } from "@/lib/model";
import { fmt, loadProjects, newProject, pln, saveProjects } from "@/lib/storage";

type Tab = "import" | "wywiad" | "bryla" | "dane" | "koszty" | "energia";
const TABS: { id: Tab; label: string }[] = [
  { id: "import", label: "1. Projekt PDF" },
  { id: "wywiad", label: "2. Wywiad z architektem" },
  { id: "bryla", label: "3. Bryła 3D i pomieszczenia" },
  { id: "dane", label: "4. Dane budynku" },
  { id: "koszty", label: "5. Koszt budowy" },
  { id: "energia", label: "6. Energia i eksploatacja" },
];

export default function Home() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [current, setCurrent] = useState<Project | null>(null);
  const [tab, setTab] = useState<Tab>("import");
  const [filled, setFilled] = useState<string[] | null>(null);

  useEffect(() => {
    const list = loadProjects();
    setProjects(list);
    setCurrent(list[0] ?? newProject());
    if (list[0]) setTab("koszty");
  }, []);

  useEffect(() => {
    if (!current) return;
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === current.id);
      const touched = exists || current.extraction || current.updatedAt !== current.createdAt;
      if (!touched) return prev;
      const next = exists ? prev.map((p) => (p.id === current.id ? current : p)) : [current, ...prev];
      saveProjects(next);
      return next;
    });
  }, [current]);

  const energy = useMemo(() => (current ? computeEnergy(current.building, current.energyPrices) : null), [current]);
  const costs = useMemo(() => (current && energy ? computeCosts(current.building, current.priceOverrides, energy.designLoadKW, current.disabledCosts ?? []) : null), [current, energy]);

  if (!current || !energy || !costs) return null;
  const b = current.building;
  const selected = energy.sources.find((s) => s.id === b.heatSource)!;

  const touch = (fn: (p: Project) => void) =>
    setCurrent((p) => {
      if (!p) return p;
      const n = structuredClone(p);
      fn(n);
      n.updatedAt = new Date().toISOString();
      return n;
    });
  const updateBuilding = (fn: (b: Building) => void) => touch((p) => fn(p.building));

  function onExtracted(x: Extraction, fileName: string) {
    const { building, filled } = applyExtraction(exampleBuilding(), x);
    touch((p) => {
      p.building = building;
      p.priceOverrides = {};
      p.extraction = { fields: {}, confidence: x.confidence, notes: x.notes, sourceFile: fileName };
    });
    setFilled(filled);
    setTab("dane");
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16">
      <header className="no-print flex flex-wrap items-center justify-between gap-3 py-5">
        <div>
          <h1 className="text-lg font-semibold">Kalkulator kosztów budowy i energii</h1>
          <p className="text-sm text-muted">Od PDF projektu do kosztorysu, zapotrzebowania na energię i kosztów eksploatacji</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="max-w-[16rem] rounded-lg border border-line bg-white px-3 py-2 text-sm"
            value={current.id}
            onChange={(e) => { const p = projects.find((x) => x.id === e.target.value); if (p) { setCurrent(p); setFilled(null); } }}
          >
            {!projects.some((p) => p.id === current.id) && <option value={current.id}>{b.name} (nowy)</option>}
            {projects.map((p) => <option key={p.id} value={p.id}>{p.building.name}</option>)}
          </select>
          <button className="rounded-lg border border-line bg-white px-3 py-2 text-sm" onClick={() => { setCurrent(newProject()); setTab("import"); setFilled(null); }}>Nowy</button>
          {projects.some((p) => p.id === current.id) && (
            <button className="rounded-lg px-2 py-2 text-sm text-bad" onClick={() => {
              if (!window.confirm(`Usunąć projekt „${b.name}”?`)) return;
              const next = projects.filter((p) => p.id !== current.id);
              saveProjects(next); setProjects(next); setCurrent(next[0] ?? newProject()); setTab(next[0] ? "koszty" : "import");
            }}>Usuń</button>
          )}
        </div>
      </header>

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Stat label="Koszt budowy" value={pln(costs.gross)} sub={`${pln(costs.perM2Gross)}/m² brutto`} />
        <Stat label="Eksploatacja (energia)" value={`${pln(selected.annualCost)}/rok`} sub={selected.name} />
        <Stat label="EP" value={`${fmt(selected.EP, 1)} kWh/m²·rok`} sub={selected.meetsWT2021 ? "spełnia WT 2021" : "nie spełnia WT 2021"} tone={selected.meetsWT2021 ? "good" : "bad"} />
      </div>

      <nav className="no-print mb-5 flex gap-1 overflow-x-auto rounded-xl border border-line bg-white p-1">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm ${tab === t.id ? "bg-accent text-white" : "text-muted hover:text-ink"}`}>
            {t.label}
          </button>
        ))}
        <button className="ml-auto whitespace-nowrap rounded-lg px-4 py-2 text-sm text-muted hover:text-ink" onClick={() => window.print()}>Drukuj raport</button>
      </nav>

      {tab === "import" && <ImportPdf onExtracted={onExtracted} onSkip={() => { touch(() => {}); setTab("wywiad"); }} />}

      {tab === "wywiad" && (
        <ArchitectPanel
          brief={current.brief ?? emptyBrief()}
          chat={current.chat ?? []}
          site={current.site}
          onSite={(s) => touch((p) => {
            const hadContext = !!p.site?.context && p.site.info.id === s?.info.id;
            p.site = s;
            p.brief = p.brief ?? emptyBrief();
            if (s) Object.assign(p.brief.plot, plotFromSite(s, p.brief.plot.entranceSide));
            // wytyczne z planu / sąsiedztwa jako wartości domyślne (gdy brief ich jeszcze nie ma)
            if (s?.context && !hadContext) p.brief = applyContext(p.brief, s.context);
            // ta sama działka w bryle – dociągnij sąsiadów do widoku 3D
            if (s && p.massing?.site?.info.id === s.info.id) p.massing.site = s;
          })}
          onBrief={(x) => touch((p) => { p.brief = x; })}
          onChat={(c) => touch((p) => { p.chat = c; })}
          onDesign={() => {
            const proposal = proposeMassing(current.brief ?? emptyBrief(), current.site);
            const reasons = proposal.reasons;
            // wybór „teren bez zmian” zostaje przy ponownym projektowaniu
            const massing = { ...proposal.massing, keepTerrain: current.massing?.keepTerrain };
            touch((p) => { p.brief = p.brief ?? emptyBrief(); p.massing = massing; p.designNotes = reasons; p.building = applyLayout(p.building, computeLayout(massing)); });
            setTab("bryla");
          }}
        />
      )}

      {tab === "bryla" && (
        <MassingPanel
          massing={current.massing ?? defaultMassing(b)}
          applied={!!current.massing}
          notes={current.designNotes}
          onBackToBrief={() => setTab("wywiad")}
          onChange={(m) => touch((p) => { p.massing = m; p.building = applyLayout(p.building, computeLayout(m)); })}
        />
      )}

      {tab === "dane" && (
        <div className="space-y-5">
          {current.extraction && (
            <div className="rounded-xl border border-accent/30 bg-accent-soft p-4 text-sm">
              <p className="font-medium">Dane z pliku „{current.extraction.sourceFile}” – pewność: {current.extraction.confidence}</p>
              {filled && <p className="mt-1 text-muted">Odczytano: {filled.join(", ") || "nic"}. Pozostałe pola wyliczono albo zostały wartości domyślne – sprawdź je.</p>}
              {current.extraction.notes.length > 0 && <ul className="mt-2 list-disc pl-5 text-muted">{current.extraction.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
            </div>
          )}
          {current.massing && (
            <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">
              Geometria (powierzchnie, obwód, kubatura, okna) pochodzi z zakładki „Bryła 3D”. Możesz ją tu poprawić, ale kolejna zmiana bryły ją nadpisze.
            </p>
          )}
          <BuildingForm b={b} update={updateBuilding} />
          <div className="flex justify-end"><button className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white" onClick={() => setTab("koszty")}>Dalej: koszt budowy →</button></div>
        </div>
      )}

      {(tab === "koszty") && (
        <CostView c={costs} usableArea={b.usableArea}
          onPrice={(id, v) => touch((p) => { if (v === null) delete p.priceOverrides[id]; else p.priceOverrides[id] = v; })}
          onToggle={(ids, on) => touch((p) => {
            const set = new Set(p.disabledCosts ?? []);
            ids.forEach((id) => (on ? set.delete(id) : set.add(id)));
            p.disabledCosts = [...set];
          })} />
      )}

      {tab === "energia" && (
        <EnergyView e={energy} b={b} prices={current.energyPrices ?? {}}
          onPrice={(id, v) => touch((p) => { p.energyPrices = { ...(p.energyPrices ?? {}) }; if (v === null) delete p.energyPrices[id]; else p.energyPrices[id] = v; })}
          onPickSource={(id) => updateBuilding((x) => { x.heatSource = id; })} />
      )}

      <footer className="mt-10 text-xs text-muted">
        Wyniki są szacunkowe i służą do porównania wariantów. Nie zastępują kosztorysu inwestorskiego ani świadectwa charakterystyki energetycznej.
        Projekty zapisują się tylko w tej przeglądarce.
      </footer>
    </div>
  );
}
