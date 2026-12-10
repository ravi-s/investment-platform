# Personal Investment & Portfolio Platform — Implementation Tracker Amendment

**Amendment date:** December 10, 2026  
**Development checkpoint:** Day 50 — backend import-route hardening complete; investor-facing UI work is the next active workstream  
**Project milestone:** Milestone 1 — Zerodha Portfolio Management  
**Companion requirements:** `Master_Requirements_Amendment_2026-12-10.md`  
**Previous checkpoint:** November 25, 2026 amendment, supplemented by Day 47–50 implementation work  
**Purpose:** Carry forward the November 25 implementation plan, record the latest reported engineering checkpoint, and establish the ordered UI implementation plan. This amendment supplements earlier tracker entries; it does not erase historical completion evidence or deferred work.

## 1. Product milestone and scope

### Milestone 1 — Zerodha Portfolio Management

**Goal:** A user can manage a single Zerodha portfolio containing equity and mutual-fund investments; import historical and recurring transactions; review holdings and valuation; and understand investment performance through reliable investor-facing views.

For this milestone:

- One user-created portfolio (for example, `Zerodha`) contains both equity and mutual-fund investments.
- Equity and mutual-fund reports may use different source formats and adapters.
- Both report types normalize into the common transaction model.
- Asset type and exposure are classification/reporting dimensions, not separate portfolio ownership boundaries.
- With one provider in scope, the Zerodha portfolio itself is the consolidated view; a separate consolidated-portfolio entity is not required.
- WealthIndia, UvaWealth, WintWealth, other providers, broker API integrations and multi-provider consolidation remain out of scope for this milestone.

## 2. Day 50 checkpoint

### 2.1 Backend implementation status

The following capabilities were implemented in earlier work and remain part of the current baseline:

- Backend and frontend authentication, session restoration, protected routes and logout.
- Portfolio ownership authorization.
- Transaction processing for supported BUY, SELL and SPLIT activity.
- Holdings, portfolio and valuation service foundations.
- Equity market-price and mutual-fund NAV data foundations, with a common price-resolution boundary.
- Portfolio XIRR implementation; reuse it and validate its cash-flow semantics rather than introducing a competing engine.
- CSV parsing, validation and staged transaction import: stage, preview and explicit apply.
- Import batches, batch items, import history, file content hashing and atomic batch application.
- Historical mutual-fund transaction adapter and staging through the existing import infrastructure.
- ISIN-based security identification.
- Import provenance fields and row-level duplicate classification.
- Apply-time revalidation and safeguards against partial financial application.
- Mutual-fund CSV validation that aggregates row-level errors with original CSV row numbers and rejects the file without partial staging.

### 2.2 Day 47–50 reported verification

The latest results reported by the developer are:

| Check | Reported result |
|---|---:|
| Full backend regression | 31 test files passed; 359 tests passed |
| Transaction route tests | 56 tests passed |
| TypeScript compilation (`tsc --noEmit`) | Successful |

These are developer-reported results, not test runs independently performed while preparing this amendment. Re-run the checks on the current GitHub working tree before recording a later baseline.

The Day 50 route-test work included coverage for missing required headers, duplicate headers, malformed CSV syntax and row-number propagation, validation failures leaving no persisted import state, apply atomicity/concurrency and batch access controls.

### 2.3 Historical mutual-fund dataset — still not applied

The prepared dataset remains:

- 477 transactions: 396 BUY and 81 SELL.
- 10 active schemes represented in the November 16, 2026 holdings statement.
- Signed-unit reconciliation to all 10 scheme closing balances, to three decimal places.
- Two confirmed distinct ICICI FoF purchases on May 5, 2026; both must be retained.

The dataset's application staging, explicit review, application and post-import reconciliation remain outstanding. Do not mark this work complete merely because adapter and route tests pass.

### 2.4 Frontend baseline

- No frontend changes have been made since November 24, 2026, as reported by the developer.
- The November 24 frontend snapshot in the Project Library is therefore the current starting reference.
- The uploaded ZIP previously reviewed was a source snapshot without `.git` or `node_modules`; it is not a verifiable live Git working tree.
- GitHub remains canonical. Inspect the current checked-in branch before editing and treat Library snapshots as reference material, not proof of the current working tree.

## 3. Product design direction

The UI should follow a precision-oriented investment cockpit:

- Muted neutral surfaces provide structure; semantic colors are reserved for meaningful positive, warning and negative states.
- Clear hierarchy, restrained decoration and readable financial typography.
- Two levels of information: an executive portfolio pulse and analytical drill-down.
- Desktop supports detailed tables, filtering and analysis; mobile prioritizes portfolio pulse, important data-quality states and essential actions.
- Every valuation and performance figure must communicate its effective date and calculation basis where relevant.
- Do not display unvalidated financial calculations as authoritative.

### Primary application views

| Route | View | Primary purpose |
|---|---|---|
| `/` | Executive Cockpit | Portfolio summary, allocation, valuation and data-quality pulse |
| `/holdings` | Holdings & Analytics | Searchable holdings with equity/MF filters and instrument details |
| `/transactions` | Activity | Applied transaction and corporate-action history |
| `/imports` | Data Imports | Upload, validate, stage, review, apply and inspect import history |

Login and registration remain separate authentication routes. Route names are proposed UI destinations; map them to the existing router and API contracts rather than assuming new backend endpoints exist.

## 4. Ordered implementation plan

The UI should be implemented incrementally. First establish the shell and authentication regression safety, then deliver the Cockpit and core data views. Do not build advanced analytics ahead of validated backend calculations.

### Workstream 6 — Investor-facing frontend

**Goal:** Deliver a usable, responsive UI over existing backend capabilities and add only narrowly scoped backend support where a screen exposes a genuine contract gap.

#### UI-1 — Inspect frontend baseline and establish application shell

Tasks:

1. Inspect the November 24 frontend source and the current checked-in branch before editing.
2. Review `package.json`, Vite configuration, routing, `App`, `MainLayout`, authentication provider, API client/services, existing styles and frontend tests.
3. Map existing frontend routes and API calls to the current Fastify route contracts. Do not invent endpoint names from design sketches.
4. Establish the application navigation shell for the four primary views: Cockpit, Holdings, Transactions and Imports.
5. Define shared page layout, typography, spacing, neutral surface tokens, semantic status colors and responsive breakpoints using the existing styling stack.
6. Preserve login, registration, session restoration, protected-route behavior and logout.
7. Add or update focused tests for navigation, authentication guards and shared layout behavior.
8. Run frontend tests, production build and backend regression checks.

**Exit criteria:**

- The application shell is navigable and responsive.
- Existing authentication workflows continue to work.
- Route-to-API mapping is documented.
- No duplicate API client or parallel authentication mechanism is introduced.
- Tests and production build pass, with actual output recorded.

#### UI-2 — Executive Cockpit

**Goal:** Provide a trustworthy at-a-glance portfolio view.

Tasks:

1. Inspect existing portfolio summary, holdings and valuation API contracts.
2. Identify which summary values are directly supported and which require additional validated calculations.
3. Display total portfolio value with its valuation/as-of date.
4. Display equity and mutual-fund allocation using the existing instrument classifications.
5. Show invested amount/cost basis and gain/loss only where the backend calculation semantics are verified.
6. Surface missing prices/NAVs, stale valuation inputs and other actionable data-quality conditions.
7. Add loading, empty, partial-data and error states.
8. Add focused component and integration tests for displayed values and data states.

**Exit criteria:**

- All displayed figures are traceable to existing API responses or explicitly approved, tested additions.
- The view discloses valuation date and does not imply unavailable same-day prices/NAVs.
- Missing or stale data is visible rather than silently hidden.
- No unvalidated XIRR, P&L or benchmark comparison is presented as authoritative.

#### UI-3 — Holdings & Analytics

**Goal:** Make the portfolio's current positions inspectable.

Tasks:

1. Inspect the existing holdings API response and its security, quantity, price/NAV and valuation fields.
2. Implement a searchable and sortable holdings table.
3. Add equity and mutual-fund filters without splitting the portfolio.
4. Show instrument name, classification, units/quantity, latest price or NAV, effective price/NAV date, market value and portfolio allocation where available.
5. Show cost basis and unrealized P&L only when the underlying lot/cost-basis calculation is validated.
6. Provide useful empty, loading, error, stale-price and missing-price states.
7. Design a mobile presentation that preserves essential information without simply shrinking the desktop table.
8. Add tests for filtering, sorting, formatting and incomplete valuation data.

**Exit criteria:**

- Holdings shown by the UI agree with the backend portfolio/holdings response.
- Equity and mutual-fund filters operate over the same portfolio.
- Price/NAV effective dates and incomplete data are represented accurately.
- Financial fields without validated backend support are omitted or clearly marked unavailable.

#### UI-4 — Activity / Transactions

**Goal:** Provide an auditable view of applied financial activity.

Tasks:

1. Inspect existing transaction list and detail API contracts.
2. Display applied BUY, SELL, SPLIT and supported corporate-action activity.
3. Add practical filters such as date range, instrument and activity type where supported by the API.
4. Preserve transaction dates, quantities, values and security identity.
5. Expose source/import provenance where available, without making the normal activity view unnecessarily dense.
6. Distinguish applied financial transactions from staged import rows.
7. Add loading, empty and error states, plus tests for filters and transaction rendering.

**Exit criteria:**

- Activity view reflects applied ledger records, not unreviewed staged items.
- Transaction details remain consistent with backend records.
- Provenance can be traced where the API exposes it.

#### UI-5 — Data Imports

**Goal:** Expose the existing safe staged-import workflow through the UI.

Tasks:

1. Inspect the current import routes, supported report types, request/response schemas and batch lifecycle.
2. Implement file selection/upload and report-type selection or identification using supported backend behavior.
3. Display parse and validation results, including original source row numbers.
4. Present batch summary and row-level review, including new rows, duplicate classifications, identity conflicts, review-required rows, warnings and errors.
5. Make clear that staging does not create transactions or change holdings.
6. Require an explicit user confirmation before apply.
7. Display apply outcome and import history.
8. Prevent accidental repeated submissions and handle in-progress/error states.
9. Add tests for validation failures, review states, explicit apply and API error handling.
10. Keep the 477-row historical MF application as a separately controlled data operation; do not silently apply it as part of UI development.

**Exit criteria:**

- The UI follows `Upload → Identify/select format → Parse/normalize → Validate → Stage → Preview/review → Explicit apply`.
- No financial transaction is created before explicit apply.
- Row-level issues and duplicate classifications are understandable.
- The UI does not claim success until the backend confirms it.
- Failed validation/application does not leave partial financial effects.

#### UI-6 — Responsive behavior, accessibility and end-to-end verification

Tasks:

1. Verify desktop, tablet and mobile layouts for all primary routes.
2. Ensure keyboard navigation, visible focus, semantic labels and readable contrast.
3. Verify loading, empty, error, stale-data and missing-data states consistently.
4. Exercise end-to-end workflows: login, portfolio selection, Cockpit, Holdings, Activity, import staging/review and explicit apply in a controlled test environment.
5. Verify that backend authorization remains authoritative for all protected data and actions.
6. Run frontend tests, production build, TypeScript checks and full backend regression.
7. Record exact commands and results; update this tracker only from observed output.

**Exit criteria:** Core UI workflows are exercised end to end, responsive behavior is acceptable, and all displayed financial data is backed by stable API contracts and validated calculations.

## 5. Workstream 7 — Analytical completion

These items are part of the broader Milestone 1 financial-quality objective, but must be implemented and validated independently of the initial UI shell.

### WI-7.1 — FIFO acquisition lots and realized/unrealized P&L

- Inspect existing transaction and performance services first.
- Add domain tests using independently cross-verified reference cases.
- Build acquisition lots from eligible BUY transactions and allocate SELL/redemption quantities deterministically.
- Handle same-day ordering, partial/full lot consumption, insufficient units, decimal precision and repeatable recalculation.
- Explicitly classify switches, STP legs, dividends/reinvestments, splits, reversals and other non-standard activity.
- Keep tax treatment separate from basic accounting P&L.

**Acceptance:** Deterministic allocation, no overselling, lot balances agree with holdings, recalculation is repeatable and tests cover edge cases.

### WI-7.2 — Validate portfolio and instrument performance

- Validate dated external cash-flow semantics and terminal valuation for the existing XIRR implementation.
- Validate treatment of purchases, sales, dividends, reinvestments, splits and other supported events.
- Ensure realized and unrealized P&L are not double counted.
- Do not calculate consolidated XIRR as an average of instrument returns.

**Acceptance:** Results reconcile to independently calculated reference cases and are covered by domain tests.

### WI-7.3 — Historical portfolio valuation series

- Use applied transactions and persisted historical prices/NAVs.
- Distinguish portfolio value from investment return.
- Define behavior for missing historical price/NAV observations and non-trading days.
- Add API support only after agreeing on the time-series semantics.

**Acceptance:** Historical values are reproducible for selected dates and disclose data gaps.

### WI-7.4 — Benchmark comparison

- Decide benchmark and total-return methodology before implementation.
- Use an appropriate total-return benchmark series where comparison is intended.
- Do not compare portfolio XIRR with a price-only index series or mix incompatible return methodologies.

**Acceptance:** Benchmark methodology, dates and data source are documented and tests cover the calculation.

### WI-7.5 — Tax-lot and after-tax views

- Defer until basic transaction classification, FIFO and holding-period calculations are reliable.
- Define applicable tax rules and effective dates before implementation.
- Keep tax estimates distinct from accounting P&L.

**Acceptance:** Rules are documented, independently reviewed and tested before user-facing tax figures are exposed.

## 6. Future investment-intelligence work — deferred

The following are potential later increments and are not prerequisites for the initial four UI views:

- **MF look-through / X-Ray:** Combine direct equity exposure with fund-level disclosed holdings. Requires dated AMC portfolio disclosures, security mapping, coverage metrics and stale-data handling.
- **Investment thesis tagging:** Allow a user to record a holding thesis, rationale, review date and criteria. Keep user-authored thesis data separate from transaction facts.
- **Rule-based alerts and allocation drift:** Define reliable inputs, thresholds, notification behavior and user controls before implementation.
- **Additional providers and asset classes:** WealthIndia, UvaWealth, WintWealth, bonds and other sources require separate scope and source-format assessment.

Keep the architecture extensible, but do not implement these ahead of the core milestone.

## 7. Continuing engineering guardrails

- Follow RED → GREEN → REFACTOR.
- Inspect the current checked-in code, API contracts and tests before editing.
- GitHub is canonical; Library snapshots are reference artifacts.
- Prefer extending existing services, repositories and API contracts over parallel implementations.
- Do not create backend endpoints merely to match proposed frontend route names.
- Keep financial calculations in backend domain services; the frontend presents results and their basis.
- Staging must remain free of financial side effects; application must be explicit and atomic.
- Preserve source provenance and confirmed distinct executions.
- Never deduplicate solely on date, security, type, quantity and price.
- Reuse the existing XIRR implementation; validate before exposing results.
- Distinguish implemented foundations from calculations that are complete and independently validated.
- Do not mark a capability complete until it has been exercised and verified.
- Record actual test/build output and distinguish developer-reported results from fresh verification.

## 8. Immediate next actions

1. Adopt this amendment and its companion requirements amendment as the December 10 planning baseline.
2. Inspect the November 24 frontend snapshot and the current checked-in frontend branch.
3. Complete UI-1: route/API inventory, shared application shell and authentication regression checks.
4. Proceed to UI-2, the Executive Cockpit, only after the shell and API mapping are stable.
5. Keep historical MF staging/application and analytical completion tracked as separate work; do not conflate UI progress with financial-data completion.
