
import type Database from "better-sqlite3";

import { SecurityRepository } from "../repositories/security.js";
import { MarketPriceRepository } from "../repositories/market-price.js";
import { MutualFundNavRepository } from "../repositories/mutual-fund-nav.repository.js";

/** Describes the security and date for which a price should be resolved. */
export type PriceResolutionRequest = {
    securityId: number;
    valuationDate: string;
    exchangeCode?: string;
};

/** A resolved price and the date of the underlying market data. */
export type ResolvedPrice = {
    securityId: number;
    value: number;
    effectiveDate: string;
    listingId?: number;
};

/** Resolves historical prices using the data source appropriate to each asset type. */
export class PriceResolver {
    private readonly securityRepository: SecurityRepository;
    private readonly marketPriceRepository: MarketPriceRepository;
    private readonly navRepository: MutualFundNavRepository;

    constructor(db: Database.Database) {
        this.securityRepository = new SecurityRepository(db);
        this.marketPriceRepository = new MarketPriceRepository(db);
        this.navRepository = new MutualFundNavRepository(db);
    }

    /**
     * Resolves the latest price on or before the requested valuation date.
     * Returns undefined when the security or applicable price data is unavailable.
     */
    resolve(request: PriceResolutionRequest): ResolvedPrice | undefined {
        const security = this.securityRepository.findAssetTypeById(
            request.securityId
        );

        if (!security) {
            return undefined;
        }

        switch (security.asset_type) {
            case "EQUITY":
            case "ETF":
                return this.resolveMarketPrice(request);

            case "MUTUAL_FUND":
                return this.resolveNav(request);
        }
    }

    /** Resolves an equity or ETF price through its listing on the requested exchange. */
    private resolveMarketPrice(
        request: PriceResolutionRequest
    ): ResolvedPrice | undefined {
        const exchangeCode = request.exchangeCode;

        if (!exchangeCode) {
            throw new Error(
                "exchangeCode is required for equity and ETF price resolution"
            );
        }

        const listing =
            this.securityRepository.findListingBySecurityAndExchange(
                request.securityId,
                exchangeCode
            );

        if (!listing) {
            throw new Error(
                `Listing not found for security ${request.securityId} on ${exchangeCode}`
            );
        }

        const price = this.marketPriceRepository.findLatestOnOrBefore(
            listing.listing_id,
            request.valuationDate
        );

        if (!price) {
            return undefined;
        }

        return {
            securityId: request.securityId,
            value: price.close_price,
            effectiveDate: price.price_date,
            listingId: listing.listing_id,
        };
    }

    /** Resolves a mutual fund's NAV on or before the requested valuation date. */
    private resolveNav(
        request: PriceResolutionRequest
    ): ResolvedPrice | undefined {
        const nav = this.navRepository.findLatestOnOrBefore(
            request.securityId,
            request.valuationDate
        );

        if (!nav) {
            return undefined;
        }

        return {
            securityId: request.securityId,
            value: nav.nav,
            effectiveDate: nav.nav_date,
        };
    }
}
