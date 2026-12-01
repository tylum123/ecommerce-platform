/* eslint-disable @typescript-eslint/no-require-imports -- isolated server TS PGlite integration test */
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
    if (id.startsWith("@/")) {
      return loadTs(`src/${id.slice(2)}.ts`, stubs);
    }
    return localRequire(id);
  });
  return mod.exports;
}

const UUID_ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UUID_STAFF_1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const UUID_STAFF_2 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const UUID_CUSTOMER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

async function bootstrapWaveP15Database() {
  const PGlite = loadPglite();
  const pg = new PGlite();
  const sqlFile = (name) => fs.readFileSync(path.join(__dirname, "../db/migrations", name), "utf8");

  await pg.exec(
    "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY);",
  );
  await pg.exec(sqlFile("202611160001_catalog_inventory.sql"));
  await pg.exec(sqlFile("202611170001_identity.sql"));
  await pg.exec(sqlFile("202611170002_catalog_runtime.sql"));
  await pg.exec(sqlFile("202611170003_catalog_reference_authoring.sql"));
  await pg.exec(sqlFile("202611180001_auth_ratelimit_customers.sql"));
  await pg.exec(sqlFile("202611180002_orders_fulfillment.sql"));
  await pg.exec(sqlFile("202612010001_backoffice_staff_branches.sql"));

  await pg.query(
    "INSERT INTO auth.users(id) VALUES ($1), ($2), ($3), ($4)",
    [UUID_ADMIN, UUID_STAFF_1, UUID_STAFF_2, UUID_CUSTOMER],
  );
  await pg.exec(`
    INSERT INTO nari_catalog.brands (id, slug, name) VALUES ('b1', 'nari-lab', 'Nari Lab');
    INSERT INTO nari_catalog.categories (id, slug, name) VALUES ('c1', 'cham-soc-da.html', 'Chăm sóc da');
    INSERT INTO nari_catalog.branches (id, code, name, address, city, district, phone, supports_nowfree_2h, is_active, is_demo)
    VALUES
      ('br-q1', 'HCMQ1', 'Nari Home Quận 1', '123 Lê Lợi', 'TP. Hồ Chí Minh', 'Quận 1', '18006324', true, true, false),
      ('br-q7', 'HCMQ7', 'Nari Home Quận 7', '456 Nguyễn Thị Thập', 'TP. Hồ Chí Minh', 'Quận 7', '02838221234', false, true, false);
    INSERT INTO nari_catalog.products (id, sku, slug, name, brand_id, category_id, price, market_price)
    VALUES ('p1', 'NARI-001', 'serum-ha.html', 'Serum HA Phục Hồi', 'b1', 'c1', 350000, 420000);
    INSERT INTO nari_identity.provisioned_identities (user_id, role, active, full_name, branch_id, email, phone)
    VALUES ('${UUID_ADMIN}', 'admin', true, 'Super Admin', NULL, 'admin@narihome.vn', '0900000001');
    INSERT INTO nari_identity.customer_profiles (user_id, email, full_name, phone, default_address, tier, loyalty_points)
    VALUES ('${UUID_CUSTOMER}', 'khach@narihome.vn', 'Nguyễn Lan Anh', '0901234567', 'Quận 1, TP.HCM', 'Member', 100);
  `);

  await pg.exec("SET ROLE nari_catalog_runtime");

  const db = {
    query: (sql, values) => pg.query(sql, values ? [...values] : undefined),
    transaction: async (op) => {
      await pg.exec("BEGIN");
      try {
        const res = await op({ query: (sql, values) => pg.query(sql, values ? [...values] : undefined) });
        await pg.exec("COMMIT");
        return res;
      } catch (err) {
        await pg.exec("ROLLBACK").catch(() => {});
        throw err;
      }
    },
  };

  const accessPolicy = loadTs("src/lib/server/access-policy.ts");
  const erpTypes = loadTs("src/lib/erp-types.ts");
  const shippingPolicy = loadTs("src/lib/shipping-policy.ts");
  const orderService = loadTs("src/lib/server/postgres-order-service.ts", {
    "@/lib/shipping-policy": shippingPolicy,
  });
  const erpService = loadTs("src/lib/server/postgres-erp-service.ts", {
    "@/lib/erp-types": erpTypes,
    "@/lib/server/access-policy": accessPolicy,
    "@/lib/server/postgres-order-service": orderService,
  });
  const backofficeService = loadTs("src/lib/server/postgres-backoffice-service.ts", {
    "@/lib/erp-types": erpTypes,
    "@/lib/server/postgres-erp-service": erpService,
  });

  return { pg, db, orderService, erpService, backofficeService };
}

test(
  "Wave P1.5 PGlite: runtime role cannot UPDATE provisioned_identities directly (42501) and staff RPC enforces RBAC, self-guard, branch-guard & audit logs",
  { skip: !PGLITE_PATH },
  async () => {
    const { pg, db, backofficeService } = await bootstrapWaveP15Database();
    try {
      // 1. Direct UPDATE on provisioned_identities MUST remain denied with 42501
      await assert.rejects(
        () =>
          db.query(
            "UPDATE nari_identity.provisioned_identities SET full_name = 'Tampered' WHERE user_id = $1::uuid",
            [UUID_ADMIN],
          ),
        (err) => err?.code === "42501",
      );

      // 2. Non-admin staff creation requires a valid non-demo branch
      await assert.rejects(
        () =>
          backofficeService.managePostgresAdminStaff(db, {
            actorUserId: UUID_ADMIN,
            targetUserId: UUID_STAFF_1,
            action: "create",
            role: "store_manager",
            fullName: "Quản Lý Không Chi Nhánh",
            branchId: "",
          }),
        (err) => err?.code === "STAFF_BRANCH_REQUIRED" && err?.status === 400,
      );

      await assert.rejects(
        () =>
          backofficeService.managePostgresAdminStaff(db, {
            actorUserId: UUID_ADMIN,
            targetUserId: UUID_STAFF_1,
            action: "create",
            role: "store_manager",
            fullName: "Quản Lý Chi Nhánh Ảo",
            branchId: "branch-does-not-exist",
          }),
        (err) => err?.code === "STAFF_BRANCH_NOT_FOUND" && err?.status === 404,
      );

      // 3. Create staff succeeds for active admin
      const created = await backofficeService.managePostgresAdminStaff(db, {
        actorUserId: UUID_ADMIN,
        targetUserId: UUID_STAFF_1,
        action: "create",
        role: "store_manager",
        fullName: "Trần Minh Quản Lý",
        branchId: "br-q1",
        email: "ql.q1@narihome.vn",
        phone: "0908881111",
        note: "Onboard cửa hàng trưởng Q1",
      });
      assert.equal(created.userId, UUID_STAFF_1);
      assert.equal(created.role, "store_manager");
      assert.equal(created.branchId, "br-q1");
      assert.equal(created.active, true);
      assert.equal(created.email, "ql.q1@narihome.vn");

      // 4. Non-admin actor is blocked with PERMISSION_DENIED (403)
      await assert.rejects(
        () =>
          backofficeService.managePostgresAdminStaff(db, {
            actorUserId: UUID_STAFF_1,
            targetUserId: UUID_STAFF_2,
            action: "create",
            role: "cs_agent",
            fullName: "CSKH Trái Phép",
            branchId: "br-q1",
          }),
        (err) => err?.code === "PERMISSION_DENIED" && err?.status === 403,
      );

      // 5. Admin cannot self-deactivate or self-demote (SELF_MUTATION_FORBIDDEN)
      await assert.rejects(
        () =>
          backofficeService.managePostgresAdminStaff(db, {
            actorUserId: UUID_ADMIN,
            targetUserId: UUID_ADMIN,
            action: "deactivate",
          }),
        (err) => err?.code === "SELF_MUTATION_FORBIDDEN" && err?.status === 400,
      );

      await assert.rejects(
        () =>
          backofficeService.managePostgresAdminStaff(db, {
            actorUserId: UUID_ADMIN,
            targetUserId: UUID_ADMIN,
            action: "update",
            role: "store_manager",
            branchId: "br-q1",
          }),
        (err) => err?.code === "SELF_MUTATION_FORBIDDEN" && err?.status === 400,
      );

      // 6. Update, deactivate, and reactivate staff succeed
      const updated = await backofficeService.managePostgresAdminStaff(db, {
        actorUserId: UUID_ADMIN,
        targetUserId: UUID_STAFF_1,
        action: "update",
        role: "warehouse_staff",
        fullName: "Trần Minh Kho Q7",
        branchId: "br-q7",
        phone: "0908882222",
        note: "Điều chuyển sang kho Q7",
      });
      assert.equal(updated.role, "warehouse_staff");
      assert.equal(updated.branchId, "br-q7");
      assert.equal(updated.fullName, "Trần Minh Kho Q7");

      const deactivated = await backofficeService.managePostgresAdminStaff(db, {
        actorUserId: UUID_ADMIN,
        targetUserId: UUID_STAFF_1,
        action: "deactivate",
        note: "Tạm khóa nghỉ việc",
      });
      assert.equal(deactivated.active, false);

      const reactivated = await backofficeService.managePostgresAdminStaff(db, {
        actorUserId: UUID_ADMIN,
        targetUserId: UUID_STAFF_1,
        action: "reactivate",
        note: "Quay lại làm việc",
      });
      assert.equal(reactivated.active, true);

      // 7. Verify all 4 lifecycle actions were appended to staff_audit_logs
      const auditRes = await db.query(
        "SELECT action, actor_user_id, target_user_id, note FROM nari_identity.staff_audit_logs WHERE target_user_id = $1::uuid ORDER BY created_at ASC",
        [UUID_STAFF_1],
      );
      assert.deepEqual(
        auditRes.rows.map((r) => r.action),
        ["create", "update", "deactivate", "reactivate"],
      );
      assert.ok(auditRes.rows.every((r) => r.actor_user_id === UUID_ADMIN));
    } finally {
      await pg.close();
    }
  },
);

test(
  "Wave P1.5 PGlite: branches CRUD, payment confirmation, order notes, atomic stock transfer, reorder point, and customer lock under nari_catalog_runtime",
  { skip: !PGLITE_PATH },
  async () => {
    const { pg, db, orderService, erpService, backofficeService } = await bootstrapWaveP15Database();
    try {
      // 1. Branches create & update (plus duplicate code -> 409)
      const createdBranch = await backofficeService.createPostgresAdminBranch(db, {
        code: "hcmq3",
        name: "Nari Home Quận 3",
        address: "88 Nguyễn Đình Chiểu",
        city: "TP. Hồ Chí Minh",
        district: "Quận 3",
        phone: "02839301234",
        supportsNowfree2h: true,
        isActive: true,
      });
      assert.equal(createdBranch.code, "HCMQ3");
      assert.equal(createdBranch.supportsNowfree2h, true);
      assert.equal(createdBranch.isActive, true);

      await assert.rejects(
        () =>
          backofficeService.createPostgresAdminBranch(db, {
            code: "HCMQ3",
            name: "Duplicate Q3",
            address: "99 NĐC",
            city: "TP. Hồ Chí Minh",
            district: "Quận 3",
            phone: "02839301234",
          }),
        (err) => err?.code === "BRANCH_CODE_EXISTS" && err?.status === 409,
      );

      const updatedBranch = await backofficeService.updatePostgresAdminBranch(db, createdBranch.id, {
        supportsNowfree2h: false,
        isActive: false,
      });
      assert.equal(updatedBranch.supportsNowfree2h, false);
      assert.equal(updatedBranch.isActive, false);

      const allBranches = await backofficeService.listPostgresAdminBranches(db, { includeInactive: true });
      assert.equal(allBranches.length, 3);
      const activeOnly = await backofficeService.listPostgresAdminBranches(db, { includeInactive: false });
      assert.equal(activeOnly.length, 2);

      // 2. Seed stock at br-q1, create an order, confirm payment, reject double confirm, and add tracking note
      await erpService.adjustPostgresAdminInventoryStock(db, {
        sku: "NARI-001",
        branchId: "br-q1",
        delta: 15,
        reason: "Nhập kho đầu kỳ Q1",
        actorId: "admin@narihome.vn",
      });

      const createdOrder = await orderService.createPostgresOrder(db, {
        idempotencyKey: "wave-p15-order-001",
        userId: UUID_CUSTOMER,
        branchId: "br-q1",
        recipientName: "Nguyễn Lan Anh",
        recipientPhone: "0901234567",
        shippingAddress: "123 Lê Lợi, Quận 1, TP.HCM",
        deliveryType: "NariNow 2H",
        paymentMethod: "vietqr",
        items: [{ sku: "NARI-001", quantity: 3 }],
      });
      assert.equal(createdOrder.order.version, 1);

      const paidOrder = await backofficeService.confirmPostgresAdminOrderPayment(db, {
        orderId: createdOrder.order.id,
        expectedVersion: 1,
        paymentReference: "VIETQR-20261201-8899",
        note: "Đã kiểm tra sao kê MB Bank",
        actorId: "admin@narihome.vn",
      });
      assert.equal(paidOrder.paymentStatus, "paid");
      assert.equal(paidOrder.paymentReference, "VIETQR-20261201-8899");
      assert.equal(paidOrder.version, 2);
      assert.ok(
        paidOrder.events.some(
          (ev) => ev.note.includes("Xác nhận đã thu tiền thủ công") && ev.note.includes("VIETQR-20261201-8899"),
        ),
      );

      // Double-confirm must fail with 409 ORDER_ALREADY_PAID
      await assert.rejects(
        () =>
          backofficeService.confirmPostgresAdminOrderPayment(db, {
            orderId: createdOrder.order.id,
            expectedVersion: 2,
            paymentReference: "VIETQR-DUP",
            actorId: "admin@narihome.vn",
          }),
        (err) => err?.code === "ORDER_ALREADY_PAID" && err?.status === 409,
      );

      // Add CSKH note + shipping tracking
      const notedOrder = await backofficeService.addPostgresAdminOrderNote(db, {
        orderId: createdOrder.order.id,
        note: "Khách hẹn giao sau 15h",
        shippingCarrier: "Ahamove 2H",
        trackingCode: "AHA-998877",
        actorId: "cskh@narihome.vn",
      });
      assert.equal(notedOrder.shippingCarrier, "Ahamove 2H");
      assert.equal(notedOrder.trackingCode, "AHA-998877");
      assert.ok(notedOrder.events.some((ev) => ev.note.includes("AHA-998877")));

      // 3. Atomic stock transfer across br-q1 -> br-q7 (br-q1 has total 15, reserved 3 => available 12)
      const transferRes = await backofficeService.transferPostgresAdminInventoryStock(db, {
        sku: "NARI-001",
        fromBranchId: "br-q1",
        toBranchId: "br-q7",
        quantity: 7,
        reason: "Bổ sung hàng bán chạy Q7",
        actorId: "admin@narihome.vn",
        idempotencyKey: "xfer-001",
      });
      assert.equal(transferRes.outLog.delta, -7);
      assert.equal(transferRes.outLog.previousStock, 12);
      assert.equal(transferRes.outLog.newStock, 5);
      assert.equal(transferRes.inLog.delta, 7);
      assert.equal(transferRes.inLog.previousStock, 0);
      assert.equal(transferRes.inLog.newStock, 7);

      const q1Stock = transferRes.updatedItem.branchStock.find((b) => b.branchId === "br-q1");
      const q7Stock = transferRes.updatedItem.branchStock.find((b) => b.branchId === "br-q7");
      assert.equal(q1Stock.quantity, 8);
      assert.equal(q1Stock.availableQuantity, 5);
      assert.equal(q7Stock.quantity, 7);
      assert.equal(q7Stock.availableQuantity, 7);

      const movRes = await db.query(
        "SELECT branch_id, delta, idempotency_key FROM nari_catalog.inventory_movements WHERE idempotency_key LIKE 'xfer-001:%' ORDER BY delta ASC",
      );
      assert.equal(movRes.rows.length, 2);
      assert.equal(movRes.rows[0].delta, -7);
      assert.equal(movRes.rows[1].delta, 7);

      // Transfer exceeding remaining available stock (5) must roll back with 409 INSUFFICIENT_STOCK
      await assert.rejects(
        () =>
          backofficeService.transferPostgresAdminInventoryStock(db, {
            sku: "NARI-001",
            fromBranchId: "br-q1",
            toBranchId: "br-q7",
            quantity: 6,
            reason: "Vượt tồn khả dụng",
            actorId: "admin@narihome.vn",
            idempotencyKey: "xfer-fail",
          }),
        (err) => err?.code === "INSUFFICIENT_STOCK" && err?.status === 409,
      );

      // Verify balances unchanged after rollback
      const postFailInv = await erpService.listPostgresAdminInventory(db, { sku: "NARI-001" });
      assert.equal(postFailInv.inventory[0].branchStock.find((b) => b.branchId === "br-q1").quantity, 8);
      assert.equal(postFailInv.inventory[0].branchStock.find((b) => b.branchId === "br-q7").quantity, 7);

      // 4. Update reorderPoint threshold
      const updatedInv = await backofficeService.updatePostgresAdminReorderPoint(db, {
        sku: "NARI-001",
        branchId: "br-q1",
        reorderPoint: 25,
      });
      assert.equal(updatedInv.reorderPoint, 25);
      assert.equal(updatedInv.warehouseStatus, "low_stock");

      // 5. Toggle customer is_locked
      const lockedCustomer = await backofficeService.setPostgresAdminCustomerLock(db, {
        userId: UUID_CUSTOMER,
        locked: true,
        reason: "Vi phạm chính sách bom hàng",
      });
      assert.equal(lockedCustomer.status, "locked");
      assert.equal(lockedCustomer.ordersCount, 1);

      const unlockedCustomer = await backofficeService.setPostgresAdminCustomerLock(db, {
        userId: UUID_CUSTOMER,
        locked: false,
      });
      assert.equal(unlockedCustomer.status, "active");
    } finally {
      await pg.close();
    }
  },
);
