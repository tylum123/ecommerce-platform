"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  Home,
  LogOut,
  ShieldAlert,
  UserRound,
} from "lucide-react";
import { clearAuthSession, type AuthSessionUser } from "@/lib/auth";
import { logoutProviderSession } from "@/lib/session-capabilities";

interface AdminAccessDeniedProps {
  user: AuthSessionUser;
}

export function AdminAccessDenied({ user }: AdminAccessDeniedProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const handleLogout = async () => {
    try {
      await logoutProviderSession();
    } catch {
      // Ignore if session already expired
    }
    clearAuthSession();
    startTransition(() => {
      router.push("/dang-nhap?redirect=/quan-tri");
      router.refresh();
    });
  };

  return (
    <div className="min-h-screen bg-[#faf5f0] text-[#1e1b18] pb-16">
      <header className="sticky top-0 z-20 border-b border-[#e6d5c5] bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-2.5 text-[#3d2e24] transition hover:opacity-85"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#b86b4b]/50 bg-[#3d2e24] font-display text-base font-bold text-[#faf5f0]">
                N
              </span>
              <span className="font-display text-lg font-semibold tracking-wide text-[#3d2e24]">
                Nari Home
              </span>
            </Link>
            <span className="hidden text-xs text-[#d8b89c] sm:inline">|</span>
            <span className="hidden text-xs font-medium text-[#6e5a4f] sm:inline">
              Cổng Quản Trị ERP
            </span>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <Link
              href="/khach-hang/tai-khoan"
              className="inline-flex items-center gap-1 font-semibold text-[#3d2e24] transition hover:text-[#b86b4b]"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Cổng khách hàng</span>
            </Link>
            <button
              type="button"
              disabled={isPending}
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-[#faf5f0] px-3 py-1.5 font-medium text-[#3d2e24] transition hover:bg-[#f6ece3] disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5 text-[#b86b4b]" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pt-12 sm:px-6">
        <section className="overflow-hidden rounded-2xl border border-[#e6d5c5] bg-white shadow-[0_6px_28px_rgba(61,46,36,0.06)]">
          <div className="border-b border-[#efe2d4] bg-gradient-to-r from-[#faf5f0] via-[#f6ece3]/70 to-[#faf5f0] px-6 py-5 sm:px-8">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#d8b89c] bg-white text-[#b86b4b] shadow-xs">
                <ShieldAlert className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <span className="inline-flex items-center rounded-full border border-[#d8b89c] bg-[#f6ece3] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#b86b4b]">
                  403 · Không đủ quyền truy cập
                </span>
                <h1 className="mt-1.5 font-display text-2xl font-semibold leading-tight text-[#3d2e24] sm:text-3xl">
                  Khu vực dành riêng cho nhân sự vận hành
                </h1>
              </div>
            </div>
          </div>

          <div className="space-y-6 p-6 sm:p-8">
            <p className="text-sm leading-relaxed text-[#5c493e]">
              Tài khoản hiện tại của bạn không có quyền mở Cổng Quản Trị ERP Nari Home. Nếu bạn đang mua sắm hoặc muốn theo dõi đơn hàng cá nhân, vui lòng quay về Cổng Khách Hàng. Nếu bạn là nhân sự nội bộ, hãy đăng xuất để đổi sang tài khoản đã được cấp quyền.
            </p>

            <div className="rounded-xl border border-[#e6d5c5] bg-[#faf5f0] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9e7656]">
                Phiên đăng nhập hiện tại
              </p>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f6ece3] text-[#3d2e24]">
                    <UserRound className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#3d2e24]">
                      {user.fullName}
                    </p>
                    {(user.email || user.phone) && (
                      <p className="truncate text-xs text-[#6e5a4f]">
                        {user.email || user.phone}
                      </p>
                    )}
                  </div>
                </div>
                <span className="inline-flex items-center rounded-full border border-[#d8b89c] bg-white px-3 py-1 text-xs font-semibold text-[#3d2e24]">
                  {user.roleLabel}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/khach-hang/tai-khoan"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#3d2e24] px-5 py-2.5 text-sm font-semibold text-[#faf5f0] shadow-xs transition hover:bg-[#1e1b18]"
              >
                <UserRound className="h-4 w-4" />
                <span>Về cổng khách hàng</span>
              </Link>

              <Link
                href="/"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#e6d5c5] bg-white px-5 py-2.5 text-sm font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0]"
              >
                <Home className="h-4 w-4 text-[#b86b4b]" />
                <span>Về trang chủ</span>
              </Link>

              <button
                type="button"
                disabled={isPending}
                onClick={handleLogout}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#d8b89c] bg-[#f6ece3] px-5 py-2.5 text-sm font-semibold text-[#3d2e24] transition hover:bg-[#efe1d3] disabled:opacity-50"
              >
                <LogOut className="h-4 w-4 text-[#b86b4b]" />
                <span>{isPending ? "Đang đăng xuất..." : "Đăng xuất / Đổi tài khoản"}</span>
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
