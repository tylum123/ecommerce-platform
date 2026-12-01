import { NextResponse, type NextRequest } from "next/server";
import { readBoundedRequestBody, RequestBodyLimitError } from "@/lib/server/bounded-request-body";
import { getPostgresDatabase } from "@/lib/server/postgres-database";
import {
  getCustomerSyncedCart,
  LoyaltyServiceError,
  replaceCustomerSyncedCart,
  type CustomerSyncedCartInputItem,
} from "@/lib/server/postgres-loyalty-service";
import { hasTrustedMutationOrigin } from "@/lib/server/supabase-principal";
import {
  createSupabaseSession,
  readSupabaseSessionConfig,
  sessionResponse,
} from "@/lib/server/supabase-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_CART_BODY_BYTES = 32 * 1024;

function isAuthDisabledError(error: unknown): boolean {
  return error instanceof Error && error.message === "Local identity is disabled";
}

function unauthenticatedResponse(template: NextResponse): NextResponse {
  return sessionResponse(
    template,
    {
      ok: false,
      success: false,
      code: "AUTHENTICATION_REQUIRED",
      error: "Vui lòng đăng nhập để đồng bộ giỏ hàng.",
    },
    401,
  );
}

export async function GET(request: NextRequest) {
  let session: ReturnType<typeof createSupabaseSession> | undefined;
  const empty = NextResponse.json({});

  if (process.env.NARI_AUTH_ENABLED !== "true") {
    return unauthenticatedResponse(empty);
  }

  try {
    session = createSupabaseSession(request, readSupabaseSessionConfig());
    const { data, error } = await session.client.auth.getUser();
    if (error || !data.user?.id) {
      return unauthenticatedResponse(session.response);
    }

    const items = await getCustomerSyncedCart(getPostgresDatabase(), data.user.id);
    return sessionResponse(
      session.response,
      { ok: true, success: true, items, totalItems: items.reduce((sum, item) => sum + item.quantity, 0) },
      200,
    );
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return unauthenticatedResponse(session?.response ?? empty);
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
      { ok: false, success: false, code: "CART_SYNC_UNAVAILABLE", error: "Không thể tải giỏ hàng đã đồng bộ." },
      503,
    );
  }
}

export async function PUT(request: NextRequest) {
  let session: ReturnType<typeof createSupabaseSession> | undefined;
  const empty = NextResponse.json({});

  if (process.env.NARI_AUTH_ENABLED !== "true") {
    return unauthenticatedResponse(empty);
  }

  const appOrigin = process.env.APP_ORIGIN?.trim() || "";
  if (!appOrigin || !hasTrustedMutationOrigin(request, appOrigin)) {
    return sessionResponse(
      empty,
      { ok: false, success: false, code: "FORBIDDEN_ORIGIN", error: "Yêu cầu không hợp lệ (Origin không được phép)." },
      403,
    );
  }

  try {
    session = createSupabaseSession(request, readSupabaseSessionConfig());
    const { data, error } = await session.client.auth.getUser();
    if (error || !data.user?.id) {
      return unauthenticatedResponse(session.response);
    }

    let rawBytes: Uint8Array<ArrayBuffer>;
    try {
      rawBytes = await readBoundedRequestBody(request, MAX_CART_BODY_BYTES);
    } catch (bodyErr) {
      if (bodyErr instanceof RequestBodyLimitError) {
        return sessionResponse(
          session.response,
          { ok: false, success: false, code: "REQUEST_BODY_TOO_LARGE", error: "Dữ liệu giỏ hàng vượt quá giới hạn." },
          413,
        );
      }
      throw bodyErr;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBytes));
    } catch {
      return sessionResponse(
        session.response,
        { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu giỏ hàng không đúng định dạng JSON." },
        400,
      );
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return sessionResponse(
        session.response,
        { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu giỏ hàng phải là một đối tượng JSON." },
        400,
      );
    }

    const body = parsed as Record<string, unknown>;
    const rawItems = Array.isArray(body.items) ? body.items : null;
    if (!rawItems) {
      return sessionResponse(
        session.response,
        { ok: false, success: false, code: "CART_ITEMS_INVALID", error: "Danh sách sản phẩm không hợp lệ." },
        400,
      );
    }

    const mode = body.mode === "merge" ? "merge" : "replace";
    const incoming: CustomerSyncedCartInputItem[] = rawItems.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return { productSlug: "", quantity: 0 };
      }
      const rec = entry as Record<string, unknown>;
      return {
        productSlug: typeof rec.productSlug === "string" ? rec.productSlug : undefined,
        slug: typeof rec.slug === "string" ? rec.slug : undefined,
        quantity: typeof rec.quantity === "number" ? rec.quantity : Number(rec.quantity),
      };
    });

    const db = getPostgresDatabase();
    let finalInput: CustomerSyncedCartInputItem[] = incoming;
    if (mode === "merge") {
      const serverItems = await getCustomerSyncedCart(db, data.user.id);
      const merged = new Map<string, number>();
      for (const existing of serverItems) {
        merged.set(existing.productSlug, existing.quantity);
      }
      for (const item of incoming) {
        const slug = (item.productSlug || item.slug || "").trim();
        if (!slug || !Number.isInteger(item.quantity) || item.quantity < 1) {
          throw new LoyaltyServiceError("CART_ITEM_INVALID", 400, "Sản phẩm trong giỏ hàng không hợp lệ.");
        }
        const currentQty = merged.get(slug) ?? 0;
        merged.set(slug, Math.min(99, Math.max(currentQty, item.quantity)));
      }
      finalInput = [...merged.entries()].map(([productSlug, quantity]) => ({ productSlug, quantity }));
    }

    const saved = await replaceCustomerSyncedCart(db, data.user.id, finalInput);
    return sessionResponse(
      session.response,
      {
        ok: true,
        success: true,
        items: saved,
        totalItems: saved.reduce((sum, item) => sum + item.quantity, 0),
      },
      200,
    );
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return unauthenticatedResponse(session?.response ?? empty);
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
      { ok: false, success: false, code: "CART_SYNC_UNAVAILABLE", error: "Không thể đồng bộ giỏ hàng lúc này." },
      503,
    );
  }
}

export async function DELETE(request: NextRequest) {
  let session: ReturnType<typeof createSupabaseSession> | undefined;
  const empty = NextResponse.json({});

  if (process.env.NARI_AUTH_ENABLED !== "true") {
    return unauthenticatedResponse(empty);
  }

  const appOrigin = process.env.APP_ORIGIN?.trim() || "";
  if (!appOrigin || !hasTrustedMutationOrigin(request, appOrigin)) {
    return sessionResponse(
      empty,
      { ok: false, success: false, code: "FORBIDDEN_ORIGIN", error: "Yêu cầu không hợp lệ (Origin không được phép)." },
      403,
    );
  }

  try {
    session = createSupabaseSession(request, readSupabaseSessionConfig());
    const { data, error } = await session.client.auth.getUser();
    if (error || !data.user?.id) {
      return unauthenticatedResponse(session.response);
    }

    await replaceCustomerSyncedCart(getPostgresDatabase(), data.user.id, []);
    return sessionResponse(session.response, { ok: true, success: true, items: [], totalItems: 0 }, 200);
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return unauthenticatedResponse(session?.response ?? empty);
    }
    return sessionResponse(
      session?.response ?? empty,
      { ok: false, success: false, code: "CART_SYNC_UNAVAILABLE", error: "Không thể xóa giỏ hàng đã đồng bộ." },
      503,
    );
  }
}
