/* eslint-disable @typescript-eslint/no-require-imports -- isolated server TS + PGlite test harness */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest, NextResponse } = require("next/server");
const { PGLITE_PATH, loadPglite } = require("./pglite-helper.cjs");

function loadTs(relativePath, stubs = {}) {
  const filename = path.resolve(__dirname, "..", relativePath);
  const mod = { exports: {} };
  const localRequire = require("node:module").createRequire(filename);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  new Function("module", "exports", "require", code)(mod, mod.exports, (id) => {
    if (id === "server-only") return {};
    if (Object.hasOwn(stubs, id)) return stubs[id];
    if (id.startsWith("@/")) return loadTs(`src/${id.slice(2)}.ts`, stubs);
    return localRequire(id);
  });
  return mod.exports;
}

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function createPgDbAdapter(pg) {
  return {
    query: (sql, values) => pg.query(sql, values ? [...values] : undefined),
    transaction: async (op) => {
      await pg.exec("BEGIN");
      try {
        const res = await op({
          query: (sql, values) => pg.query(sql, values ? [...values] : undefined),
        });
        await pg.exec("COMMIT");
        return res;
      } catch (err) {
        await pg.exec("ROLLBACK").catch(() => {});
        throw err;
      }
    },
  };
}

test("computeTierFromPoints applies exact tier thresholds", () => {
  const erpTypes = loadTs("src/lib/erp-types.ts");
  const loyalty = loadTs("src/lib/server/postgres-loyalty-service.ts", {
    "@/lib/erp-types": erpTypes,
  });

  assert.equal(loyalty.LOYALTY_VND_PER_POINT, 10_000);
  assert.equal(loyalty.computeTierFromPoints(0), "Member");
  assert.equal(loyalty.computeTierFromPoints(499), "Member");
  assert.equal(loyalty.computeTierFromPoints(500), "Silver");
  assert.equal(loyalty.computeTierFromPoints(1499), "Silver");
  assert.equal(loyalty.computeTierFromPoints(1500), "Gold");
  assert.equal(loyalty.computeTierFromPoints(2999), "Gold");
  assert.equal(loyalty.computeTierFromPoints(3000), "Diamond");
  assert.equal(loyalty.computeTierFromPoints(12500), "Diamond");
});

test(
  "PGlite ACID & RLS under nari_catalog_runtime: append-only ledger, idempotent award/revoke, addresses, wishlist, cart sync",
  { skip: !PGLITE_PATH },
  async () => {
    const PGlite = loadPglite();
    const pg = new PGlite();
    const sqlFile = (name) => fs.readFileSync(path.join(__dirname, "../db/migrations", name), "utf8");

    try {
      await pg.exec(
        "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY);",
      );
      await pg.exec(sqlFile("202611160001_catalog_inventory.sql"));
      await pg.exec(sqlFile("202611170001_identity.sql"));
      await pg.exec(sqlFile("202611170002_catalog_runtime.sql"));
      await pg.exec(sqlFile("202611170003_catalog_reference_authoring.sql"));
      await pg.exec(sqlFile("202611180001_auth_ratelimit_customers.sql"));
      await pg.exec(sqlFile("202611180002_orders_fulfillment.sql"));
      // Apply Wave P2b migration TWICE to verify strict idempotency
      await pg.exec(sqlFile("202612010003_customer_loyalty_portal.sql"));
      await pg.exec(sqlFile("202612010003_customer_loyalty_portal.sql"));

      await pg.query("INSERT INTO auth.users(id) VALUES ($1), ($2)", [USER_A, USER_B]);
      await pg.exec(`
        INSERT INTO nari_identity.customer_profiles (user_id, email, full_name, phone)
        VALUES
          ('${USER_A}', 'usera@narihome.vn', 'Nguyễn Lan A', '0901234567'),
          ('${USER_B}', 'userb@narihome.vn', 'Trần Minh B', '0912345678');

        INSERT INTO nari_catalog.brands (id, slug, name) VALUES ('b1', 'nari-lab', 'Nari Lab');
        INSERT INTO nari_catalog.categories (id, slug, name) VALUES ('c1', 'cham-soc-da.html', 'Chăm sóc da');
        INSERT INTO nari_catalog.branches (id, code, name, address, city, district, phone, supports_nowfree_2h, supports_clinic, is_active, is_demo)
        VALUES ('br-1', 'HCMQ1', 'Nari Home Q1', '123 Lê Lợi', 'TP. Hồ Chí Minh', 'Quận 1', '18006324', true, false, true, false);
        INSERT INTO nari_catalog.products (id, sku, slug, name, brand_id, category_id, price, market_price)
        VALUES ('p1', 'NARI-001', 'serum-ha.html', 'Serum HA', 'b1', 'c1', 5059999, 5500000);
        INSERT INTO nari_catalog.inventory_balances (branch_id, product_id, total_stock, reserved_stock)
        VALUES ('br-1', 'p1', 100, 0);

        INSERT INTO nari_orders.orders (
          id, order_code, user_id, branch_id, recipient_name, recipient_phone,
          shipping_address, delivery_type, payment_method, payment_status, status,
          subtotal, shipping_fee, discount_amount, total_amount
        ) VALUES
          ('ord-silver', 'NARI-20261201-0001', '${USER_A}', 'br-1', 'Nguyễn Lan A', '0901234567', 'Q1', 'NariNow 2H', 'cod', 'paid', 'delivered', 5059999, 0, 0, 5059999),
          ('ord-gold', 'NARI-20261201-0002', '${USER_A}', 'br-1', 'Nguyễn Lan A', '0901234567', 'Q1', 'NariNow 2H', 'cod', 'paid', 'delivered', 10000000, 0, 0, 10000000);
      `);

      // Switch to runtime least-privilege role!
      await pg.exec("SET ROLE nari_catalog_runtime");
      const db = createPgDbAdapter(pg);

      const erpTypes = loadTs("src/lib/erp-types.ts");
      const loyalty = loadTs("src/lib/server/postgres-loyalty-service.ts", {
        "@/lib/erp-types": erpTypes,
      });

      // 1. Award points for ord-silver (5,059,999 VND => Math.floor = 505 pts => Member -> Silver)
      const award1 = await db.transaction((conn) =>
        loyalty.awardOrderDeliveredLoyaltyPoints(conn, {
          userId: USER_A,
          orderId: "ord-silver",
          orderCode: "NARI-20261201-0001",
          totalAmount: 5_059_999,
        }),
      );
      assert.ok(award1);
      assert.equal(award1.deltaPoints, 505);
      assert.equal(award1.balanceAfter, 505);
      assert.equal(award1.previousTier, "Member");
      assert.equal(award1.tier, "Silver");
      assert.equal(award1.idempotencyKey, "order:ord-silver:delivered");

      // 2. Calling award twice with same orderId is 100% idempotent (zero double-award!)
      const award1Replay = await db.transaction((conn) =>
        loyalty.awardOrderDeliveredLoyaltyPoints(conn, {
          userId: USER_A,
          orderId: "ord-silver",
          orderCode: "NARI-20261201-0001",
          totalAmount: 5_059_999,
        }),
      );
      assert.equal(award1Replay, null);

      const profileAfterSilver = await db.query(
        "SELECT loyalty_points, tier FROM nari_identity.customer_profiles WHERE user_id = $1::uuid",
        [USER_A],
      );
      assert.equal(Number(profileAfterSilver.rows[0].loyalty_points), 505);
      assert.equal(profileAfterSilver.rows[0].tier, "Silver");

      // 3. Award points for ord-gold (+1000 pts => 1505 pts => Silver -> Gold)
      const award2 = await db.transaction((conn) =>
        loyalty.awardOrderDeliveredLoyaltyPoints(conn, {
          userId: USER_A,
          orderId: "ord-gold",
          orderCode: "NARI-20261201-0002",
          totalAmount: 10_000_000,
        }),
      );
      assert.ok(award2);
      assert.equal(award2.deltaPoints, 1000);
      assert.equal(award2.balanceAfter, 1505);
      assert.equal(award2.previousTier, "Silver");
      assert.equal(award2.tier, "Gold");

      // 4. Verify append-only enforcement on loyalty_ledger: DELETE & UPDATE must FAIL with PG 42501!
      await assert.rejects(
        () => pg.query("DELETE FROM nari_identity.loyalty_ledger WHERE user_id = $1::uuid", [USER_A]),
        (err) => err && err.code === "42501",
      );
      await assert.rejects(
        () => pg.query("UPDATE nari_identity.loyalty_ledger SET delta_points = 9999 WHERE user_id = $1::uuid", [USER_A]),
        (err) => err && err.code === "42501",
      );

      // 5. Revoke points when ord-gold is returned (-1000 pts => 505 pts => Gold -> Silver)
      const revokeGold = await db.transaction((conn) =>
        loyalty.revokeOrderReturnedLoyaltyPoints(conn, {
          userId: USER_A,
          orderId: "ord-gold",
          orderCode: "NARI-20261201-0002",
          totalAmount: 10_000_000,
        }),
      );
      assert.ok(revokeGold);
      assert.equal(revokeGold.deltaPoints, -1000);
      assert.equal(revokeGold.balanceAfter, 505);
      assert.equal(revokeGold.previousTier, "Gold");
      assert.equal(revokeGold.tier, "Silver");
      assert.equal(revokeGold.idempotencyKey, "order:ord-gold:returned");

      // Revoking same order twice is 100% idempotent
      const revokeGoldReplay = await db.transaction((conn) =>
        loyalty.revokeOrderReturnedLoyaltyPoints(conn, {
          userId: USER_A,
          orderId: "ord-gold",
          orderCode: "NARI-20261201-0002",
          totalAmount: 10_000_000,
        }),
      );
      assert.equal(revokeGoldReplay, null);

      const ledgerA = await loyalty.listCustomerLoyaltyLedger(db, USER_A, 20);
      assert.equal(ledgerA.length, 3);
      assert.equal((await loyalty.listCustomerLoyaltyLedger(db, USER_B, 20)).length, 0);

      // 6. Multi-address CRUD, default-address switch syncing customer_profiles.default_address, and cross-user isolation
      const addr1 = await loyalty.createCustomerAddress(db, USER_A, {
        label: "Nhà riêng",
        recipientName: "Nguyễn Lan A",
        recipientPhone: "0901234567",
        province: "TP. Hồ Chí Minh",
        district: "Quận 1",
        ward: "Phường Bến Nghé",
        streetAddress: "123 Lê Lợi",
        isDefault: false, // First address auto-becomes default
      });
      assert.equal(addr1.isDefault, true);
      assert.equal(addr1.fullAddress, "123 Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh");

      let profA = await db.query(
        "SELECT default_address FROM nari_identity.customer_profiles WHERE user_id = $1::uuid",
        [USER_A],
      );
      assert.equal(profA.rows[0].default_address, addr1.fullAddress);

      const addr2 = await loyalty.createCustomerAddress(db, USER_A, {
        label: "Văn phòng",
        recipientName: "Nguyễn Lan A",
        recipientPhone: "0909888777",
        province: "TP. Hồ Chí Minh",
        district: "Quận 3",
        ward: "Phường Võ Thị Sáu",
        streetAddress: "456 Hai Bà Trưng",
        isDefault: false,
      });
      assert.equal(addr2.isDefault, false);

      // Switch default to addr2 -> addr1 cleared & customer_profiles.default_address updated!
      const switched = await loyalty.updateCustomerAddress(db, USER_A, addr2.id, { isDefault: true });
      assert.equal(switched.isDefault, true);

      const listA = await loyalty.listCustomerAddresses(db, USER_A);
      assert.equal(listA.length, 2);
      assert.equal(listA[0].id, addr2.id);
      assert.equal(listA[0].isDefault, true);
      assert.equal(listA[1].id, addr1.id);
      assert.equal(listA[1].isDefault, false);

      profA = await db.query(
        "SELECT default_address FROM nari_identity.customer_profiles WHERE user_id = $1::uuid",
        [USER_A],
      );
      assert.equal(profA.rows[0].default_address, addr2.fullAddress);

      // Cross-user isolation: USER_B cannot update or delete USER_A's address
      await assert.rejects(
        () => loyalty.updateCustomerAddress(db, USER_B, addr2.id, { label: "Hacked" }),
        (err) => err instanceof loyalty.LoyaltyServiceError && err.status === 404 && err.code === "ADDRESS_NOT_FOUND",
      );
      await assert.rejects(
        () => loyalty.deleteCustomerAddress(db, USER_B, addr2.id),
        (err) => err instanceof loyalty.LoyaltyServiceError && err.status === 404 && err.code === "ADDRESS_NOT_FOUND",
      );
      assert.equal((await loyalty.listCustomerAddresses(db, USER_B)).length, 0);

      // Deleting default addr2 promotes addr1 and syncs profile
      const delRes = await loyalty.deleteCustomerAddress(db, USER_A, addr2.id);
      assert.equal(delRes.deletedId, addr2.id);
      assert.equal(delRes.newDefaultId, addr1.id);
      profA = await db.query(
        "SELECT default_address FROM nari_identity.customer_profiles WHERE user_id = $1::uuid",
        [USER_A],
      );
      assert.equal(profA.rows[0].default_address, addr1.fullAddress);

      // 7. Wishlist add / idempotent add / list / remove & cross-user isolation
      await loyalty.addCustomerWishlist(db, USER_A, "serum-ha.html");
      await loyalty.addCustomerWishlist(db, USER_A, "serum-ha.html"); // idempotent
      await loyalty.addCustomerWishlist(db, USER_A, "kem-chong-nang-nari.html");
      await loyalty.addCustomerWishlist(db, USER_B, "sua-rua-mat.html");

      const wishA = await loyalty.listCustomerWishlists(db, USER_A);
      assert.equal(wishA.length, 2);
      assert.equal((await loyalty.listCustomerWishlists(db, USER_B)).length, 1);

      const removed = await loyalty.removeCustomerWishlist(db, USER_A, "serum-ha.html");
      assert.equal(removed.removed, true);
      assert.equal((await loyalty.listCustomerWishlists(db, USER_A)).length, 1);

      // 8. Cart sync get/replace & cross-user isolation
      const savedCartA = await loyalty.replaceCustomerSyncedCart(db, USER_A, [
        { productSlug: "serum-ha.html", quantity: 2 },
        { productSlug: "serum-ha.html", quantity: 3 }, // merges to 5
        { slug: "toner-b5.html", quantity: 1 },
      ]);
      assert.equal(savedCartA.length, 2);
      const fetchedCartA = await loyalty.getCustomerSyncedCart(db, USER_A);
      assert.equal(fetchedCartA.find((i) => i.productSlug === "serum-ha.html")?.quantity, 5);
      assert.equal(fetchedCartA.find((i) => i.productSlug === "toner-b5.html")?.quantity, 1);
      assert.equal((await loyalty.getCustomerSyncedCart(db, USER_B)).length, 0);
    } finally {
      await pg.close();
    }
  },
);

test(
  "PGlite graceful 42P01 fallback when Wave P2b migration has not been applied yet",
  { skip: !PGLITE_PATH },
  async () => {
    const PGlite = loadPglite();
    const pg = new PGlite();
    const sqlFile = (name) => fs.readFileSync(path.join(__dirname, "../db/migrations", name), "utf8");

    try {
      await pg.exec(
        "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY);",
      );
      await pg.exec(sqlFile("202611160001_catalog_inventory.sql"));
      await pg.exec(sqlFile("202611170001_identity.sql"));
      await pg.exec(sqlFile("202611170002_catalog_runtime.sql"));
      await pg.exec(sqlFile("202611170003_catalog_reference_authoring.sql"));
      await pg.exec(sqlFile("202611180001_auth_ratelimit_customers.sql"));
      await pg.exec(sqlFile("202611180002_orders_fulfillment.sql"));
      // Intentionally DO NOT apply 202612010003_customer_loyalty_portal.sql

      await pg.exec("SET ROLE nari_catalog_runtime");
      const db = createPgDbAdapter(pg);
      const erpTypes = loadTs("src/lib/erp-types.ts");
      const loyalty = loadTs("src/lib/server/postgres-loyalty-service.ts", {
        "@/lib/erp-types": erpTypes,
      });

      // Must NOT throw and must NOT abort outer transaction!
      const txOk = await db.transaction(async (conn) => {
        const awarded = await loyalty.awardOrderDeliveredLoyaltyPoints(conn, {
          userId: USER_A,
          orderId: "ord-1",
          totalAmount: 100_000,
        });
        assert.equal(awarded, null);

        const revoked = await loyalty.revokeOrderReturnedLoyaltyPoints(conn, {
          userId: USER_A,
          orderId: "ord-1",
          totalAmount: 100_000,
        });
        assert.equal(revoked, null);

        // Verify outer transaction is still healthy (not 25P02 aborted)
        const probe = await conn.query("SELECT 1 AS alive");
        return probe.rows[0].alive;
      });
      assert.equal(txOk, 1);

      assert.deepEqual(await loyalty.getCustomerSyncedCart(db, USER_A), []);
      assert.deepEqual(await loyalty.replaceCustomerSyncedCart(db, USER_A, [{ productSlug: "serum-ha.html", quantity: 1 }]), []);
      assert.deepEqual(await loyalty.listCustomerLoyaltyLedger(db, USER_A, 10), []);
    } finally {
      await pg.close();
    }
  },
);

test("API routes /api/customer/addresses, /wishlist, /loyalty fail closed on auth disabled/unauth, enforce origin & 16KB body limit", async () => {
  const prevAuth = process.env.NARI_AUTH_ENABLED;

  try {
    const boundedBody = loadTs("src/lib/server/bounded-request-body.ts");
    const supabasePrincipal = loadTs("src/lib/server/supabase-principal.ts");
    const erpTypes = loadTs("src/lib/erp-types.ts");
    const loyaltyService = loadTs("src/lib/server/postgres-loyalty-service.ts", {
      "@/lib/erp-types": erpTypes,
    });
    const customerService = loadTs("src/lib/server/postgres-customer-service.ts", {
      "@/lib/erp-types": erpTypes,
    });

    let currentUser = { id: USER_A, email: "usera@narihome.vn", user_metadata: { full_name: "Lan A" } };
    const seenUserIds = [];

    const mockDb = {
      async query(sql, values) {
        if (values && values.length > 0) seenUserIds.push({ sql, values });
        if (sql.includes("FROM nari_identity.customer_profiles") && sql.startsWith("SELECT")) {
          return {
            rows: [
              {
                user_id: USER_A,
                email: "usera@narihome.vn",
                full_name: "Lan A",
                phone: "0901234567",
                default_address: "Q1",
                tier: "Silver",
                loyalty_points: 650,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
            ],
          };
        }
        if (sql.includes("FROM nari_identity.loyalty_ledger")) {
          return {
            rows: [
              {
                id: "loy-1",
                user_id: USER_A,
                order_id: "ord-1",
                delta_points: 650,
                balance_after: 650,
                reason: "Tích điểm đơn hàng NARI-01",
                idempotency_key: "order:ord-1:delivered",
                created_at: new Date().toISOString(),
              },
            ],
          };
        }
        if (sql.includes("FROM nari_identity.customer_addresses")) {
          return { rows: [] };
        }
        if (sql.includes("INSERT INTO nari_identity.customer_wishlists")) {
          return { rows: [] };
        }
        if (sql.includes("FROM nari_identity.customer_wishlists")) {
          return {
            rows: [
              { user_id: USER_A, product_slug: "serum-ha.html", created_at: new Date().toISOString() },
            ],
          };
        }
        if (sql.includes("DELETE FROM nari_identity.customer_wishlists")) {
          return { rows: [{ product_slug: "serum-ha.html" }] };
        }
        return { rows: [] };
      },
      async transaction(op) {
        return op({
          query: async (sql, values) => {
            if (sql.includes("SELECT count(*)")) return { rows: [{ cnt: 0 }] };
            if (sql.includes("INSERT INTO nari_identity.customer_addresses")) {
              return {
                rows: [
                  {
                    id: values[0],
                    user_id: values[1],
                    label: values[2],
                    recipient_name: values[3],
                    recipient_phone: values[4],
                    province: values[5],
                    district: values[6],
                    ward: values[7],
                    street_address: values[8],
                    is_default: values[9],
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                  },
                ],
              };
            }
            return { rows: [] };
          },
        });
      },
    };

    const sessionStub = {
      readSupabaseSessionConfig: () => ({
        url: "https://proj.supabase.co",
        key: "sb_publishable_1234567890abcdef",
        origin: "https://narihome.test",
      }),
      sessionResponse: (_t, body, status = 200) => NextResponse.json(body, { status }),
      createSupabaseSession: () => ({
        response: NextResponse.json({}),
        config: { origin: "https://narihome.test" },
        client: {
          auth: {
            getUser: async () => ({ data: { user: currentUser }, error: null }),
          },
        },
      }),
    };

    const commonStubs = {
      "next/server": { NextResponse },
      "@/lib/server/bounded-request-body": boundedBody,
      "@/lib/server/postgres-database": { getPostgresDatabase: () => mockDb },
      "@/lib/server/postgres-loyalty-service": loyaltyService,
      "@/lib/server/postgres-customer-service": customerService,
      "@/lib/server/supabase-principal": supabasePrincipal,
      "@/lib/server/supabase-session": sessionStub,
    };

    const addressesRoute = loadTs("src/app/api/customer/addresses/route.ts", commonStubs);
    const wishlistRoute = loadTs("src/app/api/customer/wishlist/route.ts", commonStubs);
    const loyaltyRoute = loadTs("src/app/api/customer/loyalty/route.ts", commonStubs);

    // 1. Fail closed (401) when NARI_AUTH_ENABLED !== "true"
    process.env.NARI_AUTH_ENABLED = "false";
    assert.equal((await addressesRoute.GET(new NextRequest("https://narihome.test/api/customer/addresses"))).status, 401);
    assert.equal((await wishlistRoute.GET(new NextRequest("https://narihome.test/api/customer/wishlist"))).status, 401);
    assert.equal((await loyaltyRoute.GET(new NextRequest("https://narihome.test/api/customer/loyalty"))).status, 401);

    // 2. Enable auth, verify unauthenticated -> 401
    process.env.NARI_AUTH_ENABLED = "true";
    currentUser = null;
    assert.equal((await addressesRoute.GET(new NextRequest("https://narihome.test/api/customer/addresses"))).status, 401);
    assert.equal((await wishlistRoute.GET(new NextRequest("https://narihome.test/api/customer/wishlist"))).status, 401);
    assert.equal((await loyaltyRoute.GET(new NextRequest("https://narihome.test/api/customer/loyalty"))).status, 401);

    // 3. Authenticated user checks
    currentUser = { id: USER_A, email: "usera@narihome.vn", user_metadata: { full_name: "Lan A" } };

    // Bad origin -> 403
    assert.equal(
      (
        await addressesRoute.POST(
          new NextRequest("https://narihome.test/api/customer/addresses", {
            method: "POST",
            headers: { Origin: "https://evil.test", "Content-Type": "application/json" },
            body: JSON.stringify({ recipientName: "Lan A", recipientPhone: "0901234567", streetAddress: "123 Lê Lợi" }),
          }),
        )
      ).status,
      403,
    );

    // Oversized body (> 16KB) -> 413
    assert.equal(
      (
        await wishlistRoute.POST(
          new NextRequest("https://narihome.test/api/customer/wishlist", {
            method: "POST",
            headers: { Origin: "https://narihome.test", "Content-Type": "application/json" },
            body: JSON.stringify({ productSlug: "a".repeat(20 * 1024) }),
          }),
        )
      ).status,
      413,
    );

    // Valid POST address -> 201, scoped strictly to USER_A even if body passes userId: USER_B
    const createAddrRes = await addressesRoute.POST(
      new NextRequest("https://narihome.test/api/customer/addresses", {
        method: "POST",
        headers: { Origin: "https://narihome.test", "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: USER_B, // Must be ignored!
          recipientName: "Lan A",
          recipientPhone: "0901234567",
          streetAddress: "123 Lê Lợi",
        }),
      }),
    );
    assert.equal(createAddrRes.status, 201);
    const createdAddrJson = await createAddrRes.json();
    assert.equal(createdAddrJson.address.userId, USER_A);

    // Valid POST & DELETE wishlist
    const wishPostRes = await wishlistRoute.POST(
      new NextRequest("https://narihome.test/api/customer/wishlist", {
        method: "POST",
        headers: { Origin: "https://narihome.test", "Content-Type": "application/json" },
        body: JSON.stringify({ productSlug: "serum-ha.html" }),
      }),
    );
    assert.equal(wishPostRes.status, 201);

    const wishDelRes = await wishlistRoute.DELETE(
      new NextRequest("https://narihome.test/api/customer/wishlist?slug=serum-ha.html", {
        method: "DELETE",
        headers: { Origin: "https://narihome.test" },
      }),
    );
    assert.equal(wishDelRes.status, 200);
    assert.equal((await wishDelRes.json()).removed, true);

    // Valid GET loyalty returns tier, points, progression & ledger
    const loyaltyRes = await loyaltyRoute.GET(new NextRequest("https://narihome.test/api/customer/loyalty?limit=10"));
    assert.equal(loyaltyRes.status, 200);
    const loyaltyJson = await loyaltyRes.json();
    assert.equal(loyaltyJson.loyalty.tier, "Silver");
    assert.equal(loyaltyJson.loyalty.points, 650);
    assert.equal(loyaltyJson.loyalty.nextTier, "Gold");
    assert.equal(loyaltyJson.loyalty.pointsToNextTier, 850);
    assert.equal(loyaltyJson.ledger.length, 1);
  } finally {
    if (prevAuth === undefined) delete process.env.NARI_AUTH_ENABLED;
    else process.env.NARI_AUTH_ENABLED = prevAuth;
  }
});
