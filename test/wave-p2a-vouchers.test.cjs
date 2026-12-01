/* eslint-disable @typescript-eslint/no-require-imports -- Wave P2A Promotions & Vouchers PGlite ACID/RLS test suite */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest, NextResponse } = require("next/server");
const { PGLITE_PATH, loadPglite } = require("./pglite-helper.cjs");

function loadTs(relativePath, stubs = {}) {
  const fullPath = path.resolve(__dirname, "..", relativePath);
  const source = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const localRequire = require("node:module").createRequire(fullPath);
  const requireModule = (specifier) => {
    if (specifier === "server-only") return {};
    if (Object.hasOwn(stubs, specifier)) return stubs[specifier];
    if (specifier.startsWith("@/")) {
      const base = path.resolve(__dirname, "..", "src", specifier.slice(2));
      const resolved = fs.existsSync(`${base}.ts`)
        ? `src/${specifier.slice(2)}.ts`
        : `src/${specifier.slice(2)}.tsx`;
      return loadTs(resolved, stubs);
    }
    return localRequire(specifier);
  };
  new Function("require", "module", "exports", outputText)(requireModule, mod, mod.exports);
  return mod.exports;
}

function sqlFile(filename) {
  return fs.readFileSync(path.join(__dirname, "..", "db", "migrations", filename), "utf8");
}

function createPgliteAdapter(pg) {
  return {
    query(sql, values) {
      return pg.query(sql, values ? [...values] : undefined);
    },
    async transaction(operation) {
      await pg.exec("BEGIN");
      try {
        const result = await operation({
          query(sql, values) {
            return pg.query(sql, values ? [...values] : undefined);
          },
        });
        await pg.exec("COMMIT");
        return result;
      } catch (error) {
        try {
          await pg.exec("ROLLBACK");
        } catch {
          // Ignore rollback failure when transaction already aborted.
        }
        throw error;
      }
    },
  };
}

async function setupPromotionsDb({ applyPromotionsMigration = true } = {}) {
  const PGlite = loadPglite();
  const pg = new PGlite();

  await pg.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
  `);

  await pg.exec(sqlFile("202611160001_catalog_inventory.sql"));
  await pg.exec(sqlFile("202611170001_identity.sql"));
  await pg.exec(sqlFile("202611170002_catalog_runtime.sql"));
  await pg.exec(sqlFile("202611170003_catalog_reference_authoring.sql"));
  await pg.exec(sqlFile("202611180002_orders_fulfillment.sql"));

  if (applyPromotionsMigration) {
    await pg.exec(sqlFile("202612010002_promotions_vouchers.sql"));
    // Verify migration is strictly idempotent when applied a second time.
    await pg.exec(sqlFile("202612010002_promotions_vouchers.sql"));
  }

  await pg.exec(`
    INSERT INTO auth.users (id)
    VALUES
      ('11111111-1111-4111-8111-111111111111'),
      ('22222222-2222-4222-8222-222222222222'),
      ('33333333-3333-4333-8333-333333333333');

    INSERT INTO nari_catalog.sources (id, verification_state, scope)
    VALUES ('src-merchant', 'merchant', 'catalog');

    INSERT INTO nari_catalog.brands (id, slug, name, is_demo, source_id)
    VALUES ('brand-1', 'nari-lab', 'Nari Lab', false, 'src-merchant');

    INSERT INTO nari_catalog.categories (id, slug, name, display_order, is_demo, source_id)
    VALUES ('cat-1', 'cham-soc-da', 'Cham soc da', 1, false, 'src-merchant');

    INSERT INTO nari_catalog.branches (id, code, name, address, city, district, phone, supports_nowfree_2h, is_active, is_demo, source_id)
    VALUES ('branch-hcm-01', 'HCM01', 'Nari Home Q1', '123 Le Loi', 'Ho Chi Minh', 'Quan 1', '0901234567', true, true, false, 'src-merchant');

    INSERT INTO nari_catalog.products (id, sku, slug, name, brand_id, category_id, price, market_price, is_demo, source_id)
    VALUES
      ('prod-1', 'NARI-001', 'serum-duong-am-nari.html', 'Serum Duong Am Nari 30ml', 'brand-1', 'cat-1', 350000, 420000, false, 'src-merchant'),
      ('prod-2', 'NARI-002', 'sua-rua-mat-nari.html', 'Sua Rua Mat Nari 100ml', 'brand-1', 'cat-1', 180000, 220000, false, 'src-merchant');

    INSERT INTO nari_orders.orders (
      id, order_code, user_id, branch_id, recipient_name, recipient_phone,
      shipping_address, delivery_type, payment_method, subtotal, shipping_fee, discount_amount, total_amount
    )
    VALUES
      ('ord-1', 'NR-001', '11111111-1111-4111-8111-111111111111', 'branch-hcm-01', 'Khach 1', '0901111111', '1 Le Loi', 'NariNow 2H', 'cod', 500000, 0, 0, 500000),
      ('ord-2', 'NR-002', '11111111-1111-4111-8111-111111111111', 'branch-hcm-01', 'Khach 1', '0901111111', '1 Le Loi', 'NariNow 2H', 'cod', 500000, 0, 0, 500000),
      ('ord-3', 'NR-003', '22222222-2222-4222-8222-222222222222', 'branch-hcm-01', 'Khach 2', '0902222222', '2 Le Loi', 'NariNow 2H', 'cod', 500000, 0, 0, 500000),
      ('ord-4', 'NR-004', '33333333-3333-4333-8333-333333333333', 'branch-hcm-01', 'Khach 3', '0903333333', '3 Le Loi', 'NariNow 2H', 'cod', 500000, 0, 0, 500000);
  `);

  await pg.exec("SET ROLE nari_catalog_runtime");
  const roleRes = await pg.query("SELECT current_user");
  assert.equal(roleRes.rows[0].current_user, "nari_catalog_runtime");

  return { pg, db: createPgliteAdapter(pg) };
}

const promotionService = loadTs("src/lib/server/postgres-promotion-service.ts");

test("computeVoucherDiscountAmount uses pure integer VND math with percent cap and subtotal floor", () => {
  assert.equal(
    promotionService.computeVoucherDiscountAmount(
      { discountType: "percent", discountValue: 15, maxDiscountAmount: 50000 },
      500000,
    ),
    50000,
  );
  assert.equal(
    promotionService.computeVoucherDiscountAmount(
      { discountType: "percent", discountValue: 15, maxDiscountAmount: 50000 },
      250001,
    ),
    37500,
  );
  assert.equal(
    promotionService.computeVoucherDiscountAmount(
      { discountType: "percent", discountValue: 100, maxDiscountAmount: null },
      123456,
    ),
    123456,
  );
  assert.equal(
    promotionService.computeVoucherDiscountAmount(
      { discountType: "fixed", discountValue: 80000, maxDiscountAmount: null },
      200000,
    ),
    80000,
  );
  assert.equal(
    promotionService.computeVoucherDiscountAmount(
      { discountType: "fixed", discountValue: 80000, maxDiscountAmount: null },
      45000,
    ),
    45000,
  );
  assert.equal(
    promotionService.computeVoucherDiscountAmount(
      { discountType: "fixed", discountValue: 50000, maxDiscountAmount: null },
      0,
    ),
    0,
  );
});

test(
  "PGlite RLS + voucher preview: percent cap, fixed discount, min order, expired, and inactive rejection",
  { skip: !PGLITE_PATH },
  async () => {
    const { pg, db } = await setupPromotionsDb();
    try {
      const now = Date.now();
      const pastStart = new Date(now - 3600_000).toISOString();
      const futureEnd = new Date(now + 3600_000).toISOString();

      const pct = await promotionService.createAdminVoucher(db, {
        code: "silk20",
        title: "Giảm 20% tối đa 60K",
        discountType: "percent",
        discountValue: 20,
        maxDiscountAmount: 60000,
        minOrderAmount: 300000,
        usageLimit: 10,
        perUserLimit: 1,
        startsAt: pastStart,
        endsAt: futureEnd,
        isActive: true,
        isPublic: true,
      });
      assert.equal(pct.code, "SILK20");

      const fixed = await promotionService.createAdminVoucher(db, {
        code: "NARI50K",
        title: "Giảm trực tiếp 50K",
        discountType: "fixed",
        discountValue: 50000,
        minOrderAmount: 200000,
        startsAt: pastStart,
        endsAt: futureEnd,
        isActive: true,
        isPublic: false,
      });
      assert.equal(fixed.isPublic, false);

      await promotionService.createAdminVoucher(db, {
        code: "EXPIRED10",
        title: "Mã đã hết hạn",
        discountType: "percent",
        discountValue: 10,
        startsAt: new Date(now - 7200_000).toISOString(),
        endsAt: new Date(now - 1000).toISOString(),
        isActive: true,
        isPublic: true,
      });

      const inactive = await promotionService.createAdminVoucher(db, {
        code: "OFF20",
        title: "Mã tạm ngưng",
        discountType: "fixed",
        discountValue: 20000,
        startsAt: pastStart,
        endsAt: futureEnd,
        isActive: false,
        isPublic: true,
      });
      assert.equal(inactive.isActive, false);

      // Percent voucher with cap (20% of 500k = 100k -> capped at 60k)
      const qPct = await promotionService.previewVoucherQuote(db, {
        code: "  silk20 ",
        subtotal: 500000,
      });
      assert.equal(qPct.valid, true);
      assert.equal(qPct.discountAmount, 60000);

      // Min order rejection
      const qMin = await promotionService.previewVoucherQuote(db, {
        code: "SILK20",
        subtotal: 250000,
      });
      assert.equal(qMin.valid, false);
      assert.equal(qMin.errorCode, "VOUCHER_MIN_ORDER_NOT_MET");

      // Fixed voucher
      const qFixed = await promotionService.previewVoucherQuote(db, {
        code: "NARI50K",
        subtotal: 250000,
      });
      assert.equal(qFixed.valid, true);
      assert.equal(qFixed.discountAmount, 50000);

      // Expired rejection
      const qExpired = await promotionService.previewVoucherQuote(db, {
        code: "EXPIRED10",
        subtotal: 500000,
      });
      assert.equal(qExpired.valid, false);
      assert.equal(qExpired.errorCode, "VOUCHER_EXPIRED");

      // Inactive rejection
      const qInactive = await promotionService.previewVoucherQuote(db, {
        code: "OFF20",
        subtotal: 500000,
      });
      assert.equal(qInactive.valid, false);
      assert.equal(qInactive.errorCode, "VOUCHER_INACTIVE");

      // Public listing excludes private, expired, and inactive vouchers
      const publicVouchers = await promotionService.listPublicActiveVouchers(db);
      assert.deepEqual(
        publicVouchers.map((v) => v.code),
        ["SILK20"],
      );

      // Update voucher via updateAdminVoucher
      const reactivated = await promotionService.updateAdminVoucher(db, inactive.id, {
        isActive: true,
        title: "Mã đã mở lại",
      });
      assert.equal(reactivated.isActive, true);
      assert.equal(reactivated.title, "Mã đã mở lại");

      // Verify anon role cannot read nari_orders.vouchers
      await pg.exec("RESET ROLE");
      await pg.exec("SET ROLE anon");
      await assert.rejects(() => pg.query("SELECT * FROM nari_orders.vouchers"));
      await pg.exec("RESET ROLE");
      await pg.exec("SET ROLE nari_catalog_runtime");
    } finally {
      await pg.close();
    }
  },
);

test(
  "PGlite ACID redemption: per_user_limit, usage_limit exhaustion (409), and idempotent release restoring quota",
  { skip: !PGLITE_PATH },
  async () => {
    const { pg, db } = await setupPromotionsDb();
    try {
      const now = Date.now();
      await promotionService.createAdminVoucher(db, {
        code: "VIP2SLOTS",
        title: "Voucher giới hạn 2 suất",
        discountType: "fixed",
        discountValue: 75000,
        minOrderAmount: 100000,
        usageLimit: 2,
        perUserLimit: 1,
        startsAt: new Date(now - 3600_000).toISOString(),
        endsAt: new Date(now + 3600_000).toISOString(),
      });

      // Order 1 by User 1 succeeds
      const r1 = await db.transaction((conn) =>
        promotionService.redeemVoucherInOrderTx(conn, {
          code: "VIP2SLOTS",
          subtotal: 500000,
          orderId: "ord-1",
          userId: "11111111-1111-4111-8111-111111111111",
          phone: "0901111111",
        }),
      );
      assert.equal(r1.code, "VIP2SLOTS");
      assert.equal(r1.discountAmount, 75000);

      // Order 2 by SAME User 1 rejected by per_user_limit (409)
      await assert.rejects(
        () =>
          db.transaction((conn) =>
            promotionService.redeemVoucherInOrderTx(conn, {
              code: "VIP2SLOTS",
              subtotal: 500000,
              orderId: "ord-2",
              userId: "11111111-1111-4111-8111-111111111111",
              phone: "0901111111",
            }),
          ),
        (err) =>
          err instanceof promotionService.PromotionError &&
          err.status === 409 &&
          err.code === "VOUCHER_PER_USER_LIMIT_REACHED",
      );

      // Also blocked by phone-only match for guest checkout
      const phoneQuote = await promotionService.previewVoucherQuote(db, {
        code: "VIP2SLOTS",
        subtotal: 500000,
        phone: "0901111111",
      });
      assert.equal(phoneQuote.valid, false);
      assert.equal(phoneQuote.errorCode, "VOUCHER_PER_USER_LIMIT_REACHED");

      // Order 3 by User 2 consumes the 2nd (final) slot
      const r3 = await db.transaction((conn) =>
        promotionService.redeemVoucherInOrderTx(conn, {
          code: "VIP2SLOTS",
          subtotal: 500000,
          orderId: "ord-3",
          userId: "22222222-2222-4222-8222-222222222222",
          phone: "0902222222",
        }),
      );
      assert.equal(r3.discountAmount, 75000);

      // Order 4 by User 3 fails with 409 VOUCHER_EXHAUSTED
      await assert.rejects(
        () =>
          db.transaction((conn) =>
            promotionService.redeemVoucherInOrderTx(conn, {
              code: "VIP2SLOTS",
              subtotal: 500000,
              orderId: "ord-4",
              userId: "33333333-3333-4333-8333-333333333333",
              phone: "0903333333",
            }),
          ),
        (err) =>
          err instanceof promotionService.PromotionError &&
          err.status === 409 &&
          err.code === "VOUCHER_EXHAUSTED",
      );

      // Release Order 3 -> restores quota from 2 back to 1
      const relFirst = await db.transaction((conn) =>
        promotionService.releaseVoucherRedemptionInOrderTx(conn, { orderId: "ord-3" }),
      );
      assert.equal(relFirst.released, true);
      assert.equal(relFirst.discountAmount, 75000);

      // Calling release a second time is strictly idempotent (does not decrement twice)
      const relSecond = await db.transaction((conn) =>
        promotionService.releaseVoucherRedemptionInOrderTx(conn, { orderId: "ord-3" }),
      );
      assert.equal(relSecond.released, false);

      const adminList = await promotionService.listAdminVouchers(db);
      assert.equal(adminList[0].usedCount, 1);

      // Now Order 4 by User 3 succeeds using the restored slot!
      const r4 = await db.transaction((conn) =>
        promotionService.redeemVoucherInOrderTx(conn, {
          code: "VIP2SLOTS",
          subtotal: 500000,
          orderId: "ord-4",
          userId: "33333333-3333-4333-8333-333333333333",
          phone: "0903333333",
        }),
      );
      assert.equal(r4.discountAmount, 75000);

      const afterList = await promotionService.listAdminVouchers(db);
      assert.equal(afterList[0].usedCount, 2);
    } finally {
      await pg.close();
    }
  },
);

test(
  "PGlite Flash Sale upsert, active window filtering, and graceful PG 42P01 fallback before migration",
  { skip: !PGLITE_PATH },
  async () => {
    // 1) Pre-migration DB: list helpers return [] and release is safe no-op inside TX
    const pre = await setupPromotionsDb({ applyPromotionsMigration: false });
    try {
      assert.deepEqual(await promotionService.listPublicActiveVouchers(pre.db), []);
      assert.deepEqual(await promotionService.listActiveFlashSales(pre.db), []);
      const noopRelease = await pre.db.transaction(async (conn) => {
        const res = await promotionService.releaseVoucherRedemptionInOrderTx(conn, { orderId: "ord-1" });
        // Ensure outer transaction is NOT aborted after graceful no-op
        const check = await conn.query("SELECT 1 AS ok");
        assert.equal(check.rows[0].ok, 1);
        return res;
      });
      assert.equal(noopRelease.released, false);
    } finally {
      await pre.pg.close();
    }

    // 2) Full migrated DB: Flash Sale CRUD + active window filtering
    const { pg, db } = await setupPromotionsDb({ applyPromotionsMigration: true });
    try {
      const now = Date.now();
      const liveSale = await promotionService.upsertAdminFlashSale(db, {
        slug: "flash-live-12h",
        title: "Flash Sale 12H Trưa",
        startsAt: new Date(now - 1800_000).toISOString(),
        endsAt: new Date(now + 1800_000).toISOString(),
        isActive: true,
        items: [
          { productId: "prod-1", salePrice: 249000, stockLimit: 30 },
          { productId: "prod-2", salePrice: 129000, stockLimit: 50 },
        ],
      });
      assert.equal(liveSale.items.length, 2);
      assert.equal(liveSale.items[0].productId, "prod-2"); // ordered by sale_price ASC
      assert.equal(liveSale.items[0].sku, "NARI-002");

      // Upcoming flash sale (excluded from active)
      await promotionService.upsertAdminFlashSale(db, {
        slug: "flash-upcoming",
        title: "Flash Sale Ngày Mai",
        startsAt: new Date(now + 3600_000).toISOString(),
        endsAt: new Date(now + 7200_000).toISOString(),
        isActive: true,
        items: [{ productId: "prod-1", salePrice: 239000, stockLimit: 10 }],
      });

      // Inactive flash sale within window (excluded from active)
      await promotionService.upsertAdminFlashSale(db, {
        slug: "flash-paused",
        title: "Flash Sale Tạm Tắt",
        startsAt: new Date(now - 1800_000).toISOString(),
        endsAt: new Date(now + 1800_000).toISOString(),
        isActive: false,
      });

      const allAdmin = await promotionService.listAdminFlashSales(db);
      assert.equal(allAdmin.length, 3);

      const activeOnly = await promotionService.listActiveFlashSales(db);
      assert.equal(activeOnly.length, 1);
      assert.equal(activeOnly[0].slug, "flash-live-12h");
      assert.equal(activeOnly[0].items.length, 2);

      // Update liveSale items (removing prod-2, keeping prod-1 with updated price)
      const updatedSale = await promotionService.upsertAdminFlashSale(db, {
        id: liveSale.id,
        slug: "flash-live-12h",
        title: "Flash Sale 12H Cập Nhật",
        startsAt: liveSale.startsAt,
        endsAt: liveSale.endsAt,
        isActive: true,
        items: [{ productId: "prod-1", salePrice: 219000, stockLimit: 25 }],
      });
      assert.equal(updatedSale.title, "Flash Sale 12H Cập Nhật");
      assert.equal(updatedSale.items.length, 1);
      assert.equal(updatedSale.items[0].salePrice, 219000);
    } finally {
      await pg.close();
    }
  },
);

test("Admin /api/admin/vouchers fails closed (401) when NARI_ERP_ADMIN_ENABLED is unset", async () => {
  const prevFlag = process.env.NARI_ERP_ADMIN_ENABLED;
  delete process.env.NARI_ERP_ADMIN_ENABLED;
  try {
    const adminRoute = loadTs("src/app/api/admin/vouchers/route.ts", {
      "next/server": { NextResponse },
    });

    const getRes = await adminRoute.GET(new NextRequest("https://narihome.test/api/admin/vouchers"));
    assert.equal(getRes.status, 401);

    const postRes = await adminRoute.POST(
      new NextRequest("https://narihome.test/api/admin/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: "TEST10", title: "Test", discountType: "percent", discountValue: 10 }),
      }),
    );
    assert.equal(postRes.status, 401);

    const patchRes = await adminRoute.PATCH(
      new NextRequest("https://narihome.test/api/admin/vouchers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "vch-1", isActive: false }),
      }),
    );
    assert.equal(patchRes.status, 401);
  } finally {
    if (prevFlag === undefined) delete process.env.NARI_ERP_ADMIN_ENABLED;
    else process.env.NARI_ERP_ADMIN_ENABLED = prevFlag;
  }
});

test("Public /api/vouchers enforces 16KB body bound and returns structured quote responses", async () => {
  const publicRoute = loadTs("src/app/api/vouchers/route.ts", {
    "next/server": { NextResponse },
    "@/lib/server/postgres-database": {
      getPostgresDatabase: () => ({}),
    },
    "@/lib/server/postgres-promotion-service": {
      ...promotionService,
      listPublicActiveVouchers: async () => [],
      listActiveFlashSales: async () => [],
      previewVoucherQuote: async (_db, input) => {
        if (input.code === "SILK15") {
          return {
            valid: true,
            discountAmount: 45000,
            errorCode: null,
            errorMessage: null,
            voucher: {
              id: "vch-1",
              code: "SILK15",
              title: "Giảm 15%",
              description: "",
              discountType: "percent",
              discountValue: 15,
              maxDiscountAmount: 50000,
              minOrderAmount: 0,
              usageLimit: 100,
              usedCount: 1,
              perUserLimit: 1,
              startsAt: new Date().toISOString(),
              endsAt: null,
              isActive: true,
              isPublic: true,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          };
        }
        return {
          valid: false,
          discountAmount: 0,
          voucher: null,
          errorCode: "VOUCHER_EXHAUSTED",
          errorMessage: "Mã giảm giá đã hết lượt sử dụng.",
        };
      },
    },
  });

  const getRes = await publicRoute.GET();
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  assert.equal(getBody.ok, true);
  assert.deepEqual(getBody.vouchers, []);
  assert.deepEqual(getBody.flashSales, []);

  // Valid quote
  const okRes = await publicRoute.POST(
    new NextRequest("https://narihome.test/api/vouchers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "SILK15", subtotal: 300000 }),
    }),
  );
  assert.equal(okRes.status, 200);
  const okBody = await okRes.json();
  assert.equal(okBody.ok, true);
  assert.equal(okBody.discountAmount, 45000);
  assert.equal(okBody.code, "SILK15");

  // Exhausted quote -> 409
  const exhaustedRes = await publicRoute.POST(
    new NextRequest("https://narihome.test/api/vouchers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "EMPTY", subtotal: 300000 }),
    }),
  );
  assert.equal(exhaustedRes.status, 409);

  // Oversized (>16KB) -> 413
  const hugePayload = JSON.stringify({ code: "SILK15", subtotal: 300000, pad: "x".repeat(20 * 1024) });
  const largeRes = await publicRoute.POST(
    new NextRequest("https://narihome.test/api/vouchers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: hugePayload,
    }),
  );
  assert.equal(largeRes.status, 413);
});
