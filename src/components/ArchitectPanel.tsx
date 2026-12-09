"use client";
import { useEffect, useRef, useState } from "react";
import { SitePicker } from "./SitePicker";
import { applyContext } from "@/lib/neighbors";
import { Site, siteSummary } from "@/lib/site";
import { Brief, BriefRoom, FURNITURE, FurnitureId, ROOM_TYPES, ROOM_TYPE_IDS, RoomType, defaultRooms, roomRequirement } from "@/lib/brief";
import { fmt } from "@/lib/storage";
import { Card, NumField, SelectField } from "./ui";

export interface ChatMessage { role: "user" | "assistant"; content: string }

export const GREETING: ChatMessage = {
  role: "assistant",
  content:
    "Dzień dobry! Zanim narysuję bryłę, chcę Państwa poznać. Kto będzie mieszkał w domu i jak wygląda zwykły dzień – czy ktoś pracuje z domu, często przyjmujecie gości? I jeszcze: jaką macie działkę – wymiary, skąd jest wjazd i czy jest z niej ładny widok?",
};

const SIDES = [
  { value: "N" as const, label: "Północ" },
  { value: "S" as const, label: "Południe" },
  { value: "E" as const, label: "Wschód" },
  { value: "W" as const, label: "Zachód" },
];

export function ArchitectPanel({ brief, chat, site, onBrief, onChat, onSite, onDesign }: {
  brief: Brief;
  site: Site | undefined;
  onSite: (s: Site | undefined) => void;
  chat: ChatMessage[];
  onBrief: (b: Brief) => void;
  onChat: (c: ChatMessage[]) => void;
  onDesign: () => void;
}) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [notConfigured, setNotConfigured] = useState(false);
  const [code, setCode] = useState("");
  const [ready, setReady] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const messages = chat.length ? chat : [GREETING];

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, busy]);

  async function send(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    const next = [...messages, { role: "user" as const, content: t }];
    onChat(next);
    setInput("");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/architect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-40), brief, site: site ? siteSummary(site) : undefined, accessCode: code || undefined }),
      });
      const data = await res.json().catch(() => ({ error: `Błąd serwera (${res.status}).` }));
      if (!res.ok) {
        if (data.needsCode) setNeedsCode(true);
        if (data.notConfigured) setNotConfigured(true);
        throw new Error(data.error ?? "Nie udało się wysłać wiadomości.");
      }
      onBrief(data.brief as Brief);
      onChat([...next, { role: "assistant", content: data.reply as string }]);
      setReady(!!data.ready);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Card title="Rozmowa z architektem" aside={chat.length > 0 ? (
          <button className="text-xs text-muted hover:text-ink" onClick={() => { if (window.confirm("Zacząć rozmowę od nowa? Brief zostanie.")) { onChat([]); setReady(false); } }}>Zacznij od nowa</button>
        ) : undefined}>
          <div ref={list} className="h-[460px] space-y-3 overflow-y-auto pr-1" aria-live="polite">
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] whitespace-pre-wrap rounded-xl px-3.5 py-2.5 text-sm ${m.role === "user" ? "bg-accent text-white" : "border border-line bg-paper"}`}>
                  {m.content}
                </div>
              </div>
            ))}
            {busy && <div className="text-sm text-muted">Architekt myśli…</div>}
          </div>
          {error && <p className="mt-2 text-sm text-bad">{error}</p>}
          {notConfigured && <p className="mt-1 text-xs text-muted">Bez klucza API możesz wypełnić brief ręcznie po prawej i od razu zaprojektować bryłę.</p>}
          {needsCode && (
            <input className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm" placeholder="Kod dostępu" value={code} onChange={(e) => setCode(e.target.value)} />
          )}
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <textarea
              className="min-h-[44px] flex-1 resize-y rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none focus:border-accent"
              rows={2}
              placeholder="Napisz odpowiedź… (Enter – wyślij, Shift+Enter – nowa linia)"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
              disabled={busy}
            />
            <button type="submit" className="rounded-lg bg-accent px-4 text-sm font-medium text-white disabled:opacity-50" disabled={busy || !input.trim()}>Wyślij</button>
          </form>
        </Card>

        <BriefEditor brief={brief} onBrief={onBrief} site={site} onSite={onSite} />
      </div>

      <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${ready ? "border-accent bg-accent-soft" : "border-line bg-white"}`}>
        <p className="text-sm">
          {ready
            ? "Architekt ma już dość informacji. Możesz zaprojektować bryłę – i wrócić tu, żeby coś zmienić."
            : "Bryłę możesz zaprojektować w każdej chwili – im więcej ustalisz w rozmowie, tym trafniejsza propozycja."}
        </p>
        <button className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white" onClick={onDesign}>Zaprojektuj bryłę i układ →</button>
      </div>
    </div>
  );
}

function BriefEditor({ brief, onBrief, site, onSite }: { brief: Brief; onBrief: (b: Brief) => void; site: Site | undefined; onSite: (s: Site | undefined) => void }) {
  const upd = (fn: (b: Brief) => void) => { const n = structuredClone(brief); fn(n); onBrief(n); };
  const h = brief.household, p = brief.plot, r = brief.rules, pr = brief.preferences;
  const totalMin = brief.rooms.reduce((a, x) => a + roomRequirement(x).minArea, 0);

  return (
    <Card title="Brief – notatki architekta" aside={<span className="text-xs text-muted">Uzupełnia się z rozmowy; możesz poprawiać</span>}>
      <div className="max-h-[560px] space-y-5 overflow-y-auto pr-1">
        <Section title="Domownicy">
          <NumField label="Dorośli" step={1} value={h.adults} onChange={(v) => upd((b) => { b.household.adults = Math.round(v); })} />
          <NumField label="Dzieci" step={1} value={h.children} onChange={(v) => upd((b) => { b.household.children = Math.round(v); })} />
          <NumField label="Praca z domu (osoby)" step={1} value={h.workFromHome} onChange={(v) => upd((b) => { b.household.workFromHome = Math.round(v); })} />
          <Check label="Często goście" value={h.guestsOften} onChange={(v) => upd((b) => { b.household.guestsOften = v; })} />
          <Check label="Osoba o ograniczonej sprawności" value={h.reducedMobility} onChange={(v) => upd((b) => { b.household.reducedMobility = v; })} />
        </Section>

        <Section title="Działka">
          <SitePicker site={site} onSite={onSite} entrance={p.entranceSide} onApplyRules={(ctx) => onBrief(applyContext(brief, ctx, true))} />
          <NumField label="Szerokość (front)" unit="m" value={p.width} onChange={(v) => upd((b) => { b.plot.width = v; })} hint="0 = nieznana" />
          <NumField label="Głębokość" unit="m" value={p.depth} onChange={(v) => upd((b) => { b.plot.depth = v; })} />
          <SelectField label="Wjazd od" value={p.entranceSide} onChange={(v) => upd((b) => { b.plot.entranceSide = v; })} options={SIDES} />
          <SelectField label="Widok na" value={p.viewSide} onChange={(v) => upd((b) => { b.plot.viewSide = v; })} options={[{ value: "brak" as const, label: "Brak szczególnego" }, ...SIDES]} />
        </Section>

        <Section title="Plan miejscowy / WZ">
          <SelectField label="Dach" value={r.roofType} onChange={(v) => upd((b) => { b.rules.roofType = v; })}
            options={[{ value: "dowolny", label: "Dowolny" }, { value: "dwuspadowy", label: "Dwuspadowy" }, { value: "czterospadowy", label: "Czterospadowy" }, { value: "jednospadowy", label: "Jednospadowy" }, { value: "plaski", label: "Płaski" }]} />
          <NumField label="Kąt dachu od" unit="°" step={1} value={r.minPitch} onChange={(v) => upd((b) => { b.rules.minPitch = v; })} hint="0 = bez limitu" />
          <NumField label="Kąt dachu do" unit="°" step={1} value={r.maxPitch} onChange={(v) => upd((b) => { b.rules.maxPitch = v; })} />
          <NumField label="Max wysokość" unit="m" step={0.5} value={r.maxRidgeHeight} onChange={(v) => upd((b) => { b.rules.maxRidgeHeight = v; })} />
          <NumField label="Max kondygnacji" step={1} value={r.maxStoreys} onChange={(v) => upd((b) => { b.rules.maxStoreys = Math.round(v); })} />
        </Section>

        <Section title="Jak chcą mieszkać">
          <SelectField label="Kondygnacje" value={pr.storeys} onChange={(v) => upd((b) => { b.preferences.storeys = v; })}
            options={[{ value: "dowolnie", label: "Decyduje architekt" }, { value: "parterowy", label: "Parterowy" }, { value: "poddasze", label: "Z poddaszem" }, { value: "pietrowy", label: "Piętrowy" }]} />
          <SelectField label="Bryła" value={pr.shape} onChange={(v) => upd((b) => { b.preferences.shape = v; })}
            options={[{ value: "dowolny", label: "Decyduje architekt" }, { value: "prostokat", label: "Prostokąt" }, { value: "L", label: "Litera L" }, { value: "T", label: "Litera T" }, { value: "U", label: "Litera U" }]} />
          <SelectField label="Garaż" value={pr.garage} onChange={(v) => upd((b) => { b.preferences.garage = v; })}
            options={[{ value: 0, label: "Bez garażu" }, { value: 1, label: "1 stanowisko" }, { value: 2, label: "2 stanowiska" }]} />
          <SelectField label="Taras" value={pr.terrace ?? "otwarty"} onChange={(v) => upd((b) => { b.preferences.terrace = v; })}
            options={[{ value: "otwarty" as const, label: "Otwarty" }, { value: "zadaszony" as const, label: "Zadaszony" }, { value: "brak" as const, label: "Bez tarasu" }]} />
          <SelectField label="Schody" value={pr.stairs} onChange={(v) => upd((b) => { b.preferences.stairs = v; })}
            options={[{ value: "zwykle", label: "Zwykłe" }, { value: "reprezentacyjne", label: "Reprezentacyjne (szersze)" }]} />
          <SelectField label="Budżet" value={pr.budget} onChange={(v) => upd((b) => { b.preferences.budget = v; })}
            options={[{ value: "ekonomiczny", label: "Ekonomiczny" }, { value: "sredni", label: "Średni" }, { value: "wysoki", label: "Wysoki" }]} />
          <Check label="Duże przeszklenia na widok" value={pr.bigWindows} onChange={(v) => upd((b) => { b.preferences.bigWindows = v; })} />
          <NumField label="Miejsca parkingowe przed domem" step={1} value={pr.parking ?? 2} onChange={(v) => upd((b) => { b.preferences.parking = Math.max(0, Math.min(4, Math.round(v))); })} />
          <SelectField label="Styl" value={pr.style ?? "klasyczny"} onChange={(v) => upd((b) => { b.preferences.style = v; })}
            options={[{ value: "klasyczny" as const, label: "Klasyczny" }, { value: "gorski" as const, label: "Górski (drewno, kamień, stromy dach)" }]} />
          <Check label="Kominek w salonie" value={!!pr.fireplace} onChange={(v) => upd((b) => { b.preferences.fireplace = v; })} />
          <Check label="Kuchnia otwarta" value={pr.openKitchen} onChange={(v) => upd((b) => { b.preferences.openKitchen = v; })} />
          <Check label="Wysokie wnętrza (3,3 m)" value={pr.highCeilings} onChange={(v) => upd((b) => { b.preferences.highCeilings = v; })} />
        </Section>

        <div>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">Pomieszczenia i meble</h3>
            <span className="num text-xs text-muted">min. {fmt(totalMin, 0)} m² bez komunikacji</span>
          </div>
          <ul className="space-y-2">
            {brief.rooms.map((room, i) => <RoomRow key={i} room={room} onChange={(x) => upd((b) => { if (x) b.rooms[i] = x; else b.rooms.splice(i, 1); })} />)}
          </ul>
          <div className="mt-2 flex flex-wrap gap-2">
            <select className="rounded-lg border border-line bg-white px-3 py-2 text-sm" value="" onChange={(e) => {
              const t = e.target.value as RoomType;
              if (!t) return;
              upd((b) => { b.rooms.push({ type: t, name: ROOM_TYPES[t].label, floor: ROOM_TYPES[t].defaultFloor, furniture: [...ROOM_TYPES[t].furniture], customFurniture: [], notes: "" }); });
            }}>
              <option value="">+ Dodaj pomieszczenie…</option>
              {ROOM_TYPE_IDS.map((t) => <option key={t} value={t}>{ROOM_TYPES[t].label}</option>)}
            </select>
            <button className="rounded-lg border border-line bg-white px-3 py-2 text-sm text-muted hover:text-ink"
              onClick={() => upd((b) => { b.rooms = defaultRooms(b.household, b.preferences); })}>Zestaw typowy dla domowników</button>
          </div>
        </div>

        {brief.notes.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-semibold">Inne ustalenia</h3>
            <ul className="list-disc pl-5 text-sm text-muted">{brief.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          </div>
        )}
      </div>
    </Card>
  );
}

function RoomRow({ room, onChange }: { room: BriefRoom; onChange: (r: BriefRoom | null) => void }) {
  const req = roomRequirement(room);
  const set = (fn: (r: BriefRoom) => void) => { const n = structuredClone(room); fn(n); onChange(n); };
  return (
    <li className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="min-w-0 flex-1 rounded-md border border-line px-2 py-1 text-sm font-medium" value={room.name} onChange={(e) => set((r) => { r.name = e.target.value; })} aria-label="Nazwa pomieszczenia" />
        <select className="rounded-md border border-line bg-white px-2 py-1 text-xs" value={room.floor} onChange={(e) => set((r) => { r.floor = e.target.value as BriefRoom["floor"]; })} aria-label="Kondygnacja">
          <option value="parter">parter</option><option value="pietro">piętro</option><option value="dowolnie">dowolnie</option>
        </select>
        <span className="num whitespace-nowrap text-xs text-muted" title={`Z mebli: ${req.fromFurniture} m², min. szerokość ${req.minWidth} m`}>min. {fmt(req.minArea, 1)} m²</span>
        <button className="text-xs text-bad" onClick={() => onChange(null)} aria-label={`Usuń ${room.name}`}>Usuń</button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {room.furniture.map((id, k) => (
          <span key={k} className="inline-flex items-center gap-1 rounded-full bg-paper px-2 py-0.5 text-xs">
            {FURNITURE[id]?.label ?? id}
            <button className="text-muted hover:text-bad" aria-label="Usuń mebel" onClick={() => set((r) => { r.furniture.splice(k, 1); })}>×</button>
          </span>
        ))}
        {room.customFurniture.map((c, k) => (
          <span key={`c${k}`} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs">
            {c.name} {c.width}×{c.depth} m
            <button className="text-muted hover:text-bad" aria-label="Usuń mebel" onClick={() => set((r) => { r.customFurniture.splice(k, 1); })}>×</button>
          </span>
        ))}
        <select className="rounded-full border border-dashed border-line bg-white px-2 py-0.5 text-xs text-muted" value="" onChange={(e) => {
          const id = e.target.value as FurnitureId;
          if (id) set((r) => { r.furniture.push(id); });
        }} aria-label="Dodaj mebel">
          <option value="">+ mebel</option>
          {(Object.keys(FURNITURE) as FurnitureId[]).map((id) => <option key={id} value={id}>{FURNITURE[id].label}</option>)}
        </select>
      </div>
      {room.notes && <p className="mt-1 text-xs text-muted">{room.notes}</p>}
    </li>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </div>
  );
}

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 self-end pb-2 text-sm">
      <input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={value} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
