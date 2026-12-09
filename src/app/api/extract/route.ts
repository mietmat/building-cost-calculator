import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { extractionSchema } from "@/lib/extraction-schema";
import { MODEL, apiErrorResponse, guard } from "@/lib/claude-server";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({
  fileName: z.string().max(300),
  pdfBase64: z.string().optional(),
  text: z.string().max(400_000).optional(),
  images: z.array(z.string()).max(8).optional(),
  accessCode: z.string().optional(),
});

const SYSTEM = `Jesteś inżynierem budownictwa. Analizujesz polski projekt budowlany lub architektoniczny (opis techniczny, zestawienia powierzchni, rzuty, przekroje, elewacje).
Wyciągnij dane potrzebne do kosztorysu i obliczeń energetycznych. Zasady:
- Podawaj tylko wartości, które są w dokumencie albo wynikają z niego wprost (np. obwód z wymiarów rzutu). Jeśli coś szacujesz, dopisz to w notes.
- Jednostki: m, m², m³, W/(m²K). Grubości warstw w metrach.
- Powierzchnia użytkowa to suma pomieszczeń bez garażu, chyba że dokument mówi inaczej. Garaż opisz w notes.
- Strefę klimatyczną ustal z lokalizacji wg PN-EN 12831, jeśli jest podana.
- Notatki pisz po polsku, krótko.
Odpowiedz w podanym formacie JSON.`;

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  const body = parsed.data;
  const blocked = guard(req, body.accessCode, 10, "Import PDF");
  if (blocked) return blocked;

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (body.pdfBase64) {
    content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: body.pdfBase64 } });
  }
  if (body.text) {
    content.push({ type: "text", text: `Tekst wyciągnięty z PDF „${body.fileName}”:\n\n${body.text}` });
  }
  for (const img of body.images ?? []) {
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: img } });
  }
  if (content.length === 0) return Response.json({ error: "Brak treści do analizy." }, { status: 400 });
  content.push({ type: "text", text: "Wyciągnij dane budynku z tego projektu." });

  try {
    const client = new Anthropic();
    const msg = await client.beta.messages.parse({
      model: MODEL(),
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { format: betaZodOutputFormat(extractionSchema) },
      messages: [{ role: "user", content }],
    });
    if (msg.stop_reason === "refusal") return Response.json({ error: "Model odmówił analizy tego pliku." }, { status: 502 });
    if (!msg.parsed_output) return Response.json({ error: "Model zwrócił dane w złym formacie." }, { status: 502 });
    return Response.json({ extraction: msg.parsed_output });
  } catch (e) {
    return apiErrorResponse(e, "Nie udało się przeanalizować pliku.");
  }
}
