import type { Metadata } from "next";
import { readStorefrontCatalog } from "@/lib/server/live-catalog-store";
import { getPostgresDatabase, hasPostgresDatabaseConfig } from "@/lib/server/postgres-database";
import { enrichCatalogWithPostgresBestsellerCounts } from "@/lib/server/postgres-bestsellers-service";
import { BestsellerView } from "@/components/sites/nari/bestseller-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sản Phẩm Bán Chạy",
  description: "Khám phá top sản phẩm mỹ phẩm chăm sóc da, trang điểm, nước hoa bán chạy nhất tại Nari Home.",
  alternates: {
    canonical: "/san-pham-ban-chay.html",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nari Home",
    url: "/san-pham-ban-chay.html",
    title: "Sản Phẩm Bán Chạy | Nari Home",
    description: "Khám phá top sản phẩm mỹ phẩm chăm sóc da, trang điểm, nước hoa bán chạy nhất tại Nari Home.",
  },
};

export default async function BestsellerPage({
  searchParams
}: {
  searchParams?: Promise<{ sort?: string; brand?: string; category?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const baseCatalog = await readStorefrontCatalog();
  const liveCatalog =
    baseCatalog.source === "postgres" && hasPostgresDatabaseConfig()
      ? (await enrichCatalogWithPostgresBestsellerCounts(getPostgresDatabase(), baseCatalog)).catalog
      : baseCatalog;
  return (
    <BestsellerView
      liveCatalog={liveCatalog}
      initialSort={params.sort || "topsale"}
      initialBrand={params.brand || ""}
      initialCategory={params.category || ""}
    />
  );
}
