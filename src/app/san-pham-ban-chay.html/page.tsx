export const dynamic = "force-dynamic";
import { readStorefrontCatalog } from "@/lib/server/live-catalog-store";
import { getPostgresDatabase, hasPostgresDatabaseConfig } from "@/lib/server/postgres-database";
import { enrichCatalogWithPostgresBestsellerCounts } from "@/lib/server/postgres-bestsellers-service";
import { BestsellerView } from "@/components/sites/nari/bestseller-view";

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
