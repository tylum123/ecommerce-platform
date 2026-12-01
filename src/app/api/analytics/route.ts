import { NextResponse, type NextRequest } from "next/server";
import { authenticationRequired } from "@/lib/server/access-policy";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

export async function GET(request: NextRequest) {
  if (process.env.NARI_ERP_ADMIN_ENABLED !== "true") {
    return authenticationRequired();
  }

  try {
    const [
      { authorizeBusinessRequest },
      { getPostgresDatabase },
      { sessionResponse },
      { getPostgresBusinessAnalytics },
    ] = await Promise.all([
      import("@/lib/server/business-access"),
      import("@/lib/server/postgres-database"),
      import("@/lib/server/supabase-session"),
      import("@/lib/server/postgres-analytics-service"),
    ]);

    const access = await authorizeBusinessRequest(request, {
      flagEnv: "NARI_ERP_ADMIN_ENABLED",
      permission: "reports:branch",
    });
    if (access.response) return access.response;

    const url = new URL(request.url);
    const rawDays = url.searchParams.get("days");
    const parsedDays = rawDays ? Number(rawDays) : 30;
    const days = Number.isFinite(parsedDays) ? Math.min(365, Math.max(1, Math.trunc(parsedDays))) : 30;

    const requestedBranch = url.searchParams.get("branchId")?.trim() || url.searchParams.get("branch")?.trim() || null;
    // Admin can inspect system-wide or a specific branch; store_manager is strictly scoped to own branch.
    const scopedBranchId =
      access.user.role === "admin"
        ? requestedBranch
        : access.user.branchId || "__NONE__";

    try {
      const analytics = await getPostgresBusinessAnalytics(getPostgresDatabase(), {
        days,
        scopedBranchId,
      });

      return sessionResponse(access.template, {
        ok: true,
        success: true,
        analytics,
      });
    } catch {
      return sessionResponse(
        access.template,
        {
          ok: false,
          success: false,
          code: "ANALYTICS_UNAVAILABLE",
          error: "Không thể tải báo cáo phân tích kinh doanh lúc này.",
        },
        503,
      );
    }
  } catch {
    return NextResponse.json(
      {
        ok: false,
        success: false,
        code: "ANALYTICS_UNAVAILABLE",
        error: "Dịch vụ báo cáo phân tích tạm thời không khả dụng.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
