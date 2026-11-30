
import Database from "better-sqlite3";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
} from "vitest";

import { runMigrations } from "../db/migration-runner.js";
import { MutualFundNavRepository } from "../repositories/mutual-fund-nav.repository.ts";

describe("MutualFundNavRepository", () => {
    let testDb: Database.Database;
    let repository: MutualFundNavRepository;

    let securityId: number;
    let anotherSecurityId: number;

    beforeAll(() => {
        testDb = new Database(":memory:");
        testDb.pragma("foreign_keys = ON");

        runMigrations(testDb);

        const security = testDb
            .prepare(`
                INSERT INTO securities (name, isin, asset_type)
                VALUES (?, ?, ?)
            `)
            .run(
                "Test Mutual Fund",
                "TESTMF0000001",
                "MUTUAL_FUND",
            );

        securityId = Number(security.lastInsertRowid);

        const anotherSecurity = testDb
            .prepare(`
                INSERT INTO securities (name, isin, asset_type)
                VALUES (?, ?, ?)
            `)
            .run(
                "Another Test Mutual Fund",
                "TESTMF0000002",
                "MUTUAL_FUND",
            );

        anotherSecurityId = Number(anotherSecurity.lastInsertRowid);

        repository = new MutualFundNavRepository(testDb);
    });

    afterAll(() => {
        testDb.close();
    });

    beforeEach(() => {
        testDb
            .prepare("DELETE FROM mutual_fund_navs")
            .run();
    });

    describe("create()", () => {
        it("creates and returns a NAV record", () => {
            const result = repository.create(
                securityId,
                "2026-01-15",
                125.456,
                "AMFI",
                "2026-01-16T06:00:00.000Z",
            );

            expect(result).toEqual({
                id: expect.any(Number),
                security_id: securityId,
                nav_date: "2026-01-15",
                nav: 125.456,
                source: "AMFI",
                fetched_at: "2026-01-16T06:00:00.000Z",
            });

            expect(result.id).toBeGreaterThan(0);
        });
    });

    describe("findLatestOnOrBefore()", () => {
        it("returns the latest NAV on or before the requested date", () => {
            repository.create(
                securityId,
                "2026-01-10",
                100.25,
                "AMFI",
                "2026-01-11T06:00:00.000Z",
            );

            repository.create(
                securityId,
                "2026-01-15",
                105.50,
                "AMFI",
                "2026-01-16T06:00:00.000Z",
            );

            repository.create(
                securityId,
                "2026-01-20",
                110.75,
                "AMFI",
                "2026-01-21T06:00:00.000Z",
            );

            const result = repository.findLatestOnOrBefore(
                securityId,
                "2026-01-17",
            );

            expect(result).toBeDefined();
            expect(result?.nav_date).toBe("2026-01-15");
            expect(result?.nav).toBe(105.50);
        });

        it("includes a NAV published on the requested date", () => {
            repository.create(
                securityId,
                "2026-02-10",
                125.50,
                "AMFI",
                "2026-02-11T06:00:00.000Z",
            );

            const result = repository.findLatestOnOrBefore(
                securityId,
                "2026-02-10",
            );

            expect(result?.nav_date).toBe("2026-02-10");
            expect(result?.nav).toBe(125.50);
        });

        it("returns undefined when no NAV exists on or before the requested date", () => {
            repository.create(
                securityId,
                "2026-03-15",
                130.25,
                "AMFI",
                "2026-03-16T06:00:00.000Z",
            );

            const result = repository.findLatestOnOrBefore(
                securityId,
                "2026-03-10",
            );

            expect(result).toBeUndefined();
        });

        it("does not return NAV records belonging to another security", () => {
            repository.create(
                anotherSecurityId,
                "2026-04-10",
                150.25,
                "AMFI",
                "2026-04-11T06:00:00.000Z",
            );

            const result = repository.findLatestOnOrBefore(
                securityId,
                "2026-04-15",
            );

            expect(result).toBeUndefined();
        });
    });
});
