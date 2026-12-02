import type { Metadata } from "next";
import { readStorefrontCatalog } from "@/lib/server/live-catalog-store";
import { getPostgresDatabase } from "@/lib/server/postgres-database";
import { readPostgresBranchesSafely } from "@/lib/server/postgres-branch-service";
import { CheckoutView } from "@/components/sites/nari/checkout-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Thanh toán",
  description: "Hoàn tất đơn hàng mỹ phẩm chính hãng tại Nari Home với giao nhanh 2H NariNow hoặc giao hàng tiêu chuẩn.",
  robots: { index: false, follow: true },
  alternates: {
    canonical: "/thanh-toan",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nari Home",
    url: "/thanh-toan",
    title: "Thanh toán | Nari Home",
    description: "Hoàn tất đơn hàng mỹ phẩm chính hãng tại Nari Home với giao nhanh 2H NariNow hoặc giao hàng tiêu chuẩn.",
  },
};

export default async function Page() {
  const [liveCatalog, branches] = await Promise.all([
    readStorefrontCatalog(),
    readPostgresBranchesSafely(getPostgresDatabase),
  ]);
  return <CheckoutView liveCatalog={liveCatalog} branches={branches} />;
}
