import { readStorefrontCatalog } from "@/lib/server/live-catalog-store";
import { getPostgresDatabase, hasPostgresDatabaseConfig } from "@/lib/server/postgres-database";
import { enrichCatalogWithPostgresBestsellerCounts } from "@/lib/server/postgres-bestsellers-service";
import { NextResponse } from "next/server";
import {
  getBestsellersSnapshot,
  getDealCategories,
  matchesCategory,
  type BestsellerProduct,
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

    const baseCatalog = await readStorefrontCatalog();
    const enriched =
      baseCatalog.source === "postgres" && hasPostgresDatabaseConfig()
        ? await enrichCatalogWithPostgresBestsellerCounts(getPostgresDatabase(), baseCatalog)
        : { catalog: baseCatalog, hasOrderSalesData: false };
    const liveCatalog = enriched.catalog;
    const allBestsellers = getBestsellersSnapshot(liveCatalog);
    const categories = getDealCategories(liveCatalog);

    let filtered: BestsellerProduct[] = allBestsellers;

    // Filter by category
    if (category.trim()) {
      filtered = filtered.filter(item => matchesCategory(item.category, category.trim()));
    }

    // Filter by search query (Vietnamese diacritic-insensitive)
    if (q.trim()) {
      filtered = filtered.filter((item) =>
        matchesVietnameseSearch(`${item.name} ${item.brand} ${item.category}`, q),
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
        source: liveCatalog.source === "postgres" ? "postgres" : "snapshot-2026-11-13-with-catalog-overrides",
        hasOrderSalesData: enriched.hasOrderSalesData,
        categories,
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
      { ok: false, code: "BESTSELLERS_UNAVAILABLE", error: "Danh sách bán chạy tạm thời chưa khả dụng." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
