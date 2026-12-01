import "server-only";
import { randomUUID } from "node:crypto";
import type {
  ErpBranchSummary,
  ErpOrderRecord,
  InventoryAuditLog,
  InventoryRecord,
  StaffRole,
  UserRecord,
} from "@/lib/erp-types";
import type { CatalogSqlDatabase } from "@/lib/server/postgres-catalog-repository";
import {
  ErpServiceError,
  listPostgresAdminInventory,
  listPostgresAdminOrders,
} from "@/lib/server/postgres-erp-service";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BRANCH_CODE_REGEX = /^[A-Z0-9_-]{2,40}$/;
const BRANCH_PHONE_REGEX = /^(?:0\d{8,10}|1[89]00[\s-]?\d{4,6})$/;
const VALID_STAFF_ROLES = new Set<StaffRole>([
  "admin",
  "store_manager",
  "warehouse_staff",
  "cs_agent",
]);

function getPgCode(error: unknown): string | undefined {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? "");
}

function asInt(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (typeof value === "string" || typeof value === "bigint") {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  return fallback;
}

function asTimestamp(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : "";
}

export interface ManageStaffInput {
  actorUserId: string;
  targetUserId: string;
  action: "create" | "update" | "deactivate" | "reactivate";
  role?: StaffRole;
  fullName?: string;
  branchId?: string | null;
  active?: boolean;
  email?: string;
  phone?: string;
  note?: string;
}

export interface ManagedStaffResult {
  userId: string;
  role: StaffRole;
  fullName: string;
  branchId: string | null;
  active: boolean;
  email: string;
  phone: string;
}

/** Execute admin-only staff provisioning/update/offboarding via controlled SECURITY DEFINER RPC. */
export async function managePostgresAdminStaff(
  database: CatalogSqlDatabase,
  input: ManageStaffInput,
): Promise<ManagedStaffResult> {
  const actorUserId = typeof input.actorUserId === "string" ? input.actorUserId.trim() : "";
  const targetUserId = typeof input.targetUserId === "string" ? input.targetUserId.trim() : "";
  if (!UUID_REGEX.test(actorUserId) || !UUID_REGEX.test(targetUserId)) {
    throw new ErpServiceError("STAFF_USER_ID_INVALID", 400, "Mã tài khoản nhân sự phải là UUID hợp lệ.");
  }
  if (input.role !== undefined && !VALID_STAFF_ROLES.has(input.role)) {
    throw new ErpServiceError("STAFF_ROLE_INVALID", 400, "Vai trò nhân sự không hợp lệ.");
  }

  try {
    const res = await database.query(
      `SELECT nari_identity.admin_manage_staff(
         $1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10
       ) AS result`,
      [
        actorUserId,
        targetUserId,
        input.action,
        input.role ?? null,
        input.fullName ?? null,
        input.branchId ?? null,
        input.active ?? null,
        input.email ?? null,
        input.phone ?? null,
        input.note ?? "",
      ],
    );
    const raw = res.rows[0]?.result;
    const parsed = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") {
      throw new ErpServiceError("STAFF_MUTATION_FAILED", 400, "Không nhận được phản hồi quản trị nhân sự.");
    }
    return {
      userId: String(parsed.userId ?? targetUserId),
      role: String(parsed.role ?? "cs_agent") as StaffRole,
      fullName: String(parsed.fullName ?? ""),
      branchId: typeof parsed.branchId === "string" && parsed.branchId ? parsed.branchId : null,
      active: Boolean(parsed.active),
      email: typeof parsed.email === "string" ? parsed.email : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
    };
  } catch (error) {
    if (error instanceof ErpServiceError) throw error;
    const pgCode = getPgCode(error);
    const msg = getErrorMessage(error);
    if (pgCode === "42883" || msg.includes("admin_manage_staff")) {
      throw new ErpServiceError(
        "STAFF_PROVISIONING_OUT_OF_BAND",
        501,
        "Cần áp dụng migration 202612010001_backoffice_staff_branches.sql để bật quản lý nhân sự trực tiếp trên web.",
      );
    }
    if (msg.includes("ACTOR_NOT_ADMIN")) {
      throw new ErpServiceError("PERMISSION_DENIED", 403, "Chỉ Quản trị viên hoạt động mới có quyền quản lý nhân sự.");
    }
    if (msg.includes("SELF_MUTATION_FORBIDDEN")) {
      throw new ErpServiceError("SELF_MUTATION_FORBIDDEN", 400, "Không thể tự khóa hoặc tự hạ quyền tài khoản Quản trị viên của chính mình.");
    }
    if (msg.includes("STAFF_ALREADY_EXISTS")) {
      throw new ErpServiceError("STAFF_ALREADY_EXISTS", 409, "Tài khoản này đã tồn tại trong danh sách nhân sự.");
    }
    if (msg.includes("STAFF_NOT_FOUND")) {
      throw new ErpServiceError("STAFF_NOT_FOUND", 404, "Không tìm thấy hồ sơ nhân sự.");
    }
    if (msg.includes("STAFF_BRANCH_NOT_FOUND")) {
      throw new ErpServiceError("STAFF_BRANCH_NOT_FOUND", 404, "Chi nhánh được chọn không tồn tại hoặc không hợp lệ.");
    }
    if (msg.includes("STAFF_BRANCH_REQUIRED")) {
      throw new ErpServiceError("STAFF_BRANCH_REQUIRED", 400, "Nhân sự không phải Admin bắt buộc phải gán vào một chi nhánh.");
    }
    if (msg.includes("STAFF_FULLNAME_REQUIRED")) {
      throw new ErpServiceError("STAFF_FULLNAME_REQUIRED", 400, "Vui lòng nhập họ tên nhân sự.");
    }
    if (msg.includes("STAFF_ROLE_INVALID")) {
      throw new ErpServiceError("STAFF_ROLE_INVALID", 400, "Vai trò nhân sự không hợp lệ.");
    }
    throw error;
  }
}

/** List merchant branches for Admin/Staff management (optionally including inactive branches). */
export async function listPostgresAdminBranches(
  database: CatalogSqlDatabase,
  options?: { includeInactive?: boolean; scopedBranchId?: string | null },
): Promise<ErpBranchSummary[]> {
  const conditions: string[] = [
    "NOT b.is_demo",
    "(b.source_id IS NULL OR EXISTS (SELECT 1 FROM nari_catalog.sources s WHERE s.id = b.source_id AND s.verification_state = 'merchant'))",
  ];
  const values: unknown[] = [];
  if (!options?.includeInactive) {
    conditions.push("b.is_active = true");
  }
  if (options?.scopedBranchId) {
    values.push(options.scopedBranchId);
    conditions.push(`b.id = $${values.length}`);
  }

  const res = await database.query(
    `SELECT b.id, b.code, b.name, b.address, b.city, b.district, b.phone,
            b.supports_nowfree_2h, b.is_active
     FROM nari_catalog.branches b
     WHERE ${conditions.join(" AND ")}
     ORDER BY b.is_active DESC, b.city ASC, b.name ASC`,
    values,
  );

  return res.rows.map((row) => ({
    id: String(row.id ?? ""),
    code: String(row.code ?? ""),
    name: String(row.name ?? ""),
    address: String(row.address ?? ""),
    city: String(row.city ?? ""),
    district: String(row.district ?? ""),
    phone: String(row.phone ?? ""),
    supportsNowfree2h: Boolean(row.supports_nowfree_2h),
    isActive: Boolean(row.is_active),
  }));
}

export interface CreateAdminBranchInput {
  code: string;
  name: string;
  address: string;
  city: string;
  district: string;
  phone: string;
  supportsNowfree2h?: boolean;
  isActive?: boolean;
}

/** Create a new merchant branch in nari_catalog.branches. */
export async function createPostgresAdminBranch(
  database: CatalogSqlDatabase,
  input: CreateAdminBranchInput,
): Promise<ErpBranchSummary> {
  const code = typeof input.code === "string" ? input.code.trim().toUpperCase() : "";
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 160) : "";
  const address = typeof input.address === "string" ? input.address.trim().slice(0, 300) : "";
  const city = typeof input.city === "string" ? input.city.trim().slice(0, 100) : "";
  const district = typeof input.district === "string" ? input.district.trim().slice(0, 100) : "";
  const phone = typeof input.phone === "string" ? input.phone.trim() : "";

  if (!BRANCH_CODE_REGEX.test(code)) {
    throw new ErpServiceError("BRANCH_CODE_INVALID", 400, "Mã chi nhánh phải gồm 2–40 ký tự chữ in hoa, số, gạch ngang hoặc gạch dưới.");
  }
  if (!name) throw new ErpServiceError("BRANCH_NAME_REQUIRED", 400, "Vui lòng nhập tên chi nhánh.");
  if (!address) throw new ErpServiceError("BRANCH_ADDRESS_REQUIRED", 400, "Vui lòng nhập địa chỉ chi nhánh.");
  if (!city || !district) throw new ErpServiceError("BRANCH_LOCATION_REQUIRED", 400, "Vui lòng nhập Tỉnh/Thành và Quận/Huyện.");
  if (!BRANCH_PHONE_REGEX.test(phone)) {
    throw new ErpServiceError("BRANCH_PHONE_INVALID", 400, "Số điện thoại chi nhánh không hợp lệ.");
  }

  const id = `branch-${code.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const supportsNowfree2h = Boolean(input.supportsNowfree2h);
  const isActive = input.isActive !== false;

  try {
    const res = await database.query(
      `INSERT INTO nari_catalog.branches (
         id, code, name, address, city, district, phone, supports_nowfree_2h, supports_clinic, is_active, is_demo
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, $9, false)
       RETURNING id, code, name, address, city, district, phone, supports_nowfree_2h, is_active`,
      [id, code, name, address, city, district, phone, supportsNowfree2h, isActive],
    );
    const row = res.rows[0];
    return {
      id: String(row.id),
      code: String(row.code),
      name: String(row.name),
      address: String(row.address),
      city: String(row.city),
      district: String(row.district),
      phone: String(row.phone),
      supportsNowfree2h: Boolean(row.supports_nowfree_2h),
      isActive: Boolean(row.is_active),
    };
  } catch (error) {
    const pgCode = getPgCode(error);
    if (pgCode === "23505") {
      throw new ErpServiceError("BRANCH_CODE_EXISTS", 409, `Mã chi nhánh ${code} đã tồn tại.`);
    }
    if (pgCode === "42501") {
      throw new ErpServiceError("BRANCH_WRITE_MIGRATION_REQUIRED", 501, "Cần áp dụng migration 202612010001 để tạo/cập nhật chi nhánh.");
    }
    throw error;
  }
}

/** Update an existing merchant branch. */
export async function updatePostgresAdminBranch(
  database: CatalogSqlDatabase,
  branchId: string,
  patch: Partial<Omit<CreateAdminBranchInput, "code">>,
): Promise<ErpBranchSummary> {
  const id = typeof branchId === "string" ? branchId.trim() : "";
  if (!id) throw new ErpServiceError("BRANCH_ID_REQUIRED", 400, "Thiếu mã chi nhánh cần cập nhật.");

  if (patch.phone !== undefined && !BRANCH_PHONE_REGEX.test(patch.phone.trim())) {
    throw new ErpServiceError("BRANCH_PHONE_INVALID", 400, "Số điện thoại chi nhánh không hợp lệ.");
  }

  try {
    const existingRes = await database.query(
      `SELECT id, code, name, address, city, district, phone, supports_nowfree_2h, is_active
       FROM nari_catalog.branches
       WHERE id = $1 AND NOT is_demo
       LIMIT 1`,
      [id],
    );
    if (existingRes.rows.length !== 1) {
      throw new ErpServiceError("BRANCH_NOT_FOUND", 404, "Không tìm thấy chi nhánh.");
    }
    const cur = existingRes.rows[0];
    const nextName = patch.name !== undefined ? patch.name.trim().slice(0, 160) : String(cur.name);
    const nextAddress = patch.address !== undefined ? patch.address.trim().slice(0, 300) : String(cur.address);
    const nextCity = patch.city !== undefined ? patch.city.trim().slice(0, 100) : String(cur.city);
    const nextDistrict = patch.district !== undefined ? patch.district.trim().slice(0, 100) : String(cur.district);
    const nextPhone = patch.phone !== undefined ? patch.phone.trim() : String(cur.phone);
    const nextNowfree = patch.supportsNowfree2h !== undefined ? Boolean(patch.supportsNowfree2h) : Boolean(cur.supports_nowfree_2h);
    const nextActive = patch.isActive !== undefined ? Boolean(patch.isActive) : Boolean(cur.is_active);

    if (!nextName || !nextAddress || !nextCity || !nextDistrict) {
      throw new ErpServiceError("BRANCH_FIELDS_REQUIRED", 400, "Tên, địa chỉ và khu vực chi nhánh không được để trống.");
    }

    const updatedRes = await database.query(
      `UPDATE nari_catalog.branches
       SET name = $2,
           address = $3,
           city = $4,
           district = $5,
           phone = $6,
           supports_nowfree_2h = $7,
           is_active = $8,
           updated_at = now()
       WHERE id = $1 AND NOT is_demo
       RETURNING id, code, name, address, city, district, phone, supports_nowfree_2h, is_active`,
      [id, nextName, nextAddress, nextCity, nextDistrict, nextPhone, nextNowfree, nextActive],
    );
    const row = updatedRes.rows[0];
    return {
      id: String(row.id),
      code: String(row.code),
      name: String(row.name),
      address: String(row.address),
      city: String(row.city),
      district: String(row.district),
      phone: String(row.phone),
      supportsNowfree2h: Boolean(row.supports_nowfree_2h),
      isActive: Boolean(row.is_active),
    };
  } catch (error) {
    if (error instanceof ErpServiceError) throw error;
    if (getPgCode(error) === "42501") {
      throw new ErpServiceError("BRANCH_WRITE_MIGRATION_REQUIRED", 501, "Cần áp dụng migration 202612010001 để cập nhật chi nhánh.");
    }
    throw error;
  }
}

/** Manually reconcile & confirm payment (unpaid -> paid) for VietQR/COD orders with audit trail. */
export async function confirmPostgresAdminOrderPayment(
  database: CatalogSqlDatabase,
  params: {
    orderId: string;
    expectedVersion?: number;
    paymentReference?: string;
    note?: string;
    actorId: string;
    scopedBranchId?: string | null;
  },
): Promise<ErpOrderRecord> {
  const identifier = typeof params.orderId === "string" ? params.orderId.trim() : "";
  if (!identifier) {
    throw new ErpServiceError("ORDER_ID_REQUIRED", 400, "Thiếu mã đơn hàng cần xác nhận thanh toán.");
  }
  const paymentReference = typeof params.paymentReference === "string" ? params.paymentReference.trim().slice(0, 120) : "";
  const extraNote = typeof params.note === "string" ? params.note.trim().slice(0, 300) : "";
  const actorId = params.actorId.trim() || "admin";

  const orderCode = await database.transaction(async (conn) => {
    const res = await conn.query(
      `SELECT id, order_code, branch_id, status, payment_status, version
       FROM nari_orders.orders
       WHERE id = $1 OR order_code = $1
       LIMIT 1
       FOR UPDATE`,
      [identifier],
    );
    if (res.rows.length !== 1) {
      throw new ErpServiceError("ORDER_NOT_FOUND", 404, `Không tìm thấy đơn hàng: ${identifier}`);
    }
    const row = res.rows[0];
    const orderBranchId = typeof row.branch_id === "string" && row.branch_id ? row.branch_id : null;
    if (params.scopedBranchId && orderBranchId !== params.scopedBranchId) {
      throw new ErpServiceError("PERMISSION_DENIED", 403, "Bạn không có quyền xác nhận thanh toán đơn hàng chi nhánh khác.");
    }
    const currentVersion = asInt(row.version, 1);
    if (params.expectedVersion !== undefined && params.expectedVersion !== currentVersion) {
      throw new ErpServiceError("ORDER_VERSION_CONFLICT", 409, "Đơn hàng vừa được cập nhật bởi người khác. Vui lòng tải lại.");
    }
    const status = String(row.status);
    if (status === "cancelled" || status === "returned") {
      throw new ErpServiceError("ORDER_PAYMENT_NOT_ALLOWED", 409, "Không thể xác nhận thanh toán cho đơn đã hủy hoặc hoàn trả.");
    }
    if (String(row.payment_status) === "paid") {
      throw new ErpServiceError("ORDER_ALREADY_PAID", 409, "Đơn hàng này đã được xác nhận thanh toán trước đó.");
    }

    // Update payment_status (plus payment_reference if migration applied, gracefully degrading on 42703).
    await conn.query("SAVEPOINT sp_pay_ref");
    try {
      await conn.query(
        `UPDATE nari_orders.orders
         SET payment_status = 'paid',
             payment_reference = $3,
             version = version + 1,
             updated_at = clock_timestamp()
         WHERE id = $1 AND version = $2`,
        [String(row.id), currentVersion, paymentReference],
      );
      await conn.query("RELEASE SAVEPOINT sp_pay_ref");
    } catch (err) {
      if (getPgCode(err) === "42703") {
        await conn.query("ROLLBACK TO SAVEPOINT sp_pay_ref");
        await conn.query(
          `UPDATE nari_orders.orders
           SET payment_status = 'paid',
               version = version + 1,
               updated_at = clock_timestamp()
           WHERE id = $1 AND version = $2`,
          [String(row.id), currentVersion],
        );
      } else {
        throw err;
      }
    }

    const eventNote = [
      "Xác nhận đã thu tiền thủ công",
      paymentReference ? `Mã GD: ${paymentReference}` : "",
      extraNote,
    ]
      .filter(Boolean)
      .join(" · ");

    await conn.query(
      `INSERT INTO nari_orders.order_events (
         id, order_id, from_status, to_status, actor_id, note
       )
       VALUES ($1, $2, $3, $3, $4, $5)`,
      [randomUUID(), String(row.id), status, actorId, eventNote],
    );

    return String(row.order_code);
  });

  const refreshed = await listPostgresAdminOrders(database, {
    search: orderCode,
    scopedBranchId: params.scopedBranchId,
  });
  const order = refreshed.find((o) => o.orderCode === orderCode);
  if (!order) {
    throw new ErpServiceError("ORDER_NOT_FOUND", 404, "Không thể tải lại đơn hàng sau khi xác nhận thanh toán.");
  }
  return order;
}

/** Append a CSKH/staff operational note (and optional tracking code) to an order's immutable event log. */
export async function addPostgresAdminOrderNote(
  database: CatalogSqlDatabase,
  params: {
    orderId: string;
    note: string;
    shippingCarrier?: string;
    trackingCode?: string;
    actorId: string;
    scopedBranchId?: string | null;
  },
): Promise<ErpOrderRecord> {
  const identifier = typeof params.orderId === "string" ? params.orderId.trim() : "";
  const note = typeof params.note === "string" ? params.note.trim().slice(0, 500) : "";
  const shippingCarrier = typeof params.shippingCarrier === "string" ? params.shippingCarrier.trim().slice(0, 80) : "";
  const trackingCode = typeof params.trackingCode === "string" ? params.trackingCode.trim().slice(0, 80) : "";

  if (!identifier) throw new ErpServiceError("ORDER_ID_REQUIRED", 400, "Thiếu mã đơn hàng.");
  if (!note && !trackingCode) {
    throw new ErpServiceError("ORDER_NOTE_REQUIRED", 400, "Vui lòng nhập ghi chú hoặc mã vận đơn.");
  }

  const orderCode = await database.transaction(async (conn) => {
    const res = await conn.query(
      `SELECT id, order_code, branch_id, status
       FROM nari_orders.orders
       WHERE id = $1 OR order_code = $1
       LIMIT 1
       FOR UPDATE`,
      [identifier],
    );
    if (res.rows.length !== 1) {
      throw new ErpServiceError("ORDER_NOT_FOUND", 404, `Không tìm thấy đơn hàng: ${identifier}`);
    }
    const row = res.rows[0];
    const orderBranchId = typeof row.branch_id === "string" && row.branch_id ? row.branch_id : null;
    if (params.scopedBranchId && orderBranchId !== params.scopedBranchId) {
      throw new ErpServiceError("PERMISSION_DENIED", 403, "Bạn không có quyền ghi chú đơn hàng chi nhánh khác.");
    }

    if (shippingCarrier || trackingCode) {
      await conn.query("SAVEPOINT sp_track");
      try {
        await conn.query(
          `UPDATE nari_orders.orders
           SET shipping_carrier = CASE WHEN $2 <> '' THEN $2 ELSE shipping_carrier END,
               tracking_code = CASE WHEN $3 <> '' THEN $3 ELSE tracking_code END,
               updated_at = clock_timestamp()
           WHERE id = $1`,
          [String(row.id), shippingCarrier, trackingCode],
        );
        await conn.query("RELEASE SAVEPOINT sp_track");
      } catch (err) {
        if (getPgCode(err) === "42703") {
          await conn.query("ROLLBACK TO SAVEPOINT sp_track");
        } else {
          throw err;
        }
      }
    }

    const fullNote = [
      note,
      shippingCarrier || trackingCode ? `Vận đơn: ${[shippingCarrier, trackingCode].filter(Boolean).join(" - ")}` : "",
    ]
      .filter(Boolean)
      .join(" · ");

    await conn.query(
      `INSERT INTO nari_orders.order_events (
         id, order_id, from_status, to_status, actor_id, note
       )
       VALUES ($1, $2, $3, $3, $4, $5)`,
      [randomUUID(), String(row.id), String(row.status), params.actorId.trim() || "staff", fullNote],
    );

    return String(row.order_code);
  });

  const refreshed = await listPostgresAdminOrders(database, {
    search: orderCode,
    scopedBranchId: params.scopedBranchId,
  });
  const order = refreshed.find((o) => o.orderCode === orderCode);
  if (!order) throw new ErpServiceError("ORDER_NOT_FOUND", 404, "Không thể tải lại đơn hàng.");
  return order;
}

/** Atomically transfer available stock between two branches in canonical branch_id ASC lock order (deadlock-free). */
export async function transferPostgresAdminInventoryStock(
  database: CatalogSqlDatabase,
  params: {
    sku: string;
    fromBranchId: string;
    toBranchId: string;
    quantity: number;
    reason?: string;
    actorId: string;
    idempotencyKey?: string;
  },
): Promise<{ updatedItem: InventoryRecord; outLog: InventoryAuditLog; inLog: InventoryAuditLog }> {
  const sku = typeof params.sku === "string" ? params.sku.trim() : "";
  const fromInput = typeof params.fromBranchId === "string" ? params.fromBranchId.trim() : "";
  const toInput = typeof params.toBranchId === "string" ? params.toBranchId.trim() : "";
  const qty = params.quantity;
  const reason = (params.reason?.trim() || "Điều chuyển tồn kho liên chi nhánh").slice(0, 200);
  const actorId = params.actorId.trim() || "admin";

  if (!sku) throw new ErpServiceError("SKU_REQUIRED", 400, "Vui lòng chọn mã SKU cần điều chuyển.");
  if (!fromInput || !toInput) throw new ErpServiceError("BRANCH_REQUIRED", 400, "Vui lòng chọn đầy đủ kho xuất và kho nhận.");
  if (fromInput === toInput) throw new ErpServiceError("TRANSFER_SAME_BRANCH", 400, "Kho xuất và kho nhận phải khác nhau.");
  if (!Number.isInteger(qty) || qty < 1 || qty > 100_000) {
    throw new ErpServiceError("TRANSFER_QTY_INVALID", 400, "Số lượng điều chuyển phải là số nguyên dương.");
  }

  const { outLog, inLog } = await database.transaction(async (conn) => {
    const branchesRes = await conn.query(
      `SELECT id, code, name
       FROM nari_catalog.branches
       WHERE (id = $1 OR code = $1 OR id = $2 OR code = $2)
         AND is_active = true AND NOT is_demo`,
      [fromInput, toInput],
    );
    const findBranch = (input: string) =>
      branchesRes.rows.find((r) => String(r.id) === input || String(r.code) === input);
    const fromBranch = findBranch(fromInput);
    const toBranch = findBranch(toInput);
    if (!fromBranch) throw new ErpServiceError("FROM_BRANCH_NOT_FOUND", 404, `Không tìm thấy kho xuất: ${fromInput}`);
    if (!toBranch) throw new ErpServiceError("TO_BRANCH_NOT_FOUND", 404, `Không tìm thấy kho nhận: ${toInput}`);

    const fromId = String(fromBranch.id);
    const toId = String(toBranch.id);
    if (fromId === toId) throw new ErpServiceError("TRANSFER_SAME_BRANCH", 400, "Kho xuất và kho nhận phải khác nhau.");

    const prodRes = await conn.query(
      `SELECT id, sku, name FROM nari_catalog.products WHERE sku = $1 AND hidden_at IS NULL AND NOT is_demo`,
      [sku],
    );
    if (prodRes.rows.length !== 1) throw new ErpServiceError("PRODUCT_NOT_FOUND", 404, `Không tìm thấy SKU: ${sku}`);
    const productId = String(prodRes.rows[0].id);
    const productName = String(prodRes.rows[0].name);

    // Ensure destination row exists, then lock BOTH balances in canonical branch_id ASC order.
    await conn.query(
      `INSERT INTO nari_catalog.inventory_balances (branch_id, product_id, total_stock, reserved_stock, reorder_point, updated_at)
       VALUES ($1, $2, 0, 0, 10, now())
       ON CONFLICT (branch_id, product_id) DO NOTHING`,
      [toId, productId],
    );

    const orderedBranchIds = fromId < toId ? [fromId, toId] : [toId, fromId];
    const balRes = await conn.query(
      `SELECT branch_id, total_stock, reserved_stock
       FROM nari_catalog.inventory_balances
       WHERE product_id = $1 AND branch_id = ANY($2::text[])
       ORDER BY branch_id ASC
       FOR NO KEY UPDATE`,
      [productId, orderedBranchIds],
    );

    const balMap = new Map<string, { total: number; reserved: number }>();
    for (const row of balRes.rows) {
      balMap.set(String(row.branch_id), {
        total: asInt(row.total_stock, 0),
        reserved: asInt(row.reserved_stock, 0),
      });
    }

    const fromBal = balMap.get(fromId);
    const toBal = balMap.get(toId) ?? { total: 0, reserved: 0 };
    const fromAvailable = fromBal ? fromBal.total - fromBal.reserved : 0;
    if (!fromBal || fromAvailable < qty) {
      throw new ErpServiceError(
        "INSUFFICIENT_STOCK",
        409,
        `Kho xuất ${String(fromBranch.name)} chỉ còn ${fromAvailable} sản phẩm khả dụng (cần ${qty}).`,
      );
    }

    await conn.query(
      `UPDATE nari_catalog.inventory_balances
       SET total_stock = total_stock - $3, updated_at = now()
       WHERE branch_id = $1 AND product_id = $2`,
      [fromId, productId, qty],
    );
    await conn.query(
      `UPDATE nari_catalog.inventory_balances
       SET total_stock = total_stock + $3, updated_at = now()
       WHERE branch_id = $1 AND product_id = $2`,
      [toId, productId, qty],
    );

    const transferKey = params.idempotencyKey?.trim() || `transfer:${randomUUID()}`;
    const outId = randomUUID();
    const inId = randomUUID();
    const outReason = `Chuyển đến ${String(toBranch.code)}: ${reason}`;
    const inReason = `Nhận từ ${String(fromBranch.code)}: ${reason}`;
    const toAvailable = toBal.total - toBal.reserved;

    const outMovRes = await conn.query(
      `INSERT INTO nari_catalog.inventory_movements (
         id, branch_id, product_id, delta, previous_stock, new_stock, reason, actor_id, idempotency_key
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING created_at`,
      [outId, fromId, productId, -qty, fromAvailable, fromAvailable - qty, outReason, actorId, `${transferKey}:out`],
    );
    const inMovRes = await conn.query(
      `INSERT INTO nari_catalog.inventory_movements (
         id, branch_id, product_id, delta, previous_stock, new_stock, reason, actor_id, idempotency_key
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING created_at`,
      [inId, toId, productId, qty, toAvailable, toAvailable + qty, inReason, actorId, `${transferKey}:in`],
    );

    return {
      outLog: {
        id: outId,
        sku,
        productName,
        delta: -qty,
        previousStock: fromAvailable,
        newStock: fromAvailable - qty,
        reason: outReason,
        staffCode: actorId,
        branchId: fromId,
        branchName: String(fromBranch.name),
        timestamp: asTimestamp(outMovRes.rows[0]?.created_at) || new Date().toISOString(),
      },
      inLog: {
        id: inId,
        sku,
        productName,
        delta: qty,
        previousStock: toAvailable,
        newStock: toAvailable + qty,
        reason: inReason,
        staffCode: actorId,
        branchId: toId,
        branchName: String(toBranch.name),
        timestamp: asTimestamp(inMovRes.rows[0]?.created_at) || new Date().toISOString(),
      },
    };
  });

  const { inventory } = await listPostgresAdminInventory(database, { sku });
  const updatedItem = inventory[0];
  if (!updatedItem) throw new ErpServiceError("PRODUCT_NOT_FOUND", 404, "Không thể tải lại tồn kho sau khi điều chuyển.");
  return { updatedItem, outLog, inLog };
}

/** Update reorder_point threshold for a SKU at a branch. */
export async function updatePostgresAdminReorderPoint(
  database: CatalogSqlDatabase,
  params: {
    sku: string;
    branchId: string;
    reorderPoint: number;
    scopedBranchId?: string | null;
  },
): Promise<InventoryRecord> {
  const sku = typeof params.sku === "string" ? params.sku.trim() : "";
  const branchInput = typeof params.branchId === "string" ? params.branchId.trim() : "";
  if (!sku || !branchInput) throw new ErpServiceError("REORDER_INPUT_REQUIRED", 400, "Thiếu SKU hoặc chi nhánh.");
  if (!Number.isInteger(params.reorderPoint) || params.reorderPoint < 0 || params.reorderPoint > 100_000) {
    throw new ErpServiceError("REORDER_POINT_INVALID", 400, "Ngưỡng cảnh báo tồn kho phải từ 0 đến 100.000.");
  }

  await database.transaction(async (conn) => {
    const branchRes = await conn.query(
      `SELECT id FROM nari_catalog.branches WHERE (id = $1 OR code = $1) AND NOT is_demo LIMIT 1`,
      [branchInput],
    );
    if (branchRes.rows.length !== 1) throw new ErpServiceError("BRANCH_NOT_FOUND", 404, "Không tìm thấy chi nhánh.");
    const branchId = String(branchRes.rows[0].id);
    if (params.scopedBranchId && branchId !== params.scopedBranchId) {
      throw new ErpServiceError("PERMISSION_DENIED", 403, "Bạn không có quyền chỉnh ngưỡng tồn kho chi nhánh khác.");
    }

    const prodRes = await conn.query(
      `SELECT id FROM nari_catalog.products WHERE sku = $1 AND hidden_at IS NULL AND NOT is_demo LIMIT 1`,
      [sku],
    );
    if (prodRes.rows.length !== 1) throw new ErpServiceError("PRODUCT_NOT_FOUND", 404, `Không tìm thấy SKU: ${sku}`);
    const productId = String(prodRes.rows[0].id);

    await conn.query(
      `INSERT INTO nari_catalog.inventory_balances (branch_id, product_id, total_stock, reserved_stock, reorder_point, updated_at)
       VALUES ($1, $2, 0, 0, $3, now())
       ON CONFLICT (branch_id, product_id) DO UPDATE
         SET reorder_point = EXCLUDED.reorder_point,
             updated_at = now()`,
      [branchId, productId, params.reorderPoint],
    );
  });

  const { inventory } = await listPostgresAdminInventory(database, {
    sku,
    scopedBranchId: params.scopedBranchId,
  });
  if (!inventory[0]) throw new ErpServiceError("PRODUCT_NOT_FOUND", 404, "Không thể tải tồn kho sau khi cập nhật ngưỡng.");
  return inventory[0];
}

/** Toggle customer lock status in nari_identity.customer_profiles (requires Wave P1.5 migration). */
export async function setPostgresAdminCustomerLock(
  database: CatalogSqlDatabase,
  params: { userId: string; locked: boolean; reason?: string },
): Promise<UserRecord> {
  const userId = typeof params.userId === "string" ? params.userId.trim() : "";
  if (!UUID_REGEX.test(userId)) {
    throw new ErpServiceError("USER_ID_INVALID", 400, "Mã khách hàng phải là UUID hợp lệ.");
  }
  const reason = params.locked ? (params.reason?.trim() || "Khóa bởi Quản trị viên").slice(0, 300) : "";

  try {
    return await database.transaction(async (conn) => {
      const updatedRes = await conn.query(
        `UPDATE nari_identity.customer_profiles
         SET is_locked = $2,
             locked_reason = $3,
             updated_at = clock_timestamp()
         WHERE user_id = $1::uuid
         RETURNING user_id, email, full_name, phone, default_address, tier, loyalty_points, is_locked, created_at`,
        [userId, params.locked, reason],
      );
      if (updatedRes.rows.length !== 1) {
        throw new ErpServiceError("USER_NOT_FOUND", 404, "Không tìm thấy hồ sơ khách hàng.");
      }
      const row = updatedRes.rows[0];
      const aggRes = await conn.query(
        `SELECT COUNT(*)::int AS orders_count,
                COALESCE(SUM(total_amount), 0)::bigint AS total_spent
         FROM nari_orders.orders
         WHERE user_id = $1::uuid AND status <> 'cancelled'`,
        [userId],
      );
      return {
        id: String(row.user_id),
        fullName: String(row.full_name || row.email || "Khách hàng"),
        phone: String(row.phone ?? ""),
        email: String(row.email ?? ""),
        tier: String(row.tier ?? "Member") as UserRecord["tier"],
        loyaltyPoints: asInt(row.loyalty_points, 0),
        totalSpent: asInt(aggRes.rows[0]?.total_spent, 0),
        ordersCount: asInt(aggRes.rows[0]?.orders_count, 0),
        address: String(row.default_address ?? ""),
        status: row.is_locked ? "locked" : "active",
        createdAt: asTimestamp(row.created_at),
      };
    });
  } catch (error) {
    if (error instanceof ErpServiceError) throw error;
    if (getPgCode(error) === "42703") {
      throw new ErpServiceError(
        "CUSTOMER_LOCK_UNSUPPORTED",
        400,
        "Chức năng khóa/mở khóa tài khoản khách hàng cần áp dụng migration 202612010001_backoffice_staff_branches.sql.",
      );
    }
    throw error;
  }
}
