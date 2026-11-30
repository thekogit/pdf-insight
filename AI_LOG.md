# Dziennik pracy z AI (`AI_LOG.md`)

Dokumentacja procesu tworzenia aplikacji **PDF Insight** z wykorzystaniem narzędzi AI, zgodnie z wymaganiami zadania rekrutacyjnego.

---

## 1. Użyte narzędzia i modele

- **Środowisko / asystent kodowania:** Antigravity IDE (planowanie architektury, implementacja, refaktoring, testy).
- **Weryfikacja i testowanie:**
  - `Vitest` (testy jednostkowe schematu Zod, sanityzacji promptów, reguł SSRF oraz Cloudflare Workera).
  - Zautomatyzowana przeglądarka (Playwright / subagent przeglądarkowy) do testów E2E na pliku `Test_PDF_Insight_umowa_14-2026.pdf`, weryfikacji responsywności `360px` oraz pomiaru czasu odpowiedzi.
  - Panel 4 niezależnych subagentów audytujących bezpieczeństwo (`sec-secrets-git`, `sec-xss-client`, `sec-worker-cors-dos`, `sec-prompt-injection`).
- **Modele produkcyjne i testowe:**
  - **Groq (domyślny backend demo):** `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b` (Vision OCR), oraz testowo `allam-2-7b`.
  - **Lokalny model (LM Studio `127.0.0.1:1234`):** `spark-x2.6-4b-uncensored-gsq-rco` do weryfikacji odporności parsera/koercji na mniejszych modelach lokalnych.

---

## 2. Kluczowe prompty użyte podczas pracy

1. **Projekt architektury i bezpieczeństwo klucza API:**
   > „Zaprojektuj aplikację PDF Insight (React + Vite + TypeScript strict + GitHub Pages) z proxy na Cloudflare Workers, aby klucz API nigdy nie trafił do kodu frontendu ani historii Git. Oddziel metadane przetwarzania (`ocrPages`, `chunks`, `injectionDetected`) od czystego schematu JSON z sekcji 04.”

2. **Obrona przed prompt injection oraz obsługa skanów bez warstwy tekstowej:**
   > „Przeanalizuj `Test_PDF_Insight_umowa_14-2026.pdf` pod kątem nietypowych elementów. Zabezpiecz pipeline przed ukrytą instrukcją na stronie 4 (izolacja danych tagami `<pdf_page>`, ucieczka tagów zamykających i twarde nadpisanie `fileName`/`pages` z metadanych PDF) oraz dodaj renderowanie stron bez warstwy tekstowej do `<canvas>` JPEG i OCR wizyjny dla strony 11.”

3. **Odporność na limity darmowego API (8 000 TPM) i słabsze modele lokalne/BYOK:**
   > „Zoptymalizuj podział na fragmenty pod limit 8 000 tokenów/min na model w darmowym planie Groq, dodaj obsługę własnych kluczy API (w tym lokalnego LM Studio na `127.0.0.1:1234`) oraz napisz deterministyczny sanitizer `coerceAndValidateInsight`, dzięki któremu nawet małe modele (np. 4B–7B) zwracają poprawny JSON bez zmyślania faktów.”

4. **Typografia, motyw Obsidian Minimal i audyt bezpieczeństwa:**
   > „Zastosuj motyw Obsidian Minimal z niebieskim akcentem, self-hosted fonty `Apfel Grotezk`, `Lunchtype` i `Basically A Mono` oraz sekwencję startową inspirowaną `estherramon.com`. Na koniec przeprowadź wieloagentowy audyt bezpieczeństwa (sekrety, XSS, CORS/SSRF, prompt injection).”

---

## 3. Gdzie AI się pomyliło i jak to poprawiłem

| Problem / błąd wyjściowy | Jak wykryto | Rozwiązanie |
| --- | --- | --- |
| **Przestarzałe lub niedostępne ID modeli Groq oraz limit 8k TPM / 1k OTPM** — wstępna propozycja `llama-3.3-70b-versatile` / `llama-4-scout` nie była dostępna na koncie, a wysłanie 3 fragmentów + merge na jeden model przekroczyło limit `8 000 TPM` (i `1 000 OTPM` dla `qwen3.8-27b`), powodując błędy `429`/`502` powyżej 30 s. | Zapytanie do `/openai/v1/models`, pomiary nagłówków `x-ratelimit-*` oraz test E2E w przeglądarce. | Podział na **2 fragmenty** po maks. `12 000` znaków na niezależnych pulach `openai/gpt-oss-120b` i `openai/gpt-oss-20b`, deterministyczne scalenie tablic (`entities`, `amounts`, `dates`, `keywords`) oraz lekka synteza podsumowania (`~650` tokenów). Czas analizy 12-stronicowej umowy spadł z >30 s do **7,10 s**. |
| **Fałszywy błąd `402` przy limicie zapytań Groq** — komunikaty `413`/`429` z Groq zawierają URL `https://console.groq.com/settings/billing`, co uruchamiało zbyt ogólny regex `/billing/i`. | Test E2E w przeglądarce przy ponawianiu żądania. | Zawężono wykrywanie braku środków wyłącznie do statusu `402` lub wyrażeń `add usage credits` / `insufficient_quota`. |
| **Regresja w `gpt-oss-20b` przy `strict: true` JSON Schema** — model wstawiał `pages: null` lub `language: "Polish"` na pojedynczym fragmencie, przez co walidator API odrzucał odpowiedź błędem `400`. | Bezpośredni test wywołania API dla fragmentu umowy. | Usunięto `fileName` i `pages` ze schematu wysyłanego do LLM (pola są nadpisywane po stronie serwera z wiarygodnych metadanych PDF), a przed walidacją Zod dodano `coerceAndValidateInsight`. |
| **Błędy UI na wąskim ekranie `360px`** — tooltip `?` ucinał się o `22px` po lewej, `onMouseEnter` ścigał się z `onClick`, a wysuwany panel historii zasłaniał tooltip (`z-index`). | Zautomatyzowany test przeglądarkowy w rozdzielczości `360×740`. | Rozdzielono stan `helpOpen` i `helpPinned`, podniesiono `z-index` nagłówka ponad drawer i zakotwiczono mobilny popover do prawej krawędzi viewportu. |
| **Niedomknięty regex ucieczki XML** — `FENCE_TAG_RE` zostawiał znak `>` przy neutralizacji `</pdf_page>`. | Test jednostkowy w Vitest (`schema.test.ts`). | Poprawiono wyrażenie na `/<\s*(\/?)\s*(pdf_page|document_data)([^>]*)>/gi`. |

---

## 4. Mapa kodu (zrozumienie każdej warstwy)

- `src/lib/schema.ts` — pojedyncze źródło prawdy dla schematu JSON z sekcji 04 (`PdfInsightSchema`), żądania `/analyze` i odpowiedzi `{ result, meta }`.
- `src/lib/chunker.ts` — usuwanie powtarzających się nagłówków/stopek, bezpieczne opakowanie stron w `<pdf_page>` (neutralizacja wstrzykniętych tagów) oraz wykrywanie prób prompt injection.
- `src/lib/coerce.ts` — deterministyczna normalizacja surowego wyjścia mniejszych modeli (usuwanie `<think>`, bloków markdown, konwersja dat `DD.MM.YYYY` → `YYYY-MM-DD`, walut `zł` → `PLN`) przed ścisłą walidacją Zod.
- `src/lib/pdf.ts` — walidacja po stronie klienta (rozmiar `<= 10 MB`, nagłówek `%PDF-`), ekstrakcja tekstu przez `pdfjs-dist` oraz renderowanie stron bez warstwy tekstowej na `<canvas>` JPEG.
- `src/api/analyze.ts` i `src/api/localModel.ts` — klient HTTP do Workera (klucz BYOK trzymany wyłącznie w pamięci RAM) oraz bezpośrednia komunikacja z modelami lokalnymi pod zweryfikowanym adresem `http://127.0.0.1` / `localhost`.
- `worker/src/index.ts` i `worker/src/groq.ts` — bezstanowe proxy na Cloudflare Workers: ścisły CORS, limit zapytań per IP, limit rozmiaru body (`4,5 MB`), rejestr dozwolonych adresów AI (ochrona przed SSRF), redakcja kluczy w błędach oraz 1 automatyczna ponowna próba przy błędzie walidacji.
- `src/components/*` — interfejs Obsidian Minimal + niebieski akcent, intro startowe (`IntroChoreography.tsx`), lista historii (`HistorySidebar.tsx`), menu dostawców z ikonami i tooltipem `?` (`ApiKeyControl.tsx`) oraz widok wyników/JSON (`InsightView.tsx`).
