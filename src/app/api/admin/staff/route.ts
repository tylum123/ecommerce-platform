import { NextResponse, type NextRequest } from "next/server";
import { authenticationRequired } from "@/lib/server/access-policy";
import type { StaffRole } from "@/lib/erp-types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_STAFF_ROLES = new Set<StaffRole>(["admin", "store_manager", "warehouse_staff", "cs_agent"]);

export async function GET(request: NextRequest) {
  if (process.env.NARI_ERP_ADMIN_ENABLED !== "true") {
    return authenticationRequired();
  }

  const [
    { authorizeBusinessRequest },
    { getPostgresDatabase },
    { sessionResponse },
    { listPostgresAdminStaff },
  ] = await Promise.all([
    import("@/lib/server/business-access"),
    import("@/lib/server/postgres-database"),
    import("@/lib/server/supabase-session"),
    import("@/lib/server/postgres-erp-service"),
  ]);

  const access = await authorizeBusinessRequest(request, {
    flagEnv: "NARI_ERP_ADMIN_ENABLED",
    permission: "staff:read",
  });
  if (access.response) return access.response;

  try {
    const url = new URL(request.url);
    const search = url.searchParams.get("search") || undefined;
    const role = url.searchParams.get("role") || undefined;
    const status = url.searchParams.get("status") || undefined;
    const branchId = url.searchParams.get("branchId") || undefined;
    const scopedBranchId = access.user.role === "admin" ? null : access.user.branchId || "__NONE__";

    const staff = await listPostgresAdminStaff(getPostgresDatabase(), {
      search,
      role,
      status,
      branchId,
      scopedBranchId,
    });

    return sessionResponse(access.template, { ok: true, success: true, staff, total: staff.length });
  } catch {
    return NextResponse.json(
      { ok: false, success: false, code: "ERP_STAFF_UNAVAILABLE", error: "Không thể tải danh sách nhân sự." },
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
    { ErpServiceError, listPostgresAdminStaff },
    { managePostgresAdminStaff },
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
    permission: "staff:manage",
  });
  if (access.response) return access.response;

  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedRequestBody(request, 32 * 1024));
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return sessionResponse(access.template, { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu không hợp lệ." }, 400);
    }

    const body = parsed as Record<string, unknown>;
    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const role = typeof body.role === "string" ? (body.role.trim() as StaffRole) : ("" as StaffRole);
    const branchId = typeof body.branchId === "string" ? body.branchId.trim() : "";
    const tempPassword = typeof body.password === "string" ? body.password : "";
    const note = typeof body.note === "string" ? body.note.trim() : "Cấp quyền nhân sự từ Quản trị ERP";

    if (!fullName || fullName.length > 200) {
      return sessionResponse(access.template, { ok: false, success: false, code: "STAFF_FULLNAME_REQUIRED", error: "Vui lòng nhập họ tên nhân sự." }, 400);
    }
    if (!VALID_STAFF_ROLES.has(role)) {
      return sessionResponse(access.template, { ok: false, success: false, code: "STAFF_ROLE_INVALID", error: "Vai trò nhân sự không hợp lệ." }, 400);
    }
    if (role !== "admin" && !branchId) {
      return sessionResponse(access.template, { ok: false, success: false, code: "STAFF_BRANCH_REQUIRED", error: "Vui lòng chọn chi nhánh công tác cho nhân viên." }, 400);
    }
    if (tempPassword && tempPassword.length < 8) {
      return sessionResponse(access.template, { ok: false, success: false, code: "STAFF_PASSWORD_TOO_SHORT", error: "Mật khẩu tạm phải có tối thiểu 8 ký tự." }, 400);
    }

    let targetUserId = typeof body.userId === "string" ? body.userId.trim() : "";
    let createdAuthUserId: string | null = null;
    let rollbackAdminClient: { auth: { admin: { deleteUser: (id: string) => Promise<unknown> } } } | null = null;
    let inviteSent = false;

    if (!targetUserId) {
      if (!email || !EMAIL_REGEX.test(email)) {
        return sessionResponse(access.template, { ok: false, success: false, code: "STAFF_EMAIL_INVALID", error: "Vui lòng nhập email nhân sự hợp lệ." }, 400);
      }

      const supabaseUrl = process.env.SUPABASE_URL?.trim() || "";
      const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
      if (!supabaseUrl || !serviceRoleKey) {
        return sessionResponse(
          access.template,
          {
            ok: false,
            success: false,
            code: "STAFF_PROVISIONING_UNAVAILABLE",
            error: "Chưa cấu hình SUPABASE_SERVICE_ROLE_KEY để khởi tạo tài khoản nhân sự mới.",
          },
          501,
        );
      }

      const { createClient } = await import("@supabase/supabase-js");
      const adminClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });

      if (tempPassword) {
        const created = await adminClient.auth.admin.createUser({
          email,
          password: tempPassword,
          email_confirm: true,
          user_metadata: { full_name: fullName },
        });
        if (created.error || !created.data.user?.id) {
          return sessionResponse(
            access.template,
            { ok: false, success: false, code: "AUTH_PROVISIONING_FAILED", error: created.error?.message || "Không thể khởi tạo tài khoản Auth cho nhân viên." },
            409,
          );
        }
        targetUserId = created.data.user.id;
      } else {
        const origin = process.env.APP_ORIGIN?.trim() || "https://narihome.io.vn";
        const invited = await adminClient.auth.admin.inviteUserByEmail(email, {
          data: { full_name: fullName },
          redirectTo: `${origin}/auth/callback?next=/khoi-phuc-mat-khau`,
        });
        if (invited.error || !invited.data.user?.id) {
          return sessionResponse(
            access.template,
            { ok: false, success: false, code: "AUTH_INVITE_FAILED", error: invited.error?.message || "Không thể gửi email mời tài khoản nhân viên." },
            409,
          );
        }
        targetUserId = invited.data.user.id;
        inviteSent = true;
      }
      createdAuthUserId = targetUserId;
      rollbackAdminClient = adminClient;
    }

    const db = getPostgresDatabase();
    try {
      await managePostgresAdminStaff(db, {
        actorUserId: access.user.id,
        targetUserId,
        action: "create",
        role,
        fullName,
        branchId: role === "admin" ? null : branchId,
        active: true,
        email,
        phone,
        note,
      });
    } catch (dbErr) {
      if (createdAuthUserId && rollbackAdminClient) {
        await rollbackAdminClient.auth.admin.deleteUser(createdAuthUserId).catch(() => {});
      }
      throw dbErr;
    }

    const allStaff = await listPostgresAdminStaff(db, {});
    const createdStaff = allStaff.find((item) => item.id === targetUserId) ?? null;

    return sessionResponse(
      access.template,
      {
        ok: true,
        success: true,
        message: inviteSent
          ? "Đã tạo nhân sự và gửi email mời kích hoạt tài khoản."
          : "Đã tạo và cấp quyền tài khoản nhân sự thành công.",
        inviteSent,
        staff: createdStaff,
      },
      201,
    );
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
      { ok: false, success: false, code: "ERP_STAFF_UNAVAILABLE", error: "Không thể cấp quyền nhân sự." },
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
    { ErpServiceError, listPostgresAdminStaff },
    { managePostgresAdminStaff },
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
    permission: "staff:manage",
  });
  if (access.response) return access.response;

  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedRequestBody(request, 32 * 1024));
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return sessionResponse(access.template, { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu không hợp lệ." }, 400);
    }

    const body = parsed as Record<string, unknown>;
    const targetUserId = typeof body.id === "string" ? body.id.trim() : typeof body.userId === "string" ? body.userId.trim() : "";
    if (!targetUserId) {
      return sessionResponse(access.template, { ok: false, success: false, code: "STAFF_USER_ID_REQUIRED", error: "Thiếu ID nhân sự cần cập nhật." }, 400);
    }

    const role = typeof body.role === "string" && body.role.trim() ? (body.role.trim() as StaffRole) : undefined;
    const fullName = typeof body.fullName === "string" && body.fullName.trim() ? body.fullName.trim() : undefined;
    const branchId = typeof body.branchId === "string" ? body.branchId.trim() : undefined;
    const phone = typeof body.phone === "string" ? body.phone.trim() : undefined;
    const note = typeof body.note === "string" ? body.note.trim() : "";

    let action: "update" | "deactivate" | "reactivate" = "update";
    let active: boolean | undefined = typeof body.active === "boolean" ? body.active : undefined;
    if (body.status === "inactive" || active === false) {
      action = "deactivate";
      active = false;
    } else if (body.status === "active" || active === true) {
      action = body.status === "active" && !role && !fullName && branchId === undefined ? "reactivate" : "update";
      active = true;
    }

    const db = getPostgresDatabase();
    const managed = await managePostgresAdminStaff(db, {
      actorUserId: access.user.id,
      targetUserId,
      action,
      role,
      fullName,
      branchId,
      active,
      phone,
      note,
    });

    // Synchronize auth-level ban when deactivating/reactivating staff if service role is configured.
    if (action === "deactivate" || action === "reactivate") {
      const supabaseUrl = process.env.SUPABASE_URL?.trim() || "";
      const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
      if (supabaseUrl && serviceRoleKey) {
        const { createClient } = await import("@supabase/supabase-js");
        const adminClient = createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });
        await adminClient.auth.admin
          .updateUserById(targetUserId, {
            ban_duration: action === "deactivate" ? "876000h" : "none",
          })
          .catch(() => {});
      }
    }

    const allStaff = await listPostgresAdminStaff(db, {});
    const updatedStaff = allStaff.find((item) => item.id === managed.userId) ?? null;

    return sessionResponse(access.template, {
      ok: true,
      success: true,
      message:
        action === "deactivate"
          ? "Đã khóa tài khoản nhân sự và thu hồi quyền truy cập."
          : action === "reactivate"
            ? "Đã kích hoạt lại tài khoản nhân sự."
            : "Đã cập nhật hồ sơ nhân sự thành công.",
      staff: updatedStaff,
    });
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
      { ok: false, success: false, code: "ERP_STAFF_UNAVAILABLE", error: "Không thể cập nhật nhân sự." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
