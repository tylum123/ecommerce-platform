import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { NextRequest } from "next/server";
import { notFound, redirect } from "next/navigation";
import { authorizeStaffPortalPage } from "@/lib/server/staff-portal-access";
import { STAFF_WORKSPACES, canViewStaffWorkspace } from "@/lib/staff-workspaces";
import { StaffWorkspaceView } from "@/components/sites/nari/staff-workspace-view";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ workspace: string }>;
}): Promise<Metadata> {
  const { workspace: slug } = await params;
  const workspace = STAFF_WORKSPACES.find((item) => item.slug === slug);
  return {
    title: workspace ? `${workspace.title} — Cổng nhân viên` : "Cổng làm việc nhân viên",
    robots: { index: false, follow: false },
  };
}

export default async function StaffWorkspacePage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const workspace = STAFF_WORKSPACES.find((item) => item.slug === slug);
  if (!workspace) notFound();
  const access = await authorizeStaffPortalPage(
    new NextRequest(`http://localhost/nhan-vien/${workspace.slug}`, { headers: await headers() }),
  );
  if (access.status === 401) redirect(`/dang-nhap?redirect=${encodeURIComponent(`/nhan-vien/${workspace.slug}`)}`);
  if (access.status === 403) notFound();
  if (access.status !== 200) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#faf5f0] px-4 py-12 text-[#1e1b18]">
        <div className="w-full max-w-lg rounded-2xl border border-[#e6d5c5] bg-white p-6 text-center shadow-[0_2px_14px_rgba(61,46,36,0.05)] sm:p-8">
          <span className="inline-flex items-center rounded-full border border-[#e6d5c5] bg-[#faf5f0] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#b86b4b]">
            503 · Tạm gián đoạn
          </span>
          <h1 className="mt-4 font-display text-2xl font-semibold text-[#3d2e24]">
            Cổng nhân viên chưa khả dụng
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#6e5a4f]">
            Dịch vụ đang chờ cấu hình xác thực và phân quyền. Vui lòng thử lại sau hoặc quay về trang chủ.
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
  if (!canViewStaffWorkspace(access.user.role, workspace)) notFound();
  return (
    <StaffWorkspaceView
      session={access.user}
      workspace={workspace}
      liveOpsEnabled={process.env.NARI_ERP_ADMIN_ENABLED === "true"}
    />
  );
}
