/* eslint-disable @typescript-eslint/no-require-imports -- full cross-wave PGlite E2E integration test */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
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

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const STAFF_ID = "22222222-2222-4222-8222-222222222222";
const CUSTOMER_ID = "33333333-3333-4333-8333-333333333333";

test(
  "Full Cross-Wave E2E (P1.5 + P2 + P3): Staff RPC, Branches, Stock Transfer, Voucher Order, Manual Payment, Delivered Loyalty, Verified Review, RMA, Analytics & Return Rollback",
  { skip: !PGLITE_PATH },
  async () => {
    const PGlite = loadPglite();
    const pg = new PGlite();
    const sqlFile = (name) => fs.readFileSync(path.join(__dirname, "../db/migrations", name), "utf8");

    try {
      await pg.exec(`
        CREATE ROLE anon;
        CREATE ROLE authenticated;
        CREATE ROLE service_role;
        CREATE SCHEMA auth;
        CREATE TABLE auth.users (id uuid PRIMARY KEY);
      `);

      // Apply ALL migrations in canonical order (Core + Identity + Wave 3 + Wave 4 P1.5/P2/P3)
      for (const file of [
        "202611160001_catalog_inventory.sql",
        "202611170001_identity.sql",
        "202611170002_catalog_runtime.sql",
        "202611170003_catalog_reference_authoring.sql",
        "202611180001_auth_ratelimit_customers.sql",
        "202611180002_orders_fulfillment.sql",
        "202612010001_backoffice_staff_branches.sql",
        "202612010002_promotions_vouchers.sql",
        "202612010003_customer_loyalty_portal.sql",
        "202612010004_reviews_qa_warranty_variants.sql",
      ]) {
        await pg.exec(sqlFile(file));
      }

      // Seed auth users, initial admin, brand, category, flagship branch, product, stock, customer profile
      await pg.exec(`
        INSERT INTO auth.users (id) VALUES ('${ADMIN_ID}'), ('${STAFF_ID}'), ('${CUSTOMER_ID}');
        INSERT INTO nari_identity.provisioned_identities (user_id, role, active, full_name, branch_id, email)
        VALUES ('${ADMIN_ID}', 'admin', true, 'Super Admin', NULL, 'admin@narihome.io.vn');
        INSERT INTO nari_identity.customer_profiles (user_id, email, full_name, phone, tier, loyalty_points)
        VALUES ('${CUSTOMER_ID}', 'khach@narihome.io.vn', 'Nguyễn Lan Anh', '0909123456', 'Member', 0);
        INSERT INTO nari_catalog.brands (id, slug, name) VALUES ('brand-1', 'nari-lab', 'Nari Lab');
        INSERT INTO nari_catalog.categories (id, slug, name) VALUES ('cat-1', 'cham-soc-da.html', 'Chăm sóc da');
        INSERT INTO nari_catalog.branches (id, code, name, address, city, district, phone, supports_nowfree_2h, is_active, is_demo)
        VALUES ('branch-q1', 'HCMQ1', 'Nari Home Quận 1', '123 Lê Lợi', 'TP. Hồ Chí Minh', 'Quận 1', '18006324', true, true, false);
        INSERT INTO nari_catalog.products (id, sku, slug, name, brand_id, category_id, price, market_price)
        VALUES ('prod-1', 'NARI-SRM-001', 'serum-ha-b5.html', 'Serum HA B5 Phục Hồi', 'brand-1', 'cat-1', 500000, 600000);
        INSERT INTO nari_catalog.inventory_balances (branch_id, product_id, total_stock, reserved_stock, reorder_point)
        VALUES ('branch-q1', 'prod-1', 20, 0, 5);
      `);

      // Switch to least-privilege runtime role!
      await pg.exec("SET ROLE nari_catalog_runtime");
      const db = {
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

      const backoffice = loadTs("src/lib/server/postgres-backoffice-service.ts");
      const promotions = loadTs("src/lib/server/postgres-promotion-service.ts");
      const orders = loadTs("src/lib/server/postgres-order-service.ts");
      const loyalty = loadTs("src/lib/server/postgres-loyalty-service.ts");
      const reviews = loadTs("src/lib/server/postgres-reviews-service.ts");
      const warranty = loadTs("src/lib/server/postgres-warranty-service.ts");
      const analytics = loadTs("src/lib/server/postgres-analytics-service.ts");

      // 1. P1.5: Create 2nd branch, provision staff via RPC, transfer 5 units HCMQ1 -> HCMQ7
      const br2 = await backoffice.createPostgresAdminBranch(db, {
        code: "HCMQ7",
        name: "Nari Home Quận 7",
        address: "88 Nguyễn Văn Linh",
        city: "TP. Hồ Chí Minh",
        district: "Quận 7",
        phone: "02837778888",
        supportsNowfree2h: true,
      });
      assert.equal(br2.code, "HCMQ7");

      const staffRes = await backoffice.managePostgresAdminStaff(db, {
        actorUserId: ADMIN_ID,
        targetUserId: STAFF_ID,
        action: "create",
        role: "warehouse_staff",
        fullName: "Nhân Viên Kho Q7",
        branchId: br2.id,
        email: "khoq7@narihome.io.vn",
        phone: "0908111222",
      });
      assert.equal(staffRes.branchId, br2.id);

      await backoffice.transferPostgresAdminInventoryStock(db, {
        sku: "NARI-SRM-001",
        fromBranchId: "branch-q1",
        toBranchId: br2.id,
        quantity: 5,
        actorId: "admin@narihome.io.vn",
      });

      // 2. P2-A: Create voucher NARI20 (20% off, cap 100,000, usage_limit = 1)
      await promotions.createAdminVoucher(db, {
        code: "NARI20",
        title: "Giảm 20% tối đa 100K",
        discountType: "percent",
        discountValue: 20,
        maxDiscountAmount: 100000,
        minOrderAmount: 300000,
        usageLimit: 1,
        perUserLimit: 1,
      });

      // 3. P2-B: Customer saves default 3-level address & wishlist
      const addr = await loyalty.createCustomerAddress(db, CUSTOMER_ID, {
        label: "Nhà riêng",
        recipientName: "Nguyễn Lan Anh",
        recipientPhone: "0909123456",
        province: "TP. Hồ Chí Minh",
        district: "Quận 7",
        ward: "Tân Phong",
        streetAddress: "12 Đường Số 1",
        isDefault: true,
      });
      assert.equal(addr.isDefault, true);
      await loyalty.addCustomerWishlist(db, CUSTOMER_ID, "serum-ha-b5.html");

      // 4. Create Order #1 with voucher NARI20 at branch Q7 (2 * 500,000 = 1,000,000; -100,000 voucher; free 2H ship = 900,000)
      const order1 = await orders.createPostgresOrder(db, {
        idempotencyKey: "e2e-order-voucher-001",
        userId: CUSTOMER_ID,
        branchId: br2.id,
        recipientName: "Nguyễn Lan Anh",
        recipientPhone: "0909123456",
        shippingAddress: addr.fullAddress,
        deliveryType: "NariNow 2H",
        paymentMethod: "vietqr",
        voucherCode: "NARI20",
        items: [{ sku: "NARI-SRM-001", quantity: 2 }],
      });
      assert.equal(order1.order.subtotal, 1000000);
      assert.equal(order1.order.discountAmount, 100000);
      assert.equal(order1.order.shippingFee, 0);
      assert.equal(order1.order.totalAmount, 900000);

      // Exhausted voucher must reject 2nd order with 409 VOUCHER_EXHAUSTED
      await assert.rejects(
        () =>
          orders.createPostgresOrder(db, {
            idempotencyKey: "e2e-order-voucher-002",
            userId: CUSTOMER_ID,
            branchId: br2.id,
            recipientName: "Nguyễn Lan Anh",
            recipientPhone: "0909123456",
            shippingAddress: addr.fullAddress,
            deliveryType: "NariNow 2H",
            paymentMethod: "cod",
            voucherCode: "NARI20",
            items: [{ sku: "NARI-SRM-001", quantity: 1 }],
          }),
        (err) => err.code === "VOUCHER_EXHAUSTED" && err.status === 409,
      );

      // 5. P1.5-C: Manual VietQR payment confirmation + Order fulfillment to delivered -> Auto Loyalty Points!
      const paidOrder = await backoffice.confirmPostgresAdminOrderPayment(db, {
        orderId: order1.order.id,
        expectedVersion: order1.order.version,
        paymentReference: "VCB-998877",
        actorId: "admin@narihome.io.vn",
      });
      assert.equal(paidOrder.paymentStatus, "paid");

      let curVer = paidOrder.version;
      for (const nextStatus of ["confirmed", "packing", "shipping", "delivered"]) {
        const transitioned = await orders.transitionPostgresOrderStatus(db, {
          orderId: order1.order.id,
          expectedVersion: curVer,
          toStatus: nextStatus,
          actorId: "admin@narihome.io.vn",
        });
        curVer = transitioned.version;
      }

      // Check auto-awarded loyalty points: 900,000 / 10,000 = 90 points!
      const ledgerAfterDeliver = await loyalty.listCustomerLoyaltyLedger(db, CUSTOMER_ID, 10);
      assert.equal(ledgerAfterDeliver.length, 1);
      assert.equal(ledgerAfterDeliver[0].deltaPoints, 90);
      assert.equal(ledgerAfterDeliver[0].balanceAfter, 90);

      // 6. P2-C: Customer submits Verified Review -> product observed_rating = 5.00, count = 1
      await reviews.submitVerifiedProductReview(db, {
        slug: "serum-ha-b5.html",
        userId: CUSTOMER_ID,
        authorName: "Nguyễn Lan Anh",
        rating: 5,
        comment: "Serum thẩm thấu nhanh, cấp ẩm rất tốt và giao hàng nhanh 2H!",
      });
      const revData = await reviews.listProductReviewsAndQa(db, "serum-ha-b5.html");
      assert.equal(revData.ratingSummary.totalCount, 1);
      assert.equal(revData.ratingSummary.average, 5);

      // 7. P3: Submit RMA Warranty Claim & Analytics check
      const rma = await warranty.createWarrantyClaim(db, {
        orderCode: order1.orderCode,
        phone: "0909123456",
        productSku: "NARI-SRM-001",
        claimType: "exchange",
        reason: "Vòi bơm bị cấn nhẹ khi vận chuyển, cần đổi chai mới.",
        userId: CUSTOMER_ID,
      });
      assert.ok(rma.claimCode.startsWith("RMA-"));

      const updatedRma = await warranty.updateAdminWarrantyClaim(db, {
        id: rma.id,
        status: "approved",
        resolutionNote: "Đã duyệt đổi mới tại chi nhánh Quận 7",
        actorId: "admin@narihome.io.vn",
      });
      assert.equal(updatedRma.status, "approved");

      const report = await analytics.getPostgresBusinessAnalytics(db, { days: 30 });
      assert.equal(report.summary.totalOrders, 1);
      assert.equal(report.summary.deliveredRevenue, 900000);
      assert.equal(report.topProducts[0].sku, "NARI-SRM-001");

      // 8. Return delivered order -> restocks Q7 back to 5 AND revokes 90 loyalty points!
      await orders.transitionPostgresOrderStatus(db, {
        orderId: order1.order.id,
        expectedVersion: curVer,
        toStatus: "returned",
        actorId: "admin@narihome.io.vn",
        note: "Hoàn trả theo RMA",
      });

      const q7Stock = await pg.query(
        "SELECT total_stock, reserved_stock FROM nari_catalog.inventory_balances WHERE branch_id = $1 AND product_id = 'prod-1'",
        [br2.id],
      );
      assert.equal(q7Stock.rows[0].total_stock, 5);
      assert.equal(q7Stock.rows[0].reserved_stock, 0);

      const ledgerAfterReturn = await loyalty.listCustomerLoyaltyLedger(db, CUSTOMER_ID, 10);
      assert.equal(ledgerAfterReturn.length, 2);
      assert.equal(ledgerAfterReturn[0].deltaPoints, -90);
      assert.equal(ledgerAfterReturn[0].balanceAfter, 0);
    } finally {
      await pg.close();
    }
  },
);
