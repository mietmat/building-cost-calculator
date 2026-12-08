"use client";
import { useRef, useState } from "react";
import { preparePdf } from "@/lib/pdf-client";
import type { Extraction } from "@/lib/extraction-schema";
import { Card } from "./ui";

export function ImportPdf({ onExtracted, onSkip }: { onExtracted: (x: Extraction, fileName: string) => void; onSkip: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const [drag, setDrag] = useState(false);
  const [lastFile, setLastFile] = useState<File | null>(null);

  async function handle(file: File) {
    setError(null);
    setLastFile(file);
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("To nie jest plik PDF.");
      return;
    }
    try {
      setStatus("Przygotowuję plik…");
      const prepared = await preparePdf(file, setStatus);
      setStatus("Claude analizuje projekt – to trwa zwykle 20–60 s…");
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...prepared, accessCode: code || undefined }),
      });
      const data = await res.json().catch(() => ({ error: `Błąd serwera (${res.status}).` }));
      if (!res.ok) {
        if (data.needsCode) setNeedsCode(true);
        if (res.status === 413) throw new Error("Plik jest za duży dla serwera.");
        throw new Error(data.error ?? "Nie udało się przeanalizować pliku.");
      }
      onExtracted(data.extraction as Extraction, file.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStatus(null);
    }
  }

  return (
    <Card title="1. Wgraj projekt budynku (PDF)">
      <p className="mb-4 text-sm text-muted">
        Projekt budowlany lub katalogowy: opis techniczny, zestawienie powierzchni, rzuty i przekroje.
        Claude odczyta z niego powierzchnie, kubaturę, przegrody i stolarkę. Wszystko sprawdzisz i poprawisz w następnym kroku.
      </p>
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) handle(f); }}
        className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${drag ? "border-accent bg-accent-soft" : "border-line"}`}
      >
        {status ? (
          <div className="flex items-center gap-3 text-sm"><span className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />{status}</div>
        ) : (
          <>
            <p className="mb-3 text-sm">Przeciągnij tutaj plik PDF albo</p>
            <button className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90" onClick={() => input.current?.click()}>
              Wybierz plik
            </button>
            <input ref={input} type="file" accept="application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handle(f); e.target.value = ""; }} />
          </>
        )}
      </div>
      {needsCode && (
        <div className="mt-4 flex items-end gap-2">
          <label className="block flex-1 text-sm">
            <span className="mb-1 block text-muted">Kod dostępu do analizy PDF</span>
            <input className="w-full rounded-lg border border-line px-3 py-2" value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <button className="rounded-lg border border-line px-4 py-2 text-sm" disabled={!lastFile} onClick={() => lastFile && handle(lastFile)}>Spróbuj ponownie</button>
        </div>
      )}
      {error && <p className="mt-4 rounded-lg bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
      <div className="mt-4 text-sm">
        <button className="text-accent underline underline-offset-2" onClick={onSkip}>Nie mam PDF – wpiszę dane ręcznie (zacznij od przykładowego domu)</button>
      </div>
    </Card>
  );
}
