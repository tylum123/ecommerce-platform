export type CartItem = {
  slug: string;
  quantity: number;
  variantSku?: string;
  variantLabel?: string;
};

export const FREE_SHIPPING_THRESHOLD = 90000;
export const NARI_CART_TOAST_EVENT = "nari-cart-toast";
export const NARI_CART_DRAWER_OPEN_EVENT = "nari-open-cart-drawer";

export interface CartToastDetail {
  slug: string;
  quantity: number;
  name?: string;
  variantSku?: string;
  variantLabel?: string;
}

const key = "nari-cart";
let cartSyncTimer: ReturnType<typeof setTimeout> | null = null;
let cartServerSyncEnabled = false;
let lastSyncedSessionKey: string | null = null;

export function setCartServerSyncEnabled(enabled: boolean): void {
  cartServerSyncEnabled = enabled;
  if (!enabled) {
    lastSyncedSessionKey = null;
  }
}

export function cartItemKey(item: Pick<CartItem, "slug" | "variantSku">): string {
  return item.variantSku ? `${item.slug}::${item.variantSku}` : item.slug;
}

export function parseCartItemKey(rawKey: string): { slug: string; variantSku?: string } {
  const sep = rawKey.indexOf("::");
  if (sep > 0) {
    const slug = rawKey.slice(0, sep).trim();
    const variantSku = rawKey.slice(sep + 2).trim();
    return variantSku ? { slug, variantSku } : { slug };
  }
  return { slug: rawKey.trim() };
}

/** Read normalized cart items from browser storage cleanly across SSR and client. */
export function readCart(): CartItem[] {
  if (typeof window === "undefined") return [];
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value)
      ? value
          .filter(
            (item): item is CartItem =>
              typeof item?.slug === "string" && Number.isInteger(item.quantity) && item.quantity > 0,
          )
          .map((item) => ({
            slug: item.slug,
            quantity: item.quantity,
            ...(typeof item.variantSku === "string" && item.variantSku.trim()
              ? { variantSku: item.variantSku.trim() }
              : {}),
            ...(typeof item.variantLabel === "string" && item.variantLabel.trim()
              ? { variantLabel: item.variantLabel.trim() }
              : {}),
          }))
      : [];
  } catch {
    return [];
  }
}

function scheduleServerCartPush(items: CartItem[]): void {
  if (!cartServerSyncEnabled || typeof window === "undefined") return;
  if (cartSyncTimer) clearTimeout(cartSyncTimer);
  cartSyncTimer = setTimeout(() => {
    cartSyncTimer = null;
    const payloadItems = items.map((item) => ({
      productSlug: cartItemKey(item),
      quantity: Math.min(99, Math.max(1, item.quantity)),
    }));
    void fetch("/api/customer/cart", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: payloadItems, mode: "replace" }),
    }).catch(() => {});
  }, 450);
}

/** Persist cart items and notify storefront listeners. */
export function saveCart(items: CartItem[], options?: { skipServerSync?: boolean }) {
  if (typeof window === "undefined") return;
  localStorage.setItem(key, JSON.stringify(items));
  window.dispatchEvent(new Event("demo-cart-change"));
  if (!options?.skipServerSync) {
    scheduleServerCartPush(items);
  }
}

/** Merge local browser cart with server-persisted customer cart once per login session. */
export async function syncCartWithServerOnLogin(sessionKey = "authenticated"): Promise<CartItem[]> {
  if (typeof window === "undefined") return [];
  const localItems = readCart();
  if (lastSyncedSessionKey === sessionKey) {
    setCartServerSyncEnabled(true);
    return localItems;
  }
  lastSyncedSessionKey = sessionKey;
  try {
    const res = await fetch("/api/customer/cart", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "merge",
        items: localItems.map((item) => ({
          productSlug: cartItemKey(item),
          quantity: Math.min(99, Math.max(1, item.quantity)),
        })),
      }),
    });
    if (!res.ok) {
      lastSyncedSessionKey = null;
      return localItems;
    }
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      items?: Array<{ productSlug?: string; quantity?: number }>;
    } | null;
    if (!data?.ok || !Array.isArray(data.items)) {
      lastSyncedSessionKey = null;
      return localItems;
    }

    // Preserve local variant labels while preserving every distinct (slug, variantSku) row from server.
    const labelByKey = new Map<string, string>();
    for (const local of localItems) {
      if (local.variantLabel) {
        labelByKey.set(cartItemKey(local), local.variantLabel);
      }
    }
    const merged: CartItem[] = data.items
      .filter(
        (row): row is { productSlug: string; quantity: number } =>
          typeof row.productSlug === "string" &&
          row.productSlug.length > 0 &&
          typeof row.quantity === "number" &&
          Number.isInteger(row.quantity) &&
          row.quantity > 0,
      )
      .map((row) => {
        const parsed = parseCartItemKey(row.productSlug);
        const variantLabel = labelByKey.get(row.productSlug);
        return {
          slug: parsed.slug,
          quantity: row.quantity,
          ...(parsed.variantSku ? { variantSku: parsed.variantSku } : {}),
          ...(variantLabel ? { variantLabel } : {}),
        };
      });
    setCartServerSyncEnabled(true);
    saveCart(merged, { skipServerSync: true });
    return merged;
  } catch {
    lastSyncedSessionKey = null;
    return localItems;
  }
}

/** Increment or insert an item into the cart and trigger the slide-over toast notification. */
export function addToCart(
  slug: string,
  quantity = 1,
  meta?: { name?: string; variantSku?: string; variantLabel?: string },
) {
  const safeQuantity = Number.isInteger(quantity) && quantity > 0 ? quantity : 1;
  const variantSku = meta?.variantSku?.trim() || undefined;
  const variantLabel = meta?.variantLabel?.trim() || undefined;
  const items = readCart();
  const found = items.find(
    (item) => item.slug === slug && (item.variantSku || undefined) === variantSku,
  );
  if (found) found.quantity += safeQuantity;
  else {
    items.push({
      slug,
      quantity: safeQuantity,
      ...(variantSku ? { variantSku } : {}),
      ...(variantLabel ? { variantLabel } : {}),
    });
  }
  saveCart(items);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<CartToastDetail>(NARI_CART_TOAST_EVENT, {
        detail: {
          slug,
          quantity: safeQuantity,
          name: variantLabel && meta?.name ? `${meta.name} (${variantLabel})` : meta?.name,
          variantSku,
          variantLabel,
        },
      }),
    );
  }
}
