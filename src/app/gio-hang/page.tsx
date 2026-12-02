import type { Metadata } from "next";
import { CartView } from "@/components/sites/nari/cart-view";
import { readStorefrontCatalog } from "@/lib/server/live-catalog-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Giỏ hàng",
  robots: { index: false, follow: false },
  alternates: {
    canonical: "/gio-hang",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nari Home",
    url: "/gio-hang",
    title: "Giỏ hàng | Nari Home",
  },
};

export default async function Page() { return <CartView liveCatalog={await readStorefrontCatalog()} />; }
