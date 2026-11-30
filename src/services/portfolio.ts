
import { PortfolioRepository } from "../repositories/portfolio.js";
import { UserRepository } from "../repositories/user.js";

import { TransactionService } from "./transaction.js";
import { SecurityRepository } from "../repositories/security.js";

import { PriceResolver } from "./price-resolver.js";
import type Database from "better-sqlite3"; export class PortfolioService {
    private readonly transactionService: TransactionService;
    private readonly portfolioRepository: PortfolioRepository;
    private readonly userRepository: UserRepository;
    private readonly securityRepository: SecurityRepository;
    private readonly priceResolver: PriceResolver;

    constructor(db: Database.Database) {
        this.transactionService = new TransactionService(db);
        this.portfolioRepository = new PortfolioRepository(db);
        this.userRepository = new UserRepository();
        this.securityRepository = new SecurityRepository(db);
        this.priceResolver = new PriceResolver(db);
    }

    createPortfolio(userId: number, name: string) {
        const user = this.userRepository.findById(userId);

        if (!user) {
            return null;
        }

        return this.portfolioRepository.create(userId, name);
    }

    getPortfolio(id: number) {
        return this.portfolioRepository.findById(id);
    }

    getPortfoliosForUser(userId: number) {
        return this.portfolioRepository.findByUserId(userId);
    }

    getHoldings(portfolioId: number) {
        return this.portfolioRepository.findHoldings(portfolioId);
    }

    getHoldingsAsOf(portfolioId: number, date: string) {
        return this.transactionService.findSecuritiesHeldAsOf(
            portfolioId,
            date
        );
    }

    getPortfolioValuation(
        portfolioId: number,
        date: string,
        exchangeCode: string
    ) {
        const holdings = this.transactionService.findSecuritiesHeldAsOf(
            portfolioId,
            date
        );

        const positions = holdings.map((holding) => {
            const resolvedPrice = this.priceResolver.resolve({
                securityId: holding.security_id,
                valuationDate: date,
                exchangeCode,
            });

            if (!resolvedPrice) {
                const security = this.securityRepository.findAssetTypeById(
                    holding.security_id
                );

                if (security?.asset_type === "MUTUAL_FUND") {
                    throw new Error(
                        `Historical price not found for security ${holding.security_id} on ${date}`
                    );
                }

                const listing =
                    this.securityRepository.findListingBySecurityAndExchange(
                        holding.security_id,
                        exchangeCode
                    );

                if (!listing) {
                    throw new Error(
                        `Listing not found for security ${holding.security_id} on ${exchangeCode}`
                    );
                }

                throw new Error(
                    `Historical price not found for listing ${listing.listing_id} on ${date}`
                );
            }

            const marketValue = holding.quantity * resolvedPrice.value;

            return {
                security_id: holding.security_id,
                quantity: holding.quantity,

                // Common price-resolution fields.
                price: resolvedPrice.value,
                price_effective_date: resolvedPrice.effectiveDate,

                // Preserve existing equity/ETF response fields.
                ...(resolvedPrice.listingId !== undefined && {
                    listing_id: resolvedPrice.listingId,
                    close_price: resolvedPrice.value,
                }),

                market_value: marketValue,
            };
        });

        const totalMarketValue = positions.reduce(
            (total, position) => total + position.market_value,
            0
        );

        return {
            portfolio_id: portfolioId,
            date,
            exchange: exchangeCode,
            positions,
            total_market_value: totalMarketValue,
        };
    }

}