# RISA Growth Command Center | CampusFest Mumbai

**RISA Labs Growth APM Assignment — Challenge A: Attendee Growth**

[Live product](https://marketing-liart-gamma.vercel.app/)

The objective is to maximise unique verified external attendees at a proposed college festival in Mumbai, using a ₹3 lakh budget. The product connects historical analytics, budget and funnel modelling, experiments, campaign management and an AI Copilot.

| Metric | CampusFest 2025 actual | Base ambition | Stretch ambition |
|---|---:|---:|---:|
| Verified external attendees | 2,050 | 2,700 | 3,000 |
| Attendance growth | — | +31.7% | +46.3% |
| Net spend / total planning envelope | ₹274,000 | ₹300,000 | ₹300,000 |
| Cost per attendee | ₹133.66 | ₹111.11 | ₹100.00 |

The Base and Stretch ambitions are conditional planning targets. The ₹300,000 envelope comprises ₹295,000 in marketing and ₹5,000 in shared operational reserve.

## 1. Research and audience strategy

The research combines historical funnel and channel analysis with external research on marketing response, audience access and experimentation. Historical observations, derived metrics, planning assumptions and simulated campaign data are distinct.

### Mumbai and audience prioritisation

Mumbai was selected for its large college network, student societies and commuting catchment. Nearby colleges are the first priority for their accessibility and peer-led distribution; commuters are the second, followed by selective peripheral outreach.

| Segment | Addressable pool (assumed) | Base reach envelope | Stretch reach envelope |
|---|---:|---:|---:|
| Nearby colleges | 150,000 | 45,000 | 55,000 |
| Commuting distance | 240,000 | 60,000 | 70,000 |
| Peripheral students | 90,000 | 20,000 | 20,000 |
| **Total** | **480,000** | **125,000** | **145,000** |

The market size is a planning estimate informed by Mumbai's wider university-region student population, not a verified city census. Estimated unique reach of 122,000 (Base) and 136,000 (Stretch) is an assumption within the reach envelopes, allowing for overlap.

### Historical findings and strategic implications

| Finding (H / D) | Strategic interpretation |
|---|---|
| Paid Social + Creator Partners account for ₹152,000 / ₹274,000 = 55.5% of spend but 515 / 2,050 = 25.1% of total attendance. | Rebalance using marginal returns; retain awareness channels because direct attribution does not capture all spillover. |
| Paid Social CTR fell from roughly 2.4–3% to ~1.2%; earlier analysis recorded deterioration in cost per registration as well. | Test refreshed creative in bursts. Fatigue is a hypothesis; the dataset does not contain creative-level evidence establishing the cause. |
| College Partnerships and Student Referrals ramped slowly: about 19% and 25% of their registrations came in the first four weeks after launch, versus 69% for Paid Social. | Start slower campus-led channels in Week 1; judge early progress using partner activity and registration pace. |
| 575 confirmed people did not attain verified attendance: 515 had no recorded admission attempt and 60 had unresolved admission failures. | Protect already acquired attendance through verification, investigation of failures and a manual desk. |
| 88 people remained waitlisted; 183 registrations cancelled and 29 remained in interested status. | Review eligible waitlisted entries weekly; avoid treating all cancellation or waitlist losses as recoverable. |
| Historical peak was approximately 400 arrivals/hour. | Validate scanner throughput, queue handling and venue occupancy before scaling; arrival rate alone does not establish capacity. |

The revised attendance target was 2,200; actual achievement was 93.2%, with 91.3% of the ₹300,000 revised marketing budget used.

### External research

| Reference | Role in the strategy | What it does **not** establish |
|---|---|---|
| [Sethuraman, Tellis & Briesch (2011), *How Well Does Advertising Work?*](https://journals.sagepub.com/doi/10.1509/jmkr.48.3.457) | Context for variation in advertising response and the need for conservative assumptions. | A fitted elasticity for festival registration or attendance; the paper concerns brand advertising. |
| [Google Meridian — Media saturation and lagging](https://developers.google.com/meridian/docs/advanced-modeling/media-saturation-lagging) | Supports modelling diminishing marginal returns and recognising lagged effects. | The exact power-law coefficients, halo or caps used here. The project uses a simpler deterministic curve, not Meridian's fitted model. |
| [Google Research — Periodic Measurement of Advertising Effectiveness Using Multiple-Test-Period Geo Experiments](https://research.google/pubs/periodic-measurement-of-advertising-effectiveness-using-multiple-test-period-geo-experiments/) | Supports controlled comparisons for estimating incremental marketing impact. | That the proposed festival experiments have already been run. |

Background research on event no-shows, media costs, referrals and scanner throughput was used as directional context rather than a substitute for CampusFest's own conversion data. The chosen elasticities, halo and intervention assumptions are not empirical estimates from external studies.

## 2. Data sources and historical benchmarks

Primary source: `Attendee Dataset.xlsx` from the RISA Labs assignment archive. The reference event took place on 12–13 April 2025; reporting covers 15 January–20 April 2025 (IST, INR). The sponsorship dataset is outside Challenge A. The three-slide strategy reference is `RISA_Growth_Strategy_Draft_2.pdf`.

The nine operational sheets are Event, Targets, Campaigns, Daily Marketing, People, Interest and Engagement, Registrations, Registration History and Check-ins. The workbook's Read me and Field guide explain its schema. Compatible workbooks can be imported through Data Manager; active campaign observations and planning assumptions are kept separate from historical analysis.

**Metric conventions:** Deduplicate stable IDs; count distinct verified, admitted external people; exclude internal, staff and test records. Use the latest registration state and applicable target version at the reporting cutoff. Use first-campaign attribution and net posted spend (including credits). Unattributed walk-ins count in overall attendance and CPA, but not the registered acquisition funnel. Anonymous reported reach is not unique audience size. Missing values and zero denominators are not measured zero performance.

| Metric | Original target | Revised target | Final actual (H) |
|---|---:|---:|---:|
| Identified external people (including walk-ins) | 3,200 | 3,600 | 3,625 |
| Unique registrations | 2,800 | 3,200 | 2,800 |
| Verified external attendees | 1,800 | 2,200 | 2,050 |
| Marketing budget/spend | ₹240,000 | ₹300,000 | ₹274,000 |

Campaign acquisition funnel: **3,500 identified → 2,800 registered → 2,500 confirmed → 1,925 registered verified attendees**, plus 125 walk-ins. Stage conversion rates are 2,800/3,500 = 80.0%; 2,500/2,800 = 89.29%; 1,925/2,500 = 77.0%. Total confirmed non-attendance is 575/2,500 = 23.0%, including unresolved gate attempts. Registered-to-attendance conversion is 68.75% and lead-to-registered-attendance conversion is 55.0%.

Key metrics: `CPL = net spend / identified campaign leads`; `CPR = net spend / unique registrations`; `CPA = net spend / verified attendance` (channel CPA excludes unattributed walk-ins; overall CPA includes them); `CTR = total clicks / total impressions`; `budget utilisation = actual net spend / applicable budget`. Aggregate numerator and denominator before calculating ratios, rather than averaging individual percentages.

### Channel benchmarks and model parameters

Default model inputs are defined in `seedData.ts`. Historical counts are benchmark inputs; elasticities and lead ceilings are planning assumptions.

| Channel | Spend ₹ | Leads | Reg. | Conf. | Attended | Gate losses | Waitlisted | CPA ₹ | β | Lead cap |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Paid Social | 93,000 | 960 | 680 | 580 | 340 | 0 | 30 | 273.53 | 0.60 | 1,100 |
| Creator Partners | 59,000 | 490 | 350 | 290 | 175 | 0 | 18 | 337.14 | 0.75 | 500 |
| Campus Ambassadors | 42,000 | 600 | 520 | 480 | 390 | 60 | 13 | 107.69 | 0.80 | 1,300 |
| College Partnerships | 31,000 | 500 | 450 | 420 | 385 | 0 | 9 | 80.52 | 0.80 | 1,000 |
| Student Referrals | 19,000 | 410 | 350 | 320 | 275 | 0 | 9 | 69.09 | 0.75 | 800 |
| Organic Search | 14,000 | 290 | 250 | 225 | 195 | 0 | 6 | 71.79 | 0.50 | 400 |
| Community Groups | 16,000 | 250 | 200 | 185 | 165 | 0 | 3 | 96.97 | 0.70 | 350 |
| **Campaign total** | **274,000** | **3,500** | **2,800** | **2,500** | **1,925** | **60** | **88** | **142.34** | — | **5,450** |

The 0.50–0.80 elasticity range reflects assumed scalability, fatigue, auction pricing and network limits. Campus partnerships and ambassadors have relatively high scalability; Paid Social faces acquisition-cost pressure, while Organic Search is less directly responsive to spend. Coefficients are editable rather than treated as fitted causal estimates.

## 3. Assumptions and detailed calculations

### 3.1 Budget allocation model

Let historical channel spend be $S_{0i}$, attributed attendance $A_{0i}$, new spend $S_i$, and spend multiple $m_i=S_i/S_{0i}$. Use the separable concave power-law approximation:

$$Q_i(S_i)=D_{0i}m_i^{\beta_i}+H_{0i}m_i^{\beta_h}$$

Here $D_{0i}$ and $H_{0i}$ are baseline direct and halo optimisation credits; $\beta_h=0.50$ and channel $\beta_i$ is as listed above. For example, doubling spend with $\beta=0.60$ multiplies the direct response by $2^{0.60}=1.516$, not 2.0. This implements diminishing marginal returns within the planning bounds.

**Halo accounting:** Source channels $G$ are Paid Social and Creator Partners; recipients $R$ are the other five. With one universal halo fraction $h=0.10$, transfer $T=h\sum_{j\in R}A_{0j}=0.10(1,410)=141$ units of baseline credit. Source direct credits remain their original attributed counts; recipient direct credits become $(1-h)A_{0j}$. Allocate transferred halo to sources in proportion to their historical attendance:

$$H_{0g}=T\frac{A_{0g}}{\sum_{g\in G}A_{0g}},\quad H_{0j}=0\ (j\in R)$$

Thus Paid Social receives 93.09 and Creators 47.91 halo credits, while the recipients lose 141 credits in total. At historical spending the overall credited attendance remains exactly 1,925, not 2,066. Halo is an assumed economic contribution, not observed multi-touch attribution. It is editable from 0–100%; 0–25% is the preferred sensitivity range, and larger assumptions are flagged.

**Marginal response:**

$$MR_i=\frac{1000}{S_{0i}}\left[D_{0i}\beta_i m_i^{\beta_i-1}+H_{0i}\beta_h m_i^{\beta_h-1}\right]$$

This is modelled incremental credited attendance per additional ₹1,000 at the current spend (a local derivative, not a guaranteed discrete outcome).

The uncapped allocation problem maximises $\sum_i Q_i$ subject to $\sum_i S_i=B_{marketing}$ and $0.75S_{0i}\le S_i\le2S_{0i}$. At an interior solution, marginal responses are equal; at a lower/upper bound, the corresponding inequality replaces equality. With lead caps enabled, the objective is the sum of physical baseline attendance capped at each channel’s lead ceiling times its historical lead-to-attendance rate. The solver supports locked allocations, KKT water-filling when caps do not bind and numerical refinement when they do. The budget-only objective holds operational assumptions fixed; the subsequent funnel estimates their effects. It does not independently optimise volunteer recruitment or operational resources.

Default marketing budget = ₹300,000 − ₹5,000 = ₹295,000. The sum of nominal minimum channel spends is ₹205,500 and of nominal maxima is ₹548,000; caps and locks can restrict effective allocation further. The target-led mode searches for a feasible marketing budget for the requested attendance target.

### 3.2 Worked allocation

| Channel | Historical ₹ | Illustrative recommended ₹ | Change ₹ |
|---|---:|---:|---:|
| Paid Social | 93,000 | 69,750 | −23,250 |
| Creator Partners | 59,000 | 44,250 | −14,750 |
| Campus Ambassadors | 42,000 | 51,113 | +9,113 |
| College Partnerships | 31,000 | 62,000 | +31,000 |
| Student Referrals | 19,000 | 38,000 | +19,000 |
| Organic Search | 14,000 | 13,310 | −690 |
| Community Groups | 16,000 | 16,577 | +577 |
| **Total** | **274,000** | **295,000** | **+21,000** |

At these allocations the registered-channel budget response is **2,302.84**, compared with the historical 1,925, giving **+377.84** before operational improvements. For Paid Social: $340(0.75)^{0.60}+93.087(0.75)^{0.50}=366.71$ credited attendees. The physical cohort lead caps do not bind at this budget-only reference allocation with the default benchmark inputs above. Alternative datasets or inputs may produce a different optimum.

### 3.3 Physical acquisition funnel and operational levers

Optimisation credit and physical acquisition attribution are kept separate. Source cohorts retain their direct response $D_g$; recipient cohorts receive their direct response plus their historical share of the projected total halo pool:

$$P_g=D_g,\quad P_j=D_j+\frac{A_{0j}}{\sum_{k\in R}A_{0k}}\sum_{g\in G}H_g$$

This preserves the overall sum without counting the same forecast attendees twice. For each channel derive historical rates $r=R_0/L_0$, $c=C_0/R_0$, $a=A_0/C_0$, $f=F_0/C_0$ (unresolved gate losses), $w=W_0/R_0$ (unresolved waitlist). Let $K_i$ be the channel lead cap. Implied baseline leads are $P_i/(rca)$, capped at $K_i$ when enforcement is enabled.

| Operational input (A) | Base | Stretch |
|---|---:|---:|
| Paid Social direct acquisition uplift | 5% | 10% |
| College Partnerships / Referrals relative registration uplift | 5% | 8% |
| Active unpaid volunteers | 20 | 35 |
| Gross leads per volunteer over campaign | 12 | 18 |
| Duplicate deduction | 30% | 25% |
| Volunteer registration / confirmation / verified attendance rates | 75% / 90% / 85% | Same |
| Gate failures prevented | 80% | 100% |
| Eligible waitlist recovery | 70% | 100% |
| Assumed waitlist eligibility (upper-bound convention) | 100% | 100% |
| Verified walk-ins | 125 | 175 |
| Venue capacity | Unspecified | Unspecified |
| Halo / halo elasticity | 10% / 0.50 | Same |

All levers are planning inputs, not measured improvements. Walk-in sensitivity range is 75–175. The reserve is shared by volunteer coordination, gate readiness and waitlist handling. Creative production is assumed to fit inside Paid Social’s allocation.

Calculation sequence:

1. Budget response: calculate direct/halo credits, physical baseline attendance and implied leads; enforce lead cap.
2. Creative refresh: for Paid Social only, add `creative uplift × direct implied leads`, limited by remaining lead headroom; do not uplift halo.
3. Early launch: `R = min(L, L × r × (1 + early uplift))` for College Partnerships and Student Referrals; other channels retain `R = L × r`.
4. Existing confirmations `C = R × c`; existing cancellation and other non-confirmation losses are embedded in historical conversion rates, not deducted a second time.
5. Gate recovery: prevented failures `C × f × prevention rate`; post-gate attendance rate `a' = a + f × prevention rate`.
6. Waitlist recovery: unresolved projected waitlist `W = max(0, min(R − C, R × w))`; recovered confirmations `W × eligibility × recovery rate`. Registered cohort attendance becomes `(C + recovered confirmations) × a'`. Recovered waitlist entries receive the post-gate rate, not a second independent gate bonus.
7. Add the separate deduplicated volunteer cohort, subject to remaining Campus Ambassador lead headroom. Volunteers use their own specified conversion rates; no additional gate/waitlist uplift is assumed for this cohort.
8. Add walk-ins outside the registration funnel. If total attendance capacity is specified, deliverable attendance = `min(demand attendance, capacity)`; otherwise show conditional demand and retain the capacity caveat.

**Volunteer example:** Base = `20 × 12 × (1 − 0.30) = 168` net leads; `168 × 0.75 × 0.90 × 0.85 = 96.39` verified attendees before any binding lead cap. Stretch = `35 × 18 × 0.75 = 472.5` net leads; `472.5 × 0.75 × 0.90 × 0.85 = 271.10` verified attendees before the cap. Base yields 8.4 net leads per active volunteer, Stretch 13.5. These are campaign-total productivity assumptions, not weekly or observed results.

For contribution reporting, each strategy is turned on sequentially and its incremental impact is the difference from the preceding run. The order is budget/caps → creative → early launch and volunteers → gate → waitlist → walk-ins → venue limit. This prevents double-counting interactions; the priority ranking is a separate business decision.

### 3.4 Forecast reconciliation

The following is a worked reproduction of the current source-code default benchmark and model equations (`seedData.ts`, `optimizer.ts`, `funnel.ts`), with ₹295,000 marketing, 10% halo, enabled lead caps and the assumptions above. The strategy deck uses rounded attendance ambitions and an earlier illustrative funnel; the dashboard recalculates from the selected dataset and settings.

| Stage | Historical actual | Base calculation | Stretch calculation |
|---|---:|---:|---:|
| Estimated unique reach (assumed) | Not available | 122,000 | 136,000 |
| Campaign leads | 3,500 | 4,109.7 | 4,454.6 |
| Registrations | 2,800 | 3,413.8 | 3,709.9 |
| Confirmations | 2,500 | 3,143.9 | 3,440.8 |
| Registered verified attendees | 1,925 | 2,573.1 | 2,831.8 |
| Walk-ins | 125 | 125 | 175 |
| **Total verified attendees** | **2,050** | **2,698.1** | **3,006.8** |
| Total-envelope CPA | ₹133.66 | ₹111.19 | ₹99.77 |

| Sequential incremental attendance | Base | Stretch |
|---|---:|---:|
| Budget utilisation and allocation | +377.84 | +377.84 |
| Creative refresh | +14.30 | +28.61 |
| Early launch and volunteers | +150.22 | +357.23 |
| Gate recovery | +54.71 | +68.38 |
| Waitlist recovery | +50.99 | +74.74 |
| Extra walk-ins | 0 | +50 |
| **Total including historical 2,050** | **2,698.06** | **3,006.80** |

The arithmetic is independently reproduced from the source's default inputs and formula sequence, rather than an execution of the deployed frontend. Small differences in displayed values may result from rounding, different selected benchmark data or binding caps. The strategy remains centred on the 2,700 Base and 3,000 Stretch ambitions.

## 4. Prioritisation framework and execution plan

Weighted score out of 5 = `0.60 × impact + 0.20 × evidence + 0.10 × execution + 0.10 × efficiency`. Impact means expected incremental verified attendees in the Base scenario; evidence measures support from data; execution reflects speed and complexity; efficiency reflects resources and incremental cost. Higher scores are better. Component scores are management judgement, not statistical ratings.

| Rank | Growth bet | I/E/X/F (out of 5) | Weighted score | Deck lift Base / Stretch |
|---|---|---|---:|---:|
| 1 | Budget optimisation | 5 / 3 / 4 / 5 | 4.50 | 378 / 378 |
| 2 | Early launch + volunteers | 4 / 3 / 3 / 4 | 3.70 | 147 / 353 |
| 3 | Gate-entry fix | 3 / 5 / 4 / 4 | 3.60 | 55 / 68 |
| 4 | Waitlist hygiene | 3 / 3 / 5 / 5 | 3.40 | 51 / 75 |
| 5 | Paid Social creative bursts | 1 / 3 / 4 / 4 | 2.00 | 14 / 29 |

For example, Budget scores `0.6×5 + 0.2×3 + 0.1×4 + 0.1×5 = 4.50`. The first two bets contribute 525/645 ≈ 81% of the original Base lift. Extra walk-ins are an independent scenario input, not a sixth growth bet. Ranking is based on the submitted strategy; experiment evidence can change it.

| Bet | Execution and owner role | Budget and dependency |
|---|---|---|
| Budget optimisation | Growth lead, Week 1 onward; incremental moves guided by marginal returns. | ₹295K marketing envelope; all 7 channels active, bounds and halo sensitivity. |
| Early launch + volunteers | Campus coordinator and societies, Week 1; recruit 20 active volunteers, scale towards 35 only with evidence; use recognition/certificates rather than assumed cash incentives. | Existing channel budgets and shared reserve; partner activity, deduplication and conversion lag. |
| Gate-entry fix | Registration and operations team, T−21 days; pre-verify groups, investigate failed scans, prepare manual desk and mock check-ins. | Shared ₹5K reserve; registration accuracy, staff and scanner readiness. |
| Waitlist hygiene | Registration coordinator, weekly; clear or explain entries aged >7 days. | Shared reserve; eligibility, capacity and communication. |
| Creative bursts | Marketing lead and designer, Week 1 onward; compare fresh creative to existing creative at comparable targeting/spend. | Within Paid Social allocation; production cost and attribution lag must be validated. |

**Tradeoffs:** Double down on budget reallocation and early campus activation; protect acquired attendance at the gate and waitlist. Do not move all spending into the cheapest historical channels because returns diminish and paid channels may have indirect effects. Generic reminders, cancellation chasing, a rigid 14-day clock and unproven nurture expansion are deprioritised. No speculative operational expansion is treated as additional attendance without evidence. Costs shared across strategies are counted only once.

## 5. Experiments, decision rules and adaptability

The five growth bets are tested through six experiments (early launch and volunteers separately). Thresholds are management guardrails, not significance tests. Compare mature comparable cohorts; use equal targeting and exposure where practicable; monitor weekly, while allowing sufficient conversion lag. If evidence or a denominator is missing, the decision is **Insufficient evidence**, not Stop.

| Experiment / primary KPI | Scale | Modify | Stop / intervene | Early signals and action |
|---|---:|---:|---:|---|
| Budget: realised marginal return / model | ≥90% | 70–<90% | <70% | CPR and incremental attendance per ₹1K; review assumptions and reallocate within bounds. |
| Early launch: registration uplift | ≥5% | 0–<5% | <0% | Signed colleges, registration pace, active referral links; expand productive partners, replace inactive ones. |
| Volunteer pilot: net leads per active volunteer over campaign | ≥12 | 6–<12 | <6 | Active volunteers, deduped leads, overlap; improve materials, focus on productive networks; scale 20→35 only if supported. |
| Gate: failures prevented | ≥80% | 60–<80% | <60% | ID verification, mock check-ins and denied clusters; investigate and activate manual resolution. |
| Waitlist: eligible recovery rate | ≥70% | 50–<70% | <50% | Entries >7 days, weekly clearance, capacity; resolve or explain rejection. |
| Creative: acquisition uplift | ≥5% | 0–<5% | <0% | CTR and CPR under comparable targeting/spend; refresh creative or stop weak test, not the channel. |

Measurement conventions: marginal-return ratio = observed incremental attendees per ₹1K / predicted incremental attendees per ₹1K; early-launch uplift = relative registration-rate change; creative uplift = relative change in attributed leads per unit spend across comparable cohorts; volunteer productivity = incremental deduplicated leads / active volunteers; gate prevention = relative reduction in final gate-failure rate versus a comparable baseline; waitlist recovery = eligible entries recovered / eligible entries. Expected gate failures require a baseline or controlled comparison, not just a raw scan count. Base volunteer productivity of 8.4 meets Modify, not Scale. All decisions need evidence, owner and a follow-up action; changes to planning assumptions require user approval.

## 6. Product and tools used

The Growth Center supports the measure → diagnose → decide → execute workflow.

| Component | Purpose |
|---|---|
| Overview | Historical funnel, applicable targets, channel comparison, trends and deterministic diagnostic rules |
| Budget simulator | Bounded optimisation, editable allocations, sensitivity and target-led budget search |
| Scenario planner | Base, Stretch and custom assumptions; operational funnel and incremental contribution |
| Experiments | Measurement, Scale / Modify / Stop decisions, insufficient-evidence handling and associated tasks |
| Campaign and execution management | Campaign owners, dates, budgets, performance observations and linked tasks |
| Data Manager | Compatible workbook import, validation and dataset-scoped state |
| AI Copilot | Data queries, numerical analysis, diagnosis, scenario comparisons and confirmed task creation |

The Copilot uses Gemini and Groq free-tier APIs. It retrieves current application data and invokes the shared calculation functions instead of inventing numerical outputs. It distinguishes historical evidence from assumptions, supports follow-ups and read-only what-if analysis, and requires confirmation before creating tasks. Starter questions help users explore its capabilities.

**Example workflow:** Identify gate losses in the overview → ask Copilot to investigate the affected cohort → review evidence and uncertainty → propose pre-verification and a corrective task → confirm owner and deadline → track execution.

### Development and deployment tools

| Tool | Purpose |
|---|---|
| Antigravity | AI-assisted application development |
| GitHub | Source control and CI |
| Vercel | Deployment and hosting |
| Gemini API and Groq API | Free-tier GenAI inference and tool calling |
| React, TypeScript, Vite, Tailwind CSS, Recharts | UI, calculations and visualisations |
| SheetJS (`xlsx`), IndexedDB, localStorage | Workbook parsing and local persistence |
| Express, Bun, `tsx` | Server, dependency management and automated testing |

Key numerical code: `optimizer.ts`, `funnel.ts`, `calculations.ts`. The Copilot uses the shared analytics and model through `src/utils/copilotTools.ts` and the server-side endpoint.

## 7. Setup instructions

The deployed product is available at [marketing-liart-gamma.vercel.app](https://marketing-liart-gamma.vercel.app/). To run locally, install Git, Bun and a compatible Node.js runtime.

From the project directory, run:

```bash
bun install --frozen-lockfile
cp .env.example .env
```

For Copilot, set your own free-tier credentials in `.env` (omit unused keys):

```dotenv
GEMINI_API_KEY_1=your_gemini_key
GROQ_API_KEY_1=your_groq_key
```

Keep credentials server-side and never commit `.env`. Configure equivalent server-side environment variables on Vercel. Provider access is required for AI functions, not the core deterministic analytics.

```bash
bun run dev
```

Open `http://localhost:3000`. The repository provides typechecking, automated tests and production build scripts:

```bash
bun run lint
bun run test
bun run build
bun run start
```

`bun run start` serves the production build with the Express server. GitHub Actions runs the repository's CI checks. General application testing has been performed; the commands above allow independent reproduction.

To explore the product, select a historical dataset and date, inspect the funnel and channel metrics, compare or edit a planning scenario, record campaign or experiment observations, and ask the Copilot a question. Confirm task proposals before saving them.

## 8. Known limitations

- **Forecast uncertainty:** Elasticity, halo, lead caps, market size and future uplift are assumptions rather than fitted causal estimates. The forecasts are conditional, not statistical confidence intervals or guarantees.
- **Attribution and coverage:** First-campaign attribution does not establish incremental causal impact; anonymous reach does not identify unique people. Audience segments are planning estimates, not demographic measurements.
- **Execution feasibility:** Venue capacity is unspecified; the historical peak of 400 arrivals/hour does not establish safe occupancy. Volunteer productivity, waitlist eligibility, scanner readiness and the adequacy of the shared ₹5,000 reserve need real-world validation. Default waitlist eligibility of 100% is an upper-bound assumption.
- **Data and persistence:** Import supports compatible INR `.xlsx` workbooks; storage is browser-local, not cross-device or multi-user. Clearing site data removes local changes. Aggregate-only observations cannot support granular person-level deduplication or admission analysis. Simulated active data is not observed campaign performance.
- **AI reliability:** Free-tier provider quotas can limit availability; important recommendations require human review. AI is advisory, not autonomous, and cannot infer missing evidence.

## References

- RISA Labs Growth APM Assignment (problem statement), `Attendee Dataset.xlsx` and its Field guide.
- `RISA_Growth_Strategy_Draft_2.pdf`, slides 1–3.
- External research linked in Section 1; application model and setup source linked in Sections 2 and 6–7.
- [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) and [Groq rate limits](https://console.groq.com/docs/rate-limits).
