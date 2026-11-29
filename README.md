# RISA Growth Command Center — CampusFest Mumbai

Growth planning, constrained marketing budget optimisation, operational funnel modelling, experiment governance, and execution tracking for CampusFest Mumbai 2026 vs. CampusFest 2025 historical actuals.

## Implemented Scope

### Update 01: Constrained Marketing Budget Optimiser
- **Separable concave power-law response & universal halo decomposition**:
  - Single universal editable halo percentage $h \in [0\%, 100\%]$ (default `10%`, sensitivity range `0–25%`; values $>25\%$ flagged as high-assumption scenarios).
  - Internal halo source group $G$ (`paid_social`, `creators`) and recipient group $R$ (`ambassadors`, `college_partners`, `referrals`, `organic`, `community`) with fixed halo elasticity `0.50`.
  - Conserves historical campaign attendance (`1,925`) at historical spend (`₹274,000`) across all valid halo assumptions.
- **Budget-led & Target-led modes**:
  - **Budget-led (default)**: Solves the bounded KKT / cap-aware constrained optimum whenever total budget, reserve, halo, elasticities, or lead caps change. Reports infeasibility below minimum channel bounds (`₹205,500`) and displays unallocated surplus above maximum channel bounds (`₹548,000`).
  - **Target-led**: Searches feasible marketing budgets `[B_min, B_max]` (handling non-monotonicity under binding lead caps) for both **Total Verified Attendance** and **Campaign-Attributed Baseline** targets.
- **Manual allocation & channel locking**:
  - Proportional headroom-based redistribution across unlocked channels within `0.75x–2.0x` bounds; rejects infeasible increases with maximum feasible value and preserves the last valid state.
  - Per-channel Lock toggles hold user allocations fixed during subsequent re-optimisation.
- **Data-independent engine**:
  - `src/utils/optimizer.ts` and `src/utils/funnel.ts` accept arbitrary `BenchmarkDataset` inputs without hardcoding 7 channels or original numbers, and explicitly flag zero-spend or unsupported benchmarks.

### Update 02: Operational Growth Model & Attendance Funnel
- **Credit vs Physical Cohort Separation**: Displays both halo-adjusted optimisation credit ($D_i + H_i$) and physical acquisition cohort attendance ($P_i$).
- **Editable Operational Presets (`Base`, `Stretch`, `Custom`)**:
  - Paid Social direct creative refresh (`5%` / `10%`), excluding indirect halo credit.
  - Early Week-1 launch relative registration uplift on College Partnerships & Student Referrals (`5%` / `8%`), capped at available leads.
  - Unpaid Volunteers cohort within Campus Ambassadors lead cap (`20` / `35` active, gross & net productivity `8.4` / `13.5`).
  - Gate-entry recovery (`80%` / `100%`) and Waitlist hygiene recovery (`70%` / `100%` with post-gate conversion $a' = a + f \cdot \text{preventionRate}$).
  - Separate Walk-ins (`125` / `175`, warning outside `75–175`) and optional Venue Capacity $K$ (`Unspecified` by default).
- **Sequential Contribution Accounting**: Reconciles step-by-step from `2,050` historical verified attendees to final deliverable attendance without double counting.

### Update 04: Data Foundation & Workbook Import
- **Canonical 4-layer data model (`src/types/dataFoundation.ts`)**:
  - **Historical Reference** (`NormalizedWorkbookDataset`): Read-only protected original (`CampusFest 2025`, 9 operational sheets) plus any imported `.xlsx` workbooks.
  - **Active Campaign** (`ActiveCampaignDataset`): Separate editable working store (preloaded with a clearly labelled `simulated_active` Mumbai 2026 fixture referencing the ₹300,000 envelope and 2,700 Base / 3,000 Stretch targets without presenting simulated rows as observed results).
  - **Application State** (`ProjectScopedRecords` in `src/utils/storage.ts`): Dataset-scoped plans, budgets, operational assumptions, experiments, tasks, and simulator change logs restored cleanly on project switch.
  - **Derived Outputs** (`src/utils/dataAnalytics.ts`): Cached historical snapshots, active campaign summaries, granular query aggregates, and dynamic `BenchmarkDataset` derivation with automatic cache invalidation on mutation/import.
- **Same-Schema Workbook Import (`src/utils/workbookParser.ts` + `src/components/DataManagerModal.tsx`)**:
  - Stages `.xlsx` uploads without mutating active data; validates all 9 required sheets (`Event`, `Targets`, `Campaigns`, `Daily Marketing`, `People`, `Interest and Engagement`, `Registrations`, `Registration History`, `Check-ins`), required columns, event timezone timestamps, INR currency, stable-ID deduplication vs conflicts, conditional walk-in nullability, and negative spend credits.
  - Only allows activation when zero critical errors remain; preserves prior valid state on cancellation or persistence failure.
- **Persistence & Limitations (`src/utils/persistence.ts`)**:
  - Browser storage uses IndexedDB (`risa_growth_data_foundation_v1`) for imported workbooks and active campaign records, with `localStorage` fallback for settings and restricted environments. Clearing browser site data removes imported workbooks; the protected original historical dataset is always retained.
  - Import scope is limited to `.xlsx` workbooks matching the 9-sheet attendee schema in `INR`.

### Update 05: Historical Analytics & Deterministic Performance Diagnosis
- **Overview Historical Mode (`src/components/HistoricalOverviewPanel.tsx` + `src/utils/historicalAnalytics.ts`)**:
  - Replaces static historical summaries with live, as-of-cutoff calculations from the selected project's `NormalizedWorkbookDataset` (defaulting to the dataset's final historical date, never today's date).
  - Global **As-of Date** selector (end-of-day in event timezone) and **Channel** filter (`All Channels` default); targets remain clearly labelled as event-wide.
  - Headline KPIs (`Verified External Attendance`, `Net Marketing Expenditure`, `Unique Registrations`, `Cost per Verified Attendee`) plus Essential & High-Value KPIs (`Identified People` vs `Campaign Leads`, `Current Confirmations`, `Targets vs Actuals`, `Budget Utilisation`, `CPL`, `CPR`, `Spend Share`, `Attendance Share` of total incl. walk-ins, `Impressions` & aggregate `CTR`).
  - Set-based Funnel & Leakage breakdown (`Cancelled`, `Waitlisted` with `>7 days` count, `Interested`, plus any non-standard statuses retained separately; `No recorded admission attempt` vs `Unresolved admission attempts` with pre-event/mid-event stage guards and non-nested cohort reconciliation).
  - Sortable all-channel comparison table (unavailable/zero-denominator values always sort last) with click-to-drill-down and expandable secondary KPIs.
  - Single reusable trend chart (`src/components/HistoricalTrendChart.tsx`) supporting Daily/Weekly calendar buckets (marking partial weeks), Period/Cumulative modes, `Confirmations` point-in-time snapshots, aggregate `CTR` / `CPR`, and final campaign goal reference line.
- **Deterministic Performance Diagnosis Rules (No AI)**:
  - **Acquisition cost**: Flags channels with measurable CPA $\ge 1.25\times$ the campaign-attributed CPA benchmark (suppressed pre-event or when attendance is zero).
  - **Spend / attendance imbalance**: Flags channels (up to top 2) where spend share exceeds total attendance share by $\ge 10$ percentage points.
  - **Funnel bottleneck**: Flags channel stage conversions trailing the overall stage benchmark by $\ge 8$ percentage points (with denominator $\ge 10$), or surfaces the largest overall funnel drop stage.
  - **Declining acquisition efficiency**: Compares the two latest complete calendar weeks ($\le$ as-of date) and flags $\ge 15\%$ relative CPR increase or $\ge 15\%$ relative CTR decline when both denominators are nonzero.
  - **Waitlist backlog**: Surfaces currently waitlisted people and highlights those waitlisted $>7$ days per growth strategy.
  - **Admission issue**: Surfaces confirmed registrants with unresolved check-in attempts during/after the event and their channel concentration (suppressed pre-event).
  - **Target gap**: Compares actuals against the latest effective event-wide target version and displays remaining budget without claiming unspent budget alone explains shortfalls.

### Update 06: Campaign & Execution Management
- **Active Campaign Management (`src/components/CampaignsView.tsx` + `src/utils/activeCampaigns.ts`)**:
  - Supports creating and editing project-scoped active campaigns (stable generated ID `ACT-CMP-XX`, editable name, channel, owner, start/deadline dates, status `Planned | Running | Paused | Completed`, planned marketing budget, and optional registration/attendance targets).
  - Supports recording and correcting dated aggregate observations keyed by `(campaign_id, reporting_date)` with validation (valid calendar date, finite spend allowing negative credit adjustments, non-negative integer counts, cumulative cohort consistency when fully tracked, and idempotent updates without double counting).
  - Reconciles aggregate-only and granular records by selecting one authoritative source per `(campaign_id, date)` and explicitly marks aggregate-only records as unsupported for person-level deduplication or waitlist/gate breakdowns.
- **Task & Experiment Links (`src/components/ExecutionTrackerView.tsx` + `src/utils/storage.ts`)**:
  - Execution tasks support optional `linkedCampaignId` references alongside `linkedExperimentId`, keeping campaign links valid across campaign renames.
  - Recalculates supported `campaign_records` experiment cohorts without fabricating creative, volunteer, or gate causality from generic campaign totals, and preserves user decisions.
- **Simulated Active Fixture & Limits (`src/data/originalWorkbookFixture.ts`)**:
  - Preloaded with a clearly labelled `simulated_active` Mumbai 2026 fixture across all 7 channels (including Paid Social Day 1/Day 2 pre-event observations and an underperforming Creator Partners campaign), leaving the protected historical CampusFest 2025 workbook and simulator assumptions unchanged.
  - Active aggregate-only entries cannot answer person-level deduplicated cross-channel queries or gate/waitlist breakdowns in Copilot until granular person/check-in records are added; persistence relies on browser IndexedDB / `localStorage`.

### Update 08: AI Growth Analyst & Copilot
- **Embedded Analytical Copilot (`src/components/CopilotPanel.tsx` + `src/utils/copilotClient.ts`)**:
  - Replaces the reserved Copilot slot with a slide-over analytical assistant displaying active dataset, mode (`Active Plan` vs `Historical`), `As-of` date, active scenario, and starter prompts.
  - Supports session follow-ups, fresh chat reset, dataset-switch context isolation (invalidating stale task drafts), and clear error/quota notices with retry without disrupting dashboard tools.
- **Tool-Grounded Analytical Bridge (`src/utils/copilotTools.ts`)**:
  - Exposes 8 typed functions (`resolve_context`, `query_records`, `calculate_kpi_funnel`, `compare_performance`, `run_what_if_model`, `retrieve_experiments`, `retrieve_tasks`, `propose_task`) backed directly by shared Updates 01–07 data & compute engines.
  - Supports composable multi-filter queries across all 9 operational workbook sheets, read-only what-if simulations & scenario comparisons, and explicit unsupported-field/aggregate-only disclosures.
  - Task proposals (`propose_task`) render as editable, project-scoped review cards requiring explicit user confirmation with idempotent persistence into Execution Tracker (`T-XX`).
- **Server-Side Free-Tier GenAI Endpoint (`src/server/copilotEndpoint.ts` + `server.ts` + `vite.config.ts`)**:
  - Keeps `GROQ_API_KEY_1..N` and `GEMINI_API_KEY_1..N` strictly server-side (loaded from `.env` / parent `.env`, never bundled to the client) and configures free-tier models only with automatic **Gemini → Groq waterfall fallback** (`gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-3.5-flash-lite` across Gemini keys first, then `openai/gpt-oss-120b` across Groq keys with per-model cooldown tracking).

## Reconciliation Against Original Reference (Update 02 §8.2)

Evaluated with `src/utils/calculations.ts` using default `₹300,000` total budget (`₹5,000` reserve, `₹295,000` marketing), `10%` universal halo, and active channel lead caps:

| Stage / Driver | Historical | Base Model | Base Reference | Stretch Model | Stretch Reference |
|---|---:|---:|---:|---:|---:|
| Campaign Leads | 3,500 | 4,324.0 | 4,180 | 4,593.9 | 4,567 |
| Registrations | 2,800 | 3,538.9 | 3,410 | 3,785.0 | 3,704 |
| Confirmations | 2,500 | 3,240.0 | 3,141 | 3,495.5 | 3,436 |
| Registered Verified | 1,925 | 2,571.1 | 2,570 | 2,797.5 | 2,827 |
| Walk-ins | 125 | 125.0 | 125 | 175.0 | 175 |
| **Total Deliverable** | **2,050** | **2,696.1** | **2,695** | **2,972.5** | **3,002** |

### Sequential Deltas (Model vs Reference)
- **Budget & allocation (with active lead caps)**: `+365.7` (vs `+377.8` uncapped Update 01 benchmark; difference caused by College Partnerships hitting its `1,000` lead cap below `2.0x` spend, shifting budget to Ambassadors/Organic/Community).
- **Creative refresh**: `+14.3` Base / `+28.6` Stretch (vs `+14` / `+29`).
- **Early launch & Volunteers**: `+147.1` Base / `+316.7` Stretch (vs `+147` / `+353`; Stretch volunteer net leads saturate the `1,300` Campus Ambassadors cap because cap-aware reallocation raises Ambassador baseline spend to `₹56,977`).
- **Gate recovery**: `+59.3` Base / `+74.1` Stretch (vs `+55` / `+68`).
- **Waitlist recovery**: `+59.6` Base / `+87.3` Stretch (vs `+51` / `+75`; assumes 100% eligibility of unresolved waitlist).
- **Walk-in delta**: `+0.0` Base / `+50.0` Stretch (vs `+0` / `+50`).

## Assumptions & Limitations
- Channel elasticities (`0.50–0.80`), halo share (`10%`), and operational conversion rates are planning assumptions, not causal estimates.
- Estimated unique reach (`122,000` / `136,000`) is shown as a scenario assumption only, not derived from spend-response.
- Unresolved waitlist eligibility defaults to `100%` as an upper-bound planning convention.

## Known limitations

Deferred from the internal bug audit (`RISA_Bug_Audit_Developer_Handoff.md`); fixed items: AI-01, AI-04, AI-06, BUD-01–03, CAM-01, DATA-03.

- Persistence is browser-local (IndexedDB + `localStorage`). Data does not sync across devices. Storage write failures are not yet surfaced to the user, and reset/recovery edge cases are untested (STO-01–05).
- Applying an experiment to a saved scenario replaces its whole assumptions object and can skip manual-edit validation (EXP-01–03). A linked-task ID may not be returned reliably (EXP-04).
- Mixed simulated/observed data is labelled at dataset level, not per record. Cross-field checks (clicks ≤ impressions, cohort consistency) are incomplete (CAM-02, CAM-03).
- For imported alternative datasets, the copilot and dashboard can resolve different historical benchmarks (AI-02, BUD-06). The simulator heading is fixed to Mumbai 2026 (BUD-05).
- Copilot retry may duplicate the failed prompt in model context (AI-03). Long multi-tool conversations can hit free-tier quotas; failures now time out and show a retry message (AI-05).
- Numeric fields validate on every keystroke (BUD-04).
- Campaign delete is not implemented (create and edit are).
- Free-tier LLM keys (Gemini first, Groq fallback): answers may be slow or briefly unavailable under rate limits.

## Development & Tests

```bash
bun install --frozen-lockfile
bun run lint
bun run test
bun run build
```

## CI

- **CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml))**: Runs on pushes and pull requests to `main`, executing dependency installation (`bun install --frozen-lockfile`), TypeScript typechecking (`bun run lint`), the `node:test` acceptance suite (`bun run test`), a production Vite build (`bun run build`), and uploads `dist/` as a build artifact.
