export interface SessionCapabilities {
  authenticated: boolean;
  catalogAccess: boolean;
  staffPortalAccess: boolean;
  /** Display hint only; never used for authorization. */
  email?: string;
}

export const CLOSED_SESSION_CAPABILITIES: SessionCapabilities = Object.freeze({
  authenticated: false,
  catalogAccess: false,
  staffPortalAccess: false,
});

const SESSION_CACHE_TTL_MS = 60_000;

let cachedCapabilities: SessionCapabilities = CLOSED_SESSION_CAPABILITIES;
let cachedAt = 0;
let cacheEpoch = 0;
let inflightSessionRequest: Promise<SessionCapabilities> | null = null;
const listeners = new Set<() => void>();

function isSameCapabilities(a: SessionCapabilities, b: SessionCapabilities): boolean {
  return (
    a.authenticated === b.authenticated &&
    a.catalogAccess === b.catalogAccess &&
    a.staffPortalAccess === b.staffPortalAccess &&
    a.email === b.email
  );
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getCachedSessionCapabilities(): SessionCapabilities {
  return cachedCapabilities;
}

export function subscribeSessionCapabilities(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function invalidateSessionCapabilitiesCache(): void {
  cacheEpoch += 1;
  cachedAt = 0;
  inflightSessionRequest = null;
  const changed = cachedCapabilities !== CLOSED_SESSION_CAPABILITIES;
  cachedCapabilities = CLOSED_SESSION_CAPABILITIES;
  if (changed) {
    notifyListeners();
  }
}

/** Display hints from the verified session endpoint only; pages/APIs authorize independently. */
export async function fetchSessionCapabilities(force = false): Promise<SessionCapabilities> {
  if (!force && cachedAt > 0 && Date.now() - cachedAt < SESSION_CACHE_TTL_MS) {
    return cachedCapabilities;
  }
  if (!force && inflightSessionRequest) {
    return inflightSessionRequest;
  }
  const requestEpoch = ++cacheEpoch;
  const request = (async () => {
    try {
      const response = await fetch("/api/session", { cache: "no-store" });
      const data: unknown = await response.json();
      let next: SessionCapabilities;
      if (
        !response.ok ||
        !data ||
        typeof data !== "object" ||
        !("ok" in data) ||
        data.ok !== true ||
        !("user" in data) ||
        !data.user ||
        typeof data.user !== "object" ||
        !("id" in data.user) ||
        typeof data.user.id !== "string"
      ) {
        next = CLOSED_SESSION_CAPABILITIES;
      } else {
        const email =
          "email" in data.user && typeof data.user.email === "string"
            ? data.user.email
            : undefined;
        next = Object.freeze({
          authenticated: true,
          catalogAccess: "catalogAccess" in data && data.catalogAccess === true,
          staffPortalAccess: "staffPortalAccess" in data && data.staffPortalAccess === true,
          ...(email !== undefined ? { email } : {}),
        });
      }
      if (requestEpoch === cacheEpoch) {
        const changed = !isSameCapabilities(cachedCapabilities, next);
        if (changed) {
          cachedCapabilities = next;
        }
        cachedAt = Date.now();
        if (changed) {
          notifyListeners();
        }
        return cachedCapabilities;
      }
      return next;
    } catch {
      if (requestEpoch === cacheEpoch) {
        const changed = cachedCapabilities !== CLOSED_SESSION_CAPABILITIES;
        cachedCapabilities = CLOSED_SESSION_CAPABILITIES;
        if (changed) {
          notifyListeners();
        }
      }
      return CLOSED_SESSION_CAPABILITIES;
    }
  })();
  inflightSessionRequest = request;
  try {
    return await request;
  } finally {
    if (inflightSessionRequest === request) {
      inflightSessionRequest = null;
    }
  }
}

export async function logoutProviderSession(): Promise<void> {
  const response = await fetch("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "logout" }),
  });
  const data: unknown = await response.json();
  if (!response.ok || !data || typeof data !== "object" || !("ok" in data) || data.ok !== true) {
    throw new Error("Chưa thể đăng xuất. Vui lòng thử lại.");
  }
  invalidateSessionCapabilitiesCache();
}
