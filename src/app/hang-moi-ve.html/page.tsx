import type { Metadata } from "next";
import { readStorefrontCatalog } from "@/lib/server/live-catalog-store";
import { NewArrivals } from "@/components/sites/nari/new-arrivals";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Hàng Mới Về",
  description: "Cập nhật những sản phẩm mỹ phẩm chính hãng mới về tại hệ thống Nari Home.",
  alternates: {
    canonical: "/hang-moi-ve.html",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nari Home",
    url: "/hang-moi-ve.html",
    title: "Hàng Mới Về | Nari Home",
    description: "Cập nhật những sản phẩm mỹ phẩm chính hãng mới về tại hệ thống Nari Home.",
  },
};

export default async function NewArrivalsPage({ searchParams }: { searchParams: Promise<{ sort?: string }> }) {
  const { sort = "position" } = await searchParams;
  return <NewArrivals initialSort={sort} liveCatalog={await readStorefrontCatalog()} />;
}
