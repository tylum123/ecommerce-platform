import type { LiveCatalogOverridesState } from "@/lib/live-catalog";

const DEFAULT_PROD_CATALOG_CACHE_TTL_MS = 15_000;

let cachedCatalog: { value: LiveCatalogOverridesState; expiresAt: number } | null = null;
let inflightCatalogRead: Promise<LiveCatalogOverridesState> | null = null;

function resolveCatalogCacheTtlMs(): number {
  const raw = process.env.NARI_CATALOG_CACHE_TTL_MS?.trim();
  if (raw !== undefined && raw !== "") {
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(300_000, parsed) : 0;
  }
  return process.env.NODE_ENV === "production" ? DEFAULT_PROD_CATALOG_CACHE_TTL_MS : 0;
}

/** Clear in-isolate storefront catalog cache after admin catalog/banner mutations. */
export function invalidateStorefrontCatalogCache(): void {
  cachedCatalog = null;
  inflightCatalogRead = null;
}

export function catalogBackend(): "postgres" {
  const backend = process.env.NARI_CATALOG_BACKEND;
  if (backend === "postgres") return "postgres";
  if (!backend && process.env.NODE_ENV !== "production") return "postgres";
  throw new Error("CATALOG_BACKEND_REQUIRED");
}

/** Public page props exclude hidden product contents; tombstones still suppress snapshots. */
export async function readStorefrontCatalog(): Promise<LiveCatalogOverridesState> {
  catalogBackend();
  const ttlMs = resolveCatalogCacheTtlMs();
  const now = Date.now();

  if (ttlMs > 0 && cachedCatalog && cachedCatalog.expiresAt > now) {
    return cachedCatalog.value;
  }
  if (ttlMs > 0 && inflightCatalogRead) {
    return inflightCatalogRead;
  }

  const runRead: Promise<LiveCatalogOverridesState> = (async () => {
    try {
      const [{ getPostgresDatabase }, { readPostgresStorefrontCatalog }] = await Promise.all([
        import("@/lib/server/postgres-database"),
        import("@/lib/server/postgres-catalog-repository"),
      ]);
      const data = await readPostgresStorefrontCatalog(getPostgresDatabase());
      if (ttlMs > 0) {
        cachedCatalog = { value: data, expiresAt: Date.now() + ttlMs };
      }
      return data;
    } catch {
      // Public entries must never expose connection strings or raw driver errors.
      throw new Error("CATALOG_POSTGRES_UNAVAILABLE");
    }
  })();

  if (ttlMs > 0) {
    inflightCatalogRead = runRead;
    void runRead.finally(() => {
      if (inflightCatalogRead === runRead) {
        inflightCatalogRead = null;
      }
    });
  }
  return runRead;
}
