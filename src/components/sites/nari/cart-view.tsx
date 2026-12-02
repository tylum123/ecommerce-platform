"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import Image from "next/image";
import { ShoppingCart, ChevronLeft, Trash2, Truck } from "lucide-react";
import { money, findCatalogProduct } from "@/lib/catalog";
import type { LiveCatalogOverridesState } from "@/lib/live-catalog";
import { cartItemKey, FREE_SHIPPING_THRESHOLD, readCart, saveCart } from "@/lib/cart";
import { calculateShippingFee } from "@/lib/shipping-policy";
import { getNewArrivals } from "@/lib/new-arrivals";
import { Footer } from "@/components/sites/nari/footer";
import { NariHomeLogo } from "@/components/sites/nari/nari-home-logo";

const subscribe = (callback: () => void) => {
  window.addEventListener("demo-cart-change", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("demo-cart-change", callback);
    window.removeEventListener("storage", callback);
  };
};

const snapshot = () => localStorage.getItem("nari-cart") ?? "[]";

export interface CartRowItem {
  slug: string;
  quantity: number;
  product: {
    slug: string;
    brand: string;
    name: string;
    price: number;
    image?: string;
    unavailable?: boolean;
  };
}

export function CartView({ liveCatalog }: { liveCatalog?: LiveCatalogOverridesState }) {
  const cartSnapshot = useSyncExternalStore(subscribe, snapshot, () => "[]");
  const items = cartSnapshot === "[]" ? [] : readCart();

  // Resolve cart items across catalog (core, categories, deals, bestsellers, brands) and new arrivals
  const rows: CartRowItem[] = items.flatMap(item => {
    if (liveCatalog?.deletedSlugs.includes(item.slug)) return [];
    const catalogItem = findCatalogProduct(item.slug, liveCatalog);
    if (catalogItem) {
      const matchedVariant = item.variantSku
        ? (catalogItem.variants || []).find(
            (v) => v.isActive && v.sku.toLowerCase() === item.variantSku!.toLowerCase(),
          )
        : undefined;
      return [
        {
          ...item,
          product: {
            slug: catalogItem.slug,
            brand: catalogItem.brand,
            name: matchedVariant
              ? `${catalogItem.name} (${matchedVariant.variantLabel})`
              : item.variantLabel
                ? `${catalogItem.name} (${item.variantLabel})`
                : catalogItem.name,
            price: matchedVariant ? matchedVariant.price : catalogItem.price,
            image: matchedVariant?.imageUrl || catalogItem.image,
          },
        },
      ];
    }

    const observed = getNewArrivals(liveCatalog).find(p => p.slug === item.slug);
    if (observed) {
      return [
        {
          ...item,
          product: {
            slug: observed.slug,
            brand: observed.brand,
            name: observed.name,
            price: observed.numericPrice,
            image: observed.detail?.images[0] || observed.image,
          },
        },
      ];
    }

    // Product no longer exists in catalog — never fabricate a fallback price
    const cleanName = item.slug.replace(/\.html$/, "").replace(/-/g, " ");
    return [
      {
        ...item,
        product: {
          slug: item.slug,
          brand: "Nari Home",
          name: cleanName,
          price: 0,
          image: undefined,
          unavailable: true,
        },
      },
    ];
  });

  const total = rows.reduce(
    (sum, row) => sum + (row.product.unavailable ? 0 : row.product.price * row.quantity),
    0,
  );
  const shippingFee = rows.length > 0 && total > 0 ? calculateShippingFee(total, "NariNow 2H") : 0;
  const grandTotal = total + shippingFee;

  const update = (rowKey: string, quantity: number) => {
    const cappedQuantity = Math.min(99, quantity);
    const next =
      cappedQuantity < 1
        ? items.filter(x => cartItemKey(x) !== rowKey)
        : items.map(x => (cartItemKey(x) === rowKey ? { ...x, quantity: cappedQuantity } : x));
    saveCart(next);
  };

  return (
    <>
      <div className="cart-top">
        <div className="wrap">
          <Link href="/" aria-label="Nari Home">
            <NariHomeLogo theme="light" compact={true} />
          </Link>
          <div>
            <ShoppingCart /> GIỎ HÀNG
          </div>
          <Link href="/">Tiếp tục mua sắm</Link>
        </div>
      </div>

      <main className="wrap cart-page">
        <div className="breadcrumbs">
          <Link href="/">Trang chủ</Link> › <Link href="/gio-hang">Giỏ hàng</Link>
        </div>

        <h1>
          Giỏ hàng của bạn <small>({rows.length} sản phẩm)</small>
        </h1>

        {!rows.length ? (
          <section className="cart-empty">
            <ShoppingCart size={52} />
            <p>Giỏ hàng của bạn đang trống</p>
            <Link href="/">TIẾP TỤC MUA SẮM</Link>
          </section>
        ) : (
          <div className="cart-layout">
            <div>

                  <section className="cart-box">
                    <div className="cart-box-heading">
                      <b>Sản phẩm</b>
                      <span>Đơn giá</span>
                      <span>Số lượng</span>
                      <span>Thành tiền</span>
                    </div>
                    {rows.map((row) => {
                      const { product, quantity } = row;
                      const rowKey = cartItemKey(row);
                      return (
                      <div className="cart-row" key={rowKey}>
                        <Link href={`/san-pham/${product.slug}`} className="cart-item">
                          <div className="cart-thumb">
                            {product.image ? (
                              <Image
                                src={product.image}
                                alt={product.name}
                                width={56}
                                height={56}
                                unoptimized
                                style={{ width: "100%", height: "100%", objectFit: "contain" }}
                              />
                            ) : (
                              <span>ẢNH</span>
                            )}
                          </div>
                          <span>
                            <b>{product.brand}</b>
                            <br />
                            {product.name}
                            {product.unavailable && (
                              <span
                                style={{
                                  display: "inline-block",
                                  marginTop: 4,
                                  padding: "2px 6px",
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: "#991b1b",
                                  backgroundColor: "#fef2f2",
                                  border: "1px solid #fecaca",
                                  borderRadius: 4,
                                }}
                              >
                                Sản phẩm tạm ngừng bán
                              </span>
                            )}
                          </span>
                        </Link>
                        <strong>{product.unavailable ? "Tạm ngừng bán" : money(product.price)}</strong>
                        <div className="cart-quantity">
                          <button
                            type="button"
                            aria-label="Giảm số lượng"
                            onClick={() => update(rowKey, quantity - 1)}
                          >
                            −
                          </button>
                          <span>{quantity}</span>
                          <button
                            type="button"
                            aria-label="Tăng số lượng"
                            disabled={product.unavailable || quantity >= 99}
                            onClick={() => update(rowKey, Math.min(99, quantity + 1))}
                          >
                            +
                          </button>
                        </div>
                        <b>{product.unavailable ? "—" : money(product.price * quantity)}</b>
                        <button
                          type="button"
                          className="cart-delete"
                          aria-label="Xóa sản phẩm"
                          onClick={() => update(rowKey, 0)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                      );
                    })}
                  </section>

                  <Link className="back-shopping" href="/">
                    <ChevronLeft size={16} /> Tiếp tục mua sắm
                  </Link>
                </div>

                <aside className="cart-box cart-summary">
                  <h2>Thông tin đơn hàng</h2>
                  <div style={{ display: "block", margin: "0 0 14px", padding: "10px 12px", background: "#faf5f0", border: "1px solid #ebd6c4", borderRadius: 6, fontSize: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#3d2e24" }}>
                      <Truck size={15} className="text-[#b86b4b]" />
                      {total >= FREE_SHIPPING_THRESHOLD ? (
                        <span>
                          Bạn đã đạt <strong>Miễn phí giao nhanh NariNow 2H</strong>
                        </span>
                      ) : (
                        <span>
                          Mua thêm <strong style={{ color: "#b86b4b" }}>{money(FREE_SHIPPING_THRESHOLD - total)}</strong> để miễn phí giao nhanh NariNow 2H
                        </span>
                      )}
                    </div>
                    <div style={{ marginTop: 8, height: 6, background: "#efe2d4", borderRadius: 999, overflow: "hidden" }}>
                      <div
                        style={{
                          width: `${Math.min(100, Math.round((total / FREE_SHIPPING_THRESHOLD) * 100))}%`,
                          height: "100%",
                          background: "#b86b4b",
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <span>Tạm tính</span>
                    <b>{money(total)}</b>
                  </div>
                  <div>
                    <span>Phí vận chuyển (tạm tính)</span>
                    <span>{shippingFee === 0 ? "Miễn phí (NariNow 2H)" : money(shippingFee)}</span>
                  </div>
                  <hr />
                  <div>
                    <strong>Tổng cộng</strong>
                    <strong>{money(grandTotal)}</strong>
                  </div>
                  <p>Giá bán và tồn kho được xác thực trực tiếp trên máy chủ tại bước thanh toán.</p>
                  <Link className="checkout-button" href="/thanh-toan">
                    TIẾN HÀNH ĐẶT HÀNG
                  </Link>
                </aside>
              </div>
            )}
      </main>

      <Footer />
    </>
  );
}
