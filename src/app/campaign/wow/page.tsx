import type { Metadata } from "next";
import { CampaignWowView, type CampaignFlashSaleSlot } from "@/components/sites/nari/campaign-wow-view";
import { getCampaignWowData } from "@/lib/campaigns-location";
import { getCampaignProducts, selectPromotionalMemberSlugs } from "@/lib/campaign-catalog";
import { readStorefrontCatalog } from "@/lib/server/live-catalog-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Khuyến Mãi Mỹ Phẩm Giá Tốt, Ưu Đãi Khủng",
  description:
    "Top Deal Mỹ Phẩm, tổng hợp chương trình khuyến mãi mỹ phẩm giá tốt. Săn Deals Mỹ Phẩm Ưu Đãi Lớn Tại Nari Home",
  openGraph: {
    title: "Khuyến Mãi Mỹ Phẩm Giá Tốt, Ưu Đãi Khủng | Nari Home",
    description:
      "Top Deal Mỹ Phẩm, tổng hợp chương trình khuyến mãi mỹ phẩm giá tốt. Săn Deals Mỹ Phẩm Ưu Đãi Lớn Tại Nari Home",
    url: "https://narihome.io.vn/campaign/wow",
  },
};

export default async function CampaignWowPage() {
  const campaignData = getCampaignWowData();
  const catalog = await readStorefrontCatalog();
  const memberSlugs = selectPromotionalMemberSlugs(catalog);

  let flashSales: CampaignFlashSaleSlot[] = [];
  if (catalog.source === "postgres") {
    try {
      const [{ getPostgresDatabase }, { listActiveFlashSales }] = await Promise.all([
        import("@/lib/server/postgres-database"),
        import("@/lib/server/postgres-promotion-service"),
      ]);
      const activeSales = await listActiveFlashSales(getPostgresDatabase());
      flashSales = activeSales.map((sale) => ({
        id: sale.id,
        title: sale.title,
        badgeText:
          sale.items.length > 0
            ? `${sale.items.length} sản phẩm Flash Deal`
            : "Ưu đãi Flash Sale",
        startsAt: sale.startsAt,
        endsAt: sale.endsAt,
      }));
    } catch {
      flashSales = [];
    }
  }

  return (
    <CampaignWowView
      campaignData={campaignData}
      products={getCampaignProducts(catalog, memberSlugs)}
      liveCatalog={catalog}
      flashSales={flashSales}
    />
  );
}
