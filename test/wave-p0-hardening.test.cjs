/* eslint-disable @typescript-eslint/no-require-imports -- isolated Wave P0 hardening test suite */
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

test("shipping-policy enforces unified NariNow 2H (90k) and Standard (249k) thresholds", () => {
  const policy = loadTs("src/lib/shipping-policy.ts");

  assert.equal(policy.calculateShippingFee(0, "NariNow 2H"), 0);
  assert.equal(policy.calculateShippingFee(89999, "NariNow 2H"), 25000);
  assert.equal(policy.calculateShippingFee(90000, "NariNow 2H"), 0);
  assert.equal(policy.isEligibleForFreeShipping(89999, "NariNow 2H"), false);
  assert.equal(policy.isEligibleForFreeShipping(90000, "NariNow 2H"), true);

  assert.equal(policy.calculateShippingFee(90000, "Tiêu chuẩn"), 25000);
  assert.equal(policy.calculateShippingFee(248999, "Tiêu chuẩn"), 25000);
  assert.equal(policy.calculateShippingFee(249000, "Tiêu chuẩn"), 0);
  assert.equal(policy.isEligibleForFreeShipping(248999, "Tiêu chuẩn"), false);
  assert.equal(policy.isEligibleForFreeShipping(249000, "Tiêu chuẩn"), true);
});

test("seo-engine generateProductJsonLd never fabricates aggregateRating when real reviews are absent", () => {
  const seo = loadTs("src/lib/seo/seo-engine.ts");

  const unrated = seo.generateProductJsonLd({
    slug: "serum-ha-b5.html",
    name: "Serum HA B5",
    brand: "Nari Lab",
    price: 390000,
    sku: "NARI-SRM-001",
  });
  assert.equal("aggregateRating" in unrated, false);

  const zeroRated = seo.generateProductJsonLd({
    slug: "serum-ha-b5.html",
    name: "Serum HA B5",
    brand: "Nari Lab",
    price: 390000,
    rating: 4.8,
    reviewCount: 0,
  });
  assert.equal("aggregateRating" in zeroRated, false);

  const rated = seo.generateProductJsonLd({
    slug: "serum-ha-b5.html",
    name: "Serum HA B5",
    brand: "Nari Lab",
    price: 390000,
    rating: 4.9,
    reviewCount: 15,
  });
  assert.deepEqual(rated.aggregateRating, {
    "@type": "AggregateRating",
    ratingValue: 4.9,
    reviewCount: 15,
    bestRating: "5",
    worstRating: "1",
  });
});

test("/api/deals and /api/bestsellers hide raw internal errors on failure", async () => {
  const failingCatalog = {
    async readStorefrontCatalog() {
      throw new Error("secret_pg_password_leak_12345");
    },
  };

  const dealsRoute = loadTs("src/app/api/deals/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/live-catalog-store": failingCatalog,
  });
  const dealsRes = await dealsRoute.GET(new Request("https://narihome.test/api/deals"));
  assert.equal(dealsRes.status, 503);
  const dealsText = await dealsRes.text();
  assert.doesNotMatch(dealsText, /secret_pg_password_leak/);
  assert.match(dealsText, /DEALS_UNAVAILABLE/);

  const bestsellersRoute = loadTs("src/app/api/bestsellers/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/live-catalog-store": failingCatalog,
  });
  const bestRes = await bestsellersRoute.GET(new Request("https://narihome.test/api/bestsellers"));
  assert.equal(bestRes.status, 503);
  const bestText = await bestRes.text();
  assert.doesNotMatch(bestText, /secret_pg_password_leak/);
  assert.match(bestText, /BESTSELLERS_UNAVAILABLE/);
});

test("/api/cart/quote caps oversized bodies (413), applies unified Standard freeship, and omits clinicBranchesCount", async () => {
  const quoteRoute = loadTs("src/app/api/cart/quote/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/live-catalog-store": {
      catalogBackend: () => "postgres",
      readStorefrontCatalog: async () => ({
        source: "postgres",
        products: {
          "serum-ha.html": {
            id: "p1",
            sku: "NARI-001",
            slug: "serum-ha.html",
            name: "Serum HA",
            brand: "Nari Lab",
            price: 150000,
            old: 200000,
            image: "/serum.jpg",
          },
        },
        deletedSlugs: [],
        banners: { heroSlides: [], sideBanners: [] },
        updatedAt: "",
      }),
    },
    "@/lib/server/postgres-database": {
      getPostgresDatabase: () => ({ query: async () => ({ rows: [] }) }),
    },
    "@/lib/server/postgres-branch-service": {
      readPostgresBranchesSafely: async () => [],
    },
    "@/lib/db/repository": {
      generateVietQrPaymentDetails: ({ amount, orderCode }) => ({
        qrUrl: `https://qr.test/${orderCode}?amount=${amount}`,
      }),
    },
  });

  // Oversized > 64KB -> 413
  const bigRes = await quoteRoute.POST(
    new NextRequest("https://narihome.test/api/cart/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ sku: "NARI-001", quantity: 1 }], pad: "x".repeat(70 * 1024) }),
    }),
  );
  assert.equal(bigRes.status, 413);

  // Standard < 249k -> shippingFee 25000, eligibleForFreeShipping false
  const stdPaidRes = await quoteRoute.POST(
    new NextRequest("https://narihome.test/api/cart/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ sku: "NARI-001", quantity: 1 }], deliveryType: "Tiêu chuẩn" }),
    }),
  );
  assert.equal(stdPaidRes.status, 200);
  const stdPaidBody = await stdPaidRes.json();
  assert.equal(stdPaidBody.quote.shippingFee, 25000);
  assert.equal(stdPaidBody.quote.eligibleForFreeShipping, false);
  assert.equal("clinicBranchesCount" in stdPaidBody.quote, false);

  // Standard >= 249k (2 * 150k = 300k) -> shippingFee 0, eligibleForFreeShipping true
  const stdFreeRes = await quoteRoute.POST(
    new NextRequest("https://narihome.test/api/cart/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ sku: "NARI-001", quantity: 2 }], deliveryType: "Tiêu chuẩn" }),
    }),
  );
  assert.equal(stdFreeRes.status, 200);
  const stdFreeBody = await stdFreeRes.json();
  assert.equal(stdFreeBody.quote.shippingFee, 0);
  assert.equal(stdFreeBody.quote.eligibleForFreeShipping, true);
  assert.equal(
    stdFreeBody.quote.paymentMethods.find((m) => m.id === "vnpay").isAvailable,
    false,
  );
});
