import { NextResponse, type NextRequest } from "next/server";
import { authenticationRequired } from "@/lib/server/access-policy";
import type {
  UpsertFlashSaleItemInput,
  VoucherDiscountType,
} from "@/lib/server/postgres-promotion-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_ADMIN_PROMOTION_BODY_BYTES = 64 * 1024;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

function parseOptionalNullableNumber(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return Number(value);
}

function parseOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return Number(value);
}

function parseFlashSaleItems(raw: unknown): UpsertFlashSaleItemInput[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { productId: "", salePrice: -1, stockLimit: 0 };
    }
    const rec = entry as Record<string, unknown>;
    return {
      productId: typeof rec.productId === "string" ? rec.productId : "",
      salePrice: Number(rec.salePrice),
      stockLimit: Number(rec.stockLimit),
    };
  });
}

export async function GET(request: NextRequest) {
  if (process.env.NARI_ERP_ADMIN_ENABLED !== "true") {
    return authenticationRequired();
  }

  const [
    { authorizeBusinessRequest },
    { getPostgresDatabase },
    { sessionResponse },
    { listAdminVouchers, listAdminFlashSales },
  ] = await Promise.all([
    import("@/lib/server/business-access"),
    import("@/lib/server/postgres-database"),
    import("@/lib/server/supabase-session"),
    import("@/lib/server/postgres-promotion-service"),
  ]);

  const access = await authorizeBusinessRequest(request, {
    flagEnv: "NARI_ERP_ADMIN_ENABLED",
    permission: "orders:read",
  });
  if (access.response) return access.response;

  try {
    const db = getPostgresDatabase();
    const [vouchers, flashSales] = await Promise.all([
      listAdminVouchers(db),
      listAdminFlashSales(db),
    ]);

    return sessionResponse(access.template, {
      ok: true,
      success: true,
      vouchers,
      flashSales,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        success: false,
        code: "ERP_PROMOTIONS_UNAVAILABLE",
        error: "Không thể tải danh sách khuyến mãi và mã giảm giá.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}

export async function POST(request: NextRequest) {
  if (process.env.NARI_ERP_ADMIN_ENABLED !== "true") {
    return authenticationRequired();
  }

  const [
    { authorizeBusinessRequest },
    { readBoundedRequestBody, RequestBodyLimitError },
    { getPostgresDatabase },
    { sessionResponse },
    { createAdminVoucher, upsertAdminFlashSale, PromotionError },
  ] = await Promise.all([
    import("@/lib/server/business-access"),
    import("@/lib/server/bounded-request-body"),
    import("@/lib/server/postgres-database"),
    import("@/lib/server/supabase-session"),
    import("@/lib/server/postgres-promotion-service"),
  ]);

  const access = await authorizeBusinessRequest(request, {
    flagEnv: "NARI_ERP_ADMIN_ENABLED",
    permission: "promotions:manage",
  });
  if (access.response) return access.response;

  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(
      await readBoundedRequestBody(request, MAX_ADMIN_PROMOTION_BODY_BYTES),
    );
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu không hợp lệ." },
        400,
      );
    }

    const body = parsed as Record<string, unknown>;
    const db = getPostgresDatabase();

    if (body.kind === "flash_sale") {
      const flashSale = await upsertAdminFlashSale(db, {
        id: typeof body.id === "string" ? body.id : undefined,
        slug: typeof body.slug === "string" ? body.slug : "",
        title: typeof body.title === "string" ? body.title : "",
        startsAt: typeof body.startsAt === "string" ? body.startsAt : "",
        endsAt: typeof body.endsAt === "string" ? body.endsAt : "",
        isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
        items: parseFlashSaleItems(body.items),
      });
      return sessionResponse(
        access.template,
        { ok: true, success: true, message: "Lưu chương trình Flash Sale thành công.", flashSale },
        201,
      );
    }

    const voucher = await createAdminVoucher(db, {
      code: typeof body.code === "string" ? body.code : "",
      title: typeof body.title === "string" ? body.title : "",
      description: typeof body.description === "string" ? body.description : undefined,
      discountType: (typeof body.discountType === "string" ? body.discountType : "") as VoucherDiscountType,
      discountValue: Number(body.discountValue),
      maxDiscountAmount: parseOptionalNullableNumber(body.maxDiscountAmount),
      minOrderAmount: parseOptionalNumber(body.minOrderAmount),
      usageLimit: parseOptionalNullableNumber(body.usageLimit),
      perUserLimit: parseOptionalNumber(body.perUserLimit),
      startsAt: typeof body.startsAt === "string" ? body.startsAt : undefined,
      endsAt:
        body.endsAt === null || body.endsAt === ""
          ? null
          : typeof body.endsAt === "string"
            ? body.endsAt
            : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
      isPublic: typeof body.isPublic === "boolean" ? body.isPublic : undefined,
    });

    return sessionResponse(
      access.template,
      { ok: true, success: true, message: `Đã tạo mã giảm giá ${voucher.code}.`, voucher },
      201,
    );
  } catch (error) {
    if (error instanceof RequestBodyLimitError) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "INPUT_TOO_LARGE", error: "Dữ liệu quá lớn." },
        413,
      );
    }
    if (error instanceof SyntaxError) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "INVALID_JSON", error: "JSON không hợp lệ." },
        400,
      );
    }
    if (error instanceof PromotionError) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: error.code, error: error.message },
        error.status,
      );
    }
    return NextResponse.json(
      {
        ok: false,
        success: false,
        code: "ERP_PROMOTIONS_UNAVAILABLE",
        error: "Không thể tạo chương trình khuyến mãi lúc này.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}

export async function PATCH(request: NextRequest) {
  if (process.env.NARI_ERP_ADMIN_ENABLED !== "true") {
    return authenticationRequired();
  }

  const [
    { authorizeBusinessRequest },
    { readBoundedRequestBody, RequestBodyLimitError },
    { getPostgresDatabase },
    { sessionResponse },
    { updateAdminVoucher, upsertAdminFlashSale, PromotionError },
  ] = await Promise.all([
    import("@/lib/server/business-access"),
    import("@/lib/server/bounded-request-body"),
    import("@/lib/server/postgres-database"),
    import("@/lib/server/supabase-session"),
    import("@/lib/server/postgres-promotion-service"),
  ]);

  const access = await authorizeBusinessRequest(request, {
    flagEnv: "NARI_ERP_ADMIN_ENABLED",
    permission: "promotions:manage",
  });
  if (access.response) return access.response;

  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(
      await readBoundedRequestBody(request, MAX_ADMIN_PROMOTION_BODY_BYTES),
    );
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "INVALID_JSON", error: "Dữ liệu không hợp lệ." },
        400,
      );
    }

    const body = parsed as Record<string, unknown>;
    const db = getPostgresDatabase();

    if (body.kind === "flash_sale") {
      const flashSale = await upsertAdminFlashSale(db, {
        id: typeof body.id === "string" ? body.id : undefined,
        slug: typeof body.slug === "string" ? body.slug : "",
        title: typeof body.title === "string" ? body.title : "",
        startsAt: typeof body.startsAt === "string" ? body.startsAt : "",
        endsAt: typeof body.endsAt === "string" ? body.endsAt : "",
        isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
        items: parseFlashSaleItems(body.items),
      });
      return sessionResponse(access.template, {
        ok: true,
        success: true,
        message: "Đã cập nhật chương trình Flash Sale.",
        flashSale,
      });
    }

    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "VOUCHER_ID_REQUIRED", error: "Vui lòng cung cấp id voucher cần cập nhật." },
        400,
      );
    }

    const voucher = await updateAdminVoucher(db, id, {
      title: typeof body.title === "string" ? body.title : undefined,
      description: typeof body.description === "string" ? body.description : undefined,
      discountType:
        typeof body.discountType === "string" ? (body.discountType as VoucherDiscountType) : undefined,
      discountValue: parseOptionalNumber(body.discountValue),
      maxDiscountAmount: parseOptionalNullableNumber(body.maxDiscountAmount),
      minOrderAmount: parseOptionalNumber(body.minOrderAmount),
      usageLimit: parseOptionalNullableNumber(body.usageLimit),
      perUserLimit: parseOptionalNumber(body.perUserLimit),
      startsAt: typeof body.startsAt === "string" ? body.startsAt : undefined,
      endsAt:
        body.endsAt === undefined
          ? undefined
          : body.endsAt === null || body.endsAt === ""
            ? null
            : typeof body.endsAt === "string"
              ? body.endsAt
              : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
      isPublic: typeof body.isPublic === "boolean" ? body.isPublic : undefined,
    });

    return sessionResponse(access.template, {
      ok: true,
      success: true,
      message: `Đã cập nhật mã giảm giá ${voucher.code}.`,
      voucher,
    });
  } catch (error) {
    if (error instanceof RequestBodyLimitError) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "INPUT_TOO_LARGE", error: "Dữ liệu quá lớn." },
        413,
      );
    }
    if (error instanceof SyntaxError) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: "INVALID_JSON", error: "JSON không hợp lệ." },
        400,
      );
    }
    if (error instanceof PromotionError) {
      return sessionResponse(
        access.template,
        { ok: false, success: false, code: error.code, error: error.message },
        error.status,
      );
    }
    return NextResponse.json(
      {
        ok: false,
        success: false,
        code: "ERP_PROMOTIONS_UNAVAILABLE",
        error: "Không thể cập nhật khuyến mãi lúc này.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
