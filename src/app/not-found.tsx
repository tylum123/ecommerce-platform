import Link from "next/link";
import { ArrowLeft, Home, Search, Sparkles } from "lucide-react";
import { Header } from "@/components/sites/nari/header";
import { Footer } from "@/components/sites/nari/footer";

export default function NotFound() {
  return (
    <>
      <Header />
      <main className="wrap py-16">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#e6d5c5] bg-white px-6 py-12 text-center shadow-sm">
          <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-[#e6d5c5] bg-[#faf5f0] px-3.5 py-1 text-xs font-bold tracking-widest text-[#9e7656] uppercase">
            <Sparkles className="h-3.5 w-3.5 text-[#b86b4b]" />
            <span>Lỗi 404 · Nari Home</span>
          </div>
          <h1 className="mt-4 font-display text-3xl font-bold text-[#3d2e24] sm:text-4xl">
            Không tìm thấy trang bạn yêu cầu
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#6e5a4f]">
            Đường dẫn có thể đã thay đổi hoặc sản phẩm tạm ngừng kinh doanh. Bạn có thể quay về trang chủ hoặc tìm kiếm sản phẩm chính hãng khác tại Nari Home.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-xl bg-[#3d2e24] px-5 py-2.5 text-sm font-semibold text-[#faf5f0] transition hover:bg-[#523d30]"
            >
              <Home className="h-4 w-4" />
              <span>Về trang chủ</span>
            </Link>
            <Link
              href="/tim-kiem"
              className="inline-flex items-center gap-2 rounded-xl border border-[#d4beaa] bg-[#faf5f0] px-5 py-2.5 text-sm font-semibold text-[#3d2e24] transition hover:border-[#b86b4b]"
            >
              <Search className="h-4 w-4 text-[#b86b4b]" />
              <span>Tìm sản phẩm</span>
            </Link>
            <Link
              href="/deals-dang-dien-ra.html"
              className="inline-flex items-center gap-2 rounded-xl border border-[#e6d5c5] bg-white px-4 py-2.5 text-sm font-semibold text-[#5c493e] transition hover:bg-[#faf5f0]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Xem ưu đãi</span>
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
