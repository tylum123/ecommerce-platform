import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_VOUCHER_QUOTE_BODY_BYTES = 16 * 1024;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

function statusForVoucherError(code: string | null): number {
  switch (code) {
    case "VOUCHER_NOT_FOUND":
      return 404;
    case "VOUCHER_EXHAUSTED":
    case "VOUCHER_PER_USER_LIMIT_REACHED":
      return 409;
    case "PROMOTIONS_SCHEMA_MISSING":
      return 501;
    default:
      return 400;
  }
}

export async function GET() {
  try {
    const [{ getPostgresDatabase }, { listPublicActiveVouchers, listActiveFlashSales }] =
      await Promise.all([
        import("@/lib/server/postgres-database"),
        import("@/lib/server/postgres-promotion-service"),
      ]);

    let db;
    try {
      db = getPostgresDatabase();
    } catch {
      return NextResponse.json(
        { ok: true, vouchers: [], flashSales: [] },
        { status: 200, headers: { "Cache-Control": "public, max-age=15, s-maxage=30, stale-while-revalidate=120" } },
      );
    }

    const [vouchers, flashSales] = await Promise.all([
      listPublicActiveVouchers(db),
      listActiveFlashSales(db),
    ]);

    return NextResponse.json(
      { ok: true, vouchers, flashSales },
      { status: 200, headers: { "Cache-Control": "public, max-age=15, s-maxage=30, stale-while-revalidate=120" } },
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "VOUCHER_SERVICE_UNAVAILABLE",
        error: "Không thể tải danh sách khuyến mãi lúc này.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const [
      { readBoundedRequestBody, RequestBodyLimitError },
      { getPostgresDatabase },
      { previewVoucherQuote, PromotionError },
    ] = await Promise.all([
      import("@/lib/server/bounded-request-body"),
      import("@/lib/server/postgres-database"),
      import("@/lib/server/postgres-promotion-service"),
    ]);

    let rawBytes: Uint8Array<ArrayBuffer>;
    try {
      rawBytes = await readBoundedRequestBody(request, MAX_VOUCHER_QUOTE_BODY_BYTES);
    } catch (error) {
      if (error instanceof RequestBodyLimitError) {
        return NextResponse.json(
          {
            ok: false,
            code: "REQUEST_BODY_TOO_LARGE",
            error: "Dữ liệu kiểm tra mã giảm giá vượt quá kích thước cho phép (16KB).",
          },
          { status: 413, headers: NO_STORE_HEADERS },
        );
      }
      throw error;
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBytes));
    } catch {
      return NextResponse.json(
        { ok: false, code: "INVALID_JSON", error: "Dữ liệu yêu cầu không đúng định dạng JSON." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_JSON", error: "Dữ liệu yêu cầu phải là một đối tượng JSON." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const body = parsedBody as Record<string, unknown>;
    const code = typeof body.code === "string" ? body.code : "";
    const subtotal =
      typeof body.subtotal === "number"
        ? body.subtotal
        : typeof body.subtotal === "string" && body.subtotal.trim() !== ""
          ? Number(body.subtotal)
          : NaN;
    const phone = typeof body.phone === "string" ? body.phone : undefined;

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
      const quote = await previewVoucherQuote(getPostgresDatabase(), {
        code,
        subtotal,
        userId: verifiedUserId,
        phone,
      });

      if (!quote.valid || !quote.voucher) {
        const status = statusForVoucherError(quote.errorCode);
        return NextResponse.json(
          {
            ok: false,
            code: quote.errorCode ?? "VOUCHER_INVALID",
            error: quote.errorMessage ?? "Mã giảm giá không hợp lệ.",
          },
          { status, headers: NO_STORE_HEADERS },
        );
      }

      return NextResponse.json(
        {
          ok: true,
          code: quote.voucher.code,
          discountAmount: quote.discountAmount,
          voucher: quote.voucher,
        },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    } catch (error) {
      if (error instanceof PromotionError) {
        return NextResponse.json(
          { ok: false, code: error.code, error: error.message },
          { status: error.status, headers: NO_STORE_HEADERS },
        );
      }
      return NextResponse.json(
        {
          ok: false,
          code: "VOUCHER_SERVICE_UNAVAILABLE",
          error: "Dịch vụ kiểm tra mã giảm giá tạm thời không khả dụng.",
        },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "VOUCHER_SERVICE_UNAVAILABLE",
        error: "Dịch vụ kiểm tra mã giảm giá tạm thời không khả dụng.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
