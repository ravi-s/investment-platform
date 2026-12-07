
import { parse } from "csv-parse/sync";
import { DateOnlySchema } from "../schema/date.ts";
import { SecurityRepository } from "../repositories/security.ts";

export type AdaptedMutualFundTransaction = {
    sourceRow: number;
    transactionDate: string;
    securityId: number;
    type: "BUY" | "SELL";
    quantity: number;
    price: number;
    sourceFile: string;
    sourceRowNumber: number;
    isin: string;
    tradeId: string | null;
    orderId: string | null;
};

type ZerodhaMutualFundCsvRow = {
    isin: string;
    trade_date: string;
    trade_type: string;
    quantity: string;
    price: string;
    trade_id: string;
    order_id: string;
    source_file: string;
    source_row_number: string;
    signed_units: string;
    validation_flag: string;
};

const REQUIRED_HEADERS = [
    "isin",
    "trade_date",
    "trade_type",
    "quantity",
    "price",
    "trade_id",
    "order_id",
    "source_file",
    "source_row_number",
    "signed_units",
    "validation_flag",
];

const ALLOWED_VALIDATION_FLAGS = new Set([
    "MATCHED_TO_ORIGINAL_ANNUAL_EXPORTS",
    "COMPLETE_CALENDAR_YEAR_EXPORT",
    "CURRENT_HOLDINGS_ISIN",
]);

export class ZerodhaMutualFundTransactionAdapter {
    constructor(
        private readonly securityRepository: SecurityRepository
    ) { }

    adapt(csv: string): AdaptedMutualFundTransaction[] {
        const records = parse(csv, {
            columns: (headers: string[]) => {
                const normalizedHeaders = headers.map(
                    header => header.trim()
                );

                const seen = new Set<string>();

                for (const header of normalizedHeaders) {
                    if (seen.has(header)) {
                        throw new Error(
                            `Duplicate CSV header: ${header}`
                        );
                    }

                    seen.add(header);
                }

                const missingHeaders = REQUIRED_HEADERS.filter(
                    header => !seen.has(header)
                );

                if (missingHeaders.length > 0) {
                    throw new Error(
                        `Invalid mutual-fund report: missing required headers: ${missingHeaders.join(", ")
                        }`
                    );
                }

                return normalizedHeaders;
            },
            skip_empty_lines: true,
            trim: true,
        }) as ZerodhaMutualFundCsvRow[];

        return records.map((row, index) => {
            const csvRow = index + 2;

            const isin = row.isin?.trim();

            if (!isin) {
                throw new Error(`Missing ISIN at CSV row ${csvRow}`);
            }

            const security = this.securityRepository.findByIsin(isin);

            if (!security) {
                throw new Error(
                    `No security found for ISIN ${isin} at CSV row ${csvRow}`
                );
            }

            const transactionType = row.trade_type?.trim().toLowerCase();

            if (transactionType !== "buy" && transactionType !== "sell") {
                throw new Error(
                    `Invalid transaction type at CSV row ${csvRow}`
                );
            }

            const quantity = Number(row.quantity);
            const price = Number(row.price);
            const sourceRowNumber = Number(row.source_row_number);

            // Validate the primary transaction values first.
            if (!Number.isFinite(quantity) || quantity <= 0) {
                throw new Error(
                    `Invalid quantity at CSV row ${csvRow}`
                );
            }

            if (!Number.isFinite(price) || price <= 0) {
                throw new Error(
                    `Invalid price at CSV row ${csvRow}`
                );
            }

            // Validate signed units only after quantity is known to be valid.
            const signedUnits = Number(row.signed_units);

            if (
                !Number.isFinite(signedUnits) ||
                Math.abs(Math.abs(signedUnits) - quantity) > 1e-9
            ) {
                throw new Error(
                    `Invalid signed_units at CSV row ${csvRow}`
                );
            }

            const expectedSign = transactionType === "buy" ? 1 : -1;

            if (Math.sign(signedUnits) !== expectedSign) {
                throw new Error(
                    `Invalid signed_units sign at CSV row ${csvRow}`
                );
            }

            if (!ALLOWED_VALIDATION_FLAGS.has(row.validation_flag?.trim())) {
                throw new Error(
                    `Invalid validation_flag at CSV row ${csvRow}`
                );
            }

            if (
                !Number.isInteger(sourceRowNumber) ||
                sourceRowNumber <= 0
            ) {
                throw new Error(
                    `Invalid source row number at CSV row ${csvRow}`
                );
            }

            const dateResult = DateOnlySchema.safeParse(row.trade_date);

            if (!dateResult.success) {
                throw new Error(
                    `Invalid transaction date at CSV row ${csvRow}`
                );
            }

            if (!row.source_file?.trim()) {
                throw new Error(
                    `Missing source file at CSV row ${csvRow}`
                );
            }

            return {
                sourceRow: csvRow,
                transactionDate: dateResult.data,
                securityId: security.id,
                type: transactionType.toUpperCase() as "BUY" | "SELL",
                quantity,
                price,
                sourceFile: row.source_file.trim(),
                sourceRowNumber,
                isin,
                tradeId: row.trade_id?.trim() || null,
                orderId: row.order_id?.trim() || null,
            };
        });
    }
}
