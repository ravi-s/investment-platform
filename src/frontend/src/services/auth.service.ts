import { ApiError, apiRequest } from "./api";

export interface AuthUser {
    id: number;
    name: string;
    email: string;
}

interface AuthResponse {
    user: AuthUser;
}

export async function login(
    email: string,
    password: string,
): Promise<AuthUser> {
    const response = await apiRequest<AuthResponse>(
        "/api/auth/login",
        {
            method: "POST",
            body: JSON.stringify({ email, password }),
        },
        "Login failed",
    );

    return response.user;
}

export async function register(
    name: string,
    email: string,
    password: string,
): Promise<AuthUser> {
    return apiRequest<AuthUser>(
        "/api/users",
        {
            method: "POST",
            body: JSON.stringify({ name, email, password }),
        },
        "Registration failed",
    );
}

export async function getCurrentUser(): Promise<AuthUser | null> {
    try {
        const response = await apiRequest<AuthResponse>(
            "/api/auth/me",
            {
                method: "GET",
            },
            "Unable to retrieve authenticated user",
        );

        return response.user;
    } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
            return null;
        }

        throw error;
    }
}

export async function logout(): Promise<void> {
    await apiRequest<void>(
        "/api/auth/logout",
        {
            method: "POST",
        },
        "Logout failed",
    );
}