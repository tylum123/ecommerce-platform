import {
  KNOWN_TAG_PAGES,
  getCampaignWowData,
  getTagPageData,
  type TagPageData,
} from "@/lib/campaigns-location";
import type { LiveCatalogOverridesState, LiveProductOverride } from "@/lib/live-catalog";

/** Only supported campaign/tag metadata establishes valid routes; an arbitrary slug is not a campaign. */
export function getKnownTagPage(slug: string): TagPageData | null {
  const normalized = slug.endsWith(".html") ? slug : `${slug}.html`;
  if (!Object.hasOwn(KNOWN_TAG_PAGES, normalized)) return null;
  return getTagPageData(normalized);
}

export function isKnownCampaign(slug: string): boolean {
  return new URL(getCampaignWowData().url).pathname === `/campaign/${slug}`;
}

/** Membership is explicit from verified live catalog overrides; never infer it from unrelated rows. */
export function getCampaignProducts(
  catalog: LiveCatalogOverridesState,
  memberSlugs: readonly string[] = [],
): LiveProductOverride[] {
  const hidden = new Set(catalog.deletedSlugs);
  return [...new Set(memberSlugs)].flatMap((slug) => {
    const product = catalog.products[slug];
    return product && !hidden.has(slug) ? [product] : [];
  });
}

/**
 * Selects active, priced promotional product slugs from an authoritative live catalog.
 * Excludes hidden/deleted rows and zero-price placeholders; prefers discounted items when available.
 */
export function selectPromotionalMemberSlugs(
  catalog: LiveCatalogOverridesState,
): string[] {
  if (catalog.source !== "postgres") {
    return [];
  }

  const hidden = new Set(catalog.deletedSlugs);
  const activePriced = Object.values(catalog.products).filter(
    (product) =>
      Boolean(product?.slug) &&
      !hidden.has(product.slug) &&
      typeof product.price === "number" &&
      product.price > 0,
  );

  if (activePriced.length === 0) {
    return [];
  }

  const discounted = activePriced
    .filter(
      (product) =>
        (typeof product.sale === "number" && product.sale > 0) ||
        (typeof product.old === "number" && product.old > product.price),
    )
    .sort((a, b) => (b.sale || 0) - (a.sale || 0));

  const chosen = discounted.length > 0 ? discounted : activePriced;
  return chosen.map((product) => product.slug);
}
