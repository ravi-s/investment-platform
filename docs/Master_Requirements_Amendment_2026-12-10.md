# Personal Investment & Portfolio Platform — Master Requirements Amendment

**Amendment date:** December 10, 2026  
**Product milestone:** Milestone 1 — Zerodha Portfolio Management  
**Companion tracker:** `Implementation_Tracker_Amendment_2026-12-10.md`  
**Previous requirements checkpoint:** November 25, 2026  
**Purpose:** Extend the product requirements with the investor-facing UI structure, interaction requirements, responsive behavior and staged analytical roadmap. This amendment supplements earlier master requirements; it does not replace prior domain, financial-correctness or import-integrity requirements.

## 1. Product objective

The initial product milestone shall provide a usable investment-management experience for a user's Zerodha investments.

A user shall be able to:

1. Sign in and manage an authenticated session.
2. Create and access one portfolio representing Zerodha.
3. Import historical equity transactions.
4. Import historical mutual-fund transactions.
5. Review and explicitly apply staged imports.
6. Import updated reports periodically, normally monthly.
7. View holdings, valuation, transaction activity and investment performance as the underlying calculations become reliable.

The Zerodha portfolio contains both equity and mutual-fund investments. The user shall not need separate portfolios by asset class.

## 2. Portfolio concepts and scope

### 2.1 Initial portfolio model

For this milestone:

- The user creates one portfolio, for example `Zerodha`.
- That portfolio contains all supported Zerodha equity and mutual-fund investments.
- The portfolio is the primary boundary for holdings, transactions, valuation and performance.
- The same portfolio may be viewed through asset-class filters such as equity and mutual funds.
- Asset class and instrument type are classifications, not separate portfolio ownership boundaries.
- With only one provider in scope, this portfolio also serves as the consolidated view. A separate consolidated-portfolio entity is not required initially.

### 2.2 Provider independence

The application shall model investments and their classifications independently of an external platform's presentation.

The initial supported provider is Zerodha. Other providers, including WealthIndia, UvaWealth and WintWealth, remain outside this milestone.

The design should preserve source/provider identity so additional providers can be introduced later without changing the meaning of securities, transactions or financial calculations.

### 2.3 Instrument classification

The system shall distinguish, as needed for reporting:

- Instrument type: stock, ETF, mutual fund, bond and other supported instruments.
- Asset exposure/class: equity, debt, hybrid, gold and other supported categories.
- Trading/valuation mechanism: exchange-traded, NAV-based or another applicable mechanism.

Classification must not be inferred solely from the platform or report name. Security/reference data shall maintain the classification and use it consistently across views.

## 3. Import requirements

### 3.1 Supported sources

The first release shall support user-uploaded Zerodha reports for:

- Equity transactions.
- Mutual-fund transactions.

The two report types may have different source formats and parsing adapters. Both shall normalize into the common internal transaction representation.

Broker API integration is deferred. A future API connector may feed the same normalization and staging pipeline.

### 3.2 Import workflow

Every supported import shall follow:

`Upload → Identify/select format → Parse/normalize → Validate → Stage → Preview/review → Explicit apply`

Requirements:

- Identify the provider and report type, automatically only when confidence is sufficient or otherwise through explicit user selection.
- Verify that the import is appropriate for the selected portfolio.
- Preserve original source evidence.
- Report row-level validation errors and warnings, retaining original source row numbers.
- Resolve security identity using stable identifiers where available, including ISIN for applicable instruments, with controlled fallback rules.
- Display the staged batch and its items before application.
- Require explicit user action to apply.
- Staging must not create financial transactions or alter holdings.
- Applying must use the atomic transaction workflow.
- Failed application must not leave partial financial effects.

### 3.3 Provenance and auditability

For each imported transaction, preserve sufficient information to trace it back to its source, including where available:

- Provider/platform.
- Report type.
- Import batch.
- Original filename.
- Original source row number.
- Broker trade/execution identifier.
- Broker order identifier.
- External security identifier, such as ISIN.

Provenance must remain traceable after the staged item is applied to a financial transaction. If the schema does not provide that association, document and test the smallest suitable solution before changing the schema.

### 3.4 Monthly and overlapping imports

The system shall support repeated imports over time, including reports whose date ranges overlap previously imported reports.

Requirements:

- Re-uploading the exact same file must not create duplicate financial transactions.
- A modified or overlapping report must be checked at transaction level; file hashing alone is insufficient.
- Transaction identity must use reliable source identifiers where available.
- When source identifiers are absent, use a documented identity strategy that does not discard legitimate distinct executions.
- Identical date, security, transaction type, quantity and price values are not, by themselves, proof that two records are duplicates.
- Confirmed distinct executions must both be retained.
- The preview must make duplicate candidates, skipped rows, warnings and new rows understandable to the user.
- Apply-time revalidation must protect against a batch becoming stale between preview and application.

### 3.5 Historical import reference dataset

The prepared mutual-fund dataset:

- Contains 477 selected transactions representing 10 active schemes in the November 16, 2026 holdings statement.
- Reconciles by signed units to the statement's closing scheme balances to three decimal places.
- Contains two identical-looking ICICI Prudential Income Plus Arbitrage Omni FoF purchases dated May 5, 2026; these are distinct executions and both must be retained.
- Has not yet been imported into the application as of this amendment.

Completion requires staging, review, explicit application and post-import reconciliation. Historical equity import shall be assessed and reconciled independently against appropriate Zerodha reports/statements.

## 4. Holdings and valuation requirements

### 4.1 Holdings

Holdings shall be derived from applied transactions and supported corporate actions, not from unreviewed staged rows.

The portfolio shall support:

- Security-level units/quantity.
- Equity and mutual-fund holdings in the same portfolio.
- Historical transaction lookup.
- Holdings as of a requested date, subject to available transaction and price history.
- Reconciliation against external statements.
- Classification-based filtering without creating separate portfolios.

### 4.2 As-of-date valuation

Portfolio valuation shall be based on persisted market data:

- Listed equity and ETFs use the latest valid closing price on or before the selected valuation date.
- Mutual funds use the applicable NAV effective on or before the selected valuation date.
- The valuation response and UI shall disclose the effective price/NAV date used.
- Weekends, market holidays, missing prices and stale data must be handled explicitly.
- The UI must not imply that a value is an exact same-day close/NAV if the latest available data is older.
- Portfolio calculations and dashboard rendering should not depend on a live external market-data request for every view.

Bond valuation is outside the first valuation scope unless the existing implementation already supports a reliable, documented method.

### 4.3 Historical valuation

The system should support portfolio valuation over time using historical transactions and persisted historical prices/NAVs.

A chart of portfolio value must be clearly distinguished from a return measure because contributions and withdrawals affect value. Historical valuation must disclose material data gaps.

## 5. Performance and investor analytics

The investor-facing experience shall progressively provide the following, only as the underlying calculation semantics are implemented and validated.

### 5.1 Portfolio overview

- Total current value and valuation date.
- Invested amount/cost basis, with calculation semantics documented.
- Realized and unrealized gain/loss when the required lot accounting is available.
- Asset allocation by exposure/classification.
- Equity versus mutual-fund breakdown.
- Data-quality status for stale or missing price/NAV inputs.

### 5.2 Holdings analytics

- Units/quantity.
- Latest available price or NAV and its effective date.
- Market value.
- Portfolio allocation.
- Cost basis and unrealized gain/loss when supported by validated lot accounting.
- Security/scheme-level performance only when calculation semantics are valid.

### 5.3 Portfolio performance

- Historical portfolio valuation.
- Portfolio XIRR using the existing portfolio-service implementation after its dated cash-flow semantics are validated.
- Realized and unrealized P&L, with no double counting.
- Clear treatment of external cash flows, purchases, sales, dividends, reinvestments, splits and other supported events.

**Calculation rule:** Consolidated/portfolio XIRR must be computed from the relevant dated cash flows and terminal valuation. It must not be calculated by taking a simple average of individual instrument or category returns.

Valuation growth and investment return are different measures and must be labelled accordingly.

### 5.4 Benchmark comparison

Benchmark comparison is not required for the first UI increment. Before implementation, define the benchmark, period, data source and return methodology. Where investment return is compared, use a compatible total-return series; do not compare portfolio XIRR with a price-only index series as though the methodologies were equivalent.

### 5.5 Tax and after-tax views

Advanced tax reporting, tax-lot optimization and after-tax liquidation value are deferred. Tax treatment must remain separate from basic accounting P&L. Do not expose tax estimates until applicable rules, effective dates and calculation behavior are documented and tested.

## 6. Financial correctness

- Holdings quantities must reconcile to the applied transaction ledger and supported corporate actions.
- FIFO acquisition-lot accounting shall be deterministic and auditable where required for realized/unrealized P&L.
- Redemptions/sales must not consume more units than available.
- Same-day transaction ordering must use execution time or another reliable sequence where available.
- Switch/STP legs, dividends/reinvestments, splits, reversals and other non-standard activity must be explicitly classified; do not silently treat every row as ordinary BUY or SELL.
- Tax treatment remains separate from basic accounting P&L.
- Decimal precision and rounding rules must be explicit and tested.
- Existing XIRR implementation shall be reused and extended rather than duplicated.
- The UI shall not calculate independent financial results that conflict with backend domain services.

## 7. User experience requirements

### 7.1 Design principles

The UI shall provide a precision-oriented investment cockpit:

- Muted neutral surfaces shall provide the structural framing.
- Green, amber and red shall be used selectively for meaningful positive, warning and negative states, not as decoration.
- Strong information hierarchy and readable financial typography shall support quick scanning.
- The experience shall provide an executive summary and analytical drill-down.
- Financial figures shall include relevant dates, units and calculation context.
- The interface shall not expose unnecessary provider-specific complexity.
- The interface shall explain what data was imported, what needs attention and what a displayed valuation/performance figure represents.

### 7.2 Primary application views

The initial application shall provide four primary views. These are frontend navigation destinations; they do not imply that identically named backend endpoints must be created.

| Route | View | Requirements |
|---|---|---|
| `/` | Executive Cockpit | Portfolio value and valuation date, allocation, supported summary metrics and data-quality alerts |
| `/holdings` | Holdings & Analytics | Searchable/sortable holdings, equity and mutual-fund filters, price/NAV dates and supported position metrics |
| `/transactions` | Activity | Applied transaction history, practical filters and traceable source details where available |
| `/imports` | Data Imports | Upload, validation, staging, batch preview, review, explicit apply and import history |

Login and registration remain separate authentication routes.

### 7.3 Executive Cockpit

The Cockpit shall:

- Present total portfolio value and its valuation/as-of date when available.
- Show equity and mutual-fund allocation from backend classifications.
- Show cost basis, realized/unrealized P&L and XIRR only when the relevant calculation is available and validated.
- Surface stale or missing price/NAV data and other actionable data-quality conditions.
- Distinguish portfolio value from investment return.
- Provide clear loading, empty, partial-data and error states.

The first increment shall not require benchmark alpha, tax-harvesting recommendations or stop-loss alerts.

### 7.4 Holdings & Analytics

The holdings view shall:

- Support search and sorting.
- Filter equity and mutual funds within the same portfolio.
- Show instrument name and classification, units/quantity, latest price/NAV, effective price/NAV date, market value and allocation where available.
- Show cost basis and unrealized P&L only when supported by validated backend calculations.
- Make stale and missing valuation inputs visible.
- Provide a mobile-friendly presentation that preserves essential information rather than simply shrinking a desktop table.

Do not expose individual XIRR, benchmark alpha or STCG/LTCG figures until their calculation and data requirements are satisfied.

### 7.5 Activity / Transactions

The activity view shall:

- Display applied financial transactions and supported corporate actions.
- Support practical filtering by date range, instrument and activity type where the API supports it.
- Preserve transaction date, security identity, quantity and relevant financial values.
- Expose source/import provenance where available.
- Clearly distinguish applied transactions from staged import rows.
- Provide loading, empty and error states.

### 7.6 Data Imports

The imports view shall:

- Support the existing upload and report-identification/selection workflow.
- Display parse and validation results, including original source row numbers.
- Present batch-level and row-level review information.
- Explain new rows, duplicate classifications, identity conflicts, review-required rows, warnings and errors.
- State clearly that staging does not create transactions or alter holdings.
- Require explicit confirmation before application.
- Display application results and import history.
- Prevent accidental repeated submissions and communicate in-progress and failure states.
- Never claim an import was applied until the backend confirms success.

The UI must use existing API contracts where available. Add backend capabilities only for demonstrated contract gaps, following the project's test-first workflow.

## 8. Responsive behavior, accessibility and interaction states

### 8.1 Responsive behavior

- Desktop shall support detailed tables, filters and analytical drill-down.
- Mobile shall prioritize the portfolio pulse, essential holding information, data-quality alerts and critical import actions.
- Navigation shall remain usable across desktop and mobile form factors.
- Dense tables may use a purpose-designed mobile list/card presentation where necessary; do not merely compress all desktop columns.

### 8.2 Accessibility

- Use semantic page structure, labels and controls.
- Ensure keyboard navigation and visible focus states.
- Maintain readable contrast and legible financial values.
- Do not rely on color alone to communicate gain/loss, warning or error status.

### 8.3 Required interaction states

All primary views and important workflows shall provide appropriate:

- Loading state.
- Empty state.
- Validation/error state.
- Partial-data state where applicable.
- Stale-price/NAV state.
- Missing-price/NAV state.
- Success/confirmation state for completed user actions.

## 9. Explicitly deferred scope

The following are not required for the initial UI release or this Milestone 1 increment unless separately approved:

- WealthIndia, UvaWealth and WintWealth import adapters.
- Broker/platform API integrations.
- Multiple consolidated portfolios or multi-provider consolidation.
- Multiple external accounts under one provider.
- Family or goal-based portfolio aggregation.
- Splitting one execution across multiple portfolios.
- Advanced tax reporting, tax optimization and after-tax liquidation modeling.
- Sophisticated bond pricing/accrued-interest valuation.
- Cross-provider reconciliation and duplicate detection.
- Mutual-fund look-through/X-Ray based on AMC portfolio disclosures.
- Holding-level investment thesis tagging and review workflows.
- Rule-based alerts, automated recommendations and allocation-drift notifications.
- Benchmark alpha until benchmark data and methodology are defined and validated.

The architecture should avoid blocking future capabilities, but should not implement them ahead of demonstrated need.

## 10. Acceptance criteria for Milestone 1

Milestone 1 is complete when:

1. A user can create and manage a Zerodha portfolio through the UI.
2. Equity and mutual-fund investments can both belong to that same portfolio.
3. Historical imports are staged, reviewed and explicitly applied.
4. The prepared 477-row MF dataset is imported and reconciled to the 10-scheme statement balances.
5. Supported historical equity imports are reconciled to their source statements.
6. Monthly imports work safely with overlapping report periods.
7. Duplicate protection retains legitimate distinct executions and preserves source provenance.
8. Holdings and valuation use the correct instrument-specific price/NAV data and disclose valuation dates.
9. Portfolio and instrument analytics exposed to users are backed by tested financial calculations.
10. The UI provides a useful portfolio overview, holdings, transaction history and safe import workflow.
11. Performance views expose only validated metrics and clearly distinguish valuation from return.
12. Responsive layouts and required interaction states are implemented for the primary workflows.
13. Backend regression tests, frontend tests and production build pass; actual results are recorded in the tracker.

## 11. Engineering guardrails

- Follow RED → GREEN → REFACTOR.
- Inspect existing schema, services, API contracts and tests before introducing new abstractions or migrations.
- Reuse the existing import pipeline, transaction services, holdings model, price-resolution boundary and XIRR implementation where appropriate.
- Keep adapters responsible for source-format interpretation; keep normalized domain calculations provider-independent.
- Keep staging separate from financial application.
- Preserve transaction provenance and original source evidence.
- Treat GitHub as the canonical source for implementation and project documentation.
- Treat frontend route names as navigation choices, not implied backend API contracts.
- Keep financial calculations authoritative in backend domain services.
- Distinguish implemented foundations from calculations that are complete and independently validated.
- Do not present unavailable or unvalidated metrics as authoritative.
