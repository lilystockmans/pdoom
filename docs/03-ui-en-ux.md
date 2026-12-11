# p-doom.be: UI/UX-ontwerp & Wireframes (100% SyntraPXL Huisstijl)

## 1. Merkidentiteit & routekaart

**p-doom.be** hanteert volledig de visuele huisstijl van **SyntraPXL** (`https://www.syntrapxl.be`) en vermeldt overal duidelijk dat de applicatie een initiatief is van de cursisten van de opleiding **"Full stack & AI automation developer"** van **SyntraPXL**.

| Route | Paginatitel | Doel |
|---|---|---|
| `/` | **Nu** | SyntraPXL-hero met donker `#22262D` aftelklok-blok (`T50 = 6.3j`, ca. 2032), felrood `#FF3521` **"De Stem van het Volk" (JA / NEE)** rechtsboven in de kijker, dieprood `#920000` vergelijkingsblok *Volk vs. Nieuwsmodel*, de 4-scenario verdeling (10-jaarshorizon `2026 - 2036`, som `100.0%`), een **Kurzgesagt + AI-2027 verdiepingsblok**, pill-zoekbalk en de 9 uitklapbare thema's |
| `/verloop` | **Verloop** | Interactieve tijdslijn vanaf `2023-01-01` tot heden met alle 4 scenario-lijnen, het verloop van `T50`, bereikfilters (`Laatste jaar`, `Sinds 2023`) en klikbare mijlpalen |
| `/methode` | **Methode** | Transparantiepagina: volledige uitleg en formules van het Competing-Risks model, bronweging, 9 thema's, huidige promptversie, ijkset-score, interactieve driver-simulator en opleidingskader *Full stack & AI automation developer* |
| `/stem` | **Stem mee** | Mobiel-first 1-tik JA/NEE stembriefje (via QR-code in krant of klas) met directe feedback op `p(doom)` en `T50` |
| `/stem/{groep}` | **Stem mee (Groep)** | Specifiek stemformulier voor een krantenactie (bv. `/stem/knack-dec2026`) of klas (bv. `/stem/fullstack-ai`) |
| `/stem/{groep}/live` | **Klasbord** | Hoog-contrast projectiescherm voor op het digibord met QR-code, live JA/NEE-teller en vergelijking klas vs. nieuwsmodel |
| `/gebeurtenis/{slug}` | **Gebeurtenisdetail** | Overzicht van één geclusterde gebeurtenis: samengevoegde bronartikelen, gewichten en alle 3 afzonderlijke LLM-beoordelingen |

---

## 2. Exacte SyntraPXL Design Tokens

Overgenomen van `https://www.syntrapxl.be`:

### Kleurenpalet
- **Oppervlakken & achtergronden**:
  - Pagina & sticky header: `#FFFFFF` (`--color-basic-1`)
  - Neutrale kaart-/paneelachtergrond: `#F6F6F6` (`--color-gray-light`) en `#E9EBEE` (`--color-basic-7`)
  - Donkere hero-linkerzijde & footer: `#22262D` (`--color-basic-3`)
  - Onderste footerbalk: `#1A1D22` (`--color-shark`)
  - Subtiele randen: `1px solid #D0D3D8` (`--color-basic-6`)
- **SyntraPXL Merkkleuren**:
  - Primair signaalrood (`--color-accent-1`): `#FF3521` (pill-buttons, links, bovenste hero CTA-blok "De Stem van het Volk", `p(doom)`)
  - Diep karmozijn (`--color-accent-2`): `#920000` (onderste hero CTA-blok "Volk vs. Nieuwsmodel", donkere logo-gradiënt)
  - Hover koraal (`--color-hover`): `#FF6253`
- **Tekstkleuren**:
  - Hoofdtekst & koppen: `#000000` (`--color-basic-2`)
  - Secundaire tekst: `#4E5460` (`--color-basic-5`)
  - Gedempte labels: `#929292` (`--color-intro-label`)
  - Footertekst: `#BFBFBF` (`--color-tertiary`)
- **4 scenario's binnen het SyntraPXL-palet (geen paars)**:
  - **Menselijke Regie**: SyntraPXL Groen `#009B48` (`--color-accent-7`)
  - **`p(zoo)` - De Gouden Kooi**: SyntraPXL Amber `#FBBA00` (`--color-accent-6`, met `#A17000` tekstcontrast op wit)
  - **De Mierenhoop**: SyntraPXL Antraciet/Leisteen `#4E5460` (`--color-basic-5`)
  - **`p(doom)` - Uitsterving**: SyntraPXL Signaalrood `#FF3521` (`--color-accent-1`)

### Typografie & logo
- **Display & koppen (`h1`, `h2`, grote cijfers)**: `"misobold", "Barlow Condensed", sans-serif` (gecondenseerde, energieke hoofdletters zoals op `syntrapxl.be`).
- **UI, broodtekst, knoppen & navigatie**: `"Lato", sans-serif` (`16px` basis, vette navigatielinks in `#000000`).
- **Cijfers & formules**: `"IBM Plex Mono", ui-monospace` met `tabular-nums`.
- **SyntraPXL Logo**:
  - Header (witte balk): exact inline SVG-logo (`viewBox="0 0 495.5 249.9"`) met rode bogen (`#FF3521` -> `#920000`) en zwarte `SYNTRA` + `PXL` letters.
  - Footer (`#22262D` balk): exacte witte variant van het logo (rode bogen + witte `#FFFFFF` `SYNTRA` + `PXL` letters), samen met de vermelding van de opleiding *Full stack & AI automation developer*.
- **Vormtaal**: grote, vriendelijke afrondingen (`border-radius: 36px` tot `40px` voor de hero-blokken, `24px` voor scenario-blokken, `999px` pill-buttons en pill-zoekbalk), zachte elevatie (`0 3px 12px rgba(0,0,0,0.08)`).

---

## 3. Wireframe van de SyntraPXL-Hero op `/`

```text
+----------------------------------------------------------------------------------+
| Initiatief van cursisten "Full stack & AI automation developer" · SyntraPXL      |
+----------------------------------------------------------------------------------+
| [SYNTRA PXL]  [ Zoek gebeurtenissen... (Q) ]   Nu   Verloop   Methode  [Stem QR] |
+----------------------------------------------------------------------------------+
| +-----------------------------------------+ +----------------------------------+ |
| | #22262D (rounded 36px)                  | | #FF3521 (rounded 36px)           | |
| | [ORANJE · AUDIT-PLICHT]                 | | DE STEM VAN HET VOLK             | |
| | p-doom.be · AFTELKLOK T50               | | Wordt AI het einde van de mens?  | |
| |                                         | | [ 34.8% JA ] vs [ 65.2% NEE ]    | |
| |   6.3 JAAR (ca. 2032)                  | | [==== 28.1% ====|==== 71.9% ====] | |
| | (o) Nieuwsmodel  ( ) + Stem van het Volk| | [ JA, EINDE ]  [ NEE, OVERLEEF ] | |
| | Na stem: [Kompas SVG] Waarom stem telt| | Na stem: [I VOTED] + Social/PNG  | |
| | Governance +0.2 · Zoo +0.5 · Doom +0.4  | +----------------------------------+ |
| |                                         | +----------------------------------+ |
| |                                         | | #920000 (rounded 36px)           | |
| |                                         | | VOLK VS. NIEUWSMODEL             | |
| |                                         | | Volk: 28.1% JA vs Nieuws: 26.0%  | |
| |                                         | | -> Schakel "+ Stem van het Volk" | |
| +-----------------------------------------+ +----------------------------------+ |
+----------------------------------------------------------------------------------+
| 4-SCENARIO VERDELING (H = 10 JAAR · 2026 - 2036 · SOM 100.0%)                    |
| [======= 33.2% =======|==== 23.4% ====|=== 17.4% ===|====== 26.0% ======]        |
| [ 1. Regie 33.2% ]  [ 2. p(zoo) 23.4% ]  [ 3. Mierenhoop 17.4% ] [ 4. p(doom) ]  |
+----------------------------------------------------------------------------------+
| +-----------------------------------------+ +----------------------------------+ |
| | KURZGESAGT · AI & EXISTENTIEEL RISICO   | | HET AI-2027 KEERPUNT (RACE/SLOW) | |
| | [Tab: Terrifying Line | Final Invention]| | Uitleg over ai-2027.com (2026-   | |
| | [ 16:9 YouTube Embed + Fallback-link ]  | | 2036) + knop naar Simulator      | |
| +-----------------------------------------+ +----------------------------------+ |
+----------------------------------------------------------------------------------+
| [ Zoek in alle gebeurtenissen... (pill) ]   [Thema v]   [Driver v]   [Periode v] |
| > Misalignment & Scheming     > Machtsovername     > Capabilities & Compute ...  |
+----------------------------------------------------------------------------------+
| #22262D FOOTER: [SYNTRA PXL wit] · Opleiding Full stack & AI automation developer|
|                Team: 13 cursisten (LinkedIn) + Massimo De Nittis (Docent -> URL)|
+----------------------------------------------------------------------------------+
```

### Overige schermen
- **Verloop (`/verloop`)**: witte grafiekkaart (`border-radius: 28px`, `1px solid #D0D3D8`) met scherpe lijnen in de 4 SyntraPXL-kleuren (`#009B48`, `#FBBA00`, `#4E5460`, `#FF3521`) vanaf `2023-01` tot `2026-12` en pill-buttons voor bereik en mijlpalen.
- **Methode (`/methode`)**: 2-koloms uitleg + driver-simulator (4 sliders met directe SyntraPXL-resultaatblokken) + bronwegingstabel en verwijzing naar het SyntraPXL-cursistenproject *Full stack & AI automation developer*.
- **Stem mee (`/stem` en `/stem/{groep}`)**: gecentreerde mobiele stemkaart (`border-radius: 36px`) met opvallende `#FF3521` `JA` en `#009B48` `NEE` pill-knoppen, live stemmenbalk en directe feedback op `p(doom)` en `T50`.
- **Vaste hero-uitlijning & Live Kompas-SVG (`/` links)**: `.hero-main` lijnt bovenaan vast uit (`justify-content: flex-start` + `.driver-strip` met `margin-top: auto`), zodat stemmen rechts geen verticale verschuiving links veroorzaakt; pas nadat een bezoeker gestemd heeft verschijnt tussen de mode-toggle en drivers het blok **"Waarom jouw stem telt"** met een live inline kompas-SVG (*Nieuwsmodel vs. Stem van het Volk*).
- **Post-vote "I VOTED" Social Share & PNG-deelkaart (op `/` en `/stem`)**: meteen na het uitbrengen van een stem verschijnt een gekantelde witte SyntraPXL **"I VOTED"** sticker-badge (`#FF3521` accent), met directe deelknoppen (Web Share API op mobiel, WhatsApp, LinkedIn, X en Kopieer met `/stem/algemeen`-link en `#pdoom #pzoo #AI #SyntraPXL`) en een client-side gegenereerde **1200x630 PNG-deelkaart** voor LinkedIn, X, WhatsApp of de krant via `<canvas>` (met live preview-modal en downloadknop).
- **Geen em dashes (`U+2014`)**: alle labels en teksten gebruiken `-` of `·`.
