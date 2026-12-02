import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Đăng ký tài khoản",
  description:
    "Tạo tài khoản thành viên Nari Home để theo dõi đơn hàng NariNow 2H, lưu địa chỉ giao nhận và tích điểm Nari Rewards.",
  robots: { index: false, follow: true },
  alternates: {
    canonical: "/dang-ky",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nari Home",
    url: "/dang-ky",
    title: "Đăng ký tài khoản | Nari Home",
    description:
      "Tạo tài khoản thành viên Nari Home để theo dõi đơn hàng NariNow 2H, lưu địa chỉ giao nhận và tích điểm Nari Rewards.",
  },
};

export default function DangKyLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
