/* eslint-disable @typescript-eslint/no-require-imports -- isolated Wave P5 hardening test suite */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextResponse } = require("next/server");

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

test("live-catalog-store enforces TTL, single-flight coalescing, and admin invalidation", async () => {
  const storeSource = readSource("src/lib/server/live-catalog-store.ts");
  assert.match(storeSource, /DEFAULT_PROD_CATALOG_CACHE_TTL_MS/);
  assert.match(storeSource, /inflightCatalogRead/);
  assert.match(storeSource, /export function invalidateStorefrontCatalogCache/);

  const adminProductsSource = readSource("src/app/api/admin/products/route.ts");
  assert.match(adminProductsSource, /invalidateStorefrontCatalogCache\s*\(/);

  const prevNodeEnv = process.env.NODE_ENV;
  const prevBackend = process.env.NARI_CATALOG_BACKEND;
  const prevTtl = process.env.NARI_CATALOG_CACHE_TTL_MS;

  process.env.NODE_ENV = "production";
  process.env.NARI_CATALOG_BACKEND = "postgres";
  delete process.env.NARI_CATALOG_CACHE_TTL_MS;

  let dbReadCount = 0;
  const sampleCatalog = {
    source: "postgres",
    products: {},
    deletedSlugs: [],
    banners: { heroSlides: [], sideBanners: [] },
    references: { brands: [], categories: [] },
    updatedAt: "2026-12-01T00:00:00.000Z",
  };

  try {
    const store = loadTs("src/lib/server/live-catalog-store.ts", {
      "@/lib/server/postgres-database": {
        getPostgresDatabase: () => ({}),
      },
      "@/lib/server/postgres-catalog-repository": {
        async readPostgresStorefrontCatalog() {
          dbReadCount += 1;
          await new Promise((resolve) => setTimeout(resolve, 20));
          return { ...sampleCatalog, updatedAt: `read-${dbReadCount}` };
        },
      },
    });

    const [first, second] = await Promise.all([
      store.readStorefrontCatalog(),
      store.readStorefrontCatalog(),
    ]);
    assert.equal(dbReadCount, 1);
    assert.equal(first.updatedAt, "read-1");
    assert.equal(second.updatedAt, "read-1");

    const cached = await store.readStorefrontCatalog();
    assert.equal(dbReadCount, 1);
    assert.equal(cached.updatedAt, "read-1");

    store.invalidateStorefrontCatalogCache();
    const refreshed = await store.readStorefrontCatalog();
    assert.equal(dbReadCount, 2);
    assert.equal(refreshed.updatedAt, "read-2");
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevBackend === undefined) delete process.env.NARI_CATALOG_BACKEND;
    else process.env.NARI_CATALOG_BACKEND = prevBackend;
    if (prevTtl === undefined) delete process.env.NARI_CATALOG_CACHE_TTL_MS;
    else process.env.NARI_CATALOG_CACHE_TTL_MS = prevTtl;
  }
});

test("all 7 public read APIs emit s-maxage Cache-Control headers", async () => {
  const sampleCatalog = {
    source: "postgres",
    products: {
      "serum-test.html": {
        id: "prod-1",
        sku: "NARI-001",
        slug: "serum-test.html",
        name: "Serum Test",
        brand: "Nari Lab",
        category: "serum-tinh-chat-c75.html",
        price: 290000,
        old: 350000,
        sale: 17,
        image: "/test.jpg",
        images: ["/test.jpg"],
        specs: [],
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    },
    deletedSlugs: [],
    banners: { heroSlides: [], sideBanners: [] },
    references: {
      brands: [{ id: "b1", label: "Nari Lab", slug: "nari-lab.html" }],
      categories: [{ id: "c1", label: "Serum", slug: "serum-tinh-chat-c75.html" }],
    },
    updatedAt: "2026-12-01T00:00:00.000Z",
  };

  const commonCatalogStub = {
    async readStorefrontCatalog() {
      return sampleCatalog;
    },
  };

  const productsRoute = loadTs("src/app/api/products/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/db": {
      async queryProducts() {
        return {
          items: [],
          total: 0,
          page: 1,
          limit: 20,
          totalPages: 1,
          facets: { categories: [], brands: [], priceRanges: [] },
        };
      },
    },
  });
  const productsRes = await productsRoute.GET(new Request("https://narihome.io.vn/api/products?q=serum"));
  assert.equal(productsRes.status, 200);
  assert.match(productsRes.headers.get("cache-control") || "", /s-maxage=\d+/);

  const productSlugRoute = loadTs("src/app/api/products/[slug]/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/live-catalog-store": commonCatalogStub,
    "@/lib/server/db": {
      getProductFeedback() {
        return { reviews: [], comments: [] };
      },
    },
    "@/lib/server/access-policy": {
      serviceUnavailable: () => NextResponse.json({ ok: false }, { status: 503 }),
    },
  });
  const productSlugRes = await productSlugRoute.GET(
    new Request("https://narihome.io.vn/api/products/serum-test.html"),
    { params: Promise.resolve({ slug: "serum-test.html" }) },
  );
  assert.equal(productSlugRes.status, 200);
  assert.match(productSlugRes.headers.get("cache-control") || "", /s-maxage=\d+/);

  const dealsRoute = loadTs("src/app/api/deals/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/live-catalog-store": commonCatalogStub,
    "@/lib/server/postgres-database": { getPostgresDatabase: () => ({}) },
    "@/lib/server/postgres-promotion-service": {
      async listActiveFlashSales() {
        return [];
      },
    },
  });
  const dealsRes = await dealsRoute.GET(new Request("https://narihome.io.vn/api/deals"));
  assert.equal(dealsRes.status, 200);
  assert.match(dealsRes.headers.get("cache-control") || "", /s-maxage=\d+/);

  const bestsellersRoute = loadTs("src/app/api/bestsellers/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/live-catalog-store": commonCatalogStub,
    "@/lib/server/postgres-database": {
      hasPostgresDatabaseConfig: () => false,
      getPostgresDatabase: () => ({}),
    },
    "@/lib/server/postgres-bestsellers-service": {
      async enrichCatalogWithPostgresBestsellerCounts(_db, catalog) {
        return { catalog, hasOrderSalesData: false };
      },
    },
  });
  const bestsellersRes = await bestsellersRoute.GET(new Request("https://narihome.io.vn/api/bestsellers"));
  assert.equal(bestsellersRes.status, 200);
  assert.match(bestsellersRes.headers.get("cache-control") || "", /s-maxage=\d+/);

  const storesRoute = loadTs("src/app/api/stores/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/postgres-database": {
      hasPostgresDatabaseConfig: () => true,
      getPostgresDatabase: () => ({}),
    },
    "@/lib/server/postgres-branch-service": {
      async listPostgresBranches() {
        return [];
      },
    },
  });
  const storesRes = await storesRoute.GET(new Request("https://narihome.io.vn/api/stores"));
  assert.equal(storesRes.status, 200);
  assert.match(storesRes.headers.get("cache-control") || "", /s-maxage=\d+/);

  const uiConfigRoute = loadTs("src/app/api/ui-config/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/live-catalog-store": commonCatalogStub,
    "@/lib/server/postgres-database": {
      getPostgresDatabase: () => ({}),
      readHyperdriveConnectionString: () => null,
    },
  });
  const uiConfigRes = await uiConfigRoute.GET(new Request("https://narihome.io.vn/api/ui-config"));
  assert.equal(uiConfigRes.status, 200);
  assert.match(uiConfigRes.headers.get("cache-control") || "", /s-maxage=\d+/);

  const vouchersRoute = loadTs("src/app/api/vouchers/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/postgres-database": {
      getPostgresDatabase: () => ({}),
    },
    "@/lib/server/postgres-promotion-service": {
      async listPublicActiveVouchers() {
        return [];
      },
      async listActiveFlashSales() {
        return [];
      },
    },
  });
  const vouchersRes = await vouchersRoute.GET();
  assert.equal(vouchersRes.status, 200);
  assert.match(vouchersRes.headers.get("cache-control") || "", /s-maxage=\d+/);
});

test("interactive-ui uses https://narihome.io.vn/ and contains no stale narihome.vn URLs", () => {
  const source = readSource("src/lib/interactive-ui.ts");
  assert.doesNotMatch(source, /https?:\/\/narihome\.vn\b/i);
  assert.match(source, /https:\/\/narihome\.io\.vn\//);

  const { getInteractiveUiData } = loadTs("src/lib/interactive-ui.ts");
  const ui = getInteractiveUiData({
    source: "postgres",
    products: {},
    deletedSlugs: [],
    banners: { heroSlides: [], sideBanners: [] },
    references: { brands: [], categories: [] },
    updatedAt: "",
  });
  assert.equal(ui.source, "https://narihome.io.vn/");
});

test("getDealCategories reads dynamic references.categories when liveCatalog.source is postgres", () => {
  const { getDealCategories } = loadTs("src/lib/deals-bestsellers.ts");
  const categories = getDealCategories({
    source: "postgres",
    products: {
      "kem-duong-custom.html": {
        id: "prod-1",
        sku: "NARI-CUSTOM-1",
        slug: "kem-duong-custom.html",
        name: "Kem Dưỡng Đặc Trị",
        brand: "Nari Lab",
        category: "cham-soc-dac-biet.html",
        price: 250000,
        old: 320000,
        sale: 22,
        image: "/img.jpg",
        updatedAt: "",
      },
    },
    deletedSlugs: [],
    banners: { heroSlides: [], sideBanners: [] },
    references: {
      brands: [],
      categories: [
        { id: "cat-1", label: "Chăm Sóc Đặc Biệt", slug: "cham-soc-dac-biet.html" },
        { id: "cat-2", label: "Mặt Nạ Dưỡng Ẩm", slug: "mat-na-duong-am.html" },
      ],
    },
    updatedAt: "",
  });

  assert.deepEqual(categories, [
    { label: "Tất cả", id: "", slug: "", count: 1 },
    { label: "Chăm Sóc Đặc Biệt", id: "cham-soc-dac-biet.html", slug: "cham-soc-dac-biet.html", count: 1 },
    { label: "Mặt Nạ Dưỡng Ẩm", id: "mat-na-duong-am.html", slug: "mat-na-duong-am.html", count: 0 },
  ]);
});

test("product-rich-sections links review login to /dang-nhap?redirect= and preserves newlines", () => {
  const source = readSource("src/components/sites/nari/product-rich-sections.tsx");
  assert.match(source, /\/dang-nhap\?redirect=/);
  assert.doesNotMatch(source, /href=["']\/tai-khoan["']/);
  assert.match(source, /whiteSpace:\s*"pre-line"/);
});

test("checkout-view clears cart via saveCart and DELETE /api/customer/cart", () => {
  const source = readSource("src/components/sites/nari/checkout-view.tsx");
  assert.match(source, /saveCart\(\[\],\s*\{\s*skipServerSync:\s*true\s*\}\)/);
  assert.match(source, /fetch\(["']\/api\/customer\/cart["'],\s*\{\s*method:\s*["']DELETE["']\s*\}/);
  assert.doesNotMatch(source, /localStorage\.removeItem\(["']nari-cart["']\)/);
});

test("warranty-view has no self-referential https://narihome.io.vn/bao-hanh external link", () => {
  const source = readSource("src/components/sites/nari/warranty-view.tsx");
  assert.doesNotMatch(source, /https?:\/\/narihome\.(?:io\.)?vn\/bao-hanh/i);
});

test("all 15 non-home routes export self-referencing canonical metadata and private routes disallow indexing", () => {
  const routeSpecs = [
    { file: "src/app/tim-kiem/page.tsx", canonical: "/tim-kiem", isPrivate: false },
    { file: "src/app/deals-dang-dien-ra.html/page.tsx", canonical: "/deals-dang-dien-ra.html", isPrivate: false },
    { file: "src/app/san-pham-ban-chay.html/page.tsx", canonical: "/san-pham-ban-chay.html", isPrivate: false },
    { file: "src/app/hang-moi-ve.html/page.tsx", canonical: "/hang-moi-ve.html", isPrivate: false },
    { file: "src/app/thuong-hieu/page.tsx", canonical: "/thuong-hieu", isPrivate: false },
    {
      file: "src/app/cam-nang.html/layout.tsx",
      clientPage: "src/app/cam-nang.html/page.tsx",
      canonical: "/cam-nang.html",
      isPrivate: false,
    },
    { file: "src/app/he-thong-cua-hang/page.tsx", canonical: "/he-thong-cua-hang", isPrivate: false },
    { file: "src/app/ho-tro/page.tsx", canonical: "/ho-tro", isPrivate: false },
    { file: "src/app/bao-hanh/page.tsx", canonical: "/bao-hanh", isPrivate: false },
    {
      file: "src/app/tra-cuu-don-hang/layout.tsx",
      clientPage: "src/app/tra-cuu-don-hang/page.tsx",
      canonical: "/tra-cuu-don-hang",
      isPrivate: false,
    },
    { file: "src/app/gio-hang/page.tsx", canonical: "/gio-hang", isPrivate: true },
    { file: "src/app/thanh-toan/page.tsx", canonical: "/thanh-toan", isPrivate: true },
    { file: "src/app/dang-nhap/page.tsx", canonical: "/dang-nhap", isPrivate: true },
    {
      file: "src/app/dang-ky/layout.tsx",
      clientPage: "src/app/dang-ky/page.tsx",
      canonical: "/dang-ky",
      isPrivate: true,
    },
    { file: "src/app/khoi-phuc-mat-khau/page.tsx", canonical: "/khoi-phuc-mat-khau", isPrivate: true },
  ];

  for (const spec of routeSpecs) {
    if (spec.clientPage) {
      const clientSource = readSource(spec.clientPage);
      assert.match(clientSource, /^["']use client["'];/, `${spec.clientPage} should remain a client page`);
    }

    const mod = loadTs(spec.file, {}, { stubUnknown: true });
    assert.ok(mod.metadata, `${spec.file} must export metadata`);
    assert.equal(
      mod.metadata.alternates?.canonical,
      spec.canonical,
      `${spec.file} canonical must equal ${spec.canonical}`,
    );
    assert.equal(
      mod.metadata.openGraph?.url,
      spec.canonical,
      `${spec.file} openGraph.url must equal ${spec.canonical}`,
    );

    if (spec.isPrivate) {
      assert.equal(
        mod.metadata.robots?.index,
        false,
        `${spec.file} private/transactional route must set robots.index = false`,
      );
    }
  }
});
