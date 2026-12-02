import { getStaticCatalogOverrides, type LiveCatalogOverridesState } from "@/lib/live-catalog";
import { categories, getAllCatalogProducts, type Product } from "@/lib/catalog";
import { getSubcategoriesForCategory } from "@/lib/category-facets";
import { matchesVietnameseSearch, normalizeVietnameseSearch } from "@/lib/text-search";

const NON_BEAUTY_FALLBACK_SLUGS = new Set([
  "thoi-trang-c2351.html",
  "thoi-trang-nam-c2359.html",
  "thoi-trang-nu-c2355.html",
  "thoi-trang-tre-em-c2363.html",
  "gia-dung-doi-song-c2440.html",
  "phu-kien-dien-thoai-c2474.html",
  "cap-sac-c2693.html",
  "thiet-bi-am-thanh-c2930.html",
  "ve-sinh-nha-cua-c2462.html",
  "balo-tui-xach-c2749.html",
  "san-pham-cho-be-c2497.html",
]);

const beautyFallbackCategories = categories.filter(([, slug]) => !NON_BEAUTY_FALLBACK_SLUGS.has(slug));

/**
 * Data-Driven Interactive UI & Navigation Service for Nari Home.
 * Mega menu and search autocomplete derive dynamically from live catalog references and products.
 */

export interface TopKeywordItem {
  label: string;
  href: string;
}

export interface PromoPillItem {
  label: string;
  href: string;
}

export interface SuggestedCategoryCard {
  label: string;
  href: string;
  img: string;
  imgAlt: string;
}

export interface SuggestedBrandCard {
  name: string;
  href: string;
  logo: string;
}

export interface MegaMenuSubGroup {
  title: string;
  href: string;
  items: Array<{ label: string; href: string }>;
}

export interface MegaMenuCategoryItem {
  name: string;
  slug: string;
  href: string;
  groups: MegaMenuSubGroup[];
  featuredBrands: SuggestedBrandCard[];
}

export interface BrandBannerLogo {
  name: string;
  src: string;
  href: string;
}

export interface ShippingPolicyItem {
  badge: string;
  title: string;
  subtitle: string;
}

export interface SkinVariantSwatch {
  id: string;
  label: string;
  thumb: string;
}

export interface ProductGiftBill {
  brand: string;
  minBill: number;
  giftName: string;
  badgeText: string;
  fullText: string;
}

export interface BranchStockItem {
  branchId: string;
  branchName: string;
  quantity: number;
  inStock: boolean;
}

export interface ProductBranchStockSummary {
  sku: string;
  productSlug: string;
  productName: string;
  totalStock: number;
  availableStock: number;
  warehouseStatus: "in_stock" | "low_stock" | "out_of_stock";
  inStock: boolean;
  nowFree2HAvailable: boolean;
  branchesWithStockCount: number;
  branches: BranchStockItem[];
  stockBadgeText: string;
}

export interface InteractiveUiDataset {
  scrapedAt: string;
  source: string;
  topBanner: {
    alt: string;
    src: string;
    href: string;
  };
  searchPopup: {
    topBarKeywords: TopKeywordItem[];
    promoPills: PromoPillItem[];
    suggestedCategories: SuggestedCategoryCard[];
    suggestedBrands: SuggestedBrandCard[];
  };
  megaMenu: MegaMenuCategoryItem[];
  categoryPageUi: {
    brandBannerLogos: BrandBannerLogo[];
    sidebarCategoryTree: TopKeywordItem[];
    sortTabs: string[];
    pageSizeOptions: string[];
  };
  dealsPageUi: {
    categoryPills: string[];
  };
  productDetailPageUi: {
    ministryBadgePrefix: string;
    defaultMinistryCode: string;
    shippingPolicies: ShippingPolicyItem[];
    capacityOptions: string[];
    skinVariantSwatches: SkinVariantSwatch[];
    sectionAnchors: string[];
  };
  giftBills: ProductGiftBill[];
  giftBillsByBrand: Record<string, ProductGiftBill>;
}

export const BRAND_GIFT_BILLS: ProductGiftBill[] = [];

export function computeProductEnglishSubtitle(product: {
  name: string;
  brand: string;
  englishName?: string;
  description?: string;
}): string | null {
  return product.englishName?.trim() || null;
}

export function computeGiftBillPromo(product: {
  brand: string;
  price: number;
  name: string;
}): ProductGiftBill | null {
  const brandLower = product.brand.toLowerCase();
  const matched = BRAND_GIFT_BILLS.find((b) => b.brand.toLowerCase() === brandLower);
  return matched ?? null;
}

function buildBrandSlug(nameOrSlug: string): string {
  const clean = nameOrSlug
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\.html$/i, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${clean || "brand"}.html`;
}

function extractSuggestedBrands(liveCatalog: LiveCatalogOverridesState): SuggestedBrandCard[] {
  const brandRefs = liveCatalog.references?.brands || [];
  if (brandRefs.length > 0) {
    return brandRefs.slice(0, 24).map((b) => ({
      name: b.label,
      href: `/thuong-hieu/${b.slug}`,
      logo: "",
    }));
  }

  const deleted = new Set(liveCatalog.deletedSlugs);
  const seen = new Set<string>();
  const derived: SuggestedBrandCard[] = [];
  for (const prod of Object.values(liveCatalog.products)) {
    if (!prod.slug || deleted.has(prod.slug) || !prod.brand) continue;
    const key = prod.brand.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    derived.push({
      name: prod.brand,
      href: `/thuong-hieu/${buildBrandSlug(prod.brand)}`,
      logo: "",
    });
    if (derived.length >= 24) break;
  }
  return derived;
}

function buildMegaMenuTree(
  defaultBrands: SuggestedBrandCard[],
  liveCatalog: LiveCatalogOverridesState
): MegaMenuCategoryItem[] {
  const isPostgres = liveCatalog.source === "postgres";
  const refCats = liveCatalog.references?.categories || [];

  const pickFeaturedBrands = (idx: number): SuggestedBrandCard[] => {
    if (defaultBrands.length <= 6) return defaultBrands;
    const offset = idx % defaultBrands.length;
    const rotated = [
      ...defaultBrands.slice(offset),
      ...defaultBrands.slice(0, offset),
    ];
    return rotated.slice(0, 6);
  };

  if (refCats.length > 0) {
    const roots = refCats.filter((c) => !c.parentId).slice(0, 16);
    const effectiveRoots = roots.length > 0 ? roots : refCats.slice(0, 16);

    return effectiveRoots.map((root, idx) => {
      const children = refCats.filter((c) => c.parentId === root.id);
      const group1Items = children.slice(0, 5).map((child) => ({
        label: child.label,
        href: `/danh-muc/${child.slug}`,
      }));
      const group2Items = children.slice(5, 10).map((child) => ({
        label: child.label,
        href: `/danh-muc/${child.slug}`,
      }));

      return {
        name: root.label,
        slug: root.slug,
        href: `/danh-muc/${root.slug}`,
        groups: [
          {
            title: `Danh mục ${root.label}`,
            href: `/danh-muc/${root.slug}`,
            items: group1Items.length > 0 ? group1Items : [{ label: root.label, href: `/danh-muc/${root.slug}` }],
          },
          {
            title: "Chăm sóc chuyên sâu & Xu hướng",
            href: `/danh-muc/${root.slug}`,
            items:
              group2Items.length > 0
                ? group2Items
                : [
                    { label: "Sản Phẩm Bán Chạy Nhất", href: "/san-pham-ban-chay.html" },
                    { label: "Hàng Mới Về Chính Hãng", href: "/hang-moi-ve.html" },
                    { label: "Flash Deal Giảm Sâu", href: "/deals-dang-dien-ra.html" },
                    { label: "Thương Hiệu Chính Hãng", href: "/thuong-hieu" },
                  ],
          },
          {
            title: "Tiện ích & Hỗ trợ Nari Home",
            href: "/ho-tro",
            items: [
              { label: "Giao Nhanh Miễn Phí 2H (NariNow)", href: "/ho-tro/giao-nhanh-2h" },
              { label: "Hệ Thống Cửa Hàng Toàn Quốc", href: "/he-thong-cua-hang" },
              { label: "Cẩm Nang Làm Đẹp", href: "/cam-nang.html" },
              { label: "Tra Cứu Đơn Hàng", href: "/tra-cuu-don-hang" },
            ],
          },
        ],
        featuredBrands: pickFeaturedBrands(idx),
      };
    });
  }

  if (isPostgres) {
    return [];
  }

  const rootCategories = beautyFallbackCategories.slice(0, 16);
  return rootCategories.map(([catName, catSlug], idx) => {
    const subcats = getSubcategoriesForCategory(catSlug);
    const group1Items = subcats.slice(0, 5).map(([childName, childSlug]) => ({
      label: childName,
      href: `/danh-muc/${childSlug}`,
    }));
    const group2Items = subcats.slice(5, 10).map(([childName, childSlug]) => ({
      label: childName,
      href: `/danh-muc/${childSlug}`,
    }));

    const fallbackItems = beautyFallbackCategories
      .slice((idx * 3) % beautyFallbackCategories.length, ((idx * 3) % beautyFallbackCategories.length) + 6)
      .map(([n, s]) => ({ label: n, href: `/danh-muc/${s}` }));

    const groups: MegaMenuSubGroup[] = [
      {
        title: `Danh mục ${catName}`,
        href: `/danh-muc/${catSlug}`,
        items: group1Items.length > 0 ? group1Items : fallbackItems.slice(0, 4),
      },
      {
        title: "Chăm sóc chuyên sâu & Xu hướng",
        href: `/danh-muc/${catSlug}`,
        items:
          group2Items.length > 0
            ? group2Items
            : [
                { label: "Sản Phẩm Bán Chạy Nhất", href: "/san-pham-ban-chay.html" },
                { label: "Hàng Mới Về Chính Hãng", href: "/hang-moi-ve.html" },
                { label: "Flash Deal Giảm Sâu", href: "/deals-dang-dien-ra.html" },
                { label: "Dược Mỹ Phẩm Cao Cấp", href: "/danh-muc/my-pham-high-end-c1907.html" },
              ],
      },
      {
        title: "Tiện ích & Hỗ trợ Nari Home",
        href: "/ho-tro",
        items: [
          { label: "Giao Nhanh Miễn Phí 2H (NariNow)", href: "/ho-tro/giao-nhanh-2h" },
          { label: "Hệ Thống Cửa Hàng Toàn Quốc", href: "/he-thong-cua-hang" },
          { label: "Cẩm Nang Làm Đẹp", href: "/cam-nang.html" },
          { label: "Tra Cứu Đơn Hàng", href: "/tra-cuu-don-hang" },
        ],
      },
    ];

    return {
      name: catName,
      slug: catSlug,
      href: `/danh-muc/${catSlug}`,
      groups,
      featuredBrands: pickFeaturedBrands(idx),
    };
  });
}

export function getInteractiveUiData(
  liveCatalog: LiveCatalogOverridesState = getStaticCatalogOverrides()
): InteractiveUiDataset {
  const isPostgres = liveCatalog.source === "postgres";
  const suggestedBrands = extractSuggestedBrands(liveCatalog);
  const refCats = liveCatalog.references?.categories || [];

  const promoPills: PromoPillItem[] = [
    { label: "Flash Deals", href: "/deals-dang-dien-ra.html" },
    { label: "Bán Chạy Nhất", href: "/san-pham-ban-chay.html" },
    { label: "Hàng Mới Về", href: "/hang-moi-ve.html" },
  ];

  const topBarKeywords: TopKeywordItem[] =
    refCats.length > 0
      ? refCats.slice(0, 6).map((c) => ({ label: c.label, href: `/danh-muc/${c.slug}` }))
      : isPostgres
        ? []
        : beautyFallbackCategories.slice(0, 6).map(([label, slug]) => ({ label, href: `/danh-muc/${slug}` }));

  const suggestedCategories: SuggestedCategoryCard[] =
    refCats.length > 0
      ? refCats.slice(0, 8).map((c) => ({
          label: c.label,
          href: `/danh-muc/${c.slug}`,
          img: "",
          imgAlt: c.label,
        }))
      : isPostgres
        ? []
        : beautyFallbackCategories.slice(0, 8).map(([label, slug]) => ({
            label,
            href: `/danh-muc/${slug}`,
            img: "",
            imgAlt: label,
          }));

  const sidebarCategoryTree: TopKeywordItem[] =
    refCats.length > 0
      ? refCats.slice(0, 12).map((c) => ({ label: c.label, href: `/danh-muc/${c.slug}` }))
      : isPostgres
        ? []
        : beautyFallbackCategories.slice(0, 12).map(([label, slug]) => ({ label, href: `/danh-muc/${slug}` }));

  const firstBanner = liveCatalog.banners?.heroSlides?.[0];

  const shippingPolicies: ShippingPolicyItem[] = [
    {
      badge: "NariNow 2H",
      title: "Giao Nhanh Miễn Phí 2H.",
      subtitle: "Trễ tặng 100K",
    },
    {
      badge: "Hàng Chính Hãng 100%",
      title: "Nari Home đền bù 200%",
      subtitle: "cam kết 100% chính hãng nếu phát hiện hàng giả",
    },
    {
      badge: "Freeship Toàn Quốc",
      title: "Giao Hàng Miễn Phí",
      subtitle: "(từ 90K tại nội thành, toàn Quốc từ 249K)",
    },
    {
      badge: "Đổi Trả 30 Ngày",
      title: "Đổi trả",
      subtitle: "trong 30 ngày",
    },
  ];

  const giftBillsByBrand: Record<string, ProductGiftBill> = {};
  for (const g of BRAND_GIFT_BILLS) {
    giftBillsByBrand[g.brand.toLowerCase()] = g;
  }

  return {
    scrapedAt: liveCatalog.updatedAt || "",
    source: "https://narihome.io.vn/",
    topBanner: {
      alt: firstBanner?.alt || "Nari Home — Mỹ phẩm chính hãng 100%",
      src: firstBanner?.src || "/nari-home-banner.jpg",
      href: firstBanner?.href || "/campaign/wow",
    },
    searchPopup: {
      topBarKeywords,
      promoPills,
      suggestedCategories,
      suggestedBrands,
    },
    megaMenu: buildMegaMenuTree(suggestedBrands, liveCatalog),
    categoryPageUi: {
      brandBannerLogos: [],
      sidebarCategoryTree,
      sortTabs: ["Mới nhất", "Bán chạy", "Giá thấp đến cao", "Giá cao đến thấp"],
      pageSizeOptions: ["Hiển thị 40", "Hiển thị 60", "Hiển thị 80"],
    },
    dealsPageUi: {
      categoryPills:
        refCats.length > 0
          ? ["Tất cả", ...refCats.slice(0, 8).map((c) => c.label)]
          : isPostgres
            ? ["Tất cả"]
            : ["Tất cả", ...beautyFallbackCategories.slice(0, 8).map(([name]) => name)],
    },
    productDetailPageUi: {
      ministryBadgePrefix: "Số công bố với Bộ Y Tế",
      defaultMinistryCode: "278237/25/CBMP-QLD",
      shippingPolicies,
      capacityOptions: ["100ml", "250ml", "500ml"],
      skinVariantSwatches: [],
      sectionAnchors: [
        "Thông tin sản phẩm",
        "Thông số sản phẩm",
        "Thành phần sản phẩm",
        "Cách dùng",
        "Đánh giá",
        "Hỏi đáp",
      ],
    },
    giftBills: BRAND_GIFT_BILLS,
    giftBillsByBrand,
  };
}

export function searchCatalogLive(
  query: string,
  limit = 6,
  liveCatalog?: LiveCatalogOverridesState
): {
  products: Product[];
  matchedBrands: Array<{ name: string; href: string }>;
} {
  const normalizedQuery = normalizeVietnameseSearch(query);
  if (!normalizedQuery) {
    return { products: [], matchedBrands: [] };
  }

  const all = getAllCatalogProducts(liveCatalog);
  const matched = all.filter((p) =>
    matchesVietnameseSearch(
      `${p.name} ${p.englishName || ""} ${p.brand} ${p.slug}`,
      normalizedQuery,
    ),
  );

  const refBrands = (liveCatalog?.references?.brands || [])
    .filter((b) => matchesVietnameseSearch(b.label, normalizedQuery))
    .map((b) => ({
      name: b.label,
      href: `/thuong-hieu/${b.slug}`,
    }));

  const brandNamesFromProducts = Array.from(new Set(matched.map((p) => p.brand))).map((name) => ({
    name,
    href: `/thuong-hieu/${buildBrandSlug(name)}`,
  }));

  const mergedBrandsMap = new Map<string, { name: string; href: string }>();
  for (const b of [...refBrands, ...brandNamesFromProducts]) {
    const key = normalizeVietnameseSearch(b.name);
    if (!mergedBrandsMap.has(key)) mergedBrandsMap.set(key, b);
  }

  return {
    products: matched.slice(0, limit),
    matchedBrands: Array.from(mergedBrandsMap.values()).slice(0, 5),
  };
}
