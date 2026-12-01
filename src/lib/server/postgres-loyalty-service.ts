import "server-only";
import { randomUUID } from "node:crypto";
import type { UserTier } from "@/lib/erp-types";
import type {
  CatalogSqlConnection,
  CatalogSqlDatabase,
} from "@/lib/server/postgres-catalog-repository";

export const LOYALTY_VND_PER_POINT = 10_000;

export interface LoyaltyRewardTier {
  id: string;
  title: string;
  description: string;
  pointsCost: number;
  discountAmount: number;
  minOrderAmount: number;
  validDays: number;
}

export const LOYALTY_REWARD_CATALOG: readonly LoyaltyRewardTier[] = [
  {
    id: "REWARD_25K",
    title: "Voucher giảm 25.000₫",
    description: "Áp dụng cho đơn hàng từ 150.000₫ (hiệu lực 90 ngày, dùng 1 lần).",
    pointsCost: 50,
    discountAmount: 25_000,
    minOrderAmount: 150_000,
    validDays: 90,
  },
  {
    id: "REWARD_50K",
    title: "Voucher giảm 50.000₫",
    description: "Áp dụng cho đơn hàng từ 250.000₫ (hiệu lực 90 ngày, dùng 1 lần).",
    pointsCost: 100,
    discountAmount: 50_000,
    minOrderAmount: 250_000,
    validDays: 90,
  },
  {
    id: "REWARD_100K",
    title: "Voucher giảm 100.000₫",
    description: "Áp dụng cho đơn hàng từ 450.000₫ (hiệu lực 90 ngày, dùng 1 lần).",
    pointsCost: 200,
    discountAmount: 100_000,
    minOrderAmount: 450_000,
    validDays: 90,
  },
] as const;

export interface LoyaltyRedemptionResult {
  ledgerEntry: LoyaltyLedgerEntryRecord;
  voucherCode: string;
  voucherTitle: string;
  discountAmount: number;
  minOrderAmount: number;
  expiresAt: string;
  remainingPoints: number;
  tier: UserTier;
  replayed: boolean;
}

export type LoyaltyServiceErrorStatus = 400 | 404 | 409;

/** Validation, lookup, or conflict error thrown by PostgreSQL Loyalty & Customer Portal operations. */
export class LoyaltyServiceError extends Error {
  readonly status: LoyaltyServiceErrorStatus;
  readonly code: string;

  constructor(code: string, status: LoyaltyServiceErrorStatus, message?: string) {
    super(message || code);
    this.name = "LoyaltyServiceError";
    this.code = code;
    this.status = status;
  }
}

export interface LoyaltyOrderPointInput {
  userId?: string | null;
  orderId: string;
  orderCode?: string;
  totalAmount: number;
}

export interface LoyaltyMutationResult {
  ledgerId: string;
  userId: string;
  orderId: string | null;
  deltaPoints: number;
  balanceAfter: number;
  previousTier: UserTier;
  tier: UserTier;
  reason: string;
  idempotencyKey: string;
  createdAt: string;
}

export interface LoyaltyLedgerEntryRecord {
  id: string;
  userId: string;
  orderId: string | null;
  deltaPoints: number;
  balanceAfter: number;
  reason: string;
  idempotencyKey: string;
  createdAt: string;
}

export interface CustomerAddressRecord {
  id: string;
  userId: string;
  label: string;
  recipientName: string;
  recipientPhone: string;
  province: string;
  district: string;
  ward: string;
  streetAddress: string;
  fullAddress: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCustomerAddressInput {
  label?: string;
  recipientName: string;
  recipientPhone: string;
  province?: string;
  district?: string;
  ward?: string;
  streetAddress: string;
  isDefault?: boolean;
}

export interface UpdateCustomerAddressInput {
  label?: string;
  recipientName?: string;
  recipientPhone?: string;
  province?: string;
  district?: string;
  ward?: string;
  streetAddress?: string;
  isDefault?: boolean;
}

export interface CustomerWishlistItemRecord {
  userId: string;
  productSlug: string;
  createdAt: string;
}

export interface CustomerSyncedCartItem {
  productSlug: string;
  quantity: number;
  updatedAt?: string;
}

export interface CustomerSyncedCartInputItem {
  productSlug?: string;
  slug?: string;
  quantity: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHONE_REGEX = /^0\d{9}$/;
const PRODUCT_SLUG_REGEX = /^[a-z0-9][a-z0-9._-]{0,248}$/i;
const CART_ITEM_KEY_REGEX = /^[a-z0-9][a-z0-9._-]{0,200}(?:::[A-Za-z0-9_-]{1,80})?$/i;
const MAX_ADDRESSES_PER_USER = 20;
const MAX_CART_ITEMS_PER_USER = 50;

const TIER_RANK: Record<UserTier, number> = {
  Member: 0,
  Silver: 1,
  Gold: 2,
  Diamond: 3,
};

const VALID_TIERS = new Set<UserTier>(["Member", "Silver", "Gold", "Diamond"]);

/** Compute customer loyalty tier strictly from accumulated points. */
export function computeTierFromPoints(points: number): UserTier {
  const safePoints = Number.isFinite(points) ? Math.max(0, Math.floor(points)) : 0;
  if (safePoints >= 3000) return "Diamond";
  if (safePoints >= 1500) return "Gold";
  if (safePoints >= 500) return "Silver";
  return "Member";
}

/** Compute next loyalty tier progression thresholds for customer portal display. */
export function computeNextTierProgress(
  tier: UserTier,
  points: number,
): { nextTier: UserTier | null; pointsToNextTier: number } {
  const safePoints = Number.isFinite(points) ? Math.max(0, Math.floor(points)) : 0;
  if (tier === "Member") {
    return { nextTier: "Silver", pointsToNextTier: Math.max(0, 500 - safePoints) };
  }
  if (tier === "Silver") {
    return { nextTier: "Gold", pointsToNextTier: Math.max(0, 1500 - safePoints) };
  }
  if (tier === "Gold") {
    return { nextTier: "Diamond", pointsToNextTier: Math.max(0, 3000 - safePoints) };
  }
  return { nextTier: null, pointsToNextTier: 0 };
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

function normalizeTier(value: unknown): UserTier {
  const raw = String(value ?? "Member");
  return VALID_TIERS.has(raw as UserTier) ? (raw as UserTier) : "Member";
}

function isUndefinedTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  return (error as { code?: unknown }).code === "42P01";
}

function assertValidUserId(userId: string): string {
  const normalized = typeof userId === "string" ? userId.trim() : "";
  if (!UUID_REGEX.test(normalized)) {
    throw new LoyaltyServiceError("CUSTOMER_USER_ID_INVALID", 400, "Mã người dùng không hợp lệ.");
  }
  return normalized;
}

function assertValidProductSlug(slug: string): string {
  const normalized = typeof slug === "string" ? slug.trim().toLowerCase() : "";
  if (!normalized || !PRODUCT_SLUG_REGEX.test(normalized)) {
    throw new LoyaltyServiceError("PRODUCT_SLUG_INVALID", 400, "Đường dẫn sản phẩm không hợp lệ.");
  }
  return normalized;
}

function formatFullAddress(parts: {
  streetAddress: string;
  ward?: string;
  district?: string;
  province?: string;
}): string {
  return [parts.streetAddress, parts.ward, parts.district, parts.province]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(", ")
    .slice(0, 500);
}

function mapAddressRow(row: Record<string, unknown>): CustomerAddressRecord {
  const streetAddress = typeof row.street_address === "string" ? row.street_address : "";
  const ward = typeof row.ward === "string" ? row.ward : "";
  const district = typeof row.district === "string" ? row.district : "";
  const province = typeof row.province === "string" ? row.province : "";

  return {
    id: String(row.id ?? ""),
    userId: String(row.user_id ?? ""),
    label: typeof row.label === "string" && row.label ? row.label : "Nhà riêng",
    recipientName: typeof row.recipient_name === "string" ? row.recipient_name : "",
    recipientPhone: typeof row.recipient_phone === "string" ? row.recipient_phone : "",
    province,
    district,
    ward,
    streetAddress,
    fullAddress: formatFullAddress({ streetAddress, ward, district, province }),
    isDefault: Boolean(row.is_default),
    createdAt: asTimestamp(row.created_at),
    updatedAt: asTimestamp(row.updated_at),
  };
}

function mapLedgerRow(row: Record<string, unknown>): LoyaltyLedgerEntryRecord {
  return {
    id: String(row.id ?? ""),
    userId: String(row.user_id ?? ""),
    orderId: typeof row.order_id === "string" && row.order_id ? row.order_id : null,
    deltaPoints: asInt(row.delta_points, 0),
    balanceAfter: asInt(row.balance_after, 0),
    reason: typeof row.reason === "string" ? row.reason : "",
    idempotencyKey: typeof row.idempotency_key === "string" ? row.idempotency_key : "",
    createdAt: asTimestamp(row.created_at),
  };
}

/**
 * Safely check if a relation exists before querying inside an active PostgreSQL transaction.
 * Prevents PostgreSQL 25P02 transaction aborts when a migration has not been applied yet,
 * while remaining compatible with lightweight SQL mocks.
 */
async function hasRelationOrAssumePresent(
  conn: CatalogSqlConnection,
  qualifiedName: string,
): Promise<boolean> {
  try {
    const res = await conn.query("SELECT to_regclass($1) AS rel", [qualifiedName]);
    if (res.rows.length === 0) return true;
    const rel = res.rows[0]?.rel;
    if (rel === null) return false;
    return true;
  } catch (error) {
    if (isUndefinedTableError(error)) return false;
    throw error;
  }
}

async function syncDefaultAddressToProfile(
  conn: CatalogSqlConnection,
  userId: string,
  defaultAddress: string,
): Promise<void> {
  await conn.query(
    `UPDATE nari_identity.customer_profiles
     SET default_address = $2,
         updated_at = clock_timestamp()
     WHERE user_id = $1::uuid`,
    [userId, defaultAddress.slice(0, 500)],
  );
}

/**
 * Atomically and idempotently award loyalty points when an order reaches `delivered`.
 * Must be executed inside the caller's PostgreSQL transaction connection (`conn`).
 * Never downgrades an existing tier; gracefully returns `null` when loyalty migration is not applied.
 */
export async function awardOrderDeliveredLoyaltyPoints(
  conn: CatalogSqlConnection,
  input: LoyaltyOrderPointInput,
): Promise<LoyaltyMutationResult | null> {
  const userId = typeof input.userId === "string" ? input.userId.trim() : "";
  const orderId = typeof input.orderId === "string" ? input.orderId.trim() : "";
  const totalAmount = typeof input.totalAmount === "number" && Number.isFinite(input.totalAmount)
    ? input.totalAmount
    : 0;
  const points = Math.floor(totalAmount / LOYALTY_VND_PER_POINT);

  if (!userId || !UUID_REGEX.test(userId) || !orderId || points <= 0) {
    return null;
  }

  try {
    if (!(await hasRelationOrAssumePresent(conn, "nari_identity.loyalty_ledger"))) {
      return null;
    }

    let profileRes = await conn.query(
      `SELECT user_id, tier, loyalty_points
       FROM nari_identity.customer_profiles
       WHERE user_id = $1::uuid
       FOR UPDATE`,
      [userId],
    );

    if (profileRes.rows.length === 0) {
      await conn.query(
        `INSERT INTO nari_identity.customer_profiles (user_id, email)
         VALUES ($1::uuid, '')
         ON CONFLICT (user_id) DO NOTHING`,
        [userId],
      );
      profileRes = await conn.query(
        `SELECT user_id, tier, loyalty_points
         FROM nari_identity.customer_profiles
         WHERE user_id = $1::uuid
         FOR UPDATE`,
        [userId],
      );
    }

    if (profileRes.rows.length !== 1) {
      return null;
    }

    const currentPoints = asInt(profileRes.rows[0].loyalty_points, 0);
    const currentTier = normalizeTier(profileRes.rows[0].tier);
    const nextPoints = currentPoints + points;
    const computedTier = computeTierFromPoints(nextPoints);
    const nextTier: UserTier =
      TIER_RANK[computedTier] >= TIER_RANK[currentTier] ? computedTier : currentTier;

    const idempotencyKey = `order:${orderId}:delivered`;
    const orderLabel = input.orderCode?.trim() || orderId;
    const reason = `Tích điểm đơn hàng ${orderLabel}`;
    const ledgerId = `loy-${randomUUID()}`;

    const inserted = await conn.query(
      `INSERT INTO nari_identity.loyalty_ledger (
         id, user_id, order_id, delta_points, balance_after, reason, idempotency_key
       )
       VALUES ($1, $2::uuid, $3, $4, $5, $6, $7)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id, user_id, order_id, delta_points, balance_after, reason, idempotency_key, created_at`,
      [ledgerId, userId, orderId, points, nextPoints, reason, idempotencyKey],
    );

    if (inserted.rows.length !== 1) {
      return null;
    }

    await conn.query(
      `UPDATE nari_identity.customer_profiles
       SET loyalty_points = $2,
           tier = $3,
           updated_at = clock_timestamp()
       WHERE user_id = $1::uuid`,
      [userId, nextPoints, nextTier],
    );

    const row = mapLedgerRow(inserted.rows[0]);
    return {
      ledgerId: row.id,
      userId: row.userId,
      orderId: row.orderId,
      deltaPoints: row.deltaPoints,
      balanceAfter: row.balanceAfter,
      previousTier: currentTier,
      tier: nextTier,
      reason: row.reason,
      idempotencyKey: row.idempotencyKey,
      createdAt: row.createdAt,
    };
  } catch (error) {
    if (isUndefinedTableError(error)) return null;
    throw error;
  }
}

/**
 * Atomically and idempotently revoke previously awarded loyalty points when an order is `returned`.
 * Looks up exact points awarded under `order:{orderId}:delivered`, appends a negative entry under
 * `order:{orderId}:returned`, clamps `loyalty_points >= 0`, and recalculates `tier`.
 * Gracefully returns `null` when loyalty migration is not applied.
 */
export async function revokeOrderReturnedLoyaltyPoints(
  conn: CatalogSqlConnection,
  input: LoyaltyOrderPointInput,
): Promise<LoyaltyMutationResult | null> {
  const userId = typeof input.userId === "string" ? input.userId.trim() : "";
  const orderId = typeof input.orderId === "string" ? input.orderId.trim() : "";

  if (!userId || !UUID_REGEX.test(userId) || !orderId) {
    return null;
  }

  try {
    if (!(await hasRelationOrAssumePresent(conn, "nari_identity.loyalty_ledger"))) {
      return null;
    }

    const deliveredKey = `order:${orderId}:delivered`;
    const awardedRes = await conn.query(
      `SELECT delta_points
       FROM nari_identity.loyalty_ledger
       WHERE idempotency_key = $1
         AND user_id = $2::uuid
       LIMIT 1`,
      [deliveredKey, userId],
    );

    if (awardedRes.rows.length !== 1) {
      return null;
    }

    const awardedPoints = asInt(awardedRes.rows[0].delta_points, 0);
    if (awardedPoints <= 0) {
      return null;
    }

    const profileRes = await conn.query(
      `SELECT user_id, tier, loyalty_points
       FROM nari_identity.customer_profiles
       WHERE user_id = $1::uuid
       FOR UPDATE`,
      [userId],
    );

    if (profileRes.rows.length !== 1) {
      return null;
    }

    const currentPoints = asInt(profileRes.rows[0].loyalty_points, 0);
    const currentTier = normalizeTier(profileRes.rows[0].tier);
    const nextPoints = Math.max(0, currentPoints - awardedPoints);
    const nextTier = computeTierFromPoints(nextPoints);

    const returnKey = `order:${orderId}:returned`;
    const orderLabel = input.orderCode?.trim() || orderId;
    const reason = `Thu hồi điểm hoàn trả đơn hàng ${orderLabel}`;
    const ledgerId = `loy-${randomUUID()}`;

    const inserted = await conn.query(
      `INSERT INTO nari_identity.loyalty_ledger (
         id, user_id, order_id, delta_points, balance_after, reason, idempotency_key
       )
       VALUES ($1, $2::uuid, $3, $4, $5, $6, $7)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id, user_id, order_id, delta_points, balance_after, reason, idempotency_key, created_at`,
      [ledgerId, userId, orderId, -awardedPoints, nextPoints, reason, returnKey],
    );

    if (inserted.rows.length !== 1) {
      return null;
    }

    await conn.query(
      `UPDATE nari_identity.customer_profiles
       SET loyalty_points = $2,
           tier = $3,
           updated_at = clock_timestamp()
       WHERE user_id = $1::uuid`,
      [userId, nextPoints, nextTier],
    );

    const row = mapLedgerRow(inserted.rows[0]);
    return {
      ledgerId: row.id,
      userId: row.userId,
      orderId: row.orderId,
      deltaPoints: row.deltaPoints,
      balanceAfter: row.balanceAfter,
      previousTier: currentTier,
      tier: nextTier,
      reason: row.reason,
      idempotencyKey: row.idempotencyKey,
      createdAt: row.createdAt,
    };
  } catch (error) {
    if (isUndefinedTableError(error)) return null;
    throw error;
  }
}

/** List append-only loyalty ledger entries scoped strictly to `userId`. */
export async function listCustomerLoyaltyLedger(
  db: CatalogSqlDatabase,
  userId: string,
  limit = 50,
): Promise<LoyaltyLedgerEntryRecord[]> {
  const normalizedId = assertValidUserId(userId);
  const safeLimit = Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.floor(limit))) : 50;

  try {
    const res = await db.query(
      `SELECT id, user_id, order_id, delta_points, balance_after, reason, idempotency_key, created_at
       FROM nari_identity.loyalty_ledger
       WHERE user_id = $1::uuid
       ORDER BY created_at DESC, id DESC
       LIMIT $2`,
      [normalizedId, safeLimit],
    );
    return res.rows.map(mapLedgerRow);
  } catch (error) {
    if (isUndefinedTableError(error)) return [];
    throw error;
  }
}

/**
 * Atomically redeem loyalty points into a single-use private voucher in `nari_orders.vouchers`.
 * Preserves customer membership tier when spending points and guarantees replay safety via `idempotencyKey`.
 */
export async function redeemLoyaltyPointsForVoucher(
  db: CatalogSqlDatabase,
  input: {
    userId: string;
    rewardId: string;
    idempotencyKey?: string;
  },
): Promise<LoyaltyRedemptionResult> {
  const normalizedUserId = assertValidUserId(input.userId);
  const normalizedRewardId = typeof input.rewardId === "string" ? input.rewardId.trim().toUpperCase() : "";
  const reward = LOYALTY_REWARD_CATALOG.find((entry) => entry.id === normalizedRewardId);
  if (!reward) {
    throw new LoyaltyServiceError("LOYALTY_REWARD_NOT_FOUND", 400, "Gói đổi điểm không tồn tại.");
  }

  const rawKey = typeof input.idempotencyKey === "string" ? input.idempotencyKey.trim() : "";
  const idempotencyKey =
    rawKey && rawKey.length >= 8 && rawKey.length <= 120
      ? `loyalty:redeem:${normalizedUserId}:${rawKey}`
      : `loyalty:redeem:${normalizedUserId}:${randomUUID()}`;

  return db.transaction(async (conn) => {
    const profileRes = await conn.query(
      `SELECT user_id, loyalty_points, tier
       FROM nari_identity.customer_profiles
       WHERE user_id = $1::uuid
       FOR UPDATE`,
      [normalizedUserId],
    );
    if (profileRes.rows.length !== 1) {
      throw new LoyaltyServiceError("LOYALTY_PROFILE_NOT_FOUND", 404, "Không tìm thấy hồ sơ điểm thưởng khách hàng.");
    }

    const currentPoints = asInt(profileRes.rows[0].loyalty_points, 0);
    const currentTier = (
      ["Member", "Silver", "Gold", "Diamond"].includes(String(profileRes.rows[0].tier))
        ? String(profileRes.rows[0].tier)
        : "Member"
    ) as UserTier;

    const existingLedger = await conn.query(
      `SELECT id, user_id, order_id, delta_points, balance_after, reason, idempotency_key, created_at
       FROM nari_identity.loyalty_ledger
       WHERE idempotency_key = $1
       LIMIT 1`,
      [idempotencyKey],
    );
    if (existingLedger.rows.length > 0) {
      const entry = mapLedgerRow(existingLedger.rows[0]);
      const codeMatch = entry.reason.match(/NARIPTS[A-Z0-9]{6,12}/);
      const existingCode = codeMatch ? codeMatch[0] : "";
      const voucherRes = existingCode
        ? await conn.query(
            `SELECT code, title, discount_value, min_order_amount, ends_at
             FROM nari_orders.vouchers
             WHERE code = $1
             LIMIT 1`,
            [existingCode],
          )
        : { rows: [] as Record<string, unknown>[] };
      const vRow = voucherRes.rows[0];
      return {
        ledgerEntry: entry,
        voucherCode: String(vRow?.code ?? existingCode),
        voucherTitle: String(vRow?.title ?? reward.title),
        discountAmount: asInt(vRow?.discount_value, reward.discountAmount),
        minOrderAmount: asInt(vRow?.min_order_amount, reward.minOrderAmount),
        expiresAt: vRow?.ends_at ? asTimestamp(vRow.ends_at) : new Date(Date.now() + reward.validDays * 86400000).toISOString(),
        remainingPoints: entry.balanceAfter,
        tier: currentTier,
        replayed: true,
      };
    }

    if (currentPoints < reward.pointsCost) {
      throw new LoyaltyServiceError(
        "LOYALTY_INSUFFICIENT_POINTS",
        409,
        `Bạn cần tối thiểu ${reward.pointsCost} điểm để đổi ${reward.title} (hiện có ${currentPoints} điểm).`,
      );
    }

    const nextPoints = currentPoints - reward.pointsCost;
    const voucherCode = `NARIPTS${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
    const voucherId = randomUUID();
    const startsAt = new Date();
    const expiresAt = new Date(startsAt.getTime() + reward.validDays * 86_400_000);
    const reason = `Đổi ${reward.pointsCost} điểm lấy mã ${voucherCode} (-${reward.discountAmount.toLocaleString("vi-VN")}₫)`;

    await conn.query(
      `INSERT INTO nari_orders.vouchers (
         id, code, title, description, discount_type, discount_value,
         max_discount_amount, min_order_amount, usage_limit, used_count,
         per_user_limit, starts_at, ends_at, is_active, is_public
       )
       VALUES ($1, $2, $3, $4, 'fixed', $5, $5, $6, 1, 0, 1, $7::timestamptz, $8::timestamptz, true, false)`,
      [
        voucherId,
        voucherCode,
        `Nari Rewards: ${reward.title}`,
        `Mã đổi từ ${reward.pointsCost} điểm Nari Rewards`,
        reward.discountAmount,
        reward.minOrderAmount,
        startsAt.toISOString(),
        expiresAt.toISOString(),
      ],
    );

    const ledgerRes = await conn.query(
      `INSERT INTO nari_identity.loyalty_ledger (
         id, user_id, order_id, delta_points, balance_after, reason, idempotency_key
       )
       VALUES ($1, $2::uuid, NULL, $3, $4, $5, $6)
       RETURNING id, user_id, order_id, delta_points, balance_after, reason, idempotency_key, created_at`,
      [randomUUID(), normalizedUserId, -reward.pointsCost, nextPoints, reason, idempotencyKey],
    );

    await conn.query(
      `UPDATE nari_identity.customer_profiles
       SET loyalty_points = $2,
           updated_at = clock_timestamp()
       WHERE user_id = $1::uuid`,
      [normalizedUserId, nextPoints],
    );

    return {
      ledgerEntry: mapLedgerRow(ledgerRes.rows[0]),
      voucherCode,
      voucherTitle: `Nari Rewards: ${reward.title}`,
      discountAmount: reward.discountAmount,
      minOrderAmount: reward.minOrderAmount,
      expiresAt: expiresAt.toISOString(),
      remainingPoints: nextPoints,
      tier: currentTier,
      replayed: false,
    };
  });
}

/** List all saved shipping addresses for `userId` with default address first. */
export async function listCustomerAddresses(
  db: CatalogSqlDatabase,
  userId: string,
): Promise<CustomerAddressRecord[]> {
  const normalizedId = assertValidUserId(userId);
  try {
    const res = await db.query(
      `SELECT id, user_id, label, recipient_name, recipient_phone,
              province, district, ward, street_address, is_default,
              created_at, updated_at
       FROM nari_identity.customer_addresses
       WHERE user_id = $1::uuid
       ORDER BY is_default DESC, updated_at DESC, created_at DESC`,
      [normalizedId],
    );
    return res.rows.map(mapAddressRow);
  } catch (error) {
    if (isUndefinedTableError(error)) return [];
    throw error;
  }
}

/** Create a new saved address for `userId`. Automatically sets & syncs default address when requested or first address. */
export async function createCustomerAddress(
  db: CatalogSqlDatabase,
  userId: string,
  input: CreateCustomerAddressInput,
): Promise<CustomerAddressRecord> {
  const normalizedId = assertValidUserId(userId);
  const label =
    typeof input.label === "string" && input.label.trim()
      ? input.label.trim().slice(0, 60)
      : "Nhà riêng";
  const recipientName = typeof input.recipientName === "string" ? input.recipientName.trim() : "";
  const recipientPhone = typeof input.recipientPhone === "string" ? input.recipientPhone.trim() : "";
  const province = typeof input.province === "string" ? input.province.trim().slice(0, 120) : "";
  const district = typeof input.district === "string" ? input.district.trim().slice(0, 120) : "";
  const ward = typeof input.ward === "string" ? input.ward.trim().slice(0, 120) : "";
  const streetAddress = typeof input.streetAddress === "string" ? input.streetAddress.trim() : "";

  if (!recipientName || recipientName.length > 160) {
    throw new LoyaltyServiceError(
      "ADDRESS_RECIPIENT_INVALID",
      400,
      "Vui lòng nhập tên người nhận hợp lệ (1 - 160 ký tự).",
    );
  }
  if (!PHONE_REGEX.test(recipientPhone)) {
    throw new LoyaltyServiceError(
      "ADDRESS_PHONE_INVALID",
      400,
      "Số điện thoại người nhận phải gồm 10 chữ số bắt đầu bằng 0.",
    );
  }
  if (!streetAddress || streetAddress.length > 300) {
    throw new LoyaltyServiceError(
      "ADDRESS_STREET_INVALID",
      400,
      "Vui lòng nhập địa chỉ cụ thể hợp lệ (1 - 300 ký tự).",
    );
  }

  return db.transaction(async (conn) => {
    const countRes = await conn.query(
      `SELECT count(*)::int AS cnt
       FROM nari_identity.customer_addresses
       WHERE user_id = $1::uuid`,
      [normalizedId],
    );
    const existingCount = asInt(countRes.rows[0]?.cnt, 0);
    if (existingCount >= MAX_ADDRESSES_PER_USER) {
      throw new LoyaltyServiceError(
        "ADDRESS_LIMIT_EXCEEDED",
        400,
        `Mỗi tài khoản chỉ lưu tối đa ${MAX_ADDRESSES_PER_USER} địa chỉ giao hàng.`,
      );
    }

    const shouldBeDefault = input.isDefault === true || existingCount === 0;
    if (shouldBeDefault) {
      await conn.query(
        `UPDATE nari_identity.customer_addresses
         SET is_default = false,
             updated_at = clock_timestamp()
         WHERE user_id = $1::uuid AND is_default = true`,
        [normalizedId],
      );
    }

    const id = `addr-${randomUUID()}`;
    const inserted = await conn.query(
      `INSERT INTO nari_identity.customer_addresses (
         id, user_id, label, recipient_name, recipient_phone,
         province, district, ward, street_address, is_default
       )
       VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, user_id, label, recipient_name, recipient_phone,
                 province, district, ward, street_address, is_default,
                 created_at, updated_at`,
      [
        id,
        normalizedId,
        label,
        recipientName,
        recipientPhone,
        province,
        district,
        ward,
        streetAddress,
        shouldBeDefault,
      ],
    );

    const record = mapAddressRow(inserted.rows[0]);
    if (record.isDefault) {
      await syncDefaultAddressToProfile(conn, normalizedId, record.fullAddress);
    }
    return record;
  });
}

/** Update an existing saved address owned by `userId`. Atomically switches default and syncs `customer_profiles.default_address`. */
export async function updateCustomerAddress(
  db: CatalogSqlDatabase,
  userId: string,
  addressId: string,
  input: UpdateCustomerAddressInput,
): Promise<CustomerAddressRecord> {
  const normalizedId = assertValidUserId(userId);
  const normalizedAddressId = typeof addressId === "string" ? addressId.trim() : "";
  if (!normalizedAddressId) {
    throw new LoyaltyServiceError("ADDRESS_ID_INVALID", 400, "Mã địa chỉ không hợp lệ.");
  }

  if (input.label !== undefined) {
    if (typeof input.label !== "string" || !input.label.trim() || input.label.trim().length > 60) {
      throw new LoyaltyServiceError("ADDRESS_LABEL_INVALID", 400, "Nhãn địa chỉ không hợp lệ (1 - 60 ký tự).");
    }
  }
  if (input.recipientName !== undefined) {
    if (
      typeof input.recipientName !== "string" ||
      !input.recipientName.trim() ||
      input.recipientName.trim().length > 160
    ) {
      throw new LoyaltyServiceError(
        "ADDRESS_RECIPIENT_INVALID",
        400,
        "Vui lòng nhập tên người nhận hợp lệ (1 - 160 ký tự).",
      );
    }
  }
  if (input.recipientPhone !== undefined) {
    if (typeof input.recipientPhone !== "string" || !PHONE_REGEX.test(input.recipientPhone.trim())) {
      throw new LoyaltyServiceError(
        "ADDRESS_PHONE_INVALID",
        400,
        "Số điện thoại người nhận phải gồm 10 chữ số bắt đầu bằng 0.",
      );
    }
  }
  if (input.streetAddress !== undefined) {
    if (
      typeof input.streetAddress !== "string" ||
      !input.streetAddress.trim() ||
      input.streetAddress.trim().length > 300
    ) {
      throw new LoyaltyServiceError(
        "ADDRESS_STREET_INVALID",
        400,
        "Vui lòng nhập địa chỉ cụ thể hợp lệ (1 - 300 ký tự).",
      );
    }
  }

  return db.transaction(async (conn) => {
    const existingRes = await conn.query(
      `SELECT id, user_id, label, recipient_name, recipient_phone,
              province, district, ward, street_address, is_default,
              created_at, updated_at
       FROM nari_identity.customer_addresses
       WHERE id = $1 AND user_id = $2::uuid
       FOR UPDATE`,
      [normalizedAddressId, normalizedId],
    );

    if (existingRes.rows.length !== 1) {
      throw new LoyaltyServiceError("ADDRESS_NOT_FOUND", 404, "Không tìm thấy địa chỉ giao hàng.");
    }

    const current = mapAddressRow(existingRes.rows[0]);
    const nextLabel = input.label !== undefined ? input.label.trim().slice(0, 60) : current.label;
    const nextRecipientName =
      input.recipientName !== undefined ? input.recipientName.trim() : current.recipientName;
    const nextRecipientPhone =
      input.recipientPhone !== undefined ? input.recipientPhone.trim() : current.recipientPhone;
    const nextProvince =
      input.province !== undefined ? input.province.trim().slice(0, 120) : current.province;
    const nextDistrict =
      input.district !== undefined ? input.district.trim().slice(0, 120) : current.district;
    const nextWard = input.ward !== undefined ? input.ward.trim().slice(0, 120) : current.ward;
    const nextStreet =
      input.streetAddress !== undefined ? input.streetAddress.trim() : current.streetAddress;
    const nextIsDefault = input.isDefault !== undefined ? Boolean(input.isDefault) : current.isDefault;

    if (nextIsDefault) {
      await conn.query(
        `UPDATE nari_identity.customer_addresses
         SET is_default = false,
             updated_at = clock_timestamp()
         WHERE user_id = $1::uuid AND id <> $2 AND is_default = true`,
        [normalizedId, normalizedAddressId],
      );
    }

    const updatedRes = await conn.query(
      `UPDATE nari_identity.customer_addresses
       SET label = $3,
           recipient_name = $4,
           recipient_phone = $5,
           province = $6,
           district = $7,
           ward = $8,
           street_address = $9,
           is_default = $10,
           updated_at = clock_timestamp()
       WHERE id = $1 AND user_id = $2::uuid
       RETURNING id, user_id, label, recipient_name, recipient_phone,
                 province, district, ward, street_address, is_default,
                 created_at, updated_at`,
      [
        normalizedAddressId,
        normalizedId,
        nextLabel,
        nextRecipientName,
        nextRecipientPhone,
        nextProvince,
        nextDistrict,
        nextWard,
        nextStreet,
        nextIsDefault,
      ],
    );

    const record = mapAddressRow(updatedRes.rows[0]);
    if (record.isDefault) {
      await syncDefaultAddressToProfile(conn, normalizedId, record.fullAddress);
    }
    return record;
  });
}

/** Delete a saved address owned by `userId`. If it was the default, promotes the most recent remaining address. */
export async function deleteCustomerAddress(
  db: CatalogSqlDatabase,
  userId: string,
  addressId: string,
): Promise<{ deletedId: string; newDefaultId: string | null }> {
  const normalizedId = assertValidUserId(userId);
  const normalizedAddressId = typeof addressId === "string" ? addressId.trim() : "";
  if (!normalizedAddressId) {
    throw new LoyaltyServiceError("ADDRESS_ID_INVALID", 400, "Mã địa chỉ không hợp lệ.");
  }

  return db.transaction(async (conn) => {
    const deletedRes = await conn.query(
      `DELETE FROM nari_identity.customer_addresses
       WHERE id = $1 AND user_id = $2::uuid
       RETURNING id, is_default`,
      [normalizedAddressId, normalizedId],
    );

    if (deletedRes.rows.length !== 1) {
      throw new LoyaltyServiceError("ADDRESS_NOT_FOUND", 404, "Không tìm thấy địa chỉ giao hàng.");
    }

    let newDefaultId: string | null = null;
    if (Boolean(deletedRes.rows[0].is_default)) {
      const nextRes = await conn.query(
        `SELECT id, user_id, label, recipient_name, recipient_phone,
                province, district, ward, street_address, is_default,
                created_at, updated_at
         FROM nari_identity.customer_addresses
         WHERE user_id = $1::uuid
         ORDER BY updated_at DESC, created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [normalizedId],
      );

      if (nextRes.rows.length === 1) {
        const promoted = mapAddressRow(nextRes.rows[0]);
        await conn.query(
          `UPDATE nari_identity.customer_addresses
           SET is_default = true,
               updated_at = clock_timestamp()
           WHERE id = $1 AND user_id = $2::uuid`,
          [promoted.id, normalizedId],
        );
        await syncDefaultAddressToProfile(conn, normalizedId, promoted.fullAddress);
        newDefaultId = promoted.id;
      } else {
        await syncDefaultAddressToProfile(conn, normalizedId, "");
      }
    }

    return { deletedId: normalizedAddressId, newDefaultId };
  });
}

/** List wishlist product slugs for `userId` ordered newest first. */
export async function listCustomerWishlists(
  db: CatalogSqlDatabase,
  userId: string,
): Promise<CustomerWishlistItemRecord[]> {
  const normalizedId = assertValidUserId(userId);
  try {
    const res = await db.query(
      `SELECT user_id, product_slug, created_at
       FROM nari_identity.customer_wishlists
       WHERE user_id = $1::uuid
       ORDER BY created_at DESC, product_slug ASC`,
      [normalizedId],
    );
    return res.rows.map((row) => ({
      userId: String(row.user_id ?? ""),
      productSlug: String(row.product_slug ?? ""),
      createdAt: asTimestamp(row.created_at),
    }));
  } catch (error) {
    if (isUndefinedTableError(error)) return [];
    throw error;
  }
}

/** Idempotently add a product slug to `userId`'s wishlist. */
export async function addCustomerWishlist(
  db: CatalogSqlDatabase,
  userId: string,
  slug: string,
): Promise<CustomerWishlistItemRecord> {
  const normalizedId = assertValidUserId(userId);
  const normalizedSlug = assertValidProductSlug(slug);

  await db.query(
    `INSERT INTO nari_identity.customer_wishlists (user_id, product_slug)
     VALUES ($1::uuid, $2)
     ON CONFLICT (user_id, product_slug) DO NOTHING`,
    [normalizedId, normalizedSlug],
  );

  const selected = await db.query(
    `SELECT user_id, product_slug, created_at
     FROM nari_identity.customer_wishlists
     WHERE user_id = $1::uuid AND product_slug = $2`,
    [normalizedId, normalizedSlug],
  );

  const row = selected.rows[0] ?? {
    user_id: normalizedId,
    product_slug: normalizedSlug,
    created_at: new Date().toISOString(),
  };

  return {
    userId: String(row.user_id ?? normalizedId),
    productSlug: String(row.product_slug ?? normalizedSlug),
    createdAt: asTimestamp(row.created_at),
  };
}

/** Remove a product slug from `userId`'s wishlist. */
export async function removeCustomerWishlist(
  db: CatalogSqlDatabase,
  userId: string,
  slug: string,
): Promise<{ removed: boolean; productSlug: string }> {
  const normalizedId = assertValidUserId(userId);
  const normalizedSlug = assertValidProductSlug(slug);

  const res = await db.query(
    `DELETE FROM nari_identity.customer_wishlists
     WHERE user_id = $1::uuid AND product_slug = $2
     RETURNING product_slug`,
    [normalizedId, normalizedSlug],
  );

  return {
    removed: res.rows.length > 0,
    productSlug: normalizedSlug,
  };
}

/** Fetch server-synced cart items for `userId`. Gracefully returns `[]` if migration is not applied (PG 42P01). */
export async function getCustomerSyncedCart(
  db: CatalogSqlDatabase,
  userId: string,
): Promise<CustomerSyncedCartItem[]> {
  const normalizedId = assertValidUserId(userId);
  try {
    const res = await db.query(
      `SELECT product_slug, quantity, updated_at
       FROM nari_identity.customer_carts
       WHERE user_id = $1::uuid
       ORDER BY updated_at DESC, product_slug ASC`,
      [normalizedId],
    );
    return res.rows.map((row) => ({
      productSlug: String(row.product_slug ?? ""),
      quantity: asInt(row.quantity, 1),
      updatedAt: asTimestamp(row.updated_at),
    }));
  } catch (error) {
    if (isUndefinedTableError(error)) return [];
    throw error;
  }
}

/** Atomically replace `userId`'s server-synced cart items. Gracefully returns `[]` if migration is not applied (PG 42P01). */
export async function replaceCustomerSyncedCart(
  db: CatalogSqlDatabase,
  userId: string,
  items: readonly CustomerSyncedCartInputItem[],
): Promise<CustomerSyncedCartItem[]> {
  const normalizedId = assertValidUserId(userId);
  if (!Array.isArray(items)) {
    throw new LoyaltyServiceError("CART_ITEMS_INVALID", 400, "Danh sách giỏ hàng không hợp lệ.");
  }
  if (items.length > MAX_CART_ITEMS_PER_USER) {
    throw new LoyaltyServiceError(
      "CART_LIMIT_EXCEEDED",
      400,
      `Giỏ hàng chỉ hỗ trợ tối đa ${MAX_CART_ITEMS_PER_USER} sản phẩm.`,
    );
  }

  const aggregated = new Map<string, number>();
  for (const item of items) {
    if (!item || typeof item !== "object") {
      throw new LoyaltyServiceError("CART_ITEM_INVALID", 400, "Sản phẩm trong giỏ hàng không hợp lệ.");
    }
    const rawSlug = typeof item.productSlug === "string" ? item.productSlug : item.slug ?? "";
    const trimmedKey = rawSlug.trim();
    if (!trimmedKey || !CART_ITEM_KEY_REGEX.test(trimmedKey)) {
      throw new LoyaltyServiceError("PRODUCT_SLUG_INVALID", 400, "Mã định danh sản phẩm trong giỏ hàng không hợp lệ.");
    }
    const slug = trimmedKey;
    if (typeof item.quantity !== "number" || !Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new LoyaltyServiceError(
        "CART_QUANTITY_INVALID",
        400,
        "Số lượng sản phẩm phải là số nguyên từ 1 đến 99.",
      );
    }
    const nextQty = Math.min(99, (aggregated.get(slug) ?? 0) + item.quantity);
    aggregated.set(slug, nextQty);
  }

  try {
    return await db.transaction(async (conn) => {
      if (!(await hasRelationOrAssumePresent(conn, "nari_identity.customer_carts"))) {
        return [];
      }

      await conn.query(
        `DELETE FROM nari_identity.customer_carts
         WHERE user_id = $1::uuid`,
        [normalizedId],
      );

      const saved: CustomerSyncedCartItem[] = [];
      for (const [productSlug, quantity] of aggregated.entries()) {
        const res = await conn.query(
          `INSERT INTO nari_identity.customer_carts (user_id, product_slug, quantity, updated_at)
           VALUES ($1::uuid, $2, $3, clock_timestamp())
           RETURNING product_slug, quantity, updated_at`,
          [normalizedId, productSlug, quantity],
        );
        const row = res.rows[0];
        saved.push({
          productSlug: String(row?.product_slug ?? productSlug),
          quantity: asInt(row?.quantity, quantity),
          updatedAt: asTimestamp(row?.updated_at),
        });
      }

      return saved;
    });
  } catch (error) {
    if (isUndefinedTableError(error)) return [];
    throw error;
  }
}
