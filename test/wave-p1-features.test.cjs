/* eslint-disable @typescript-eslint/no-require-imports -- isolated Wave P1 feature verification suite */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest, NextResponse } = require("next/server");

function loadTs(relativePath, stubs = {}) {
  const filename = path.resolve(__dirname, "..", relativePath);
  const mod = { exports: {} };
  const localRequire = require("node:module").createRequire(filename);
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const requireModule = (id) => {
    if (id === "server-only") return {};
    if (Object.hasOwn(stubs, id)) return stubs[id];
    if (id.startsWith("@/")) {
      const base = path.resolve(__dirname, "..", "src", id.slice(2));
      const resolved = fs.existsSync(`${base}.ts`)
        ? `src/${id.slice(2)}.ts`
        : `src/${id.slice(2)}.tsx`;
      return loadTs(resolved, stubs);
    }
    return localRequire(id);
  };
  new Function("module", "exports", "require", output)(mod, mod.exports, requireModule);
  return mod.exports;
}

test("Vietnamese diacritic-insensitive search matches accented text cleanly", () => {
  const search = loadTs("src/lib/text-search.ts");
  assert.equal(search.normalizeVietnameseSearch("Tinh Chất Cấp Ẩm Độ Đậm Đặc"), "tinh chat cap am do dam dac");
  assert.equal(search.matchesVietnameseSearch("Tinh Chất Cấp Ẩm Nari HA B5", "tinh chat cap am"), true);
  assert.equal(search.matchesVietnameseSearch("Sữa Rửa Mặt Dịu Nhẹ", "sua rua mat"), true);
  assert.equal(search.matchesVietnameseSearch("Kem Chống Nắng", "serum"), false);
});

test("category-facets fixes HA word-boundary bug and builds dynamic PostgreSQL facets", () => {
  const facets = loadTs("src/lib/category-facets.ts");
  assert.equal(
    facets.matchesDynamicFacet(
      { name: "Kem Chống Nắng Cho Da Nhạy Cảm", brand: "Nari Lab", price: 245000 },
      "filter_nari_ingredient",
      "Hyaluronic Acid (HA)",
    ),
    false,
  );
  assert.equal(
    facets.matchesDynamicFacet(
      { name: "Serum HA B5 Cấp Ẩm", brand: "Nari Lab", price: 390000 },
      "filter_nari_ingredient",
      "Hyaluronic Acid (HA)",
    ),
    true,
  );

  const built = facets.buildDynamicPostgresFacets([
    { slug: "a.html", name: "Serum HA", brand: "Nari Lab", price: 390000 },
    { slug: "b.html", name: "Cleanser", brand: "Nari Botanicals", price: 245000 },
  ]);
  assert.ok(built.length >= 1);
  assert.ok(built.some((g) => g.key === "filter_brand"));
});

test("beauty guides contain zero clinic claims or external hcdn.vn CDN links", () => {
  const support = loadTs("src/lib/support-stores.ts");
  assert.ok(Array.isArray(support.BEAUTY_GUIDE_ARTICLES) && support.BEAUTY_GUIDE_ARTICLES.length >= 6);
  for (const guide of support.BEAUTY_GUIDE_ARTICLES) {
    assert.ok(guide.slug && guide.title);
    assert.doesNotMatch(guide.image, /hcdn\.vn/i);
    assert.doesNotMatch(`${guide.title} ${guide.excerpt || ""}`, /clinic|bs\.\s*cki/i);
    assert.equal(support.getBeautyGuideBySlug(guide.slug)?.slug, guide.slug);
  }
  assert.equal(support.getBeautyGuideBySlug("non-existent-guide-slug"), undefined);
});

test("GET /api/products?slugs=... resolves exact slugs bypassing 100-item page limit", async () => {
  const productsMap = {};
  for (let i = 1; i <= 115; i += 1) {
    productsMap[`sp-${i}.html`] = {
      id: `p-${i}`,
      sku: `SKU-${i}`,
      slug: `sp-${i}.html`,
      name: `Sản phẩm ${i}`,
      brand: "Nari Lab",
      price: 100000 + i,
      old: 150000 + i,
      image: "/nari-home-banner.jpg",
    };
  }
  const route = loadTs("src/app/api/products/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/live-catalog-store": {
      readStorefrontCatalog: async () => ({
        source: "postgres",
        products: productsMap,
        deletedSlugs: [],
        banners: { heroSlides: [], sideBanners: [] },
        updatedAt: "",
      }),
    },
  });

  const res = await route.GET(new NextRequest("https://narihome.test/api/products?slugs=sp-112.html,sp-115.html"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.data.items.length, 2);
  assert.deepEqual(
    body.data.items.map((item) => item.slug).sort(),
    ["sp-112.html", "sp-115.html"],
  );
});

test("POST /api/admin/users pre-validates before createUser and rolls back Auth user on DB failure", async () => {
  const prev = process.env.NARI_ERP_ADMIN_ENABLED;
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.NARI_ERP_ADMIN_ENABLED = "true";
  process.env.SUPABASE_URL = "https://synthetic.supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = ["synthetic", "role", "key", "for", "unit", "test"].join("_");
  try {
    let createCalls = 0;
    const deletedIds = [];
    const erpService = loadTs("src/lib/server/postgres-erp-service.ts");
    const route = loadTs("src/app/api/admin/users/route.ts", {
      "next/server": { NextResponse },
      "@supabase/supabase-js": {
        createClient: () => ({
          auth: {
            admin: {
              createUser: async () => {
                createCalls += 1;
                return { data: { user: { id: "orphan-uuid-1" } }, error: null };
              },
              deleteUser: async (id) => {
                deletedIds.push(id);
                return { error: null };
              },
            },
          },
        }),
      },
      "@/lib/server/business-access": {
        authorizeBusinessRequest: async () => ({
          user: { id: "admin-1", role: "admin" },
          template: NextResponse.json({}),
          response: null,
        }),
      },
      "@/lib/server/supabase-session": {
        sessionResponse: (_t, body, status = 200) => NextResponse.json(body, { status }),
      },
      "@/lib/server/postgres-database": {
        getPostgresDatabase: () => ({}),
      },
      "@/lib/server/postgres-erp-service": {
        ...erpService,
        createPostgresAdminCustomerProfile: async () => {
          throw new erpService.ErpServiceError("DUPLICATE_CUSTOMER", 409, "Khách hàng đã tồn tại.");
        },
      },
    });

    // Invalid phone rejected BEFORE touching Supabase Auth
    const badPhoneRes = await route.POST(
      new NextRequest("https://narihome.test/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: "Khách A", email: "a@test.vn", phone: "12345" }),
      }),
    );
    assert.equal(badPhoneRes.status, 400);
    assert.equal(createCalls, 0);

    // Valid input that fails on DB triggers rollback deleteUser
    const rollbackRes = await route.POST(
      new NextRequest("https://narihome.test/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: "Khách A", email: "a@test.vn", phone: "0901234567" }),
      }),
    );
    assert.equal(rollbackRes.status, 409);
    assert.equal(createCalls, 1);
    assert.deepEqual(deletedIds, ["orphan-uuid-1"]);
  } finally {
    if (prev === undefined) delete process.env.NARI_ERP_ADMIN_ENABLED;
    else process.env.NARI_ERP_ADMIN_ENABLED = prev;
    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});
