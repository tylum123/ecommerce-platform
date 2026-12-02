/* eslint-disable @typescript-eslint/no-require-imports -- Wave P6 live flow hardening & BA closure tests */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function readSource(relativePath) {
  return fs.readFileSync(path.resolve(__dirname, "..", relativePath), "utf8");
}

function loadTs(relativePath, stubs = {}, options = {}) {
  const filename = path.resolve(__dirname, "..", relativePath);
  const mod = { exports: {} };
  const localRequire = require("node:module").createRequire(filename);
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  const fallbackProxy = new Proxy(
    function DummyExport() {
      return null;
    },
    {
      get: (_target, prop) => {
        if (prop === "__esModule") return true;
        return fallbackProxy;
      },
    },
  );

  const requireModule = (id) => {
    if (id === "server-only") return {};
    if (Object.hasOwn(stubs, id)) return stubs[id];
    if (id.startsWith("@/")) {
      const base = path.resolve(__dirname, "..", "src", id.slice(2));
      const resolved = fs.existsSync(`${base}.ts`)
        ? `src/${id.slice(2)}.ts`
        : fs.existsSync(`${base}.tsx`)
          ? `src/${id.slice(2)}.tsx`
          : null;
      if (resolved) {
        return loadTs(resolved, stubs, options);
      }
      if (options.stubUnknown) return fallbackProxy;
    }
    if (options.stubUnknown) {
      try {
        return localRequire(id);
      } catch {
        return fallbackProxy;
      }
    }
    return localRequire(id);
  };

  new Function("module", "exports", "require", output)(mod, mod.exports, requireModule);
  return mod.exports;
}

test("Google OAuth button is gated by NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED in login form and account dialog", () => {
  const loginForm = readSource("src/components/sites/nari/supabase-login-form.tsx");
  const accountDialog = readSource("src/components/sites/nari/account-dialog.tsx");

  assert.match(loginForm, /NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED/);
  assert.match(accountDialog, /NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED/);
});

test("Header and Footer disable eager RSC prefetch burst on navigation links", () => {
  const header = readSource("src/components/sites/nari/header.tsx");
  const footer = readSource("src/components/sites/nari/footer.tsx");

  const headerPrefetchFalseCount = (header.match(/prefetch=\{false\}/g) || []).length;
  const footerPrefetchFalseCount = (footer.match(/prefetch=\{false\}/g) || []).length;

  assert.ok(headerPrefetchFalseCount >= 10, `Expected >= 10 prefetch={false} in header.tsx, got ${headerPrefetchFalseCount}`);
  assert.ok(footerPrefetchFalseCount >= 15, `Expected >= 15 prefetch={false} in footer.tsx, got ${footerPrefetchFalseCount}`);
});

test("evaluateNariNowEligibility enforces branch province geo-fencing and district rules", () => {
  const shippingPolicy = loadTs("src/lib/shipping-policy.ts");
  assert.equal(typeof shippingPolicy.evaluateNariNowEligibility, "function");

  const hcmOnlyBranches = [
    {
      id: "branch-hcm-q1",
      name: "Nari Home Flagship — Quận 1",
      city: "TP. Hồ Chí Minh",
      district: "Quận 1",
      supportsNowfree2h: true,
    },
  ];

  // Hà Nội must NOT be eligible when only TP.HCM branch exists
  const hanoiResult = shippingPolicy.evaluateNariNowEligibility({
    province: "Hà Nội",
    district: "Quận Hoàn Kiếm",
    manualAddressMode: false,
    branches: hcmOnlyBranches,
    isDistrictEligible: true,
  });
  assert.equal(hanoiResult.eligible, false);
  assert.equal(hanoiResult.reason, "no-branch-in-province");

  // TP.HCM + Quận 1 IS eligible
  const hcmQ1Result = shippingPolicy.evaluateNariNowEligibility({
    province: "Hồ Chí Minh",
    district: "Quận 1",
    manualAddressMode: false,
    branches: hcmOnlyBranches,
    isDistrictEligible: true,
  });
  assert.equal(hcmQ1Result.eligible, true);

  // TP.HCM + Huyện Bình Chánh (non-2H district) is NOT eligible
  const hcmOutskirts = shippingPolicy.evaluateNariNowEligibility({
    province: "Hồ Chí Minh",
    district: "Huyện Bình Chánh",
    manualAddressMode: false,
    branches: hcmOnlyBranches,
    isDistrictEligible: false,
  });
  assert.equal(hcmOutskirts.eligible, false);
  assert.equal(hcmOutskirts.reason, "district-not-supported");

  // Manual address mode defaults to standard-only
  const manualResult = shippingPolicy.evaluateNariNowEligibility({
    province: "",
    district: "",
    manualAddressMode: true,
    branches: hcmOnlyBranches,
    isDistrictEligible: false,
  });
  assert.equal(manualResult.eligible, false);
  assert.equal(manualResult.reason, "manual-address");
});

test("CheckoutView enforces NariNow geo-fencing, optional guest email, and Vietnamese inline validation", () => {
  const checkout = readSource("src/components/sites/nari/checkout-view.tsx");

  assert.match(checkout, /evaluateNariNowEligibility/);
  assert.match(checkout, /recipientEmail/);
  assert.match(checkout, /noValidate/);
  assert.match(checkout, /disabled=\{!isNariNowAvailable\}/);
  assert.match(checkout, /fieldErrors/);
});

test("sitemap.ts emits only PostgreSQL categories and brands when liveCatalog source is postgres", async () => {
  const pgCatalog = {
    source: "postgres",
    products: {
      "tinh-chat-ha-b5.html": {
        slug: "tinh-chat-ha-b5.html",
        name: "Serum HA B5",
        brand: "Nari Botanicals",
        category: "cham-soc-da-mat-c4.html",
        price: 390000,
        old: 490000,
        sale: 20,
      },
    },
    deletedSlugs: [],
    banners: { heroSlides: [], sideBanners: [] },
    references: {
      categories: [
        { id: "cat-1", label: "Chăm Sóc Da Mặt", slug: "cham-soc-da-mat-c4.html" },
        { id: "cat-2", label: "Sữa Rửa Mặt", slug: "sua-rua-mat-c19.html" },
      ],
      brands: [
        { id: "br-1", label: "Nari Botanicals", slug: "nari-botanicals.html" },
        { id: "br-2", label: "Nari Lab", slug: "nari-lab.html" },
      ],
    },
    updatedAt: "2026-12-02T00:00:00.000Z",
  };

  const sitemapMod = loadTs(
    "src/app/sitemap.ts",
    {
      "@/lib/server/live-catalog-store": {
        readStorefrontCatalog: async () => pgCatalog,
      },
    },
    { stubUnknown: true },
  );

  const entries = await sitemapMod.default();
  const urls = entries.map((entry) => entry.url);

  assert.ok(urls.includes("https://narihome.io.vn/danh-muc/cham-soc-da-mat-c4.html"));
  assert.ok(urls.includes("https://narihome.io.vn/danh-muc/sua-rua-mat-c19.html"));
  assert.ok(urls.includes("https://narihome.io.vn/thuong-hieu/nari-botanicals.html"));
  assert.ok(urls.includes("https://narihome.io.vn/thuong-hieu/nari-lab.html"));
  assert.ok(!urls.includes("https://narihome.io.vn/danh-muc/thoi-trang-c2351.html"));
  assert.ok(!urls.includes("https://narihome.io.vn/danh-muc/cap-sac-c2693.html"));
});

test("Page metadata titles do not duplicate '| Nari Home' suffix", () => {
  const pages = [
    "src/app/campaign/wow/page.tsx",
    "src/app/he-thong-cua-hang/page.tsx",
    "src/app/ho-tro/page.tsx",
    "src/app/ho-tro/[slug]/page.tsx",
    "src/app/bao-hanh/page.tsx",
  ];
  for (const file of pages) {
    const src = readSource(file);
    const titleMatches = src.match(/\btitle\s*:\s*["`][^"`]*\|\s*Nari Home["`]/g) || [];
    // Allow openGraph.title to include "| Nari Home", but top-level metadata title must not
    const cleaned = src.replace(/openGraph\s*:\s*\{[\s\S]*?\}/g, "");
    const topLevelDuplicates = cleaned.match(/\btitle\s*:\s*["`][^"`]*\|\s*Nari Home["`]/g) || [];
    assert.equal(
      topLevelDuplicates.length,
      0,
      `${file} has duplicate '| Nari Home' in metadata title: ${topLevelDuplicates.join(", ")} (total matches: ${titleMatches.length})`,
    );
  }
});

test("Storefront ProductCard and PDP integrate WishlistButton backed by /api/customer/wishlist", () => {
  assert.ok(
    fs.existsSync(path.resolve(__dirname, "..", "src/lib/wishlist-client.ts")),
    "Missing src/lib/wishlist-client.ts",
  );
  assert.ok(
    fs.existsSync(path.resolve(__dirname, "..", "src/components/sites/nari/wishlist-button.tsx")),
    "Missing src/components/sites/nari/wishlist-button.tsx",
  );

  const wishlistClient = readSource("src/lib/wishlist-client.ts");
  assert.match(wishlistClient, /\/api\/customer\/wishlist/);

  const productCard = readSource("src/components/sites/nari/product-card.tsx");
  const catalogView = readSource("src/components/sites/nari/catalog-view.tsx");

  assert.match(productCard, /WishlistButton/);
  assert.match(catalogView, /WishlistButton/);
});

test("CampaignWowView avoids hardcoded fake flash slots and self-referencing links", () => {
  const campaignView = readSource("src/components/sites/nari/campaign-wow-view.tsx");
  assert.doesNotMatch(campaignView, /https:\/\/narihome\.io\.vn\/campaign\/wow/);
  assert.match(campaignView, /flashSales/);
});

test("CategoryView deduplicates brand/price deep facets, renames sort label, and aligns parent-child facial categories", () => {
  const catalogView = readSource("src/components/sites/nari/catalog-view.tsx");
  assert.doesNotMatch(catalogView, /"Thứ tự dữ liệu"/);
  assert.match(catalogView, /filter_brand/);
  assert.match(catalogView, /filter_price/);
  assert.doesNotMatch(catalogView, /Đền bù 100% nếu phát hiện hàng giả/);
  assert.match(catalogView, /Đền bù 200% nếu phát hiện hàng giả/);

  const catalogMod = loadTs("src/lib/catalog.ts", {}, { stubUnknown: true });
  const pgCatalog = {
    source: "postgres",
    products: {
      "serum.html": {
        slug: "serum.html",
        name: "Serum HA B5",
        brand: "Nari Botanicals",
        category: "cham-soc-da-mat-c4.html",
        price: 390000,
        old: 490000,
        sale: 20,
      },
      "cleanser.html": {
        slug: "cleanser.html",
        name: "Sữa rửa mặt Nari Calm",
        brand: "Nari Lab",
        category: "sua-rua-mat-c19.html",
        price: 245000,
        old: 295000,
        sale: 17,
      },
    },
    deletedSlugs: [],
    banners: { heroSlides: [], sideBanners: [] },
    references: {
      categories: [
        { id: "cat-1", label: "Chăm Sóc Da Mặt", slug: "cham-soc-da-mat-c4.html" },
        { id: "cat-2", label: "Sữa Rửa Mặt", slug: "sua-rua-mat-c19.html" },
      ],
      brands: [],
    },
    updatedAt: "2026-12-02T00:00:00.000Z",
  };
  const facialItems = catalogMod.categoryProducts("cham-soc-da-mat-c4.html", pgCatalog);
  assert.equal(facialItems.length, 2, "Chăm Sóc Da Mặt should include child category Sữa Rửa Mặt consistently with Deals");
});

test("UI/UX polish: deals button CSS, mobile nav scrollbar, homepage floating link, support/store cleanup, session dedup", () => {
  const css = readSource("src/app/globals.css");
  assert.doesNotMatch(css, /\.deals-item button\s*\{\s*display:\s*block/);
  assert.match(css, /scrollbar-width:\s*none/);

  const homeView = readSource("src/components/sites/nari/home-view.tsx");
  assert.doesNotMatch(homeView, /href="#flash"/);

  const supportView = readSource("src/components/sites/nari/support-view.tsx");
  assert.doesNotMatch(supportView, /Nguồn tham chiếu Nari Home/);

  const sessionCaps = readSource("src/lib/session-capabilities.ts");
  assert.match(sessionCaps, /inflightSessionRequest/);

  const richSections = readSource("src/components/sites/nari/product-rich-sections.tsx");
  assert.match(richSections, /shouldCollapseActiveTab/);

  const catalogView = readSource("src/components/sites/nari/catalog-view.tsx");
  assert.match(catalogView, /const productSlug = p\?\.slug \?\? "";/);
  assert.doesNotMatch(catalogView, /fetch\(`\/api\/ui-config\?slug=\$\{encodeURIComponent\(p\.slug\)\}`\)/);
});
