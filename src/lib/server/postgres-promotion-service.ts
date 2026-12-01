import "server-only";
import { randomUUID } from "node:crypto";
import type {
  CatalogSqlConnection,
  CatalogSqlDatabase,
} from "@/lib/server/postgres-catalog-repository";

export type PromotionErrorStatus = 400 | 404 | 409 | 501;

export class PromotionError extends Error {
  readonly code: string;
  readonly status: PromotionErrorStatus;

  constructor(code: string, status: PromotionErrorStatus, message: string) {
    super(message);
    this.name = "PromotionError";
    this.code = code;
    this.status = status;
  }
}

export type VoucherDiscountType = "percent" | "fixed";

export interface VoucherRecord {
  id: string;
  code: string;
  title: string;
  description: string;
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  usageLimit: number | null;
  usedCount: number;
  perUserLimit: number;
  startsAt: string;
  endsAt: string | null;
  isActive: boolean;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VoucherQuoteResult {
  valid: boolean;
  voucher: VoucherRecord | null;
  discountAmount: number;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface FlashSaleItemRecord {
  flashSaleId: string;
  productId: string;
  sku?: string;
  slug?: string;
  productName?: string;
  originalPrice?: number;
  salePrice: number;
  stockLimit: number;
  soldCount: number;
}

export interface FlashSaleRecord {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  items: FlashSaleItemRecord[];
}

export interface PreviewVoucherQuoteInput {
  code: string;
  subtotal: number;
  userId?: string | null;
  phone?: string | null;
  now?: Date;
}

export interface RedeemVoucherInput {
  code: string;
  subtotal: number;
  orderId: string;
  userId?: string | null;
  phone?: string | null;
  now?: Date;
}

export interface RedeemVoucherResult {
  voucherId: string;
  code: string;
  discountAmount: number;
}

export interface ReleaseVoucherInput {
  orderId: string;
}

export interface ReleaseVoucherResult {
  released: boolean;
  voucherId: string | null;
  discountAmount: number;
}

export interface CreateAdminVoucherInput {
  code: string;
  title: string;
  description?: string;
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number;
  usageLimit?: number | null;
  perUserLimit?: number;
  startsAt?: string;
  endsAt?: string | null;
  isActive?: boolean;
  isPublic?: boolean;
}

export interface UpdateAdminVoucherPatch {
  title?: string;
  description?: string;
  discountType?: VoucherDiscountType;
  discountValue?: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number;
  usageLimit?: number | null;
  perUserLimit?: number;
  startsAt?: string;
  endsAt?: string | null;
  isActive?: boolean;
  isPublic?: boolean;
}

export interface UpsertFlashSaleItemInput {
  productId: string;
  salePrice: number;
  stockLimit: number;
}

export interface UpsertAdminFlashSaleInput {
  id?: string;
  slug: string;
  title: string;
  startsAt: string;
  endsAt: string;
  isActive?: boolean;
  items?: UpsertFlashSaleItemInput[];
}

const VOUCHER_CODE_REGEX = /^[A-Z0-9_-]{3,32}$/;
const FLASH_SALE_SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{1,80}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_VND = 9007199254740991;

function getPgCode(error: unknown): string | undefined {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function isUndefinedTableError(error: unknown): boolean {
  return getPgCode(error) === "42P01";
}

function asInt(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (typeof value === "string" || typeof value === "bigint") {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  return fallback;
}

function asNullableInt(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function asTimestamp(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : "";
}

function asNullableTimestamp(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  return asTimestamp(value) || null;
}

function formatVndText(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.max(0, Math.floor(amount)))}₫`;
}

function normalizeVoucherCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function normalizePhone(raw?: string | null): string {
  if (!raw) return "";
  return raw.replace(/[\s.-]/g, "").trim();
}

function normalizeUuidOrNull(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return UUID_REGEX.test(trimmed) ? trimmed : null;
}

function parseIsoTimestamp(raw: string, fieldLabel: string): string {
  const trimmed = raw.trim();
  const parsed = new Date(trimmed);
  if (!trimmed || Number.isNaN(parsed.getTime())) {
    throw new PromotionError("PROMOTION_DATE_INVALID", 400, `${fieldLabel} không hợp lệ.`);
  }
  return parsed.toISOString();
}

function mapVoucherRow(row: Record<string, unknown>): VoucherRecord {
  const discountType = row.discount_type === "percent" ? "percent" : "fixed";
  return {
    id: String(row.id ?? ""),
    code: String(row.code ?? ""),
    title: String(row.title ?? ""),
    description: typeof row.description === "string" ? row.description : "",
    discountType,
    discountValue: asInt(row.discount_value, 0),
    maxDiscountAmount: asNullableInt(row.max_discount_amount),
    minOrderAmount: asInt(row.min_order_amount, 0),
    usageLimit: asNullableInt(row.usage_limit),
    usedCount: asInt(row.used_count, 0),
    perUserLimit: Math.max(1, asInt(row.per_user_limit, 1)),
    startsAt: asTimestamp(row.starts_at),
    endsAt: asNullableTimestamp(row.ends_at),
    isActive: Boolean(row.is_active),
    isPublic: Boolean(row.is_public),
    createdAt: asTimestamp(row.created_at),
    updatedAt: asTimestamp(row.updated_at),
  };
}

/** Pure integer VND discount calculation helper. */
export function computeVoucherDiscountAmount(
  voucher: Pick<VoucherRecord, "discountType" | "discountValue" | "maxDiscountAmount">,
  subtotal: number,
): number {
  if (!Number.isFinite(subtotal) || subtotal <= 0) return 0;
  const safeSubtotal = Math.floor(subtotal);
  const safeValue = Number.isFinite(voucher.discountValue) ? Math.floor(voucher.discountValue) : 0;
  if (safeValue <= 0) return 0;

  if (voucher.discountType === "percent") {
    const raw = Math.floor((safeSubtotal * safeValue) / 100);
    const cappedByMax =
      voucher.maxDiscountAmount !== null &&
      voucher.maxDiscountAmount !== undefined &&
      Number.isFinite(voucher.maxDiscountAmount)
        ? Math.min(raw, Math.max(0, Math.floor(voucher.maxDiscountAmount)))
        : raw;
    return Math.max(0, Math.min(cappedByMax, safeSubtotal));
  }

  return Math.max(0, Math.min(safeValue, safeSubtotal));
}

async function countUserRedemptions(
  conn: CatalogSqlConnection,
  voucherId: string,
  userId: string | null,
  phone: string,
): Promise<number> {
  if (!userId && !phone) return 0;

  if (userId && phone) {
    const res = await conn.query(
      `SELECT COUNT(*)::int AS cnt
       FROM nari_orders.voucher_redemptions
       WHERE voucher_id = $1
         AND status = 'redeemed'
         AND (user_id = $2::uuid OR (customer_phone <> '' AND customer_phone = $3))`,
      [voucherId, userId, phone],
    );
    return asInt(res.rows[0]?.cnt, 0);
  }

  if (userId) {
    const res = await conn.query(
      `SELECT COUNT(*)::int AS cnt
       FROM nari_orders.voucher_redemptions
       WHERE voucher_id = $1
         AND status = 'redeemed'
         AND user_id = $2::uuid`,
      [voucherId, userId],
    );
    return asInt(res.rows[0]?.cnt, 0);
  }

  const res = await conn.query(
    `SELECT COUNT(*)::int AS cnt
     FROM nari_orders.voucher_redemptions
     WHERE voucher_id = $1
       AND status = 'redeemed'
       AND customer_phone = $2`,
    [voucherId, phone],
  );
  return asInt(res.rows[0]?.cnt, 0);
}

interface VoucherValidationFailure {
  status: PromotionErrorStatus;
  errorCode: string;
  errorMessage: string;
}

function validateVoucherEligibility(
  voucher: VoucherRecord,
  subtotal: number,
  now: Date,
): VoucherValidationFailure | null {
  if (!voucher.isActive) {
    return {
      status: 400,
      errorCode: "VOUCHER_INACTIVE",
      errorMessage: "Mã giảm giá hiện đang tạm ngưng.",
    };
  }

  const nowMs = now.getTime();
  const startsMs = new Date(voucher.startsAt).getTime();
  if (!Number.isNaN(startsMs) && nowMs < startsMs) {
    return {
      status: 400,
      errorCode: "VOUCHER_NOT_STARTED",
      errorMessage: "Mã giảm giá chưa đến thời gian áp dụng.",
    };
  }

  if (voucher.endsAt) {
    const endsMs = new Date(voucher.endsAt).getTime();
    if (!Number.isNaN(endsMs) && nowMs > endsMs) {
      return {
        status: 400,
        errorCode: "VOUCHER_EXPIRED",
        errorMessage: "Mã giảm giá đã hết hạn sử dụng.",
      };
    }
  }

  if (subtotal < voucher.minOrderAmount) {
    return {
      status: 400,
      errorCode: "VOUCHER_MIN_ORDER_NOT_MET",
      errorMessage: `Đơn hàng tối thiểu ${formatVndText(voucher.minOrderAmount)} để áp dụng mã này.`,
    };
  }

  if (voucher.usageLimit !== null && voucher.usedCount >= voucher.usageLimit) {
    return {
      status: 409,
      errorCode: "VOUCHER_EXHAUSTED",
      errorMessage: "Mã giảm giá đã hết lượt sử dụng.",
    };
  }

  return null;
}

/** Read-only voucher validation & quote preview for storefront/checkout. */
export async function previewVoucherQuote(
  db: CatalogSqlConnection,
  input: PreviewVoucherQuoteInput,
): Promise<VoucherQuoteResult> {
  const code = normalizeVoucherCode(typeof input.code === "string" ? input.code : "");
  if (!VOUCHER_CODE_REGEX.test(code)) {
    return {
      valid: false,
      voucher: null,
      discountAmount: 0,
      errorCode: "VOUCHER_CODE_INVALID",
      errorMessage: "Mã giảm giá không hợp lệ (3–32 ký tự chữ in hoa, số, _, -).",
    };
  }

  const subtotal = Number(input.subtotal);
  if (!Number.isFinite(subtotal) || subtotal < 0 || !Number.isInteger(subtotal) || subtotal > MAX_VND) {
    return {
      valid: false,
      voucher: null,
      discountAmount: 0,
      errorCode: "VOUCHER_SUBTOTAL_INVALID",
      errorMessage: "Giá trị tạm tính đơn hàng không hợp lệ.",
    };
  }

  try {
    const res = await db.query(
      `SELECT id, code, title, description, discount_type, discount_value,
              max_discount_amount, min_order_amount, usage_limit, used_count,
              per_user_limit, starts_at, ends_at, is_active, is_public,
              created_at, updated_at
       FROM nari_orders.vouchers
       WHERE code = $1
       LIMIT 1`,
      [code],
    );

    if (res.rows.length === 0) {
      return {
        valid: false,
        voucher: null,
        discountAmount: 0,
        errorCode: "VOUCHER_NOT_FOUND",
        errorMessage: "Mã giảm giá không tồn tại.",
      };
    }

    const voucher = mapVoucherRow(res.rows[0]);
    const failure = validateVoucherEligibility(voucher, subtotal, input.now ?? new Date());
    if (failure) {
      return {
        valid: false,
        voucher,
        discountAmount: 0,
        errorCode: failure.errorCode,
        errorMessage: failure.errorMessage,
      };
    }

    const userId = normalizeUuidOrNull(input.userId);
    const phone = normalizePhone(input.phone);
    if (userId || phone) {
      const usedByUser = await countUserRedemptions(db, voucher.id, userId, phone);
      if (usedByUser >= voucher.perUserLimit) {
        return {
          valid: false,
          voucher,
          discountAmount: 0,
          errorCode: "VOUCHER_PER_USER_LIMIT_REACHED",
          errorMessage: "Bạn đã sử dụng hết số lượt cho phép của mã giảm giá này.",
        };
      }
    }

    const discountAmount = computeVoucherDiscountAmount(voucher, subtotal);
    return {
      valid: true,
      voucher,
      discountAmount,
      errorCode: null,
      errorMessage: null,
    };
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return {
        valid: false,
        voucher: null,
        discountAmount: 0,
        errorCode: "PROMOTIONS_SCHEMA_MISSING",
        errorMessage: "Tính năng mã giảm giá chưa được kích hoạt trên cơ sở dữ liệu.",
      };
    }
    throw error;
  }
}

/** Public storefront listing of currently active, public, in-quota vouchers. Gracefully returns [] on PG 42P01. */
export async function listPublicActiveVouchers(db: CatalogSqlConnection): Promise<VoucherRecord[]> {
  try {
    const res = await db.query(
      `SELECT id, code, title, description, discount_type, discount_value,
              max_discount_amount, min_order_amount, usage_limit, used_count,
              per_user_limit, starts_at, ends_at, is_active, is_public,
              created_at, updated_at
       FROM nari_orders.vouchers
       WHERE is_active = true
         AND is_public = true
         AND starts_at <= clock_timestamp()
         AND (ends_at IS NULL OR ends_at >= clock_timestamp())
         AND (usage_limit IS NULL OR used_count < usage_limit)
       ORDER BY created_at DESC`,
    );
    return res.rows.map(mapVoucherRow);
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return [];
    }
    throw error;
  }
}

/**
 * ACID voucher redemption inside an active order transaction.
 * Serializes concurrent redemptions via SELECT ... FOR UPDATE on nari_orders.vouchers.
 */
export async function redeemVoucherInOrderTx(
  conn: CatalogSqlConnection,
  input: RedeemVoucherInput,
): Promise<RedeemVoucherResult> {
  const code = normalizeVoucherCode(typeof input.code === "string" ? input.code : "");
  if (!VOUCHER_CODE_REGEX.test(code)) {
    throw new PromotionError(
      "VOUCHER_CODE_INVALID",
      400,
      "Mã giảm giá không hợp lệ (3–32 ký tự chữ in hoa, số, _, -).",
    );
  }

  const orderId = typeof input.orderId === "string" ? input.orderId.trim() : "";
  if (!orderId) {
    throw new PromotionError("VOUCHER_ORDER_ID_REQUIRED", 400, "Thiếu mã đơn hàng khi áp dụng voucher.");
  }

  const subtotal = Number(input.subtotal);
  if (!Number.isFinite(subtotal) || subtotal < 0 || !Number.isInteger(subtotal) || subtotal > MAX_VND) {
    throw new PromotionError("VOUCHER_SUBTOTAL_INVALID", 400, "Giá trị đơn hàng không hợp lệ.");
  }

  try {
    const lockRes = await conn.query(
      `SELECT id, code, title, description, discount_type, discount_value,
              max_discount_amount, min_order_amount, usage_limit, used_count,
              per_user_limit, starts_at, ends_at, is_active, is_public,
              created_at, updated_at
       FROM nari_orders.vouchers
       WHERE code = $1
       FOR UPDATE`,
      [code],
    );

    if (lockRes.rows.length === 0) {
      throw new PromotionError("VOUCHER_NOT_FOUND", 404, "Mã giảm giá không tồn tại.");
    }

    const voucher = mapVoucherRow(lockRes.rows[0]);
    const failure = validateVoucherEligibility(voucher, subtotal, input.now ?? new Date());
    if (failure) {
      throw new PromotionError(failure.errorCode, failure.status, failure.errorMessage);
    }

    const userId = normalizeUuidOrNull(input.userId);
    const phone = normalizePhone(input.phone);
    if (userId || phone) {
      const usedByUser = await countUserRedemptions(conn, voucher.id, userId, phone);
      if (usedByUser >= voucher.perUserLimit) {
        throw new PromotionError(
          "VOUCHER_PER_USER_LIMIT_REACHED",
          409,
          "Bạn đã sử dụng hết số lượt cho phép của mã giảm giá này.",
        );
      }
    }

    const discountAmount = computeVoucherDiscountAmount(voucher, subtotal);

    const updateRes = await conn.query(
      `UPDATE nari_orders.vouchers
       SET used_count = used_count + 1,
           updated_at = clock_timestamp()
       WHERE id = $1
         AND (usage_limit IS NULL OR used_count < usage_limit)
       RETURNING id`,
      [voucher.id],
    );
    if (updateRes.rows.length !== 1) {
      throw new PromotionError("VOUCHER_EXHAUSTED", 409, "Mã giảm giá đã hết lượt sử dụng.");
    }

    const redemptionId = `vred-${randomUUID()}`;
    await conn.query(
      `INSERT INTO nari_orders.voucher_redemptions (
         id, voucher_id, order_id, user_id, customer_phone, discount_amount, status
       )
       VALUES ($1, $2, $3, $4::uuid, $5, $6, 'redeemed')`,
      [redemptionId, voucher.id, orderId, userId, phone, discountAmount],
    );

    return {
      voucherId: voucher.id,
      code: voucher.code,
      discountAmount,
    };
  } catch (error) {
    if (error instanceof PromotionError) throw error;
    const pgCode = getPgCode(error);
    if (pgCode === "42P01") {
      throw new PromotionError(
        "PROMOTIONS_SCHEMA_MISSING",
        501,
        "Tính năng mã giảm giá chưa được kích hoạt trên cơ sở dữ liệu.",
      );
    }
    if (pgCode === "23505") {
      throw new PromotionError(
        "VOUCHER_ALREADY_REDEEMED_FOR_ORDER",
        409,
        "Đơn hàng này đã áp dụng mã giảm giá.",
      );
    }
    if (pgCode === "23514") {
      throw new PromotionError("VOUCHER_EXHAUSTED", 409, "Mã giảm giá đã hết lượt sử dụng.");
    }
    throw error;
  }
}

/**
 * Idempotently releases a voucher redemption when an order is cancelled/returned,
 * restoring voucher quota without aborting pre-migration transactions.
 */
export async function releaseVoucherRedemptionInOrderTx(
  conn: CatalogSqlConnection,
  input: ReleaseVoucherInput,
): Promise<ReleaseVoucherResult> {
  const orderId = typeof input.orderId === "string" ? input.orderId.trim() : "";
  if (!orderId) {
    return { released: false, voucherId: null, discountAmount: 0 };
  }

  try {
    // Check table existence via to_regclass first so we never abort an outer PG transaction with 42P01.
    const existsRes = await conn.query(
      "SELECT to_regclass('nari_orders.voucher_redemptions') AS rel",
    );
    if (!existsRes.rows[0]?.rel) {
      return { released: false, voucherId: null, discountAmount: 0 };
    }

    const redemptionRes = await conn.query(
      `SELECT id, voucher_id, discount_amount, status
       FROM nari_orders.voucher_redemptions
       WHERE order_id = $1
       FOR UPDATE`,
      [orderId],
    );

    if (redemptionRes.rows.length === 0) {
      return { released: false, voucherId: null, discountAmount: 0 };
    }

    const row = redemptionRes.rows[0];
    const redemptionId = String(row.id);
    const voucherId = String(row.voucher_id);
    const discountAmount = asInt(row.discount_amount, 0);

    if (row.status !== "redeemed") {
      return { released: false, voucherId, discountAmount: 0 };
    }

    // Lock parent voucher row to keep used_count linearizable with concurrent redemptions.
    await conn.query("SELECT id FROM nari_orders.vouchers WHERE id = $1 FOR UPDATE", [voucherId]);

    const releaseRes = await conn.query(
      `UPDATE nari_orders.voucher_redemptions
       SET status = 'released',
           released_at = clock_timestamp()
       WHERE id = $1
         AND status = 'redeemed'
       RETURNING id`,
      [redemptionId],
    );

    if (releaseRes.rows.length !== 1) {
      return { released: false, voucherId, discountAmount: 0 };
    }

    await conn.query(
      `UPDATE nari_orders.vouchers
       SET used_count = GREATEST(0, used_count - 1),
           updated_at = clock_timestamp()
       WHERE id = $1`,
      [voucherId],
    );

    return {
      released: true,
      voucherId,
      discountAmount,
    };
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return { released: false, voucherId: null, discountAmount: 0 };
    }
    throw error;
  }
}

/** Admin listing of all vouchers. Gracefully returns [] if schema not yet migrated. */
export async function listAdminVouchers(db: CatalogSqlConnection): Promise<VoucherRecord[]> {
  try {
    const res = await db.query(
      `SELECT id, code, title, description, discount_type, discount_value,
              max_discount_amount, min_order_amount, usage_limit, used_count,
              per_user_limit, starts_at, ends_at, is_active, is_public,
              created_at, updated_at
       FROM nari_orders.vouchers
       ORDER BY created_at DESC`,
    );
    return res.rows.map(mapVoucherRow);
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return [];
    }
    throw error;
  }
}

function validateVoucherFields(fields: {
  title: string;
  description: string;
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  usageLimit: number | null;
  perUserLimit: number;
  startsAt: string;
  endsAt: string | null;
}): void {
  if (!fields.title || fields.title.length > 200) {
    throw new PromotionError("VOUCHER_TITLE_INVALID", 400, "Tiêu đề voucher phải từ 1–200 ký tự.");
  }
  if (fields.description.length > 1000) {
    throw new PromotionError("VOUCHER_DESCRIPTION_TOO_LONG", 400, "Mô tả voucher tối đa 1.000 ký tự.");
  }
  if (fields.discountType !== "percent" && fields.discountType !== "fixed") {
    throw new PromotionError("VOUCHER_DISCOUNT_TYPE_INVALID", 400, "Loại giảm giá phải là percent hoặc fixed.");
  }
  if (!Number.isSafeInteger(fields.discountValue) || fields.discountValue <= 0) {
    throw new PromotionError("VOUCHER_DISCOUNT_VALUE_INVALID", 400, "Giá trị giảm giá phải là số nguyên dương.");
  }
  if (fields.discountType === "percent" && fields.discountValue > 100) {
    throw new PromotionError("VOUCHER_PERCENT_OUT_OF_RANGE", 400, "Giảm giá theo phần trăm phải từ 1 đến 100.");
  }
  if (fields.discountType === "fixed" && fields.discountValue > MAX_VND) {
    throw new PromotionError("VOUCHER_DISCOUNT_VALUE_INVALID", 400, "Giá trị giảm giá vượt quá giới hạn.");
  }
  if (
    fields.maxDiscountAmount !== null &&
    (!Number.isSafeInteger(fields.maxDiscountAmount) || fields.maxDiscountAmount < 0 || fields.maxDiscountAmount > MAX_VND)
  ) {
    throw new PromotionError("VOUCHER_MAX_DISCOUNT_INVALID", 400, "Mức giảm tối đa phải là số nguyên không âm.");
  }
  if (!Number.isSafeInteger(fields.minOrderAmount) || fields.minOrderAmount < 0 || fields.minOrderAmount > MAX_VND) {
    throw new PromotionError("VOUCHER_MIN_ORDER_INVALID", 400, "Giá trị đơn tối thiểu phải là số nguyên không âm.");
  }
  if (fields.usageLimit !== null && (!Number.isSafeInteger(fields.usageLimit) || fields.usageLimit <= 0)) {
    throw new PromotionError("VOUCHER_USAGE_LIMIT_INVALID", 400, "Giới hạn tổng lượt sử dụng phải là số nguyên dương.");
  }
  if (!Number.isSafeInteger(fields.perUserLimit) || fields.perUserLimit < 1) {
    throw new PromotionError("VOUCHER_PER_USER_LIMIT_INVALID", 400, "Giới hạn lượt mỗi khách phải từ 1 trở lên.");
  }
  if (fields.endsAt !== null) {
    if (new Date(fields.endsAt).getTime() <= new Date(fields.startsAt).getTime()) {
      throw new PromotionError("VOUCHER_WINDOW_INVALID", 400, "Thời gian kết thúc phải sau thời gian bắt đầu.");
    }
  }
}

/** Admin creation of a voucher. */
export async function createAdminVoucher(
  db: CatalogSqlConnection,
  input: CreateAdminVoucherInput,
): Promise<VoucherRecord> {
  const code = normalizeVoucherCode(typeof input.code === "string" ? input.code : "");
  if (!VOUCHER_CODE_REGEX.test(code)) {
    throw new PromotionError(
      "VOUCHER_CODE_INVALID",
      400,
      "Mã giảm giá phải gồm 3–32 ký tự chữ in hoa, số, gạch dưới hoặc gạch ngang.",
    );
  }

  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const discountType = input.discountType;
  const discountValue = Number(input.discountValue);
  const maxDiscountAmount =
    input.maxDiscountAmount === undefined || input.maxDiscountAmount === null
      ? null
      : Number(input.maxDiscountAmount);
  const minOrderAmount = input.minOrderAmount === undefined ? 0 : Number(input.minOrderAmount);
  const usageLimit =
    input.usageLimit === undefined || input.usageLimit === null ? null : Number(input.usageLimit);
  const perUserLimit = input.perUserLimit === undefined ? 1 : Number(input.perUserLimit);
  const startsAt = input.startsAt ? parseIsoTimestamp(input.startsAt, "Thời gian bắt đầu") : new Date().toISOString();
  const endsAt = input.endsAt ? parseIsoTimestamp(input.endsAt, "Thời gian kết thúc") : null;
  const isActive = input.isActive !== undefined ? Boolean(input.isActive) : true;
  const isPublic = input.isPublic !== undefined ? Boolean(input.isPublic) : true;

  validateVoucherFields({
    title,
    description,
    discountType,
    discountValue,
    maxDiscountAmount,
    minOrderAmount,
    usageLimit,
    perUserLimit,
    startsAt,
    endsAt,
  });

  const id = `vch-${randomUUID()}`;

  try {
    const res = await db.query(
      `INSERT INTO nari_orders.vouchers (
         id, code, title, description, discount_type, discount_value,
         max_discount_amount, min_order_amount, usage_limit, per_user_limit,
         starts_at, ends_at, is_active, is_public
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::timestamptz, $13, $14)
       RETURNING id, code, title, description, discount_type, discount_value,
                 max_discount_amount, min_order_amount, usage_limit, used_count,
                 per_user_limit, starts_at, ends_at, is_active, is_public,
                 created_at, updated_at`,
      [
        id,
        code,
        title,
        description,
        discountType,
        discountValue,
        maxDiscountAmount,
        minOrderAmount,
        usageLimit,
        perUserLimit,
        startsAt,
        endsAt,
        isActive,
        isPublic,
      ],
    );
    return mapVoucherRow(res.rows[0]);
  } catch (error) {
    const pgCode = getPgCode(error);
    if (pgCode === "42P01") {
      throw new PromotionError(
        "PROMOTIONS_SCHEMA_MISSING",
        501,
        "Chưa áp dụng migration khuyến mãi/voucher trên cơ sở dữ liệu.",
      );
    }
    if (pgCode === "23505") {
      throw new PromotionError("VOUCHER_CODE_DUPLICATE", 409, `Mã giảm giá "${code}" đã tồn tại.`);
    }
    throw error;
  }
}

/** Admin update of an existing voucher by ID. */
export async function updateAdminVoucher(
  db: CatalogSqlDatabase,
  id: string,
  patch: UpdateAdminVoucherPatch,
): Promise<VoucherRecord> {
  const voucherId = typeof id === "string" ? id.trim() : "";
  if (!voucherId) {
    throw new PromotionError("VOUCHER_ID_REQUIRED", 400, "Thiếu mã định danh voucher.");
  }

  try {
    return await db.transaction(async (conn) => {
      const existingRes = await conn.query(
        `SELECT id, code, title, description, discount_type, discount_value,
                max_discount_amount, min_order_amount, usage_limit, used_count,
                per_user_limit, starts_at, ends_at, is_active, is_public,
                created_at, updated_at
         FROM nari_orders.vouchers
         WHERE id = $1
         FOR UPDATE`,
        [voucherId],
      );
      if (existingRes.rows.length === 0) {
        throw new PromotionError("VOUCHER_NOT_FOUND", 404, "Không tìm thấy mã giảm giá.");
      }

      const current = mapVoucherRow(existingRes.rows[0]);
      const next = {
        title: patch.title !== undefined ? patch.title.trim() : current.title,
        description: patch.description !== undefined ? patch.description.trim() : current.description,
        discountType: patch.discountType !== undefined ? patch.discountType : current.discountType,
        discountValue: patch.discountValue !== undefined ? Number(patch.discountValue) : current.discountValue,
        maxDiscountAmount:
          patch.maxDiscountAmount !== undefined
            ? patch.maxDiscountAmount === null
              ? null
              : Number(patch.maxDiscountAmount)
            : current.maxDiscountAmount,
        minOrderAmount: patch.minOrderAmount !== undefined ? Number(patch.minOrderAmount) : current.minOrderAmount,
        usageLimit:
          patch.usageLimit !== undefined
            ? patch.usageLimit === null
              ? null
              : Number(patch.usageLimit)
            : current.usageLimit,
        perUserLimit: patch.perUserLimit !== undefined ? Number(patch.perUserLimit) : current.perUserLimit,
        startsAt:
          patch.startsAt !== undefined
            ? parseIsoTimestamp(patch.startsAt, "Thời gian bắt đầu")
            : current.startsAt,
        endsAt:
          patch.endsAt !== undefined
            ? patch.endsAt === null || patch.endsAt === ""
              ? null
              : parseIsoTimestamp(patch.endsAt, "Thời gian kết thúc")
            : current.endsAt,
        isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : current.isActive,
        isPublic: patch.isPublic !== undefined ? Boolean(patch.isPublic) : current.isPublic,
      };

      validateVoucherFields(next);

      if (next.usageLimit !== null && next.usageLimit < current.usedCount) {
        throw new PromotionError(
          "VOUCHER_USAGE_LIMIT_BELOW_USED",
          409,
          `Giới hạn tổng lượt (${next.usageLimit}) không thể nhỏ hơn số lượt đã sử dụng (${current.usedCount}).`,
        );
      }

      const updateRes = await conn.query(
        `UPDATE nari_orders.vouchers
         SET title = $2,
             description = $3,
             discount_type = $4,
             discount_value = $5,
             max_discount_amount = $6,
             min_order_amount = $7,
             usage_limit = $8,
             per_user_limit = $9,
             starts_at = $10::timestamptz,
             ends_at = $11::timestamptz,
             is_active = $12,
             is_public = $13,
             updated_at = clock_timestamp()
         WHERE id = $1
         RETURNING id, code, title, description, discount_type, discount_value,
                   max_discount_amount, min_order_amount, usage_limit, used_count,
                   per_user_limit, starts_at, ends_at, is_active, is_public,
                   created_at, updated_at`,
        [
          voucherId,
          next.title,
          next.description,
          next.discountType,
          next.discountValue,
          next.maxDiscountAmount,
          next.minOrderAmount,
          next.usageLimit,
          next.perUserLimit,
          next.startsAt,
          next.endsAt,
          next.isActive,
          next.isPublic,
        ],
      );

      return mapVoucherRow(updateRes.rows[0]);
    });
  } catch (error) {
    if (error instanceof PromotionError) throw error;
    if (isUndefinedTableError(error)) {
      throw new PromotionError(
        "PROMOTIONS_SCHEMA_MISSING",
        501,
        "Chưa áp dụng migration khuyến mãi/voucher trên cơ sở dữ liệu.",
      );
    }
    throw error;
  }
}

async function hydrateFlashSales(
  db: CatalogSqlConnection,
  saleRows: Record<string, unknown>[],
): Promise<FlashSaleRecord[]> {
  if (saleRows.length === 0) return [];

  const saleIds = saleRows.map((row) => String(row.id));
  const itemsRes = await db.query(
    `SELECT fsi.flash_sale_id,
            fsi.product_id,
            fsi.sale_price,
            fsi.stock_limit,
            fsi.sold_count,
            p.sku,
            p.slug,
            p.name AS product_name,
            p.price AS original_price
     FROM nari_catalog.flash_sale_items fsi
     LEFT JOIN nari_catalog.products p ON p.id = fsi.product_id
     WHERE fsi.flash_sale_id = ANY($1::text[])
     ORDER BY fsi.sale_price ASC, fsi.product_id ASC`,
    [saleIds],
  );

  const itemsBySale = new Map<string, FlashSaleItemRecord[]>();
  for (const row of itemsRes.rows) {
    const flashSaleId = String(row.flash_sale_id ?? "");
    const item: FlashSaleItemRecord = {
      flashSaleId,
      productId: String(row.product_id ?? ""),
      sku: typeof row.sku === "string" ? row.sku : undefined,
      slug: typeof row.slug === "string" ? row.slug : undefined,
      productName: typeof row.product_name === "string" ? row.product_name : undefined,
      originalPrice: row.original_price !== null && row.original_price !== undefined ? asInt(row.original_price) : undefined,
      salePrice: asInt(row.sale_price, 0),
      stockLimit: asInt(row.stock_limit, 1),
      soldCount: asInt(row.sold_count, 0),
    };
    const list = itemsBySale.get(flashSaleId);
    if (list) list.push(item);
    else itemsBySale.set(flashSaleId, [item]);
  }

  return saleRows.map((row) => {
    const id = String(row.id ?? "");
    return {
      id,
      slug: String(row.slug ?? ""),
      title: String(row.title ?? ""),
      startsAt: asTimestamp(row.starts_at),
      endsAt: asTimestamp(row.ends_at),
      isActive: Boolean(row.is_active),
      createdAt: asTimestamp(row.created_at),
      updatedAt: asTimestamp(row.updated_at),
      items: itemsBySale.get(id) ?? [],
    };
  });
}

/** Public storefront listing of currently active Flash Sales within window. Gracefully returns [] on PG 42P01. */
export async function listActiveFlashSales(db: CatalogSqlConnection): Promise<FlashSaleRecord[]> {
  try {
    const salesRes = await db.query(
      `SELECT id, slug, title, starts_at, ends_at, is_active, created_at, updated_at
       FROM nari_catalog.flash_sales
       WHERE is_active = true
         AND starts_at <= clock_timestamp()
         AND ends_at >= clock_timestamp()
       ORDER BY ends_at ASC, created_at DESC`,
    );
    return await hydrateFlashSales(db, salesRes.rows);
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return [];
    }
    throw error;
  }
}

/** Admin listing of all Flash Sales. Gracefully returns [] on PG 42P01. */
export async function listAdminFlashSales(db: CatalogSqlConnection): Promise<FlashSaleRecord[]> {
  try {
    const salesRes = await db.query(
      `SELECT id, slug, title, starts_at, ends_at, is_active, created_at, updated_at
       FROM nari_catalog.flash_sales
       ORDER BY starts_at DESC, created_at DESC`,
    );
    return await hydrateFlashSales(db, salesRes.rows);
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return [];
    }
    throw error;
  }
}

/** Admin upsert of a Flash Sale and its optional product pricing slots. */
export async function upsertAdminFlashSale(
  db: CatalogSqlDatabase,
  input: UpsertAdminFlashSaleInput,
): Promise<FlashSaleRecord> {
  const slug = typeof input.slug === "string" ? input.slug.trim().toLowerCase() : "";
  if (!FLASH_SALE_SLUG_REGEX.test(slug)) {
    throw new PromotionError(
      "FLASH_SALE_SLUG_INVALID",
      400,
      "Slug Flash Sale chỉ gồm chữ thường, số, gạch ngang hoặc gạch dưới (2–81 ký tự).",
    );
  }

  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 200) {
    throw new PromotionError("FLASH_SALE_TITLE_INVALID", 400, "Tiêu đề Flash Sale phải từ 1–200 ký tự.");
  }

  const startsAt = parseIsoTimestamp(String(input.startsAt ?? ""), "Thời gian bắt đầu Flash Sale");
  const endsAt = parseIsoTimestamp(String(input.endsAt ?? ""), "Thời gian kết thúc Flash Sale");
  if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
    throw new PromotionError(
      "FLASH_SALE_WINDOW_INVALID",
      400,
      "Thời gian kết thúc Flash Sale phải sau thời gian bắt đầu.",
    );
  }

  const isActive = input.isActive !== undefined ? Boolean(input.isActive) : true;
  const providedItems = input.items;
  const normalizedItems: UpsertFlashSaleItemInput[] | undefined =
    providedItems === undefined
      ? undefined
      : providedItems.map((item) => {
          const productId = typeof item.productId === "string" ? item.productId.trim() : "";
          const salePrice = Number(item.salePrice);
          const stockLimit = Number(item.stockLimit);
          if (!productId) {
            throw new PromotionError("FLASH_SALE_ITEM_PRODUCT_REQUIRED", 400, "Mỗi sản phẩm Flash Sale phải có productId.");
          }
          if (!Number.isSafeInteger(salePrice) || salePrice < 0 || salePrice > MAX_VND) {
            throw new PromotionError("FLASH_SALE_ITEM_PRICE_INVALID", 400, "Giá Flash Sale phải là số nguyên không âm.");
          }
          if (!Number.isSafeInteger(stockLimit) || stockLimit <= 0) {
            throw new PromotionError("FLASH_SALE_ITEM_STOCK_INVALID", 400, "Giới hạn suất Flash Sale phải là số nguyên dương.");
          }
          return { productId, salePrice, stockLimit };
        });

  if (normalizedItems) {
    const seen = new Set<string>();
    for (const item of normalizedItems) {
      if (seen.has(item.productId)) {
        throw new PromotionError(
          "FLASH_SALE_ITEM_DUPLICATE",
          400,
          `Sản phẩm "${item.productId}" bị trùng lặp trong danh sách Flash Sale.`,
        );
      }
      seen.add(item.productId);
    }
  }

  try {
    return await db.transaction(async (conn) => {
      let saleRow: Record<string, unknown>;
      const explicitId = typeof input.id === "string" && input.id.trim() ? input.id.trim() : null;

      if (explicitId) {
        const updateRes = await conn.query(
          `UPDATE nari_catalog.flash_sales
           SET slug = $2,
               title = $3,
               starts_at = $4::timestamptz,
               ends_at = $5::timestamptz,
               is_active = $6,
               updated_at = clock_timestamp()
           WHERE id = $1
           RETURNING id, slug, title, starts_at, ends_at, is_active, created_at, updated_at`,
          [explicitId, slug, title, startsAt, endsAt, isActive],
        );

        if (updateRes.rows.length === 1) {
          saleRow = updateRes.rows[0];
        } else {
          const insertRes = await conn.query(
            `INSERT INTO nari_catalog.flash_sales (id, slug, title, starts_at, ends_at, is_active)
             VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6)
             RETURNING id, slug, title, starts_at, ends_at, is_active, created_at, updated_at`,
            [explicitId, slug, title, startsAt, endsAt, isActive],
          );
          saleRow = insertRes.rows[0];
        }
      } else {
        const newId = `fs-${randomUUID()}`;
        const upsertRes = await conn.query(
          `INSERT INTO nari_catalog.flash_sales (id, slug, title, starts_at, ends_at, is_active)
           VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6)
           ON CONFLICT (slug) DO UPDATE
           SET title = EXCLUDED.title,
               starts_at = EXCLUDED.starts_at,
               ends_at = EXCLUDED.ends_at,
               is_active = EXCLUDED.is_active,
               updated_at = clock_timestamp()
           RETURNING id, slug, title, starts_at, ends_at, is_active, created_at, updated_at`,
          [newId, slug, title, startsAt, endsAt, isActive],
        );
        saleRow = upsertRes.rows[0];
      }

      const saleId = String(saleRow.id);

      if (normalizedItems !== undefined) {
        const keepProductIds = normalizedItems.map((item) => item.productId);
        if (keepProductIds.length === 0) {
          await conn.query("DELETE FROM nari_catalog.flash_sale_items WHERE flash_sale_id = $1", [saleId]);
        } else {
          await conn.query(
            `DELETE FROM nari_catalog.flash_sale_items
             WHERE flash_sale_id = $1
               AND NOT (product_id = ANY($2::text[]))`,
            [saleId, keepProductIds],
          );
        }

        for (const item of normalizedItems) {
          await conn.query(
            `INSERT INTO nari_catalog.flash_sale_items (flash_sale_id, product_id, sale_price, stock_limit)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (flash_sale_id, product_id) DO UPDATE
             SET sale_price = EXCLUDED.sale_price,
                 stock_limit = EXCLUDED.stock_limit`,
            [saleId, item.productId, item.salePrice, item.stockLimit],
          );
        }
      }

      const hydrated = await hydrateFlashSales(conn, [saleRow]);
      return hydrated[0];
    });
  } catch (error) {
    if (error instanceof PromotionError) throw error;
    const pgCode = getPgCode(error);
    if (pgCode === "42P01") {
      throw new PromotionError(
        "PROMOTIONS_SCHEMA_MISSING",
        501,
        "Chưa áp dụng migration Flash Sale trên cơ sở dữ liệu.",
      );
    }
    if (pgCode === "23505") {
      throw new PromotionError("FLASH_SALE_SLUG_DUPLICATE", 409, `Slug Flash Sale "${slug}" đã tồn tại.`);
    }
    if (pgCode === "23503") {
      throw new PromotionError(
        "FLASH_SALE_PRODUCT_NOT_FOUND",
        400,
        "Một hoặc nhiều sản phẩm trong Flash Sale không tồn tại.",
      );
    }
    if (pgCode === "23514") {
      throw new PromotionError(
        "FLASH_SALE_STOCK_BELOW_SOLD",
        409,
        "Giới hạn suất bán không được nhỏ hơn số lượng đã bán.",
      );
    }
    throw error;
  }
}
