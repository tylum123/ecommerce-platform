import { readStorefrontCatalog } from "@/lib/server/live-catalog-store";
import { NextResponse } from "next/server";
import {
  getDealsSnapshot,
  getDealCategories,
  matchesCategory,
  type DealProduct,
} from "@/lib/deals-bestsellers";
import { matchesVietnameseSearch } from "@/lib/text-search";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);

    const category = searchParams.get("category") || "";
    const q = searchParams.get("q") || "";
    const pageParam = searchParams.get("page");
    const limitParam = searchParams.get("limit");

    const liveCatalog = await readStorefrontCatalog();
    const allDeals = getDealsSnapshot(liveCatalog);
    const categories = getDealCategories(liveCatalog);

    let flashSales: unknown[] = [];
    if (liveCatalog.source === "postgres") {
      try {
        const [{ getPostgresDatabase }, { listActiveFlashSales }] = await Promise.all([
          import("@/lib/server/postgres-database"),
          import("@/lib/server/postgres-promotion-service"),
        ]);
        flashSales = await listActiveFlashSales(getPostgresDatabase());
      } catch {
        flashSales = [];
      }
    }

    let filtered: DealProduct[] = allDeals;

    // Filter by category
    if (category.trim()) {
      filtered = filtered.filter(deal => matchesCategory(deal.category, category.trim()));
    }

    // Filter by search query (Vietnamese diacritic-insensitive)
    if (q.trim()) {
      filtered = filtered.filter((deal) =>
        matchesVietnameseSearch(`${deal.name} ${deal.brand} ${deal.category}`, q),
      );
    }

    const page = pageParam ? parseInt(pageParam, 10) : 1;
    const limit = limitParam ? parseInt(limitParam, 10) : 50;

    const safePage = Math.max(1, !isNaN(page) ? page : 1);
    const safeLimit = Math.max(1, Math.min(100, !isNaN(limit) ? limit : 50));
    const total = filtered.length;
    const totalPages = Math.ceil(total / safeLimit) || 1;
    const startIndex = (safePage - 1) * safeLimit;
    const items = filtered.slice(startIndex, startIndex + safeLimit);

    return NextResponse.json(
      {
        ok: true,
        source:
          liveCatalog.source === "postgres"
            ? flashSales.length > 0
              ? "postgres-flash-sales"
              : "postgres-live-catalog"
            : "snapshot-2026-11-13-with-catalog-overrides",
        categories,
        flashSales,
        data: {
          items,
          total,
          page: safePage,
          limit: safeLimit,
          totalPages,
        },
      },
      { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120" } },
    );
  } catch {
    return NextResponse.json(
      { ok: false, code: "DEALS_UNAVAILABLE", error: "Danh sách ưu đãi tạm thời chưa khả dụng." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
