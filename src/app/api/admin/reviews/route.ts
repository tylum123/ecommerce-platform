import { NextResponse, type NextRequest } from "next/server";
import { authenticationRequired } from "@/lib/server/access-policy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_REVIEW_BODY_BYTES = 16 * 1024;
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
      { listAdminProductFeedback, ReviewServiceError },
    ] = await Promise.all([
      import("@/lib/server/business-access"),
      import("@/lib/server/postgres-database"),
      import("@/lib/server/supabase-session"),
      import("@/lib/server/postgres-reviews-service"),
    ]);

    const access = await authorizeBusinessRequest(request, {
      flagEnv: "NARI_ERP_ADMIN_ENABLED",
      permission: "orders:support",
    });
    if (access.response) return access.response;

    const url = new URL(request.url);
    const kindRaw = url.searchParams.get("kind")?.trim() || "all";
    const statusRaw = url.searchParams.get("status")?.trim() || "all";
    const unansweredOnly = url.searchParams.get("unanswered") === "true";
    const search = url.searchParams.get("search")?.trim() || "";
    const limitParam = url.searchParams.get("limit");
    const limit = limitParam ? Number.parseInt(limitParam, 10) : 100;

    const kind = kindRaw === "review" || kindRaw === "question" ? kindRaw : "all";
    const status = statusRaw === "published" || statusRaw === "hidden" ? statusRaw : "all";

    try {
      const result = await listAdminProductFeedback(getPostgresDatabase(), {
        kind,
        status,
        unansweredOnly,
        search,
        limit: Number.isFinite(limit) ? limit : 100,
      });
      return sessionResponse(access.template, { ok: true, success: true, ...result }, 200);
    } catch (error) {
      if (error instanceof ReviewServiceError) {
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
          code: "ADMIN_REVIEWS_UNAVAILABLE",
          error: "Không thể tải hàng đợi đánh giá và hỏi đáp lúc này.",
        },
        503,
      );
    }
  } catch {
    return NextResponse.json(
      { ok: false, success: false, code: "ADMIN_REVIEWS_UNAVAILABLE", error: "Dịch vụ kiểm duyệt phản hồi tạm thời không khả dụng." },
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
      { replyAdminReviewOrQuestion, ReviewServiceError },
    ] = await Promise.all([
      import("@/lib/server/business-access"),
      import("@/lib/server/bounded-request-body"),
      import("@/lib/server/postgres-database"),
      import("@/lib/server/supabase-session"),
      import("@/lib/server/postgres-reviews-service"),
    ]);

    const access = await authorizeBusinessRequest(request, {
      flagEnv: "NARI_ERP_ADMIN_ENABLED",
      permission: "orders:support",
    });
    if (access.response) return access.response;

    let rawBytes: Uint8Array<ArrayBuffer>;
    try {
      rawBytes = await readBoundedRequestBody(request, MAX_REVIEW_BODY_BYTES);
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
    const kind = body.kind === "review" || body.kind === "question" ? body.kind : null;
    if (!kind) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "INVALID_FEEDBACK_KIND", error: "Loại phản hồi phải là 'review' hoặc 'question'." },
        400,
      );
    }

    const status = body.status === "published" || body.status === "hidden" ? body.status : undefined;

    try {
      const updated = await replyAdminReviewOrQuestion(getPostgresDatabase(), {
        kind,
        id: typeof body.id === "string" ? body.id : "",
        reply: typeof body.reply === "string" ? body.reply : "",
        actorName: access.user.fullName || access.user.email || access.user.id,
        status,
      });
      return sessionResponse(access.template, { ok: true, success: true, ...updated }, 200);
    } catch (error) {
      if (error instanceof ReviewServiceError) {
        return sessionResponse(
          access.template,
          { ok: false, success: false, code: error.code, error: error.message },
          error.status,
        );
      }
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "ADMIN_REVIEWS_UNAVAILABLE", error: "Không thể cập nhật phản hồi." },
        503,
      );
    }
  } catch {
    return NextResponse.json(
      { ok: false, success: false, code: "ADMIN_REVIEWS_UNAVAILABLE", error: "Không thể cập nhật phản hồi." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
