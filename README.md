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

## Development & Tests

```bash
bun install --frozen-lockfile
bun run lint
bun run test
bun run build
```

## CI/CD

- **CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml))**: Runs on pushes and pull requests to `main`, executing dependency installation (`bun install --frozen-lockfile`), TypeScript typechecking (`bun run lint`), the `node:test` acceptance suite (`bun run test`), a production Vite build (`bun run build`), and uploads `dist/` as a build artifact.
- **CD ([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml))**: Runs on pushes to `main` (and manual `workflow_dispatch`), verifies typecheck and tests, configures the repository's GitHub Pages base path via `VITE_BASE_PATH`, builds `dist/`, and deploys to GitHub Pages.
  - Requires **Settings → Pages → Build and deployment → Source: GitHub Actions** to be enabled once by a repository admin.
