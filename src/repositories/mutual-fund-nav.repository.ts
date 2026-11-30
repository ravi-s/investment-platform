
import Database from "better-sqlite3";

export type MutualFundNavRow = {
    /** Unique database identifier for this NAV record. */
    id: number;
    /** Identifier of the security whose NAV is recorded. */
    security_id: number;
    /** Date associated with this NAV, represented as a string by the repository. */
    nav_date: string;
    /** Net asset value recorded for the security on `nav_date`. */
    nav: number;
    /** Name of the source that supplied the NAV data. */
    source: string;
    /** Date and time when the NAV data was fetched. */
    fetched_at: string;
};

/** Provides database operations for mutual fund NAV history. */
export class MutualFundNavRepository {
    constructor(private readonly db: Database.Database) { }

    /**
     * Inserts one NAV observation into the database.
     * @returns The inserted row, including its database-generated identifier.
     */
    create(
        securityId: number,
        navDate: string,
        nav: number,
        source: string,
        fetchedAt: string,
    ): MutualFundNavRow {
        const result = this.db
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
                source,
                fetchedAt,
            );

        return {
            id: Number(result.lastInsertRowid),
            security_id: securityId,
            nav_date: navDate,
            nav,
            source,
            fetched_at: fetchedAt,
        };
    }

    /**
     * Retrieves the latest NAV observation for a security whose date is no
     * later than the requested valuation date. This supports valuation dates
     * without a same-day observation, such as weekends or market holidays.
     * @returns The matching row, or `undefined` if none exists.
     */
    findLatestOnOrBefore(
        securityId: number,
        valuationDate: string,
    ): MutualFundNavRow | undefined {
        return this.db
            .prepare(`
                SELECT
                    id,
                    security_id,
                    nav_date,
                    nav,
                    source,
                    fetched_at
                FROM mutual_fund_navs
                WHERE security_id = ?
                  AND nav_date <= ?
                ORDER BY nav_date DESC
                LIMIT 1
            `)
            .get(securityId, valuationDate) as
            | MutualFundNavRow
            | undefined;
    }
}
