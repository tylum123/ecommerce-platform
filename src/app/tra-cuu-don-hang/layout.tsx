import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Tra Cứu Đơn Hàng",
  description:
    "Nhập mã đơn hàng và số điện thoại đặt hàng để tra cứu tiến độ xử lý và giao hàng NariNow 2H tại Nari Home.",
  alternates: {
    canonical: "/tra-cuu-don-hang",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nari Home",
    url: "/tra-cuu-don-hang",
    title: "Tra Cứu Đơn Hàng | Nari Home",
    description:
      "Nhập mã đơn hàng và số điện thoại đặt hàng để tra cứu tiến độ xử lý và giao hàng NariNow 2H tại Nari Home.",
  },
};

export default function TraCuuDonHangLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
