"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import Image from "next/image";
import {
  Search,
  ShoppingCart,
  UserRound,
  MapPin,
  Store,
  Headphones,
  Menu,
  ChevronRight,
  ShieldCheck,
  Sparkles,
  Flame,
  Loader2,
} from "lucide-react";
import { money, type Product } from "@/lib/catalog";
import {
  NARI_CART_DRAWER_OPEN_EVENT,
  readCart,
  setCartServerSyncEnabled,
  syncCartWithServerOnLogin,
} from "@/lib/cart";
import { NariHomeLogo } from "@/components/sites/nari/nari-home-logo";
import { ModalLoadingOverlay } from "@/components/sites/nari/ui-skeletons";
import { readLocation, formatLocationShort } from "@/lib/campaigns-location";
import { AUTH_CHANGE_EVENT } from "@/lib/auth";
import {
  CLOSED_SESSION_CAPABILITIES,
  fetchSessionCapabilities,
  getCachedSessionCapabilities,
  invalidateSessionCapabilitiesCache,
  subscribeSessionCapabilities,
  type SessionCapabilities,
} from "@/lib/session-capabilities";
import { getInteractiveUiData } from "@/lib/interactive-ui";
import type { LiveCatalogOverridesState } from "@/lib/live-catalog";

const AccountDialog = dynamic(
  () => import("@/components/sites/nari/account-dialog").then((m) => m.AccountDialog),
  {
    ssr: false,
    loading: () => <ModalLoadingOverlay label="Đang mở tài khoản..." />,
  },
);

const LocationDialog = dynamic(
  () => import("@/components/sites/nari/location-dialog").then((m) => m.LocationDialog),
  {
    ssr: false,
    loading: () => <ModalLoadingOverlay label="Đang tải khu vực giao hàng..." />,
  },
);

const StorefrontCartDrawer = dynamic(
  () =>
    import("@/components/sites/nari/storefront-cart-drawer").then(
      (m) => m.StorefrontCartDrawer,
    ),
  { ssr: false },
);

let cachedRemoteUiData: ReturnType<typeof getInteractiveUiData> | null = null;
let inflightRemoteUiData: Promise<ReturnType<typeof getInteractiveUiData> | null> | null = null;

async function fetchRemoteInteractiveUiData(): Promise<ReturnType<typeof getInteractiveUiData> | null> {
  if (cachedRemoteUiData) return cachedRemoteUiData;
  if (inflightRemoteUiData) return inflightRemoteUiData;
  inflightRemoteUiData = fetch("/api/ui-config", { cache: "default" })
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: ReturnType<typeof getInteractiveUiData>;
      } | null;
      if (json?.ok && json.data && Array.isArray(json.data.megaMenu)) {
        cachedRemoteUiData = json.data;
        return json.data;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inflightRemoteUiData = null;
    });
  return inflightRemoteUiData;
}

const DEFAULT_LOCATION_LABEL = "Chọn khu vực của bạn";

function subscribeCartCount(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("demo-cart-change", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("demo-cart-change", callback);
    window.removeEventListener("storage", callback);
  };
}

function getCartCountSnapshot(): number {
  return readCart().reduce((sum, item) => sum + item.quantity, 0);
}

function getCartCountServerSnapshot(): number {
  return 0;
}

function subscribeLocationLabel(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("nari-location-change", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("nari-location-change", callback);
    window.removeEventListener("storage", callback);
  };
}

function getLocationLabelSnapshot(): string {
  return formatLocationShort(readLocation());
}

function getLocationLabelServerSnapshot(): string {
  return DEFAULT_LOCATION_LABEL;
}

function getServerSessionCapabilities(): SessionCapabilities {
  return CLOSED_SESSION_CAPABILITIES;
}

function formatAccountLabel(email?: string): string {
  const localPart = email?.split("@")[0]?.trim();
  if (!localPart) return "Tài khoản của tôi";
  return localPart.length > 16 ? `${localPart.slice(0, 15)}…` : localPart;
}

export function Header({ liveCatalog }: { liveCatalog?: LiveCatalogOverridesState } = {}) {
  const [remoteUiData, setRemoteUiData] = useState<ReturnType<typeof getInteractiveUiData> | null>(
    () => (liveCatalog ? null : cachedRemoteUiData),
  );
  const uiData = useMemo(
    () => (liveCatalog ? getInteractiveUiData(liveCatalog) : remoteUiData ?? getInteractiveUiData()),
    [liveCatalog, remoteUiData],
  );
  const [menu, setMenu] = useState(false);
  const [activeCatSlug, setActiveCatSlug] = useState<string>(
    uiData.megaMenu[0]?.slug || "cham-soc-da-mat-c4.html"
  );
  const [panel, setPanel] = useState<"account" | "location" | null>(null);
  const capabilities = useSyncExternalStore(
    subscribeSessionCapabilities,
    getCachedSessionCapabilities,
    getServerSessionCapabilities,
  );
  const cart = useSyncExternalStore(
    subscribeCartCount,
    getCartCountSnapshot,
    getCartCountServerSnapshot,
  );
  const locationLabel = useSyncExternalStore(
    subscribeLocationLabel,
    getLocationLabelSnapshot,
    getLocationLabelServerSnapshot,
  );

  // Interactive Search Popup state (live Nari Home click/focus behavior)
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchAreaRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const menuOverlayRef = useRef<HTMLDivElement | null>(null);
  const menuOpenedByHoverRef = useRef(false);
  const menuTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (liveCatalog || remoteUiData) return;
    let active = true;
    void fetchRemoteInteractiveUiData().then((data) => {
      if (active && data) setRemoteUiData(data);
    });
    return () => {
      active = false;
    };
  }, [liveCatalog, remoteUiData]);

  const [remoteSearch, setRemoteSearch] = useState<{
    query: string;
    products: Product[];
    matchedBrands: Array<{ name: string; href: string }>;
  }>({ query: "", products: [], matchedBrands: [] });
  const liveSearchResults = remoteSearch.query === searchQuery
    ? remoteSearch : { products: [], matchedBrands: [] };
  const isSearchLoading = searchQuery.trim().length > 0 && remoteSearch.query !== searchQuery;

  useEffect(() => {
    if (!searchQuery.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/ui-config?q=${encodeURIComponent(searchQuery)}`, { signal: controller.signal, cache: "no-store" })
        .then((response) => response.ok ? response.json() : Promise.reject(new Error("SEARCH_UNAVAILABLE")))
        .then((result: { products: Product[]; matchedBrands: Array<{ name: string; href: string }> }) => {
          if (!controller.signal.aborted) setRemoteSearch({ query: searchQuery, products: result.products, matchedBrands: result.matchedBrands });
        })
        .catch(() => {
          if (!controller.signal.aborted) setRemoteSearch({ query: searchQuery, products: [], matchedBrands: [] });
        });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [searchQuery]);

  const activeCategory = useMemo(
    () =>
      uiData.megaMenu.find((c) => c.slug === activeCatSlug) ||
      uiData.megaMenu[0],
    [uiData.megaMenu, activeCatSlug]
  );

  useEffect(() => {
    let active = true;
    let version = 0;
    const syncAuth = (force: boolean) => {
      const current = ++version;
      void fetchSessionCapabilities(force).then((value) => {
        if (active && current === version) {
          if (value.authenticated) {
            void syncCartWithServerOnLogin("authenticated");
          } else {
            setCartServerSyncEnabled(false);
          }
        }
      });
    };
    const handleAuthChange = () => {
      invalidateSessionCapabilitiesCache();
      syncAuth(true);
    };
    syncAuth(false);
    window.addEventListener(AUTH_CHANGE_EVENT, handleAuthChange);
    window.addEventListener("storage", handleAuthChange);
    return () => {
      active = false;
      window.removeEventListener(AUTH_CHANGE_EVENT, handleAuthChange);
      window.removeEventListener("storage", handleAuthChange);
    };
  }, []);

  useEffect(() => {
    const open = () => setPanel("account");
    window.addEventListener("nari-open-account", open);
    return () => window.removeEventListener("nari-open-account", open);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        searchAreaRef.current &&
        !searchAreaRef.current.contains(target)
      ) {
        setIsSearchOpen(false);
      }
      if (
        menuButtonRef.current &&
        !menuButtonRef.current.contains(target) &&
        (!menuOverlayRef.current || !menuOverlayRef.current.contains(target))
      ) {
        menuOpenedByHoverRef.current = false;
        setMenu(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsSearchOpen(false);
        menuOpenedByHoverRef.current = false;
        setMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  const handleMenuMouseEnter = () => {
    if (menuTimeoutRef.current) {
      clearTimeout(menuTimeoutRef.current);
      menuTimeoutRef.current = null;
    }
    if (!menu) {
      menuOpenedByHoverRef.current = true;
    }
    setMenu(true);
  };

  const handleMenuMouseLeave = () => {
    menuTimeoutRef.current = setTimeout(() => {
      menuOpenedByHoverRef.current = false;
      setMenu(false);
    }, 220);
  };

  const handleMenuButtonClick = () => {
    if (menuTimeoutRef.current) {
      clearTimeout(menuTimeoutRef.current);
      menuTimeoutRef.current = null;
    }
    if (menu && menuOpenedByHoverRef.current) {
      // Hover already opened the menu — keep it pinned open on click instead of snapping shut.
      menuOpenedByHoverRef.current = false;
      return;
    }
    menuOpenedByHoverRef.current = false;
    setMenu((prev) => !prev);
  };

  return (
    <>
      <div className="top-strip promo-strip">
        <Link
          href={uiData.topBanner.href}
          prefetch={false}
          style={{
            color: "#f6ece3",
            textDecoration: "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <span style={{ letterSpacing: "0.04em", fontWeight: 700 }}>
            NARI HOME — KHƠI NGUỒN VẺ ĐẸP · KIẾN TẠO KHÍ CHẤT
          </span>
          <b>ƯU ĐÃI ĐỘC QUYỀN</b>
          <b>CHÍNH HÃNG 100%</b>
          <b>GIAO NHANH 2H</b>
        </Link>
      </div>

      <header className="header site-header header-main-bar">
        <div className="wrap header-inner">
          <Link className="logo" href="/" prefetch={false} aria-label="Nari Home">
            <NariHomeLogo theme="light" />
          </Link>

          <div
            className="search-area"
            ref={searchAreaRef}
            style={{ position: "relative" }}
          >
            <div className="popular">
              {uiData.searchPopup.topBarKeywords.map((kw, index) => (
                <span key={kw.label}>
                  {index > 0 && "　"}
                  <Link href={kw.href} prefetch={false}>{kw.label}</Link>
                </span>
              ))}
            </div>

            <form
              className="search header-search"
              action="/tim-kiem"
              onSubmit={() => setIsSearchOpen(false)}
            >
              <input
                name="q"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setIsSearchOpen(true);
                }}
                onFocus={() => setIsSearchOpen(true)}
                onClick={() => setIsSearchOpen(true)}
                autoComplete="off"
                aria-label="Tìm sản phẩm"
                placeholder="Tìm sản phẩm, thương hiệu bạn mong muốn tại Nari Home..."
              />
              {isSearchLoading && (
                <Loader2
                  size={15}
                  className="mr-2 shrink-0 self-center animate-spin text-[#b86b4b]"
                  aria-hidden="true"
                />
              )}
              <button aria-label="Tìm kiếm" type="submit">
                <Search size={22} />
              </button>
            </form>

            {/* Interactive Search Popup */}
            {isSearchOpen && (
              <div
                className="nari-search-popup"
                role="dialog"
                aria-label="Gợi ý tìm kiếm Nari Home"
                style={{
                  position: "absolute",
                  top: "calc(100% + 4px)",
                  left: 0,
                  right: 0,
                  background: "#ffffff",
                  color: "#1f2937",
                  borderRadius: "0 0 8px 8px",
                  boxShadow: "0 12px 32px rgba(0,0,0,0.18)",
                  border: "1px solid #e5e7eb",
                  padding: "14px 16px",
                  zIndex: 1200,
                  maxHeight: 520,
                  overflowY: "auto",
                }}
              >
                {searchQuery.trim().length === 0 ? (
                  <>
                    {/* 3 Green Campaign Promo Pills */}
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 8,
                        paddingBottom: 12,
                        borderBottom: "1px solid #f0f2f4",
                      }}
                    >
                      {uiData.searchPopup.promoPills.map((pill) => (
                        <Link
                          key={pill.label}
                          href={pill.href}
                          onClick={() => setIsSearchOpen(false)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            background: "#f6ece3",
                            color: "#3d2e24",
                            border: "1px solid #ebd6c4",
                            borderRadius: 4,
                            padding: "5px 10px",
                            fontSize: 12,
                            fontWeight: 600,
                            textDecoration: "none",
                          }}
                        >
                          <Sparkles size={13} />
                          {pill.label}
                        </Link>
                      ))}
                    </div>

                    {/* 6 Suggested Categories with 2x3 Horizontal Cards */}
                    <div style={{ marginTop: 12 }}>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          color: "#111827",
                          marginBottom: 8,
                        }}
                      >
                        Danh mục được quan tâm
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                          gap: 8,
                        }}
                      >
                        {uiData.searchPopup.suggestedCategories.map((cat) => (
                          <Link
                            key={cat.label}
                            href={cat.href}
                            onClick={() => setIsSearchOpen(false)}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              padding: "6px 8px",
                              borderRadius: 6,
                              background: "#f9fafb",
                              border: "1px solid #edf0f2",
                              textDecoration: "none",
                              color: "#1f2937",
                              fontSize: 12,
                              fontWeight: 600,
                            }}
                          >
                            {cat.img && (
                              <Image
                                src={cat.img}
                                alt={cat.imgAlt}
                                width={38}
                                height={38}
                                unoptimized
                                style={{
                                  width: 38,
                                  height: 38,
                                  objectFit: "cover",
                                  borderRadius: 4,
                                  background: "#fff",
                                  flexShrink: 0,
                                }}
                              />
                            )}
                            <span
                              style={{
                                lineHeight: 1.25,
                                overflow: "hidden",
                                display: "-webkit-box",
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: "vertical",
                              }}
                            >
                              {cat.label}
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>

                    {/* 8 Suggested Brand Logo Grid (2x4) */}
                    <div style={{ marginTop: 14 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          marginBottom: 8,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            color: "#111827",
                          }}
                        >
                          Thương hiệu nổi bật
                        </span>
                        <Link
                          href="/thuong-hieu"
                          onClick={() => setIsSearchOpen(false)}
                          style={{
                            fontSize: 12,
                            color: "#b86b4b",
                            textDecoration: "none",
                            fontWeight: 600,
                          }}
                        >
                          Xem tất cả ›
                        </Link>
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                          gap: 8,
                        }}
                      >
                        {uiData.searchPopup.suggestedBrands.map((b) => (
                          <Link
                            key={b.name}
                            href={b.href}
                            onClick={() => setIsSearchOpen(false)}
                            title={b.name}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              height: 44,
                              background: "#fff",
                              border: "1px solid #e5e7eb",
                              borderRadius: 6,
                              padding: "4px 8px",
                              textDecoration: "none",
                            }}
                          >
                            {b.logo ? (
                              <Image
                                src={b.logo}
                                alt={b.name}
                                width={88}
                                height={32}
                                unoptimized
                                style={{
                                  maxHeight: 28,
                                  width: "auto",
                                  objectFit: "contain",
                                }}
                              />
                            ) : (
                              <span
                                style={{
                                  fontSize: 11,
                                  fontWeight: 700,
                                  color: "#3d2e24",
                                }}
                              >
                                {b.name}
                              </span>
                            )}
                          </Link>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  /* Live Search Autocomplete Results */
                  <div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        paddingBottom: 8,
                        borderBottom: "1px solid #f0f2f4",
                        marginBottom: 10,
                      }}
                    >
                      <span style={{ fontSize: 12, color: "#4b5563" }}>
                        Kết quả gợi ý cho từ khóa{" "}
                        <b style={{ color: "#3d2e24" }}>&ldquo;{searchQuery}&rdquo;</b>
                      </span>
                      <Link
                        href={`/tim-kiem?q=${encodeURIComponent(searchQuery)}`}
                        onClick={() => setIsSearchOpen(false)}
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: "#b86b4b",
                          textDecoration: "none",
                        }}
                      >
                        Xem tất cả kết quả ›
                      </Link>
                    </div>

                    {liveSearchResults.matchedBrands.length > 0 && (
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: 6,
                          marginBottom: 10,
                        }}
                      >
                        {liveSearchResults.matchedBrands.map((mb) => (
                          <Link
                            key={mb.name}
                            href={mb.href}
                            onClick={() => setIsSearchOpen(false)}
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: "3px 10px",
                              borderRadius: 12,
                              background: "#f6ece3",
                              color: "#3d2e24",
                              border: "1px solid #ebd6c4",
                              textDecoration: "none",
                            }}
                          >
                            Thương hiệu: {mb.name}
                          </Link>
                        ))}
                      </div>
                    )}

                    {isSearchLoading ? (
                      <div className="space-y-2 py-1" aria-busy="true" aria-label="Đang tìm kiếm gợi ý">
                        <div className="flex items-center gap-2 px-1 text-xs text-[#6e5a4f]">
                          <Loader2 size={15} className="animate-spin text-[#b86b4b]" aria-hidden="true" />
                          <span>Đang tìm gợi ý...</span>
                        </div>
                        {[0, 1, 2].map((idx) => (
                          <div
                            key={idx}
                            className="flex items-center gap-2.5 rounded-md bg-[#faf5f0]/70 px-2 py-1.5"
                          >
                            <div className="nari-shimmer h-[46px] w-[46px] shrink-0 rounded" />
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="nari-shimmer h-3 w-20 rounded" />
                              <div className="nari-shimmer h-3.5 w-3/4 rounded" />
                              <div className="nari-shimmer h-3.5 w-24 rounded" />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : liveSearchResults.products.length > 0 ? (
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 8,
                        }}
                      >
                        {liveSearchResults.products.map((prod) => (
                          <Link
                            key={prod.slug}
                            href={`/san-pham/${prod.slug}`}
                            onClick={() => setIsSearchOpen(false)}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                              padding: "6px 8px",
                              borderRadius: 6,
                              background: "#f9fafb",
                              textDecoration: "none",
                              color: "#111827",
                            }}
                          >
                            {prod.image && (
                              <Image
                                src={prod.image}
                                alt={prod.name}
                                width={46}
                                height={46}
                                unoptimized
                                style={{
                                  width: 46,
                                  height: 46,
                                  objectFit: "contain",
                                  background: "#fff",
                                  borderRadius: 4,
                                  border: "1px solid #eee",
                                  flexShrink: 0,
                                }}
                              />
                            )}
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: 11,
                                  fontWeight: 700,
                                  color: "#3d2e24",
                                }}
                              >
                                {prod.brand}
                              </div>
                              <div
                                style={{
                                  fontSize: 12,
                                  fontWeight: 500,
                                  color: "#1f2937",
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {prod.name}
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 6,
                                  marginTop: 2,
                                }}
                              >
                                <strong
                                  style={{ fontSize: 13, color: "#b86b4b" }}
                                >
                                  {money(prod.price)}
                                </strong>
                                {prod.old > prod.price && (
                                  <del
                                    style={{ fontSize: 11, color: "#9ca3af" }}
                                  >
                                    {money(prod.old)}
                                  </del>
                                )}
                                {prod.sale > 0 && (
                                  <span
                                    style={{
                                      fontSize: 10,
                                      fontWeight: 700,
                                      background: "#b86b4b",
                                      color: "#fff",
                                      borderRadius: 3,
                                      padding: "1px 4px",
                                    }}
                                  >
                                    -{prod.sale}%
                                  </span>
                                )}
                              </div>
                            </div>
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <div
                        style={{
                          padding: "14px 8px",
                          fontSize: 12,
                          color: "#6b7280",
                          textAlign: "center",
                        }}
                      >
                        Nhấn Enter để tìm kiếm sản phẩm cho &ldquo;{searchQuery}&rdquo;
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="header-actions">
            <button onClick={() => setPanel("account")}>
              <UserRound />
              <span>
                {capabilities.authenticated ? (
                  capabilities.catalogAccess || capabilities.staffPortalAccess ? (
                    <>
                      Tài khoản nội bộ
                      <br />
                      <b>Quản trị &amp; Hồ sơ ⌄</b>
                    </>
                  ) : (
                    <>
                      Xin chào
                      <br />
                      <b>{formatAccountLabel(capabilities.email)} ⌄</b>
                    </>
                  )
                ) : (
                  <>
                    Đăng nhập / Đăng ký
                    <br />
                    <b>Tài khoản ⌄</b>
                  </>
                )}
              </span>
            </button>
            <Link href="/he-thong-cua-hang" prefetch={false}>
              <Store />
              <span>
                Hệ thống
                <br />
                <b>cửa hàng</b>
              </span>
            </Link>
            <Link href="/bao-hanh" prefetch={false}>
              <ShieldCheck />
              <span>
                Bảo
                <br />
                <b>hành</b>
              </span>
            </Link>
            <Link href="/ho-tro" prefetch={false}>
              <Headphones />
              <span>
                Hỗ trợ
                <br />
                <b>khách hàng</b>
              </span>
            </Link>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(NARI_CART_DRAWER_OPEN_EVENT))}
              aria-label={`Giỏ hàng ${cart} sản phẩm`}
            >
              <ShoppingCart />
              <em>{cart}</em>
            </button>
          </div>
        </div>
      </header>

      <nav className="nav subnav-bar">
        <div className="wrap nav-inner">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={handleMenuButtonClick}
            onMouseEnter={handleMenuMouseEnter}
            onMouseLeave={handleMenuMouseLeave}
            aria-expanded={menu}
          >
            <Menu size={23} /> DANH MỤC
          </button>
          <Link href="/deals-dang-dien-ra.html?product_list_order=topsale" prefetch={false}>
            NARI DEALS
          </Link>
          <Link href="/campaign/wow" prefetch={false}>HOT DEALS</Link>
          <Link href="/thuong-hieu" prefetch={false}>THƯƠNG HIỆU</Link>
          <Link href="/hang-moi-ve.html?sort=position" prefetch={false}>HÀNG MỚI VỀ</Link>
          <Link href="/san-pham-ban-chay.html?sort=topsale" prefetch={false}>BÁN CHẠY</Link>
          <Link href={uiData.megaMenu[0]?.href || "/danh-muc/cham-soc-da-mat-c4.html"} prefetch={false}>CHĂM SÓC DA</Link>
          <div
            style={{
              marginLeft: "auto",
              display: "flex",
              alignItems: "center",
              gap: 14,
            }}
          >
            <Link
              href="/tra-cuu-don-hang"
              prefetch={false}
              style={{ fontWeight: 500, fontSize: 12 }}
            >
              Tra cứu đơn hàng
            </Link>
            <Link
              href="/cam-nang.html"
              prefetch={false}
              style={{ fontWeight: 500, fontSize: 12 }}
            >
              Cẩm nang làm đẹp
            </Link>
            <button
              className="location"
              onClick={() => setPanel("location")}
              style={{ marginLeft: 0 }}
            >
              <MapPin size={15} /> {locationLabel}
            </button>
          </div>
        </div>
      </nav>

      {/* Interactive 3-Column Hover/Click Mega Menu */}
      {menu && (
        <div
          ref={menuOverlayRef}
          className="menu-overlay"
          onMouseEnter={handleMenuMouseEnter}
          onMouseLeave={handleMenuMouseLeave}
        >
          <div className="wrap">
            <div
              className="nari-mega-menu"
              style={{
                background: "#ffffff",
                borderRadius: "0 0 8px 8px",
                boxShadow: "0 14px 36px rgba(0,0,0,0.18)",
                border: "1px solid #e5e7eb",
                overflow: "hidden",
                minHeight: 410,
              }}
            >
              {/* Left Column: 16 Root Categories */}
              <div
                style={{
                  background: "#faf5f0",
                  borderRight: "1px solid #e5e7eb",
                  padding: "8px 0",
                  maxHeight: 460,
                  overflowY: "auto",
                }}
              >
                <div
                  style={{
                    padding: "6px 14px 8px",
                    fontSize: 11,
                    fontWeight: 800,
                    textTransform: "uppercase",
                    color: "#3d2e24",
                    letterSpacing: 0.4,
                    borderBottom: "1px solid #ebd6c4",
                  }}
                >
                  Sức Khỏe - Làm Đẹp
                </div>
                {uiData.megaMenu.map((cat) => {
                  const isActive = cat.slug === activeCategory?.slug;
                  return (
                    <Link
                      key={cat.slug}
                      href={cat.href}
                      onMouseEnter={() => setActiveCatSlug(cat.slug)}
                      onClick={() => setMenu(false)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "8px 14px",
                        fontSize: 13,
                        fontWeight: isActive ? 700 : 500,
                        color: isActive ? "#b86b4b" : "#1f2937",
                        background: isActive ? "#ffffff" : "transparent",
                        borderLeft: isActive
                          ? "3px solid #b86b4b"
                          : "3px solid transparent",
                        textDecoration: "none",
                      }}
                    >
                      <span>{cat.name}</span>
                      <ChevronRight
                        size={14}
                        style={{
                          color: isActive ? "#b86b4b" : "#9ca3af",
                        }}
                      />
                    </Link>
                  );
                })}
              </div>

              {/* Center Column: Subcategory & Service Groups for Hovered Root Category */}
              {activeCategory && (
                <div
                  className="nari-mega-menu-sub"
                  style={{
                    padding: "16px 20px",
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        paddingBottom: 10,
                        marginBottom: 14,
                        borderBottom: "1px solid #f0f2f4",
                      }}
                    >
                      <Link
                        href={activeCategory.href}
                        onClick={() => setMenu(false)}
                        style={{
                          fontSize: 16,
                          fontWeight: 800,
                          color: "#3d2e24",
                          textDecoration: "none",
                        }}
                      >
                        {activeCategory.name}
                      </Link>
                      <Link
                        href={activeCategory.href}
                        onClick={() => setMenu(false)}
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: "#b86b4b",
                          textDecoration: "none",
                        }}
                      >
                        Xem tất cả {activeCategory.name} ›
                      </Link>
                    </div>

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                        gap: 18,
                      }}
                    >
                      {activeCategory.groups.map((grp) => (
                        <div key={grp.title}>
                          <Link
                            href={grp.href}
                            onClick={() => setMenu(false)}
                            style={{
                              display: "block",
                              fontSize: 13,
                              fontWeight: 700,
                              color: "#111827",
                              marginBottom: 8,
                              textDecoration: "none",
                            }}
                          >
                            {grp.title}
                          </Link>
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 6,
                            }}
                          >
                            {grp.items.map((item) => (
                              <Link
                                key={item.label + item.href}
                                href={item.href}
                                onClick={() => setMenu(false)}
                                style={{
                                  fontSize: 12,
                                  color: "#4b5563",
                                  textDecoration: "none",
                                }}
                              >
                                {item.label}
                              </Link>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Bottom Promo Bar inside Mega Menu */}
                  <div
                    style={{
                      marginTop: 18,
                      padding: "10px 14px",
                      borderRadius: 6,
                      background: "#fff7ed",
                      border: "1px dashed #fdba74",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontSize: 12,
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        color: "#b86b4b",
                        fontWeight: 700,
                      }}
                    >
                      <Flame size={15} />
                      Cam kết 100% Chính Hãng — Giao nhanh NariNow 2H tại Hệ thống cửa hàng Nari Home
                    </span>
                    <Link
                      href="/deals-dang-dien-ra.html"
                      onClick={() => setMenu(false)}
                      style={{
                        fontWeight: 700,
                        color: "#b86b4b",
                        textDecoration: "underline",
                      }}
                    >
                      Săn Nari Deal ngay ›
                    </Link>
                  </div>
                </div>
              )}

              {/* Right Column: Featured Brand Logos for Hovered Category */}
              {activeCategory && (
                <div
                  className="nari-mega-menu-promo"
                  style={{
                    background: "#fcfdfd",
                    borderLeft: "1px solid #e5e7eb",
                    padding: "16px 14px",
                  }}
                >
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      color: "#3d2e24",
                      textTransform: "uppercase",
                      marginBottom: 10,
                    }}
                  >
                    Thương hiệu nổi bật
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                      gap: 8,
                    }}
                  >
                    {activeCategory.featuredBrands.map((brand) => (
                      <Link
                        key={brand.name}
                        href={brand.href}
                        onClick={() => setMenu(false)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          height: 48,
                          background: "#ffffff",
                          border: "1px solid #e5e7eb",
                          borderRadius: 6,
                          padding: 6,
                          textDecoration: "none",
                        }}
                      >
                        {brand.logo ? (
                          <Image
                            src={brand.logo}
                            alt={brand.name}
                            width={84}
                            height={32}
                            unoptimized
                            style={{
                              maxHeight: 28,
                              width: "auto",
                              objectFit: "contain",
                            }}
                          />
                        ) : (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              color: "#3d2e24",
                            }}
                          >
                            {brand.name}
                          </span>
                        )}
                      </Link>
                    ))}
                  </div>
                  <Link
                    href="/thuong-hieu"
                    onClick={() => setMenu(false)}
                    style={{
                      display: "block",
                      textAlign: "center",
                      marginTop: 12,
                      padding: "7px 10px",
                      borderRadius: 5,
                      background: "#3d2e24",
                      color: "#ffffff",
                      fontSize: 12,
                      fontWeight: 700,
                      textDecoration: "none",
                    }}
                  >
                    Xem tất cả thương hiệu ›
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {panel === "account" ? (
        <AccountDialog
          onClose={() => setPanel(null)}
          capabilities={capabilities}
          onLoggedOut={() => {
            invalidateSessionCapabilitiesCache();
            setCartServerSyncEnabled(false);
          }}
        />
      ) : (
        panel === "location" && (
          <LocationDialog onClose={() => setPanel(null)} />
        )
      )}
      <StorefrontCartDrawer />
    </>
  );
}
