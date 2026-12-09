# Kalkulator kosztów budowy i energii

Aplikacja webowa, która na podstawie **PDF projektu domu** szacuje:

1. **Koszt inwestycyjny całej budowy**: kosztorys elementowy (roboty ziemne, fundamenty, ściany, stropy, dach, stolarka, elewacja, instalacje, źródło ciepła, PV, wykończenie) z podziałem na etapy SSO / SSZ / deweloperski / pod klucz, z rezerwą i VAT.
2. **Zapotrzebowanie na energię**: straty ciepła, uproszczona metoda miesięczna, EU / EK / EP i sprawdzenie limitu WT 2021, moc grzewcza.
3. **Bryła 3D i układ pomieszczeń**: wybór bryły (prostokąt, L, T, U), wymiary, dach i kondygnacje; aplikacja proponuje pomieszczenia wg zasad projektowania (strefy dzienna/nocna, obsługa od wejścia, okna ≥ 1/8 podłogi, skosy na poddaszu) i przenosi geometrię do kosztorysu.
4. **Koszty eksploatacji**: porównanie 6 źródeł ciepła: koszt roczny, nakład inwestycyjny i koszt cyklu życia (LCC) w 20 lat.

Dane z PDF odczytuje Claude (Anthropic API). Użytkownik sprawdza je i poprawia, zanim zostaną użyte. Każdą cenę jednostkową i cenę energii można nadpisać.

> Następca projektów `BuildingEnergyCalculator` (.NET) i `BuildingEnergyCalculator_client` (Angular).

## Uruchomienie lokalne

```bash
npm install
cp .env.example .env.local   # wpisz ANTHROPIC_API_KEY
npm run dev                  # http://localhost:3000
npm test                     # testy silnika obliczeń
```

Bez klucza API aplikacja działa normalnie, poza importem PDF (dane wpisuje się wtedy ręcznie).

## Wdrożenie (Vercel)

1. Zaimportuj repozytorium na https://vercel.com/new.
2. W *Environment Variables* dodaj `ANTHROPIC_API_KEY`. Opcjonalnie dodaj `ACCESS_CODE`, żeby obcy nie zużywali Twojego limitu API.
3. Kliknij Deploy.

## Struktura

| Ścieżka | Zawartość |
|---|---|
| `src/lib/model.ts` | model budynku, przykład, uzupełnianie brakujących danych |
| `src/lib/reference.ts` | dane klimatyczne stref, limity WT 2021, źródła ciepła, ceny energii |
| `src/lib/energy.ts` | U z warstw, straty ciepła, metoda miesięczna, EP, LCC |
| `src/lib/costs.ts` | kosztorys elementowy i ceny jednostkowe |
| `src/lib/massing.ts` | bryły (prostokąt, L, T, U), propozycja układu pomieszczeń, parametry bryły |
| `src/components/MassingViewer.tsx` | podgląd 3D (three.js): bryła z dachem i rzuty kondygnacji |
| `src/app/api/extract` | analiza PDF przez Claude (structured output) |
| `src/lib/pdf-client.ts` | przygotowanie PDF w przeglądarce (duże pliki: tekst i rysunki) |
| `tests/` | testy jednostkowe obliczeń |

## Ograniczenia (v0.1)

- Ceny i dane klimatyczne są orientacyjne (2026). Przed użyciem komercyjnym zweryfikuj je, np. z cennikami Sekocenbud.
- Metoda energetyczna jest uproszczona i nie zastępuje świadectwa charakterystyki energetycznej.
- Projekty zapisują się w przeglądarce (localStorage).

## Plan

- [ ] Konta użytkowników i baza (Postgres): projekty w chmurze, udostępnianie
- [ ] Eksport raportu do PDF
- [ ] Ceny z bazy, aktualizowane kwartalnie, i współczynniki wojewódzkie
- [ ] Pełna metoda wg rozporządzenia w sprawie świadectw (chłodzenie, c.w.u. z cyrkulacją)
- [ ] Warstwy dachu i podłogi, mostki cieplne liniowe
