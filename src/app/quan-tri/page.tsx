import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/sites/nari/admin-access-denied";
import { AdminErpLoader } from "@/components/sites/nari/admin-erp-loader";
import {
  AUTH_COOKIE_NAME,
  verifySignedSessionToken,
  isStaffOrAdminRole,
  type AuthSessionUser,
} from "@/lib/auth";
import { getRolePermissions } from "@/lib/server/access-policy";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Quản trị hệ thống",
  robots: { index: false, follow: false },
};

export default async function QuanTriPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string | string[] }>;
} = {}) {
  const resolved = searchParams ? await searchParams : undefined;
  const initialTab = typeof resolved?.tab === "string" ? resolved.tab : undefined;

  if (process.env.NARI_ERP_ADMIN_ENABLED === "true") {
    const [
      { isSupabaseSessionConfigured, createSupabaseSession, readSupabaseSessionConfig },
      { createIdentityRoleRepository, resolveSupabasePrincipal },
      { getPostgresDatabase },
    ] = await Promise.all([
      import("@/lib/server/supabase-session"),
      import("@/lib/server/supabase-principal"),
      import("@/lib/server/postgres-database"),
    ]);

    if (!isSupabaseSessionConfigured()) {
      const { default: Link } = await import("next/link");
      return (
        <main className="flex min-h-screen items-center justify-center bg-[#faf5f0] px-4 py-12 text-[#1e1b18]">
          <div className="w-full max-w-lg rounded-2xl border border-[#e6d5c5] bg-white p-6 text-center shadow-[0_2px_14px_rgba(61,46,36,0.05)] sm:p-8">
            <span className="inline-flex items-center rounded-full border border-[#e6d5c5] bg-[#faf5f0] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#b86b4b]">
              503 · Tạm gián đoạn
            </span>
            <h1 className="mt-4 font-display text-2xl font-semibold text-[#3d2e24]">
              Cổng quản trị ERP tạm chưa khả dụng
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-[#6e5a4f]">
              Hệ thống xác thực hoặc cơ sở dữ liệu chưa sẵn sàng. Vui lòng thử lại sau hoặc quay về trang chủ.
            </p>
            <div className="mt-6 flex justify-center">
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-xl bg-[#3d2e24] px-5 py-2.5 text-sm font-semibold text-[#faf5f0] transition hover:bg-[#1e1b18]"
              >
                Về trang chủ Nari Home
              </Link>
            </div>
          </div>
        </main>
      );
    }

    const request = new NextRequest("http://localhost/quan-tri", { headers: await headers() });
    const config = readSupabaseSessionConfig();
    const session = createSupabaseSession(request, config);
    const db = getPostgresDatabase();
    const user = await resolveSupabasePrincipal(session.client.auth, createIdentityRoleRepository(db));

    if (!user) {
      redirect("/dang-nhap?redirect=/quan-tri");
    }

    if (!isStaffOrAdminRole(user.role)) {
      return <AdminAccessDenied user={user} />;
    }

    return (
      <AdminErpLoader
        initialSession={user}
        permissions={getRolePermissions(user.role)}
        initialTab={initialTab}
      />
    );
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  const session = token ? await verifySignedSessionToken(token) : null;

  if (!session) {
    redirect("/dang-nhap?redirect=/quan-tri");
  }

  const user: AuthSessionUser = {
    id: session.id,
    fullName: session.fullName,
    email: session.email,
    phone: session.phone,
    role: session.role,
    roleLabel: session.roleLabel,
    tier: session.tier,
    branchId: session.branchId,
    branchName: session.branchName,
    loggedInAt: new Date(session.iat * 1000).toISOString(),
  };

  if (!isStaffOrAdminRole(session.role)) {
    return <AdminAccessDenied user={user} />;
  }

  return (
    <AdminErpLoader
      initialSession={user}
      permissions={getRolePermissions(session.role)}
      initialTab={initialTab}
    />
  );
}
