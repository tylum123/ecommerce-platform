import { NextResponse, type NextRequest } from "next/server";
import { authenticationRequired } from "@/lib/server/access-policy";

export const dynamic = "force-dynamic";

const MAX_REVIEW_BODY_BYTES = 16 * 1024;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

interface RouteContext {
  params: Promise<{
    slug: string;
  }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { slug } = await context.params;
    const decodedSlug = decodeURIComponent(slug || "").trim();

    const [
      { hasPostgresDatabaseConfig, getPostgresDatabase },
      { createEmptyRatingSummary, listProductReviewsAndQa },
    ] = await Promise.all([
      import("@/lib/server/postgres-database"),
      import("@/lib/server/postgres-reviews-service"),
    ]);

    if (!decodedSlug || !hasPostgresDatabaseConfig()) {
      return NextResponse.json(
        {
          ok: true,
          success: true,
          ratingSummary: createEmptyRatingSummary(),
          reviews: [],
          questions: [],
        },
        { status: 200 },
      );
    }

    const result = await listProductReviewsAndQa(getPostgresDatabase(), decodedSlug);
    return NextResponse.json(
      {
        ok: true,
        success: true,
        ratingSummary: result.ratingSummary,
        reviews: result.reviews,
        questions: result.questions,
      },
      { status: 200 },
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        success: false,
        code: "REVIEWS_UNAVAILABLE",
        error: "Không thể tải đánh giá và hỏi đáp sản phẩm lúc này.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { slug } = await context.params;
    const decodedSlug = decodeURIComponent(slug || "").trim();

    const [
      { hasTrustedMutationOrigin },
      { readBoundedRequestBody, RequestBodyLimitError },
      { getPostgresDatabase },
      {
        ReviewServiceError,
        submitProductQuestion,
        submitVerifiedProductReview,
      },
    ] = await Promise.all([
      import("@/lib/server/supabase-principal"),
      import("@/lib/server/bounded-request-body"),
      import("@/lib/server/postgres-database"),
      import("@/lib/server/postgres-reviews-service"),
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
      rawBytes = await readBoundedRequestBody(request, MAX_REVIEW_BODY_BYTES);
    } catch (error) {
      if (error instanceof RequestBodyLimitError) {
        return NextResponse.json(
          {
            ok: false,
            success: false,
            code: "REQUEST_BODY_TOO_LARGE",
            error: "Nội dung gửi lên vượt quá kích thước cho phép.",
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
          error: "Dữ liệu gửi lên không đúng định dạng JSON.",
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
          error: "Dữ liệu gửi lên phải là một đối tượng JSON.",
        },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const body = parsed as Record<string, unknown>;
    const kind = typeof body.kind === "string" ? body.kind.trim().toLowerCase() : "";

    if (kind === "review") {
      if (process.env.NARI_AUTH_ENABLED !== "true") {
        return authenticationRequired();
      }

      const { createSupabaseSession, readSupabaseSessionConfig, sessionResponse } = await import(
        "@/lib/server/supabase-session"
      );

      let session;
      try {
        session = createSupabaseSession(request, readSupabaseSessionConfig());
      } catch {
        return authenticationRequired();
      }

      const { data, error } = await session.client.auth.getUser();
      if (error || !data.user?.id) {
        return sessionResponse(
          session.response,
          {
            ok: false,
            success: false,
            code: "AUTHENTICATION_REQUIRED",
            error: "Vui lòng đăng nhập để gửi đánh giá sản phẩm đã mua.",
          },
          401,
        );
      }

      const fallbackName =
        (typeof data.user.user_metadata?.full_name === "string" &&
          data.user.user_metadata.full_name.trim()) ||
        (typeof data.user.email === "string" && data.user.email.split("@")[0]) ||
        "Khách hàng Nari";
      const authorName =
        typeof body.authorName === "string" && body.authorName.trim()
          ? body.authorName.trim()
          : fallbackName;
      const rating = typeof body.rating === "number" ? body.rating : Number(body.rating);
      const comment = typeof body.comment === "string" ? body.comment : "";

      try {
        const result = await submitVerifiedProductReview(getPostgresDatabase(), {
          slug: decodedSlug,
          userId: data.user.id,
          authorName,
          rating,
          comment,
        });
        return sessionResponse(
          session.response,
          {
            ok: true,
            success: true,
            review: result.review,
            ratingSummary: result.ratingSummary,
          },
          201,
        );
      } catch (err) {
        if (err instanceof ReviewServiceError) {
          return sessionResponse(
            session.response,
            { ok: false, success: false, code: err.code, error: err.message },
            err.status,
          );
        }
        return sessionResponse(
          session.response,
          {
            ok: false,
            success: false,
            code: "REVIEWS_UNAVAILABLE",
            error: "Chưa thể lưu đánh giá sản phẩm lúc này.",
          },
          503,
        );
      }
    }

    if (kind === "question") {
      const authorName = typeof body.authorName === "string" ? body.authorName.trim() : "";
      const questionText = typeof body.question === "string" ? body.question.trim() : "";

      const [{ checkPostgresScopedRateLimit }, { resolveOptionalSupabaseUserId }] = await Promise.all([
        import("@/lib/server/session-input"),
        import("@/lib/server/supabase-session"),
      ]);

      const db = getPostgresDatabase();
      const verifiedUserId =
        process.env.NARI_AUTH_ENABLED === "true" ? await resolveOptionalSupabaseUserId(request) : null;

      const retryAfterSeconds = await checkPostgresScopedRateLimit(db, {
        scope: "product_qa",
        globalKey: "global:product_qa",
        identifier: verifiedUserId || `${decodedSlug}:${authorName.toLowerCase() || "guest"}`,
        maxRequests: 5,
        windowSeconds: 900,
        globalMaxRequests: 60,
        globalWindowSeconds: 60,
      });

      if (retryAfterSeconds > 0) {
        return NextResponse.json(
          {
            ok: false,
            success: false,
            code: "RATE_LIMITED",
            error: "Bạn gửi câu hỏi quá nhanh. Vui lòng thử lại sau ít phút.",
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

      try {
        const question = await submitProductQuestion(db, {
          slug: decodedSlug,
          userId: verifiedUserId,
          authorName,
          question: questionText,
        });
        return NextResponse.json({ ok: true, success: true, question }, { status: 201 });
      } catch (err) {
        if (err instanceof ReviewServiceError) {
          return NextResponse.json(
            { ok: false, success: false, code: err.code, error: err.message },
            { status: err.status, headers: NO_STORE_HEADERS },
          );
        }
        return NextResponse.json(
          {
            ok: false,
            success: false,
            code: "QUESTIONS_UNAVAILABLE",
            error: "Chưa thể gửi câu hỏi sản phẩm lúc này.",
          },
          { status: 503, headers: NO_STORE_HEADERS },
        );
      }
    }

    return NextResponse.json(
      {
        ok: false,
        success: false,
        code: "INVALID_FEEDBACK_KIND",
        error: "Loại phản hồi phải là 'review' hoặc 'question'.",
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        success: false,
        code: "REVIEWS_UNAVAILABLE",
        error: "Dịch vụ đánh giá và hỏi đáp tạm thời không khả dụng.",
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
      { ReviewServiceError, replyAdminReviewOrQuestion },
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
        { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu phải là đối tượng JSON." },
        400,
      );
    }

    const body = parsed as Record<string, unknown>;
    const kind = body.kind === "review" || body.kind === "question" ? body.kind : null;
    if (!kind) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "INVALID_FEEDBACK_KIND", error: "Loại phản hồi không hợp lệ." },
        400,
      );
    }

    const status =
      body.status === "published" || body.status === "hidden" ? body.status : undefined;

    try {
      const updated = await replyAdminReviewOrQuestion(getPostgresDatabase(), {
        kind,
        id: typeof body.id === "string" ? body.id : "",
        reply: typeof body.reply === "string" ? body.reply : "",
        actorName: access.user.fullName || access.user.email || access.user.id,
        status,
      });
      return sessionResponse(access.template, { ok: true, success: true, ...updated }, 200);
    } catch (err) {
      if (err instanceof ReviewServiceError) {
        return sessionResponse(
          access.template,
          { ok: false, success: false, code: err.code, error: err.message },
          err.status,
        );
      }
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "REVIEWS_UNAVAILABLE", error: "Không thể cập nhật phản hồi." },
        503,
      );
    }
  } catch {
    return NextResponse.json(
      { ok: false, success: false, code: "REVIEWS_UNAVAILABLE", error: "Không thể cập nhật phản hồi." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
