import type { MetadataRoute } from "next";
import { categories, getAllCatalogProducts } from "@/lib/catalog";
import { getSupportTopics } from "@/lib/support-stores";
import { readStorefrontCatalog } from "@/lib/server/live-catalog-store";

export const dynamic = "force-dynamic";

const BASE_URL = "https://narihome.io.vn";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const liveCatalog = await readStorefrontCatalog();
  const currentDate = new Date().toISOString();

  // 1. Core Storefront Pages (Pure E-Commerce)
  const coreRoutes: MetadataRoute.Sitemap = [
    {
      url: `${BASE_URL}/`,
      lastModified: currentDate,
      changeFrequency: "daily",
      priority: 1.0,
    },
    {
      url: `${BASE_URL}/deals-dang-dien-ra.html`,
      lastModified: currentDate,
      changeFrequency: "hourly",
      priority: 0.9,
    },
    {
      url: `${BASE_URL}/san-pham-ban-chay.html`,
      lastModified: currentDate,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${BASE_URL}/hang-moi-ve.html`,
      lastModified: currentDate,
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${BASE_URL}/campaign/wow`,
      lastModified: currentDate,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${BASE_URL}/thuong-hieu`,
      lastModified: currentDate,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${BASE_URL}/cam-nang.html`,
      lastModified: currentDate,
      changeFrequency: "daily",
      priority: 0.7,
    },
    {
      url: `${BASE_URL}/he-thong-cua-hang`,
      lastModified: currentDate,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${BASE_URL}/ho-tro`,
      lastModified: currentDate,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${BASE_URL}/bao-hanh`,
      lastModified: currentDate,
      changeFrequency: "monthly",
      priority: 0.7,
    },
  ];

  // 2. Categories (strictly from live PostgreSQL references when active)
  const categorySlugs: string[] =
    liveCatalog.source === "postgres"
      ? (liveCatalog.references?.categories ?? [])
          .map((cat) => cat.slug)
          .filter(Boolean)
      : categories.map(([, slug]) => slug);
  const categoryRoutes: MetadataRoute.Sitemap = Array.from(new Set(categorySlugs)).map((slug) => ({
    url: `${BASE_URL}/danh-muc/${slug}`,
    lastModified: currentDate,
    changeFrequency: "daily",
    priority: 0.8,
  }));

  // 2b. Brands (from live PostgreSQL references when active)
  const brandRoutes: MetadataRoute.Sitemap =
    liveCatalog.source === "postgres"
      ? Array.from(
          new Set(
            (liveCatalog.references?.brands ?? [])
              .map((brand) => brand.slug)
              .filter(Boolean),
          ),
        ).map((slug) => ({
          url: `${BASE_URL}/thuong-hieu/${slug}`,
          lastModified: currentDate,
          changeFrequency: "weekly",
          priority: 0.7,
        }))
      : [];

  // 3. All Catalog Products
  const seenProductSlugs = new Set<string>();
  const productRoutes: MetadataRoute.Sitemap = [];
  for (const product of getAllCatalogProducts(liveCatalog)) {
    if (product.slug && !seenProductSlugs.has(product.slug)) {
      seenProductSlugs.add(product.slug);
      productRoutes.push({
        url: `${BASE_URL}/san-pham/${product.slug}`,
        lastModified: currentDate,
        changeFrequency: "daily",
        priority: 0.7,
      });
    }
  }

  // 4. All Support Topics
  const seenTopicSlugs = new Set<string>();
  const supportRoutes: MetadataRoute.Sitemap = [];
  for (const topic of getSupportTopics()) {
    if (topic.slug && !seenTopicSlugs.has(topic.slug)) {
      seenTopicSlugs.add(topic.slug);
      supportRoutes.push({
        url: `${BASE_URL}/ho-tro/${topic.slug}`,
        lastModified: currentDate,
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
  }

  return [
    ...coreRoutes,
    ...categoryRoutes,
    ...brandRoutes,
    ...productRoutes,
    ...supportRoutes,
  ];
}
