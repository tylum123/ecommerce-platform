import { NextResponse, type NextRequest } from "next/server";
import { readBoundedRequestBody, RequestBodyLimitError } from "@/lib/server/bounded-request-body";
import { getPostgresDatabase } from "@/lib/server/postgres-database";
import {
  CustomerProfileError,
  ensureCustomerProfile,
} from "@/lib/server/postgres-customer-service";
import {
  computeNextTierProgress,
  listCustomerLoyaltyLedger,
  LOYALTY_REWARD_CATALOG,
  LOYALTY_VND_PER_POINT,
  LoyaltyServiceError,
  redeemLoyaltyPointsForVoucher,
} from "@/lib/server/postgres-loyalty-service";
import { hasTrustedMutationOrigin } from "@/lib/server/supabase-principal";
import {
  createSupabaseSession,
  readSupabaseSessionConfig,
  sessionResponse,
} from "@/lib/server/supabase-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function isAuthDisabledError(error: unknown): boolean {
  return error instanceof Error && error.message === "Local identity is disabled";
}

export async function GET(request: NextRequest) {
  let session: ReturnType<typeof createSupabaseSession> | undefined;
  const empty = NextResponse.json({});

  if (process.env.NARI_AUTH_ENABLED !== "true") {
    return sessionResponse(
      empty,
      { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xem lịch sử điểm thưởng." },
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
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xem lịch sử điểm thưởng." },
        401,
      );
    }

    const rawLimit = request.nextUrl.searchParams.get("limit");
    const parsedLimit = rawLimit ? Number.parseInt(rawLimit, 10) : 50;
    const limit = Number.isFinite(parsedLimit) ? Math.min(100, Math.max(1, parsedLimit)) : 50;

    const fullName =
      data.user.user_metadata && typeof data.user.user_metadata.full_name === "string"
        ? data.user.user_metadata.full_name
        : "";

    const db = getPostgresDatabase();
    const profile = await ensureCustomerProfile(db, {
      userId: data.user.id,
      email: data.user.email || "",
      fullName,
      phone: data.user.phone || "",
    });
    const ledger = await listCustomerLoyaltyLedger(db, data.user.id, limit);
    const { nextTier, pointsToNextTier } = computeNextTierProgress(profile.tier, profile.loyaltyPoints);

    return sessionResponse(
      session.response,
      {
        ok: true,
        success: true,
        loyalty: {
          tier: profile.tier,
          points: profile.loyaltyPoints,
          nextTier,
          pointsToNextTier,
          vndPerPoint: LOYALTY_VND_PER_POINT,
        },
        rewardCatalog: LOYALTY_REWARD_CATALOG,
        ledger,
      },
      200,
    );
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để xem lịch sử điểm thưởng." },
        401,
      );
    }
    if (error instanceof LoyaltyServiceError || error instanceof CustomerProfileError) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: error.code, error: error.message },
        error.status,
      );
    }
    return sessionResponse(
      session?.response ?? empty,
      { ok: false, success: false, code: "LOYALTY_SERVICE_UNAVAILABLE", error: "Không thể tải lịch sử điểm thưởng lúc này." },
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
      { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để đổi điểm thưởng." },
      401,
    );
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
    const config = readSupabaseSessionConfig();
    session = createSupabaseSession(request, config);
    const { data, error } = await session.client.auth.getUser();
    if (error || !data.user?.id) {
      return sessionResponse(
        session.response,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để đổi điểm thưởng." },
        401,
      );
    }

    let rawBytes: Uint8Array<ArrayBuffer>;
    try {
      rawBytes = await readBoundedRequestBody(request, 16 * 1024);
    } catch (bodyErr) {
      if (bodyErr instanceof RequestBodyLimitError) {
        return sessionResponse(
          session.response,
          { ok: false, success: false, code: "REQUEST_BODY_TOO_LARGE", error: "Dữ liệu vượt quá giới hạn." },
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
        { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu không đúng định dạng JSON." },
        400,
      );
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return sessionResponse(
        session.response,
        { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu không hợp lệ." },
        400,
      );
    }

    const body = parsed as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action.trim() : "redeem";
    if (action !== "redeem") {
      return sessionResponse(
        session.response,
        { ok: false, success: false, code: "LOYALTY_ACTION_INVALID", error: "Hành động đổi điểm không hợp lệ." },
        400,
      );
    }

    const rewardId = typeof body.rewardId === "string" ? body.rewardId.trim() : "";
    const idempotencyKey =
      (typeof body.idempotencyKey === "string" && body.idempotencyKey.trim()) ||
      request.headers.get("idempotency-key")?.trim() ||
      undefined;

    const fullName =
      data.user.user_metadata && typeof data.user.user_metadata.full_name === "string"
        ? data.user.user_metadata.full_name
        : "";

    const db = getPostgresDatabase();
    await ensureCustomerProfile(db, {
      userId: data.user.id,
      email: data.user.email || "",
      fullName,
      phone: data.user.phone || "",
    });

    const redeemed = await redeemLoyaltyPointsForVoucher(db, {
      userId: data.user.id,
      rewardId,
      idempotencyKey,
    });

    return sessionResponse(
      session.response,
      {
        ok: true,
        success: true,
        redemption: redeemed,
      },
      redeemed.replayed ? 200 : 201,
    );
  } catch (error) {
    if (isAuthDisabledError(error)) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: "AUTHENTICATION_REQUIRED", error: "Vui lòng đăng nhập để đổi điểm thưởng." },
        401,
      );
    }
    if (error instanceof LoyaltyServiceError || error instanceof CustomerProfileError) {
      return sessionResponse(
        session?.response ?? empty,
        { ok: false, success: false, code: error.code, error: error.message },
        error.status,
      );
    }
    return sessionResponse(
      session?.response ?? empty,
      { ok: false, success: false, code: "LOYALTY_SERVICE_UNAVAILABLE", error: "Chưa thể đổi điểm thưởng lúc này." },
      503,
    );
  }
}
