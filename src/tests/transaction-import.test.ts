import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runMigrations } from "../db/migration-runner.ts";
import { TransactionImportService } from "../services/transaction-import-service.ts";
import { TransactionService } from "../services/transaction.ts";

import { ZerodhaTransactionAdapter } from "../services/zerodha-transactional-adapter.ts";
import { SecurityRepository } from "../repositories/security.ts";

describe("Transaction CSV import", () => {
    let db: Database.Database;
    let portfolioId: number;
    let securityId: number;
    let importService: TransactionImportService;
    let userId: number;

    async function readTwoValidBuyTransactionsCsv(
        securityId: number
    ): Promise<string> {
        const template = await readFile(
            new URL("./fixtures/two-valid-buy-transactions.csv", import.meta.url),
            "utf8"
        );

        return template.replaceAll(
            "{{securityId}}",
            String(securityId)
        );
    }

    function twoValidZerodhaTransactionsCsv(): string {
        return [
            [
                "symbol", "isin", "trade_date", "exchange", "segment", "series",
                "trade_type", "auction", "quantity", "price", "trade_id",
                "order_id", "order_execution_time", "source_file",
                "source_row_number", "signed_units", "validation_flag",
            ].join(","),
            [
                "TEST", "INE000A01011", "2026-10-01", "NSE", "CASH", "EQ",
                "buy", "false", "10", "2500", "trade-001", "order-001",
                "2026-10-01 10:00:00", "zerodha-test.csv", "14", "10",
                "MATCHED_TO_ORIGINAL_ANNUAL_EXPORTS",
            ].join(","),
            [
                "TEST", "INE000A01011", "2026-10-03", "NSE", "CASH", "EQ",
                "buy", "false", "5", "2550", "trade-002", "order-002",
                "2026-10-03 10:00:00", "zerodha-test.csv", "22", "5",
                "MATCHED_TO_ORIGINAL_ANNUAL_EXPORTS",
            ].join(","),
        ].join("\n");
    }

    function zerodhaBuyThenSellCsv(): string {
        return [
            [
                "symbol", "isin", "trade_date", "exchange", "segment", "series",
                "trade_type", "auction", "quantity", "price", "trade_id",
                "order_id", "order_execution_time", "source_file",
                "source_row_number", "signed_units", "validation_flag",
            ].join(","),
            [
                "TEST", "INE000A01011", "2026-10-01", "NSE", "CASH", "EQ",
                "buy", "false", "10", "2500", "trade-001", "order-001",
                "2026-10-01 10:00:00", "zerodha-test.csv", "14", "10",
                "MATCHED_TO_ORIGINAL_ANNUAL_EXPORTS",
            ].join(","),
            [
                "TEST", "INE000A01011", "2026-10-03", "NSE", "CASH", "EQ",
                "sell", "false", "11", "2550", "trade-002", "order-002",
                "2026-10-03 10:00:00", "zerodha-test.csv", "22", "-11",
                "MATCHED_TO_ORIGINAL_ANNUAL_EXPORTS",
            ].join(","),
        ].join("\n");
    }

    function updateZerodhaCsvRow(
        csv: string,
        dataRowIndex: number,
        updates: Record<number, string>
    ): string {
        const lines = csv.split(/\r?\n/);
        const lineIndex = dataRowIndex + 1; // Skip header.
        const fields = lines[lineIndex]?.split(",");

        for (const [column, value] of Object.entries(updates)) {
            if (fields) {
                fields[Number(column)] = value;
            }
        }

        if (fields) {
            lines[lineIndex] = fields.join(",");
        }
        return lines.join("\n");
    }

    beforeEach(() => {
        db = new Database(":memory:");
        db.pragma("foreign_keys = ON");

        runMigrations(db);


        userId = Number(
            db.prepare(`
                INSERT INTO users (name, email)
                VALUES (?, ?)
            `).run("Import Test User", "transaction-import@example.com").lastInsertRowid
        );

        portfolioId = Number(
            db.prepare(`
                INSERT INTO portfolios (user_id, name)
                VALUES (?, ?)
            `).run(userId, "Import Test Portfolio").lastInsertRowid
        );

        securityId = Number(
            db.prepare(`
                INSERT INTO securities (name, isin)
                VALUES (?, ?)
            `).run("Import Test Security", "INE000A01011").lastInsertRowid
        );

        importService = new TransactionImportService(db);
    });

    afterEach(() => {
        db.close();
    });

    it("imports two valid BUY rows from a CSV file", async () => {
        const csv = await readTwoValidBuyTransactionsCsv(securityId);

        importService.importCsv(userId, portfolioId, csv);


        const transactions = db.prepare(`
            SELECT security_id, type, quantity, price, transaction_date
            FROM transactions
            WHERE portfolio_id = ?
            ORDER BY transaction_date
        `).all(portfolioId);

        expect(transactions).toEqual([
            {
                security_id: securityId,
                type: "BUY",
                quantity: 10,
                price: 2500,
                transaction_date: "2026-10-01",
            },
            {
                security_id: securityId,
                type: "BUY",
                quantity: 5,
                price: 2550,
                transaction_date: "2026-10-03",
            },
        ]);

        const holding = db.prepare(`
            SELECT quantity
            FROM holdings
            WHERE portfolio_id = ?
        `).get(portfolioId);

        expect(holding).toEqual({ quantity: 15 });

        const importHistory = db.prepare(`
            SELECT user_id, portfolio_id, content_hash
            FROM transaction_imports
            WHERE user_id = ? AND portfolio_id = ?
            `).all(userId, portfolioId);

        expect(importHistory).toHaveLength(1);
        expect(importHistory[0]).toMatchObject({
            user_id: userId,
            portfolio_id: portfolioId,
            content_hash: createHash("sha256").update(csv).digest("hex"),
        });
    });


    it("stages valid CSV rows without modifying transactions, holdings, or import history", async () => {
        const csv = twoValidZerodhaTransactionsCsv();


        const result = importService.stageCsv(userId, portfolioId, csv);

        // A reviewable batch should be created in STAGED status.
        expect(result.batch).toMatchObject({
            user_id: userId,
            portfolio_id: portfolioId,
            content_hash: createHash("sha256").update(csv).digest("hex"),
            status: "STAGED",
            provider: "ZERODHA",
            report_type: "EQUITY_TRANSACTIONS",
        });

        // Both parsed CSV rows should be persisted as batch items.
        expect(result.items).toHaveLength(2);

        expect(result.items).toMatchObject([
            {
                source_row: 2,
                source_file: "zerodha-test.csv",
                source_row_number: 14,
                isin: "INE000A01011",
                trade_id: "trade-001",
                order_id: "order-001",
                transaction_date: "2026-10-01",
                security_id: securityId,
                type: "BUY",
                quantity: 10,
                price: 2500,
            },
            {
                source_row: 3,
                source_file: "zerodha-test.csv",
                source_row_number: 22,
                isin: "INE000A01011",
                trade_id: "trade-002",
                order_id: "order-002",
                transaction_date: "2026-10-03",
                security_id: securityId,
                type: "BUY",
                quantity: 5,
                price: 2550,
            },
        ]);

        // Staging must not apply transactions.
        expect(
            db.prepare(`
            SELECT id FROM transactions WHERE portfolio_id = ?
        `).all(portfolioId)
        ).toEqual([]);

        // Staging must not create or update holdings.
        expect(
            db.prepare(`
            SELECT id, quantity FROM holdings WHERE portfolio_id = ?
        `).all(portfolioId)
        ).toEqual([]);

        // Staging must not register an applied import.
        expect(
            db.prepare(`
            SELECT id
            FROM transaction_imports
            WHERE user_id = ? AND portfolio_id = ?
        `).all(userId, portfolioId)
        ).toEqual([]);
    });


    it("classifies a first-seen Zerodha trade ID as NEW", () => {
        const csv = twoValidZerodhaTransactionsCsv();

        // A fresh test database contains no previously staged or applied trades.
        const result = importService.stageCsv(userId, portfolioId, csv);

        expect(result.items).toHaveLength(2);

        expect(result.items[0]).toMatchObject({
            trade_id: "trade-001",
            classification: "NEW",
            classification_reason: null,
            duplicate_of_item_id: null,
        });
    });

    it("classifies a matching trade ID from an applied batch as DUPLICATE_APPLIED", () => {
        const originalCsv = twoValidZerodhaTransactionsCsv();

        // Stage and apply the original batch.
        const original = importService.stageCsv(
            userId,
            portfolioId,
            originalCsv
        );

        importService.applyStagedBatch(
            userId,
            portfolioId,
            original.batch.id
        );

        // Re-import identical executions from a differently named source file.
        // This changes the file hash but preserves execution identity.
        const duplicateCsv = originalCsv.replaceAll(
            "zerodha-test.csv",
            "zerodha-reimport.csv"
        );

        const duplicate = importService.stageCsv(
            userId,
            portfolioId,
            duplicateCsv
        );

        expect(duplicate.items).toHaveLength(2);

        expect(duplicate.items[0]).toMatchObject({
            trade_id: "trade-001",
            classification: "DUPLICATE_APPLIED",
            duplicate_of_item_id: original.items[0]?.id,
        });
    });
    it("classifies a matching trade ID in another staged batch as DUPLICATE_STAGED", () => {
        const originalCsv = twoValidZerodhaTransactionsCsv();

        // Stage the first batch but deliberately do not apply it.
        const original = importService.stageCsv(
            userId,
            portfolioId,
            originalCsv
        );

        // Different file hash, identical execution details.
        const duplicateCsv = originalCsv.replaceAll(
            "zerodha-test.csv",
            "zerodha-reimport.csv"
        );

        const duplicate = importService.stageCsv(
            userId,
            portfolioId,
            duplicateCsv
        );

        expect(original.batch.status).toBe("STAGED");
        expect(duplicate.batch.status).toBe("STAGED");
        expect(duplicate.items).toHaveLength(2);

        expect(duplicate.items[0]).toMatchObject({
            trade_id: "trade-001",
            classification: "DUPLICATE_STAGED",
            duplicate_of_item_id: original.items[0].id,
        });
    });

    it("classifies a matching trade ID with different transaction details as IDENTITY_CONFLICT", () => {
        const originalCsv = twoValidZerodhaTransactionsCsv();

        // Stage the original execution.
        const original = importService.stageCsv(
            userId,
            portfolioId,
            originalCsv
        );

        // Keep the trade ID, but change quantity and signed units.
        // Also change source_file to produce a different file hash.


        const conflictingLines = originalCsv.split("\n");
        const conflictingFields = conflictingLines[1].split(",");

        // Preserve trade identity, but change the economic details.
        conflictingFields[8] = "11";  // quantity
        conflictingFields[13] = "zerodha-conflict.csv"; // source_file
        conflictingFields[15] = "11"; // signed_units

        conflictingLines[1] = conflictingFields.join(",");
        const conflictingCsv = conflictingLines.join("\n");

        expect(conflictingCsv).not.toBe(originalCsv);


        const conflicting = importService.stageCsv(
            userId,
            portfolioId,
            conflictingCsv
        );

        expect(conflicting.items).toHaveLength(2);

        expect(conflicting.items[0]).toMatchObject({
            trade_id: "trade-001",
            quantity: 11,
            classification: "IDENTITY_CONFLICT",
        });

        expect(conflicting.items[0].classification_reason).toEqual(
            expect.any(String)
        );
        expect(conflicting.items[0].classification_reason.length).toBeGreaterThan(0);
    });

    it("classifies a row without a trade ID as REVIEW_REQUIRED", () => {
        const csv = updateZerodhaCsvRow(
            twoValidZerodhaTransactionsCsv(),
            0,
            {
                10: "",
            }
        );

        const result = importService.stageCsv(userId, portfolioId, csv);

        expect(result.items).toHaveLength(2);

        expect(result.items[0]).toMatchObject({
            trade_id: null,
            classification: "REVIEW_REQUIRED",
        });

        expect(result.items[0].classification_reason).toEqual(
            expect.any(String)
        );
        expect(result.items[0].classification_reason.length).toBeGreaterThan(0);

        // The second row has a valid trade ID and remains NEW.
        expect(result.items[1]).toMatchObject({
            trade_id: "trade-002",
            classification: "NEW",
        });
    });
    it("retains repeated trade IDs within one file and classifies the later row as DUPLICATE_STAGED", () => {
        const originalCsv = twoValidZerodhaTransactionsCsv();
        const lines = originalCsv.split("\n");

        const duplicateFields = lines[1].split(",");

        // Preserve the same execution identity and normalized details.
        // Change source metadata so the two source rows remain distinguishable.
        duplicateFields[13] = "zerodha-duplicate.csv";
        duplicateFields[14] = "22";

        lines[2] = duplicateFields.join(",");

        const csv = lines.join("\n");
        const result = importService.stageCsv(userId, portfolioId, csv);

        expect(result.items).toHaveLength(2);

        expect(result.items[0]).toMatchObject({
            trade_id: "trade-001",
            classification: "NEW",
            duplicate_of_item_id: null,
        });

        expect(result.items[1]).toMatchObject({
            trade_id: "trade-001",
            classification: "DUPLICATE_STAGED",
            duplicate_of_item_id: result.items[0].id,
        });

        // Both source records remain independently auditable.
        expect(result.items.map(item => item.source_row)).toEqual([2, 3]);
    });

    it("retains distinct trade IDs even when they share the same order ID", () => {
        const csv = updateZerodhaCsvRow(
            twoValidZerodhaTransactionsCsv(),
            1,
            {
                11: "order-001",
            }
        );

        const result = importService.stageCsv(userId, portfolioId, csv);

        expect(result.items).toHaveLength(2);

        expect(result.items.map(item => item.order_id)).toEqual([
            "order-001",
            "order-001",
        ]);

        expect(result.items.map(item => item.trade_id)).toEqual([
            "trade-001",
            "trade-002",
        ]);

        expect(result.items.map(item => item.classification)).toEqual([
            "NEW",
            "NEW",
        ]);
    });

    it("retains identical economic transactions with distinct trade IDs as NEW", () => {
        // Start with two valid transactions.
        const originalCsv = twoValidZerodhaTransactionsCsv();

        const lines = originalCsv.split("\n");
        const secondFields = lines[1].split(",");

        // Preserve all economic attributes, but give the second row
        // a distinct execution identity and source provenance.
        secondFields[10] = "trade-distinct-002";
        secondFields[13] = "zerodha-distinct.csv";
        secondFields[14] = "22";

        lines[2] = secondFields.join(",");

        const result = importService.stageCsv(
            userId,
            portfolioId,
            lines.join("\n")
        );

        expect(result.items).toHaveLength(2);

        // Both transactions have identical economic attributes.
        expect(result.items[0]).toMatchObject({
            classification: "NEW",
            type: "BUY",
            transaction_date: "2026-10-01",
            quantity: 10,
            price: 2500,
        });

        expect(result.items[1]).toMatchObject({
            classification: "NEW",
            type: "BUY",
            transaction_date: "2026-10-01",
            quantity: 10,
            price: 2500,
        });

        // Their execution identities must remain distinct.
        expect(result.items[0].trade_id).toBe("trade-001");
        expect(result.items[1].trade_id).toBe("trade-distinct-002");
        expect(result.items[0].trade_id).not.toBe(result.items[1].trade_id);
    });

    it("retains both distinct ICICI purchases on 2026-05-05 as NEW", async () => {
        const historicalCsv = await readFile(
            new URL(
                "./fixtures/consolidated_current_holdings_transactions_2018_2026.csv",
                import.meta.url
            ),
            "utf8"
        );

        const result = importService.stageCsv(
            userId,
            portfolioId,
            historicalCsv
        );

        const iciciPurchases = result.items.filter(item =>
            item.transaction_date === "2026-05-05" &&
            item.isin === "INF109K01W82" &&
            item.type === "BUY" &&
            item.quantity === 71.157 &&
            item.price === 70.2634
        );

        expect(iciciPurchases).toHaveLength(2);

        expect(
            iciciPurchases.map(item => item.trade_id).sort()
        ).toEqual([
            "2688518626",
            "2694779745",
        ]);

        expect(
            iciciPurchases.map(item => item.classification)
        ).toEqual(["NEW", "NEW"]);

        // Both source records must remain independently identifiable.
        expect(
            new Set(iciciPurchases.map(item => item.source_row)).size
        ).toBe(2);
    });

    //Tests 11–14: application and auditability
    it("applies only NEW rows and skips duplicate rows", () => {
        const originalCsv = twoValidZerodhaTransactionsCsv();
        const lines = originalCsv.split("\n");
        const duplicateFields = lines[1].split(",");

        duplicateFields[13] = "zerodha-duplicate.csv";
        duplicateFields[14] = "22";
        lines[2] = duplicateFields.join(",");

        const staged = importService.stageCsv(
            userId,
            portfolioId,
            lines.join("\n")
        );

        expect(staged.items).toHaveLength(2);

        const applied = importService.applyStagedBatch(
            userId,
            portfolioId,
            staged.batch.id
        );

        // Only the first, NEW row creates a transaction.
        expect(applied).toHaveLength(1);

        expect(
            db.prepare(`
            SELECT COUNT(*) AS count
            FROM transactions
            WHERE portfolio_id = ?
        `).get(portfolioId)
        ).toEqual({ count: 1 });

        expect(
            db.prepare(`
            SELECT quantity
            FROM holdings
            WHERE portfolio_id = ? AND security_id = ?
        `).get(portfolioId, securityId)
        ).toEqual({ quantity: 10 });

        const items = db.prepare(`
        SELECT classification, transaction_id
        FROM transaction_import_batch_items
        WHERE batch_id = ?
        ORDER BY source_row
    `).all(staged.batch.id);

        expect(items).toEqual([
            {
                classification: "NEW",
                transaction_id: applied[0].id,
            },
            {
                classification: "DUPLICATE_STAGED",
                transaction_id: null,
            },
        ]);
    });

    it("blocks application when conflict or review rows exist", () => {
        const originalCsv = twoValidZerodhaTransactionsCsv();

        // Establish the original execution identities.
        importService.stageCsv(userId, portfolioId, originalCsv);

        // Change the first execution's quantity, and remove the second
        // execution's trade ID.
        let blockedCsv = updateZerodhaCsvRow(
            originalCsv.replaceAll(
                "zerodha-test.csv",
                "zerodha-review.csv"
            ),
            0,
            {
                8: "11",
                15: "11",
            }
        );

        blockedCsv = updateZerodhaCsvRow(
            blockedCsv,
            1,
            {
                10: "",
            }
        );

        const staged = importService.stageCsv(
            userId,
            portfolioId,
            blockedCsv
        );

        expect(staged.items[0].classification).toBe("IDENTITY_CONFLICT");
        expect(staged.items[1].classification).toBe("REVIEW_REQUIRED");

        expect(() =>
            importService.applyStagedBatch(
                userId,
                portfolioId,
                staged.batch.id
            )
        ).toThrow();

        // No financial transactions.
        expect(
            db.prepare(`
            SELECT id FROM transactions WHERE portfolio_id = ?
        `).all(portfolioId)
        ).toEqual([]);

        // No holdings.
        expect(
            db.prepare(`
            SELECT id FROM holdings WHERE portfolio_id = ?
        `).all(portfolioId)
        ).toEqual([]);

        // No transaction associations.
        expect(
            db.prepare(`
            SELECT transaction_id
            FROM transaction_import_batch_items
            WHERE batch_id = ?
        `).all(staged.batch.id)
        ).toEqual([
            { transaction_id: null },
            { transaction_id: null },
        ]);

        // No applied import history.
        expect(
            db.prepare(`
            SELECT id
            FROM transaction_imports
            WHERE user_id = ? AND portfolio_id = ?
        `).all(userId, portfolioId)
        ).toEqual([]);

        // The blocked batch remains STAGED.
        expect(
            db.prepare(`
            SELECT status
            FROM transaction_import_batches
            WHERE id = ?
        `).get(staged.batch.id)
        ).toEqual({ status: "STAGED" });
    });

    it.each(["REJECTED", "APPLIED"] as const)(
        "revalidates a staged duplicate when the original batch becomes %s",
        originalStatus => {
            const originalCsv = twoValidZerodhaTransactionsCsv();

            const original = importService.stageCsv(
                userId,
                portfolioId,
                originalCsv
            );

            const duplicateCsv = originalCsv.replaceAll(
                "zerodha-test.csv",
                "zerodha-reimport.csv"
            );

            const duplicate = importService.stageCsv(
                userId,
                portfolioId,
                duplicateCsv
            );

            // Both rows initially reference the original staged batch.
            expect(
                duplicate.items.map(item => item.classification)
            ).toEqual([
                "DUPLICATE_STAGED",
                "DUPLICATE_STAGED",
            ]);

            expect(
                duplicate.items.map(item => item.duplicate_of_item_id)
            ).toEqual([
                original.items[0].id,
                original.items[1].id,
            ]);

            if (originalStatus === "REJECTED") {
                // Establish the rejected state for this revalidation test.
                db.prepare(`
                UPDATE transaction_import_batches
                SET status = 'REJECTED'
                WHERE id = ?
            `).run(original.batch.id);
            } else {
                // Apply the original batch through the public service API.
                importService.applyStagedBatch(
                    userId,
                    portfolioId,
                    original.batch.id
                );
            }

            // Applying the second batch must revalidate its classifications.
            const applied = importService.applyStagedBatch(
                userId,
                portfolioId,
                duplicate.batch.id
            );

            const expectedNewTransactions =
                originalStatus === "REJECTED" ? 2 : 0;

            expect(applied).toHaveLength(expectedNewTransactions);

            expect(
                db.prepare(`
                SELECT COUNT(*) AS count
                FROM transactions
                WHERE portfolio_id = ?
            `).get(portfolioId)
            ).toEqual({ count: 2 });

            const duplicateItems = db.prepare(`
            SELECT classification, duplicate_of_item_id, transaction_id
            FROM transaction_import_batch_items
            WHERE batch_id = ?
            ORDER BY source_row
        `).all(duplicate.batch.id);

            if (originalStatus === "REJECTED") {
                // The rejected original no longer reserves these trade IDs.
                // The second batch must now apply both rows as NEW.
                expect(duplicateItems).toEqual([
                    {
                        classification: "NEW",
                        duplicate_of_item_id: null,
                        transaction_id: expect.any(Number),
                    },
                    {
                        classification: "NEW",
                        duplicate_of_item_id: null,
                        transaction_id: expect.any(Number),
                    },
                ]);
            } else {
                // The original batch has been applied, so the second batch
                // must retain duplicate classification and create no transactions.
                expect(duplicateItems).toEqual([
                    {
                        classification: "DUPLICATE_APPLIED",
                        duplicate_of_item_id: original.items[0].id,
                        transaction_id: null,
                    },
                    {
                        classification: "DUPLICATE_APPLIED",
                        duplicate_of_item_id: original.items[1].id,
                        transaction_id: null,
                    },
                ]);
            }

            expect(
                db.prepare(`
                SELECT status
                FROM transaction_import_batches
                WHERE id = ?
            `).get(duplicate.batch.id)
            ).toEqual({ status: "APPLIED" });
        }
    );

    it("retrieves transaction provenance through its batch item and import batch", () => {
        const csv = twoValidZerodhaTransactionsCsv();

        const staged = importService.stageCsv(
            userId,
            portfolioId,
            csv
        );

        importService.applyStagedBatch(
            userId,
            portfolioId,
            staged.batch.id
        );

        const provenance = db.prepare(`
        SELECT
            t.id AS transaction_id,
            t.transaction_date,
            t.quantity,
            t.price,
            i.source_row,
            i.source_file,
            i.source_row_number,
            i.isin,
            i.trade_id,
            i.order_id,
            i.transaction_id AS linked_transaction_id,
            b.id AS batch_id,
            b.content_hash,
            b.status
        FROM transactions t
        JOIN transaction_import_batch_items i
            ON i.transaction_id = t.id
        JOIN transaction_import_batches b
            ON b.id = i.batch_id
        WHERE t.portfolio_id = ?
        ORDER BY i.source_row
    `).all(portfolioId);

        expect(provenance).toHaveLength(2);

        expect(provenance).toMatchObject([
            {
                transaction_date: "2026-10-01",
                quantity: 10,
                price: 2500,
                source_row: 2,
                source_file: "zerodha-test.csv",
                source_row_number: 14,
                isin: "INE000A01011",
                trade_id: "trade-001",
                order_id: "order-001",
                batch_id: staged.batch.id,
                content_hash: createHash("sha256").update(csv).digest("hex"),
                status: "APPLIED",
            },
            {
                transaction_date: "2026-10-03",
                quantity: 5,
                price: 2550,
                source_row: 3,
                source_file: "zerodha-test.csv",
                source_row_number: 22,
                isin: "INE000A01011",
                trade_id: "trade-002",
                order_id: "order-002",
                batch_id: staged.batch.id,
                content_hash: createHash("sha256").update(csv).digest("hex"),
                status: "APPLIED",
            },
        ]);

        // Each transaction must be linked to the exact source item.
        expect(
            provenance.every(
                row => row.transaction_id === row.linked_transaction_id
            )
        ).toBe(true);
    });

    it("rejects staging the same CSV twice", async () => {
        const csv = twoValidZerodhaTransactionsCsv();

        // First staging attempt succeeds.
        const firstResult = importService.stageCsv(
            userId,
            portfolioId,
            csv
        );

        expect(firstResult.batch.status).toBe("STAGED");
        expect(firstResult.items).toHaveLength(2);

        // Second staging attempt with identical content is rejected.
        expect(() =>
            importService.stageCsv(userId, portfolioId, csv)
        ).toThrow();

        // Only one batch should exist.
        const batches = db.prepare(`
        SELECT id
        FROM transaction_import_batches
        WHERE user_id = ? AND portfolio_id = ?
    `).all(userId, portfolioId);

        expect(batches).toHaveLength(1);

        // Only the original two staged items should exist.
        const items = db.prepare(`
        SELECT id
        FROM transaction_import_batch_items
        WHERE batch_id = ?
    `).all(firstResult.batch.id);

        expect(items).toHaveLength(2);
    });

    it("rejects staging a Zerodha CSV that has already been imported", () => {
        const csv = twoValidZerodhaTransactionsCsv();
        const contentHash = createHash("sha256").update(csv).digest("hex");

        db.prepare(`
            INSERT INTO transaction_imports (
                user_id,
                portfolio_id,
                content_hash
            )
            VALUES (?, ?, ?)
        `).run(userId, portfolioId, contentHash);

        expect(() =>
            importService.stageCsv(userId, portfolioId, csv)
        ).toThrow("CSV file has already been imported or staged");

        expect(
            db.prepare(`
                SELECT id
                FROM transaction_import_batches
                WHERE user_id = ? AND portfolio_id = ?
            `).all(userId, portfolioId)
        ).toEqual([]);

        expect(
            db.prepare(`
                SELECT user_id, portfolio_id, content_hash
                FROM transaction_imports
                WHERE user_id = ? AND portfolio_id = ?
            `).all(userId, portfolioId)
        ).toEqual([
            {
                user_id: userId,
                portfolio_id: portfolioId,
                content_hash: contentHash,
            },
        ]);
    });

    it("rejects staging a CSV into a portfolio owned by another user", async () => {
        const csv = twoValidZerodhaTransactionsCsv();

        // Create another user.
        const otherUser = db.prepare(`
        INSERT INTO users (name, email)
        VALUES (?, ?)
    `).run("other-user", "other-user@test.com");

        const otherUserId = Number(otherUser.lastInsertRowid);

        // Create a portfolio belonging to that user.
        const otherPortfolio = db.prepare(`
        INSERT INTO portfolios (user_id, name)
        VALUES (?, ?)
    `).run(otherUserId, "Other User Portfolio");

        const otherPortfolioId = Number(otherPortfolio.lastInsertRowid);

        // The current user must not stage transactions in this portfolio.
        expect(() =>
            importService.stageCsv(
                userId,
                otherPortfolioId,
                csv
            )
        ).toThrow();

        // No staging batch should have been created.
        const batches = db.prepare(`
        SELECT id
        FROM transaction_import_batches
        WHERE portfolio_id = ?
    `).all(otherPortfolioId);

        expect(batches).toHaveLength(0);

        // No staging items should have been created.
        const items = db.prepare(`
        SELECT id
        FROM transaction_import_batch_items
    `).all();

        expect(items).toHaveLength(0);
    });

    it("rolls back batch creation when staging items persistence fails", async () => {
        const csv = twoValidZerodhaTransactionsCsv();

        // Force failure when the staged items are being persisted.
        const batchItemRepository = (importService as any)
            .transactionImportBatchItemRepository;

        const createManySpy = vi
            .spyOn(batchItemRepository, "createMany")
            .mockImplementation(() => {
                throw new Error("Simulated batch-item persistence failure");
            });

        try {
            expect(() =>
                importService.stageCsv(userId, portfolioId, csv)
            ).toThrow("Simulated batch-item persistence failure");

            // The batch created earlier in the operation must be rolled back.
            const batches = db.prepare(`
            SELECT id
            FROM transaction_import_batches
            WHERE user_id = ? AND portfolio_id = ?
        `).all(userId, portfolioId);

            expect(batches).toEqual([]);

            // No batch items should remain.
            const items = db.prepare(`
            SELECT id
            FROM transaction_import_batch_items
        `).all();

            expect(items).toEqual([]);

            // Staging must not create transactions or holdings.
            expect(
                db.prepare(`
                SELECT id
                FROM transactions
                WHERE portfolio_id = ?
            `).all(portfolioId)
            ).toEqual([]);

            expect(
                db.prepare(`
                SELECT id, quantity
                FROM holdings
                WHERE portfolio_id = ?
            `).all(portfolioId)
            ).toEqual([]);

            expect(createManySpy).toHaveBeenCalledOnce();
        } finally {
            createManySpy.mockRestore();
        }
    });


    it("leaves the database unchanged when a valid row is followed by an invalid row", () => {
        const csv = [
            "transactionDate,securityId,type,quantity,price",
            `2026-10-01,${securityId},BUY,10,2500`,
            `2026-10-03,${securityId},SELL,11,2550`,
        ].join("\n");

        expect(() => importService.importCsv(userId, portfolioId, csv)).toThrow(
            "Insufficient holding"
        );

        const transactions = db.prepare(`
            SELECT id
            FROM transactions
            WHERE portfolio_id = ?
        `).all(portfolioId);
        const holdings = db.prepare(`
            SELECT id, quantity
            FROM holdings
            WHERE portfolio_id = ?
        `).all(portfolioId);

        expect(transactions).toEqual([]);
        expect(holdings).toEqual([]);

        const importHistory = db.prepare(`
            SELECT id
            FROM transaction_imports
            WHERE user_id = ? AND portfolio_id = ?
        `).all(userId, portfolioId);

        expect(importHistory).toEqual([]);
    });

    it("leaves the database unchanged when the second CSV row is missing a required value", () => {
        const csv = [
            "transactionDate,securityId,type,quantity,price",
            `2026-10-01,${securityId},BUY,10,2500`,
            `2026-10-03,${securityId},BUY,,2550`,
        ].join("\n");

        expect(() => importService.importCsv(userId, portfolioId, csv)).toThrow(
            "Invalid CSV row 3: quantity is required"
        );

        const transactions = db.prepare(`
            SELECT id
            FROM transactions
            WHERE portfolio_id = ?
        `).all(portfolioId);
        const holdings = db.prepare(`
            SELECT id, quantity
            FROM holdings
            WHERE portfolio_id = ?
        `).all(portfolioId);

        expect(transactions).toEqual([]);
        expect(holdings).toEqual([]);

        const importHistory = db.prepare(`
            SELECT id
            FROM transaction_imports
            WHERE user_id = ? AND portfolio_id = ?
        `).all(userId, portfolioId);

        expect(importHistory).toEqual([]);
    });

    it("imports correctly when CSV columns are reordered", () => {
        const csv = [
            "price,type,transactionDate,quantity,securityId",
            `2500,BUY,2026-10-01,10,${securityId}`,
        ].join("\n");

        importService.importCsv(userId, portfolioId, csv);

        const transactions = db.prepare(`
            SELECT security_id, type, quantity, price, transaction_date
            FROM transactions
            WHERE portfolio_id = ?
        `).all(portfolioId);

        expect(transactions).toEqual([
            {
                security_id: securityId,
                type: "BUY",
                quantity: 10,
                price: 2500,
                transaction_date: "2026-10-01",
            },
        ]);
    });


    it("returns no transactions for a header-only CSV", () => {
        const csv = "transactionDate,securityId,type,quantity,price";

        expect(importService.importCsv(userId, portfolioId, csv)).toEqual([]);

        const transactions = db.prepare(`
            SELECT id
            FROM transactions
            WHERE portfolio_id = ?
        `).all(portfolioId);
        const holdings = db.prepare(`
            SELECT id
            FROM holdings
            WHERE portfolio_id = ?
        `).all(portfolioId);

        expect(transactions).toEqual([]);
        expect(holdings).toEqual([]);

        const importHistory = db.prepare(`
            SELECT id
            FROM transaction_imports
            WHERE user_id = ? AND portfolio_id = ?
        `).all(userId, portfolioId);

        expect(importHistory).toEqual([]);
    });


    it("rejects staging a header-only CSV without creating a batch", () => {
        const csv = "symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time,source_file,source_row_number,signed_units,validation_flag";

        expect(() =>
            importService.stageCsv(userId, portfolioId, csv)
        ).toThrow("CSV contains no transactions to stage");

        // No staging batch should be created.
        const batches = db.prepare(`
        SELECT id
        FROM transaction_import_batches
        WHERE user_id = ? AND portfolio_id = ?
    `).all(userId, portfolioId);

        expect(batches).toEqual([]);

        // No staging items should be created.
        const items = db.prepare(`
        SELECT id
        FROM transaction_import_batch_items
    `).all();

        expect(items).toEqual([]);

        // No transactions, holdings, or import history should be created.
        expect(
            db.prepare(`
            SELECT id
            FROM transactions
            WHERE portfolio_id = ?
        `).all(portfolioId)
        ).toEqual([]);

        expect(
            db.prepare(`
            SELECT id, quantity
            FROM holdings
            WHERE portfolio_id = ?
        `).all(portfolioId)
        ).toEqual([]);

        expect(
            db.prepare(`
            SELECT id
            FROM transaction_imports
            WHERE user_id = ? AND portfolio_id = ?
        `).all(userId, portfolioId)
        ).toEqual([]);
    });

    it("applies a staged batch and marks it as APPLIED", async () => {

        const csv = twoValidZerodhaTransactionsCsv();


        // Stage the CSV first.
        const staged = importService.stageCsv(
            userId,
            portfolioId,
            csv
        );

        expect(staged.batch.status).toBe("STAGED");

        const itemsBefore = db.prepare(`
            SELECT source_row, source_file, source_row_number, isin, trade_id, order_id,
                   security_id, type, quantity, price, transaction_date
            FROM transaction_import_batch_items
            WHERE batch_id = ?
            ORDER BY source_row
        `).all(staged.batch.id);

        expect(itemsBefore).toEqual([
            {
                source_row: 2, source_file: "zerodha-test.csv", source_row_number: 14,
                isin: "INE000A01011", trade_id: "trade-001", order_id: "order-001",
                security_id: securityId, type: "BUY", quantity: 10, price: 2500,
                transaction_date: "2026-10-01",
            },
            {
                source_row: 3, source_file: "zerodha-test.csv", source_row_number: 22,
                isin: "INE000A01011", trade_id: "trade-002", order_id: "order-002",
                security_id: securityId, type: "BUY", quantity: 5, price: 2550,
                transaction_date: "2026-10-03",
            },
        ]);

        // Apply the staged batch.
        const appliedTransactions = importService.applyStagedBatch(
            userId,
            portfolioId,
            staged.batch.id
        ) as Array<{ id: number }>;

        expect(appliedTransactions).toHaveLength(2);

        // Verify the transactions were created.
        const transactions = db.prepare(`
        SELECT security_id, type, quantity, price, transaction_date
        FROM transactions
        WHERE portfolio_id = ?
        ORDER BY transaction_date
    `).all(portfolioId);

        expect(transactions).toEqual([
            {
                security_id: securityId,
                type: "BUY",
                quantity: 10,
                price: 2500,
                transaction_date: "2026-10-01",
            },
            {
                security_id: securityId,
                type: "BUY",
                quantity: 5,
                price: 2550,
                transaction_date: "2026-10-03",
            },
        ]);

        // Each staged row must retain its provenance and link to its transaction.
        const itemsAfter = db.prepare(`
            SELECT *
            FROM transaction_import_batch_items
            WHERE batch_id = ?
            ORDER BY source_row
        `).all(staged.batch.id) as Array<{
            source_row: number;
            source_file: string;
            source_row_number: number;
            isin: string;
            trade_id: string;
            order_id: string;
            security_id: number;
            type: string;
            quantity: number;
            price: number;
            transaction_date: string;
            transaction_id: number | null;
        }>;

        expect(itemsAfter.map(({ source_row, source_file, source_row_number, isin,
            trade_id, order_id, security_id, type, quantity, price, transaction_date }) => ({
                source_row, source_file, source_row_number, isin, trade_id, order_id,
                security_id, type, quantity, price, transaction_date,
            }))).toEqual(itemsBefore);

        expect(itemsAfter).toHaveLength(appliedTransactions.length);

        expect(
            itemsAfter.map(item => item.transaction_id)
        ).toEqual(
            appliedTransactions.map(transaction => transaction.id)
        );

        expect(
            new Set(itemsAfter.map(item => item.transaction_id)).size
        ).toBe(itemsAfter.length);

        // Holdings should reflect both transactions.
        const holding = db.prepare(`
        SELECT quantity
        FROM holdings
        WHERE portfolio_id = ? AND security_id = ?
    `).get(portfolioId, securityId);

        expect(holding).toEqual({ quantity: 15 });

        // Import history should be registered using the original CSV hash.
        const importHistory = db.prepare(`
        SELECT user_id, portfolio_id, content_hash
        FROM transaction_imports
        WHERE user_id = ? AND portfolio_id = ?
    `).all(userId, portfolioId);

        expect(importHistory).toHaveLength(1);
        expect(importHistory[0]).toMatchObject({
            user_id: userId,
            portfolio_id: portfolioId,
            content_hash: createHash("sha256").update(csv).digest("hex"),
        });

        // The batch must now be APPLIED.
        const batch = db.prepare(`
        SELECT status, applied_at
        FROM transaction_import_batches
        WHERE id = ?
    `).get(staged.batch.id) as { status: string; applied_at: string | null };

        expect(batch?.status).toBe("APPLIED");
        expect(batch?.applied_at).not.toBeNull();
    });


    it("rolls back when a created transaction has no valid ID", () => {
        const staged = importService.stageCsv(
            userId,
            portfolioId,
            twoValidZerodhaTransactionsCsv()
        );
        const create = TransactionService.prototype.create;
        const createSpy = vi.spyOn(TransactionService.prototype, "create")
            .mockImplementation(function (this: TransactionService, ...args) {
                create.apply(this, args);
                return undefined;
            });

        try {
            expect(() =>
                importService.applyStagedBatch(userId, portfolioId, staged.batch.id)
            ).toThrow("Created transaction has no valid ID");
            expect(db.prepare("SELECT id FROM transactions WHERE portfolio_id = ?")
                .all(portfolioId)).toEqual([]);
            expect(db.prepare("SELECT id FROM holdings WHERE portfolio_id = ?")
                .all(portfolioId)).toEqual([]);
            expect(importService.findBatchItems(staged.batch.id)
                .map(item => item.transaction_id)).toEqual([null, null]);
        } finally {
            createSpy.mockRestore();
        }
    });

    it("rolls back transactions, holdings, and provenance links when association fails", () => {
        const csv = twoValidZerodhaTransactionsCsv();
        const staged = importService.stageCsv(userId, portfolioId, csv);

        const itemRepository = (importService as any)
            .transactionImportBatchItemRepository;

        const associateWithTransaction =
            itemRepository.associateWithTransaction.bind(itemRepository);

        let associationCount = 0;

        const associateSpy = vi
            .spyOn(itemRepository, "associateWithTransaction")
            .mockImplementation((itemId, transactionId) => {
                associationCount += 1;

                if (associationCount === 2) {
                    throw new Error(
                        "Simulated transaction association failure"
                    );
                }

                // Execute the real repository operation for the first item.
                return associateWithTransaction(itemId, transactionId);
            });

        try {
            expect(() =>
                importService.applyStagedBatch(
                    userId,
                    portfolioId,
                    staged.batch.id
                )
            ).toThrow("Simulated transaction association failure");

            expect(associateSpy).toHaveBeenCalledTimes(2);

            // Transaction inserts must be rolled back.
            expect(
                db.prepare(`
                SELECT id
                FROM transactions
                WHERE portfolio_id = ?
            `).all(portfolioId)
            ).toEqual([]);

            // Holding changes must be rolled back.
            expect(
                db.prepare(`
                SELECT id, quantity
                FROM holdings
                WHERE portfolio_id = ?
            `).all(portfolioId)
            ).toEqual([]);

            // Even the first successfully written association must be rolled back.
            expect(
                db.prepare(`
                SELECT transaction_id
                FROM transaction_import_batch_items
                WHERE batch_id = ?
                ORDER BY source_row
            `).all(staged.batch.id)
            ).toEqual([
                { transaction_id: null },
                { transaction_id: null },
            ]);

            // Import history must remain empty.
            expect(
                db.prepare(`
                SELECT id
                FROM transaction_imports
                WHERE user_id = ? AND portfolio_id = ?
            `).all(userId, portfolioId)
            ).toEqual([]);

            // The batch must remain available for retry.
            const batch = db.prepare(`
            SELECT status, applied_at
            FROM transaction_import_batches
            WHERE id = ?
        `).get(staged.batch.id) as {
                status: string;
                applied_at: string | null;
            };

            expect(batch?.status).toBe("STAGED");
            expect(batch?.applied_at).toBeNull();

        } finally {
            associateSpy.mockRestore();
        }
    });


    it("rejects applying a staged batch belonging to another user", async () => {
        const csv = twoValidZerodhaTransactionsCsv();

        // Create another user.
        const otherUserId = Number(
            db.prepare(`
                INSERT INTO users (name, email)
                VALUES (?, ?)
            `).run("Other User", "other-user-apply@example.com").lastInsertRowid
        );

        // Create a portfolio belonging to that user.
        const otherPortfolioId = Number(
            db.prepare(`
                INSERT INTO portfolios (user_id, name)
                VALUES (?, ?)
            `).run(otherUserId, "Other User Portfolio").lastInsertRowid
        );

        // Stage a batch under the other user's ownership.
        const staged = importService.stageCsv(
            otherUserId,
            otherPortfolioId,
            csv
        );

        expect(staged.batch.status).toBe("STAGED");

        // The current user attempts to apply the other user's batch.
        expect(() =>
            importService.applyStagedBatch(
                userId,
                portfolioId,
                staged.batch.id
            )
        ).toThrow("Import batch not found");

        // No transactions should have been created.
        expect(
            db.prepare(`
                SELECT id
                FROM transactions
                WHERE portfolio_id = ?
            `).all(otherPortfolioId)
        ).toEqual([]);

        // No holdings should have been created.
        expect(
            db.prepare(`
                SELECT id, quantity
                FROM holdings
                WHERE portfolio_id = ?
            `).all(otherPortfolioId)
        ).toEqual([]);

        // The batch must remain STAGED.
        const batch = db.prepare(`
            SELECT status, applied_at
            FROM transaction_import_batches
            WHERE id = ?
        `).get(staged.batch.id) as { status: string; applied_at: string | null };

        expect(batch?.status).toBe("STAGED");
        expect(batch?.applied_at).toBeNull();
    });

    it("rejects reapplying an already applied batch without duplicating transactions", async () => {
        const csv = twoValidZerodhaTransactionsCsv();

        // Stage and apply the batch once.
        const staged = importService.stageCsv(userId, portfolioId, csv);

        const firstApplication = importService.applyStagedBatch(
            userId,
            portfolioId,
            staged.batch.id
        );

        expect(firstApplication).toHaveLength(2);

        // Capture the database state after the successful application.
        const transactionsBefore = db.prepare(`
        SELECT id, security_id, type, quantity, price, transaction_date
        FROM transactions
        WHERE portfolio_id = ?
        ORDER BY id
    `).all(portfolioId);

        const holdingBefore = db.prepare(`
        SELECT quantity
        FROM holdings
        WHERE portfolio_id = ? AND security_id = ?
    `).get(portfolioId, securityId);

        const importHistoryBefore = db.prepare(`
        SELECT id, user_id, portfolio_id, content_hash
        FROM transaction_imports
        WHERE user_id = ? AND portfolio_id = ?
    `).all(userId, portfolioId);

        // Attempt to apply the same batch again.
        expect(() =>
            importService.applyStagedBatch(
                userId,
                portfolioId,
                staged.batch.id
            )
        ).toThrow("Import batch is not in STAGED status");

        // No duplicate transactions.
        const transactionsAfter = db.prepare(`
        SELECT id, security_id, type, quantity, price, transaction_date
        FROM transactions
        WHERE portfolio_id = ?
        ORDER BY id
    `).all(portfolioId);

        expect(transactionsAfter).toEqual(transactionsBefore);

        // Holdings remain unchanged.
        const holdingAfter = db.prepare(`
        SELECT quantity
        FROM holdings
        WHERE portfolio_id = ? AND security_id = ?
    `).get(portfolioId, securityId);

        expect(holdingAfter).toEqual(holdingBefore);

        // Import history remains unchanged.
        const importHistoryAfter = db.prepare(`
        SELECT id, user_id, portfolio_id, content_hash
        FROM transaction_imports
        WHERE user_id = ? AND portfolio_id = ?
    `).all(userId, portfolioId);

        expect(importHistoryAfter).toEqual(importHistoryBefore);

        // The batch remains APPLIED.
        const batch = db.prepare(`
        SELECT status, applied_at
        FROM transaction_import_batches
        WHERE id = ?
    `).get(staged.batch.id) as { status: string; applied_at: string | null };

        expect(batch?.status).toBe("APPLIED");
        expect(batch?.applied_at).not.toBeNull();
    });


    it("rolls back transaction and holding writes when applying a staged batch fails", async () => {
        const csv = twoValidZerodhaTransactionsCsv();

        // Stage the CSV first.
        const staged = importService.stageCsv(userId, portfolioId, csv);

        expect(staged.batch.status).toBe("STAGED");

        // Force failure at import-history registration, after transactions
        // and holdings have been written within the enclosing transaction.
        const historyRepository = (importService as any).importHistoryRepository;

        const createSpy = vi
            .spyOn(historyRepository, "create")
            .mockImplementation(() => {
                throw new Error("Simulated import-history persistence failure");
            });

        try {
            expect(() =>
                importService.applyStagedBatch(
                    userId,
                    portfolioId,
                    staged.batch.id
                )
            ).toThrow("Simulated import-history persistence failure");

            // All transaction writes must have been rolled back.
            expect(
                db.prepare(`
                SELECT id
                FROM transactions
                WHERE portfolio_id = ?
            `).all(portfolioId)
            ).toEqual([]);

            // All holding writes must have been rolled back.
            expect(
                db.prepare(`
                SELECT id, quantity
                FROM holdings
                WHERE portfolio_id = ?
            `).all(portfolioId)
            ).toEqual([]);

            // Import history must remain empty.
            expect(
                db.prepare(`
                SELECT id
                FROM transaction_imports
                WHERE user_id = ? AND portfolio_id = ?
            `).all(userId, portfolioId)
            ).toEqual([]);

            // The batch must remain STAGED, not partially applied.
            const batch = db.prepare(`
            SELECT status, applied_at
            FROM transaction_import_batches
            WHERE id = ?
        `).get(staged.batch.id) as { status: string; applied_at: string | null };

            expect(batch?.status).toBe("STAGED");
            expect(batch?.applied_at).toBeNull();

            // Staged items must still be available for retry.
            const items = db.prepare(`
            SELECT id
            FROM transaction_import_batch_items
            WHERE batch_id = ?
        `).all(staged.batch.id);

            expect(items).toHaveLength(2);
            expect(createSpy).toHaveBeenCalledOnce();
        } finally {
            createSpy.mockRestore();
        }
    });



    it("rejects a whitespace-only record instead of silently ignoring it", () => {
        const csv = [
            "transactionDate,securityId,type,quantity,price",
            "   ",
        ].join("\n");

        expect(() => importService.importCsv(userId, portfolioId, csv)).toThrow(
            "Invalid Record Length: expect 5, got 1 on line 2"
        );

        const transactions = db.prepare(`
            SELECT id
            FROM transactions
            WHERE portfolio_id = ?
        `).all(portfolioId);
        const holdings = db.prepare(`
            SELECT id
            FROM holdings
            WHERE portfolio_id = ?
        `).all(portfolioId);

        expect(transactions).toEqual([]);
        expect(holdings).toEqual([]);

        const importHistory = db.prepare(`
            SELECT id
            FROM transaction_imports
            WHERE user_id = ? AND portfolio_id = ?
        `).all(userId, portfolioId);

        expect(importHistory).toEqual([]);
    });

    it("rejects a delimiter-only record because required values are missing", () => {
        const csv = [
            "transactionDate,securityId,type,quantity,price",
            ",,,,",
        ].join("\n");

        expect(() => importService.importCsv(userId, portfolioId, csv)).toThrow(
            "Invalid CSV row 2: transactionDate is required"
        );

        const transactions = db.prepare(`
            SELECT id
            FROM transactions
            WHERE portfolio_id = ?
        `).all(portfolioId);
        const holdings = db.prepare(`
            SELECT id
            FROM holdings
            WHERE portfolio_id = ?
        `).all(portfolioId);

        expect(transactions).toEqual([]);
        expect(holdings).toEqual([]);

        const importHistory = db.prepare(`
            SELECT id
            FROM transaction_imports
            WHERE user_id = ? AND portfolio_id = ?
        `).all(userId, portfolioId);

        expect(importHistory).toEqual([]);
    });

    it("rejects importing into a portfolio owned by another user", () => {
        const anotherUserId = Number(
            db.prepare(`
                INSERT INTO users (name, email)
                VALUES (?, ?)
            `).run("Another User", "another-transaction-import@example.com").lastInsertRowid
        );
        const csv = [
            "transactionDate,securityId,type,quantity,price",
            `2026-10-01,${securityId},BUY,10,2500`,
        ].join("\n");

        expect(() => importService.importCsv(anotherUserId, portfolioId, csv)).toThrow(
            "Portfolio not found"
        );

        expect(db.prepare(`
            SELECT id
            FROM transactions
            WHERE portfolio_id = ?
        `).all(portfolioId)).toEqual([]);
        expect(db.prepare(`
            SELECT id
            FROM transaction_imports
            WHERE portfolio_id = ?
        `).all(portfolioId)).toEqual([]);
    });

    it("rejects duplicate CSV headers", () => {
        const csv = [
            "transactionDate,securityId,type,quantity,price,price",
            `2026-10-01,${securityId},BUY,10,2500,2500`,
        ].join("\n");

        expect(() => importService.importCsv(userId, portfolioId, csv)).toThrow(
            "Invalid CSV: duplicate header price"
        );

        const transactions = db.prepare(`
        SELECT id FROM transactions WHERE portfolio_id = ?
       `).all(portfolioId);

        expect(transactions).toEqual([]);
    });

    it("rejects CSV files with a missing required header", () => {
        const csv = [
            "transactionDate,securityId,type,quantity",
            `2026-10-01,${securityId},BUY,10`,
        ].join("\n");

        expect(() => importService.importCsv(userId, portfolioId, csv)).toThrow(
            "Invalid CSV: missing required header price"
        );

        const transactions = db.prepare(`
        SELECT id FROM transactions WHERE portfolio_id = ?
       `).all(portfolioId);

        expect(transactions).toEqual([]);
    });

    it("rejects invalid calendar dates in CSV rows", () => {
        const csv = [
            "transactionDate,securityId,type,quantity,price",
            `2026-02-30,${securityId},BUY,10,2500`,
        ].join("\n");

        expect(() => importService.importCsv(userId, portfolioId, csv)).toThrow(
            "Invalid CSV row 2: transactionDate must be a valid YYYY-MM-DD date"
        );

        const transactions = db.prepare(`
         SELECT id FROM transactions WHERE portfolio_id = ?
       `).all(portfolioId);

        expect(transactions).toEqual([]);
    });

    it("rejects importing the same CSV twice without changing transactions or holdings", () => {
        const csv = [
            "transactionDate,securityId,type,quantity,price",
            `2026-10-01,${securityId},BUY,10,2500`,
        ].join("\n");

        expect(importService.importCsv(userId, portfolioId, csv)).toHaveLength(1);

        const transactionCountBeforeDuplicate = db.prepare(`
            SELECT COUNT(*) AS count
            FROM transactions
            WHERE portfolio_id = ?
        `).get(portfolioId);
        const holdingBeforeDuplicate = db.prepare(`
            SELECT quantity
            FROM holdings
            WHERE portfolio_id = ? AND security_id = ?
        `).get(portfolioId, securityId);

        expect(() => importService.importCsv(userId, portfolioId, csv)).toThrow(
            "CSV file has already been imported"
        );

        const transactionCountAfterDuplicate = db.prepare(`
            SELECT COUNT(*) AS count
            FROM transactions
            WHERE portfolio_id = ?
        `).get(portfolioId);
        const holdingAfterDuplicate = db.prepare(`
            SELECT quantity
            FROM holdings
            WHERE portfolio_id = ? AND security_id = ?
        `).get(portfolioId, securityId);

        expect(transactionCountAfterDuplicate).toEqual(transactionCountBeforeDuplicate);
        expect(holdingAfterDuplicate).toEqual(holdingBeforeDuplicate);

        const importHistory = db.prepare(`
            SELECT id
            FROM transaction_imports
            WHERE user_id = ? AND portfolio_id = ?
            `).all(userId, portfolioId);

        expect(importHistory).toHaveLength(1);
    });

    it("rolls back transaction and holding writes when import-history registration fails", () => {
        const csv = [
            "transactionDate,securityId,type,quantity,price",
            `2026-10-01,${securityId},BUY,10,2500`,
        ].join("\n");

        // Force failure at the final persistence step, after the BUY
        // transaction and its holding update have been attempted.
        const historyRepository = (importService as any).importHistoryRepository;
        const createSpy = vi
            .spyOn(historyRepository, "create")
            .mockImplementation(() => {
                throw new Error("Simulated import-history persistence failure");
            });

        try {
            expect(() => importService.importCsv(userId, portfolioId, csv)).toThrow(
                "Simulated import-history persistence failure"
            );

            // The transaction insert must have rolled back.
            expect(
                db.prepare(`
                SELECT id
                FROM transactions
                WHERE portfolio_id = ?
            `).all(portfolioId)
            ).toEqual([]);

            // The holding insert/update must have rolled back too.
            expect(
                db.prepare(`
                SELECT id, quantity
                FROM holdings
                WHERE portfolio_id = ?
            `).all(portfolioId)
            ).toEqual([]);

            // No import-history record should remain.
            expect(
                db.prepare(`
                SELECT id
                FROM transaction_imports
                WHERE user_id = ? AND portfolio_id = ?
            `).all(userId, portfolioId)
            ).toEqual([]);

            expect(createSpy).toHaveBeenCalledOnce();
        } finally {
            createSpy.mockRestore();
        }
    });

    it("rolls back all changes when applying a staged batch encounters insufficient holdings", () => {
        const csv = zerodhaBuyThenSellCsv();

        const staged = importService.stageCsv(userId, portfolioId, csv);

        expect(() =>
            importService.applyStagedBatch(
                userId,
                portfolioId,
                staged.batch.id
            )
        ).toThrow("Insufficient holding");

        expect(
            db.prepare(`
                SELECT id
                FROM transactions
                WHERE portfolio_id = ?
            `).all(portfolioId)
        ).toEqual([]);

        expect(
            db.prepare(`
                SELECT id, quantity
                FROM holdings
                WHERE portfolio_id = ?
            `).all(portfolioId)
        ).toEqual([]);

        expect(
            db.prepare(`
                SELECT id
                FROM transaction_imports
                WHERE user_id = ? AND portfolio_id = ?
            `).all(userId, portfolioId)
        ).toEqual([]);

        const batch = db.prepare(`
            SELECT status, applied_at
            FROM transaction_import_batches
            WHERE id = ?
        `).get(staged.batch.id) as { status: string; applied_at: string | null };

        expect(batch?.status).toBe("STAGED");
        expect(batch?.applied_at).toBeNull();

        expect(importService.findBatchItems(staged.batch.id)).toMatchObject([
            { source_row: 2, type: "BUY", quantity: 10 },
            { source_row: 3, type: "SELL", quantity: 11 },
        ]);
    });

    it("rolls back all changes when a staged batch cannot transition to APPLIED", async () => {
        const csv = twoValidZerodhaTransactionsCsv();

        const staged = importService.stageCsv(userId, portfolioId, csv);
        const batchRepository = (importService as any)
            .transactionImportBatchRepository;
        const transitionSpy = vi
            .spyOn(batchRepository, "transitionStatus")
            .mockReturnValue(false);

        try {
            expect(() =>
                importService.applyStagedBatch(
                    userId,
                    portfolioId,
                    staged.batch.id
                )
            ).toThrow("Failed to transition import batch to APPLIED");

            expect(
                db.prepare(`
                    SELECT id
                    FROM transactions
                    WHERE portfolio_id = ?
                `).all(portfolioId)
            ).toEqual([]);

            expect(
                db.prepare(`
                    SELECT id, quantity
                    FROM holdings
                    WHERE portfolio_id = ?
                `).all(portfolioId)
            ).toEqual([]);

            expect(
                db.prepare(`
                    SELECT id
                    FROM transaction_imports
                    WHERE user_id = ? AND portfolio_id = ?
                `).all(userId, portfolioId)
            ).toEqual([]);

            const batch = db.prepare(`
                SELECT status, applied_at
                FROM transaction_import_batches
                WHERE id = ?
            `).get(staged.batch.id) as { status: string; applied_at: string | null };

            expect(batch?.status).toBe("STAGED");
            expect(batch?.applied_at).toBeNull();

            const items = db.prepare(`
                SELECT id
                FROM transaction_import_batch_items
                WHERE batch_id = ?
            `).all(staged.batch.id);

            expect(items).toHaveLength(2);
            expect(transitionSpy).toHaveBeenCalledOnce();
            expect(transitionSpy).toHaveBeenCalledWith(
                staged.batch.id,
                "APPLIED"
            );
        } finally {
            transitionSpy.mockRestore();
        }
    });

    it("successfully applies a staged batch after a failed application", async () => {
        const csv = twoValidZerodhaTransactionsCsv();


        const staged = importService.stageCsv(userId, portfolioId, csv);
        const batchRepository = (importService as any)
            .transactionImportBatchRepository;
        const transitionSpy = vi
            .spyOn(batchRepository, "transitionStatus")
            .mockReturnValue(false);

        try {
            expect(() =>
                importService.applyStagedBatch(
                    userId,
                    portfolioId,
                    staged.batch.id
                )
            ).toThrow("Failed to transition import batch to APPLIED");

            expect(
                db.prepare(`
                    SELECT id
                    FROM transactions
                    WHERE portfolio_id = ?
                `).all(portfolioId)
            ).toEqual([]);

            expect(
                db.prepare(`
                    SELECT id, quantity
                    FROM holdings
                    WHERE portfolio_id = ?
                `).all(portfolioId)
            ).toEqual([]);

            expect(
                db.prepare(`
                    SELECT id
                    FROM transaction_imports
                    WHERE user_id = ? AND portfolio_id = ?
                `).all(userId, portfolioId)
            ).toEqual([]);

            let batch = db.prepare(`
                SELECT status, applied_at
                FROM transaction_import_batches
                WHERE id = ?
            `).get(staged.batch.id) as { status: string; applied_at: string | null };

            expect(batch?.status).toBe("STAGED");
            expect(batch?.applied_at).toBeNull();

            expect(importService.findBatchItems(staged.batch.id)).toHaveLength(2);
            expect(transitionSpy).toHaveBeenCalledOnce();
            expect(transitionSpy).toHaveBeenCalledWith(
                staged.batch.id,
                "APPLIED"
            );

            transitionSpy.mockRestore();

            const appliedTransactions = importService.applyStagedBatch(
                userId,
                portfolioId,
                staged.batch.id
            );

            expect(appliedTransactions).toHaveLength(2);
            expect(
                db.prepare(`
                    SELECT type, quantity
                    FROM transactions
                    WHERE portfolio_id = ?
                    ORDER BY transaction_date
                `).all(portfolioId)
            ).toEqual([
                { type: "BUY", quantity: 10 },
                { type: "BUY", quantity: 5 },
            ]);

            expect(
                db.prepare(`
                    SELECT quantity
                    FROM holdings
                    WHERE portfolio_id = ? AND security_id = ?
                `).get(portfolioId, securityId)
            ).toEqual({ quantity: 15 });

            expect(
                db.prepare(`
                    SELECT user_id, portfolio_id, content_hash
                    FROM transaction_imports
                    WHERE user_id = ? AND portfolio_id = ?
                `).all(userId, portfolioId)
            ).toEqual([
                {
                    user_id: userId,
                    portfolio_id: portfolioId,
                    content_hash: createHash("sha256").update(csv).digest("hex"),
                },
            ]);

            batch = db.prepare(`
                SELECT status, applied_at
                FROM transaction_import_batches
                WHERE id = ?
            `).get(staged.batch.id) as { status: string; applied_at: string | null };

            expect(batch?.status).toBe("APPLIED");
            expect(batch?.applied_at).not.toBeNull();
        } finally {
            transitionSpy.mockRestore();
        }
    });

    it("stages all 477 Zerodha transactions with complete provenance", async () => {
        const csv = await readFile(
            new URL(
                "./fixtures/consolidated_current_holdings_transactions_2018_2026.csv",
                import.meta.url
            ),
            "utf8"
        );

        // Use the real adapter to establish the expected adapted records.
        const adapter = new ZerodhaTransactionAdapter(
            new SecurityRepository(db)
        );
        const adaptedTransactions = adapter.adapt(csv);

        expect(adaptedTransactions).toHaveLength(477);

        // Stage through the shared CSV staging workflow.
        const result = importService.stageCsv(
            userId,
            portfolioId,
            csv
        );

        expect(result.batch).toMatchObject({
            user_id: userId,
            portfolio_id: portfolioId,
            content_hash: createHash("sha256").update(csv).digest("hex"),
            status: "STAGED",
            provider: "ZERODHA",
            report_type: "MUTUAL_FUND_TRANSACTIONS",
        });

        expect(result.items).toHaveLength(477);

        // Verify transaction type counts.
        expect(result.items.filter(item => item.type === "BUY")).toHaveLength(396);
        expect(result.items.filter(item => item.type === "SELL")).toHaveLength(81);

        // Verify all five provenance fields and source-row positioning.
        expect(
            result.items.map(item => ({
                source_row: item.source_row,
                source_file: item.source_file,
                source_row_number: item.source_row_number,
                isin: item.isin,
                trade_id: item.trade_id,
                order_id: item.order_id,
            }))
        ).toEqual(
            adaptedTransactions.map(transaction => ({
                source_row: transaction.sourceRow,
                source_file: transaction.sourceFile,
                source_row_number: transaction.sourceRowNumber,
                isin: transaction.isin,
                trade_id: transaction.tradeId,
                order_id: transaction.orderId,
            }))
        );

        // Both distinct ICICI purchases on 2026-05-05 must survive staging.
        const iciciPurchases = result.items.filter(item =>
            item.transaction_date === "2026-05-05" &&
            item.isin === "INF109K01W82" &&
            item.type === "BUY" &&
            item.quantity === 71.157 &&
            item.price === 70.2634
        );

        expect(iciciPurchases).toHaveLength(2);
        expect(new Set(iciciPurchases.map(item => item.source_row)).size).toBe(2);

        // Verify exactly one staged batch and 477 persisted items.
        expect(
            db.prepare(`
            SELECT COUNT(*) AS count
            FROM transaction_import_batches
            WHERE user_id = ? AND portfolio_id = ?
        `).get(userId, portfolioId)
        ).toEqual({ count: 1 });

        expect(
            db.prepare(`
            SELECT COUNT(*) AS count
            FROM transaction_import_batch_items
            WHERE batch_id = ?
        `).get(result.batch.id)
        ).toEqual({ count: 477 });

        // Staging must not create financial transactions.
        expect(
            db.prepare(`
            SELECT id FROM transactions WHERE portfolio_id = ?
        `).all(portfolioId)
        ).toEqual([]);

        // Staging must not create holdings.
        expect(
            db.prepare(`
            SELECT id FROM holdings WHERE portfolio_id = ?
        `).all(portfolioId)
        ).toEqual([]);

        // Staging must not register an applied import.
        expect(
            db.prepare(`
            SELECT id
            FROM transaction_imports
            WHERE user_id = ? AND portfolio_id = ?
        `).all(userId, portfolioId)
        ).toEqual([]);

        const provenanceCounts = db.prepare(`
            SELECT
                COUNT(*) AS total_items,
                SUM(type = 'BUY') AS buy_count,
                SUM(type = 'SELL') AS sell_count,
                SUM(source_file IS NOT NULL) AS with_source_file,
                SUM(source_row_number IS NOT NULL) AS with_source_row,
                SUM(isin IS NOT NULL) AS with_isin,
                SUM(trade_id IS NOT NULL) AS with_trade_id,
                SUM(order_id IS NOT NULL) AS with_order_id,
                SUM(transaction_id IS NULL) AS without_transaction_id
            FROM transaction_import_batch_items
            WHERE batch_id = ?
        `).get(result.batch.id);

        expect(provenanceCounts).toMatchObject({
            total_items: 477,
            buy_count: 396,
            sell_count: 81,
            with_source_file: 477,
            with_source_row: 477,
            with_isin: 477,
            with_trade_id: 477,
            with_order_id: 477,
            without_transaction_id: 477,
        });
    });
});
