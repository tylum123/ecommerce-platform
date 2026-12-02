import type { Metadata } from "next";
import { readStorefrontCatalog } from "@/lib/server/live-catalog-store";
import { SearchView } from "@/components/sites/nari/search-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tìm kiếm sản phẩm",
  description: "Tìm kiếm mỹ phẩm chính hãng theo tên sản phẩm, thương hiệu và danh mục tại Nari Home.",
  alternates: {
    canonical: "/tim-kiem",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nari Home",
    url: "/tim-kiem",
    title: "Tìm kiếm sản phẩm | Nari Home",
    description: "Tìm kiếm mỹ phẩm chính hãng theo tên sản phẩm, thương hiệu và danh mục tại Nari Home.",
  },
};

export default async function Page({searchParams}:{searchParams:Promise<{q?:string;sort?:string}>}) {
  const {q="",sort="position"}=await searchParams;
  return <SearchView key={q} query={q} sort={sort} liveCatalog={await readStorefrontCatalog()} />;
}
