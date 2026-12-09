import Anthropic from "@anthropic-ai/sdk";

/** Model z konfiguracji (ANTHROPIC_MODEL); domyślny jak w .env.example. */
export const MODEL = () => process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

// prosty limit zapytań w pamięci instancji
const hits = new Map<string, number[]>();

/** Sprawdza klucz API, kod dostępu i limit zapytań; zwraca odpowiedź błędu albo null. */
export function guard(req: Request, accessCode: string | undefined, perHour: number, what: string): Response | null {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: `${what} nie jest skonfigurowany (brak ANTHROPIC_API_KEY na serwerze).`, notConfigured: true }, { status: 503 });
  }
  if (process.env.ACCESS_CODE && accessCode !== process.env.ACCESS_CODE) {
    return Response.json({ error: "Nieprawidłowy kod dostępu.", needsCode: true }, { status: 401 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = `${what}|${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60 * 60 * 1000);
  recent.push(now);
  hits.set(key, recent);
  if (recent.length > perHour) return Response.json({ error: "Za dużo zapytań. Spróbuj za godzinę." }, { status: 429 });
  return null;
}

export function apiErrorResponse(e: unknown, fallback: string): Response {
  if (e instanceof Anthropic.RateLimitError) return Response.json({ error: "Limit zapytań do Claude wyczerpany – spróbuj za chwilę." }, { status: 429 });
  if (e instanceof Anthropic.AuthenticationError) return Response.json({ error: "Nieprawidłowy klucz ANTHROPIC_API_KEY na serwerze." }, { status: 502 });
  if (e instanceof Anthropic.APIError) return Response.json({ error: `Błąd API (${e.status}): ${e.message}` }, { status: 502 });
  return Response.json({ error: fallback }, { status: 502 });
}
