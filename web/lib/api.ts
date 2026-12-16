// Small fetch helper for the browser. The login cookie is httpOnly, so JavaScript never sees
// it; the browser sends it by itself on every /api call.

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type Project = {
  id: string;
  name: string;
  schema_version: number;
  created_at: string;
  updated_at: string;
  data?: Record<string, unknown> | null;
};

export type User = { id: string; email: string };

function messageFrom(status: number, body: unknown): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (status === 429) return "Too many tries. Wait a minute and try again.";
  if (detail === "LOGIN_BAD_CREDENTIALS") return "Wrong email or password.";
  if (detail === "REGISTER_USER_ALREADY_EXISTS") return "An account with this email already exists.";
  if (typeof detail === "object" && detail && "reason" in detail) return String((detail as { reason: string }).reason);
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d) => d.msg).join(", ");
  return `Request failed (${status})`;
}

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { credentials: "same-origin", cache: "no-store", ...init });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, messageFrom(res.status, body));
  return body as T;
}

export const jsonBody = (data: unknown): RequestInit => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

export function login(email: string, password: string) {
  // FastAPI-Users login takes a form with "username" (the email) and "password".
  return api<void>("/api/auth/login", {
    method: "POST",
    body: new URLSearchParams({ username: email, password }),
  });
}

export const logout = () => api<void>("/api/auth/logout", { method: "POST" });
export const me = () => api<User>("/api/users/me");
