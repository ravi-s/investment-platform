
-- Migration 020
-- Add provider/report metadata to import batches and
-- duplicate classification metadata to import batch items.

-- ---------------------------------------------------------
-- 1. Batch-level metadata
-- ---------------------------------------------------------

ALTER TABLE transaction_import_batches
    ADD COLUMN provider TEXT NOT NULL DEFAULT 'ZERODHA';

ALTER TABLE transaction_import_batches
    ADD COLUMN report_type TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK (
        report_type IN (
            'UNKNOWN',
            'EQUITY_TRANSACTIONS',
            'MUTUAL_FUND_TRANSACTIONS'
        )
    );

-- ---------------------------------------------------------
-- 2. Row-level classification
-- ---------------------------------------------------------

ALTER TABLE transaction_import_batch_items
    ADD COLUMN classification TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED'
    CHECK (
        classification IN (
            'NEW',
            'DUPLICATE_APPLIED',
            'DUPLICATE_STAGED',
            'IDENTITY_CONFLICT',
            'REVIEW_REQUIRED'
        )
    );

ALTER TABLE transaction_import_batch_items
    ADD COLUMN classification_reason TEXT;

ALTER TABLE transaction_import_batch_items
    ADD COLUMN duplicate_of_item_id INTEGER
    REFERENCES transaction_import_batch_items(id);

-- ---------------------------------------------------------
-- 3. Classification lookup indexes
-- ---------------------------------------------------------

CREATE INDEX idx_import_batch_items_classification
    ON transaction_import_batch_items(batch_id, classification);

CREATE INDEX idx_import_batch_items_duplicate_of
    ON transaction_import_batch_items(duplicate_of_item_id)
    WHERE duplicate_of_item_id IS NOT NULL;
