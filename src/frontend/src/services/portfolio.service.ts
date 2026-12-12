import { apiRequest } from "./api";

/** Portfolio fields returned by the portfolio API. */
export interface Portfolio {
    id: number;
    user_id: number;
    name: string;
}

/**
 * Retrieves the portfolios available to the authenticated user.
 *
 * @returns The user's portfolios, as returned by `GET /api/portfolios`.
 * API errors use the server error message when available, or
 * "Unable to retrieve portfolios" otherwise.
 */
export async function getPortfolios(): Promise<Portfolio[]> {
    return apiRequest<Portfolio[]>(
        "/api/portfolios",
        { method: "GET" },
        "Unable to retrieve portfolios",
    );
}

/**
 * Creates a portfolio for the authenticated user.
 *
 * @param name Name to submit as the portfolio's `name`.
 * @returns The created portfolio, as returned by `POST /api/portfolios`.
 * API errors use the server error message when available, or
 * "Unable to create portfolio" otherwise.
 */
export async function createPortfolio(name: string): Promise<Portfolio> {
    return apiRequest<Portfolio>(
        "/api/portfolios",
        {
            method: "POST",
            body: JSON.stringify({ name }),
        },
        "Unable to create portfolio",
    );
}