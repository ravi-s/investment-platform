import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import { ApiError, apiRequest } from "../services/api";
import {
    createPortfolio,
    getPortfolios,
    type Portfolio,
} from "../services/portfolio.service";

vi.mock("../services/api", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../services/api")>();

    return {
        ...actual,
        apiRequest: vi.fn(),
    };
});

const apiRequestMock = vi.mocked(apiRequest);

describe("portfolio service", () => {
    beforeEach(() => {
        apiRequestMock.mockReset();
    });

    it("delegates portfolio retrieval and returns the API response", async () => {
        const portfolios: Portfolio[] = [
            { id: 1, user_id: 7, name: "Long-term investments" },
        ];
        apiRequestMock.mockResolvedValueOnce(portfolios);

        await expect(getPortfolios()).resolves.toEqual(portfolios);
        expect(apiRequestMock).toHaveBeenCalledWith(
            "/api/portfolios",
            { method: "GET" },
            "Unable to retrieve portfolios",
        );
    });

    it("propagates API errors when retrieving portfolios", async () => {
        const error = new ApiError("Authentication required", 401);
        apiRequestMock.mockRejectedValueOnce(error);

        await expect(getPortfolios()).rejects.toBe(error);
    });

    it("delegates portfolio creation and returns the API response", async () => {
        const portfolio: Portfolio = {
            id: 2,
            user_id: 7,
            name: "Retirement",
        };
        apiRequestMock.mockResolvedValueOnce(portfolio);

        await expect(createPortfolio("Retirement")).resolves.toEqual(
            portfolio,
        );
        expect(apiRequestMock).toHaveBeenCalledWith(
            "/api/portfolios",
            {
                method: "POST",
                body: JSON.stringify({ name: "Retirement" }),
            },
            "Unable to create portfolio",
        );
    });

    it("propagates API errors when creating a portfolio", async () => {
        const error = new ApiError("Portfolio creation failed", 500);
        apiRequestMock.mockRejectedValueOnce(error);

        await expect(createPortfolio("Retirement")).rejects.toBe(error);
    });
});
