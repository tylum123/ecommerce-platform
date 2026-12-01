import { NextResponse, type NextRequest } from "next/server";
import { getPostgresDatabase } from "@/lib/server/postgres-database";
import {
  CustomerProfileError,
  ensureCustomerProfile,
} from "@/lib/server/postgres-customer-service";
import {
  computeNextTierProgress,
  listCustomerLoyaltyLedger,
  LOYALTY_VND_PER_POINT,
  LoyaltyServiceError,
} from "@/lib/server/postgres-loyalty-service";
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
