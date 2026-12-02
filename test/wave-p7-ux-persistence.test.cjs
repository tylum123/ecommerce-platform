/* eslint-disable @typescript-eslint/no-require-imports -- Wave P7 UX persistence & zero-flicker navigation tests */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function readSource(relativePath) {
  return fs.readFileSync(path.resolve(__dirname, "..", relativePath), "utf8");
}

function loadTs(relativePath, stubs = {}) {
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

test("session-capabilities caches verified state across navigations and invalidates cleanly on logout", async () => {
  let fetchCount = 0;
  const origFetch = global.fetch;
  global.fetch = async (url, init) => {
    fetchCount += 1;
    if (init && init.method === "POST") {
      return new Response(JSON.stringify({ ok: true, businessAccess: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(
      JSON.stringify({
        ok: true,
        user: { id: "u-1", email: "khachhang@narihome.io.vn" },
        catalogAccess: false,
        staffPortalAccess: false,
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  try {
    const mod = loadTs("src/lib/session-capabilities.ts");
    assert.equal(typeof mod.getCachedSessionCapabilities, "function");
    assert.equal(typeof mod.invalidateSessionCapabilitiesCache, "function");
    assert.equal(typeof mod.subscribeSessionCapabilities, "function");

    const first = await mod.fetchSessionCapabilities();
    assert.equal(first.authenticated, true);
    assert.equal(first.email, "khachhang@narihome.io.vn");
    assert.equal(fetchCount, 1);

    // Cached snapshot is synchronously available for next page mount
    const cached = mod.getCachedSessionCapabilities();
    assert.equal(cached.authenticated, true);
    assert.equal(cached.email, "khachhang@narihome.io.vn");

    // Second fetch within TTL reuses cache without hitting /api/session again
    const second = await mod.fetchSessionCapabilities();
    assert.equal(second.authenticated, true);
    assert.equal(fetchCount, 1);

    // Logout invalidates cache immediately
    await mod.logoutProviderSession();
    assert.equal(mod.getCachedSessionCapabilities().authenticated, false);
  } finally {
    global.fetch = origFetch;
  }
});

test("Header uses useSyncExternalStore and cached session capabilities for zero-flicker account, cart, and location", () => {
  const header = readSource("src/components/sites/nari/header.tsx");
  assert.match(header, /useSyncExternalStore/);
  assert.match(header, /getCachedSessionCapabilities/);
  assert.match(header, /subscribeSessionCapabilities/);
  assert.doesNotMatch(header, /Màn hình được cấp quyền/);
});

test("SupabaseLoginForm and AccountDialog invalidate session cache on auth changes", () => {
  const loginForm = readSource("src/components/sites/nari/supabase-login-form.tsx");
  const accountDialog = readSource("src/components/sites/nari/account-dialog.tsx");

  assert.match(loginForm, /getCachedSessionCapabilities/);
  assert.match(loginForm, /invalidateSessionCapabilitiesCache/);
  assert.match(accountDialog, /invalidateSessionCapabilitiesCache/);
});

test("CustomerPortalView caches portal and tab datasets across /khach-hang/* route transitions", () => {
  const portal = readSource("src/components/sites/nari/customer-portal-view.tsx");
  assert.match(portal, /portalDataCache/);
  assert.match(portal, /useSyncExternalStore/);
});

test("PDP branch stock, rich reviews, Checkout vouchers/addresses, and Campaign location avoid flicker on navigation", () => {
  const catalogView = readSource("src/components/sites/nari/catalog-view.tsx");
  const richSections = readSource("src/components/sites/nari/product-rich-sections.tsx");
  const checkoutView = readSource("src/components/sites/nari/checkout-view.tsx");
  const campaignView = readSource("src/components/sites/nari/campaign-wow-view.tsx");

  assert.match(catalogView, /branchStockCache/);
  assert.match(richSections, /productReviewsCache/);
  assert.match(checkoutView, /checkoutVouchersCache/);
  assert.match(checkoutView, /fetchSessionCapabilities/);
  assert.match(campaignView, /useSyncExternalStore/);
});
