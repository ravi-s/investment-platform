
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

const mutualFundIsins = [
    "INF846K01CX4",
    "INF754K01EA4",
    "INF179KB1HU9",
    "INF179K01YM7",
    "INF109K012B0",
    "INF109K01W82",
    "INF174K01JI7",
    "INF769K01EK1",
    "INF247L01AG2",
    "INF879O01027",
];

let testDb: Database.Database;
let securityId: number;

beforeAll(() => {
    testDb = new Database(":memory:");
    testDb.pragma("foreign_keys = ON");

    runMigrations(testDb);

    const security = testDb
        .prepare(`
            INSERT INTO securities (name, isin, asset_type)
            VALUES (?, ?, ?)
        `)
        .run("Test Mutual Fund", "TESTMF0000001", "MUTUAL_FUND");

    securityId = Number(security.lastInsertRowid);
});

afterAll(() => {
    testDb.close();
});

describe("Migration 019: asset types and mutual fund NAVs", () => {
    it("classifies all ten existing mutual fund securities as MUTUAL_FUND", () => {
        const securities = testDb
            .prepare(`
                SELECT isin, asset_type
                FROM securities
                WHERE isin IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ORDER BY isin
            `)
            .all(...mutualFundIsins) as Array<{
                isin: string;
                asset_type: string;
            }>;

        expect(securities).toHaveLength(10);
        expect(securities).toEqual(
            [...mutualFundIsins]
                .sort()
                .map((isin) => ({
                    isin,
                    asset_type: "MUTUAL_FUND",
                })),
        );
    });

    it("rejects an unsupported asset type", () => {
        const insertInvalidAssetType = () => {
            testDb
                .prepare(`
                    INSERT INTO securities (name, isin, asset_type)
                    VALUES (?, ?, ?)
                `)
                .run(
                    "Invalid Asset Type Security",
                    "TESTINVALID0001",
                    "CRYPTO",
                );
        };

        expect(insertInvalidAssetType).toThrow(
            /CHECK constraint failed/,
        );
    });
});

describe("Mutual fund NAV repository constraints", () => {
    beforeEach(() => {
        testDb
            .prepare("DELETE FROM mutual_fund_navs")
            .run();
    });

    const insertNav = (navDate: string, nav: number) =>
        testDb
            .prepare(`
                INSERT INTO mutual_fund_navs (
                    security_id,
                    nav_date,
                    nav,
                    source,
                    fetched_at
                )
                VALUES (?, ?, ?, ?, ?)
            `)
            .run(
                securityId,
                navDate,
                nav,
                "test",
                "2026-01-01T00:00:00.000Z",
            );

    it("accepts positive NAV values", () => {
        expect(() => insertNav("2026-01-01", 1.25)).not.toThrow();
    });

    it.each([0, -1])("rejects a NAV value of %s", (nav) => {
        const navDate = nav === 0
            ? "2026-01-02"
            : "2026-01-03";

        expect(() => insertNav(navDate, nav)).toThrow();
    });

    it("rejects duplicate entries for the same security and NAV date", () => {
        insertNav("2026-02-01", 10.5);

        expect(() => insertNav("2026-02-01", 11.5)).toThrow();
    });

    it("accepts multiple NAV dates for the same security", () => {
        insertNav("2026-03-01", 12.5);
        insertNav("2026-03-02", 13.5);

        const entries = testDb
            .prepare(`
                SELECT nav_date, nav
                FROM mutual_fund_navs
                WHERE security_id = ?
                ORDER BY nav_date
            `)
            .all(securityId) as Array<{
                nav_date: string;
                nav: number;
            }>;

        expect(entries).toEqual([
            { nav_date: "2026-03-01", nav: 12.5 },
            { nav_date: "2026-03-02", nav: 13.5 },
        ]);
    });
});
