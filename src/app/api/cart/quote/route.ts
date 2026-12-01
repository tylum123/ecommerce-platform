import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getAllCatalogProducts } from "@/lib/catalog";
import { catalogBackend, readStorefrontCatalog } from "@/lib/server/live-catalog-store";
import { getPostgresDatabase } from "@/lib/server/postgres-database";
import { readPostgresBranchesSafely } from "@/lib/server/postgres-branch-service";
import { readBoundedRequestBody, RequestBodyLimitError } from "@/lib/server/bounded-request-body";
import { generateVietQrPaymentDetails } from "@/lib/db/repository";
import { calculateShippingFee, isEligibleForFreeShipping, type DeliveryType } from "@/lib/shipping-policy";

export const dynamic = "force-dynamic";

const MAX_CART_ITEMS = 50;
const MAX_ITEM_QUANTITY = 99;
const MAX_QUOTE_BODY_BYTES = 64 * 1024;

export async function POST(request: NextRequest) {
  try {
    let rawBytes: Uint8Array<ArrayBuffer>;
    try {
      rawBytes = await readBoundedRequestBody(request, MAX_QUOTE_BODY_BYTES);
    } catch (error) {
      if (error instanceof RequestBodyLimitError) {
        return NextResponse.json(
          { success: false, code: "REQUEST_BODY_TOO_LARGE", error: "Dữ liệu giỏ hàng vượt quá kích thước cho phép." },
          { status: 413 }
        );
      }
      throw error;
    }

    let body: Record<string, unknown> | null = null;
    try {
      const parsed = JSON.parse(new TextDecoder().decode(rawBytes)) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      body = null;
    }

    if (!body) {
      return NextResponse.json(
        { success: false, code: "INVALID_BODY", error: "Dữ liệu giỏ hàng không hợp lệ." },
        { status: 400 }
      );
    }

    const rawItems: Array<{ sku?: string; slug?: string; variantSku?: string; quantity?: number }> = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > MAX_CART_ITEMS) {
      return NextResponse.json(
        { success: false, code: "INVALID_CART_ITEMS", error: "Giỏ hàng cần ít nhất 1 sản phẩm và tối đa 50 dòng." },
        { status: 400 }
      );
    }

    const province = typeof body.province === "string" ? body.province.trim().slice(0, 80) : "";
    const district = typeof body.district === "string" ? body.district.trim().slice(0, 80) : "";
    const deliveryType: DeliveryType = body.deliveryType === "Tiêu chuẩn" ? "Tiêu chuẩn" : "NariNow 2H";

    catalogBackend();
    const live = await readStorefrontCatalog();
    const catalogProducts = getAllCatalogProducts(live);
    const byKey = new Map<string, (typeof catalogProducts)[number]>();
    const variantBySku = new Map<string, { product: (typeof catalogProducts)[number]; variant: NonNullable<(typeof catalogProducts)[number]["variants"]>[number] }>();
    for (const product of catalogProducts) {
      if (product.sku) byKey.set(product.sku.toLowerCase(), product);
      if (product.slug) byKey.set(product.slug.toLowerCase(), product);
      for (const variant of product.variants || []) {
        if (variant.isActive && variant.sku) {
          variantBySku.set(variant.sku.toLowerCase(), { product, variant });
        }
      }
    }

    let subtotal = 0;
    const resolvedItems = [];

    for (const item of rawItems) {
      const variantSkuInput =
        typeof item.variantSku === "string" && item.variantSku.trim()
          ? item.variantSku.trim()
          : typeof item.sku === "string" && item.sku.trim()
            ? item.sku.trim()
            : "";
      const lookup = variantSkuInput
        ? variantSkuInput
        : typeof item.slug === "string" && item.slug.trim()
          ? item.slug.trim()
          : "";
      const qty = Number(item.quantity);
      if (!lookup || !Number.isInteger(qty) || qty < 1 || qty > MAX_ITEM_QUANTITY) {
        return NextResponse.json(
          { success: false, code: "INVALID_CART_ITEM", error: "Sản phẩm hoặc số lượng không hợp lệ." },
          { status: 400 }
        );
      }

      const matchedVariant = variantSkuInput ? variantBySku.get(variantSkuInput.toLowerCase()) : undefined;
      if (matchedVariant) {
        const { product: prod, variant } = matchedVariant;
        const price = Math.trunc(variant.price);
        const lineSubtotal = price * qty;
        subtotal += lineSubtotal;
        resolvedItems.push({
          sku: variant.sku,
          slug: prod.slug,
          variantLabel: variant.variantLabel,
          name: `${prod.name} (${variant.variantLabel})`,
          price,
          quantity: qty,
          subtotal: lineSubtotal,
          thumbnailUrl: variant.imageUrl || prod.image || null,
        });
        continue;
      }

      const prod = byKey.get(lookup.toLowerCase());
      if (!prod || typeof prod.price !== "number" || !Number.isFinite(prod.price) || prod.price < 0) {
        return NextResponse.json(
          { success: false, code: "PRODUCT_NOT_FOUND", error: "Không tìm thấy sản phẩm hợp lệ trong danh mục." },
          { status: 404 }
        );
      }

      // Server-authoritative pricing: never trust client-submitted prices.
      const price = Math.trunc(prod.price);
      const lineSubtotal = price * qty;
      subtotal += lineSubtotal;

      resolvedItems.push({
        sku: prod.sku || prod.slug,
        slug: prod.slug,
        name: prod.name,
        price,
        quantity: qty,
        subtotal: lineSubtotal,
        thumbnailUrl: prod.image || null,
      });
    }

    const shippingFee = calculateShippingFee(subtotal, deliveryType);
    const voucherCodeInput = typeof body.voucherCode === "string" ? body.voucherCode.trim().toUpperCase() : "";
    const phoneInput = typeof body.phone === "string" ? body.phone.trim() : "";

    let discount = 0;
    let appliedVoucherCode: string | null = null;
    let voucherError: string | null = null;

    if (voucherCodeInput) {
      try {
        const { previewVoucherQuote } = await import("@/lib/server/postgres-promotion-service");
        const quoteVoucher = await previewVoucherQuote(getPostgresDatabase(), {
          code: voucherCodeInput,
          subtotal,
          phone: phoneInput || undefined,
        });
        if (quoteVoucher.valid && quoteVoucher.voucher) {
          discount = quoteVoucher.discountAmount;
          appliedVoucherCode = quoteVoucher.voucher.code;
        } else {
          voucherError = quoteVoucher.errorMessage || "Mã giảm giá không khả dụng.";
        }
      } catch {
        voucherError = "Không thể kiểm tra mã giảm giá lúc này.";
      }
    }

    const total = Math.max(0, subtotal - discount) + shippingFee;

    const branches = await readPostgresBranchesSafely(
      getPostgresDatabase,
      province || district ? { city: province || undefined, district: district || undefined } : undefined,
    );
    const NariNowBranches = branches.filter((b) => Boolean(b.supportsNowfree2h));
    const isNariNowAvailable = NariNowBranches.length > 0;

    // Provisional VietQR preview
    const tempOrderCode = `PROV-${Date.now().toString().slice(-6)}`;
    const vietQrPreview = generateVietQrPaymentDetails({
      amount: total,
      orderCode: tempOrderCode,
    });

    return NextResponse.json({
      success: true,
      source: "postgres",
      quote: {
        subtotal,
        shippingFee,
        discount,
        voucherCode: appliedVoucherCode,
        voucherError,
        total,
        deliveryType,
        isNariNowAvailable,
        eligibleForFreeShipping: isEligibleForFreeShipping(subtotal, deliveryType),
        availableBranchesCount: branches.length,
        NariNowBranchesCount: NariNowBranches.length,
        vietQrPreview,
        paymentMethods: [
          {
            id: "cod",
            name: "Thanh toán khi nhận hàng (COD)",
            description: "Thanh toán bằng tiền mặt khi shipper giao hàng tận nơi",
            isAvailable: true,
          },
          {
            id: "vietqr",
            name: "Quét mã VietQR (NAPAS 24/7)",
            description: "Chuyển khoản liên ngân hàng miễn phí qua mã QR tức thì",
            isAvailable: true,
            qrUrl: vietQrPreview.qrUrl,
          },
          {
            id: "vnpay",
            name: "Ví VNPAY / Thẻ ATM / Visa",
            description: "Đang hoàn tất kết nối cổng thanh toán trực tuyến",
            isAvailable: false,
          },
          {
            id: "momo",
            name: "Ví MoMo",
            description: "Đang hoàn tất kết nối ví điện tử MoMo",
            isAvailable: false,
          },
        ],
        location: { province, district },
        items: resolvedItems,
      },
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const unavailable = code === "CATALOG_POSTGRES_UNAVAILABLE" || code === "CATALOG_BACKEND_REQUIRED";
    return NextResponse.json(
      {
        success: false,
        code: unavailable ? code : "CART_QUOTE_FAILED",
        error: unavailable ? "Hệ thống báo giá tạm chưa sẵn sàng." : "Lỗi tính toán báo giá đơn hàng.",
      },
      { status: unavailable ? 503 : 500 }
    );
  }
}
