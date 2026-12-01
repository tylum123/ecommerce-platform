import "server-only";
import type { LiveCatalogOverridesState } from "@/lib/live-catalog";
import type { CatalogSqlConnection } from "@/lib/server/postgres-catalog-repository";

/**
 * Aggregate authoritative sold quantities from non-cancelled PostgreSQL orders
 * and overlay them onto a cloned LiveCatalogOverridesState for Bestseller ranking.
 */
export async function enrichCatalogWithPostgresBestsellerCounts(
  db: CatalogSqlConnection,
  liveCatalog: LiveCatalogOverridesState,
): Promise<{ catalog: LiveCatalogOverridesState; hasOrderSalesData: boolean }> {
  if (liveCatalog.source !== "postgres") {
    return { catalog: liveCatalog, hasOrderSalesData: false };
  }

  try {
    const res = await db.query(
      `SELECT oi.product_id, COALESCE(SUM(oi.quantity), 0)::bigint AS sold_qty
       FROM nari_orders.order_items oi
       JOIN nari_orders.orders o ON o.id = oi.order_id
       WHERE o.status <> 'cancelled'
       GROUP BY oi.product_id`,
    );

    const soldByProductId = new Map<string, number>();
    for (const row of res.rows) {
      const productId = typeof row.product_id === "string" ? row.product_id : "";
      const soldQty = Number(row.sold_qty ?? 0);
      if (productId && Number.isFinite(soldQty) && soldQty > 0) {
        soldByProductId.set(productId, Math.trunc(soldQty));
      }
    }

    const nextProducts: LiveCatalogOverridesState["products"] = {};
    for (const [slug, product] of Object.entries(liveCatalog.products)) {
      const liveSold = product.id ? soldByProductId.get(product.id) : undefined;
      nextProducts[slug] =
        typeof liveSold === "number"
          ? { ...product, sold: Math.max(liveSold, product.sold ?? 0) }
          : product;
    }

    return {
      catalog: {
        ...liveCatalog,
        products: nextProducts,
      },
      hasOrderSalesData: soldByProductId.size > 0,
    };
  } catch (error) {
    const sqlCode = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (sqlCode === "42P01") {
      return { catalog: liveCatalog, hasOrderSalesData: false };
    }
    return { catalog: liveCatalog, hasOrderSalesData: false };
  }
}
