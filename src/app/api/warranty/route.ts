import { NextResponse, type NextRequest } from "next/server";
import { authenticationRequired, serviceUnavailable } from "@/lib/server/access-policy";
import type { WarrantyClaimStatus, WarrantyClaimType } from "@/lib/server/postgres-warranty-service";

export const dynamic = "force-dynamic";

const MAX_WARRANTY_BODY_BYTES = 32 * 1024;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

export async function GET(request: NextRequest) {
  if (process.env.NARI_ORDERS_ENABLED !== "true") {
    return authenticationRequired();
  }

  const url = new URL(request.url);
  const phone = url.searchParams.get("phone")?.trim() || "";
  const code = url.searchParams.get("code")?.trim() || "";
  const claimCode = url.searchParams.get("claimCode")?.trim() || "";
  const orderCode = url.searchParams.get("orderCode")?.trim() || "";

  // Customer/public lookup path requires phone + (code | claimCode | orderCode).
  if (phone && (code || claimCode || orderCode)) {
    try {
      const [{ getPostgresDatabase }, { WarrantyServiceError, lookupWarrantyClaims }] = await Promise.all([
        import("@/lib/server/postgres-database"),
        import("@/lib/server/postgres-warranty-service"),
      ]);

      try {
        const claims = await lookupWarrantyClaims(getPostgresDatabase(), {
          phone,
          claimCode: claimCode || code || undefined,
          orderCode: orderCode || code || undefined,
        });
        return NextResponse.json(
          { ok: true, success: true, claims, total: claims.length },
          { status: 200, headers: NO_STORE_HEADERS },
        );
      } catch (error) {
        if (error instanceof WarrantyServiceError) {
          return NextResponse.json(
            { ok: false, success: false, code: error.code, error: error.message },
            { status: error.status, headers: NO_STORE_HEADERS },
          );
        }
        return NextResponse.json(
          {
            ok: false,
            success: false,
            code: "WARRANTY_SERVICE_UNAVAILABLE",
            error: "Dịch vụ tra cứu bảo hành tạm thời không khả dụng.",
          },
          { status: 503, headers: NO_STORE_HEADERS },
        );
      }
    } catch {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          code: "WARRANTY_SERVICE_UNAVAILABLE",
          error: "Dịch vụ tra cứu bảo hành tạm thời không khả dụng.",
        },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }
  }

  // Staff/Admin RMA queue requires explicit back-office flag and warranty:manage permission.
  if (process.env.NARI_ERP_ADMIN_ENABLED !== "true") {
    return authenticationRequired();
  }

  try {
    const [
      { authorizeBusinessRequest },
      { getPostgresDatabase },
      { sessionResponse },
      { WarrantyServiceError, listAdminWarrantyClaims },
    ] = await Promise.all([
      import("@/lib/server/business-access"),
      import("@/lib/server/postgres-database"),
      import("@/lib/server/supabase-session"),
      import("@/lib/server/postgres-warranty-service"),
    ]);

    const access = await authorizeBusinessRequest(request, {
      flagEnv: "NARI_ERP_ADMIN_ENABLED",
      permission: "warranty:manage",
    });
    if (access.response) {
      // Fail closed with 401 when neither valid lookup params nor an active auth boundary exist.
      if (access.response.status === 503) {
        return authenticationRequired();
      }
      return access.response;
    }

    const status = url.searchParams.get("status")?.trim() || undefined;
    const search = url.searchParams.get("search")?.trim() || undefined;

    try {
      const claims = await listAdminWarrantyClaims(getPostgresDatabase(), { status, search });
      return sessionResponse(access.template, { ok: true, success: true, claims, total: claims.length });
    } catch (error) {
      if (error instanceof WarrantyServiceError) {
        return sessionResponse(
          access.template,
          { ok: false, success: false, code: error.code, error: error.message },
          error.status,
        );
      }
      return sessionResponse(
        access.template,
        {
          ok: false,
          success: false,
          code: "WARRANTY_SERVICE_UNAVAILABLE",
          error: "Không thể tải danh sách yêu cầu bảo hành/đổi trả.",
        },
        503,
      );
    }
  } catch {
    return authenticationRequired();
  }
}

export async function POST(request: NextRequest) {
  if (process.env.NARI_ORDERS_ENABLED !== "true") {
    return serviceUnavailable();
  }

  try {
    const [
      { hasTrustedMutationOrigin },
      { readBoundedRequestBody, RequestBodyLimitError },
      { checkPostgresScopedRateLimit },
      { getPostgresDatabase },
      { WarrantyServiceError, createWarrantyClaim },
    ] = await Promise.all([
      import("@/lib/server/supabase-principal"),
      import("@/lib/server/bounded-request-body"),
      import("@/lib/server/session-input"),
      import("@/lib/server/postgres-database"),
      import("@/lib/server/postgres-warranty-service"),
    ]);

    const appOrigin = process.env.APP_ORIGIN?.trim() || "";
    if (!appOrigin || !hasTrustedMutationOrigin(request, appOrigin)) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          code: "FORBIDDEN_ORIGIN",
          error: "Yêu cầu không hợp lệ (Origin không được phép).",
        },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    let rawBytes: Uint8Array<ArrayBuffer>;
    try {
      rawBytes = await readBoundedRequestBody(request, MAX_WARRANTY_BODY_BYTES);
    } catch (error) {
      if (error instanceof RequestBodyLimitError) {
        return NextResponse.json(
          {
            ok: false,
            success: false,
            code: "REQUEST_BODY_TOO_LARGE",
            error: "Dữ liệu yêu cầu vượt quá kích thước cho phép.",
          },
          { status: 413, headers: NO_STORE_HEADERS },
        );
      }
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBytes));
    } catch {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          code: "INVALID_JSON",
          error: "Dữ liệu yêu cầu không đúng định dạng JSON.",
        },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          code: "INVALID_JSON",
          error: "Dữ liệu yêu cầu phải là một đối tượng JSON.",
        },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const body = parsed as Record<string, unknown>;
    const orderCode = typeof body.orderCode === "string" ? body.orderCode.trim() : "";
    const phone =
      typeof body.phone === "string"
        ? body.phone.trim()
        : typeof body.customerPhone === "string"
          ? body.customerPhone.trim()
          : "";
    const productSku = typeof body.productSku === "string" ? body.productSku.trim() : "";
    const claimType = (
      typeof body.claimType === "string" ? body.claimType.trim() : ""
    ) as WarrantyClaimType;
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const serialNumber = typeof body.serialNumber === "string" ? body.serialNumber.trim() : "";

    const db = getPostgresDatabase();
    const retryAfterSeconds = await checkPostgresScopedRateLimit(db, {
      scope: "warranty_create",
      globalKey: "global:warranty_create",
      identifier: phone || orderCode || "anonymous",
      maxRequests: 5,
      windowSeconds: 900,
      globalMaxRequests: 30,
      globalWindowSeconds: 60,
    });

    if (retryAfterSeconds > 0) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          code: "RATE_LIMITED",
          error: "Bạn đã gửi quá nhiều yêu cầu bảo hành. Vui lòng thử lại sau ít phút.",
        },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            "Retry-After": String(retryAfterSeconds),
          },
        },
      );
    }

    let verifiedUserId: string | null = null;
    if (process.env.NARI_AUTH_ENABLED === "true") {
      try {
        const { resolveOptionalSupabaseUserId } = await import("@/lib/server/supabase-session");
        verifiedUserId = await resolveOptionalSupabaseUserId(request);
      } catch {
        verifiedUserId = null;
      }
    }

    try {
      const claim = await createWarrantyClaim(db, {
        orderCode,
        phone,
        productSku,
        claimType,
        reason,
        serialNumber,
        userId: verifiedUserId,
      });

      import("@/lib/server/notification-service")
        .then(async ({ resolveCustomerNotificationEmail, sendOrderLifecycleNotification }) => {
          const recipientEmail = await resolveCustomerNotificationEmail(db, {
            userId: verifiedUserId,
            orderId: claim.orderId,
          });
          if (!recipientEmail) return;
          await sendOrderLifecycleNotification({
            type: "warranty_submitted",
            recipientEmail,
            recipientName: claim.customerName,
            orderCode: claim.orderCode,
            claimCode: claim.claimCode,
            statusLabel: "Đã tiếp nhận yêu cầu",
            note: claim.reason,
          });
        })
        .catch(() => {});

      return NextResponse.json(
        { ok: true, success: true, claimCode: claim.claimCode, claim },
        { status: 201, headers: NO_STORE_HEADERS },
      );
    } catch (error) {
      if (error instanceof WarrantyServiceError) {
        return NextResponse.json(
          { ok: false, success: false, code: error.code, error: error.message },
          { status: error.status, headers: NO_STORE_HEADERS },
        );
      }
      return NextResponse.json(
        {
          ok: false,
          success: false,
          code: "WARRANTY_SERVICE_UNAVAILABLE",
          error: "Chưa thể tiếp nhận yêu cầu bảo hành lúc này.",
        },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }
  } catch {
    return NextResponse.json(
      {
        ok: false,
        success: false,
        code: "WARRANTY_SERVICE_UNAVAILABLE",
        error: "Dịch vụ bảo hành tạm thời không khả dụng.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}

export async function PATCH(request: NextRequest) {
  if (process.env.NARI_ERP_ADMIN_ENABLED !== "true") {
    return authenticationRequired();
  }

  try {
    const [
      { authorizeBusinessRequest },
      { readBoundedRequestBody, RequestBodyLimitError },
      { getPostgresDatabase },
      { sessionResponse },
      { WarrantyServiceError, updateAdminWarrantyClaim },
    ] = await Promise.all([
      import("@/lib/server/business-access"),
      import("@/lib/server/bounded-request-body"),
      import("@/lib/server/postgres-database"),
      import("@/lib/server/supabase-session"),
      import("@/lib/server/postgres-warranty-service"),
    ]);

    const access = await authorizeBusinessRequest(request, {
      flagEnv: "NARI_ERP_ADMIN_ENABLED",
      permission: "warranty:manage",
    });
    if (access.response) return access.response;

    let rawBytes: Uint8Array<ArrayBuffer>;
    try {
      rawBytes = await readBoundedRequestBody(request, MAX_WARRANTY_BODY_BYTES);
    } catch (error) {
      if (error instanceof RequestBodyLimitError) {
        return sessionResponse(
          access.template,
          { ok: false, success: false, code: "REQUEST_BODY_TOO_LARGE", error: "Dữ liệu vượt quá giới hạn." },
          413,
        );
      }
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBytes));
    } catch {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu không đúng định dạng JSON." },
        400,
      );
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu phải là một đối tượng JSON." },
        400,
      );
    }

    const body = parsed as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const status = (typeof body.status === "string" ? body.status.trim() : "") as WarrantyClaimStatus;
    const resolutionNote = typeof body.resolutionNote === "string" ? body.resolutionNote : "";

    try {
      const db = getPostgresDatabase();
      const claim = await updateAdminWarrantyClaim(db, {
        id,
        status,
        resolutionNote,
        actorId: access.user.id,
      });

      import("@/lib/server/notification-service")
        .then(async ({ resolveCustomerNotificationEmail, sendOrderLifecycleNotification }) => {
          const recipientEmail = await resolveCustomerNotificationEmail(db, {
            userId: claim.userId,
            orderId: claim.orderId,
          });
          if (!recipientEmail) return;
          await sendOrderLifecycleNotification({
            type: "warranty_updated",
            recipientEmail,
            recipientName: claim.customerName,
            orderCode: claim.orderCode,
            claimCode: claim.claimCode,
            statusLabel: claim.status,
            note: claim.resolutionNote || undefined,
          });
        })
        .catch(() => {});

      return sessionResponse(access.template, { ok: true, success: true, claim }, 200);
    } catch (error) {
      if (error instanceof WarrantyServiceError) {
        return sessionResponse(
          access.template,
          { ok: false, success: false, code: error.code, error: error.message },
          error.status,
        );
      }
      return sessionResponse(
        access.template,
        {
          ok: false,
          success: false,
          code: "WARRANTY_SERVICE_UNAVAILABLE",
          error: "Không thể cập nhật trạng thái bảo hành.",
        },
        503,
      );
    }
  } catch {
    return NextResponse.json(
      {
        ok: false,
        success: false,
        code: "WARRANTY_SERVICE_UNAVAILABLE",
        error: "Dịch vụ cập nhật bảo hành tạm thời không khả dụng.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
