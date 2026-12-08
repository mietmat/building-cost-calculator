"use client";
/**
 * Przygotowanie PDF w przeglądarce. Małe pliki wysyłamy w całości (Claude czyta PDF natywnie).
 * Duże projekty (limit żądania na hostingu ~4,5 MB) zamieniamy na tekst + podgląd stron z rysunkami.
 */
const DIRECT_LIMIT = 3 * 1024 * 1024;
const MAX_TEXT = 300_000;
const MAX_IMAGES = 6;

export interface PreparedPdf {
  fileName: string;
  pdfBase64?: string;
  text?: string;
  images?: string[];
  pages: number;
  mode: "pdf" | "tekst+obrazy";
}

export async function preparePdf(file: File, onProgress?: (msg: string) => void): Promise<PreparedPdf> {
  const buf = await file.arrayBuffer();
  if (file.size <= DIRECT_LIMIT) {
    return { fileName: file.name, pdfBase64: toBase64(buf), pages: 0, mode: "pdf" };
  }

  onProgress?.("Duży plik – wyciągam tekst i rysunki…");
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: buf }).promise;

  let text = "";
  const lowTextPages: number[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    onProgress?.(`Czytam stronę ${i}/${doc.numPages}…`);
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const pageText = tc.items.map((it) => ("str" in it ? it.str : "")).join(" ").replace(/\s+/g, " ").trim();
    if (pageText.length < 400) lowTextPages.push(i);
    if (text.length < MAX_TEXT) text += `\n\n--- strona ${i} ---\n${pageText}`;
  }

  // strony z małą ilością tekstu to zwykle rysunki (rzuty, przekroje)
  const images: string[] = [];
  for (const i of lowTextPages.slice(0, MAX_IMAGES)) {
    onProgress?.(`Renderuję rysunek ze strony ${i}…`);
    const page = await doc.getPage(i);
    const vp0 = page.getViewport({ scale: 1 });
    const scale = Math.min(1568 / Math.max(vp0.width, vp0.height), 2.5);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    images.push(canvas.toDataURL("image/jpeg", 0.7).split(",")[1]);
  }

  return { fileName: file.name, text: text.slice(0, MAX_TEXT), images, pages: doc.numPages, mode: "tekst+obrazy" };
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
