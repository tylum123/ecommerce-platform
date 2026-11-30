/** Shared identity DTOs and presentation helpers. Server authentication is fail-closed until a maintained provider is configured. */

// ---------------------------------------------------------------------------
// 1. Types & Roles
// ---------------------------------------------------------------------------

export type AuthRole =
  | "admin"
  | "store_manager"
  | "warehouse_staff"
  | "clinic_doctor"
  | "cs_agent"
  | "customer";

export interface AuthSessionUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: AuthRole;
  roleLabel: string;
  tier?: "Member" | "Silver" | "Gold" | "Diamond";
  loyaltyPoints?: number;
  employeeCode?: string;
  branchId?: string;
  branchName?: string;
  permissions?: string[];
  gender?: "Nam" | "Nữ" | "Khác";
  birthday?: string;
  address?: string;
  loggedInAt: string;
}

export interface SessionTokenPayload {
  id: string;
  email: string;
  phone: string;
  fullName: string;
  role: AuthRole;
  roleLabel: string;
  tier?: "Member" | "Silver" | "Gold" | "Diamond";
  branchId?: string;
  branchName?: string;
  exp: number; // Unix timestamp in seconds
  iat: number; // Issued at in seconds
}

export const AUTH_COOKIE_NAME = "nari_session";
export const AUTH_STORAGE_KEY = "nari-auth-session";
export const AUTH_USERS_REGISTRY_KEY = "nari-registered-users";
export const AUTH_CHANGE_EVENT = "nari-auth-change";
export const AUTH_UNAVAILABLE_MESSAGE =
  "Chức năng đăng nhập, đăng ký và đặt lại mật khẩu hiện tạm thời chưa khả dụng.";
export const DEFAULT_SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 days in seconds

// ---------------------------------------------------------------------------
// 2. Role & Session Helpers (Hardcoded demo credentials removed for security)
// ---------------------------------------------------------------------------

const STAFF_OR_ADMIN_ROLES = new Set<string>([
  "admin",
  "store_manager",
  "warehouse_staff",
  "clinic_doctor",
  "cs_agent",
]);

export function isStaffOrAdminRole(role?: string | null): boolean {
  return typeof role === "string" && STAFF_OR_ADMIN_ROLES.has(role);
}

/** Legacy token verification is intentionally disabled. Never trust self-signed
 * cookies or client role claims. Replace with a maintained server auth provider.
 */
export async function verifySignedSessionToken(
  _token: string,
): Promise<SessionTokenPayload | null> {
  void _token;
  return null;
}

// ---------------------------------------------------------------------------
// 4. Cookie Serialization Helpers
// ---------------------------------------------------------------------------

export function serializeSessionCookie(token: string, maxAge = DEFAULT_SESSION_MAX_AGE): string {
  const isProduction = process.env.NODE_ENV === "production";
  return `${AUTH_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isProduction ? "; Secure" : ""}`;
}

export function serializeClearSessionCookie(): string {
  const isProduction = process.env.NODE_ENV === "production";
  return `${AUTH_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isProduction ? "; Secure" : ""}`;
}

export function extractSessionTokenFromCookieHeader(cookieHeader?: string | null): string | null {
  if (!cookieHeader) return null;
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${AUTH_COOKIE_NAME}=([^;]+)`));
  try {
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 5. Client Session State
// ---------------------------------------------------------------------------

let cachedClientSession: AuthSessionUser | null = null;

export function readAuthSession(): AuthSessionUser | null {
  if (typeof window === "undefined") return null;
  if (cachedClientSession) return cachedClientSession;

  try {
    const raw = sessionStorage.getItem(AUTH_STORAGE_KEY) || localStorage.getItem(AUTH_STORAGE_KEY);
    if (raw) {
      cachedClientSession = JSON.parse(raw);
      return cachedClientSession;
    }
  } catch {
    // Ignore storage parse error
  }
  return null;
}

export function saveAuthSession(user: AuthSessionUser): void {
  if (typeof window === "undefined") return;
  cachedClientSession = user;
  try {
    sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Storage access fallback
  }
  window.dispatchEvent(new CustomEvent(AUTH_CHANGE_EVENT, { detail: user }));
}

export function clearAuthSession(): void {
  cachedClientSession = null;
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(AUTH_STORAGE_KEY);
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Storage fallback
  }
  window.dispatchEvent(new CustomEvent(AUTH_CHANGE_EVENT, { detail: null }));
}

export async function fetchCurrentSession(): Promise<AuthSessionUser | null> {
  try {
    const res = await fetch("/api/auth", { method: "GET" });
    if (res.ok) {
      const data = await res.json();
      if (data.success && data.user) {
        saveAuthSession(data.user);
        return data.user;
      }
    }
    clearAuthSession();
    return null;
  } catch {
    clearAuthSession();
    return null;
  }
}

export function readRegisteredLocalUsers(): AuthSessionUser[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(AUTH_USERS_REGISTRY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
