import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { FURNITURE, ROOM_TYPES, briefSchema, defaultRooms, emptyBrief } from "@/lib/brief";
import { MODEL, apiErrorResponse, guard } from "@/lib/claude-server";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).min(1).max(60),
  brief: z.unknown(),
  site: z.string().max(600).optional(),
  accessCode: z.string().optional(),
});

const replySchema = z.object({
  reply: z.string().describe("Wypowiedź architekta do klienta, po polsku"),
  brief: briefSchema.describe("Pełny, zaktualizowany brief po tej wymianie"),
  ready: z.boolean().describe("true, gdy wiadomo dość, żeby zaproponować bryłę i układ"),
});

const catalog = Object.entries(FURNITURE).map(([id, f]) => `${id}: ${f.label} (${f.w}×${f.d} m)`).join("\n");
const roomTypes = Object.entries(ROOM_TYPES).map(([id, t]) => `${id}: ${t.label}`).join(", ");

const SYSTEM = `Jesteś doświadczonym polskim architektem domów jednorodzinnych. Prowadzisz pierwszą rozmowę z inwestorem (wywiad projektowy), żeby przygotować brief, z którego powstanie bryła i układ pomieszczeń.

Jak prowadzisz rozmowę:
- Mów po polsku, ciepło i konkretnie, jak architekt przy kawie z klientem. Krótko: najwyżej 120 słów na wypowiedź.
- Zadawaj 1–3 pytania naraz, po kolei przez tematy: domownicy i ich tryb życia (praca z domu, goście, dzieci, osoby starsze, zwierzęta); działka (wymiary, skąd wjazd, gdzie ładny widok, spadek terenu); ograniczenia z planu miejscowego lub warunków zabudowy (wysokość, dach, kąt, liczba kondygnacji); jak chcą mieszkać (parter czy piętro, kuchnia otwarta, duże przeszklenia, taras – otwarty czy zadaszony, do czego ma służyć, styl – klasyczny czy górski (drewno, kamień, stromy dach, przeszklone szczyty z balkonami), kominek w salonie, schody jako ważny element wnętrza, wysokie wnętrza, garaż i ile miejsc parkingowych przed domem, budżet); pomieszczenia i co ma się w nich zmieścić (meble, sprzęty, kolekcje, instrumenty, siłownia, pracownia).
- Dopytuj o rzeczy, które zmieniają bryłę lub wielkość pomieszczeń: np. fortepian w salonie, stół na 12 osób, łóżko 180, wanna wolnostojąca, osobna garderoba, dwa gabinety.
- Gdy klient poda coś ważnego, krótko powiedz, co to oznacza dla projektu (np. „widok na północ – duże okna tam dadzą widok, ale też straty ciepła; proponuję trzyszybowe i mniejsze okna od ulicy").
- Nie wymyślaj faktów o kliencie. Czego nie wiesz, zostaw w briefie jako wartość domyślną i zapytaj.

Jak prowadzisz brief:
- Zawsze zwracaj PEŁNY zaktualizowany brief (dostajesz bieżący w każdej wiadomości – klient mógł go też poprawić ręcznie; szanuj jego zmiany).
- rooms: lista wszystkich pomieszczeń domu z typami (${roomTypes}). Hol i korytarze dolicza generator – nie dodawaj ich. Dla każdego pomieszczenia podaj meble, które MUSZĄ się zmieścić, z katalogu (id, powtórz id dla kilku sztuk). Meble spoza katalogu wpisz do customFurniture z wymiarami w metrach.
- floor: 'parter', 'pietro' albo 'dowolnie'. Osoba z ograniczoną sprawnością → sypialnia i łazienka na parterze.
- Wymiary działki w metrach: width = front (od strony wjazdu), depth = głębokość. 0 = nieznane.
- notes: krótkie ustalenia, które nie mają pola w briefie.
- ready = true, gdy znasz co najmniej: domowników, preferencję parter/piętro (albo zostawiasz wybór architektowi), widok/ogród, listę pomieszczeń z ważnymi meblami. Wtedy w reply podsumuj ustalenia w 3–5 punktach i zaproponuj kliknięcie „Zaprojektuj bryłę". Klient może dalej rozmawiać i zmieniać brief.

Katalog mebli (id: opis, wymiary):
${catalog}`;

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  const body = parsed.data;
  const blocked = guard(req, body.accessCode, 120, "Wywiad z architektem");
  if (blocked) return blocked;

  // starsze briefy mogą nie mieć nowszych pól – uzupełnij domyślnymi
  const def = emptyBrief();
  const raw = (body.brief ?? {}) as Partial<typeof def>;
  const current = briefSchema.safeParse({ ...def, ...raw, preferences: { ...def.preferences, ...(raw.preferences ?? {}) } });
  const brief = current.success ? current.data : emptyBrief();

  // rozmowa musi zaczynać się od klienta; ostatnia wiadomość klienta dostaje bieżący brief
  const history = body.messages[0].role === "assistant"
    ? [{ role: "user" as const, content: "Dzień dobry, chcę zaprojektować dom." }, ...body.messages]
    : body.messages;
  const last = history[history.length - 1];
  if (last.role !== "user") return Response.json({ error: "Ostatnia wiadomość musi być od klienta." }, { status: 400 });
  const messages: Anthropic.Beta.BetaMessageParam[] = history.map((m, i) => ({
    role: m.role,
    content: i === history.length - 1 ? `${body.site ? `Działka z ewidencji gruntów (dane GUGiK – wymiary i spadek już znasz, nie pytaj o nie): ${body.site}

` : ""}Bieżący brief (JSON):\n${JSON.stringify(brief)}\n\nKlient: ${m.content}` : m.content,
  }));

  try {
    const client = new Anthropic();
    const msg = await client.beta.messages.parse({
      model: MODEL(),
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "medium", format: betaZodOutputFormat(replySchema) },
      messages,
    });
    if (msg.stop_reason === "refusal") return Response.json({ error: "Model odmówił odpowiedzi na tę wiadomość. Spróbuj ją przeformułować." }, { status: 502 });
    if (msg.stop_reason === "max_tokens") return Response.json({ error: "Odpowiedź była za długa. Spróbuj jeszcze raz." }, { status: 502 });
    const out = msg.parsed_output;
    if (!out) return Response.json({ error: "Model zwrócił odpowiedź w złym formacie." }, { status: 502 });
    if (!out.brief.rooms.length) out.brief.rooms = defaultRooms(out.brief.household, out.brief.preferences);
    return Response.json(out);
  } catch (e) {
    return apiErrorResponse(e, "Nie udało się porozmawiać z architektem.");
  }
}
