import type { CatalogSqlConnection } from "@/lib/server/postgres-catalog-repository";

export interface AnalyticsSummary {
  totalRevenue: number;
  deliveredRevenue: number;
  totalOrders: number;
  averageOrderValue: number;
  cancelRatePercent: number;
  returnRatePercent: number;
  newCustomers: number;
  lowStockSkus: number;
}

export interface AnalyticsDailyPoint {
  date: string;
  orders: number;
  revenue: number;
}

export interface AnalyticsBranchBreakdown {
  branchId: string;
  branchName: string;
  orders: number;
  revenue: number;
}

export interface AnalyticsTopProduct {
  sku: string;
  productName: string;
  unitsSold: number;
  revenue: number;
}

export interface AnalyticsPaymentBreakdown {
  method: string;
  count: number;
  amount: number;
}

export interface PostgresBusinessAnalytics {
  windowDays: number;
  scopedBranchId: string | null;
  generatedAt: string;
  summary: AnalyticsSummary;
  dailySeries: AnalyticsDailyPoint[];
  byBranch: AnalyticsBranchBreakdown[];
  topProducts: AnalyticsTopProduct[];
  paymentBreakdown: AnalyticsPaymentBreakdown[];
}

export interface GetPostgresBusinessAnalyticsOptions {
  days?: number;
  scopedBranchId?: string | null;
}

function getPgErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const record = error as { code?: unknown; cause?: { code?: unknown } };
  if (typeof record.code === "string") return record.code;
  if (record.cause && typeof record.cause.code === "string") return record.cause.code;
  return null;
}

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function roundPercent(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 10000) / 100;
}

/**
 * Live PostgreSQL business analytics over existing core tables:
 * nari_orders.orders, nari_orders.order_items, nari_catalog.inventory_balances,
 * nari_catalog.branches, and nari_identity.customer_profiles.
 */
export async function getPostgresBusinessAnalytics(
  db: CatalogSqlConnection,
  options?: GetPostgresBusinessAnalyticsOptions,
): Promise<PostgresBusinessAnalytics> {
  const rawDays = options?.days ?? 30;
  const days = Number.isFinite(rawDays) ? Math.min(365, Math.max(1, Math.trunc(rawDays))) : 30;
  const scopedBranchId = options?.scopedBranchId?.trim() ? options.scopedBranchId.trim() : null;

  const [summaryRes, dailyRes, branchRes, topProductsRes, paymentRes, lowStockRes] = await Promise.all([
    db.query(
      `WITH window_bounds AS (
         SELECT (((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($1::int - 1))::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS start_ts
       )
       SELECT
         COALESCE(SUM(o.total_amount) FILTER (WHERE o.status NOT IN ('cancelled', 'returned')), 0)::bigint AS total_revenue,
         COALESCE(SUM(o.total_amount) FILTER (WHERE o.status = 'delivered'), 0)::bigint AS delivered_revenue,
         COUNT(*)::int AS total_orders,
         COUNT(*) FILTER (WHERE o.status NOT IN ('cancelled', 'returned'))::int AS active_orders,
         COUNT(*) FILTER (WHERE o.status = 'cancelled')::int AS cancelled_orders,
         COUNT(*) FILTER (WHERE o.status = 'returned')::int AS returned_orders,
         COUNT(DISTINCT COALESCE(o.user_id::text, o.recipient_phone))::int AS distinct_buyers
       FROM nari_orders.orders o, window_bounds wb
       WHERE o.created_at >= wb.start_ts
         AND ($2::text IS NULL OR o.branch_id = $2)`,
      [days, scopedBranchId],
    ),
    db.query(
      `WITH window_bounds AS (
         SELECT
           (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS today_vn,
           (((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($1::int - 1))::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS start_ts
       ),
       series AS (
         SELECT (wb.today_vn - g.offset_day) AS day_date
         FROM window_bounds wb, generate_series(0, $1::int - 1) AS g(offset_day)
       ),
       daily_orders AS (
         SELECT
           (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day_date,
           COUNT(*)::int AS orders,
           COALESCE(SUM(o.total_amount) FILTER (WHERE o.status NOT IN ('cancelled', 'returned')), 0)::bigint AS revenue
         FROM nari_orders.orders o, window_bounds wb
         WHERE o.created_at >= wb.start_ts
           AND ($2::text IS NULL OR o.branch_id = $2)
         GROUP BY 1
       )
       SELECT
         to_char(s.day_date, 'YYYY-MM-DD') AS date,
         COALESCE(d.orders, 0)::int AS orders,
         COALESCE(d.revenue, 0)::bigint AS revenue
       FROM series s
       LEFT JOIN daily_orders d ON d.day_date = s.day_date
       ORDER BY s.day_date ASC`,
      [days, scopedBranchId],
    ),
    db.query(
      `WITH window_bounds AS (
         SELECT (((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($1::int - 1))::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS start_ts
       )
       SELECT
         COALESCE(b.id, o.branch_id, 'unassigned') AS branch_id,
         COALESCE(b.name, 'Chưa gán chi nhánh') AS branch_name,
         COUNT(*)::int AS orders,
         COALESCE(SUM(o.total_amount) FILTER (WHERE o.status NOT IN ('cancelled', 'returned')), 0)::bigint AS revenue
       FROM nari_orders.orders o
       LEFT JOIN nari_catalog.branches b ON b.id = o.branch_id
       CROSS JOIN window_bounds wb
       WHERE o.created_at >= wb.start_ts
         AND ($2::text IS NULL OR o.branch_id = $2)
       GROUP BY 1, 2
       ORDER BY revenue DESC, orders DESC, branch_id ASC`,
      [days, scopedBranchId],
    ),
    db.query(
      `WITH window_bounds AS (
         SELECT (((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($1::int - 1))::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS start_ts
       )
       SELECT
         oi.sku AS sku,
         MAX(oi.product_name) AS product_name,
         COALESCE(SUM(oi.quantity), 0)::int AS units_sold,
         COALESCE(SUM(oi.line_total), 0)::bigint AS revenue
       FROM nari_orders.order_items oi
       INNER JOIN nari_orders.orders o ON o.id = oi.order_id
       CROSS JOIN window_bounds wb
       WHERE o.created_at >= wb.start_ts
         AND o.status NOT IN ('cancelled', 'returned')
         AND ($2::text IS NULL OR o.branch_id = $2)
       GROUP BY oi.sku
       ORDER BY revenue DESC, units_sold DESC, oi.sku ASC
       LIMIT 10`,
      [days, scopedBranchId],
    ),
    db.query(
      `WITH window_bounds AS (
         SELECT (((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($1::int - 1))::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS start_ts
       )
       SELECT
         COALESCE(NULLIF(btrim(o.payment_method), ''), 'cod') AS method,
         COUNT(*)::int AS count,
         COALESCE(SUM(o.total_amount), 0)::bigint AS amount
       FROM nari_orders.orders o, window_bounds wb
       WHERE o.created_at >= wb.start_ts
         AND o.status NOT IN ('cancelled', 'returned')
         AND ($2::text IS NULL OR o.branch_id = $2)
       GROUP BY 1
       ORDER BY amount DESC, count DESC, method ASC`,
      [days, scopedBranchId],
    ),
    db.query(
      `SELECT COUNT(*)::int AS low_stock_skus
       FROM nari_catalog.inventory_balances
       WHERE available_stock <= reorder_point
         AND ($1::text IS NULL OR branch_id = $1)`,
      [scopedBranchId],
    ),
  ]);

  const summaryRow = summaryRes.rows[0] ?? {};
  const totalRevenue = Math.trunc(toNumber(summaryRow.total_revenue));
  const deliveredRevenue = Math.trunc(toNumber(summaryRow.delivered_revenue));
  const totalOrders = Math.trunc(toNumber(summaryRow.total_orders));
  const activeOrders = Math.trunc(toNumber(summaryRow.active_orders));
  const cancelledOrders = Math.trunc(toNumber(summaryRow.cancelled_orders));
  const returnedOrders = Math.trunc(toNumber(summaryRow.returned_orders));
  const distinctBuyers = Math.trunc(toNumber(summaryRow.distinct_buyers));
  const lowStockSkus = Math.trunc(toNumber(lowStockRes.rows[0]?.low_stock_skus));

  let newCustomers = distinctBuyers;
  if (!scopedBranchId) {
    try {
      const custRes = await db.query(
        `WITH window_bounds AS (
           SELECT (((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($1::int - 1))::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS start_ts
         )
         SELECT COUNT(*)::int AS new_customers
         FROM nari_identity.customer_profiles cp, window_bounds wb
         WHERE cp.created_at >= wb.start_ts`,
        [days],
      );
      newCustomers = Math.trunc(toNumber(custRes.rows[0]?.new_customers));
    } catch (error) {
      // Fall back to distinct buyers from orders only if customer_profiles relation is absent.
      if (getPgErrorCode(error) !== "42P01") {
        throw error;
      }
    }
  }

  return {
    windowDays: days,
    scopedBranchId,
    generatedAt: new Date().toISOString(),
    summary: {
      totalRevenue,
      deliveredRevenue,
      totalOrders,
      averageOrderValue: activeOrders > 0 ? Math.round(totalRevenue / activeOrders) : 0,
      cancelRatePercent: roundPercent(cancelledOrders, totalOrders),
      returnRatePercent: roundPercent(returnedOrders, totalOrders),
      newCustomers,
      lowStockSkus,
    },
    dailySeries: dailyRes.rows.map((row) => ({
      date: String(row.date ?? ""),
      orders: Math.trunc(toNumber(row.orders)),
      revenue: Math.trunc(toNumber(row.revenue)),
    })),
    byBranch: branchRes.rows.map((row) => ({
      branchId: String(row.branch_id ?? ""),
      branchName: String(row.branch_name ?? ""),
      orders: Math.trunc(toNumber(row.orders)),
      revenue: Math.trunc(toNumber(row.revenue)),
    })),
    topProducts: topProductsRes.rows.map((row) => ({
      sku: String(row.sku ?? ""),
      productName: String(row.product_name ?? ""),
      unitsSold: Math.trunc(toNumber(row.units_sold)),
      revenue: Math.trunc(toNumber(row.revenue)),
    })),
    paymentBreakdown: paymentRes.rows.map((row) => ({
      method: String(row.method ?? "cod"),
      count: Math.trunc(toNumber(row.count)),
      amount: Math.trunc(toNumber(row.amount)),
    })),
  };
}
