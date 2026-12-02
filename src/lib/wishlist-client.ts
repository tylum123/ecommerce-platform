import { AUTH_CHANGE_EVENT } from "@/lib/auth";
import { fetchSessionCapabilities } from "@/lib/session-capabilities";

export const NARI_WISHLIST_CHANGE_EVENT = "nari-wishlist-change";

export interface WishlistToggleResult {
  ok: boolean;
  saved?: boolean;
  requireLogin?: boolean;
  message?: string;
}

interface WishlistListResponse {
  ok?: boolean;
  slugs?: unknown;
  items?: Array<{ productSlug?: unknown }>;
  error?: string;
}

interface WishlistMutationResponse {
  ok?: boolean;
  message?: string;
  error?: string;
}

let savedSlugs = new Set<string>();
let loaded = false;
let loadingPromise: Promise<ReadonlySet<string>> | null = null;
let authListenerAttached = false;
const listeners = new Set<() => void>();

function notifyWishlistListeners(): void {
  for (const listener of listeners) {
    listener();
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(NARI_WISHLIST_CHANGE_EVENT, {
        detail: { slugs: Array.from(savedSlugs) },
      }),
    );
  }
}

function attachAuthListener(): void {
  if (authListenerAttached || typeof window === "undefined") {
    return;
  }
  authListenerAttached = true;
  window.addEventListener(AUTH_CHANGE_EVENT, () => {
    loaded = false;
    loadingPromise = null;
    if (savedSlugs.size > 0) {
      savedSlugs = new Set<string>();
      notifyWishlistListeners();
    }
    if (listeners.size > 0) {
      void ensureWishlistLoaded(true);
    }
  });
}

function extractSlugsFromResponse(payload: WishlistListResponse | null): Set<string> {
  const next = new Set<string>();
  if (!payload) return next;
  if (Array.isArray(payload.slugs)) {
    for (const value of payload.slugs) {
      if (typeof value === "string" && value.trim()) {
        next.add(value.trim());
      }
    }
    return next;
  }
  if (Array.isArray(payload.items)) {
    for (const item of payload.items) {
      if (item && typeof item.productSlug === "string" && item.productSlug.trim()) {
        next.add(item.productSlug.trim());
      }
    }
  }
  return next;
}

export function getWishlistSlugs(): ReadonlySet<string> {
  return savedSlugs;
}

export function isSlugInWishlist(slug: string): boolean {
  return savedSlugs.has(slug.trim());
}

export function subscribeWishlist(listener: () => void): () => void {
  attachAuthListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function ensureWishlistLoaded(force = false): Promise<ReadonlySet<string>> {
  if (typeof window === "undefined") {
    return savedSlugs;
  }
  attachAuthListener();

  if (loaded && !force) {
    return savedSlugs;
  }
  if (loadingPromise) {
    return loadingPromise;
  }

  const request = (async (): Promise<ReadonlySet<string>> => {
    try {
      const capabilities = await fetchSessionCapabilities();
      if (!capabilities.authenticated) {
        if (savedSlugs.size > 0) {
          savedSlugs = new Set<string>();
          notifyWishlistListeners();
        }
        loaded = true;
        return savedSlugs;
      }

      const response = await fetch("/api/customer/wishlist", {
        method: "GET",
        cache: "no-store",
      });

      if (response.status === 401) {
        if (savedSlugs.size > 0) {
          savedSlugs = new Set<string>();
          notifyWishlistListeners();
        }
        loaded = true;
        return savedSlugs;
      }

      if (response.ok) {
        const data = (await response.json().catch(() => null)) as WishlistListResponse | null;
        savedSlugs = extractSlugsFromResponse(data);
        loaded = true;
        notifyWishlistListeners();
        return savedSlugs;
      }

      loaded = true;
      return savedSlugs;
    } catch {
      return savedSlugs;
    }
  })();

  loadingPromise = request;
  try {
    return await request;
  } finally {
    if (loadingPromise === request) {
      loadingPromise = null;
    }
  }
}

export async function toggleWishlistSlug(slug: string): Promise<WishlistToggleResult> {
  const normalized = slug.trim();
  if (!normalized) {
    return { ok: false, message: "Sản phẩm không hợp lệ." };
  }

  const wasSaved = savedSlugs.has(normalized);
  const nextSaved = !wasSaved;

  // Optimistic update
  const previousSlugs = new Set(savedSlugs);
  const optimistic = new Set(savedSlugs);
  if (nextSaved) {
    optimistic.add(normalized);
  } else {
    optimistic.delete(normalized);
  }
  savedSlugs = optimistic;
  notifyWishlistListeners();

  try {
    const response = nextSaved
      ? await fetch("/api/customer/wishlist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productSlug: normalized }),
        })
      : await fetch(`/api/customer/wishlist?productSlug=${encodeURIComponent(normalized)}`, {
          method: "DELETE",
        });

    if (response.status === 401) {
      savedSlugs = previousSlugs;
      notifyWishlistListeners();
      return {
        ok: false,
        saved: wasSaved,
        requireLogin: true,
        message: "Vui lòng đăng nhập để lưu sản phẩm yêu thích.",
      };
    }

    const data = (await response.json().catch(() => null)) as WishlistMutationResponse | null;
    if (!response.ok || data?.ok === false) {
      savedSlugs = previousSlugs;
      notifyWishlistListeners();
      return {
        ok: false,
        saved: wasSaved,
        message: data?.error || "Không thể cập nhật danh sách yêu thích lúc này.",
      };
    }

    loaded = true;
    return {
      ok: true,
      saved: nextSaved,
      message:
        data?.message ||
        (nextSaved ? "Đã thêm vào danh sách yêu thích." : "Đã xóa khỏi danh sách yêu thích."),
    };
  } catch {
    savedSlugs = previousSlugs;
    notifyWishlistListeners();
    return {
      ok: false,
      saved: wasSaved,
      message: "Không thể kết nối máy chủ. Vui lòng thử lại.",
    };
  }
}
