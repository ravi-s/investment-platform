# Zerodha Import Schema Assessment

**Working status:** Proposed design; no schema changes applied.
**Scope:** Milestone 1 — Zerodha Portfolio Management (WP1), with the duplicate/auditability decisions agreed on 2026-12-01.

## 1. Domain-model decision

A single user-owned `portfolios` row represents the Zerodha portfolio. Equity and mutual-fund investments coexist in that portfolio. `securities` provides instrument identity/classification; `transactions` and `holdings` remain scoped to the portfolio. No separate portfolio, account, or consolidated-portfolio entity is needed for this milestone.

## 2. Existing provenance path

The current schema already provides a usable provenance chain:

`transaction_import_batches` → `transaction_import_batch_items` → `transactions`

- `transaction_import_batches` identifies the user, portfolio, uploaded content hash and batch lifecycle.
- `transaction_import_batch_items` preserves `source_file`, `source_row_number`, `isin`, `trade_id`, and `order_id`, as well as normalized transaction fields.
- `transaction_import_batch_items.transaction_id` links an applied item to its created transaction. A partial unique index prevents one transaction from being associated with multiple import items.

This means we do not need to duplicate the five row-level provenance fields onto `transactions` for the current one-source-item/one-created-transaction workflow. Audit queries can join the transaction to its source item and batch. This conclusion assumes imported transactions are not later detached from their batch-item association; transaction deletion/correction semantics should preserve or explicitly handle that association.

## 3. Identified gaps

| Gap | Current state | Required capability |
|---|---|---|
| Provider identity | Not stored on batch | Identify the source platform (`ZERODHA`) |
| Report type | Not stored on batch | Distinguish equity and mutual-fund transaction reports |
| Row classification | Not stored | Persist `NEW`, duplicate, conflict and review classifications |
| Classification explanation | Not stored | Explain why a row was classified a particular way |
| Duplicate reference | Not stored | Point to the prior staged/applied source item when applicable |
| Apply filtering | All items are applied | Apply only eligible `NEW` rows; skip duplicates; block unresolved conflicts/review rows |

## 4. Proposed smallest schema extension

Add one forward-only migration (next migration number after the current `019`):

### Batch-level metadata

- `provider TEXT NOT NULL`, with existing rows backfilled as `ZERODHA` because the current staging adapter is the Zerodha adapter.
- `report_type TEXT NOT NULL`, with existing rows backfilled as `UNKNOWN` because historical batch report type cannot safely be inferred from the current schema alone.

New staging calls should supply an explicit report type such as `MUTUAL_FUND_TRANSACTIONS` or `EQUITY_TRANSACTIONS`. Report type is provenance, not part of the execution identity key.

### Row-level classification

- `classification TEXT NOT NULL`, constrained to `NEW`, `DUPLICATE_APPLIED`, `DUPLICATE_STAGED`, `IDENTITY_CONFLICT`, or `REVIEW_REQUIRED`.
- `classification_reason TEXT NULL` for an explainable audit record.
- `duplicate_of_item_id INTEGER NULL REFERENCES transaction_import_batch_items(id)` to point to the source item that caused a duplicate/conflict classification.

For pre-existing staged rows, the migration should use `REVIEW_REQUIRED` rather than assume `NEW`; their transaction identities were not checked. New rows must be classified by the staging service before the batch is returned.

## 5. Execution identity and classification rules

Execution identity is scoped to:

`portfolio_id + provider + trade_id`

`report_type` is deliberately excluded so the same broker execution is recognized across report variants. The lookup joins batch items to their parent batch. The initial implementation can use a transactionally protected repository lookup; a cross-table unique index is not available in SQLite without denormalizing provider onto each item or introducing another identity table. Avoid that added complexity unless concurrency evidence requires it.

- No `trade_id`: `REVIEW_REQUIRED`; never deduplicate from economic attributes alone.
- Matching trade ID and matching normalized execution details already applied: `DUPLICATE_APPLIED`.
- Matching trade ID and matching details in another staged batch: `DUPLICATE_STAGED`.
- Matching trade ID but conflicting normalized details: `IDENTITY_CONFLICT`.
- Different trade IDs: retain both, even if date, security, type, quantity and price match.
- Same order ID with different trade IDs: retain both executions.
- Rejected batches do not reserve an execution identity.

The two ICICI FoF purchases on 2026-05-05 must remain two `NEW` rows because their trade IDs differ (`2688518626` and `2694779745`).

## 6. Application rules

- Preserve every source row in the batch, including duplicates and rows requiring review.
- Only `NEW` rows create transactions.
- `DUPLICATE_APPLIED` and `DUPLICATE_STAGED` rows remain visible and are skipped for financial creation.
- `IDENTITY_CONFLICT` and unresolved `REVIEW_REQUIRED` rows block application.
- Revalidate execution identity inside the atomic apply transaction because another batch may have been applied or rejected since staging.
- Keep the existing atomic boundary covering transaction creation, item-to-transaction association, holdings changes, import history and batch status.

A later explicit review operation must define how a `REVIEW_REQUIRED` row is resolved (keep as a distinct execution or skip). Until that exists, unresolved review rows must block application.

## 7. RED-test plan

Before adding the migration or implementation, add tests for:

1. Batch repository persists provider and report type.
2. Batch-item repository persists classification, reason and duplicate reference.
3. A first row with a trade ID stages as `NEW`.
4. A matching trade ID with matching details in an applied batch is retained as `DUPLICATE_APPLIED`.
5. A matching trade ID with matching details in another staged batch is retained as `DUPLICATE_STAGED`.
6. A matching trade ID with changed transaction details is retained as `IDENTITY_CONFLICT`.
7. Missing trade ID is retained as `REVIEW_REQUIRED`.
8. Repeated trade ID within one file retains both source rows and classifies the later row appropriately.
9. Same order ID with distinct trade IDs remains two `NEW` rows.
10. Identical economic attributes with distinct trade IDs remain two `NEW` rows, including the two confirmed ICICI purchases.
11. Applying a batch skips duplicate rows and creates transactions only for eligible `NEW` rows.
12. Conflict/review rows block application without transactions, holdings, item associations, import history or batch status changes.
13. Apply-time revalidation handles a staged duplicate whose earlier batch was subsequently rejected or applied.
14. Provenance remains queryable from the created transaction through its item and batch after application.

## 8. Boundaries

- No new portfolio/account/consolidation entity.
- No provider-specific financial calculations.
- No cross-provider identity logic.
- No live staging or application of the prepared 477-row dataset during schema design or test development.
- No schema migration until this assessment is reviewed and agreed.
