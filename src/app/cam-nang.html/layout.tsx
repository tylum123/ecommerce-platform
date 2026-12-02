import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cẩm Nang Chăm Sóc Da & Mỹ Phẩm",
  description:
    "Kiến thức chăm sóc da khoa học, hướng dẫn chọn lựa mỹ phẩm chính hãng và gợi ý xây dựng chu trình dưỡng da tối ưu từ Nari Home.",
  alternates: {
    canonical: "/cam-nang.html",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nari Home",
    url: "/cam-nang.html",
    title: "Cẩm Nang Chăm Sóc Da & Mỹ Phẩm | Nari Home",
    description:
      "Kiến thức chăm sóc da khoa học, hướng dẫn chọn lựa mỹ phẩm chính hãng và gợi ý xây dựng chu trình dưỡng da tối ưu từ Nari Home.",
  },
};

export default function CamNangLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
