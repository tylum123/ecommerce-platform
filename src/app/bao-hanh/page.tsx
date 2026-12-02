import type { Metadata } from "next";
import { WarrantyView } from "@/components/sites/nari/warranty-view";

export const metadata: Metadata = {
  title: "Tra Cứu Bảo Hành Điện Tử & Chính Sách Hậu Mãi",
  description: "Tra cứu thông tin bảo hành thiết bị làm đẹp, phụ kiện công nghệ, đồ gia dụng chính hãng theo số điện thoại hoặc mã Serial. Tiếp nhận tại hệ thống cửa hàng Nari Home.",
  alternates: {
    canonical: "/bao-hanh",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nari Home",
    url: "/bao-hanh",
    title: "Tra Cứu Bảo Hành Điện Tử & Chính Sách Hậu Mãi | Nari Home",
    description: "Tra cứu thông tin bảo hành thiết bị làm đẹp, phụ kiện công nghệ, đồ gia dụng chính hãng theo số điện thoại hoặc mã Serial. Tiếp nhận tại 350+ cửa hàng Nari Home.",
  },
};

export default function WarrantyPage() {
  return <WarrantyView />;
}
