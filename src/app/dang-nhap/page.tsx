import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { AlertCircle, ArrowRight, Info, ShieldAlert } from "lucide-react";
import { Header } from "@/components/sites/nari/header";
import { Footer } from "@/components/sites/nari/footer";
import { AuthShell } from "@/components/sites/nari/auth-shell";
import { SupabaseLoginForm } from "@/components/sites/nari/supabase-login-form";
import { isSupabaseSessionConfigured, readSupabaseSessionConfig } from "@/lib/server/supabase-session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Đăng nhập",
  robots: { index: false, follow: false },
  alternates: {
    canonical: "/dang-nhap",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nari Home",
    url: "/dang-nhap",
    title: "Đăng nhập | Nari Home",
  },
};

function getPathnameOnly(path: string): string {
  const idx = path.search(/[?#]/);
  return idx === -1 ? path : path.slice(0, idx);
}

function sanitizeRedirectPath(raw: string | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || /[\\\r\n\0]/.test(raw)) {
    return "";
  }
  const pathname = getPathnameOnly(raw);
  if (pathname === "/dang-nhap" || pathname.startsWith("/dang-nhap/")) {
    return "";
  }
  return raw;
}

function isProtectedPortalPath(path: string): boolean {
  if (!path) return false;
  const pathname = getPathnameOnly(path);
  return (
    pathname === "/quan-tri" ||
    pathname.startsWith("/quan-tri/") ||
    pathname === "/nhan-vien" ||
    pathname.startsWith("/nhan-vien/")
  );
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<{ redirect?: string; error?: string; reason?: string }>;
}) {
  const configured = isSupabaseSessionConfigured();
  const params = searchParams ? await searchParams : {};
  const redirectTo = sanitizeRedirectPath(params.redirect);
  const targetRequiresStaffRole = isProtectedPortalPath(redirectTo);

  let isAuthenticated = false;
  let hasStaffOrAdminAccess = false;

  if (configured) {
    try {
      const cookieStore = await cookies();
      const config = readSupabaseSessionConfig();
      const { createServerClient } = await import("@supabase/ssr");
      const supabase = createServerClient(config.url, config.key, {
        cookies: {
          getAll: () => cookieStore.getAll(),
          setAll: () => {},
        },
      });
      const { data, error } = await supabase.auth.getUser();
      if (!error && data.user) {
        isAuthenticated = true;
        if (targetRequiresStaffRole) {
          try {
            const [
              { createIdentityRoleRepository, resolveSupabasePrincipal },
              { getPostgresDatabase },
              { isStaffOrAdminRole },
            ] = await Promise.all([
              import("@/lib/server/supabase-principal"),
              import("@/lib/server/postgres-database"),
              import("@/lib/auth"),
            ]);
            const principal = await resolveSupabasePrincipal(
              supabase.auth,
              createIdentityRoleRepository(getPostgresDatabase()),
            );
            hasStaffOrAdminAccess = Boolean(principal && isStaffOrAdminRole(principal.role));
          } catch {
            hasStaffOrAdminAccess = false;
          }
        }
      }
    } catch {
      isAuthenticated = false;
    }
  }

  const canContinueToRedirect =
    isAuthenticated && Boolean(redirectTo) && (!targetRequiresStaffRole || hasStaffOrAdminAccess);
  const blockedFromProtectedRedirect =
    isAuthenticated && Boolean(redirectTo) && targetRequiresStaffRole && !hasStaffOrAdminAccess;

  return (
    <>
      <Header />
      <AuthShell
        breadcrumbLabel="Đăng nhập"
        title={configured ? "Đăng nhập Nari Home" : "Đăng nhập tạm chưa khả dụng"}
        subtitle={
          configured
            ? "Đăng nhập tài khoản thành viên để theo dõi đơn hàng, tích điểm Nari Rewards và truy cập các màn hình được cấp quyền."
            : undefined
        }
      >
        {!configured && (
          <div
            role="status"
            className="mb-6 flex items-start gap-3 rounded-xl border border-[#e6d5c5] bg-[#faf5f0] p-4 text-sm text-[#3d2e24]"
          >
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#9e7656]" aria-hidden="true" />
            <p className="leading-relaxed">
              Chức năng đăng nhập, đăng ký và khôi phục mật khẩu đang được hoàn thiện. Các màn hình quản trị, nhân viên và dữ liệu tài khoản hiện chưa mở truy cập.
            </p>
          </div>
        )}

        {params.error === "callback_invalid" && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 p-3.5 text-sm text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Liên kết xác thực không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập hoặc yêu cầu liên kết mới.</span>
          </div>
        )}

        {canContinueToRedirect && (
          <div
            role="status"
            className="mb-5 flex flex-col gap-3 rounded-xl border border-[#d8b89c] bg-[#faf5f0] p-4 text-sm text-[#3d2e24] sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold text-[#3d2e24]">Bạn đã đăng nhập tài khoản</p>
              <p className="truncate text-xs text-[#6e5a4f]">
                Tiếp tục đến <span className="font-mono font-medium text-[#3d2e24]">{redirectTo}</span>
              </p>
            </div>
            <Link
              href={redirectTo}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#3d2e24] px-4 py-2.5 text-xs font-semibold text-[#faf5f0] transition-colors hover:bg-[#1e1b18]"
            >
              <span>Tiếp tục ngay</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        )}

        {blockedFromProtectedRedirect && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 p-4 text-sm text-amber-900"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div className="space-y-2">
              <p className="leading-relaxed">
                Tài khoản hiện tại không có quyền truy cập khu vực quản trị hoặc nhân viên (<span className="font-mono text-xs">{redirectTo}</span>). Bạn có thể mở Cổng khách hàng hoặc đăng xuất để đổi sang tài khoản được cấp quyền.
              </p>
              <Link
                href="/khach-hang/tai-khoan"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3d2e24] underline hover:text-[#b86b4b]"
              >
                <span>Mở Cổng khách hàng</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}

        {configured && <SupabaseLoginForm redirectTo={redirectTo} />}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#efe3d7] pt-5 text-sm">
          <Link href="/" className="font-medium text-[#3d2e24] transition-colors hover:text-[#b86b4b] hover:underline">
            Về trang chủ
          </Link>
          {configured && (
            <div className="flex flex-wrap items-center gap-4">
              <Link href="/dang-ky" className="font-semibold text-[#b86b4b] transition-colors hover:text-[#3d2e24] hover:underline">
                Đăng ký tài khoản
              </Link>
              <Link href="/khoi-phuc-mat-khau" className="text-[#6e5a4f] transition-colors hover:text-[#3d2e24] hover:underline">
                Quên mật khẩu?
              </Link>
            </div>
          )}
        </div>
      </AuthShell>
      <Footer />
    </>
  );
}
