import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { extractionSchema } from "@/lib/extraction-schema";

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
Zawsze odpowiadaj wywołaniem narzędzia save_building.`;

// prosty limit zapytań w pamięci instancji
const hits = new Map<string, number[]>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60 * 60 * 1000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 10;
}

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: "Import PDF nie jest skonfigurowany (brak ANTHROPIC_API_KEY na serwerze)." }, { status: 503 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  const body = parsed.data;

  if (process.env.ACCESS_CODE && body.accessCode !== process.env.ACCESS_CODE) {
    return Response.json({ error: "Nieprawidłowy kod dostępu.", needsCode: true }, { status: 401 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (rateLimited(ip)) return Response.json({ error: "Za dużo zapytań. Spróbuj za godzinę." }, { status: 429 });

  const content: Anthropic.Messages.ContentBlockParam[] = [];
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

  const inputSchema = z.toJSONSchema(extractionSchema) as Anthropic.Messages.Tool.InputSchema;

  try {
    const client = new Anthropic();
    const msg = await client.messages.create({
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
      max_tokens: 4000,
      system: SYSTEM,
      tools: [{ name: "save_building", description: "Zapisz dane budynku wyciągnięte z projektu", input_schema: inputSchema }],
      tool_choice: { type: "tool", name: "save_building" },
      messages: [{ role: "user", content }],
    });
    const tool = msg.content.find((c) => c.type === "tool_use");
    if (!tool || tool.type !== "tool_use") return Response.json({ error: "Model nie zwrócił danych." }, { status: 502 });
    const result = extractionSchema.safeParse(tool.input);
    if (!result.success) return Response.json({ error: "Model zwrócił dane w złym formacie." }, { status: 502 });
    return Response.json({ extraction: result.data });
  } catch (e) {
    const message = e instanceof Anthropic.APIError ? `Błąd API (${e.status}): ${e.message}` : "Nie udało się przeanalizować pliku.";
    return Response.json({ error: message }, { status: 502 });
  }
}
