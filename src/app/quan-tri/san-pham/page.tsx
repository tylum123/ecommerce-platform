import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { NextRequest } from "next/server";
import { notFound, redirect } from "next/navigation";
import { authorizeCatalogRequest } from "@/lib/server/catalog-admin-access";
import { createCatalogAdminService } from "@/lib/server/catalog-admin-service";
import { getPostgresDatabase } from "@/lib/server/postgres-database";
import { AdminProductsView } from "@/components/sites/nari/admin-products-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Quản lý Sản phẩm & Banner",
  robots: { index: false, follow: false },
};

function mapReferenceRows(rows: Record<string, unknown>[]) {
  return rows
    .filter(
      (row): row is { id: string; label: string; slug: string } =>
        typeof row.id === "string" &&
        typeof row.label === "string" &&
        typeof row.slug === "string",
    )
    .map((row) => ({
      id: row.id,
      label: row.label,
      slug: row.slug,
    }));
}

export default async function AdminProductsPage() {
  const access = await authorizeCatalogRequest(
    new NextRequest("http://localhost/quan-tri/san-pham", { headers: await headers() }),
  );
  if (access.response?.status === 401) redirect("/dang-nhap?redirect=/quan-tri/san-pham");
  if (access.response?.status === 403) notFound();
  if (access.response) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#faf5f0] px-4 py-16 text-[#1e1b18]">
        <div className="w-full max-w-lg rounded-2xl border border-[#e6d5c5] bg-white p-8 text-center shadow-[0_4px_24px_rgba(61,46,36,0.06)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#b86b4b]">
            Nari Home · Quản trị ERP
          </p>
          <h1 className="mt-2 font-display text-2xl font-semibold text-[#3d2e24]">
            Quản lý danh mục chưa khả dụng
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#6e5a4f]">
            Dịch vụ quản lý sản phẩm và banner đang chờ cấu hình xác thực hoặc kết nối cơ sở dữ liệu.
            Vui lòng thử lại sau ít phút.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/quan-tri"
              className="rounded-xl bg-[#3d2e24] px-5 py-2.5 text-sm font-semibold text-[#faf5f0] transition hover:bg-[#2a1f18]"
            >
              Về Tổng quan ERP
            </Link>
            <Link
              href="/"
              className="rounded-xl border border-[#e6d5c5] bg-[#faf5f0] px-5 py-2.5 text-sm font-semibold text-[#3d2e24] transition hover:bg-[#f6ece3]"
            >
              Về trang chủ
            </Link>
          </div>
        </div>
      </main>
    );
  }

  let initialCatalog:
    | {
        products: Awaited<ReturnType<ReturnType<typeof createCatalogAdminService>["read"]>>["products"];
        brands: { id: string; label: string; slug: string }[];
        categories: { id: string; label: string; slug: string }[];
        banners: Awaited<ReturnType<ReturnType<typeof createCatalogAdminService>["read"]>>["banners"];
        deletedSlugs: string[];
      }
    | undefined;

  try {
    const raw = await createCatalogAdminService(getPostgresDatabase()).read();
    initialCatalog = {
      products: raw.products,
      brands: mapReferenceRows(raw.brands),
      categories: mapReferenceRows(raw.categories),
      banners: raw.banners,
      deletedSlugs: raw.deletedSlugs,
    };
  } catch {
    // Allow client view to render and retry via /api/admin/products if DB briefly hiccups.
    initialCatalog = undefined;
  }

  return (
    <AdminProductsView
      initialUser={access.user ?? undefined}
      initialCatalog={initialCatalog}
    />
  );
}
