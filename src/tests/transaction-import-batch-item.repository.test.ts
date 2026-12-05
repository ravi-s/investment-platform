
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runMigrations } from "../db/migration-runner.ts";
import { TransactionImportBatchItemRepository } from "../repositories/transaction-import-batch-item.ts";
import { TransactionImportBatchRepository } from "../repositories/transaction-batch-import.ts";

describe("TransactionImportBatchItemRepository", () => {
    let db: Database.Database;
    let itemRepository: TransactionImportBatchItemRepository;
    let batchRepository: TransactionImportBatchRepository;
    let batchId: number;
    let securityId: number;
    let userId: number;
    let portfolioId: number;

    beforeEach(() => {
        db = new Database(":memory:");
        db.pragma("foreign_keys = ON");
        runMigrations(db);

        userId = Number(
            db.prepare(`
                INSERT INTO users (name, email)
                VALUES (?, ?)
            `).run("Batch Item Test User", "batch-item-test@example.com")
                .lastInsertRowid
        );

        portfolioId = Number(
            db.prepare(`
                INSERT INTO portfolios (user_id, name)
                VALUES (?, ?)
            `).run(userId, "Batch Item Test Portfolio").lastInsertRowid
        );

        securityId = Number(
            db.prepare(`
                INSERT INTO securities (name)
                VALUES (?)
            `).run("Batch Item Test Security").lastInsertRowid
        );

        batchRepository = new TransactionImportBatchRepository(db);
        itemRepository = new TransactionImportBatchItemRepository(db);

        batchId = batchRepository.create(
            userId,
            portfolioId,
            "b".repeat(64),
            "ZERODHA",
            "EQUITY_TRANSACTIONS"
        ).id;
    });

    afterEach(() => {
        db.close();
    });

    function createItem(sourceRow: number) {
        return itemRepository.createMany(batchId, [{
            source_row: sourceRow,
            transaction_date: "2026-10-01",
            security_id: securityId,
            type: "BUY",
            quantity: 10,
            price: 2500,
        }]).find(item => item.source_row === sourceRow)!;
    }

    function createTransaction(): number {
        return Number(db.prepare(`
            INSERT INTO transactions (
                portfolio_id, security_id, type, quantity, price, transaction_date
            )
            VALUES (?, ?, 'BUY', 10, 2500, '2026-10-01')
        `).run(portfolioId, securityId).lastInsertRowid);
    }

    it("associates only the specified unassociated item", () => {
        const item = createItem(2);
        const otherItem = createItem(3);
        const transactionId = createTransaction();

        itemRepository.associateWithTransaction(item.id, transactionId);

        expect(itemRepository.findByBatchId(batchId)).toMatchObject([
            { id: item.id, transaction_id: transactionId },
            { id: otherItem.id, transaction_id: null },
        ]);
    });

    it("rejects reassociation without changing the existing association", () => {
        const item = createItem(2);
        const transactionId = createTransaction();
        const otherTransactionId = createTransaction();
        itemRepository.associateWithTransaction(item.id, transactionId);

        expect(() =>
            itemRepository.associateWithTransaction(item.id, otherTransactionId)
        ).toThrow(/not found or already associated/);
        expect(() =>
            itemRepository.associateWithTransaction(item.id, transactionId)
        ).toThrow(/not found or already associated/);
        expect(itemRepository.findByBatchId(batchId)).toMatchObject([
            { transaction_id: transactionId },
        ]);
    });

    it("throws when the item does not exist", () => {
        const transactionId = createTransaction();

        expect(() =>
            itemRepository.associateWithTransaction(999999, transactionId)
        ).toThrow(/not found or already associated/);
    });

    it("preserves database constraints on transaction associations", () => {
        const item = createItem(2);
        const otherItem = createItem(3);
        const transactionId = createTransaction();
        itemRepository.associateWithTransaction(item.id, transactionId);

        expect(() =>
            itemRepository.associateWithTransaction(otherItem.id, transactionId)
        ).toThrow();
        expect(() =>
            itemRepository.associateWithTransaction(otherItem.id, 999999)
        ).toThrow();
        expect(itemRepository.findByBatchId(batchId)).toMatchObject([
            { id: item.id, transaction_id: transactionId },
            { id: otherItem.id, transaction_id: null },
        ]);
    });

    it("creates and retrieves staged transaction rows in source order", () => {
        const items = itemRepository.createMany(batchId, [
            {
                source_row: 3,
                transaction_date: "2026-10-03",
                security_id: securityId,
                type: "BUY",
                quantity: 5,
                price: 2550,
                source_file: null,
                source_row_number: null,
                isin: null,
                trade_id: null,
                order_id: null,
            },
            {
                source_row: 2,
                transaction_date: "2026-10-01",
                security_id: securityId,
                type: "BUY",
                quantity: 10,
                price: 2500,
                source_file: null,
                source_row_number: null,
                isin: null,
                trade_id: null,
                order_id: null,
            },
        ]);

        expect(items).toHaveLength(2);
        expect(items[0]).toMatchObject({
            batch_id: batchId,
            source_row: 2,
            transaction_date: "2026-10-01",
            security_id: securityId,
            type: "BUY",
            quantity: 10,
            price: 2500,
        });
        expect(items[1]).toMatchObject({
            batch_id: batchId,
            source_row: 3,
            transaction_date: "2026-10-03",
            security_id: securityId,
            type: "BUY",
            quantity: 5,
            price: 2550,
        });

        expect(itemRepository.findByBatchId(batchId)).toEqual(items);
    });

    it("returns an empty array when a batch has no items", () => {
        expect(itemRepository.findByBatchId(batchId)).toEqual([]);
    });

    it("creates no rows when given an empty input array", () => {
        expect(itemRepository.createMany(batchId, [])).toEqual([]);
        expect(itemRepository.findByBatchId(batchId)).toEqual([]);
    });

    it("rolls back all rows if any row in createMany fails", () => {
        expect(() =>
            itemRepository.createMany(batchId, [
                {
                    source_row: 2,
                    transaction_date: "2026-10-01",
                    security_id: securityId,
                    type: "BUY",
                    quantity: 10,
                    price: 2500,
                    source_file: null,
                    source_row_number: null,
                    isin: null,
                    trade_id: null,
                    order_id: null,
                },
                {
                    source_row: 2,
                    transaction_date: "2026-10-03",
                    security_id: securityId,
                    type: "BUY",
                    quantity: 5,
                    price: 2550,
                    source_file: null,
                    source_row_number: null,
                    isin: null,
                    trade_id: null,
                    order_id: null,
                },
            ])
        ).toThrow();

        expect(itemRepository.findByBatchId(batchId)).toEqual([]);
    });

    it("rejects a row that references a nonexistent batch", () => {
        expect(() =>
            itemRepository.createMany(999999, [
                {
                    source_row: 2,
                    transaction_date: "2026-10-01",
                    security_id: securityId,
                    type: "BUY",
                    quantity: 10,
                    price: 2500,
                    source_file: null,
                    source_row_number: null,
                    isin: null,
                    trade_id: null,
                    order_id: null,
                },
            ])
        ).toThrow();

        expect(
            db.prepare(`
                SELECT id FROM transaction_import_batch_items
            `).all()
        ).toEqual([]);
    });

    it("rejects a row that references a nonexistent security", () => {
        expect(() =>
            itemRepository.createMany(batchId, [
                {
                    source_row: 2,
                    transaction_date: "2026-10-01",
                    security_id: 999999,
                    type: "BUY",
                    quantity: 10,
                    price: 2500,
                    source_file: null,
                    source_row_number: null,
                    isin: null,
                    trade_id: null,
                    order_id: null,
                },
            ])
        ).toThrow();

        expect(itemRepository.findByBatchId(batchId)).toEqual([]);
    });

    it("creates and retrieves staged items with original source provenance", () => {
        const items = itemRepository.createMany(batchId, [
            {
                source_row: 2,
                transaction_date: "2026-05-05",
                security_id: securityId,
                type: "BUY",
                quantity: 100,
                price: 25.50,
                source_file: "2026-tilldate.csv",
                source_row_number: 42,
                isin: "INF109K01W82",
                trade_id: "TRADE123",
                order_id: "ORDER456",
            },
            {
                source_row: 3,
                transaction_date: "2026-05-06",
                security_id: securityId,
                type: "BUY",
                quantity: 50,
                price: 26.00,
                source_file: "2026-tilldate.csv",
                source_row_number: 43,
                isin: "INF109K01W82",
                trade_id: null,
                order_id: null,
            },
        ]);

        expect(items).toHaveLength(2);

        expect(items[0]).toMatchObject({
            source_row: 2,
            source_file: "2026-tilldate.csv",
            source_row_number: 42,
            isin: "INF109K01W82",
            trade_id: "TRADE123",
            order_id: "ORDER456",
        });

        expect(items[1]).toMatchObject({
            source_row: 3,
            source_file: "2026-tilldate.csv",
            source_row_number: 43,
            isin: "INF109K01W82",
            trade_id: null,
            order_id: null,
        });

        expect(itemRepository.findByBatchId(batchId)).toEqual(items);
    });

    it("preserves review-required items and persists explicitly supplied classification metadata", () => {
        const existingItem = createItem(2);
        const items = itemRepository.createMany(batchId, [
            {
                source_row: 3,
                transaction_date: "2026-10-01",
                security_id: securityId,
                type: "BUY",
                quantity: 10,
                price: 2500,
                classification: "NEW",
            },
            {
                source_row: 4,
                transaction_date: "2026-10-01",
                security_id: securityId,
                type: "BUY",
                quantity: 10,
                price: 2500,
                classification: "DUPLICATE_STAGED",
                classification_reason: "Matching staged item",
                duplicate_of_item_id: existingItem.id,
            },
        ]);

        expect(items).toMatchObject([
            {
                id: existingItem.id,
                classification: "REVIEW_REQUIRED",
                classification_reason: null,
                duplicate_of_item_id: null,
            },
            {
                classification: "NEW",
                classification_reason: null,
                duplicate_of_item_id: null,
            },
            {
                classification: "DUPLICATE_STAGED",
                classification_reason: "Matching staged item",
                duplicate_of_item_id: existingItem.id,
            },
        ]);
        expect(itemRepository.findByBatchId(batchId)).toEqual(items);
    });

    it("persists and retrieves row classification fields", () => {
        const originalItem = createItem(2);
        const duplicateBatchId = batchRepository.create(
            userId,
            portfolioId,
            "a".repeat(64),
            "ZERODHA",
            "EQUITY_TRANSACTIONS"
        ).id;

        const duplicateItem = itemRepository.createMany(duplicateBatchId, [{
            source_row: 2,
            transaction_date: "2026-10-01",
            security_id: securityId,
            type: "BUY",
            quantity: 10,
            price: 2500,
            source_file: "transactions.csv",
            source_row_number: 2,
            isin: "INF109K01W82",
            trade_id: "TRADE123",
            order_id: "ORDER456",
        }])[0]!;

        itemRepository.updateClassification(
            duplicateItem.id,
            "DUPLICATE_STAGED",
            "Matching execution already exists in another staged batch",
            originalItem.id
        );

        const items = itemRepository.findByBatchId(duplicateBatchId);

        expect(items[0]).toMatchObject({
            id: duplicateItem.id,
            classification: "DUPLICATE_STAGED",
            classification_reason:
                "Matching execution already exists in another staged batch",
            duplicate_of_item_id: originalItem.id,
        });
    });

    it("persists NEW classification without a reason or duplicate reference", () => {
        const item = createItem(2);
        const originalItem = createItem(3);
        itemRepository.updateClassification(item.id, "DUPLICATE_STAGED", "Duplicate", originalItem.id);

        itemRepository.updateClassification(
            item.id,
            "NEW",
            null,
            null
        );

        const items = itemRepository.findByBatchId(batchId);

        expect(items[0]).toMatchObject({
            id: item.id,
            classification: "NEW",
            classification_reason: null,
            duplicate_of_item_id: null,
        });
    });

    it("throws when updating classification for a nonexistent item", () => {
        expect(() =>
            itemRepository.updateClassification(
                999999,
                "NEW",
                null,
                null
            )
        ).toThrow(/item not found/);
    });

    it("preserves classification when a duplicate reference violates the foreign key", () => {
        const item = createItem(2);

        expect(() =>
            itemRepository.updateClassification(item.id, "DUPLICATE_STAGED", "Duplicate", 999999)
        ).toThrow(/FOREIGN KEY constraint failed/);
        expect(itemRepository.findByBatchId(batchId)[0]).toMatchObject({
            id: item.id,
            classification: "REVIEW_REQUIRED",
            classification_reason: null,
            duplicate_of_item_id: null,
        });
    });


    it("finds execution identity matches in the same portfolio and provider", () => {
        const content_hash: string = "h".repeat(64);
        const batch = batchRepository.create(
            userId,
            portfolioId,
            content_hash,
            "ZERODHA",
            "MUTUAL_FUND_TRANSACTIONS"
        );

        itemRepository.createMany(batch.id, [
            {
                source_row: 2,
                transaction_date: "2026-05-05",
                security_id: securityId,
                type: "BUY",
                quantity: 10,
                price: 100,
                trade_id: "TRADE-001",
                classification: "NEW",
            },
        ]);

        const matches = itemRepository.findByExecutionIdentity(
            portfolioId,
            "ZERODHA",
            "TRADE-001"
        );

        expect(matches).toHaveLength(1);
        expect(matches[0]).toMatchObject({
            batch_id: batch.id,
            trade_id: "TRADE-001",
            batch_status: "STAGED",
        });
    });

    it("excludes execution matches from rejected batches", () => {
        const content_hash: string = "h".repeat(64);
        const batch = batchRepository.create(
            userId,
            portfolioId,
            content_hash,
            "ZERODHA",
            "MUTUAL_FUND_TRANSACTIONS"
        );

        itemRepository.createMany(batch.id, [
            {
                source_row: 2,
                transaction_date: "2026-05-05",
                security_id: securityId,
                type: "BUY",
                quantity: 10,
                price: 100,
                trade_id: "TRADE-002",
                classification: "NEW",
            },
        ]);

        batchRepository.transitionStatus(batch.id, "REJECTED");

        const matches = itemRepository.findByExecutionIdentity(
            portfolioId,
            "ZERODHA",
            "TRADE-002"
        );

        expect(matches).toHaveLength(0);
    });

    it("returns applied execution matches before staged matches", () => {
        const content_hash1: string = "h".repeat(64);
        const content_hash2: string = "i".repeat(64);
        const stagedBatch = batchRepository.create(
            userId,
            portfolioId,
            content_hash1,
            "ZERODHA",
            "MUTUAL_FUND_TRANSACTIONS"
        );

        const appliedBatch = batchRepository.create(
            userId,
            portfolioId,
            content_hash2,
            "ZERODHA",
            "MUTUAL_FUND_TRANSACTIONS"
        );

        itemRepository.createMany(stagedBatch.id, [
            {
                source_row: 2,
                transaction_date: "2026-05-05",
                security_id: securityId,
                type: "BUY",
                quantity: 10,
                price: 100,
                trade_id: "TRADE-003",
                classification: "NEW",
            },
        ]);

        itemRepository.createMany(appliedBatch.id, [
            {
                source_row: 2,
                transaction_date: "2026-05-05",
                security_id: securityId,
                type: "BUY",
                quantity: 10,
                price: 100,
                trade_id: "TRADE-003",
                classification: "NEW",
            },
        ]);

        batchRepository.transitionStatus(appliedBatch.id, "APPLIED");

        const matches = itemRepository.findByExecutionIdentity(
            portfolioId,
            "ZERODHA",
            "TRADE-003"
        );

        expect(matches).toHaveLength(2);
        expect(matches.map(match => match.batch_status)).toEqual([
            "APPLIED",
            "STAGED",
        ]);
    });
});
