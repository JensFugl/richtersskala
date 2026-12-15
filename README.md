# Kammerkoret Richters Skala — Hjemmeside

## Hosting på GitHub Pages

1. Opret et nyt repository på GitHub
2. Upload alle filer i denne mappe (bevar struktur)
3. Settings → Pages → Branch: main → Save
4. Siden er live på https://<brugernavn>.github.io/<repo-navn>/

## Eget domæne (richtersskala.dk hos one.com)

Filen `CNAME` i roden fortæller GitHub Pages, hvilket domæne siden serveres
på (www.richtersskala.dk — GitHub omdirigerer selv richtersskala.dk dertil).
Derudover skal DNS hos one.com pege på GitHub:

1. Log ind på one.com → Domæner → richtersskala.dk → **DNS-indstillinger**
2. Fjern eksisterende A-records for `@` (roddomænet), og opret disse fire:
   - `@` A `185.199.108.153`
   - `@` A `185.199.109.153`
   - `@` A `185.199.110.153`
   - `@` A `185.199.111.153`
3. Ret/opret `www` som CNAME der peger på `jensfugl.github.io`
   (GitHub omdirigerer selv richtersskala.dk → www.richtersskala.dk)
4. På GitHub: Settings → Pages → tjek at "Custom domain" viser
   www.richtersskala.dk, og slå **Enforce HTTPS** til, når DNS-tjekket er grønt
   (DNS-ændringer kan tage op til et par timer)

## Struktur

- index.html — hjemmesiden (single-file React app). Markup skrives med
  [htm](https://github.com/developit/htm), der ligner JSX men kører direkte i
  browseren uden kompilering: brug `${...}` i stedet for `{...}`, og
  `<${Komponent}>…<//>` for egne komponenter
- concerts.json — koncertdata, opdateres automatisk fra Google-arket (se Koncerter)
- recordings.json, videos.json — afspilningsdata hentet ved load
- assets/vendor/ — React 18.3.1, ReactDOM 18.3.1 og htm 3.1.1, kopieret uændret
  fra npm og serveret fra siden selv, så den ikke afhænger af et eksternt CDN
- assets/ — billeder og logo. Hvert foto findes i to størrelser: `navn.jpg`
  (maks. 2400 px bred) og `navn-1200.jpg` (1200 px bred, til mobil og
  galleri-miniaturer). Nye fotos skal også have begge udgaver
- robots.txt, sitemap.xml — til søgemaskiner
- scripts/sync-concerts.cjs — læser Google-arket og skriver concerts.json
- scripts/prerender.cjs — skriver koncerterne ind i den statiske HTML (se SEO)
- .github/workflows/sync-concerts.yml — kører de to scripts hver nat

## SEO

Titel, beskrivelse, delings-billede (Open Graph) og struktureret data om koret
ligger i `<head>` i index.html. Struktureret data for koncerterne (MusicEvent)
genereres automatisk ud fra concerts.json, så de kan vises i Googles
koncert-/begivenhedsresultater.

Koncerterne skrives også direkte ind i HTML'en i index.html (mellem
`koncerter:start`/`koncerter:end` og i `<script id="events-jsonld">`), så Google
kan se dem uden at køre JavaScript. Samtidig skrives en kopi af concerts.json ind i
`<script id="concerts-data">`, så forsiden viser næste koncert med det samme. Det gør `scripts/prerender.cjs`, som den
natlige koncert-opdatering kører (se Koncerter). Når HTML'en ændres, får
sitemap.xml dagens dato som `lastmod`.

### Google Search Console

For at komme hurtigt i Googles indeks og kunne følge søgeord og placeringer:

1. Gå til https://search.google.com/search-console og tilføj en
   **Domæne**-property for `richtersskala.dk` (dækker både med og uden www)
2. Google giver en TXT-record — opret den under DNS-indstillinger hos one.com
   og tryk **Bekræft**
3. Under **Sitemaps**: indsend `https://www.richtersskala.dk/sitemap.xml`
4. Under **Webadresseinspektion**: indtast `https://www.richtersskala.dk/` og
   tryk **Anmod om indeksering**

## Koncerter

Koncerterne vedligeholdes i Google-arket **Koncert kalender**
(https://docs.google.com/spreadsheets/d/1E2w7kju5AWI8PF-Xs3PpVoBV6vawBXW9xu40Ym5STZs/edit).
Hver nat kl. ca. 4 læser en GitHub Action arket og opdaterer hjemmesiden, hvis
noget er ændret. Overståede koncerter flytter selv til arkivet.

**Regler for arket**

- Første række er overskrifter og skal beholde navnene: *Koncert navn*, *Sted*,
  *Adresse*, *Dato*, *Tid*, *Pris*, *Event Link*, *Billet Link*,
  *Beskrivelse af koncerten*. Rækkefølgen er ligegyldig, og ekstra kolonner
  ignoreres. En kolonne *Udsolgt* (skriv `ja`) markerer en koncert som udsolgt.
- Én koncert pr. række. *Dato* skrives som `24-12-2026`, *Tid* som `19:30` eller
  `16:00-17:00`. Er *Tid* eller *Pris* tom, `-` eller `TBA`, vises "TBA".
- Links skal starte med `https://`. Sporingsparametre fra Facebook (`fbclid`,
  `utm_…`) fjernes automatisk.
- Linjeskift i beskrivelsen vises på siden.
- Arket skal være delt som "Alle med linket kan se" – ellers kan det ikke læses.

**Hvis noget går galt** opretter opdateringen et issue i repositoriet, tildelt
ejeren (GitHub sender en mail): "Koncert-opdateringen fejlede", hvis arket slet
ikke kunne læses (så viser siden de gamle data), eller "Koncert-arket skal
rettes", hvis enkelte rækker ikke kunne vises. Issuet lukker af sig selv, når
en kørsel går igennem uden problemer.

**Opdater med det samme:** GitHub → *Actions* → *Opdater koncerter fra arket*
→ *Run workflow*. Lokalt: `node scripts/sync-concerts.cjs && node scripts/prerender.cjs`
(prerender kræver Playwright med Chromium).
