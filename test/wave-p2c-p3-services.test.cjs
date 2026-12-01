/* eslint-disable @typescript-eslint/no-require-imports -- Wave P2C/P3 ACID & RLS verification suite */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest, NextResponse } = require("next/server");
const { PGLITE_PATH, loadPglite } = require("./pglite-helper.cjs");

function loadTs(relativePath, stubs = {}) {
  const fullPath = path.join(__dirname, "..", relativePath);
  const source = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const requireModule = (specifier) => {
    if (specifier === "server-only") return {};
    if (Object.hasOwn(stubs, specifier)) {
      return stubs[specifier];
    }
    if (specifier.startsWith("@/")) {
      return loadTs(`src/${specifier.slice(2)}.ts`, stubs);
    }
    if (specifier.startsWith("node:")) {
      return require(specifier);
    }
    throw new Error(`Unexpected module import in ${relativePath}: ${specifier}`);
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

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const ADMIN_ID = "99999999-9999-4999-8999-999999999999";

async function setupPgliteWaveDb() {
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
  await pg.exec(sqlFile("202611180001_auth_ratelimit_customers.sql"));
  await pg.exec(sqlFile("202611180002_orders_fulfillment.sql"));
  await pg.exec(sqlFile("202612010001_backoffice_staff_branches.sql"));
  // Apply Wave P2C/P3 migration twice to verify idempotency.
  await pg.exec(sqlFile("202612010004_reviews_qa_warranty_variants.sql"));
  await pg.exec(sqlFile("202612010004_reviews_qa_warranty_variants.sql"));

  await pg.exec(`
    INSERT INTO auth.users (id)
    VALUES
      ('${USER_A}'::uuid),
      ('${USER_B}'::uuid),
      ('${ADMIN_ID}'::uuid);

    INSERT INTO nari_identity.customer_profiles (user_id, email, full_name, phone)
    VALUES
      ('${USER_A}'::uuid, 'minh.anh@narihome.test', 'Nguyen Minh Anh', '0912345678'),
      ('${USER_B}'::uuid, 'thu.ha@narihome.test', 'Tran Thu Ha', '0987654321');

    INSERT INTO nari_catalog.sources (id, verification_state, scope)
    VALUES ('src-merchant', 'merchant', 'catalog');

    INSERT INTO nari_catalog.brands (id, slug, name, is_demo, source_id)
    VALUES ('brand-1', 'nari-lab', 'Nari Lab', false, 'src-merchant');

    INSERT INTO nari_catalog.categories (id, slug, name, display_order, is_demo, source_id)
    VALUES ('cat-1', 'cham-soc-da', 'Cham soc da', 1, false, 'src-merchant');

    INSERT INTO nari_catalog.branches (id, code, name, address, city, district, phone, supports_nowfree_2h, is_active, is_demo, source_id)
    VALUES
      ('branch-hcm-01', 'HCM01', 'Nari Home Q1', '123 Le Loi', 'Ho Chi Minh', 'Quan 1', '0901234567', true, true, false, 'src-merchant'),
      ('branch-hn-01', 'HN01', 'Nari Home Cau Giay', '45 Tran Thai Tong', 'Ha Noi', 'Cau Giay', '0901234569', true, true, false, 'src-merchant');

    INSERT INTO nari_catalog.products (id, sku, slug, name, brand_id, category_id, price, market_price, is_demo, source_id)
    VALUES
      ('prod-1', 'NARI-001', 'serum-duong-am-nari.html', 'Serum Duong Am Nari 30ml', 'brand-1', 'cat-1', 250000, 320000, false, 'src-merchant'),
      ('prod-2', 'NARI-002', 'sua-rua-mat-nari.html', 'Sua Rua Mat Nari 100ml', 'brand-1', 'cat-1', 120000, 150000, false, 'src-merchant');

    INSERT INTO nari_catalog.inventory_balances (branch_id, product_id, total_stock, reserved_stock, reorder_point)
    VALUES
      ('branch-hcm-01', 'prod-1', 20, 0, 5),
      ('branch-hcm-01', 'prod-2', 3, 0, 5),
      ('branch-hn-01', 'prod-1', 15, 0, 5),
      ('branch-hn-01', 'prod-2', 12, 0, 5);
  `);

  await pg.exec("SET ROLE nari_catalog_runtime");
  const roleRes = await pg.query("SELECT current_user");
  assert.equal(roleRes.rows[0].current_user, "nari_catalog_runtime");

  return { pg, db: createPgliteAdapter(pg) };
}

const shippingPolicy = loadTs("src/lib/shipping-policy.ts");
const orderService = loadTs("src/lib/server/postgres-order-service.ts", {
  "@/lib/shipping-policy": shippingPolicy,
});
const reviewsService = loadTs("src/lib/server/postgres-reviews-service.ts");
const warrantyService = loadTs("src/lib/server/postgres-warranty-service.ts");
const analyticsService = loadTs("src/lib/server/postgres-analytics-service.ts");
const notificationService = loadTs("src/lib/server/notification-service.ts");

async function deliverOrder(db, orderId) {
  await orderService.transitionPostgresOrderStatus(db, {
    orderId,
    expectedVersion: 1,
    toStatus: "confirmed",
    actorId: ADMIN_ID,
  });
  await orderService.transitionPostgresOrderStatus(db, {
    orderId,
    expectedVersion: 2,
    toStatus: "packing",
    actorId: ADMIN_ID,
  });
  await orderService.transitionPostgresOrderStatus(db, {
    orderId,
    expectedVersion: 3,
    toStatus: "shipping",
    actorId: ADMIN_ID,
  });
  await orderService.transitionPostgresOrderStatus(db, {
    orderId,
    expectedVersion: 4,
    toStatus: "delivered",
    actorId: ADMIN_ID,
  });
}

test(
  "verified reviews require delivered order, recalculate product rating atomically, block duplicates, and enforce least-privilege RLS",
  { skip: !PGLITE_PATH },
  async () => {
    const { pg, db } = await setupPgliteWaveDb();
    try {
      // User A creates a pending order for prod-1
      const orderA = await orderService.createPostgresOrder(db, {
        idempotencyKey: "idem-rev-order-a",
        userId: USER_A,
        branchId: "branch-hcm-01",
        recipientName: "Nguyen Minh Anh",
        recipientPhone: "0912345678",
        shippingAddress: "12 Le Loi, Quan 1",
        items: [{ sku: "NARI-001", quantity: 1 }],
      });

      // Blocked before delivered (403 REVIEW_PURCHASE_REQUIRED)
      await assert.rejects(
        () =>
          reviewsService.submitVerifiedProductReview(db, {
            slug: "serum-duong-am-nari.html",
            userId: USER_A,
            authorName: "Nguyen Minh Anh",
            rating: 5,
            comment: "San pham chua giao nhung thu danh gia som.",
          }),
        (err) =>
          err instanceof reviewsService.ReviewServiceError &&
          err.status === 403 &&
          err.code === "REVIEW_PURCHASE_REQUIRED",
      );

      // Deliver User A's order
      await deliverOrder(db, orderA.order.id);

      // Now User A can submit verified review (rating 5)
      const reviewA = await reviewsService.submitVerifiedProductReview(db, {
        slug: "serum-duong-am-nari.html",
        userId: USER_A,
        authorName: "Nguyen Minh Anh",
        rating: 5,
        comment: "Serum tham nhanh, cap am rat tot cho da kho.",
      });
      assert.equal(reviewA.review.isVerifiedPurchase, true);
      assert.equal(reviewA.review.orderId, orderA.order.id);
      assert.equal(reviewA.ratingSummary.average, 5);
      assert.equal(reviewA.ratingSummary.totalCount, 1);

      // Duplicate review for same delivered order is rejected with 409 REVIEW_ALREADY_SUBMITTED
      await assert.rejects(
        () =>
          reviewsService.submitVerifiedProductReview(db, {
            slug: "serum-duong-am-nari.html",
            userId: USER_A,
            authorName: "Nguyen Minh Anh",
            rating: 4,
            comment: "Thu gui danh gia trung lap lan hai.",
          }),
        (err) =>
          err instanceof reviewsService.ReviewServiceError &&
          err.status === 409 &&
          err.code === "REVIEW_ALREADY_SUBMITTED",
      );

      // User B buys & receives prod-1, submits rating 4 -> average must become 4.5, count 2
      const orderB = await orderService.createPostgresOrder(db, {
        idempotencyKey: "idem-rev-order-b",
        userId: USER_B,
        branchId: "branch-hn-01",
        recipientName: "Tran Thu Ha",
        recipientPhone: "0987654321",
        shippingAddress: "45 Tran Thai Tong, Cau Giay",
        items: [{ sku: "NARI-001", quantity: 1 }],
      });
      await deliverOrder(db, orderB.order.id);

      const reviewB = await reviewsService.submitVerifiedProductReview(db, {
        slug: "serum-duong-am-nari.html",
        userId: USER_B,
        authorName: "Tran Thu Ha",
        rating: 4,
        comment: "Dung diu nhe, mui huong tu nhien rat de chiu.",
      });
      assert.equal(reviewB.ratingSummary.average, 4.5);
      assert.equal(reviewB.ratingSummary.totalCount, 2);

      // Verify nari_catalog.products observed_rating & observed_review_count updated atomically
      const prodRow = await pg.query(
        "SELECT observed_rating::float8 AS rating, observed_review_count::int AS cnt FROM nari_catalog.products WHERE id = 'prod-1'",
      );
      assert.equal(prodRow.rows[0].rating, 4.5);
      assert.equal(prodRow.rows[0].cnt, 2);

      // Q&A submission + admin reply for both Q&A and review
      const q = await reviewsService.submitProductQuestion(db, {
        slug: "serum-duong-am-nari.html",
        userId: null,
        authorName: "Khach Quan Tam",
        question: "Da nhay cam co dung duoc serum nay hang ngay khong?",
      });
      assert.equal(q.answer, "");

      const repliedQ = await reviewsService.replyAdminReviewOrQuestion(db, {
        kind: "question",
        id: q.id,
        reply: "Co ban nhe, cong thuc khong con va khong huong lieu phu hop da nhay cam.",
        actorName: "CSKH Nari",
      });
      assert.equal(repliedQ.kind, "question");
      assert.equal(repliedQ.question.answeredBy, "CSKH Nari");
      assert.ok(repliedQ.question.answeredAt);

      const repliedRev = await reviewsService.replyAdminReviewOrQuestion(db, {
        kind: "review",
        id: reviewB.review.id,
        reply: "Cam on ban da tin dung Nari Home!",
        actorName: "CSKH Nari",
      });
      assert.equal(repliedRev.kind, "review");
      assert.equal(repliedRev.review.adminReply, "Cam on ban da tin dung Nari Home!");

      const listed = await reviewsService.listProductReviewsAndQa(db, "serum-duong-am-nari.html");
      assert.equal(listed.reviews.length, 2);
      assert.equal(listed.questions.length, 1);
      assert.equal(listed.ratingSummary.average, 4.5);
      assert.equal(listed.ratingSummary.totalCount, 2);

      // Runtime role must NOT be able to DELETE from product_reviews, product_questions, product_variants, or warranty_requests
      await assert.rejects(() => pg.query("DELETE FROM nari_catalog.product_reviews"));
      await assert.rejects(() => pg.query("DELETE FROM nari_catalog.product_questions"));
      await assert.rejects(() => pg.query("DELETE FROM nari_catalog.product_variants"));
      await assert.rejects(() => pg.query("DELETE FROM nari_orders.warranty_requests"));
    } finally {
      await pg.close();
    }
  },
);

test(
  "warranty RMA blocks non-delivered orders, verifies SKU ownership, generates RMA code, and enforces admin transitions",
  { skip: !PGLITE_PATH },
  async () => {
    const { pg, db } = await setupPgliteWaveDb();
    try {
      const order = await orderService.createPostgresOrder(db, {
        idempotencyKey: "idem-rma-order-1",
        userId: USER_A,
        branchId: "branch-hcm-01",
        recipientName: "Nguyen Minh Anh",
        recipientPhone: "0912345678",
        shippingAddress: "12 Le Loi, Quan 1",
        items: [{ sku: "NARI-001", quantity: 1 }],
      });

      // Blocked when order is not delivered yet (409)
      await assert.rejects(
        () =>
          warrantyService.createWarrantyClaim(db, {
            orderCode: order.orderCode,
            phone: "0912345678",
            productSku: "NARI-001",
            claimType: "return_30d",
            reason: "San pham bi vo voi xit khi nhan hang.",
          }),
        (err) =>
          err instanceof warrantyService.WarrantyServiceError &&
          err.status === 409 &&
          err.code === "WARRANTY_ORDER_NOT_DELIVERED",
      );

      // Deliver order
      await deliverOrder(db, order.order.id);

      // Blocked when SKU does not belong to order (404)
      await assert.rejects(
        () =>
          warrantyService.createWarrantyClaim(db, {
            orderCode: order.orderCode,
            phone: "0912345678",
            productSku: "NARI-002",
            claimType: "warranty",
            reason: "Thu gui SKU khong co trong don hang.",
          }),
        (err) =>
          err instanceof warrantyService.WarrantyServiceError &&
          err.status === 404 &&
          err.code === "WARRANTY_PRODUCT_NOT_IN_ORDER",
      );

      // Allowed for delivered order + valid SKU
      const claim = await warrantyService.createWarrantyClaim(db, {
        orderCode: order.orderCode,
        phone: "0912345678",
        productSku: "NARI-001",
        claimType: "exchange",
        reason: "Chai serum bi ro ri o nap khi mo hop.",
        serialNumber: "LOT-2026-12A",
        userId: USER_A,
      });
      assert.match(claim.claimCode, /^RMA-\d{8}-[A-F0-9]{6}$/);
      assert.equal(claim.status, "submitted");
      assert.equal(claim.productSku, "NARI-001");
      assert.equal(claim.productName, "Serum Duong Am Nari 30ml");

      // Customer lookup by phone + claimCode and phone + orderCode
      const byClaim = await warrantyService.lookupWarrantyClaims(db, {
        phone: "0912345678",
        claimCode: claim.claimCode,
      });
      assert.equal(byClaim.length, 1);
      assert.equal(byClaim[0].id, claim.id);

      const wrongPhone = await warrantyService.lookupWarrantyClaims(db, {
        phone: "0900000000",
        claimCode: claim.claimCode,
      });
      assert.equal(wrongPhone.length, 0);

      // Admin queue list & status transitions: submitted -> approved -> completed
      const adminList = await warrantyService.listAdminWarrantyClaims(db, { status: "submitted" });
      assert.equal(adminList.length, 1);

      const approved = await warrantyService.updateAdminWarrantyClaim(db, {
        id: claim.id,
        status: "approved",
        resolutionNote: "Da xac nhan loi nap chai, duyet doi san pham moi.",
        actorId: ADMIN_ID,
      });
      assert.equal(approved.status, "approved");
      assert.equal(approved.handledBy, ADMIN_ID);

      const completed = await warrantyService.updateAdminWarrantyClaim(db, {
        id: claim.id,
        status: "completed",
        resolutionNote: "Da gui san pham doi moi thanh cong.",
        actorId: ADMIN_ID,
      });
      assert.equal(completed.status, "completed");

      // Terminal completed state cannot revert to inspecting
      await assert.rejects(
        () =>
          warrantyService.updateAdminWarrantyClaim(db, {
            id: claim.id,
            status: "inspecting",
            actorId: ADMIN_ID,
          }),
        (err) =>
          err instanceof warrantyService.WarrantyServiceError &&
          err.status === 409 &&
          err.code === "WARRANTY_INVALID_TRANSITION",
      );
    } finally {
      await pg.close();
    }
  },
);

test(
  "getPostgresBusinessAnalytics returns exact live revenue, daily series, branch breakdown, top SKUs, and branch scoping",
  { skip: !PGLITE_PATH },
  async () => {
    const { pg, db } = await setupPgliteWaveDb();
    try {
      // Order 1 (HCM, delivered, vietqr): 2 x 250k = 500k (freeship)
      const o1 = await orderService.createPostgresOrder(db, {
        idempotencyKey: "idem-an-1",
        userId: USER_A,
        branchId: "branch-hcm-01",
        recipientName: "Nguyen Minh Anh",
        recipientPhone: "0912345678",
        shippingAddress: "12 Le Loi, Quan 1",
        paymentMethod: "vietqr",
        items: [{ sku: "NARI-001", quantity: 2 }],
      });
      await deliverOrder(db, o1.order.id);

      // Order 2 (HN, pending, cod): 1 x 120k = 120k (+25k std shipping = 145k)
      await orderService.createPostgresOrder(db, {
        idempotencyKey: "idem-an-2",
        userId: USER_B,
        branchId: "branch-hn-01",
        recipientName: "Tran Thu Ha",
        recipientPhone: "0987654321",
        shippingAddress: "45 Tran Thai Tong, Cau Giay",
        deliveryType: "Tiêu chuẩn",
        paymentMethod: "cod",
        items: [{ sku: "NARI-002", quantity: 1 }],
      });

      // Order 3 (HCM, cancelled, cod): 1 x 250k -> excluded from revenue, counted in cancelRatePercent
      const o3 = await orderService.createPostgresOrder(db, {
        idempotencyKey: "idem-an-3",
        userId: USER_A,
        branchId: "branch-hcm-01",
        recipientName: "Nguyen Minh Anh",
        recipientPhone: "0912345678",
        shippingAddress: "12 Le Loi, Quan 1",
        paymentMethod: "cod",
        items: [{ sku: "NARI-001", quantity: 1 }],
      });
      await orderService.transitionPostgresOrderStatus(db, {
        orderId: o3.order.id,
        expectedVersion: 1,
        toStatus: "cancelled",
        actorId: ADMIN_ID,
      });

      const globalStats = await analyticsService.getPostgresBusinessAnalytics(db, { days: 7 });
      assert.equal(globalStats.windowDays, 7);
      assert.equal(globalStats.summary.totalOrders, 3);
      assert.equal(globalStats.summary.totalRevenue, 645000);
      assert.equal(globalStats.summary.deliveredRevenue, 500000);
      assert.equal(globalStats.summary.averageOrderValue, 322500);
      assert.equal(globalStats.summary.cancelRatePercent, 33.33);
      assert.equal(globalStats.summary.returnRatePercent, 0);
      assert.equal(globalStats.summary.newCustomers, 2);
      assert.equal(globalStats.summary.lowStockSkus, 1);

      assert.equal(globalStats.dailySeries.length, 7);
      const totalSeriesRevenue = globalStats.dailySeries.reduce((sum, pt) => sum + pt.revenue, 0);
      assert.equal(totalSeriesRevenue, 645000);

      assert.equal(globalStats.byBranch.length, 2);
      assert.deepEqual(globalStats.byBranch[0], {
        branchId: "branch-hcm-01",
        branchName: "Nari Home Q1",
        orders: 2,
        revenue: 500000,
      });
      assert.deepEqual(globalStats.byBranch[1], {
        branchId: "branch-hn-01",
        branchName: "Nari Home Cau Giay",
        orders: 1,
        revenue: 145000,
      });

      assert.equal(globalStats.topProducts.length, 2);
      assert.deepEqual(globalStats.topProducts[0], {
        sku: "NARI-001",
        productName: "Serum Duong Am Nari 30ml",
        unitsSold: 2,
        revenue: 500000,
      });
      assert.deepEqual(globalStats.topProducts[1], {
        sku: "NARI-002",
        productName: "Sua Rua Mat Nari 100ml",
        unitsSold: 1,
        revenue: 120000,
      });

      assert.deepEqual(globalStats.paymentBreakdown, [
        { method: "vietqr", count: 1, amount: 500000 },
        { method: "cod", count: 1, amount: 145000 },
      ]);

      // Branch-scoped analytics for HN store_manager only sees HN data
      const hnStats = await analyticsService.getPostgresBusinessAnalytics(db, {
        days: 7,
        scopedBranchId: "branch-hn-01",
      });
      assert.equal(hnStats.summary.totalOrders, 1);
      assert.equal(hnStats.summary.totalRevenue, 145000);
      assert.equal(hnStats.summary.deliveredRevenue, 0);
      assert.equal(hnStats.byBranch.length, 1);
      assert.equal(hnStats.byBranch[0].branchId, "branch-hn-01");
    } finally {
      await pg.close();
    }
  },
);

test("notification-service fails closed cleanly when unconfigured or recipient email missing", async () => {
  const unconfigured = await notificationService.sendOrderLifecycleNotification(
    {
      type: "order_created",
      recipientEmail: "khach@narihome.vn",
      recipientName: "Nguyen Minh Anh",
      orderCode: "NARI-20261201-0001",
      totalAmount: 250000,
    },
    { env: {} },
  );
  assert.deepEqual(unconfigured, {
    sent: false,
    skipped: true,
    reason: "PROVIDER_UNCONFIGURED",
  });

  const missingEmail = await notificationService.sendOrderLifecycleNotification(
    {
      type: "order_delivered",
      recipientEmail: "",
      recipientName: "Nguyen Minh Anh",
      orderCode: "NARI-20261201-0001",
    },
    {
      env: {
        NARI_EMAIL_PROVIDER: "resend",
        NARI_EMAIL_API_KEY: "re_test_synthetic",
        NARI_EMAIL_FROM: "noreply@narihome.vn",
      },
    },
  );
  assert.deepEqual(missingEmail, {
    sent: false,
    skipped: true,
    provider: "resend",
    reason: "RECIPIENT_EMAIL_MISSING",
  });
});

test("warranty, analytics, and reviews routes enforce fail-closed boundaries", async () => {
  const prevOrders = process.env.NARI_ORDERS_ENABLED;
  const prevErp = process.env.NARI_ERP_ADMIN_ENABLED;
  const prevAuth = process.env.NARI_AUTH_ENABLED;
  const prevOrigin = process.env.APP_ORIGIN;

  try {
    delete process.env.NARI_ORDERS_ENABLED;
    delete process.env.NARI_ERP_ADMIN_ENABLED;
    delete process.env.NARI_AUTH_ENABLED;
    process.env.APP_ORIGIN = "https://narihome.vn";

    const accessPolicy = loadTs("src/lib/server/access-policy.ts");
    const supabasePrincipal = loadTs("src/lib/server/supabase-principal.ts");
    const boundedBody = loadTs("src/lib/server/bounded-request-body.ts");

    const warrantyRoute = loadTs("src/app/api/warranty/route.ts", {
      "next/server": { NextResponse },
      "@/lib/server/access-policy": accessPolicy,
      "@/lib/server/supabase-principal": supabasePrincipal,
      "@/lib/server/bounded-request-body": boundedBody,
      "@/lib/server/postgres-warranty-service": warrantyService,
    });

    // Disabled /api/warranty: GET -> 401, POST -> 503 (without reading body), PATCH -> 401
    const wGet = await warrantyRoute.GET(new NextRequest("https://narihome.vn/api/warranty"));
    assert.equal(wGet.status, 401);

    const wPostReq = new NextRequest("https://narihome.vn/api/warranty", { method: "POST" });
    wPostReq.json = () => {
      throw new Error("Body must not be read when disabled");
    };
    const wPost = await warrantyRoute.POST(wPostReq);
    assert.equal(wPost.status, 503);

    const wPatch = await warrantyRoute.PATCH(new NextRequest("https://narihome.vn/api/warranty", { method: "PATCH" }));
    assert.equal(wPatch.status, 401);

    // Enabled NARI_ORDERS_ENABLED but no lookup params & no ERP flag -> GET still 401
    process.env.NARI_ORDERS_ENABLED = "true";
    const wGetNoParams = await warrantyRoute.GET(new NextRequest("https://narihome.vn/api/warranty"));
    assert.equal(wGetNoParams.status, 401);

    // Disabled /api/analytics: GET -> 401
    const analyticsRoute = loadTs("src/app/api/analytics/route.ts", {
      "next/server": { NextResponse },
      "@/lib/server/access-policy": accessPolicy,
      "@/lib/server/postgres-analytics-service": analyticsService,
    });
    const aGet = await analyticsRoute.GET(new NextRequest("https://narihome.vn/api/analytics"));
    assert.equal(aGet.status, 401);

    // /api/products/[slug]/reviews: POST bad origin -> 403; POST review unauthenticated -> 401
    const reviewsRoute = loadTs("src/app/api/products/[slug]/reviews/route.ts", {
      "next/server": { NextResponse },
      "@/lib/server/access-policy": accessPolicy,
      "@/lib/server/supabase-principal": supabasePrincipal,
      "@/lib/server/bounded-request-body": boundedBody,
      "@/lib/server/postgres-reviews-service": reviewsService,
      "@/lib/server/postgres-database": {
        hasPostgresDatabaseConfig: () => false,
        getPostgresDatabase: () => {
          throw new Error("DB should not be called");
        },
      },
    });

    const rGet = await reviewsRoute.GET(
      new NextRequest("https://narihome.vn/api/products/serum-duong-am-nari.html/reviews"),
      { params: Promise.resolve({ slug: "serum-duong-am-nari.html" }) },
    );
    assert.equal(rGet.status, 200);
    const rGetBody = await rGet.json();
    assert.equal(rGetBody.ok, true);
    assert.deepEqual(rGetBody.reviews, []);

    const rBadOrigin = await reviewsRoute.POST(
      new NextRequest("https://narihome.vn/api/products/serum-duong-am-nari.html/reviews", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example" },
        body: JSON.stringify({ kind: "review", rating: 5, comment: "Test origin check" }),
      }),
      { params: Promise.resolve({ slug: "serum-duong-am-nari.html" }) },
    );
    assert.equal(rBadOrigin.status, 403);

    const rUnauth = await reviewsRoute.POST(
      new NextRequest("https://narihome.vn/api/products/serum-duong-am-nari.html/reviews", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://narihome.vn" },
        body: JSON.stringify({ kind: "review", rating: 5, comment: "San pham rat tot!" }),
      }),
      { params: Promise.resolve({ slug: "serum-duong-am-nari.html" }) },
    );
    assert.equal(rUnauth.status, 401);
  } finally {
    if (prevOrders === undefined) delete process.env.NARI_ORDERS_ENABLED;
    else process.env.NARI_ORDERS_ENABLED = prevOrders;
    if (prevErp === undefined) delete process.env.NARI_ERP_ADMIN_ENABLED;
    else process.env.NARI_ERP_ADMIN_ENABLED = prevErp;
    if (prevAuth === undefined) delete process.env.NARI_AUTH_ENABLED;
    else process.env.NARI_AUTH_ENABLED = prevAuth;
    if (prevOrigin === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = prevOrigin;
  }
});
