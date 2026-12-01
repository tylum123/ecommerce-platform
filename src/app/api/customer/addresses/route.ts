import { NextResponse, type NextRequest } from "next/server";
import { readBoundedRequestBody, RequestBodyLimitError } from "@/lib/server/bounded-request-body";
import { getPostgresDatabase } from "@/lib/server/postgres-database";
import {
  createCustomerAddress,
  deleteCustomerAddress,
  listCustomerAddresses,
  LoyaltyServiceError,
  updateCustomerAddress,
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
        { ok: false, success: false, code: "INVALID_INPUT", error: "Dữ liệu địa chỉ không hợp lệ." },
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
      { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để quản lý sổ địa chỉ." },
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
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xem sổ địa chỉ." },
        401,
      );
    }

    const addresses = await listCustomerAddresses(getPostgresDatabase(), data.user.id);
    return sessionResponse(session.response, { ok: true, success: true, addresses }, 200);
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xem sổ địa chỉ." },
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
      { ok: false, success: false, code: "ADDRESS_SERVICE_UNAVAILABLE", error: "Không thể tải sổ địa chỉ lúc này." },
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
      { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để thêm địa chỉ." },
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
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để thêm địa chỉ." },
        401,
      );
    }

    const json = await readJsonObject(request, session.response);
    if (!json.ok) return json.response;

    const { body } = json;
    const address = await createCustomerAddress(getPostgresDatabase(), data.user.id, {
      label: typeof body.label === "string" ? body.label : undefined,
      recipientName: typeof body.recipientName === "string" ? body.recipientName : "",
      recipientPhone: typeof body.recipientPhone === "string" ? body.recipientPhone : "",
      province: typeof body.province === "string" ? body.province : undefined,
      district: typeof body.district === "string" ? body.district : undefined,
      ward: typeof body.ward === "string" ? body.ward : undefined,
      streetAddress: typeof body.streetAddress === "string" ? body.streetAddress : "",
      isDefault: typeof body.isDefault === "boolean" ? body.isDefault : undefined,
    });

    return sessionResponse(
      session.response,
      { ok: true, success: true, message: "Đã thêm địa chỉ giao hàng thành công.", address },
      201,
    );
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để thêm địa chỉ." },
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
      { ok: false, success: false, code: "ADDRESS_SERVICE_UNAVAILABLE", error: "Không thể lưu địa chỉ giao hàng lúc này." },
      503,
    );
  }
}

export async function PATCH(request: NextRequest) {
  let session: ReturnType<typeof createSupabaseSession> | undefined;
  const empty = NextResponse.json({});

  if (process.env.NARI_AUTH_ENABLED !== "true") {
    return sessionResponse(
      empty,
      { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để cập nhật địa chỉ." },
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
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để cập nhật địa chỉ." },
        401,
      );
    }

    const json = await readJsonObject(request, session.response);
    if (!json.ok) return json.response;

    const { body } = json;
    const addressId = typeof body.id === "string" ? body.id.trim() : "";
    if (!addressId) {
      return sessionResponse(
        session.response,
        { ok: false, success: false, code: "ADDRESS_ID_REQUIRED", error: "Thiếu mã địa chỉ cần cập nhật." },
        400,
      );
    }

    const address = await updateCustomerAddress(getPostgresDatabase(), data.user.id, addressId, {
      label: typeof body.label === "string" ? body.label : undefined,
      recipientName: typeof body.recipientName === "string" ? body.recipientName : undefined,
      recipientPhone: typeof body.recipientPhone === "string" ? body.recipientPhone : undefined,
      province: typeof body.province === "string" ? body.province : undefined,
      district: typeof body.district === "string" ? body.district : undefined,
      ward: typeof body.ward === "string" ? body.ward : undefined,
      streetAddress: typeof body.streetAddress === "string" ? body.streetAddress : undefined,
      isDefault: typeof body.isDefault === "boolean" ? body.isDefault : undefined,
    });

    return sessionResponse(
      session.response,
      { ok: true, success: true, message: "Đã cập nhật địa chỉ giao hàng.", address },
      200,
    );
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để cập nhật địa chỉ." },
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
      { ok: false, success: false, code: "ADDRESS_SERVICE_UNAVAILABLE", error: "Không thể cập nhật địa chỉ giao hàng lúc này." },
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
      { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xóa địa chỉ." },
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
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xóa địa chỉ." },
        401,
      );
    }

    let addressId = request.nextUrl.searchParams.get("id")?.trim() || "";
    const hasJsonContentType =
      request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() === "application/json";
    if (!addressId || hasJsonContentType) {
      if (hasJsonContentType) {
        const json = await readJsonObject(request, session.response);
        if (!json.ok) return json.response;
        if (typeof json.body.id === "string" && json.body.id.trim()) {
          addressId = json.body.id.trim();
        }
      }
    }

    if (!addressId) {
      return sessionResponse(
        session.response,
        { ok: false, success: false, code: "ADDRESS_ID_REQUIRED", error: "Thiếu mã địa chỉ cần xóa." },
        400,
      );
    }

    const result = await deleteCustomerAddress(getPostgresDatabase(), data.user.id, addressId);
    return sessionResponse(
      session.response,
      { ok: true, success: true, message: "Đã xóa địa chỉ giao hàng.", ...result },
      200,
    );
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xóa địa chỉ." },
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
      { ok: false, success: false, code: "ADDRESS_SERVICE_UNAVAILABLE", error: "Không thể xóa địa chỉ giao hàng lúc này." },
      503,
    );
  }
}
