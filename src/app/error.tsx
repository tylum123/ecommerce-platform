"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (error?.digest) {
      console.error("[NariHome:RouteError]", error.digest);
    }
  }, [error]);

  return (
    <main className="flex min-h-[70vh] items-center justify-center bg-[#faf5f0] px-4 py-16">
      <div className="w-full max-w-lg rounded-2xl border border-[#e6d5c5] bg-white px-6 py-10 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f6ece3] text-[#b86b4b]">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-[#3d2e24] sm:text-3xl">
          Đã xảy ra sự cố tạm thời
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#6e5a4f]">
          Hệ thống gặp lỗi khi hiển thị trang này. Dữ liệu giỏ hàng và tài khoản của bạn vẫn được giữ an toàn.
        </p>
        {error?.digest && (
          <p className="mt-3 font-mono text-xs text-[#8c786a]">
            Mã tham chiếu: {error.digest}
          </p>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#b86b4b] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#9c573b]"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Thử tải lại</span>
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-[#d4beaa] bg-[#faf5f0] px-5 py-2.5 text-sm font-semibold text-[#3d2e24] transition hover:border-[#b86b4b]"
          >
            <Home className="h-4 w-4" />
            <span>Về trang chủ</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
