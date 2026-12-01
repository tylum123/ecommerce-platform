import { randomBytes, randomUUID } from "node:crypto";
import type { CatalogSqlConnection, CatalogSqlDatabase } from "@/lib/server/postgres-catalog-repository";

export type WarrantyErrorStatus = 400 | 404 | 409;

export type WarrantyClaimType = "return_30d" | "warranty" | "exchange";

export type WarrantyClaimStatus = "submitted" | "inspecting" | "approved" | "rejected" | "completed";

export class WarrantyServiceError extends Error {
  readonly code: string;
  readonly status: WarrantyErrorStatus;

  constructor(code: string, status: WarrantyErrorStatus = 400, message?: string) {
    super(message || code);
    this.name = "WarrantyServiceError";
    this.code = code;
    this.status = status;
  }
}

export interface WarrantyRequestRecord {
  id: string;
  claimCode: string;
  orderId: string;
  orderCode: string;
  productSku: string;
  productName: string;
  userId: string | null;
  customerName: string;
  customerPhone: string;
  claimType: WarrantyClaimType;
  reason: string;
  serialNumber: string;
  status: WarrantyClaimStatus;
  resolutionNote: string;
  handledBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface LookupWarrantyClaimsInput {
  phone: string;
  claimCode?: string;
  orderCode?: string;
}

export interface CreateWarrantyClaimInput {
  orderCode: string;
  phone: string;
  productSku: string;
  claimType: WarrantyClaimType;
  reason: string;
  serialNumber?: string;
  userId?: string | null;
}

export interface ListAdminWarrantyClaimsInput {
  status?: string;
  search?: string;
  limit?: number;
}

export interface UpdateAdminWarrantyClaimInput {
  id: string;
  status: WarrantyClaimStatus;
  resolutionNote?: string;
  actorId: string;
}

const PHONE_PATTERN = /^0[0-9]{9}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_CLAIM_TYPES: readonly WarrantyClaimType[] = ["return_30d", "warranty", "exchange"];
const VALID_STATUSES: readonly WarrantyClaimStatus[] = [
  "submitted",
  "inspecting",
  "approved",
  "rejected",
  "completed",
];

const ALLOWED_TRANSITIONS: Record<WarrantyClaimStatus, readonly WarrantyClaimStatus[]> = {
  submitted: ["submitted", "inspecting", "approved", "rejected", "completed"],
  inspecting: ["inspecting", "approved", "rejected", "completed"],
  approved: ["approved", "completed", "rejected"],
  rejected: ["rejected"],
  completed: ["completed"],
};

function getPgErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const record = error as { code?: unknown; cause?: { code?: unknown } };
  if (typeof record.code === "string") return record.code;
  if (record.cause && typeof record.cause.code === "string") return record.cause.code;
  return null;
}

function isMissingRelationError(error: unknown): boolean {
  return getPgErrorCode(error) === "42P01";
}

function toIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return new Date(0).toISOString();
}

function mapWarrantyRow(row: Record<string, unknown>): WarrantyRequestRecord {
  const rawType = String(row.claim_type ?? "warranty");
  const claimType: WarrantyClaimType = VALID_CLAIM_TYPES.includes(rawType as WarrantyClaimType)
    ? (rawType as WarrantyClaimType)
    : "warranty";

  const rawStatus = String(row.status ?? "submitted");
  const status: WarrantyClaimStatus = VALID_STATUSES.includes(rawStatus as WarrantyClaimStatus)
    ? (rawStatus as WarrantyClaimStatus)
    : "submitted";

  return {
    id: String(row.id ?? ""),
    claimCode: String(row.claim_code ?? ""),
    orderId: String(row.order_id ?? ""),
    orderCode: String(row.order_code ?? ""),
    productSku: String(row.product_sku ?? ""),
    productName: String(row.product_name ?? ""),
    userId: typeof row.user_id === "string" ? row.user_id : null,
    customerName: String(row.customer_name ?? ""),
    customerPhone: String(row.customer_phone ?? ""),
    claimType,
    reason: String(row.reason ?? ""),
    serialNumber: String(row.serial_number ?? ""),
    status,
    resolutionNote: String(row.resolution_note ?? ""),
    handledBy: String(row.handled_by ?? ""),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

export function generateWarrantyClaimCode(now = new Date()): string {
  const vnParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = vnParts.find((part) => part.type === "year")?.value ?? String(now.getUTCFullYear());
  const month =
    vnParts.find((part) => part.type === "month")?.value ?? String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = vnParts.find((part) => part.type === "day")?.value ?? String(now.getUTCDate()).padStart(2, "0");
  const suffix = randomBytes(3).toString("hex").toUpperCase();
  return `RMA-${year}${month}${day}-${suffix}`;
}

/** Public/customer lookup requiring matching phone plus claimCode and/or orderCode. Gracefully handles 42P01. */
export async function lookupWarrantyClaims(
  db: CatalogSqlConnection,
  input: LookupWarrantyClaimsInput,
): Promise<WarrantyRequestRecord[]> {
  const phone = input.phone.trim();
  const claimCode = input.claimCode?.trim() || "";
  const orderCode = input.orderCode?.trim() || "";

  if (!PHONE_PATTERN.test(phone)) {
    throw new WarrantyServiceError(
      "WARRANTY_PHONE_INVALID",
      400,
      "Số điện thoại phải gồm 10 chữ số bắt đầu bằng 0.",
    );
  }
  if (!claimCode && !orderCode) {
    throw new WarrantyServiceError(
      "WARRANTY_CODE_REQUIRED",
      400,
      "Vui lòng nhập mã yêu cầu bảo hành (RMA) hoặc mã đơn hàng.",
    );
  }

  try {
    const clauses: string[] = ["customer_phone = $1"];
    const values: unknown[] = [phone];

    if (claimCode && orderCode) {
      clauses.push("(UPPER(claim_code) = UPPER($2) OR UPPER(order_code) = UPPER($3))");
      values.push(claimCode, orderCode);
    } else if (claimCode) {
      clauses.push("UPPER(claim_code) = UPPER($2)");
      values.push(claimCode);
    } else {
      clauses.push("UPPER(order_code) = UPPER($2)");
      values.push(orderCode);
    }

    const res = await db.query(
      `SELECT id, claim_code, order_id, order_code, product_sku, product_name, user_id,
              customer_name, customer_phone, claim_type, reason, serial_number,
              status, resolution_note, handled_by, created_at, updated_at
       FROM nari_orders.warranty_requests
       WHERE ${clauses.join(" AND ")}
       ORDER BY created_at DESC
       LIMIT 20`,
      values,
    );

    return res.rows.map(mapWarrantyRow);
  } catch (error) {
    if (isMissingRelationError(error)) {
      return [];
    }
    throw error;
  }
}

/**
 * Create a verified RMA warranty/return/exchange claim.
 * Verifies orderCode + phone match an existing delivered order and productSku belongs to that order.
 */
export async function createWarrantyClaim(
  db: CatalogSqlDatabase,
  input: CreateWarrantyClaimInput,
): Promise<WarrantyRequestRecord> {
  const orderCode = input.orderCode.trim();
  const phone = input.phone.trim();
  const productSku = input.productSku.trim();
  const claimType = input.claimType;
  const reason = input.reason.trim();
  const serialNumber = (input.serialNumber ?? "").trim().slice(0, 120);
  const userId = input.userId?.trim() || null;

  if (!orderCode) {
    throw new WarrantyServiceError("WARRANTY_ORDER_CODE_REQUIRED", 400, "Vui lòng nhập mã đơn hàng.");
  }
  if (!PHONE_PATTERN.test(phone)) {
    throw new WarrantyServiceError(
      "WARRANTY_PHONE_INVALID",
      400,
      "Số điện thoại phải gồm 10 chữ số bắt đầu bằng 0.",
    );
  }
  if (!productSku) {
    throw new WarrantyServiceError("WARRANTY_PRODUCT_SKU_REQUIRED", 400, "Vui lòng chọn mã sản phẩm (SKU).");
  }
  if (!VALID_CLAIM_TYPES.includes(claimType)) {
    throw new WarrantyServiceError("WARRANTY_CLAIM_TYPE_INVALID", 400, "Loại yêu cầu bảo hành/đổi trả không hợp lệ.");
  }
  if (reason.length < 5 || reason.length > 1000) {
    throw new WarrantyServiceError(
      "WARRANTY_REASON_INVALID",
      400,
      "Lý do yêu cầu bảo hành/đổi trả phải từ 5 đến 1000 ký tự.",
    );
  }
  if (userId && !UUID_PATTERN.test(userId)) {
    throw new WarrantyServiceError("WARRANTY_USER_INVALID", 400, "Tài khoản không hợp lệ.");
  }

  return db.transaction(async (tx) => {
    const orderRes = await tx.query(
      `SELECT id, order_code, user_id, recipient_name, recipient_phone, status
       FROM nari_orders.orders
       WHERE UPPER(order_code) = UPPER($1)
         AND recipient_phone = $2
       LIMIT 1`,
      [orderCode, phone],
    );

    if (orderRes.rows.length !== 1) {
      throw new WarrantyServiceError(
        "WARRANTY_ORDER_NOT_FOUND",
        404,
        "Không tìm thấy đơn hàng khớp với mã đơn và số điện thoại đã nhập.",
      );
    }

    const order = orderRes.rows[0];
    if (order.status !== "delivered") {
      throw new WarrantyServiceError(
        "WARRANTY_ORDER_NOT_DELIVERED",
        409,
        "Chỉ có thể gửi yêu cầu bảo hành hoặc đổi trả cho đơn hàng đã giao thành công.",
      );
    }

    const orderId = String(order.id);
    const canonicalOrderCode = String(order.order_code);
    const customerName = String(order.recipient_name);
    const resolvedUserId = userId ?? (typeof order.user_id === "string" ? order.user_id : null);

    const itemRes = await tx.query(
      `SELECT sku, product_name
       FROM nari_orders.order_items
       WHERE order_id = $1
         AND UPPER(sku) = UPPER($2)
       LIMIT 1`,
      [orderId, productSku],
    );

    if (itemRes.rows.length !== 1) {
      throw new WarrantyServiceError(
        "WARRANTY_PRODUCT_NOT_IN_ORDER",
        404,
        "Sản phẩm với mã SKU này không nằm trong đơn hàng đã chọn.",
      );
    }

    const canonicalSku = String(itemRes.rows[0].sku);
    const productName = String(itemRes.rows[0].product_name);

    const existingOpenRes = await tx.query(
      `SELECT id
       FROM nari_orders.warranty_requests
       WHERE order_id = $1
         AND UPPER(product_sku) = UPPER($2)
         AND status IN ('submitted', 'inspecting', 'approved')
       LIMIT 1`,
      [orderId, canonicalSku],
    );

    if (existingOpenRes.rows.length > 0) {
      throw new WarrantyServiceError(
        "WARRANTY_ACTIVE_CLAIM_EXISTS",
        409,
        "Sản phẩm này trong đơn hàng đang có yêu cầu bảo hành/đổi trả đang xử lý.",
      );
    }

    const id = `rma-${randomUUID()}`;
    const claimCode = generateWarrantyClaimCode();

    const insertRes = await tx.query(
      `INSERT INTO nari_orders.warranty_requests (
         id, claim_code, order_id, order_code, product_sku, product_name,
         user_id, customer_name, customer_phone, claim_type, reason, serial_number, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::uuid, $8, $9, $10, $11, $12, 'submitted')
       RETURNING id, claim_code, order_id, order_code, product_sku, product_name, user_id,
                 customer_name, customer_phone, claim_type, reason, serial_number,
                 status, resolution_note, handled_by, created_at, updated_at`,
      [
        id,
        claimCode,
        orderId,
        canonicalOrderCode,
        canonicalSku,
        productName,
        resolvedUserId,
        customerName,
        phone,
        claimType,
        reason,
        serialNumber,
      ],
    );

    return mapWarrantyRow(insertRes.rows[0]);
  });
}

/** Admin / CSKH list of warranty & RMA queue. Gracefully handles 42P01. */
export async function listAdminWarrantyClaims(
  db: CatalogSqlConnection,
  input?: ListAdminWarrantyClaimsInput,
): Promise<WarrantyRequestRecord[]> {
  const status = input?.status?.trim() || "";
  const search = input?.search?.trim() || "";
  const rawLimit = input?.limit ?? 100;
  const limit = Number.isInteger(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 100;

  if (status && !VALID_STATUSES.includes(status as WarrantyClaimStatus)) {
    throw new WarrantyServiceError("WARRANTY_STATUS_INVALID", 400, "Trạng thái bảo hành không hợp lệ.");
  }

  try {
    const clauses: string[] = [];
    const values: unknown[] = [];

    if (status) {
      values.push(status);
      clauses.push(`status = $${values.length}`);
    }
    if (search) {
      values.push(`%${search}%`);
      const idx = values.length;
      clauses.push(
        `(claim_code ILIKE $${idx} OR order_code ILIKE $${idx} OR customer_name ILIKE $${idx} OR customer_phone ILIKE $${idx} OR product_sku ILIKE $${idx} OR product_name ILIKE $${idx})`,
      );
    }

    values.push(limit);
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";

    const res = await db.query(
      `SELECT id, claim_code, order_id, order_code, product_sku, product_name, user_id,
              customer_name, customer_phone, claim_type, reason, serial_number,
              status, resolution_note, handled_by, created_at, updated_at
       FROM nari_orders.warranty_requests
       ${whereSql}
       ORDER BY created_at DESC
       LIMIT $${values.length}`,
      values,
    );

    return res.rows.map(mapWarrantyRow);
  } catch (error) {
    if (isMissingRelationError(error)) {
      return [];
    }
    throw error;
  }
}

/** Admin / CSKH update of an RMA claim status and resolution note with transition validation. */
export async function updateAdminWarrantyClaim(
  db: CatalogSqlDatabase,
  input: UpdateAdminWarrantyClaimInput,
): Promise<WarrantyRequestRecord> {
  const id = input.id.trim();
  const nextStatus = input.status;
  const resolutionNote = (input.resolutionNote ?? "").trim().slice(0, 1000);
  const actorId = input.actorId.trim();

  if (!id) {
    throw new WarrantyServiceError("WARRANTY_ID_REQUIRED", 400, "Thiếu mã yêu cầu bảo hành.");
  }
  if (!VALID_STATUSES.includes(nextStatus)) {
    throw new WarrantyServiceError("WARRANTY_STATUS_INVALID", 400, "Trạng thái bảo hành không hợp lệ.");
  }
  if (!actorId) {
    throw new WarrantyServiceError("WARRANTY_ACTOR_REQUIRED", 400, "Thiếu thông tin nhân viên xử lý.");
  }

  return db.transaction(async (tx) => {
    const existingRes = await tx.query(
      `SELECT id, status
       FROM nari_orders.warranty_requests
       WHERE id = $1
       FOR UPDATE`,
      [id],
    );

    if (existingRes.rows.length !== 1) {
      throw new WarrantyServiceError("WARRANTY_CLAIM_NOT_FOUND", 404, "Không tìm thấy yêu cầu bảo hành.");
    }

    const currentStatus = String(existingRes.rows[0].status) as WarrantyClaimStatus;
    const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new WarrantyServiceError(
        "WARRANTY_INVALID_TRANSITION",
        409,
        `Không thể chuyển yêu cầu bảo hành từ trạng thái '${currentStatus}' sang '${nextStatus}'.`,
      );
    }

    const updatedRes = await tx.query(
      `UPDATE nari_orders.warranty_requests
       SET status = $2,
           resolution_note = $3,
           handled_by = $4,
           updated_at = clock_timestamp()
       WHERE id = $1
       RETURNING id, claim_code, order_id, order_code, product_sku, product_name, user_id,
                 customer_name, customer_phone, claim_type, reason, serial_number,
                 status, resolution_note, handled_by, created_at, updated_at`,
      [id, nextStatus, resolutionNote, actorId],
    );

    return mapWarrantyRow(updatedRes.rows[0]);
  });
}
