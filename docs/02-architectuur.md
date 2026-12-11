# p-doom.be: Technische Architectuur (Laravel)

## 1. Techstack en architectuurprincipes

De applicatie wordt gebouwd als een moderne, monolithische **Laravel 12** applicatie (PHP 8.4+ / 8.6), zodat redactionele weergave, nieuwsverwerking, queues, planning en QR-stemming in één onderhoudbare codebase zitten zonder onnodige infrastructuurcomplexiteit in v1.

| Laag | Keuze voor v1 | Toelichting |
|---|---|---|
| **Backend & Framework** | Laravel 12 (PHP 8.4+ / 8.6) | Scheduler, Queue workers, HTTP client, Eloquent ORM en Artisan CLI |
| **Frontend & UI** | Blade + Livewire 3 + Alpine.js + Tailwind CSS v4 | Reactieve filters, live publieksstemmen-toggle en QR-stempagina zonder aparte SPA-build |
| **Database** | SQLite (lokaal) / PostgreSQL of MySQL 8 (productie) | Eén relationele databank met native FTS5 (SQLite) of `FULLTEXT`/`tsvector` (MySQL/Postgres) |
| **Zoekabstractie** | Native SQL full-text + `SearchService` interface | Eenvoudig uitbreidbaar naar Laravel Scout + Meilisearch wanneer het archief > 100.000 artikelen groeit |
| **Embeddings & Clustering** | Vector-opslag in `articles.embedding` + cosine-similarity in PHP (of `pgvector`) | Eenvoudige, deterministische clusterkoppeling binnen een 72-uursvenster per thema |
| **LLM-integratie** | Provider-agnostische `LlmGateway` (OpenAI / Anthropic / Gemini API) | Goedkoop model voor filtering + hoofdthema-keuze; nauwkeurig model voor 3x JSON-beoordeling |
| **Grafieken** | Lightweight SVG / Chart.js (via Vite bundle) | Crisp weergave op desktop en mobiel met annotaties voor mijlpalen |

---

## 2. Databasemodel & ERD

### 2.1 Relatieschema (Mermaid)

```mermaid
erDiagram
    THEMES ||--o{ EVENTS : "classificeert"
    THEMES ||--o{ MILESTONES : "ankert"
    THEMES ||--o{ PUBLIC_VOTES : "optioneel topthema"
    SOURCES ||--o{ ARTICLES : "levert"
    EVENTS ||--o{ ARTICLES : "groepeert"
    EVENTS ||--o{ ASSESSMENTS : "heeft 3 runs"
    VOTE_GROUPS ||--o{ PUBLIC_VOTES : "bundelt QR-klas/krant"
    THEMES ||--o{ CALIBRATION_ITEMS : "ijkt"

    THEMES {
        bigint id PK
        string slug UK
        string name
        string color_hex
        int sort_order
    }
    SOURCES {
        bigint id PK
        string name
        string type
        string tier
        float weight
        string endpoint_url
        boolean is_active
    }
    ARTICLES {
        bigint id PK
        bigint source_id FK
        bigint event_id FK
        string url_hash UK
        string canonical_url
        string title
        text summary
        json embedding
        string filter_status
        timestamp published_at
    }
    EVENTS {
        bigint id PK
        bigint primary_theme_id FK
        string slug UK
        string title_nl
        text summary_nl
        timestamp occurred_at
        float max_source_weight
        int doom_score
        int zoo_score
        int mier_score
        int gov_score
        float confidence
        text rationale_nl
        string prompt_version
        string model_id
    }
    ASSESSMENTS {
        bigint id PK
        bigint event_id FK
        int run_index
        string model_id
        string prompt_version
        json raw_json
        int doom_score
        int zoo_score
        int mier_score
        int gov_score
        float cost_usd
    }
    MILESTONES {
        bigint id PK
        bigint theme_id FK
        string slug UK
        string title_nl
        date occurred_on
        float d_gov
        float d_zoo
        float d_mier
        float d_doom
        boolean is_active
    }
    DAILY_SNAPSHOTS {
        bigint id PK
        date snapshot_date UK
        float z_gov
        float z_zoo
        float z_mier
        float z_doom
        float lambda_total
        float t50_years
        float p_regie
        float p_zoo
        float p_mier
        float p_doom
        string governance_level
        int public_votes_count
        int public_votes_ja
        int public_votes_nee
        float post_p_regie
        float post_t50_years
    }
    VOTE_GROUPS {
        bigint id PK
        string slug UK
        string title
        integer prior_n0_override
        timestamp active_from
        timestamp active_until
    }
    PUBLIC_VOTES {
        bigint id PK
        bigint vote_group_id FK
        bigint top_theme_id FK
        string vote
        string survival_scenario
        string voter_token_hash
        string ip_prefix_hash
        timestamp created_at
    }
```

### 2.2 Gedetailleerde tabelspecificatie

1. **`themes`**: bevat de 9 vaste thema's (`rsi`, `capabilities`, `misalignment`, `instrumental`, `cybersecurity`, `takeover`, `lab_race`, `policies`, `cbrn`), inclusief `slug`, `name`, `description_nl`, `primary_drivers` (JSON), `color_hex` en `sort_order`.
2. **`sources`**:
   - `type`: `rss`, `arxiv`, `api`, `newsletter`, `official`
   - `tier`: `official` (`1.0`), `paper` (`0.9`), `quality_press` (`0.8`), `blog_newsletter` (`0.5`), `social` (`0.2`)
   - `weight`: vast decimaal gewicht (`0.20` - `1.00`)
   - `fetch_cursor` & `last_fetched_at`: voor incrementele polling en foutafhandeling.
3. **`articles`**:
   - `url_hash`: SHA-256 van de gecanoniseerde URL (unieke index tegen exacte duplicaten).
   - `filter_status`: `pending`, `rejected_noise`, `accepted`, `clustered`.
   - `suggested_theme_id`: output van het goedkope filtermodel.
   - `embedding`: JSON-floatarray (bv. 512 of 1536 dimensies, afhankelijk van het embedding-model; in PostgreSQL eventueel `vector`-kolom).
   - `event_id`: nullable foreign key naar `events`.
4. **`events`**:
   - Vertegenwoordigt één unieke nieuwsgebeurtenis (1 of meerdere geclusterde artikelen).
   - `primary_theme_id`: exact één hoofdthema (lost multi-thema dubbeltelling op).
   - `max_source_weight`: hoogste `sources.weight` binnen het cluster (plus eventueel `+0.05` bij >= 3 kwaliteitsbronnen, max `1.0`).
   - `doom_score`, `zoo_score`, `mier_score`, `gov_score`: de mediaan over de 3 runs (`-2` tot `+2`).
   - `confidence`: objectieve overeenstemming tussen de 3 runs (`0.33`, `0.67`, `1.00`).
   - `rationale_nl`: Nederlandstalige samenvatting en motivatie van de scores.
   - `status`: `draft`, `scored`, `manual_override`, `archived`.
5. **`assessments`**:
   - Slaat alle 3 afzonderlijke LLM-runs (`run_index` `1..3`) op met `model_id`, `prompt_version`, `raw_json`, tokenverbruik en `cost_usd` voor volledige auditbaarheid en reproduceerbaarheid.
6. **`milestones`**:
   - Laag 1 (blijvende structurele kantelpunten). Velden `d_gov`, `d_zoo`, `d_mier`, `d_doom` (decimaal, begrensd in `[-0.50, +0.50]`), `occurred_on`, `source_url`, `confirmed_by`, `is_active`.
7. **`daily_snapshots`**:
   - Eén rij per kalenderdag (`snapshot_date` uniek, vanaf `2023-01-01`).
   - Slaat zowel de zuivere nieuws/mijlpaal-berekening (`z_*`, `lambda_*`, `t50_years`, `t05_years`, `t95_years`, `p_regie`, `p_zoo`, `p_mier`, `p_doom`, `p10_doom`, `p10_zoo`, `governance_level`) als de gecombineerde Bayes-posterior (`public_votes_count`, `public_votes_ja`, `public_votes_nee`, `post_p_*`, `post_t50_years`) op.
8. **`vote_groups`** en **`public_votes`**:
   - `vote_groups`: voor krantenacties (bv. `/stem/knack-dec2026`) of klaslokalen (bv. `/stem/5wewi-a`).
   - `public_votes`: `vote` in (`ja`, `nee`, verplicht), optionele verdieping `survival_scenario` in (`regie`, `zoo`, `mier`, nullable), optioneel `top_theme_id`, `voter_token_hash`, `ip_prefix_hash`.
9. **`external_benchmarks`**:
   - Opgehaalde kansen/jaartallen van Metaculus, Polymarket en expertsurveys voor de `/methode`-pagina (niet gebruikt als nieuwsinput).
10. **`calibration_items`**:
    - De 180-artikel ijkset (20 per thema) met `human_score_a`, `human_score_b`, `consensus_scores`, en historische testuitkomsten per promptversie.

---

## 3. Laravel-mappenstructuur & domeinservices

Alle kernlogica leeft geïsoleerd in `app/Domain/` zodat de wiskundige engine volledig met snelle unit tests (zonder HTTP of externe LLM's) te testen is:

```text
app/
├── Console/Commands/
│   ├── IngestNewsCommand.php          # php artisan pdoom:ingest
│   ├── ClusterArticlesCommand.php     # php artisan pdoom:cluster
│   ├── ScoreEventsCommand.php         # php artisan pdoom:score
│   ├── GenerateSnapshotCommand.php    # php artisan pdoom:snapshot
│   ├── BackfillHistoryCommand.php     # php artisan pdoom:backfill --from=2023-01-01
│   └── CalibrateModelCommand.php      # php artisan pdoom:calibrate
├── Domain/
│   ├── RiskModel/
│   │   ├── CompetingRisksEngine.php   # Cox hazards, CIF (100%), T50/T05/T95, 10j-drempels
│   │   ├── DriverZScoreCalculator.php # 90d EWMA + 365d z-normalisatie + Laag 1 mijlpalen
│   │   ├── PublicVoteBayesUpdater.php # Beta-Binomial JA/NEE (N0=50) + optionele NEE-verdieping
│   │   ├── RiskSnapshotResult.php     # Immutable DTO
│   │   └── GovernanceLevel.php        # Enum: Groen, Oranje, Rood
│   ├── Pipeline/
│   │   ├── ArticleIngestor.php        # RSS / arXiv / Atom / JSON feeds + URL-normalisatie
│   │   ├── NoiseFilterService.php     # Goedkoop filtermodel + 1 hoofdthema kiezen
│   │   ├── EmbeddingService.php       # Vector-berekening + lokale cosine similarity
│   │   ├── EventClusterer.php         # 72u groepering tot gebeurtenissen
│   │   ├── LlmEventScorer.php         # 3x run + JSON-validatie + mediaan + agreement
│   │   └── SnapshotGenerator.php      # Dagelijkse snapshot-opbouw (ook voor backfill)
│   ├── Search/
│   │   ├── EventSearchService.php     # Contract
│   │   └── SqlEventSearchService.php  # Native FTS5 / MySQL FULLTEXT / Postgres tsvector
│   └── Voting/
│       └── VoteCastService.php        # Schoolvriendelijke anti-spam + snapshot-herberekening
├── Livewire/
│   ├── DashboardOverview.php          # Nu-pagina: toggle, klok, 4 kaarten, 9 thema's
│   ├── TimelineExplorer.php           # Verloop-pagina (2023 - heden)
│   ├── MethodSimulator.php            # Interactieve driver-simulator op /methode
│   └── QuickVoteForm.php              # /stem en /stem/{groep}
└── Models/
    └── (Theme, Source, Article, Event, Assessment, Milestone, DailySnapshot, VoteGroup, PublicVote, ExternalBenchmark, CalibrationItem)
```

---

## 4. Dagelijkse pipeline, queues en backfill

### 4.1 Dagelijks schema (`routes/console.php`)
- **`04:30 CET`**: `pdoom:ingest` - haalt alle actieve `sources` op via Laravel Queue jobs (`FetchSourceJob`, met rate-limiting per domein).
- **`04:45 CET`**: `pdoom:filter` & `pdoom:cluster` - verwijdert ruis, genereert embeddings en wijst artikelen toe aan nieuwe of bestaande gebeurtenissen binnen 72 uur.
- **`05:00 CET`**: `pdoom:score` - verwerkt alle ongekeurde of gegroeide gebeurtenissen (3 parallelle LLM-jobs per event, met dagelijks kostenplafond via `config/pdoom.php`).
- **`05:20 CET`**: `pdoom:snapshot` - berekent de rollende z-scores, Cox-kansen, `T50`, het stoplicht en slaat de dagelijkse `DailySnapshot` op.
- **`06:00 CET`**: `pdoom:benchmarks` (wekelijks/dagelijks) - haalt externe kansen op van Metaculus en Polymarket voor `/methode`.

### 4.2 Historische backfill (2023 - 2026)
Het commando `php artisan pdoom:backfill --from=2023-01-01 --to=2026-12-10` bouwt de 4-jarentijdslijn deterministisch op:
1. **Stap A (Mijlpalen seeden)**: Laadt de geverifieerde mijlpalen uit `database/seeders/MilestoneSeeder.php` (2023-2026).
2. **Stap B (Archiefinname)**: Haalt historische datasets op per maandbatch (arXiv OAI-PMH / API op datumbereik, historische RSS/Substack-exports van Zvi/Import AI/CAIS en publieke EU/US-beleidsdata).
3. **Stap C (Batch-clustering & scoring)**: Draait `EventClusterer` en `LlmEventScorer` per maand (met strikt budgetlimiet per batch en hervatbare voortgangstabel).
4. **Stap D (Dagelijkse snapshots heropbouwen)**: Loopt dag per dag van `2023-01-01` t/m `heden` door `SnapshotGenerator::computeForDate($date)` zodat de rollende 365-daagse `mu` en `sigma` consistent aansluiten op vandaag.

---

## 5. LLM-beoordeling: vaste promptversie & JSON-schema

Elke run (`run_index` 1, 2, 3) vraagt een strikt JSON-object terug via structured output / JSON-schema-modus:

```json
{
  "type": "object",
  "required": ["primary_theme", "is_relevant", "scores", "rationale_nl"],
  "properties": {
    "primary_theme": {
      "type": "string",
      "enum": [
        "rsi", "capabilities", "misalignment", "instrumental",
        "cybersecurity", "takeover", "lab_race", "policies", "cbrn"
      ]
    },
    "is_relevant": { "type": "boolean" },
    "scores": {
      "type": "object",
      "required": ["gov", "zoo", "mier", "doom"],
      "properties": {
        "gov":  { "type": "integer", "minimum": -2, "maximum": 2 },
        "zoo":  { "type": "integer", "minimum": -2, "maximum": 2 },
        "mier": { "type": "integer", "minimum": -2, "maximum": 2 },
        "doom": { "type": "integer", "minimum": -2, "maximum": 2 }
      }
    },
    "rationale_nl": { "type": "string", "maxLength": 420 }
  }
}
```

**Aggregatieregel in PHP (`LlmEventScorer`)**:
- Per driver neemt PHP de exacte mediaan van `[run1, run2, run3]`.
- Overeenstemming per driver: `1.0` als alle 3 runs identiek zijn; `0.67` als 2 van de 3 identiek zijn en max verschil `1` is; `0.33` anders.
- `confidence` van het event = gemiddelde overeenstemming over de drivers waarbij minstens één run ongelijk aan `0` was (of `1.0` indien alle runs unaniem `0` zijn).
- De gekozen `rationale_nl` komt van de run waarvan de scores het dichtst bij de mediaan liggen.

---

## 6. Anti-spam & klasvriendelijkheid bij QR-stemmen

Wanneer een leerkracht een QR-code toont in de klas of een krant een QR-code afdrukt, zitten vaak 25 leerlingen tegelijk achter hetzelfde school-IP:
1. **Geen harde IP-blokkade voor scholen**: we plaatsen een ondertekende, HTTP-only browser-cookie (`pdoom_voter_token`) en bewaren daarvan alleen een gehashte token (`voter_token_hash`). Per groep/campagne (`vote_group_id`) of binnen 24 uur mag dezelfde browser maar één keer stemmen (overschrijven binnen 10 minuten is toegestaan bij een tikfout).
2. **Zachte burst-beveiliging**: het `/24` IP-prefix hash krijgt een ruime drempel (bv. max 60 stemmen per uur voor klassen), gecombineerd met een subtiele honeypot-check tegen geautomatiseerde bots.
3. **Wiskundige bescherming (`N_0 = 50`)**: door het Bayesiaanse prior-gewicht `N_0 = 50` kan één enkele klas of kleine troll-actie de gezamenlijke index niet zomaar kapen, en blijft op de homepage de toggle **`Nieuwsmodel`** (zonder publieksstemmen) altijd met één klik beschikbaar.
4. **Social Share & dynamische Open Graph-route (`/share/{vote}`)**: als server-side tegenhanger van de client-side `1080x1080` PNG-deelkaart genereert Laravel op `/share/{vote}` (bv. `?stem=ja` of `?stem=nee&nuance=zoo`) dynamische `og:image`-previews en metadatatags, zodat gedeelde links op WhatsApp, LinkedIn en X automatisch een passende "I VOTED"-badgekaart tonen.

---

## 7. Beheer, testen en deployment

- **Admin-paneel** (`/admin`, beveiligd via Laravel auth + 2FA):
  - Mijlpalen toevoegen/bewerken (Laag 1).
  - Gebeurtenissen handmatig overrulen (met zichtbaar audit-label `Handmatig gecorrigeerd` op de publieke pagina).
  - Stemgroepen (`VoteGroup`) aanmaken en meteen een drukbare **QR-poster (SVG/PDF)** genereren voor in de klas of krant.
  - Bronnen in-/uitschakelen en dagelijkse LLM-kosten opvolgen.
- **Testsuite (Pest / PHPUnit)**:
  - Verplichte invarianttests voor `CompetingRisksEngine`: som van de 4 kansen is voor elke mogelijke vector `z in [-3.5, +3.5]^4` exact `1.0` (`± 1e-9`).
  - Verplichte test voor de baseline: `P(regie)=55.0%`, `P(zoo)=18.0%`, `P(mier)=16.0%`, `P(doom)=11.0%`, `T50=29.0 jaar`.
  - Verplichte test voor `PublicVoteBayesUpdater`: met `n_ja = n_nee = 0` is posterior identiek aan model; bij `N_0 = 50` verhoogt een `JA`-stem `p(doom)` vloeiend en blijft de som van de 4 kansen exact `1.0`.
- **Deployment**: standaard VPS (Nginx + PHP-FPM + Supervisor voor `php artisan queue:work` + Cron voor `php artisan schedule:run`), met SQLite in WAL-modus of PostgreSQL.
