import { NextResponse, type NextRequest } from "next/server";
import { readBoundedRequestBody, RequestBodyLimitError } from "@/lib/server/bounded-request-body";
import { getPostgresDatabase } from "@/lib/server/postgres-database";
import {
  addCustomerWishlist,
  listCustomerWishlists,
  LoyaltyServiceError,
  removeCustomerWishlist,
} from "@/lib/server/postgres-loyalty-service";
import { hasTrustedMutationOrigin } from "@/lib/server/supabase-principal";
import {
  createSupabaseSession,
  readSupabaseSessionConfig,
  sessionResponse,
} from "@/lib/server/supabase-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 16 * 1024;

function isAuthDisabledError(error: unknown): boolean {
  return error instanceof Error && error.message === "Local identity is disabled";
}

async function readJsonObject(
  request: NextRequest,
  template: NextResponse,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return {
      ok: false,
      response: sessionResponse(
        template,
        { ok: false, success: false, code: "INVALID_CONTENT_TYPE", error: "Định dạng dữ liệu không hợp lệ." },
        415,
      ),
    };
  }

  let rawBody: string;
  try {
    rawBody = new TextDecoder("utf-8", { fatal: true }).decode(
      await readBoundedRequestBody(request, MAX_BODY_BYTES),
    );
  } catch (error) {
    if (error instanceof RequestBodyLimitError) {
      return {
        ok: false,
        response: sessionResponse(
          template,
          { ok: false, success: false, code: "INPUT_TOO_LARGE", error: "Dữ liệu quá lớn." },
          413,
        ),
      };
    }
    return {
      ok: false,
      response: sessionResponse(
        template,
        { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu không hợp lệ." },
        400,
      ),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return {
      ok: false,
      response: sessionResponse(
        template,
        { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu JSON không hợp lệ." },
        400,
      ),
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      response: sessionResponse(
        template,
        { ok: false, success: false, code: "INVALID_INPUT", error: "Dữ liệu sản phẩm yêu thích không hợp lệ." },
        400,
      ),
    };
  }

  return { ok: true, body: parsed as Record<string, unknown> };
}

export async function GET(request: NextRequest) {
  let session: ReturnType<typeof createSupabaseSession> | undefined;
  const empty = NextResponse.json({});

  if (process.env.NARI_AUTH_ENABLED !== "true") {
    return sessionResponse(
      empty,
      { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xem danh sách yêu thích." },
      401,
    );
  }

  try {
    const config = readSupabaseSessionConfig();
    session = createSupabaseSession(request, config);
    const { data, error } = await session.client.auth.getUser();
    if (error || !data.user?.id) {
      return sessionResponse(
        session.response,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xem danh sách yêu thích." },
        401,
      );
    }

    const items = await listCustomerWishlists(getPostgresDatabase(), data.user.id);
    return sessionResponse(
      session.response,
      { ok: true, success: true, items, slugs: items.map((item) => item.productSlug) },
      200,
    );
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xem danh sách yêu thích." },
        401,
      );
    }
    if (error instanceof LoyaltyServiceError) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: error.code, error: error.message },
        error.status,
      );
    }
    return sessionResponse(
      session?.response ?? empty,
      { ok: false, success: false, code: "WISHLIST_SERVICE_UNAVAILABLE", error: "Không thể tải danh sách yêu thích lúc này." },
      503,
    );
  }
}

export async function POST(request: NextRequest) {
  let session: ReturnType<typeof createSupabaseSession> | undefined;
  const empty = NextResponse.json({});

  if (process.env.NARI_AUTH_ENABLED !== "true") {
    return sessionResponse(
      empty,
      { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để lưu sản phẩm yêu thích." },
      401,
    );
  }

  try {
    const config = readSupabaseSessionConfig();
    if (!hasTrustedMutationOrigin(request, config.origin)) {
      return sessionResponse(
        empty,
        { ok: false, success: false, code: "INVALID_ORIGIN", error: "Yêu cầu không hợp lệ." },
        403,
      );
    }

    session = createSupabaseSession(request, config);
    const { data, error } = await session.client.auth.getUser();
    if (error || !data.user?.id) {
      return sessionResponse(
        session.response,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để lưu sản phẩm yêu thích." },
        401,
      );
    }

    const json = await readJsonObject(request, session.response);
    if (!json.ok) return json.response;

    const rawSlug =
      typeof json.body.productSlug === "string"
        ? json.body.productSlug
        : typeof json.body.slug === "string"
          ? json.body.slug
          : "";

    const item = await addCustomerWishlist(getPostgresDatabase(), data.user.id, rawSlug);
    return sessionResponse(
      session.response,
      { ok: true, success: true, message: "Đã thêm vào danh sách yêu thích.", item },
      201,
    );
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để lưu sản phẩm yêu thích." },
        401,
      );
    }
    if (error instanceof LoyaltyServiceError) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: error.code, error: error.message },
        error.status,
      );
    }
    return sessionResponse(
      session?.response ?? empty,
      { ok: false, success: false, code: "WISHLIST_SERVICE_UNAVAILABLE", error: "Không thể lưu sản phẩm yêu thích lúc này." },
      503,
    );
  }
}

export async function DELETE(request: NextRequest) {
  let session: ReturnType<typeof createSupabaseSession> | undefined;
  const empty = NextResponse.json({});

  if (process.env.NARI_AUTH_ENABLED !== "true") {
    return sessionResponse(
      empty,
      { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xóa sản phẩm yêu thích." },
      401,
    );
  }

  try {
    const config = readSupabaseSessionConfig();
    if (!hasTrustedMutationOrigin(request, config.origin)) {
      return sessionResponse(
        empty,
        { ok: false, success: false, code: "INVALID_ORIGIN", error: "Yêu cầu không hợp lệ." },
        403,
      );
    }

    session = createSupabaseSession(request, config);
    const { data, error } = await session.client.auth.getUser();
    if (error || !data.user?.id) {
      return sessionResponse(
        session.response,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xóa sản phẩm yêu thích." },
        401,
      );
    }

    let slug =
      request.nextUrl.searchParams.get("productSlug")?.trim() ||
      request.nextUrl.searchParams.get("slug")?.trim() ||
      "";
    const hasJsonContentType =
      request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() === "application/json";
    if (!slug || hasJsonContentType) {
      if (hasJsonContentType) {
        const json = await readJsonObject(request, session.response);
        if (!json.ok) return json.response;
        const bodySlug =
          typeof json.body.productSlug === "string"
            ? json.body.productSlug.trim()
            : typeof json.body.slug === "string"
              ? json.body.slug.trim()
              : "";
        if (bodySlug) slug = bodySlug;
      }
    }

    const result = await removeCustomerWishlist(getPostgresDatabase(), data.user.id, slug);
    return sessionResponse(
      session.response,
      { ok: true, success: true, message: "Đã xóa khỏi danh sách yêu thích.", ...result },
      200,
    );
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xóa sản phẩm yêu thích." },
        401,
      );
    }
    if (error instanceof LoyaltyServiceError) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: error.code, error: error.message },
        error.status,
      );
    }
    return sessionResponse(
      session?.response ?? empty,
      { ok: false, success: false, code: "WISHLIST_SERVICE_UNAVAILABLE", error: "Không thể xóa sản phẩm yêu thích lúc này." },
      503,
    );
  }
}
