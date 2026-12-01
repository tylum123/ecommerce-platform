import { NextResponse, type NextRequest } from "next/server";
import { authenticationRequired } from "@/lib/server/access-policy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

export async function GET(request: NextRequest) {
  if (process.env.NARI_ERP_ADMIN_ENABLED !== "true") {
    return authenticationRequired();
  }

  const [
    { authorizeBusinessRequest },
    { getPostgresDatabase },
    { sessionResponse },
    { listPostgresAdminBranches },
  ] = await Promise.all([
    import("@/lib/server/business-access"),
    import("@/lib/server/postgres-database"),
    import("@/lib/server/supabase-session"),
    import("@/lib/server/postgres-backoffice-service"),
  ]);

  const access = await authorizeBusinessRequest(request, {
    flagEnv: "NARI_ERP_ADMIN_ENABLED",
    permission: "branches:read",
  });
  if (access.response) return access.response;

  try {
    const includeInactive = access.user.role === "admin";
    const scopedBranchId =
      access.user.role === "admin" || access.user.role === "cs_agent"
        ? null
        : access.user.branchId || "__NONE__";
    const branches = await listPostgresAdminBranches(getPostgresDatabase(), {
      includeInactive,
      scopedBranchId,
    });
    return sessionResponse(access.template, { ok: true, success: true, branches, total: branches.length });
  } catch {
    return NextResponse.json(
      { ok: false, success: false, code: "ERP_BRANCHES_UNAVAILABLE", error: "Không thể tải danh sách chi nhánh." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}

export async function POST(request: NextRequest) {
  if (process.env.NARI_ERP_ADMIN_ENABLED !== "true") {
    return authenticationRequired();
  }

  const [
    { authorizeBusinessRequest },
    { readBoundedRequestBody, RequestBodyLimitError },
    { getPostgresDatabase },
    { sessionResponse },
    { ErpServiceError },
    { createPostgresAdminBranch },
  ] = await Promise.all([
    import("@/lib/server/business-access"),
    import("@/lib/server/bounded-request-body"),
    import("@/lib/server/postgres-database"),
    import("@/lib/server/supabase-session"),
    import("@/lib/server/postgres-erp-service"),
    import("@/lib/server/postgres-backoffice-service"),
  ]);

  const access = await authorizeBusinessRequest(request, {
    flagEnv: "NARI_ERP_ADMIN_ENABLED",
    permission: "branches:manage",
  });
  if (access.response) return access.response;

  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedRequestBody(request, 32 * 1024));
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return sessionResponse(access.template, { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu không hợp lệ." }, 400);
    }
    const body = parsed as Record<string, unknown>;
    const branch = await createPostgresAdminBranch(getPostgresDatabase(), {
      code: typeof body.code === "string" ? body.code : "",
      name: typeof body.name === "string" ? body.name : "",
      address: typeof body.address === "string" ? body.address : "",
      city: typeof body.city === "string" ? body.city : "",
      district: typeof body.district === "string" ? body.district : "",
      phone: typeof body.phone === "string" ? body.phone : "",
      supportsNowfree2h: Boolean(body.supportsNowfree2h),
      isActive: body.isActive !== false,
    });
    return sessionResponse(access.template, { ok: true, success: true, message: "Tạo chi nhánh mới thành công.", branch }, 201);
  } catch (error) {
    if (error instanceof RequestBodyLimitError) {
      return sessionResponse(access.template, { ok: false, success: false, code: "INPUT_TOO_LARGE", error: "Dữ liệu quá lớn." }, 413);
    }
    if (error instanceof SyntaxError) {
      return sessionResponse(access.template, { ok: false, success: false, code: "INVALID_JSON", error: "JSON không hợp lệ." }, 400);
    }
    if (error instanceof ErpServiceError) {
      return sessionResponse(access.template, { ok: false, success: false, code: error.code, error: error.message }, error.status);
    }
    return NextResponse.json(
      { ok: false, success: false, code: "ERP_BRANCHES_UNAVAILABLE", error: "Không thể tạo chi nhánh." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}

export async function PATCH(request: NextRequest) {
  if (process.env.NARI_ERP_ADMIN_ENABLED !== "true") {
    return authenticationRequired();
  }

  const [
    { authorizeBusinessRequest },
    { readBoundedRequestBody, RequestBodyLimitError },
    { getPostgresDatabase },
    { sessionResponse },
    { ErpServiceError },
    { updatePostgresAdminBranch },
  ] = await Promise.all([
    import("@/lib/server/business-access"),
    import("@/lib/server/bounded-request-body"),
    import("@/lib/server/postgres-database"),
    import("@/lib/server/supabase-session"),
    import("@/lib/server/postgres-erp-service"),
    import("@/lib/server/postgres-backoffice-service"),
  ]);

  const access = await authorizeBusinessRequest(request, {
    flagEnv: "NARI_ERP_ADMIN_ENABLED",
    permission: "branches:manage",
  });
  if (access.response) return access.response;

  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedRequestBody(request, 32 * 1024));
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return sessionResponse(access.template, { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu không hợp lệ." }, 400);
    }
    const body = parsed as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const branch = await updatePostgresAdminBranch(getPostgresDatabase(), id, {
      name: typeof body.name === "string" ? body.name : undefined,
      address: typeof body.address === "string" ? body.address : undefined,
      city: typeof body.city === "string" ? body.city : undefined,
      district: typeof body.district === "string" ? body.district : undefined,
      phone: typeof body.phone === "string" ? body.phone : undefined,
      supportsNowfree2h: typeof body.supportsNowfree2h === "boolean" ? body.supportsNowfree2h : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
    });
    return sessionResponse(access.template, { ok: true, success: true, message: "Cập nhật chi nhánh thành công.", branch });
  } catch (error) {
    if (error instanceof RequestBodyLimitError) {
      return sessionResponse(access.template, { ok: false, success: false, code: "INPUT_TOO_LARGE", error: "Dữ liệu quá lớn." }, 413);
    }
    if (error instanceof SyntaxError) {
      return sessionResponse(access.template, { ok: false, success: false, code: "INVALID_JSON", error: "JSON không hợp lệ." }, 400);
    }
    if (error instanceof ErpServiceError) {
      return sessionResponse(access.template, { ok: false, success: false, code: error.code, error: error.message }, error.status);
    }
    return NextResponse.json(
      { ok: false, success: false, code: "ERP_BRANCHES_UNAVAILABLE", error: "Không thể cập nhật chi nhánh." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
