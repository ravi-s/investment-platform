
/** Represents an unsuccessful API response. */
export class ApiError extends Error {
    /** HTTP status code returned by the API. */
    public readonly status: number;

    /** Creates an API error with its message and HTTP status code. */
    constructor(message: string, status: number) {
        super(message);
        this.name = "ApiError";
        this.status = status;
    }
}

/**
 * Sends a request and parses a successful response as JSON.
 *
 * Sets JSON-related headers when appropriate and includes credentials by
 * default. A `204 No Content` response resolves to `undefined`; other
 * unsuccessful responses reject with an {@link ApiError}.
 *
 * @param path Request URL or path.
 * @param options Fetch options to apply to the request.
 * @param fallbackErrorMessage Message used when an error response does not
 * contain a usable `error` field.
 * @returns The parsed response body.
 */
export async function apiRequest<T>(
    path: string,
    options: RequestInit = {},
    fallbackErrorMessage = "Request failed",
): Promise<T> {
    const headers = new Headers(options.headers);

    if (!headers.has("Accept")) {
        headers.set("Accept", "application/json");
    }

    // Do not set JSON Content-Type for FormData.
    const isFormData =
        typeof FormData !== "undefined" &&
        options.body instanceof FormData;

    if (options.body != null && !isFormData &&
        !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
    }

    const response = await fetch(path, {
        ...options,
        credentials: options.credentials ?? "include",
        headers,
    });

    if (!response.ok) {
        let message = fallbackErrorMessage;

        try {
            const errorBody: unknown = await response.json();

            if (
                typeof errorBody === "object" &&
                errorBody !== null &&
                "error" in errorBody &&
                typeof errorBody.error === "string"
            ) {
                message = errorBody.error;
            }
        } catch {
            // Keep the fallback message for non-JSON error responses.
        }

        throw new ApiError(message, response.status);
    }

    if (response.status === 204) {
        return undefined as T;
    }

    return await response.json() as T;
}
