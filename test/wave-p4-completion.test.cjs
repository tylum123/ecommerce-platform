/* eslint-disable @typescript-eslint/no-require-imports -- Wave P4 completion ACID, RLS & contract suite */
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
    if (specifier === "next/server") {
      return { NextRequest, NextResponse };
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

async function setupWaveP4Db() {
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
  await pg.exec(sqlFile("202612010002_promotions_vouchers.sql"));
  await pg.exec(sqlFile("202612010003_customer_loyalty_portal.sql"));
  await pg.exec(sqlFile("202612010004_reviews_qa_warranty_variants.sql"));

  await pg.exec(`
    INSERT INTO auth.users (id) VALUES ('${USER_A}'::uuid);

    INSERT INTO nari_identity.customer_profiles (user_id, email, full_name, phone, loyalty_points, tier)
    VALUES ('${USER_A}'::uuid, 'khach.p4@narihome.test', 'Tran Thu Ha', '0908111222', 120, 'Silver');

    INSERT INTO nari_catalog.brands (id, name, slug)
    VALUES ('brand-nari', 'Nari Lab', 'nari-lab');

    INSERT INTO nari_catalog.categories (id, name, slug)
    VALUES ('cat-serum', 'Serum / Tinh Chất', 'serum-tinh-chat-c75.html');

    INSERT INTO nari_catalog.branches (id, code, name, city, district, address, phone, is_active, supports_nowfree_2h)
    VALUES ('branch-q1', 'NARI-Q1', 'Nari Home Q1', 'Hồ Chí Minh', 'Quận 1', '123 Lê Lợi', '18006324', true, true);
  `);

  await pg.exec("SET ROLE nari_catalog_runtime;");
  return pg;
}

test("Wave P4 — Product Variants upsert, soft-deactivate under RLS, and multi-variant order pricing/inventory", { skip: !PGLITE_PATH }, async () => {
  const pg = await setupWaveP4Db();
  const db = createPgliteAdapter(pg);
  try {
    const repo = loadTs("src/lib/server/postgres-catalog-repository.ts");
    const orderService = loadTs("src/lib/server/postgres-order-service.ts");

    await repo.upsertPostgresProduct(
      db,
      {
        id: "prod-serum-1",
        sku: "NARI-SRM-001",
        slug: "serum-phuc-hoi-nari.html",
        name: "Serum Phục Hồi Nari",
        brand: "Nari Lab",
        category: "serum-tinh-chat-c75.html",
        price: 320000,
        old: 400000,
        sale: 20,
        image: "/nari-home-banner.jpg",
        images: ["/nari-home-banner.jpg"],
        specs: [{ label: "Xuất xứ", value: "Việt Nam" }],
        variants: [
          {
            id: "var-30ml",
            sku: "NARI-SRM-001-30ML",
            variantLabel: "30ml",
            optionType: "Dung tích",
            price: 320000,
            old: 400000,
            sortOrder: 0,
            isActive: true,
          },
          {
            id: "var-50ml",
            sku: "NARI-SRM-001-50ML",
            variantLabel: "50ml",
            optionType: "Dung tích",
            price: 490000,
            old: 580000,
            sortOrder: 1,
            isActive: true,
          },
        ],
        updatedAt: "",
      },
      { brandId: "brand-nari", categoryId: "cat-serum" },
    );

    const catalog1 = await repo.readPostgresCatalog(db, false);
    const loaded = catalog1.products["serum-phuc-hoi-nari.html"];
    assert.ok(loaded, "product must load from postgres");
    assert.equal(loaded.variants?.length, 2);
    assert.equal(loaded.variants?.[1].sku, "NARI-SRM-001-50ML");
    assert.equal(loaded.variants?.[1].price, 490000);

    // Seed branch inventory for the parent product
    await db.query(
      `INSERT INTO nari_catalog.inventory_balances (branch_id, product_id, total_stock, reserved_stock, reorder_point)
       VALUES ('branch-q1', 'prod-serum-1', 20, 0, 5)`,
    );

    // Order BOTH variants in a single order -> server prices each variant independently and aggregates stock reserve (2 + 3 = 5)
    const created = await orderService.createPostgresOrder(db, {
      idempotencyKey: "wave-p4-variant-order-001",
      userId: USER_A,
      branchId: "branch-q1",
      recipientName: "Tran Thu Ha",
      recipientPhone: "0908111222",
      shippingAddress: "123 Lê Lợi, Quận 1, TP.HCM",
      deliveryType: "NariNow 2H",
      paymentMethod: "cod",
      items: [
        { slug: "serum-phuc-hoi-nari.html", sku: "NARI-SRM-001-30ML", quantity: 2 },
        { slug: "serum-phuc-hoi-nari.html", sku: "NARI-SRM-001-50ML", quantity: 3 },
      ],
    });

    assert.equal(created.items.length, 2);
    assert.equal(created.order.subtotal, 2 * 320000 + 3 * 490000);
    assert.ok(created.items.some((i) => i.sku === "NARI-SRM-001-30ML" && i.unitPrice === 320000));
    assert.ok(created.items.some((i) => i.sku === "NARI-SRM-001-50ML" && i.unitPrice === 490000));

    const balRes = await db.query(
      `SELECT total_stock, reserved_stock FROM nari_catalog.inventory_balances WHERE branch_id = 'branch-q1' AND product_id = 'prod-serum-1'`,
    );
    assert.equal(Number(balRes.rows[0].reserved_stock), 5);

    // Soft-deactivate 50ml variant via update (no DELETE needed under nari_catalog_runtime RLS)
    await repo.upsertPostgresProduct(
      db,
      {
        ...loaded,
        variants: [loaded.variants[0]],
      },
      { brandId: "brand-nari", categoryId: "cat-serum", expectedUpdatedAt: loaded.updatedAt },
    );

    const catalogAfter = await repo.readPostgresCatalog(db, false);
    assert.equal(catalogAfter.products["serum-phuc-hoi-nari.html"].variants?.length, 1);
    assert.equal(catalogAfter.products["serum-phuc-hoi-nari.html"].variants?.[0].sku, "NARI-SRM-001-30ML");

    // Verify Bestsellers enrichment counts non-cancelled order items (2 + 3 = 5)
    const bestsellersService = loadTs("src/lib/server/postgres-bestsellers-service.ts");
    const enriched = await bestsellersService.enrichCatalogWithPostgresBestsellerCounts(db, catalogAfter);
    assert.equal(enriched.hasOrderSalesData, true);
    assert.equal(enriched.catalog.products["serum-phuc-hoi-nari.html"].sold, 5);
  } finally {
    await pg.close();
  }
});

test("Wave P4 — Loyalty point redemption ACID mints private voucher, preserves tier, and is replay-safe", { skip: !PGLITE_PATH }, async () => {
  const pg = await setupWaveP4Db();
  const db = createPgliteAdapter(pg);
  try {
    const loyaltyService = loadTs("src/lib/server/postgres-loyalty-service.ts");
    const promoService = loadTs("src/lib/server/postgres-promotion-service.ts");

    // Insufficient points for 200-pt reward (user has 120)
    await assert.rejects(
      () =>
        loyaltyService.redeemLoyaltyPointsForVoucher(db, {
          userId: USER_A,
          rewardId: "REWARD_100K",
          idempotencyKey: "redeem-fail-001",
        }),
      (err) => err && err.code === "LOYALTY_INSUFFICIENT_POINTS" && err.status === 409,
    );

    // Redeem 100 points -> 50.000đ voucher, leaving 20 points and preserving Silver tier
    const first = await loyaltyService.redeemLoyaltyPointsForVoucher(db, {
      userId: USER_A,
      rewardId: "REWARD_50K",
      idempotencyKey: "redeem-ok-001",
    });
    assert.equal(first.replayed, false);
    assert.equal(first.remainingPoints, 20);
    assert.equal(first.tier, "Silver");
    assert.equal(first.discountAmount, 50000);
    assert.match(first.voucherCode, /^NARIPTS[A-Z0-9]{8}$/);
    assert.equal(first.ledgerEntry.deltaPoints, -100);

    // Minted voucher works immediately in checkout quote preview
    const preview = await promoService.previewVoucherQuote(db, {
      code: first.voucherCode,
      subtotal: 300000,
      userId: USER_A,
    });
    assert.equal(preview.valid, true);
    assert.equal(preview.discountAmount, 50000);

    // Replay same idempotencyKey -> returns same voucher without double-deducting points
    const second = await loyaltyService.redeemLoyaltyPointsForVoucher(db, {
      userId: USER_A,
      rewardId: "REWARD_50K",
      idempotencyKey: "redeem-ok-001",
    });
    assert.equal(second.replayed, true);
    assert.equal(second.voucherCode, first.voucherCode);
    assert.equal(second.remainingPoints, 20);
  } finally {
    await pg.close();
  }
});

test("Wave P4 — Synced Cart API (/api/customer/cart) fails closed & merges guest cart with server cart", { skip: !PGLITE_PATH }, async () => {
  const pg = await setupWaveP4Db();
  const db = createPgliteAdapter(pg);
  const prevAuth = process.env.NARI_AUTH_ENABLED;
  const prevOrigin = process.env.APP_ORIGIN;
  try {
    process.env.NARI_AUTH_ENABLED = "true";
    process.env.APP_ORIGIN = "https://narihome.io.vn";

    let activeUser = null;
    const cartRoute = loadTs("src/app/api/customer/cart/route.ts", {
      "@/lib/server/postgres-database": { getPostgresDatabase: () => db },
      "@/lib/server/supabase-session": {
        readSupabaseSessionConfig: () => ({}),
        createSupabaseSession: () => ({
          response: NextResponse.json({}),
          client: {
            auth: {
              getUser: async () =>
                activeUser
                  ? { data: { user: activeUser }, error: null }
                  : { data: { user: null }, error: new Error("unauth") },
            },
          },
        }),
        sessionResponse: (_tpl, body, status = 200) => NextResponse.json(body, { status }),
      },
    });

    // Unauthenticated GET fails closed 401
    const unauthRes = await cartRoute.GET(new NextRequest("https://narihome.io.vn/api/customer/cart"));
    assert.equal(unauthRes.status, 401);

    // Authenticate USER_A and save initial cart on device 1
    activeUser = { id: USER_A, email: "khach.p4@narihome.test" };
    const put1 = await cartRoute.PUT(
      new NextRequest("https://narihome.io.vn/api/customer/cart", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: "https://narihome.io.vn",
        },
        body: JSON.stringify({
          mode: "replace",
          items: [{ productSlug: "serum-a.html", quantity: 2 }],
        }),
      }),
    );
    assert.equal(put1.status, 200);

    // Device 2 logs in with a second variant of the SAME product + another product -> merge keeps all distinct variant keys
    const put2 = await cartRoute.PUT(
      new NextRequest("https://narihome.io.vn/api/customer/cart", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: "https://narihome.io.vn",
        },
        body: JSON.stringify({
          mode: "merge",
          items: [
            { productSlug: "serum-a.html::NARI-50ML", quantity: 3 },
            { productSlug: "cleanser-b.html", quantity: 1 },
          ],
        }),
      }),
    );
    assert.equal(put2.status, 200);
    const mergedBody = await put2.json();
    assert.equal(mergedBody.items.length, 3);
    assert.equal(mergedBody.totalItems, 6);
    assert.ok(mergedBody.items.some((i) => i.productSlug === "serum-a.html" && i.quantity === 2));
    assert.ok(mergedBody.items.some((i) => i.productSlug === "serum-a.html::NARI-50ML" && i.quantity === 3));

    // DELETE clears synced cart
    const delRes = await cartRoute.DELETE(
      new NextRequest("https://narihome.io.vn/api/customer/cart", {
        method: "DELETE",
        headers: { origin: "https://narihome.io.vn" },
      }),
    );
    assert.equal(delRes.status, 200);
    const getAfter = await cartRoute.GET(new NextRequest("https://narihome.io.vn/api/customer/cart"));
    const afterBody = await getAfter.json();
    assert.deepEqual(afterBody.items, []);
  } finally {
    if (prevAuth === undefined) delete process.env.NARI_AUTH_ENABLED;
    else process.env.NARI_AUTH_ENABLED = prevAuth;
    if (prevOrigin === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = prevOrigin;
    await pg.close();
  }
});

test("Wave P4 — Admin review/Q&A moderation list, email branding & static hardening checks", { skip: !PGLITE_PATH }, async () => {
  const pg = await setupWaveP4Db();
  const db = createPgliteAdapter(pg);
  try {
    const repo = loadTs("src/lib/server/postgres-catalog-repository.ts");
    const reviewsService = loadTs("src/lib/server/postgres-reviews-service.ts");
    const notifService = loadTs("src/lib/server/notification-service.ts");

    await repo.upsertPostgresProduct(
      db,
      {
        id: "prod-qa-1",
        sku: "NARI-QA-001",
        slug: "toner-diu-nhe-nari.html",
        name: "Toner Dịu Nhẹ Nari",
        brand: "Nari Lab",
        category: "serum-tinh-chat-c75.html",
        price: 180000,
        old: 210000,
        sale: 14,
        image: "/nari-home-banner.jpg",
        images: ["/nari-home-banner.jpg"],
        specs: [],
        updatedAt: "",
      },
      { brandId: "brand-nari", categoryId: "cat-serum" },
    );

    const q = await reviewsService.submitProductQuestion(db, {
      slug: "toner-diu-nhe-nari.html",
      userId: USER_A,
      authorName: "Tran Thu Ha",
      question: "Da nhạy cảm có dùng toner này hàng ngày được không?",
    });

    const queueBefore = await reviewsService.listAdminProductFeedback(db, { unansweredOnly: true });
    assert.equal(queueBefore.questions.length, 1);
    assert.equal(queueBefore.questions[0].productSlug, "toner-diu-nhe-nari.html");
    assert.equal(queueBefore.counts.unansweredQuestions, 1);

    await reviewsService.replyAdminReviewOrQuestion(db, {
      kind: "question",
      id: q.id,
      reply: "Dạ hoàn toàn dùng được sáng và tối cho da nhạy cảm ạ.",
      actorName: "CSKH Nari",
      status: "published",
    });

    const queueAfter = await reviewsService.listAdminProductFeedback(db, { unansweredOnly: true });
    assert.equal(queueAfter.questions.length, 0);

    // Email lookup resolves customer email cleanly and uses Luxury Espresso styling
    const resolvedEmail = await notifService.resolveCustomerNotificationEmail(db, { userId: USER_A });
    assert.equal(resolvedEmail, "khach.p4@narihome.test");

    let capturedHtml = "";
    const emailRes = await notifService.sendOrderLifecycleNotification(
      {
        type: "order_shipping",
        recipientEmail: resolvedEmail,
        recipientName: "Tran Thu Ha",
        orderCode: "NARI-TEST-01",
        trackingCode: "GHN123456",
      },
      {
        env: {
          NARI_EMAIL_PROVIDER: "resend",
          NARI_EMAIL_API_KEY: "re_test_key",
          NARI_EMAIL_FROM: "no-reply@narihome.io.vn",
        },
        fetchImpl: async (_url, init) => {
          const payload = JSON.parse(String(init.body));
          capturedHtml = payload.html;
          return new Response(JSON.stringify({ id: "msg_1" }), { status: 200 });
        },
      },
    );
    assert.equal(emailRes.sent, true);
    assert.ok(capturedHtml.includes("#3d2e24"), "email template must use Nari Luxury Espresso color");
    assert.ok(!capturedHtml.includes("#2f6c50"), "email template must not contain legacy Hasaki green");

    // Static hardening checks: error boundaries, security headers, npm test script, dead CSS removed
    assert.ok(fs.existsSync(path.join(__dirname, "..", "src/app/not-found.tsx")));
    assert.ok(fs.existsSync(path.join(__dirname, "..", "src/app/error.tsx")));
    assert.ok(fs.existsSync(path.join(__dirname, "..", "src/app/global-error.tsx")));

    const nextConfigText = fs.readFileSync(path.join(__dirname, "..", "next.config.ts"), "utf8");
    assert.ok(nextConfigText.includes("Strict-Transport-Security"));
    assert.ok(nextConfigText.includes("X-Frame-Options"));
    assert.ok(nextConfigText.includes("X-Content-Type-Options"));

    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
    assert.equal(pkg.scripts.test, "node --test test/*.mjs test/*.cjs");

    const css = fs.readFileSync(path.join(__dirname, "..", "src/app/globals.css"), "utf8");
    assert.ok(!css.includes(".clinic-page"), "dead clinic CSS should be removed");
    assert.ok(!css.includes(".booking-clinic-nav"), "dead booking CSS should be removed");
  } finally {
    await pg.close();
  }
});
