import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { AuthSessionUser } from "@/lib/auth";
import { createSupabaseSession, readSupabaseSessionConfig, sessionResponse } from "@/lib/server/supabase-session";
import { createIdentityRoleRepository, hasTrustedMutationOrigin, resolveSupabasePrincipal, type IdentityRoleRepository, type VerifiedSupabaseAuth } from "@/lib/server/supabase-principal";
import { getPostgresDatabase, postgresPoolConfig } from "@/lib/server/postgres-database";

/** This capability deliberately does not enable legacy ERP, orders or customer data. */
export function readCatalogAdminConfig() {
  if (process.env.NARI_CATALOG_ADMIN_ENABLED !== "true" || process.env.NARI_CATALOG_BACKEND !== "postgres") throw new Error("CATALOG_ADMIN_DISABLED");
  const config = readSupabaseSessionConfig(); // Retains the production/shared-limiter blocker.
  postgresPoolConfig();
  return config;
}

export async function catalogAdminStatus(auth: VerifiedSupabaseAuth, identities: IdentityRoleRepository): Promise<200 | 401 | 403> {
  const principal = await resolveSupabasePrincipal(auth, identities);
  return !principal ? 401 : principal.role === "admin" ? 200 : 403;
}

export async function authorizeCatalogRequest(request: NextRequest): Promise<{
  template: NextResponse;
  response: NextResponse | null;
  user: AuthSessionUser | null;
}> {
  let template = NextResponse.json({});
  try {
    const config = readCatalogAdminConfig();
    if (!["GET", "HEAD"].includes(request.method) && !hasTrustedMutationOrigin(request, config.origin)) {
      return { template, response: sessionResponse(template, { ok: false, code: "INVALID_ORIGIN", error: "Yêu cầu không hợp lệ." }, 403), user: null };
    }
    const session = createSupabaseSession(request, config);
    template = session.response;
    const principal = await resolveSupabasePrincipal(session.client.auth, createIdentityRoleRepository(getPostgresDatabase()));
    if (!principal) {
      return { template, response: sessionResponse(template, { ok: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập bằng tài khoản được cấp quyền." }, 401), user: null };
    }
    if (principal.role !== "admin") {
      return { template, response: sessionResponse(template, { ok: false, code: "FORBIDDEN", error: "Bạn không có quyền quản lý danh mục." }, 403), user: null };
    }
    return { template, response: null, user: principal };
  } catch {
    return { template, response: sessionResponse(template, { ok: false, code: "CATALOG_ADMIN_UNAVAILABLE", error: "Quản lý danh mục hiện chưa khả dụng." }, 503), user: null };
  }
}
