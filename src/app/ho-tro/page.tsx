import type { Metadata } from "next";
import { SupportView } from "@/components/sites/nari/support-view";

export const metadata: Metadata = {
  title: "Trung Tâm Hỗ Trợ Khách Hàng",
  description: "Giải đáp thắc mắc, hướng dẫn đặt hàng, chính sách giao nhanh NariNow 2H, phương thức thanh toán và bảo hành tại Nari Home. Hotline miễn phí 1800 6324.",
  alternates: {
    canonical: "/ho-tro",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nari Home",
    url: "/ho-tro",
    title: "Trung Tâm Hỗ Trợ Khách Hàng | Nari Home",
    description: "Giải đáp thắc mắc, hướng dẫn đặt hàng, chính sách giao nhanh NariNow 2H, phương thức thanh toán và bảo hành tại Nari Home. Hotline miễn phí 1800 6324.",
  },
};

export default function SupportPage() {
  return <SupportView />;
}
