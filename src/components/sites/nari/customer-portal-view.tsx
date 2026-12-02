"use client";

import {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  User,
  ShoppingBag,
  MapPin,
  Award,
  AlertCircle,
  ShieldCheck,
  LogOut,
  CheckCircle2,
  Tag,
  Heart,
  HelpCircle,
  RefreshCw,
  ChevronRight,
  ChevronDown,
  Crown,
  Sparkles,
  ExternalLink,
  Phone,
  Mail,
  QrCode,
  Copy,
  Check,
  Lock,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Star,
  ShoppingCart,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";
import { Header } from "@/components/sites/nari/header";
import { Footer } from "@/components/sites/nari/footer";
import { LocationDialog } from "@/components/sites/nari/location-dialog";
import {
  EmptyStateCard,
  KpiStatCard,
  SectionCard,
  StatusBadge,
  type StatusTone,
} from "@/components/sites/nari/portal/portal-ui";
import type {
  CustomerLoyaltySummary,
  CustomerPortalOrder,
  CustomerProfileRecord,
} from "@/lib/customer-types";
import type { ErpOrderStatus, PaymentStatus, UserTier } from "@/lib/erp-types";
import {
  VIETNAM_LOCATIONS,
  getCustomerMenuLinks,
  readLocation,
  clearLocation,
  formatLocationShort,
  isNariNowDistrict,
  LOCATION_CHANGE_EVENT,
} from "@/lib/campaigns-location";
import { addToCart, readCart } from "@/lib/cart";
import { findCatalogProduct, money } from "@/lib/catalog";
import { getNewArrivals } from "@/lib/new-arrivals";
import { AUTH_CHANGE_EVENT, clearAuthSession } from "@/lib/auth";
import { logoutProviderSession } from "@/lib/session-capabilities";

interface CustomerAddressItem {
  id: string;
  label: string;
  recipientName: string;
  recipientPhone: string;
  province: string;
  district: string;
  ward: string;
  streetAddress: string;
  fullAddress: string;
  isDefault: boolean;
}

interface CustomerWishlistEntry {
  productSlug: string;
  createdAt: string;
}

interface WishlistProductMeta {
  slug: string;
  name: string;
  brand: string;
  price: number | null;
  image?: string;
}

interface LoyaltyLedgerItem {
  id: string;
  orderId: string | null;
  deltaPoints: number;
  balanceAfter: number;
  reason: string;
  createdAt: string;
}

interface PortalVoucherItem {
  id: string;
  code: string;
  title: string;
  description: string;
  discountType: "percent" | "fixed";
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  usageLimit: number | null;
  usedCount: number;
  endsAt: string | null;
}

interface RewardCatalogItem {
  id: string;
  title: string;
  description: string;
  pointsCost: number;
  discountAmount: number;
  minOrderAmount: number;
  validDays: number;
}

const DEFAULT_LOCATION_SHORT = "Chọn khu vực của bạn";

const DEFAULT_LOYALTY_SUMMARY: CustomerLoyaltySummary = {
  tier: "Member",
  points: 0,
  nextTier: "Silver",
  pointsToNextTier: 500,
  totalSpent: 0,
  ordersCount: 0,
};

const DEFAULT_REWARD_CATALOG: RewardCatalogItem[] = [
  {
    id: "REWARD_25K",
    title: "Voucher giảm 25.000₫",
    description: "Áp dụng cho đơn hàng từ 150.000₫ (hiệu lực 90 ngày, dùng 1 lần).",
    pointsCost: 50,
    discountAmount: 25_000,
    minOrderAmount: 150_000,
    validDays: 90,
  },
  {
    id: "REWARD_50K",
    title: "Voucher giảm 50.000₫",
    description: "Áp dụng cho đơn hàng từ 250.000₫ (hiệu lực 90 ngày, dùng 1 lần).",
    pointsCost: 100,
    discountAmount: 50_000,
    minOrderAmount: 250_000,
    validDays: 90,
  },
  {
    id: "REWARD_100K",
    title: "Voucher giảm 100.000₫",
    description: "Áp dụng cho đơn hàng từ 450.000₫ (hiệu lực 90 ngày, dùng 1 lần).",
    pointsCost: 200,
    discountAmount: 100_000,
    minOrderAmount: 450_000,
    validDays: 90,
  },
];

const PORTAL_CACHE_TTL_MS = 60_000;

let portalDataCache: {
  profile: CustomerProfileRecord | null;
  orders: CustomerPortalOrder[];
  loyalty: CustomerLoyaltySummary;
  fetchedAt: number;
} | null = null;

let addressesTabCache: {
  items: CustomerAddressItem[];
  fetchedAt: number;
} | null = null;

let wishlistTabCache: {
  items: CustomerWishlistEntry[];
  metaMap: Record<string, WishlistProductMeta>;
  fetchedAt: number;
} | null = null;

let loyaltyTabCache: {
  ledger: LoyaltyLedgerItem[];
  vndPerPoint: number;
  catalog: RewardCatalogItem[];
  fetchedAt: number;
} | null = null;

let vouchersTabCache: {
  items: PortalVoucherItem[];
  fetchedAt: number;
} | null = null;

function isCacheFresh(fetchedAt: number): boolean {
  return Date.now() - fetchedAt < PORTAL_CACHE_TTL_MS;
}

function getFreshPortalCache() {
  if (typeof window === "undefined") return null;
  return portalDataCache && isCacheFresh(portalDataCache.fetchedAt) ? portalDataCache : null;
}

function getFreshAddressesCache() {
  if (typeof window === "undefined") return null;
  return addressesTabCache && isCacheFresh(addressesTabCache.fetchedAt) ? addressesTabCache : null;
}

function getFreshWishlistCache() {
  if (typeof window === "undefined") return null;
  return wishlistTabCache && isCacheFresh(wishlistTabCache.fetchedAt) ? wishlistTabCache : null;
}

function getFreshLoyaltyCache() {
  if (typeof window === "undefined") return null;
  return loyaltyTabCache && isCacheFresh(loyaltyTabCache.fetchedAt) ? loyaltyTabCache : null;
}

function getFreshVouchersCache() {
  if (typeof window === "undefined") return null;
  return vouchersTabCache && isCacheFresh(vouchersTabCache.fetchedAt) ? vouchersTabCache : null;
}

function writePortalDataCache(entry: {
  profile: CustomerProfileRecord | null;
  orders: CustomerPortalOrder[];
  loyalty: CustomerLoyaltySummary;
}): void {
  portalDataCache = { ...entry, fetchedAt: Date.now() };
}

function patchPortalDataCache(
  patch: Partial<{
    profile: CustomerProfileRecord | null;
    orders: CustomerPortalOrder[];
    loyalty: CustomerLoyaltySummary;
  }>,
  fallback?: {
    profile: CustomerProfileRecord | null;
    orders: CustomerPortalOrder[];
    loyalty: CustomerLoyaltySummary;
  },
): void {
  if (portalDataCache) {
    portalDataCache = {
      ...portalDataCache,
      ...patch,
      fetchedAt: Date.now(),
    };
  } else if (fallback) {
    portalDataCache = {
      ...fallback,
      ...patch,
      fetchedAt: Date.now(),
    };
  }
}

function writeAddressesTabCache(items: CustomerAddressItem[]): void {
  addressesTabCache = { items, fetchedAt: Date.now() };
}

function clearAddressesTabCache(): void {
  addressesTabCache = null;
}

function writeWishlistTabCache(
  items: CustomerWishlistEntry[],
  metaMap: Record<string, WishlistProductMeta>,
): void {
  wishlistTabCache = { items, metaMap: { ...metaMap }, fetchedAt: Date.now() };
}

function clearWishlistTabCache(): void {
  wishlistTabCache = null;
}

function writeLoyaltyTabCache(entry: {
  ledger: LoyaltyLedgerItem[];
  vndPerPoint: number;
  catalog: RewardCatalogItem[];
}): void {
  loyaltyTabCache = { ...entry, fetchedAt: Date.now() };
}

function clearLoyaltyTabCache(): void {
  loyaltyTabCache = null;
}

function writeVouchersTabCache(items: PortalVoucherItem[]): void {
  vouchersTabCache = { items, fetchedAt: Date.now() };
}

function clearVouchersTabCache(): void {
  vouchersTabCache = null;
}

export function clearCustomerPortalCaches(): void {
  portalDataCache = null;
  addressesTabCache = null;
  wishlistTabCache = null;
  loyaltyTabCache = null;
  vouchersTabCache = null;
}

let authCacheListenerBound = false;

function ensureAuthCacheInvalidationListener(): void {
  if (typeof window === "undefined" || authCacheListenerBound) return;
  authCacheListenerBound = true;
  window.addEventListener(AUTH_CHANGE_EVENT, () => {
    clearCustomerPortalCaches();
  });
}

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

function subscribeUserLocationShort(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(LOCATION_CHANGE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(LOCATION_CHANGE_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function getUserLocationShortSnapshot(): string {
  return formatLocationShort(readLocation());
}

function getUserLocationShortServerSnapshot(): string {
  return DEFAULT_LOCATION_SHORT;
}

const LOCAL_WISHLIST_KEYS = ["nari-wishlist", "nari-favorites"] as const;

function readLocalFavoriteSlugs(): string[] {
  if (typeof window === "undefined") return [];
  const slugs = new Set<string>();
  for (const storageKey of LOCAL_WISHLIST_KEYS) {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      for (const entry of parsed) {
        if (typeof entry === "string" && entry.trim()) {
          slugs.add(entry.trim().toLowerCase());
        } else if (entry && typeof entry === "object") {
          const obj = entry as Record<string, unknown>;
          const candidate =
            typeof obj.productSlug === "string"
              ? obj.productSlug
              : typeof obj.slug === "string"
                ? obj.slug
                : "";
          if (candidate.trim()) slugs.add(candidate.trim().toLowerCase());
        }
      }
    } catch {
      // Ignore malformed local favorites
    }
  }
  return Array.from(slugs);
}

function removeLocalFavoriteSlug(slug: string): void {
  if (typeof window === "undefined") return;
  const target = slug.trim().toLowerCase();
  for (const storageKey of LOCAL_WISHLIST_KEYS) {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      const next = parsed.filter((entry) => {
        if (typeof entry === "string") return entry.trim().toLowerCase() !== target;
        if (entry && typeof entry === "object") {
          const obj = entry as Record<string, unknown>;
          const candidate =
            typeof obj.productSlug === "string"
              ? obj.productSlug
              : typeof obj.slug === "string"
                ? obj.slug
                : "";
          return candidate.trim().toLowerCase() !== target;
        }
        return true;
      });
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
  }
}

function formatDateShort(iso: string | null): string {
  if (!iso) return "Không giới hạn";
  const d = new Date(iso);
  if (!Number.isFinite(d.valueOf())) return iso;
  return d.toLocaleDateString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function humanizeSlug(slug: string): string {
  return slug
    .replace(/\.html$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function resolveLocalProductMeta(slug: string): WishlistProductMeta | null {
  const catalogMatch = findCatalogProduct(slug);
  if (catalogMatch) {
    return {
      slug: catalogMatch.slug,
      name: catalogMatch.name,
      brand: catalogMatch.brand,
      price: catalogMatch.price,
      image: catalogMatch.image,
    };
  }
  const arrivalMatch = getNewArrivals().find((item) => item.slug === slug);
  if (arrivalMatch) {
    return {
      slug: arrivalMatch.slug,
      name: arrivalMatch.name,
      brand: arrivalMatch.brand,
      price: arrivalMatch.numericPrice,
      image: arrivalMatch.detail?.images[0] || arrivalMatch.image,
    };
  }
  return null;
}

function parseAddressesPayload(raw: unknown): CustomerAddressItem[] {
  if (!Array.isArray(raw)) return [];
  const items: CustomerAddressItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    if (typeof obj.id !== "string" || !obj.id) continue;
    items.push({
      id: obj.id,
      label: typeof obj.label === "string" && obj.label ? obj.label : "Nhà riêng",
      recipientName: typeof obj.recipientName === "string" ? obj.recipientName : "",
      recipientPhone: typeof obj.recipientPhone === "string" ? obj.recipientPhone : "",
      province: typeof obj.province === "string" ? obj.province : "",
      district: typeof obj.district === "string" ? obj.district : "",
      ward: typeof obj.ward === "string" ? obj.ward : "",
      streetAddress: typeof obj.streetAddress === "string" ? obj.streetAddress : "",
      fullAddress: typeof obj.fullAddress === "string" ? obj.fullAddress : "",
      isDefault: obj.isDefault === true,
    });
  }
  return items;
}

function parseWishlistPayload(raw: unknown): CustomerWishlistEntry[] {
  if (!Array.isArray(raw)) return [];
  const items: CustomerWishlistEntry[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const slug =
      typeof obj.productSlug === "string"
        ? obj.productSlug
        : typeof obj.slug === "string"
          ? obj.slug
          : "";
    if (!slug) continue;
    items.push({
      productSlug: slug,
      createdAt: typeof obj.createdAt === "string" ? obj.createdAt : "",
    });
  }
  return items;
}

function parseLoyaltyLedgerPayload(raw: unknown): LoyaltyLedgerItem[] {
  if (!Array.isArray(raw)) return [];
  const items: LoyaltyLedgerItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    if (typeof obj.id !== "string" || !obj.id) continue;
    items.push({
      id: obj.id,
      orderId: typeof obj.orderId === "string" ? obj.orderId : null,
      deltaPoints: typeof obj.deltaPoints === "number" ? obj.deltaPoints : 0,
      balanceAfter: typeof obj.balanceAfter === "number" ? obj.balanceAfter : 0,
      reason: typeof obj.reason === "string" ? obj.reason : "Cập nhật điểm thưởng",
      createdAt: typeof obj.createdAt === "string" ? obj.createdAt : "",
    });
  }
  return items;
}

function parseVouchersPayload(raw: unknown): PortalVoucherItem[] {
  if (!Array.isArray(raw)) return [];
  const items: PortalVoucherItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    if (typeof obj.code !== "string" || !obj.code) continue;
    items.push({
      id: typeof obj.id === "string" ? obj.id : obj.code,
      code: obj.code,
      title: typeof obj.title === "string" ? obj.title : obj.code,
      description: typeof obj.description === "string" ? obj.description : "",
      discountType: obj.discountType === "percent" ? "percent" : "fixed",
      discountValue: typeof obj.discountValue === "number" ? obj.discountValue : 0,
      maxDiscountAmount:
        typeof obj.maxDiscountAmount === "number" ? obj.maxDiscountAmount : null,
      minOrderAmount: typeof obj.minOrderAmount === "number" ? obj.minOrderAmount : 0,
      usageLimit: typeof obj.usageLimit === "number" ? obj.usageLimit : null,
      usedCount: typeof obj.usedCount === "number" ? obj.usedCount : 0,
      endsAt: typeof obj.endsAt === "string" ? obj.endsAt : null,
    });
  }
  return items;
}

interface CustomerPortalViewProps {
  initialSection?: string;
  section?: string;
}

interface TierMilestone {
  tier: UserTier;
  rangeLabel: string;
  minPoints: number;
  benefit: string;
}

const TIER_MILESTONES: readonly TierMilestone[] = [
  {
    tier: "Member",
    rangeLabel: "0 – 499 điểm",
    minPoints: 0,
    benefit: "Tích điểm tự động trên mỗi đơn hàng chính hãng tại Nari Home.",
  },
  {
    tier: "Silver",
    rangeLabel: "500 – 1.499 điểm",
    minPoints: 500,
    benefit: "Ưu tiên xử lý đơn hàng và nhận thông báo sớm các đợt Nari Deals.",
  },
  {
    tier: "Gold",
    rangeLabel: "1.500 – 2.999 điểm",
    minPoints: 1500,
    benefit: "Đặc quyền quà tặng định kỳ và hỗ trợ ưu tiên giao nhanh NariNow 2H.",
  },
  {
    tier: "Diamond",
    rangeLabel: "Từ 3.000 điểm",
    minPoints: 3000,
    benefit: "Hạng thành viên cao nhất với đặc quyền chăm sóc khách hàng VIP.",
  },
];

const TIER_BADGE_STYLES: Record<UserTier, string> = {
  Member: "border-[#d8b89c]/40 bg-white/10 text-[#f6ece3]",
  Silver: "border-slate-200/40 bg-slate-100/15 text-slate-100",
  Gold: "border-amber-300/50 bg-amber-300/20 text-amber-200",
  Diamond: "border-[#e6d5c5]/60 bg-[#9e7656]/35 text-[#fff7ed]",
};

const VIETQR_BANK_ID = process.env.NEXT_PUBLIC_VIETQR_BANK_ID?.trim() || "MB";
const VIETQR_ACCOUNT_NO = process.env.NEXT_PUBLIC_VIETQR_ACCOUNT_NO?.trim() || "0901234567";
const VIETQR_ACCOUNT_NAME =
  process.env.NEXT_PUBLIC_VIETQR_ACCOUNT_NAME?.trim() || "CONG TY CO PHAN MY PHAM NARI HOME";
const VIETQR_TEMPLATE = process.env.NEXT_PUBLIC_VIETQR_TEMPLATE?.trim() || "compact2";

function buildOrderVietQrUrl(orderCode: string, amount: number): string {
  const addInfo = encodeURIComponent(orderCode);
  const encodedName = encodeURIComponent(VIETQR_ACCOUNT_NAME);
  return `https://img.vietqr.io/image/${VIETQR_BANK_ID}-${VIETQR_ACCOUNT_NO}-${VIETQR_TEMPLATE}.png?amount=${amount}&addInfo=${addInfo}&accountName=${encodedName}`;
}

function formatDateTime(iso: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (!Number.isFinite(d.valueOf())) return iso;
  return d.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function getOrderStatusTone(status: ErpOrderStatus): StatusTone {
  switch (status) {
    case "delivered":
      return "success";
    case "cancelled":
    case "returned":
      return "danger";
    case "pending":
      return "warning";
    case "confirmed":
    case "packing":
    case "shipping":
      return "info";
    default:
      return "neutral";
  }
}

function getPaymentStatusMeta(paymentStatus: PaymentStatus): { label: string; tone: StatusTone } {
  if (paymentStatus === "paid") {
    return { label: "Đã thanh toán", tone: "success" };
  }
  if (paymentStatus === "refunded") {
    return { label: "Đã hoàn tiền", tone: "warning" };
  }
  return { label: "Chưa thanh toán", tone: "neutral" };
}

function getTierProgress(loyalty: CustomerLoyaltySummary): {
  percent: number;
  targetPoints: number | null;
} {
  if (!loyalty.nextTier) {
    return { percent: 100, targetPoints: null };
  }
  const targetPoints =
    loyalty.tier === "Member"
      ? 500
      : loyalty.tier === "Silver"
        ? 1500
        : loyalty.tier === "Gold"
          ? 3000
          : null;
  if (!targetPoints) {
    return { percent: 100, targetPoints: null };
  }
  const startPoints =
    loyalty.tier === "Member" ? 0 : loyalty.tier === "Silver" ? 500 : 1500;
  const span = Math.max(1, targetPoints - startPoints);
  const ratio = (loyalty.points - startPoints) / span;
  const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  return { percent, targetPoints };
}

function getMenuIcon(key: string) {
  switch (key) {
    case "tai-khoan":
      return User;
    case "don-hang":
      return ShoppingBag;
    case "so-dia-chi":
      return MapPin;
    case "uu-dai":
      return Tag;
    case "yeu-thich":
      return Heart;
    case "hoi-dap":
      return HelpCircle;
    default:
      return Award;
  }
}

export function CustomerPortalView({ initialSection = "tai-khoan", section }: CustomerPortalViewProps) {
  const router = useRouter();
  const normalizedSection = section === "dia-chi" ? "so-dia-chi" : section;
  const targetSection = normalizedSection || initialSection;
  const [activeSectionState, setActiveSectionState] = useState<string | null>(null);
  const [prevTargetSection, setPrevTargetSection] = useState(targetSection);

  if (targetSection !== prevTargetSection) {
    setPrevTargetSection(targetSection);
    setActiveSectionState(targetSection);
  }

  const activeSection = activeSectionState ?? targetSection;
  const setActiveSection = (s: string) => setActiveSectionState(s);

  const [initialCaches] = useState(() => ({
    portal: getFreshPortalCache(),
    addresses: getFreshAddressesCache(),
    wishlist: getFreshWishlistCache(),
    loyalty: getFreshLoyaltyCache(),
    vouchers: getFreshVouchersCache(),
  }));

  const [showLocationModal, setShowLocationModal] = useState(false);
  const userLocationShort = useSyncExternalStore(
    subscribeUserLocationShort,
    getUserLocationShortSnapshot,
    getUserLocationShortServerSnapshot,
  );
  const cartCount = useSyncExternalStore(
    subscribeCartCount,
    getCartCountSnapshot,
    getCartCountServerSnapshot,
  );

  const [loading, setLoading] = useState(() => !initialCaches.portal?.profile);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [profile, setProfile] = useState<CustomerProfileRecord | null>(
    () => initialCaches.portal?.profile ?? null,
  );
  const [orders, setOrders] = useState<CustomerPortalOrder[]>(
    () => initialCaches.portal?.orders ?? [],
  );
  const [cancellingOrderCode, setCancellingOrderCode] = useState<string | null>(null);
  const [loyalty, setLoyalty] = useState<CustomerLoyaltySummary>(
    () => initialCaches.portal?.loyalty ?? DEFAULT_LOYALTY_SUMMARY,
  );

  const [fullNameInput, setFullNameInput] = useState(
    () => initialCaches.portal?.profile?.fullName || "",
  );
  const [phoneInput, setPhoneInput] = useState(
    () => initialCaches.portal?.profile?.phone || "",
  );
  const [addressInput, setAddressInput] = useState(
    () => initialCaches.portal?.profile?.defaultAddress || "",
  );
  const [saving, setSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState("");
  const [saveErrorMsg, setSaveErrorMsg] = useState("");
  const [faqOpen, setFaqOpen] = useState<number | null>(0);
  const [expandedQrOrderCode, setExpandedQrOrderCode] = useState<string | null>(null);
  const [copiedOrderCode, setCopiedOrderCode] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [currentPasswordInput, setCurrentPasswordInput] = useState("");
  const [newPasswordInput, setNewPasswordInput] = useState("");
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordSuccessMsg, setPasswordSuccessMsg] = useState("");
  const [passwordErrorMsg, setPasswordErrorMsg] = useState("");

  // Tab: so-dia-chi (3-level address book synced with PostgreSQL)
  const [addresses, setAddresses] = useState<CustomerAddressItem[]>(
    () => initialCaches.addresses?.items ?? [],
  );
  const [addressesLoaded, setAddressesLoaded] = useState(() => Boolean(initialCaches.addresses));
  const [addressesError, setAddressesError] = useState("");
  const [showAddAddressForm, setShowAddAddressForm] = useState(false);
  const [addrLabelInput, setAddrLabelInput] = useState("Nhà riêng");
  const [addrRecipientName, setAddrRecipientName] = useState("");
  const [addrRecipientPhone, setAddrRecipientPhone] = useState("");
  const [addrProvince, setAddrProvince] = useState("");
  const [addrDistrict, setAddrDistrict] = useState("");
  const [addrWard, setAddrWard] = useState("");
  const [addrStreet, setAddrStreet] = useState("");
  const [addrIsDefault, setAddrIsDefault] = useState(false);
  const [addressMutationBusy, setAddressMutationBusy] = useState(false);
  const [addressActionId, setAddressActionId] = useState<string | null>(null);

  // Tab: yeu-thich (Wishlist synced with PostgreSQL + merged local favorites)
  const [wishlistItems, setWishlistItems] = useState<CustomerWishlistEntry[]>(
    () => initialCaches.wishlist?.items ?? [],
  );
  const [wishlistLoaded, setWishlistLoaded] = useState(() => Boolean(initialCaches.wishlist));
  const [wishlistError, setWishlistError] = useState("");
  const [wishlistMetaMap, setWishlistMetaMap] = useState<Record<string, WishlistProductMeta>>(
    () => initialCaches.wishlist?.metaMap ?? {},
  );
  const [removingWishlistSlug, setRemovingWishlistSlug] = useState<string | null>(null);

  // Tab: diem-thuong (Loyalty ledger & tier summary from /api/customer/loyalty)
  const [loyaltyLedger, setLoyaltyLedger] = useState<LoyaltyLedgerItem[]>(
    () => initialCaches.loyalty?.ledger ?? [],
  );
  const [loyaltyVndPerPoint, setLoyaltyVndPerPoint] = useState<number>(
    () => initialCaches.loyalty?.vndPerPoint ?? 10_000,
  );
  const [loyaltyLedgerLoaded, setLoyaltyLedgerLoaded] = useState(
    () => Boolean(initialCaches.loyalty),
  );
  const [loyaltyLedgerError, setLoyaltyLedgerError] = useState("");
  const [rewardCatalog, setRewardCatalog] = useState<RewardCatalogItem[]>(
    () => initialCaches.loyalty?.catalog ?? DEFAULT_REWARD_CATALOG,
  );
  const [redeemingRewardId, setRedeemingRewardId] = useState<string | null>(null);
  const [redeemError, setRedeemError] = useState("");
  const [redeemedVoucher, setRedeemedVoucher] = useState<{
    code: string;
    title: string;
    discountAmount: number;
    minOrderAmount: number;
    expiresAt: string;
  } | null>(null);

  // Tab: uu-dai (Public active vouchers from PostgreSQL /api/vouchers)
  const [vouchers, setVouchers] = useState<PortalVoucherItem[]>(
    () => initialCaches.vouchers?.items ?? [],
  );
  const [vouchersLoaded, setVouchersLoaded] = useState(() => Boolean(initialCaches.vouchers));
  const [vouchersError, setVouchersError] = useState("");
  const [copiedVoucherCode, setCopiedVoucherCode] = useState<string | null>(null);
  const voucherCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const faqs = useMemo(
    () => [
      {
        q: "Chính sách giao hàng siêu tốc NariNow 2H của Nari Home là gì?",
        a: "Dịch vụ NariNow 2H hỗ trợ giao nhanh trong vòng 2 giờ tại các khu vực nội thành có chi nhánh hỗ trợ. Đơn từ 90.000₫ được miễn phí vận chuyển NariNow 2H.",
      },
      {
        q: "Tôi có thể tra cứu đơn hàng chưa đăng nhập không?",
        a: "Có, bạn có thể tra cứu trạng thái đơn hàng bằng mã đơn và số điện thoại người nhận tại /tra-cuu-don-hang.",
      },
      {
        q: "Điểm Nari Rewards được quản lý như thế nào?",
        a: "Hạng thẻ (Member, Silver, Gold, Diamond) và điểm thưởng được lưu trữ và xác thực trên máy chủ PostgreSQL.",
      },
    ],
    [],
  );

  const menuLinks = useMemo(() => getCustomerMenuLinks(), []);
  const tierProgress = useMemo(() => getTierProgress(loyalty), [loyalty]);

  const activeSectionRef = useRef(activeSection);
  useEffect(() => {
    activeSectionRef.current = activeSection;
  }, [activeSection]);

  const hasVisibleProfileRef = useRef(Boolean(initialCaches.portal?.profile));
  useEffect(() => {
    hasVisibleProfileRef.current = Boolean(profile);
  }, [profile]);

  const fetchPortalData = useCallback(
    async (options?: { force?: boolean; silent?: boolean; signal?: AbortSignal }) => {
      const force = options?.force === true;
      if (!force && getFreshPortalCache()?.profile) {
        return;
      }

      const silent = options?.silent === true || hasVisibleProfileRef.current;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
        setLoadError("");
      }

      try {
        const res = await fetch("/api/customer/portal", {
          cache: "no-store",
          signal: options?.signal,
        });
        if (options?.signal?.aborted) return;
        if (res.status === 401) {
          clearCustomerPortalCaches();
          router.push(
            `/dang-nhap?redirect=/khach-hang/${encodeURIComponent(activeSectionRef.current)}`,
          );
          return;
        }
        const data = await res.json();
        if (options?.signal?.aborted) return;
        if (!res.ok || !data.ok) {
          if (!hasVisibleProfileRef.current) {
            setLoadError(data.error || "Không thể tải thông tin tài khoản lúc này.");
          }
          return;
        }
        const nextProfile: CustomerProfileRecord | null = data.profile ?? null;
        const nextOrders: CustomerPortalOrder[] = Array.isArray(data.orders) ? data.orders : [];
        const nextLoyalty: CustomerLoyaltySummary = data.loyalty ?? DEFAULT_LOYALTY_SUMMARY;

        writePortalDataCache({
          profile: nextProfile,
          orders: nextOrders,
          loyalty: nextLoyalty,
        });

        setProfile(nextProfile);
        setOrders(nextOrders);
        setLoyalty(nextLoyalty);
        setLoadError("");
        if (nextProfile) {
          setFullNameInput(nextProfile.fullName || "");
          setPhoneInput(nextProfile.phone || "");
          setAddressInput(nextProfile.defaultAddress || "");
        }
      } catch {
        if (!options?.signal?.aborted && !hasVisibleProfileRef.current) {
          setLoadError("Không thể kết nối máy chủ để tải dữ liệu tài khoản.");
        }
      } finally {
        if (!options?.signal?.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [router],
  );

  useEffect(() => {
    ensureAuthCacheInvalidationListener();
    if (getFreshPortalCache()?.profile) {
      return;
    }
    const controller = new AbortController();
    void fetchPortalData({
      silent: hasVisibleProfileRef.current,
      signal: controller.signal,
    });
    return () => controller.abort();
  }, [activeSection, fetchPortalData]);

  useEffect(() => {
    const handleAuthChange = () => {
      clearCustomerPortalCaches();
    };
    window.addEventListener(AUTH_CHANGE_EVENT, handleAuthChange);
    return () => {
      window.removeEventListener(AUTH_CHANGE_EVENT, handleAuthChange);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (voucherCopyTimerRef.current) clearTimeout(voucherCopyTimerRef.current);
    };
  }, []);

  // Load 3-level address book from /api/customer/addresses when tab is active
  useEffect(() => {
    if (!profile || activeSection !== "so-dia-chi") return;
    if (getFreshAddressesCache()) return;
    const controller = new AbortController();

    fetch("/api/customer/addresses", { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const data: unknown = await res.json().catch(() => null);
        if (controller.signal.aborted) return;
        const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
        if (!res.ok || !obj?.ok) {
          setAddressesError(
            typeof obj?.error === "string" && obj.error
              ? obj.error
              : "Chưa thể tải sổ địa chỉ lúc này.",
          );
          setAddressesLoaded(true);
          return;
        }
        const parsed = parseAddressesPayload(obj.addresses);
        writeAddressesTabCache(parsed);
        setAddresses(parsed);
        setAddressesError("");
        setAddressesLoaded(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAddressesError("Không thể kết nối máy chủ để tải sổ địa chỉ.");
          setAddressesLoaded(true);
        }
      });

    return () => controller.abort();
  }, [profile, activeSection, refreshNonce]);

  // Load wishlist from /api/customer/wishlist and merge any local favorites
  useEffect(() => {
    if (!profile || activeSection !== "yeu-thich") return;
    if (getFreshWishlistCache()) return;
    const controller = new AbortController();

    async function loadWishlistAndMerge() {
      try {
        const res = await fetch("/api/customer/wishlist", {
          cache: "no-store",
          signal: controller.signal,
        });
        const data: unknown = await res.json().catch(() => null);
        if (controller.signal.aborted) return;
        const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
        const requestOk = Boolean(res.ok && obj?.ok);

        let dbItems: CustomerWishlistEntry[] = [];
        if (requestOk) {
          dbItems = parseWishlistPayload(obj?.items);
          setWishlistError("");
        } else {
          setWishlistError(
            typeof obj?.error === "string" && obj.error
              ? obj.error
              : "Không thể tải danh sách yêu thích lúc này.",
          );
        }

        const existingSlugs = new Set(dbItems.map((item) => item.productSlug.toLowerCase()));
        const localSlugs = readLocalFavoriteSlugs();
        const missingLocal = localSlugs.filter((slug) => !existingSlugs.has(slug));

        if (missingLocal.length > 0 && requestOk) {
          const syncedEntries: CustomerWishlistEntry[] = [];
          for (const slug of missingLocal.slice(0, 20)) {
            if (controller.signal.aborted) return;
            try {
              const postRes = await fetch("/api/customer/wishlist", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ productSlug: slug }),
                signal: controller.signal,
              });
              const postData: unknown = await postRes.json().catch(() => null);
              if (postRes.ok && postData && typeof postData === "object") {
                const postObj = postData as Record<string, unknown>;
                const itemObj =
                  postObj.item && typeof postObj.item === "object"
                    ? (postObj.item as Record<string, unknown>)
                    : null;
                syncedEntries.push({
                  productSlug:
                    typeof itemObj?.productSlug === "string" ? itemObj.productSlug : slug,
                  createdAt:
                    typeof itemObj?.createdAt === "string"
                      ? itemObj.createdAt
                      : new Date().toISOString(),
                });
                existingSlugs.add(slug);
              }
            } catch {
              // Ignore individual local favorite sync failures
            }
          }
          if (syncedEntries.length > 0) {
            dbItems = [...syncedEntries, ...dbItems];
          }
        } else if (missingLocal.length > 0 && !requestOk) {
          // Graceful local fallback if DB table isn't available yet
          const fallbackItems = missingLocal.map((slug) => ({
            productSlug: slug,
            createdAt: "",
          }));
          dbItems = [...dbItems, ...fallbackItems];
        }

        if (controller.signal.aborted) return;
        setWishlistItems(dbItems);
        setWishlistLoaded(true);

        // Enrich product details for each wishlist slug
        const nextMeta: Record<string, WishlistProductMeta> = {};
        const slugsToFetch: string[] = [];
        for (const item of dbItems) {
          const localMeta = resolveLocalProductMeta(item.productSlug);
          if (localMeta) {
            nextMeta[item.productSlug] = localMeta;
          } else {
            slugsToFetch.push(item.productSlug);
          }
        }
        const mergedMeta: Record<string, WishlistProductMeta> = {
          ...(wishlistTabCache?.metaMap ?? {}),
          ...nextMeta,
        };
        if (Object.keys(nextMeta).length > 0) {
          setWishlistMetaMap((prev) => ({ ...prev, ...nextMeta }));
        }
        if (requestOk) {
          writeWishlistTabCache(dbItems, mergedMeta);
        }

        if (slugsToFetch.length > 0) {
          const fetchedResults = await Promise.all(
            slugsToFetch.slice(0, 16).map(async (slug) => {
              try {
                const prodRes = await fetch(`/api/products/${encodeURIComponent(slug)}`, {
                  cache: "no-store",
                  signal: controller.signal,
                });
                if (!prodRes.ok) return null;
                const prodData: unknown = await prodRes.json().catch(() => null);
                if (!prodData || typeof prodData !== "object") return null;
                const prodObj = prodData as Record<string, unknown>;
                const detail =
                  prodObj.product && typeof prodObj.product === "object"
                    ? (prodObj.product as Record<string, unknown>)
                    : prodObj;
                if (typeof detail.name !== "string" || !detail.name) return null;
                const imagesArr = Array.isArray(detail.images) ? detail.images : [];
                const firstImage =
                  typeof detail.image === "string" && detail.image
                    ? detail.image
                    : typeof imagesArr[0] === "string"
                      ? imagesArr[0]
                      : undefined;
                return {
                  slug,
                  name: detail.name,
                  brand: typeof detail.brand === "string" ? detail.brand : "Nari Home",
                  price: typeof detail.price === "number" ? detail.price : null,
                  image: firstImage,
                } satisfies WishlistProductMeta;
              } catch {
                return null;
              }
            }),
          );
          if (controller.signal.aborted) return;
          const fetchedMap: Record<string, WishlistProductMeta> = {};
          for (const entry of fetchedResults) {
            if (entry) fetchedMap[entry.slug] = entry;
          }
          if (Object.keys(fetchedMap).length > 0) {
            Object.assign(mergedMeta, fetchedMap);
            setWishlistMetaMap((prev) => ({ ...prev, ...fetchedMap }));
            if (requestOk) {
              writeWishlistTabCache(dbItems, mergedMeta);
            }
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          setWishlistError("Không thể kết nối máy chủ để tải danh sách yêu thích.");
          setWishlistLoaded(true);
        }
      }
    }

    void loadWishlistAndMerge();
    return () => controller.abort();
  }, [profile, activeSection, refreshNonce]);

  // Load loyalty tier details & ledger history from /api/customer/loyalty
  useEffect(() => {
    if (!profile || activeSection !== "diem-thuong") return;
    if (getFreshLoyaltyCache()) return;
    const controller = new AbortController();

    fetch("/api/customer/loyalty?limit=50", { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const data: unknown = await res.json().catch(() => null);
        if (controller.signal.aborted) return;
        const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
        if (!res.ok || !obj?.ok) {
          setLoyaltyLedgerError(
            typeof obj?.error === "string" && obj.error
              ? obj.error
              : "Không thể tải lịch sử điểm thưởng lúc này.",
          );
          setLoyaltyLedgerLoaded(true);
          return;
        }
        const loyaltyObj =
          obj.loyalty && typeof obj.loyalty === "object"
            ? (obj.loyalty as Record<string, unknown>)
            : null;
        let nextVndPerPoint = loyaltyTabCache?.vndPerPoint ?? 10_000;
        if (loyaltyObj) {
          setLoyalty((prev) => {
            const updated: CustomerLoyaltySummary = {
              ...prev,
              tier:
                loyaltyObj.tier === "Member" ||
                loyaltyObj.tier === "Silver" ||
                loyaltyObj.tier === "Gold" ||
                loyaltyObj.tier === "Diamond"
                  ? loyaltyObj.tier
                  : prev.tier,
              points: typeof loyaltyObj.points === "number" ? loyaltyObj.points : prev.points,
              nextTier:
                loyaltyObj.nextTier === null ||
                loyaltyObj.nextTier === "Member" ||
                loyaltyObj.nextTier === "Silver" ||
                loyaltyObj.nextTier === "Gold" ||
                loyaltyObj.nextTier === "Diamond"
                  ? loyaltyObj.nextTier
                  : prev.nextTier,
              pointsToNextTier:
                typeof loyaltyObj.pointsToNextTier === "number"
                  ? loyaltyObj.pointsToNextTier
                  : prev.pointsToNextTier,
            };
            patchPortalDataCache({ loyalty: updated });
            return updated;
          });
          if (typeof loyaltyObj.vndPerPoint === "number" && loyaltyObj.vndPerPoint > 0) {
            nextVndPerPoint = loyaltyObj.vndPerPoint;
            setLoyaltyVndPerPoint(nextVndPerPoint);
          }
        }
        let nextCatalog: RewardCatalogItem[] = loyaltyTabCache?.catalog ?? DEFAULT_REWARD_CATALOG;
        if (Array.isArray(obj.rewardCatalog) && obj.rewardCatalog.length > 0) {
          const parsedCatalog = obj.rewardCatalog
            .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object"))
            .map((entry) => ({
              id: typeof entry.id === "string" ? entry.id : "",
              title: typeof entry.title === "string" ? entry.title : "",
              description: typeof entry.description === "string" ? entry.description : "",
              pointsCost: typeof entry.pointsCost === "number" ? entry.pointsCost : 0,
              discountAmount: typeof entry.discountAmount === "number" ? entry.discountAmount : 0,
              minOrderAmount: typeof entry.minOrderAmount === "number" ? entry.minOrderAmount : 0,
              validDays: typeof entry.validDays === "number" ? entry.validDays : 90,
            }))
            .filter((entry) => entry.id && entry.pointsCost > 0);
          if (parsedCatalog.length > 0) {
            nextCatalog = parsedCatalog;
            setRewardCatalog(parsedCatalog);
          }
        }
        const nextLedger = parseLoyaltyLedgerPayload(obj.ledger);
        writeLoyaltyTabCache({
          ledger: nextLedger,
          vndPerPoint: nextVndPerPoint,
          catalog: nextCatalog,
        });
        setLoyaltyLedger(nextLedger);
        setLoyaltyLedgerError("");
        setLoyaltyLedgerLoaded(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoyaltyLedgerError("Không thể kết nối máy chủ để tải lịch sử điểm thưởng.");
          setLoyaltyLedgerLoaded(true);
        }
      });

    return () => controller.abort();
  }, [profile, activeSection, refreshNonce]);

  // Load active public vouchers from /api/vouchers when uu-dai tab is active
  useEffect(() => {
    if (activeSection !== "uu-dai") return;
    if (getFreshVouchersCache()) return;
    const controller = new AbortController();

    fetch("/api/vouchers", { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const data: unknown = await res.json().catch(() => null);
        if (controller.signal.aborted) return;
        const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
        if (!res.ok || !obj?.ok) {
          setVouchersError(
            typeof obj?.error === "string" && obj.error
              ? obj.error
              : "Không thể tải danh sách ưu đãi lúc này.",
          );
          setVouchersLoaded(true);
          return;
        }
        const parsed = parseVouchersPayload(obj.vouchers);
        writeVouchersTabCache(parsed);
        setVouchers(parsed);
        setVouchersError("");
        setVouchersLoaded(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setVouchersError("Không thể kết nối máy chủ để tải kho ưu đãi.");
          setVouchersLoaded(true);
        }
      });

    return () => controller.abort();
  }, [activeSection, refreshNonce]);

  function handleManualRefresh() {
    if (refreshing) return;
    if (activeSection === "so-dia-chi") {
      clearAddressesTabCache();
    } else if (activeSection === "yeu-thich") {
      clearWishlistTabCache();
    } else if (activeSection === "diem-thuong") {
      clearLoyaltyTabCache();
    } else if (activeSection === "uu-dai") {
      clearVouchersTabCache();
    }
    void fetchPortalData({ force: true, silent: true });
    setRefreshNonce((prev) => prev + 1);
  }

  function openAddAddressForm() {
    setAddrLabelInput("Nhà riêng");
    setAddrRecipientName(profile?.fullName || "");
    setAddrRecipientPhone(profile?.phone || "");
    setAddrProvince("");
    setAddrDistrict("");
    setAddrWard("");
    setAddrStreet("");
    setAddrIsDefault(addresses.length === 0);
    setShowAddAddressForm(true);
    setSaveSuccessMsg("");
    setSaveErrorMsg("");
  }

  async function handleCreateAddress(e: FormEvent) {
    e.preventDefault();
    if (addressMutationBusy) return;
    setAddressMutationBusy(true);
    setSaveSuccessMsg("");
    setSaveErrorMsg("");
    try {
      const res = await fetch("/api/customer/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: addrLabelInput.trim() || "Nhà riêng",
          recipientName: addrRecipientName.trim(),
          recipientPhone: addrRecipientPhone.trim(),
          province: addrProvince.trim(),
          district: addrDistrict.trim(),
          ward: addrWard.trim(),
          streetAddress: addrStreet.trim(),
          isDefault: addrIsDefault,
        }),
      });
      const data: unknown = await res.json().catch(() => null);
      const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
      if (!res.ok || !obj?.ok) {
        setSaveErrorMsg(
          typeof obj?.error === "string" && obj.error
            ? obj.error
            : "Không thể thêm địa chỉ giao hàng.",
        );
        return;
      }
      const createdList = parseAddressesPayload([obj.address]);
      if (createdList.length > 0) {
        const created = createdList[0];
        const updated = created.isDefault
          ? addresses.map((item) => ({ ...item, isDefault: false }))
          : addresses;
        const nextAddresses = created.isDefault ? [created, ...updated] : [...updated, created];
        setAddresses(nextAddresses);
        writeAddressesTabCache(nextAddresses);
      }
      setShowAddAddressForm(false);
      setSaveSuccessMsg(
        typeof obj.message === "string" ? obj.message : "Đã thêm địa chỉ giao hàng thành công.",
      );
    } catch {
      setSaveErrorMsg("Lỗi kết nối máy chủ khi lưu địa chỉ mới.");
    } finally {
      setAddressMutationBusy(false);
    }
  }

  async function handleSetDefaultAddress(addressId: string) {
    if (addressActionId) return;
    setAddressActionId(addressId);
    setSaveSuccessMsg("");
    setSaveErrorMsg("");
    try {
      const res = await fetch("/api/customer/addresses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: addressId, isDefault: true }),
      });
      const data: unknown = await res.json().catch(() => null);
      const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
      if (!res.ok || !obj?.ok) {
        setSaveErrorMsg(
          typeof obj?.error === "string" && obj.error
            ? obj.error
            : "Không thể đặt địa chỉ mặc định.",
        );
        return;
      }
      const nextAddresses = addresses
        .map((item) => ({ ...item, isDefault: item.id === addressId }))
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
      setAddresses(nextAddresses);
      writeAddressesTabCache(nextAddresses);
      setSaveSuccessMsg("Đã đặt địa chỉ giao hàng mặc định.");
    } catch {
      setSaveErrorMsg("Lỗi kết nối máy chủ khi cập nhật địa chỉ mặc định.");
    } finally {
      setAddressActionId(null);
    }
  }

  async function handleDeleteAddress(addr: CustomerAddressItem) {
    if (addressActionId) return;
    if (!window.confirm(`Bạn có chắc chắn muốn xóa địa chỉ "${addr.label}"?`)) return;
    setAddressActionId(addr.id);
    setSaveSuccessMsg("");
    setSaveErrorMsg("");
    try {
      const res = await fetch(`/api/customer/addresses?id=${encodeURIComponent(addr.id)}`, {
        method: "DELETE",
      });
      const data: unknown = await res.json().catch(() => null);
      const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
      if (!res.ok || !obj?.ok) {
        setSaveErrorMsg(
          typeof obj?.error === "string" && obj.error
            ? obj.error
            : "Không thể xóa địa chỉ giao hàng.",
        );
        return;
      }
      const nextAddresses = addresses.filter((item) => item.id !== addr.id);
      setAddresses(nextAddresses);
      writeAddressesTabCache(nextAddresses);
      setSaveSuccessMsg("Đã xóa địa chỉ khỏi sổ địa chỉ.");
    } catch {
      setSaveErrorMsg("Lỗi kết nối máy chủ khi xóa địa chỉ.");
    } finally {
      setAddressActionId(null);
    }
  }

  async function handleRemoveWishlist(slug: string) {
    if (removingWishlistSlug) return;
    setRemovingWishlistSlug(slug);
    setSaveSuccessMsg("");
    setSaveErrorMsg("");
    try {
      const res = await fetch(
        `/api/customer/wishlist?productSlug=${encodeURIComponent(slug)}`,
        { method: "DELETE" },
      );
      const data: unknown = await res.json().catch(() => null);
      const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
      if (!res.ok || !obj?.ok) {
        setSaveErrorMsg(
          typeof obj?.error === "string" && obj.error
            ? obj.error
            : "Không thể xóa sản phẩm khỏi danh sách yêu thích.",
        );
        return;
      }
      removeLocalFavoriteSlug(slug);
      const nextWishlist = wishlistItems.filter((item) => item.productSlug !== slug);
      setWishlistItems(nextWishlist);
      writeWishlistTabCache(nextWishlist, wishlistMetaMap);
      setSaveSuccessMsg("Đã xóa sản phẩm khỏi danh sách yêu thích.");
    } catch {
      setSaveErrorMsg("Lỗi kết nối máy chủ khi cập nhật danh sách yêu thích.");
    } finally {
      setRemovingWishlistSlug(null);
    }
  }

  async function handleCopyVoucherCode(code: string) {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      }
      setCopiedVoucherCode(code);
      if (voucherCopyTimerRef.current) clearTimeout(voucherCopyTimerRef.current);
      voucherCopyTimerRef.current = setTimeout(() => {
        setCopiedVoucherCode((prev) => (prev === code ? null : prev));
      }, 2500);
    } catch {
      setSaveErrorMsg("Không thể sao chép mã ưu đãi tự động. Vui lòng sao chép thủ công.");
    }
  }

  async function handleLogout() {
    clearCustomerPortalCaches();
    try {
      await logoutProviderSession();
    } catch {
      // Ignore if session already expired
    }
    clearAuthSession();
    window.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
    router.push("/dang-nhap");
    router.refresh();
  }

  async function submitProfilePatch(patch: {
    fullName?: string;
    phone?: string;
    defaultAddress?: string;
  }) {
    setSaving(true);
    setSaveSuccessMsg("");
    setSaveErrorMsg("");
    try {
      const res = await fetch("/api/customer/portal", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setSaveErrorMsg(data.error || "Không thể cập nhật thông tin.");
        return;
      }
      if (data.profile) {
        setProfile(data.profile);
        setFullNameInput(data.profile.fullName || "");
        setPhoneInput(data.profile.phone || "");
        setAddressInput(data.profile.defaultAddress || "");
        patchPortalDataCache(
          { profile: data.profile },
          { profile: data.profile, orders, loyalty },
        );
      }
      setSaveSuccessMsg(data.message || "Đã lưu cập nhật hồ sơ thành công.");
    } catch {
      setSaveErrorMsg("Lỗi kết nối máy chủ khi lưu thông tin.");
    } finally {
      setSaving(false);
    }
  }

  function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    void submitProfilePatch({
      fullName: fullNameInput.trim(),
      phone: phoneInput.trim(),
      defaultAddress: addressInput.trim(),
    });
  }

  function handleSaveAddress(e: FormEvent) {
    e.preventDefault();
    void submitProfilePatch({
      defaultAddress: addressInput.trim(),
    });
  }

  async function handleCancelOrder(order: CustomerPortalOrder) {
    if (order.status !== "pending" || cancellingOrderCode) return;
    if (!window.confirm(`Bạn có chắc chắn muốn hủy đơn hàng ${order.orderCode}?`)) return;

    setCancellingOrderCode(order.orderCode);
    setSaveSuccessMsg("");
    setSaveErrorMsg("");
    try {
      const res = await fetch("/api/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel",
          orderCode: order.orderCode,
          phone: order.recipientPhone,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setSaveErrorMsg(data?.error || "Không thể hủy đơn hàng lúc này.");
        return;
      }
      const nextOrders = orders.map((item) =>
        item.orderCode === order.orderCode
          ? { ...item, status: "cancelled" as const, statusLabel: "Đã hủy" }
          : item,
      );
      setOrders(nextOrders);
      patchPortalDataCache({ orders: nextOrders });
      clearLoyaltyTabCache();
      setExpandedQrOrderCode((prev) => (prev === order.orderCode ? null : prev));
      setSaveSuccessMsg(`Đã hủy đơn hàng ${order.orderCode} thành công.`);
    } catch {
      setSaveErrorMsg("Lỗi kết nối máy chủ khi hủy đơn hàng.");
    } finally {
      setCancellingOrderCode(null);
    }
  }

  async function handleCopyOrderCode(orderCode: string) {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(orderCode);
      }
      setCopiedOrderCode(orderCode);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedOrderCode((prev) => (prev === orderCode ? null : prev));
      }, 2500);
    } catch {
      setSaveErrorMsg("Không thể sao chép mã đơn tự động. Vui lòng sao chép thủ công.");
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPasswordSuccessMsg("");
    setPasswordErrorMsg("");

    if (!currentPasswordInput) {
      setPasswordErrorMsg("Vui lòng nhập mật khẩu hiện tại.");
      return;
    }
    if (newPasswordInput.length < 8 || newPasswordInput.length > 128) {
      setPasswordErrorMsg("Mật khẩu mới phải từ 8 đến 128 ký tự.");
      return;
    }
    if (newPasswordInput !== confirmNewPasswordInput) {
      setPasswordErrorMsg("Mật khẩu xác nhận không khớp.");
      return;
    }
    if (newPasswordInput === currentPasswordInput) {
      setPasswordErrorMsg("Mật khẩu mới không được trùng với mật khẩu hiện tại.");
      return;
    }

    setChangingPassword(true);
    try {
      const res = await fetch("/api/auth/recovery", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: currentPasswordInput,
          password: newPasswordInput,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setPasswordErrorMsg(data?.error || "Không thể đổi mật khẩu lúc này. Vui lòng thử lại.");
        return;
      }
      setCurrentPasswordInput("");
      setNewPasswordInput("");
      setConfirmNewPasswordInput("");
      setPasswordSuccessMsg(data.message || "Đổi mật khẩu thành công.");
    } catch {
      setPasswordErrorMsg("Lỗi kết nối máy chủ khi đổi mật khẩu.");
    } finally {
      setChangingPassword(false);
    }
  }

  function handleSelectSection(key: string) {
    setActiveSection(key);
    setSaveSuccessMsg("");
    setSaveErrorMsg("");
    setPasswordSuccessMsg("");
    setPasswordErrorMsg("");
  }

  const activeSectionLabel =
    menuLinks.find((m) => m.key === activeSection)?.label || "Tài khoản";

  return (
    <>
      <Header />

      <main className="min-h-screen bg-[#faf5f0] pb-16 overflow-x-clip">
        {/* Breadcrumb */}
        <div className="border-b border-[#e6d5c5] bg-white/80 backdrop-blur-sm">
          <div className="max-w-6xl mx-auto px-4 py-3">
            <nav
              className="flex items-center gap-1.5 text-xs text-[#7c685c] overflow-x-auto whitespace-nowrap"
              aria-label="Breadcrumb"
            >
              <Link href="/" className="transition hover:text-[#3d2e24]">
                Trang chủ
              </Link>
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#b8a394]" />
              <span>Khách hàng</span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#b8a394]" />
              <span className="font-semibold text-[#3d2e24]">{activeSectionLabel}</span>
            </nav>
          </div>
        </div>

        <div className="max-w-6xl mx-auto px-4 py-6 sm:py-8">
          {loading && (
            <div className="rounded-2xl border border-[#e6d5c5] bg-white p-10 text-center text-sm text-[#6e5a4f] shadow-[0_2px_14px_rgba(61,46,36,0.04)] flex items-center justify-center gap-2.5">
              <RefreshCw className="w-4 h-4 animate-spin text-[#9e7656]" />
              <span>Đang tải dữ liệu tài khoản từ máy chủ...</span>
            </div>
          )}

          {loadError && (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 bg-red-50/90 p-4 text-sm text-red-700 flex items-center gap-2.5"
            >
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>{loadError}</span>
            </div>
          )}

          {!loading && !loadError && profile && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
              {/* Sidebar & Mobile Top Member Card + Pill Tabs */}
              <aside className="lg:col-span-4 xl:col-span-3 space-y-4 min-w-0">
                {/* Nari Rewards Membership Card */}
                <div className="relative overflow-hidden rounded-2xl border border-[#9e7656]/35 bg-gradient-to-br from-[#3d2e24] via-[#2f231b] to-[#1e1b18] p-5 text-[#faf5f0] shadow-[0_10px_28px_rgba(30,27,24,0.18)]">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-[#9e7656]/20 blur-2xl"
                  />
                  <div className="relative space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#d8b89c]/40 bg-[#9e7656]/25 text-sm font-bold text-[#faf5f0]">
                          {(profile.fullName || profile.email || "K").charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-white">
                            {profile.fullName || "Thành viên Nari Home"}
                          </div>
                          <div className="truncate text-[11px] text-[#d9c5b2]">
                            {profile.email}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleLogout()}
                        aria-label="Đăng xuất"
                        className="lg:hidden inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-[#f6ece3] transition hover:bg-white/20 shrink-0"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Thoát</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${TIER_BADGE_STYLES[loyalty.tier]}`}
                      >
                        <Crown className="w-3.5 h-3.5" />
                        <span>Nari {loyalty.tier}</span>
                      </span>
                      <div className="text-right">
                        <span className="text-lg font-bold tracking-tight text-white">
                          {loyalty.points.toLocaleString("vi-VN")}
                        </span>
                        <span className="ml-1 text-[11px] text-[#d9c5b2]">điểm</span>
                      </div>
                    </div>

                    {/* Tier Upgrade Progress */}
                    <div className="space-y-1.5">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#d8b89c] to-[#b86b4b] transition-all duration-500"
                          style={{ width: `${tierProgress.percent}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#d9c5b2]">
                        {loyalty.nextTier ? (
                          <>
                            <span>
                              Cần thêm{" "}
                              <strong className="text-white">
                                {loyalty.pointsToNextTier.toLocaleString("vi-VN")}
                              </strong>{" "}
                              điểm
                            </span>
                            <span className="font-medium text-[#f6ece3]">
                              Hạng {loyalty.nextTier}
                            </span>
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#f6ece3]">
                            <Sparkles className="w-3 h-3" />
                            Bạn đang ở hạng thành viên cao nhất
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Mobile Horizontal Pill Navigation */}
                <nav
                  aria-label="Điều hướng cổng khách hàng"
                  className="lg:hidden -mx-4 px-4 overflow-x-auto pb-1"
                >
                  <div className="flex items-center gap-2 w-max">
                    {menuLinks.map((item) => {
                      const isActive = activeSection === item.key;
                      const Icon = getMenuIcon(item.key);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => handleSelectSection(item.key)}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium whitespace-nowrap transition ${
                            isActive
                              ? "border-[#3d2e24] bg-[#3d2e24] text-white shadow-sm"
                              : "border-[#e6d5c5] bg-white text-[#5c493e] hover:border-[#d8b89c] hover:bg-[#f6ece3]/60"
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </nav>

                {/* Desktop Sidebar Navigation */}
                <div className="hidden lg:block overflow-hidden rounded-2xl border border-[#e6d5c5] bg-white shadow-[0_2px_14px_rgba(61,46,36,0.04)]">
                  <nav aria-label="Menu tài khoản" className="divide-y divide-[#f3e8dd]">
                    {menuLinks.map((item) => {
                      const isActive = activeSection === item.key;
                      const Icon = getMenuIcon(item.key);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => handleSelectSection(item.key)}
                          className={`w-full flex items-center justify-between gap-2.5 px-4 py-3 text-left text-xs transition ${
                            isActive
                              ? "bg-[#f6ece3] text-[#3d2e24] font-semibold border-l-[3px] border-[#b86b4b]"
                              : "text-[#5c493e] font-medium hover:bg-[#faf5f0]"
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                isActive ? "text-[#b86b4b]" : "text-[#8f7a6c]"
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.key === "don-hang" && orders.length > 0 && (
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#5c493e] border border-[#e6d5c5]">
                              {orders.length}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </nav>

                  <div className="border-t border-[#efe2d4] bg-[#faf5f0]/60 p-3 space-y-2">
                    <button
                      type="button"
                      disabled={refreshing}
                      onClick={handleManualRefresh}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#e6d5c5] bg-white px-3 py-2 text-xs font-semibold text-[#5c493e] transition hover:border-[#b86b4b] hover:bg-[#faf5f0] disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                      <span>{refreshing ? "Đang đồng bộ..." : "Làm mới dữ liệu"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleLogout()}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#e6d5c5] bg-white px-3 py-2 text-xs font-semibold text-[#7c3a2d] transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Đăng xuất</span>
                    </button>
                  </div>
                </div>

                {/* Quick Utility Summary (Desktop) */}
                <div className="hidden lg:block rounded-2xl border border-[#e6d5c5] bg-white p-4 text-xs space-y-3 shadow-[0_2px_14px_rgba(61,46,36,0.04)]">
                  <div className="flex items-center justify-between gap-2 text-[#6e5a4f]">
                    <span>Giỏ hàng hiện tại</span>
                    <Link
                      href="/gio-hang"
                      className="font-semibold text-[#b86b4b] hover:underline"
                    >
                      {cartCount} sản phẩm
                    </Link>
                  </div>
                  <div className="h-px bg-[#f3e8dd]" />
                  <div className="flex items-center justify-between gap-2 text-[#6e5a4f]">
                    <span className="shrink-0">Khu vực giao hàng</span>
                    <button
                      type="button"
                      onClick={() => setShowLocationModal(true)}
                      className="font-semibold text-[#3d2e24] hover:text-[#b86b4b] underline truncate max-w-[140px]"
                    >
                      {userLocationShort}
                    </button>
                  </div>
                </div>
              </aside>

              {/* Main Content */}
              <div className="lg:col-span-8 xl:col-span-9 space-y-5 min-w-0">
                {saveSuccessMsg && (
                  <div
                    role="status"
                    className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs font-medium text-emerald-800"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                    <span>{saveSuccessMsg}</span>
                  </div>
                )}
                {saveErrorMsg && (
                  <div
                    role="alert"
                    className="flex items-center gap-2.5 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-xs font-medium text-red-700"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>{saveErrorMsg}</span>
                  </div>
                )}

                {activeSection === "tai-khoan" && (
                  <div className="space-y-5">
                    <SectionCard
                      title="Thông tin tài khoản"
                      description="Thông tin hồ sơ được lưu trực tiếp trong cơ sở dữ liệu Nari Home."
                    >
                      <form onSubmit={handleSaveProfile} className="space-y-4 max-w-xl">
                        <div>
                          <label
                            htmlFor="portal-email"
                            className="block text-xs font-semibold text-[#5c493e] mb-1.5"
                          >
                            Email đăng nhập
                          </label>
                          <input
                            id="portal-email"
                            type="email"
                            value={profile.email}
                            disabled
                            className="w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0] px-3.5 py-2.5 text-sm text-[#7c685c] cursor-not-allowed"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="portal-fullname"
                            className="block text-xs font-semibold text-[#5c493e] mb-1.5"
                          >
                            Họ và tên *
                          </label>
                          <input
                            id="portal-fullname"
                            type="text"
                            required
                            maxLength={160}
                            value={fullNameInput}
                            onChange={(e) => setFullNameInput(e.target.value)}
                            placeholder="Nhập họ và tên của bạn"
                            className="w-full rounded-xl border border-[#d9c5b2] bg-white px-3.5 py-2.5 text-sm text-[#1e1b18] placeholder:text-[#9c887b] transition focus:border-[#9e7656] focus:outline-none focus:ring-2 focus:ring-[#9e7656]/25"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="portal-phone"
                            className="block text-xs font-semibold text-[#5c493e] mb-1.5"
                          >
                            Số điện thoại
                          </label>
                          <input
                            id="portal-phone"
                            type="tel"
                            inputMode="numeric"
                            pattern="(0[0-9]{9})?"
                            title="Nhập 10 chữ số bắt đầu bằng 0"
                            value={phoneInput}
                            onChange={(e) => setPhoneInput(e.target.value)}
                            placeholder="0901234567"
                            className="w-full rounded-xl border border-[#d9c5b2] bg-white px-3.5 py-2.5 text-sm text-[#1e1b18] placeholder:text-[#9c887b] transition focus:border-[#9e7656] focus:outline-none focus:ring-2 focus:ring-[#9e7656]/25"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="portal-address"
                            className="block text-xs font-semibold text-[#5c493e] mb-1.5"
                          >
                            Địa chỉ mặc định
                          </label>
                          <textarea
                            id="portal-address"
                            rows={3}
                            maxLength={500}
                            value={addressInput}
                            onChange={(e) => setAddressInput(e.target.value)}
                            placeholder="Số nhà, tên đường, phường/xã, quận/huyện..."
                            className="w-full rounded-xl border border-[#d9c5b2] bg-white px-3.5 py-2.5 text-sm text-[#1e1b18] placeholder:text-[#9c887b] transition focus:border-[#9e7656] focus:outline-none focus:ring-2 focus:ring-[#9e7656]/25"
                          />
                        </div>

                        <div className="pt-1">
                          <button
                            type="submit"
                            disabled={saving}
                            className="inline-flex items-center justify-center rounded-xl bg-[#3d2e24] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1e1b18] disabled:opacity-50"
                          >
                            {saving ? "Đang lưu..." : "Lưu thay đổi"}
                          </button>
                        </div>
                      </form>
                    </SectionCard>

                    <SectionCard
                      title="Đổi mật khẩu"
                      description="Xác thực mật khẩu hiện tại trước khi cập nhật mật khẩu mới cho tài khoản."
                    >
                      <form
                        onSubmit={(e) => void handleChangePassword(e)}
                        className="space-y-4 max-w-xl"
                      >
                        {passwordSuccessMsg && (
                          <div
                            role="status"
                            className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                            <span>{passwordSuccessMsg}</span>
                          </div>
                        )}
                        {passwordErrorMsg && (
                          <div
                            role="alert"
                            className="flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-xs font-medium text-red-700"
                          >
                            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                            <span>{passwordErrorMsg}</span>
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor="portal-current-password"
                            className="block text-xs font-semibold text-[#5c493e] mb-1.5"
                          >
                            Mật khẩu hiện tại *
                          </label>
                          <div className="relative">
                            <Lock
                              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9e7656]"
                              aria-hidden="true"
                            />
                            <input
                              id="portal-current-password"
                              type={showPasswords ? "text" : "password"}
                              autoComplete="current-password"
                              required
                              maxLength={128}
                              value={currentPasswordInput}
                              onChange={(e) => setCurrentPasswordInput(e.target.value)}
                              disabled={changingPassword}
                              placeholder="Nhập mật khẩu hiện tại"
                              className="w-full rounded-xl border border-[#d9c5b2] bg-white py-2.5 pl-10 pr-11 text-sm text-[#1e1b18] placeholder:text-[#9c887b] transition focus:border-[#9e7656] focus:outline-none focus:ring-2 focus:ring-[#9e7656]/25 disabled:opacity-60"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPasswords((prev) => !prev)}
                              aria-label={showPasswords ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                              disabled={changingPassword}
                              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#6e5a4f] transition hover:text-[#3d2e24]"
                            >
                              {showPasswords ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="portal-new-password"
                            className="block text-xs font-semibold text-[#5c493e] mb-1.5"
                          >
                            Mật khẩu mới *
                          </label>
                          <div className="relative">
                            <Lock
                              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9e7656]"
                              aria-hidden="true"
                            />
                            <input
                              id="portal-new-password"
                              type={showPasswords ? "text" : "password"}
                              autoComplete="new-password"
                              required
                              minLength={8}
                              maxLength={128}
                              value={newPasswordInput}
                              onChange={(e) => setNewPasswordInput(e.target.value)}
                              disabled={changingPassword}
                              placeholder="Tối thiểu 8 ký tự"
                              className="w-full rounded-xl border border-[#d9c5b2] bg-white py-2.5 pl-10 pr-3.5 text-sm text-[#1e1b18] placeholder:text-[#9c887b] transition focus:border-[#9e7656] focus:outline-none focus:ring-2 focus:ring-[#9e7656]/25 disabled:opacity-60"
                            />
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="portal-confirm-new-password"
                            className="block text-xs font-semibold text-[#5c493e] mb-1.5"
                          >
                            Xác nhận mật khẩu mới *
                          </label>
                          <div className="relative">
                            <Lock
                              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9e7656]"
                              aria-hidden="true"
                            />
                            <input
                              id="portal-confirm-new-password"
                              type={showPasswords ? "text" : "password"}
                              autoComplete="new-password"
                              required
                              minLength={8}
                              maxLength={128}
                              value={confirmNewPasswordInput}
                              onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
                              disabled={changingPassword}
                              placeholder="Nhập lại mật khẩu mới"
                              className="w-full rounded-xl border border-[#d9c5b2] bg-white py-2.5 pl-10 pr-3.5 text-sm text-[#1e1b18] placeholder:text-[#9c887b] transition focus:border-[#9e7656] focus:outline-none focus:ring-2 focus:ring-[#9e7656]/25 disabled:opacity-60"
                            />
                          </div>
                        </div>

                        <div className="pt-1">
                          <button
                            type="submit"
                            disabled={changingPassword}
                            className="inline-flex items-center justify-center rounded-xl bg-[#3d2e24] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1e1b18] disabled:opacity-50"
                          >
                            {changingPassword ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
                          </button>
                        </div>
                      </form>
                    </SectionCard>
                  </div>
                )}

                {activeSection === "don-hang" && (
                  <SectionCard
                    title="Đơn hàng của tôi"
                    description={`Hiển thị các đơn hàng được đặt khi đã đăng nhập tài khoản này (${orders.length} đơn).`}
                    actions={
                      <Link
                        href="/tra-cuu-don-hang"
                        className="inline-flex items-center gap-1 rounded-xl border border-[#e6d5c5] bg-white px-3 py-1.5 text-xs font-semibold text-[#b86b4b] transition hover:border-[#d8b89c] hover:bg-[#faf5f0]"
                      >
                        <span>Tra cứu đơn theo mã & SĐT</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    }
                  >
                    {orders.length === 0 ? (
                      <EmptyStateCard
                        icon={<ShoppingBag className="w-6 h-6" />}
                        title="Chưa có đơn hàng nào"
                        description="Bạn chưa có đơn hàng nào gắn với tài khoản này. Khám phá các sản phẩm mỹ phẩm chính hãng tại Nari Home."
                        action={
                          <Link
                            href="/"
                            className="inline-flex items-center justify-center rounded-xl bg-[#3d2e24] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#1e1b18]"
                          >
                            Khám phá sản phẩm
                          </Link>
                        }
                      />
                    ) : (
                      <div className="space-y-4">
                        {orders.map((order) => {
                          const paymentMeta = getPaymentStatusMeta(order.paymentStatus);
                          const canShowVietQr =
                            order.status === "pending" &&
                            order.paymentStatus === "unpaid" &&
                            order.paymentMethod.toLowerCase().includes("vietqr");
                          const isQrExpanded = canShowVietQr && expandedQrOrderCode === order.orderCode;
                          const isCopied = copiedOrderCode === order.orderCode;
                          return (
                            <article
                              key={order.id}
                              className="rounded-2xl border border-[#e6d5c5] bg-white p-4 sm:p-5 space-y-3.5 transition hover:border-[#d8b89c]"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f3e8dd] pb-3">
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                  <span className="font-mono text-sm font-bold text-[#3d2e24]">
                                    {order.orderCode}
                                  </span>
                                  <span className="text-xs text-[#7c685c]">
                                    {formatDateTime(order.createdAt)}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <StatusBadge tone={getOrderStatusTone(order.status)}>
                                    {order.statusLabel}
                                  </StatusBadge>
                                  <StatusBadge tone={paymentMeta.tone}>
                                    {paymentMeta.label}
                                  </StatusBadge>
                                </div>
                              </div>

                              <div className="rounded-xl bg-[#faf5f0]/70 px-3.5 py-2.5 divide-y divide-[#efe2d4]">
                                {order.items.map((item, idx) => (
                                  <div
                                    key={`${item.sku}-${idx}`}
                                    className="flex items-start justify-between gap-3 py-1.5 text-xs text-[#3d2e24]"
                                  >
                                    <span className="min-w-0 leading-relaxed">
                                      <strong className="font-semibold text-[#b86b4b]">
                                        {item.quantity}×
                                      </strong>{" "}
                                      {item.name}
                                    </span>
                                    <span className="shrink-0 font-semibold text-[#3d2e24]">
                                      {money(item.price * item.quantity)}
                                    </span>
                                  </div>
                                ))}
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                                <div className="flex items-start gap-1.5 text-[#6e5a4f] min-w-0">
                                  <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#9e7656]" />
                                  <span className="leading-relaxed">
                                    Giao đến:{" "}
                                    <strong className="font-semibold text-[#3d2e24]">
                                      {order.shippingAddress}
                                    </strong>{" "}
                                    ({order.branchName})
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-2.5 ml-auto">
                                  {canShowVietQr && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedQrOrderCode((prev) =>
                                          prev === order.orderCode ? null : order.orderCode,
                                        )
                                      }
                                      aria-expanded={isQrExpanded}
                                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#b86b4b] bg-[#faf5f0] px-3 py-1.5 text-xs font-semibold text-[#b86b4b] transition hover:bg-[#b86b4b] hover:text-white"
                                    >
                                      <QrCode className="w-3.5 h-3.5 shrink-0" />
                                      <span>
                                        {isQrExpanded
                                          ? "Ẩn mã VietQR"
                                          : "Hiển thị mã VietQR thanh toán"}
                                      </span>
                                    </button>
                                  )}

                                  <Link
                                    href={`/tra-cuu-don-hang?code=${encodeURIComponent(order.orderCode)}`}
                                    className="inline-flex items-center gap-1 rounded-xl border border-[#d9c5b2] bg-white px-3 py-1.5 text-xs font-semibold text-[#5c493e] transition hover:border-[#9e7656] hover:bg-[#faf5f0]"
                                  >
                                    <span>Tra cứu chi tiết</span>
                                  </Link>

                                  {order.status === "pending" && (
                                    <button
                                      type="button"
                                      disabled={cancellingOrderCode === order.orderCode}
                                      onClick={() => void handleCancelOrder(order)}
                                      className="rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                                    >
                                      {cancellingOrderCode === order.orderCode
                                        ? "Đang hủy..."
                                        : "Hủy đơn"}
                                    </button>
                                  )}

                                  <span className="text-sm font-bold text-[#b86b4b] pl-1">
                                    {money(order.totalAmount)}
                                  </span>
                                </div>
                              </div>

                              {isQrExpanded && (
                                <div className="rounded-xl border border-[#e6d5c5] bg-[#faf5f0] p-4">
                                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                                    <div className="shrink-0 self-center sm:self-start rounded-xl border border-[#e6d5c5] bg-white p-2">
                                      <Image
                                        src={buildOrderVietQrUrl(order.orderCode, order.totalAmount)}
                                        alt={`Mã VietQR thanh toán đơn ${order.orderCode}`}
                                        width={184}
                                        height={184}
                                        unoptimized
                                        className="rounded-lg bg-white"
                                      />
                                    </div>
                                    <div className="min-w-0 flex-1 space-y-2 text-xs text-[#5c493e]">
                                      <div className="text-sm font-bold text-[#3d2e24]">
                                        Quét mã VietQR để thanh toán đơn {order.orderCode}
                                      </div>
                                      <div className="space-y-1">
                                        <div>
                                          Ngân hàng:{" "}
                                          <strong className="text-[#3d2e24]">{VIETQR_BANK_ID}</strong>
                                          {" · "}STK:{" "}
                                          <strong className="font-mono text-[#3d2e24]">
                                            {VIETQR_ACCOUNT_NO}
                                          </strong>
                                        </div>
                                        <div>
                                          Chủ tài khoản:{" "}
                                          <strong className="text-[#3d2e24]">
                                            {VIETQR_ACCOUNT_NAME}
                                          </strong>
                                        </div>
                                        <div>
                                          Số tiền cần thanh toán:{" "}
                                          <strong className="text-sm text-[#b86b4b]">
                                            {money(order.totalAmount)}
                                          </strong>
                                        </div>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-2 pt-1">
                                        <span>Nội dung chuyển khoản:</span>
                                        <code className="rounded-lg border border-[#d9c5b2] bg-white px-2.5 py-1 font-mono font-bold text-[#3d2e24]">
                                          {order.orderCode}
                                        </code>
                                        <button
                                          type="button"
                                          onClick={() => void handleCopyOrderCode(order.orderCode)}
                                          className="inline-flex items-center gap-1 rounded-lg border border-[#d9c5b2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#3d2e24] transition hover:border-[#9e7656] hover:bg-[#f6ece3]"
                                        >
                                          {isCopied ? (
                                            <>
                                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                                              <span>Đã sao chép</span>
                                            </>
                                          ) : (
                                            <>
                                              <Copy className="w-3.5 h-3.5 text-[#9e7656]" />
                                              <span>Sao chép mã đơn</span>
                                            </>
                                          )}
                                        </button>
                                      </div>

                                      <p className="text-[11px] text-[#7c685c] leading-relaxed">
                                        Vui lòng giữ nguyên nội dung chuyển khoản là mã đơn hàng để hệ thống đối soát và xác nhận thanh toán nhanh nhất.
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </SectionCard>
                )}

                {activeSection === "so-dia-chi" && (
                  <div className="space-y-5">
                    <SectionCard
                      title="Sổ địa chỉ nhận hàng"
                      description="Quản lý địa chỉ giao hàng 3 cấp được đồng bộ trực tiếp trên PostgreSQL để đặt hàng nhanh hơn."
                      actions={
                        <button
                          type="button"
                          onClick={() =>
                            showAddAddressForm
                              ? setShowAddAddressForm(false)
                              : openAddAddressForm()
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#3d2e24] px-3.5 py-2 text-xs font-semibold text-[#faf5f0] transition hover:bg-[#1e1b18]"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{showAddAddressForm ? "Đóng biểu mẫu" : "Thêm địa chỉ mới"}</span>
                        </button>
                      }
                    >
                      {showAddAddressForm && (() => {
                        const matchedProv =
                          VIETNAM_LOCATIONS.find((p) => p.name === addrProvince) ?? null;
                        const matchedDist =
                          matchedProv?.districts.find((d) => d.name === addrDistrict) ?? null;
                        return (
                          <form
                            onSubmit={(e) => void handleCreateAddress(e)}
                            className="mb-5 rounded-2xl border border-[#e6d5c5] bg-[#faf5f0] p-4 sm:p-5 space-y-4"
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-[#e6d5c5] pb-2.5">
                              <h3 className="text-sm font-semibold text-[#3d2e24]">
                                Thêm địa chỉ giao hàng mới
                              </h3>
                              <div className="flex items-center gap-1.5">
                                {(["Nhà riêng", "Văn phòng", "Khác"] as const).map((preset) => (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => setAddrLabelInput(preset)}
                                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                                      addrLabelInput === preset
                                        ? "border-[#3d2e24] bg-[#3d2e24] text-[#faf5f0]"
                                        : "border-[#e6d5c5] bg-white text-[#5c493e] hover:border-[#b86b4b]"
                                    }`}
                                  >
                                    {preset}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                              <div>
                                <label
                                  htmlFor="addr-recipient-name"
                                  className="block text-xs font-semibold text-[#5c493e] mb-1"
                                >
                                  Họ tên người nhận *
                                </label>
                                <input
                                  id="addr-recipient-name"
                                  type="text"
                                  required
                                  maxLength={120}
                                  value={addrRecipientName}
                                  onChange={(e) => setAddrRecipientName(e.target.value)}
                                  placeholder="Nguyễn Thị Lan"
                                  className="w-full rounded-xl border border-[#d9c5b2] bg-white px-3 py-2 text-sm text-[#1e1b18] placeholder:text-[#9c887b] focus:border-[#b86b4b] focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/20"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor="addr-recipient-phone"
                                  className="block text-xs font-semibold text-[#5c493e] mb-1"
                                >
                                  Số điện thoại *
                                </label>
                                <input
                                  id="addr-recipient-phone"
                                  type="tel"
                                  inputMode="numeric"
                                  required
                                  pattern="0[0-9]{9}"
                                  title="Nhập 10 chữ số bắt đầu bằng 0"
                                  value={addrRecipientPhone}
                                  onChange={(e) => setAddrRecipientPhone(e.target.value)}
                                  placeholder="0901234567"
                                  className="w-full rounded-xl border border-[#d9c5b2] bg-white px-3 py-2 text-sm text-[#1e1b18] placeholder:text-[#9c887b] focus:border-[#b86b4b] focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/20"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor="addr-province"
                                  className="block text-xs font-semibold text-[#5c493e] mb-1"
                                >
                                  Tỉnh / Thành phố *
                                </label>
                                <select
                                  id="addr-province"
                                  required
                                  value={addrProvince}
                                  onChange={(e) => {
                                    setAddrProvince(e.target.value);
                                    setAddrDistrict("");
                                    setAddrWard("");
                                  }}
                                  className="w-full rounded-xl border border-[#d9c5b2] bg-white px-3 py-2 text-sm text-[#1e1b18] focus:border-[#b86b4b] focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/20"
                                >
                                  <option value="">-- Chọn Tỉnh / Thành phố --</option>
                                  {VIETNAM_LOCATIONS.map((prov) => (
                                    <option key={prov.code} value={prov.name}>
                                      {prov.name}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label
                                  htmlFor="addr-district"
                                  className="block text-xs font-semibold text-[#5c493e] mb-1"
                                >
                                  Quận / Huyện *
                                </label>
                                <select
                                  id="addr-district"
                                  required
                                  disabled={!matchedProv}
                                  value={addrDistrict}
                                  onChange={(e) => {
                                    setAddrDistrict(e.target.value);
                                    setAddrWard("");
                                  }}
                                  className="w-full rounded-xl border border-[#d9c5b2] bg-white px-3 py-2 text-sm text-[#1e1b18] focus:border-[#b86b4b] focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/20 disabled:bg-[#f6ece3]/60"
                                >
                                  <option value="">
                                    {matchedProv
                                      ? "-- Chọn Quận / Huyện --"
                                      : "Chọn Tỉnh/Thành trước"}
                                  </option>
                                  {(matchedProv?.districts ?? []).map((dist) => (
                                    <option key={dist.name} value={dist.name}>
                                      {dist.name}
                                      {dist.isNariNowEligible ? " (NariNow 2H)" : ""}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label
                                  htmlFor="addr-ward"
                                  className="block text-xs font-semibold text-[#5c493e] mb-1"
                                >
                                  Phường / Xã
                                </label>
                                {matchedDist && matchedDist.wards.length > 0 ? (
                                  <select
                                    id="addr-ward"
                                    value={addrWard}
                                    onChange={(e) => setAddrWard(e.target.value)}
                                    className="w-full rounded-xl border border-[#d9c5b2] bg-white px-3 py-2 text-sm text-[#1e1b18] focus:border-[#b86b4b] focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/20"
                                  >
                                    <option value="">-- Chọn Phường / Xã --</option>
                                    {matchedDist.wards.map((w) => (
                                      <option key={w} value={w}>
                                        {w}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    id="addr-ward"
                                    type="text"
                                    maxLength={120}
                                    value={addrWard}
                                    onChange={(e) => setAddrWard(e.target.value)}
                                    placeholder="Nhập phường / xã"
                                    className="w-full rounded-xl border border-[#d9c5b2] bg-white px-3 py-2 text-sm text-[#1e1b18] placeholder:text-[#9c887b] focus:border-[#b86b4b] focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/20"
                                  />
                                )}
                              </div>

                              <div>
                                <label
                                  htmlFor="addr-street"
                                  className="block text-xs font-semibold text-[#5c493e] mb-1"
                                >
                                  Số nhà, tên đường *
                                </label>
                                <input
                                  id="addr-street"
                                  type="text"
                                  required
                                  maxLength={240}
                                  value={addrStreet}
                                  onChange={(e) => setAddrStreet(e.target.value)}
                                  placeholder="Ví dụ: 71 Hoàng Hoa Thám"
                                  className="w-full rounded-xl border border-[#d9c5b2] bg-white px-3 py-2 text-sm text-[#1e1b18] placeholder:text-[#9c887b] focus:border-[#b86b4b] focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/20"
                                />
                              </div>
                            </div>

                            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#3d2e24] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={addrIsDefault}
                                onChange={(e) => setAddrIsDefault(e.target.checked)}
                                className="h-4 w-4 rounded border-[#d9c5b2] accent-[#3d2e24]"
                              />
                              <span>Đặt làm địa chỉ giao hàng mặc định</span>
                            </label>

                            <div className="flex flex-wrap items-center gap-2.5 pt-1">
                              <button
                                type="submit"
                                disabled={addressMutationBusy}
                                className="rounded-xl bg-[#3d2e24] px-5 py-2 text-xs font-semibold text-[#faf5f0] transition hover:bg-[#1e1b18] disabled:opacity-50"
                              >
                                {addressMutationBusy ? "Đang lưu..." : "Lưu địa chỉ"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setShowAddAddressForm(false)}
                                className="rounded-xl border border-[#e6d5c5] bg-white px-4 py-2 text-xs font-semibold text-[#5c493e] transition hover:bg-[#f6ece3]"
                              >
                                Hủy
                              </button>
                            </div>
                          </form>
                        );
                      })()}

                      {!addressesLoaded ? (
                        <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#6e5a4f]">
                          <RefreshCw className="h-4 w-4 animate-spin text-[#b86b4b]" />
                          <span>Đang tải sổ địa chỉ...</span>
                        </div>
                      ) : addresses.length > 0 ? (
                        <div className="space-y-3">
                          {addresses.map((addr) => {
                            const isBusy = addressActionId === addr.id;
                            const supportsNow2h =
                              Boolean(addr.province && addr.district) &&
                              isNariNowDistrict(addr.province, addr.district);
                            return (
                              <article
                                key={addr.id}
                                className={`rounded-2xl border p-4 transition ${
                                  addr.isDefault
                                    ? "border-[#b86b4b]/50 bg-[#faf5f0]"
                                    : "border-[#e6d5c5] bg-white hover:border-[#d8b89c]"
                                }`}
                              >
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                  <div className="space-y-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-sm font-bold text-[#3d2e24]">
                                        {addr.recipientName}
                                      </span>
                                      <span className="text-xs text-[#6e5a4f]">
                                        · {addr.recipientPhone}
                                      </span>
                                      <StatusBadge tone="neutral">{addr.label}</StatusBadge>
                                      {addr.isDefault && (
                                        <StatusBadge tone="accent">
                                          <Star className="w-3 h-3 fill-[#b86b4b] text-[#b86b4b]" />
                                          Mặc định
                                        </StatusBadge>
                                      )}
                                      {supportsNow2h && (
                                        <StatusBadge tone="success">NariNow 2H</StatusBadge>
                                      )}
                                    </div>
                                    <p className="text-xs leading-relaxed text-[#5c493e]">
                                      {addr.fullAddress || addr.streetAddress}
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    {!addr.isDefault && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleSetDefaultAddress(addr.id)}
                                        className="rounded-xl border border-[#e6d5c5] bg-white px-3 py-1.5 text-xs font-semibold text-[#3d2e24] transition hover:border-[#b86b4b] hover:bg-[#f6ece3] disabled:opacity-50"
                                      >
                                        {isBusy ? "Đang cập nhật..." : "Đặt mặc định"}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleDeleteAddress(addr)}
                                      aria-label={`Xóa địa chỉ ${addr.label}`}
                                      className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>Xóa</span>
                                    </button>
                                  </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {addressesError && (
                            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                              {addressesError}
                            </div>
                          )}

                          {profile.defaultAddress ? (
                            <div className="rounded-2xl border border-[#e6d5c5] bg-[#faf5f0] p-4 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-[#3d2e24]">
                                  Địa chỉ mặc định từ hồ sơ
                                </span>
                                <StatusBadge tone="accent">Hồ sơ</StatusBadge>
                              </div>
                              <p className="text-sm text-[#3d2e24]">{profile.defaultAddress}</p>
                              <p className="text-[11px] text-[#6e5a4f]">
                                Bạn có thể thêm địa chỉ 3 cấp mới để hệ thống tự động nhận diện giao
                                nhanh NariNow 2H khi thanh toán.
                              </p>
                            </div>
                          ) : (
                            <EmptyStateCard
                              icon={<MapPin className="w-6 h-6" />}
                              title="Chưa có địa chỉ nào trong sổ địa chỉ"
                              description="Lưu địa chỉ giao hàng 3 cấp để đặt đơn nhanh chóng và kiểm tra phạm vi NariNow 2H tự động."
                              action={
                                <button
                                  type="button"
                                  onClick={openAddAddressForm}
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#3d2e24] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#1e1b18]"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Thêm địa chỉ đầu tiên</span>
                                </button>
                              }
                            />
                          )}

                          <form onSubmit={handleSaveAddress} className="space-y-3 border-t border-[#efe2d4] pt-4 max-w-xl">
                            <label
                              htmlFor="portal-default-address"
                              className="block text-xs font-semibold text-[#5c493e]"
                            >
                              Cập nhật nhanh địa chỉ mặc định trên hồ sơ
                            </label>
                            <textarea
                              id="portal-default-address"
                              rows={2}
                              maxLength={500}
                              value={addressInput}
                              onChange={(e) => setAddressInput(e.target.value)}
                              placeholder="Ví dụ: 71 Hoàng Hoa Thám, Phường 13, Quận Tân Bình, TP.HCM"
                              className="w-full rounded-xl border border-[#d9c5b2] bg-white px-3.5 py-2 text-sm text-[#1e1b18] placeholder:text-[#9c887b] transition focus:border-[#9e7656] focus:outline-none focus:ring-2 focus:ring-[#9e7656]/25"
                            />
                            <button
                              type="submit"
                              disabled={saving}
                              className="rounded-xl border border-[#3d2e24] bg-white px-4 py-2 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#f6ece3] disabled:opacity-50"
                            >
                              {saving ? "Đang lưu..." : "Lưu địa chỉ hồ sơ"}
                            </button>
                          </form>
                        </div>
                      )}

                      <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[#efe2d4] pt-4">
                        <button
                          type="button"
                          onClick={() => setShowLocationModal(true)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#d9c5b2] bg-[#faf5f0] px-4 py-2 text-xs font-semibold text-[#3d2e24] transition hover:border-[#9e7656] hover:bg-[#f6ece3]"
                        >
                          <MapPin className="w-3.5 h-3.5 text-[#b86b4b]" />
                          <span>Khu vực đang xem: {userLocationShort}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            clearLocation();
                          }}
                          className="px-2 py-1 text-xs font-medium text-[#7c685c] underline transition hover:text-[#3d2e24]"
                        >
                          Xóa khu vực đã lưu
                        </button>
                      </div>
                    </SectionCard>
                  </div>
                )}

                {activeSection === "diem-thuong" && (
                  <div className="space-y-5">
                    {/* Tier Progress Overview Banner */}
                    <div className="rounded-2xl border border-[#e6d5c5] bg-gradient-to-br from-[#3d2e24] via-[#2f231b] to-[#1e1b18] p-5 text-[#faf5f0] shadow-[0_8px_24px_rgba(61,46,36,0.14)]">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold tracking-wide ${TIER_BADGE_STYLES[loyalty.tier]}`}
                          >
                            <Crown className="w-3.5 h-3.5" />
                            <span>Hạng Nari {loyalty.tier}</span>
                          </span>
                          <p className="text-xs text-[#e6d5c5]/85">
                            Quy đổi tích lũy:{" "}
                            <strong className="text-white">
                              1 điểm = {money(loyaltyVndPerPoint)}
                            </strong>{" "}
                            giá trị đơn hàng hoàn tất.
                          </p>
                        </div>
                        <div className="text-right">
                          <div className="text-2xl font-bold tracking-tight text-white">
                            {loyalty.points.toLocaleString("vi-VN")}{" "}
                            <span className="text-xs font-normal text-[#e6d5c5]">điểm</span>
                          </div>
                          <div className="text-[11px] text-[#d9c5b2]">
                            Tiến độ hạng: {tierProgress.percent}%
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 space-y-1.5">
                        <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#e6d5c5] to-[#b86b4b] transition-all duration-500"
                            style={{ width: `${tierProgress.percent}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs text-[#e6d5c5]">
                          <span>{loyalty.tier}</span>
                          {loyalty.nextTier ? (
                            <span>
                              Cần thêm{" "}
                              <strong className="text-white">
                                {loyalty.pointsToNextTier.toLocaleString("vi-VN")} điểm
                              </strong>{" "}
                              để thăng hạng <strong className="text-white">{loyalty.nextTier}</strong>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[#faf5f0]">
                              <Sparkles className="w-3.5 h-3.5 text-[#b86b4b]" />
                              Đã đạt hạng cao nhất Diamond
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <KpiStatCard
                        label="Điểm hiện có"
                        value={`${loyalty.points.toLocaleString("vi-VN")} điểm`}
                        hint={
                          loyalty.nextTier
                            ? `Cần thêm ${loyalty.pointsToNextTier.toLocaleString("vi-VN")} điểm lên hạng ${loyalty.nextTier}`
                            : "Bạn đang ở hạng cao nhất"
                        }
                        icon={<Award className="w-4 h-4" />}
                        tone="accent"
                      />
                      <KpiStatCard
                        label="Tổng chi tiêu"
                        value={money(loyalty.totalSpent)}
                        hint="Tính trên các đơn hàng hợp lệ"
                        icon={<ShoppingBag className="w-4 h-4" />}
                      />
                      <KpiStatCard
                        label="Số đơn hợp lệ"
                        value={`${loyalty.ordersCount} đơn`}
                        hint="Không bao gồm đơn hủy hoặc hoàn trả"
                        icon={<CheckCircle2 className="w-4 h-4" />}
                      />
                    </div>

                    <SectionCard
                      title="Đổi điểm nhận mã giảm giá"
                      description="Quy đổi điểm Nari Rewards thành mã ưu đãi riêng dùng ngay tại trang thanh toán (không hạ hạng thành viên)."
                    >
                      {redeemError && (
                        <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                          {redeemError}
                        </div>
                      )}
                      {redeemedVoucher && (
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
                          <div>
                            <div className="font-bold">
                              Đổi thành công: {redeemedVoucher.title}
                            </div>
                            <div className="mt-0.5 text-emerald-800">
                              Mã ưu đãi của bạn:{" "}
                              <code className="rounded bg-white px-2 py-0.5 font-mono font-bold text-[#3d2e24]">
                                {redeemedVoucher.code}
                              </code>{" "}
                              (Đơn tối thiểu {money(redeemedVoucher.minOrderAmount)})
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopyVoucherCode(redeemedVoucher.code)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#3d2e24] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#523d30]"
                          >
                            {copiedVoucherCode === redeemedVoucher.code ? (
                              <>
                                <Check className="h-3.5 w-3.5" /> Đã sao chép
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" /> Sao chép mã
                              </>
                            )}
                          </button>
                        </div>
                      )}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {rewardCatalog.map((reward) => {
                          const canAfford = loyalty.points >= reward.pointsCost;
                          const isBusy = redeemingRewardId === reward.id;
                          return (
                            <div
                              key={reward.id}
                              className="flex flex-col justify-between rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/60 p-4"
                            >
                              <div>
                                <div className="inline-flex items-center gap-1.5 rounded-full bg-[#3d2e24] px-2.5 py-0.5 text-[11px] font-bold text-[#faf5f0]">
                                  <Tag className="h-3 w-3 text-[#e2b08d]" />
                                  {reward.pointsCost.toLocaleString("vi-VN")} điểm
                                </div>
                                <div className="mt-2 text-sm font-bold text-[#1e1b18]">
                                  {reward.title}
                                </div>
                                <p className="mt-1 text-xs leading-relaxed text-[#6e5a4f]">
                                  {reward.description}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={!canAfford || redeemingRewardId !== null}
                                onClick={async () => {
                                  setRedeemError("");
                                  setRedeemingRewardId(reward.id);
                                  try {
                                    const res = await fetch("/api/customer/loyalty", {
                                      method: "POST",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({
                                        action: "redeem",
                                        rewardId: reward.id,
                                        idempotencyKey: crypto.randomUUID(),
                                      }),
                                    });
                                    const json = (await res.json().catch(() => null)) as {
                                      ok?: boolean;
                                      error?: string;
                                      redemption?: {
                                        voucherCode: string;
                                        voucherTitle: string;
                                        discountAmount: number;
                                        minOrderAmount: number;
                                        expiresAt: string;
                                        remainingPoints: number;
                                        ledgerEntry: LoyaltyLedgerItem;
                                      };
                                    } | null;
                                    if (!res.ok || !json?.ok || !json.redemption) {
                                      setRedeemError(json?.error || "Chưa thể đổi điểm lúc này.");
                                      return;
                                    }
                                    setRedeemedVoucher({
                                      code: json.redemption.voucherCode,
                                      title: json.redemption.voucherTitle,
                                      discountAmount: json.redemption.discountAmount,
                                      minOrderAmount: json.redemption.minOrderAmount,
                                      expiresAt: json.redemption.expiresAt,
                                    });
                                    const nextLoyalty: CustomerLoyaltySummary = {
                                      ...loyalty,
                                      points: json.redemption.remainingPoints,
                                    };
                                    setLoyalty(nextLoyalty);
                                    patchPortalDataCache({ loyalty: nextLoyalty });
                                    const nextLedger = json.redemption.ledgerEntry
                                      ? [json.redemption.ledgerEntry, ...loyaltyLedger]
                                      : loyaltyLedger;
                                    if (json.redemption.ledgerEntry) {
                                      setLoyaltyLedger(nextLedger);
                                    }
                                    writeLoyaltyTabCache({
                                      ledger: nextLedger,
                                      vndPerPoint: loyaltyVndPerPoint,
                                      catalog: rewardCatalog,
                                    });
                                    clearVouchersTabCache();
                                  } catch {
                                    setRedeemError("Không thể kết nối máy chủ đổi điểm.");
                                  } finally {
                                    setRedeemingRewardId(null);
                                  }
                                }}
                                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#b86b4b] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#9c573b] disabled:cursor-not-allowed disabled:bg-[#d4beaa] disabled:text-[#6e5a4f]"
                              >
                                {isBusy ? (
                                  <>
                                    <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Đang đổi...
                                  </>
                                ) : canAfford ? (
                                  "Đổi ngay"
                                ) : (
                                  `Thiếu ${(reward.pointsCost - loyalty.points).toLocaleString("vi-VN")} điểm`
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </SectionCard>

                    <SectionCard
                      title="Lịch sử giao dịch điểm thưởng"
                      description="Sao kê cộng/trừ điểm Nari Rewards được ghi nhận trên sổ cái PostgreSQL."
                    >
                      {!loyaltyLedgerLoaded ? (
                        <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#6e5a4f]">
                          <RefreshCw className="h-4 w-4 animate-spin text-[#b86b4b]" />
                          <span>Đang tải lịch sử điểm thưởng...</span>
                        </div>
                      ) : loyaltyLedgerError ? (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                          {loyaltyLedgerError}
                        </div>
                      ) : loyaltyLedger.length === 0 ? (
                        <EmptyStateCard
                          icon={<Award className="w-6 h-6" />}
                          title="Chưa có giao dịch điểm thưởng nào"
                          description="Hoàn tất đơn hàng chính hãng tại Nari Home để tích lũy điểm Nari Rewards tự động."
                          action={
                            <Link
                              href="/"
                              className="inline-flex items-center justify-center rounded-xl bg-[#3d2e24] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#1e1b18]"
                            >
                              Mua sắm tích điểm
                            </Link>
                          }
                        />
                      ) : (
                        <div className="overflow-x-auto rounded-xl border border-[#e6d5c5]">
                          <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                            <thead className="bg-[#f6ece3] text-[#3d2e24]">
                              <tr>
                                <th className="px-3.5 py-2.5 font-semibold">Thời gian</th>
                                <th className="px-3.5 py-2.5 font-semibold">Nội dung giao dịch</th>
                                <th className="px-3.5 py-2.5 text-right font-semibold">Biến động</th>
                                <th className="px-3.5 py-2.5 text-right font-semibold">
                                  Số dư sau GD
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#efe2d4] bg-white">
                              {loyaltyLedger.map((entry) => {
                                const isPositive = entry.deltaPoints >= 0;
                                return (
                                  <tr
                                    key={entry.id}
                                    className="transition hover:bg-[#faf5f0]/70"
                                  >
                                    <td className="whitespace-nowrap px-3.5 py-3 text-[#6e5a4f]">
                                      {formatDateTime(entry.createdAt)}
                                    </td>
                                    <td className="px-3.5 py-3 font-medium text-[#3d2e24]">
                                      {entry.reason}
                                    </td>
                                    <td
                                      className={`whitespace-nowrap px-3.5 py-3 text-right font-bold ${
                                        isPositive ? "text-emerald-700" : "text-red-700"
                                      }`}
                                    >
                                      <span className="inline-flex items-center justify-end gap-0.5">
                                        {isPositive ? (
                                          <ArrowUpRight className="h-3.5 w-3.5" />
                                        ) : (
                                          <ArrowDownRight className="h-3.5 w-3.5" />
                                        )}
                                        {isPositive ? "+" : ""}
                                        {entry.deltaPoints.toLocaleString("vi-VN")} điểm
                                      </span>
                                    </td>
                                    <td className="whitespace-nowrap px-3.5 py-3 text-right font-semibold text-[#3d2e24]">
                                      {entry.balanceAfter.toLocaleString("vi-VN")} điểm
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </SectionCard>

                    <SectionCard
                      title="Bảng mốc hạng thẻ Nari Rewards"
                      description="Điểm tích lũy và hạng thành viên được đồng bộ trực tiếp từ hệ thống Nari Home."
                    >
                      <div className="divide-y divide-[#efe2d4] rounded-xl border border-[#e6d5c5] overflow-hidden">
                        {TIER_MILESTONES.map((milestone) => {
                          const isCurrent = loyalty.tier === milestone.tier;
                          return (
                            <div
                              key={milestone.tier}
                              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 py-3.5 ${
                                isCurrent ? "bg-[#f6ece3]/70" : "bg-white"
                              }`}
                            >
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-bold text-[#3d2e24]">
                                    {milestone.tier}
                                  </span>
                                  <span className="text-xs font-medium text-[#9e7656]">
                                    {milestone.rangeLabel}
                                  </span>
                                  {isCurrent && (
                                    <StatusBadge tone="accent">Hạng hiện tại</StatusBadge>
                                  )}
                                </div>
                                <p className="text-xs text-[#6e5a4f] leading-relaxed">
                                  {milestone.benefit}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </SectionCard>
                  </div>
                )}

                {activeSection === "uu-dai" && (
                  <SectionCard
                    title="Kho ưu đãi & Mã giảm giá"
                    description="Danh sách mã ưu đãi đang hoạt động từ hệ thống Nari Home. Sao chép và áp dụng trực tiếp tại bước thanh toán."
                    actions={
                      <Link
                        href="/thanh-toan"
                        className="inline-flex items-center gap-1 rounded-xl border border-[#e6d5c5] bg-white px-3 py-1.5 text-xs font-semibold text-[#b86b4b] transition hover:border-[#b86b4b] hover:bg-[#faf5f0]"
                      >
                        <span>Dùng mã khi thanh toán</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Link>
                    }
                  >
                    {!vouchersLoaded ? (
                      <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#6e5a4f]">
                        <RefreshCw className="h-4 w-4 animate-spin text-[#b86b4b]" />
                        <span>Đang tải kho mã ưu đãi...</span>
                      </div>
                    ) : vouchersError ? (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                        {vouchersError}
                      </div>
                    ) : vouchers.length === 0 ? (
                      <EmptyStateCard
                        icon={<Tag className="w-6 h-6" />}
                        title="Hiện chưa có mã ưu đãi công khai nào"
                        description="Các chương trình giảm giá theo mùa và Flash Sale sẽ xuất hiện tại đây ngay khi mở bán."
                        action={
                          <Link
                            href="/deals-dang-dien-ra.html"
                            className="inline-flex items-center justify-center rounded-xl bg-[#3d2e24] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#1e1b18]"
                          >
                            Xem Nari Deals đang diễn ra →
                          </Link>
                        }
                      />
                    ) : (
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {vouchers.map((voucher) => {
                          const isCopied = copiedVoucherCode === voucher.code;
                          const remainingUses =
                            voucher.usageLimit !== null
                              ? Math.max(0, voucher.usageLimit - voucher.usedCount)
                              : null;
                          return (
                            <article
                              key={voucher.id}
                              className="flex flex-col justify-between rounded-2xl border border-[#e6d5c5] bg-gradient-to-br from-white to-[#faf5f0] p-4 shadow-[0_2px_10px_rgba(61,46,36,0.04)] transition hover:border-[#b86b4b]/60"
                            >
                              <div className="space-y-2.5">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="inline-flex items-center gap-1.5 rounded-lg bg-[#3d2e24] px-2.5 py-1 font-mono text-xs font-bold tracking-wider text-[#faf5f0]">
                                    <Tag className="w-3.5 h-3.5 text-[#e6d5c5]" />
                                    <span>{voucher.code}</span>
                                  </div>
                                  <span className="rounded-full border border-[#b86b4b]/35 bg-[#f6ece3] px-2.5 py-0.5 text-xs font-bold text-[#b86b4b]">
                                    {voucher.discountType === "percent"
                                      ? `Giảm ${voucher.discountValue}%`
                                      : `Giảm ${money(voucher.discountValue)}`}
                                  </span>
                                </div>

                                <div>
                                  <h3 className="text-sm font-bold text-[#3d2e24]">
                                    {voucher.title}
                                  </h3>
                                  {voucher.description && (
                                    <p className="mt-0.5 text-xs leading-relaxed text-[#6e5a4f]">
                                      {voucher.description}
                                    </p>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5c493e]">
                                  <span>
                                    Đơn tối thiểu:{" "}
                                    <strong className="text-[#3d2e24]">
                                      {voucher.minOrderAmount > 0
                                        ? money(voucher.minOrderAmount)
                                        : "0₫"}
                                    </strong>
                                  </span>
                                  {voucher.discountType === "percent" &&
                                    voucher.maxDiscountAmount && (
                                      <span>
                                        Giảm tối đa:{" "}
                                        <strong className="text-[#3d2e24]">
                                          {money(voucher.maxDiscountAmount)}
                                        </strong>
                                      </span>
                                    )}
                                </div>
                              </div>

                              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[#e6d5c5] pt-3">
                                <div className="flex items-center gap-1.5 text-[11px] text-[#7c685c]">
                                  <Clock className="w-3.5 h-3.5 text-[#b86b4b]" />
                                  <span>HSD: {formatDateShort(voucher.endsAt)}</span>
                                  {remainingUses !== null && (
                                    <span className="text-[#5c493e]">
                                      · Còn {remainingUses} lượt
                                    </span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => void handleCopyVoucherCode(voucher.code)}
                                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                                    isCopied
                                      ? "bg-emerald-700 text-white"
                                      : "bg-[#3d2e24] text-[#faf5f0] hover:bg-[#b86b4b]"
                                  }`}
                                >
                                  {isCopied ? (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Đã sao chép</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Sao chép mã</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </SectionCard>
                )}

                {activeSection === "yeu-thich" && (
                  <SectionCard
                    title="Sản phẩm yêu thích"
                    description={`Danh sách sản phẩm bạn đã lưu được đồng bộ trực tiếp trên tài khoản (${wishlistItems.length} sản phẩm).`}
                  >
                    {!wishlistLoaded ? (
                      <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#6e5a4f]">
                        <RefreshCw className="h-4 w-4 animate-spin text-[#b86b4b]" />
                        <span>Đang tải danh sách yêu thích...</span>
                      </div>
                    ) : wishlistItems.length === 0 ? (
                      <div className="space-y-4">
                        {wishlistError && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                            {wishlistError}
                          </div>
                        )}
                        <EmptyStateCard
                          icon={<Heart className="w-6 h-6" />}
                          title="Chưa có sản phẩm yêu thích nào"
                          description="Nhấn biểu tượng trái tim trên các sản phẩm mỹ phẩm bạn quan tâm để lưu lại và theo dõi giá ưu đãi."
                          action={
                            <div className="flex flex-wrap items-center justify-center gap-2.5">
                              <Link
                                href="/gio-hang"
                                className="inline-flex items-center justify-center rounded-xl bg-[#3d2e24] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#1e1b18]"
                              >
                                Xem giỏ hàng ({cartCount})
                              </Link>
                              <Link
                                href="/"
                                className="inline-flex items-center justify-center rounded-xl border border-[#d9c5b2] bg-white px-5 py-2.5 text-xs font-semibold text-[#3d2e24] transition hover:border-[#9e7656] hover:bg-[#faf5f0]"
                              >
                                Khám phá sản phẩm
                              </Link>
                            </div>
                          }
                        />
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {wishlistError && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                            {wishlistError}
                          </div>
                        )}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          {wishlistItems.map((entry) => {
                            const meta = wishlistMetaMap[entry.productSlug];
                            const displayName = meta?.name || humanizeSlug(entry.productSlug);
                            const isRemoving = removingWishlistSlug === entry.productSlug;
                            return (
                              <article
                                key={entry.productSlug}
                                className="flex gap-3.5 rounded-2xl border border-[#e6d5c5] bg-white p-3.5 transition hover:border-[#b86b4b]/60"
                              >
                                <Link
                                  href={`/san-pham/${entry.productSlug}`}
                                  className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#f3e8dd] bg-[#faf5f0]"
                                >
                                  {meta?.image ? (
                                    <Image
                                      src={meta.image}
                                      alt={displayName}
                                      width={80}
                                      height={80}
                                      unoptimized
                                      className="h-full w-full object-contain p-1"
                                    />
                                  ) : (
                                    <Heart className="h-6 w-6 text-[#b86b4b]/60" />
                                  )}
                                </Link>

                                <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                                  <div className="min-w-0">
                                    {meta?.brand && (
                                      <span className="block truncate text-[10px] font-semibold uppercase tracking-wider text-[#9e7656]">
                                        {meta.brand}
                                      </span>
                                    )}
                                    <Link
                                      href={`/san-pham/${entry.productSlug}`}
                                      className="line-clamp-2 text-xs font-semibold leading-snug text-[#3d2e24] hover:text-[#b86b4b]"
                                    >
                                      {displayName}
                                    </Link>
                                    {meta?.price !== null && meta?.price !== undefined ? (
                                      <div className="mt-1 text-sm font-bold text-[#b86b4b]">
                                        {money(meta.price)}
                                      </div>
                                    ) : (
                                      <div className="mt-1 font-mono text-[11px] text-[#7c685c] truncate">
                                        {entry.productSlug}
                                      </div>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        addToCart(entry.productSlug, 1, { name: displayName });
                                        setSaveSuccessMsg(
                                          `Đã thêm "${displayName}" vào giỏ hàng.`,
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 rounded-lg bg-[#3d2e24] px-2.5 py-1.5 text-[11px] font-semibold text-[#faf5f0] transition hover:bg-[#b86b4b]"
                                    >
                                      <ShoppingCart className="w-3 h-3" />
                                      <span>Thêm vào giỏ</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isRemoving}
                                      onClick={() => void handleRemoveWishlist(entry.productSlug)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span>{isRemoving ? "Đang xóa..." : "Bỏ thích"}</span>
                                    </button>
                                  </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </SectionCard>
                )}

                {activeSection === "hoi-dap" && (
                  <SectionCard
                    title="Hỏi đáp & Hỗ trợ khách hàng"
                    description="Giải đáp nhanh các thắc mắc về giao hàng NariNow 2H, đơn hàng và Nari Rewards."
                  >
                    <div className="space-y-5">
                      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/70 px-4 py-3 text-xs text-[#5c493e]">
                        <span className="inline-flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-[#b86b4b]" />
                          Tổng đài CSKH miễn phí: <strong className="text-[#3d2e24]">1800 6324</strong>
                        </span>
                        <span className="hidden sm:inline text-[#d8b89c]">•</span>
                        <span className="inline-flex items-center gap-1.5">
                          <Mail className="w-3.5 h-3.5 text-[#b86b4b]" />
                          Email: <strong className="text-[#3d2e24]">cskh@narihome.io.vn</strong>
                        </span>
                      </div>

                      <div className="divide-y divide-[#efe2d4] rounded-2xl border border-[#e6d5c5] overflow-hidden">
                        {faqs.map((item, idx) => {
                          const isOpen = faqOpen === idx;
                          return (
                            <div key={item.q} className="bg-white">
                              <button
                                type="button"
                                onClick={() => setFaqOpen(isOpen ? null : idx)}
                                aria-expanded={isOpen}
                                className="w-full px-4 py-3.5 text-left text-xs font-semibold text-[#3d2e24] flex items-center justify-between gap-3 transition hover:bg-[#faf5f0]/60"
                              >
                                <span>{item.q}</span>
                                <ChevronDown
                                  className={`w-4 h-4 shrink-0 text-[#9e7656] transition-transform duration-200 ${
                                    isOpen ? "rotate-180" : ""
                                  }`}
                                />
                              </button>
                              {isOpen && (
                                <p className="px-4 pb-4 text-xs text-[#6e5a4f] leading-relaxed">
                                  {item.a}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="rounded-2xl border border-[#e6d5c5] bg-[#faf5f0] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2.5 text-[#3d2e24]">
                          <ShieldCheck className="w-4 h-4 shrink-0 text-[#b86b4b]" />
                          <span>
                            Cần hỗ trợ thêm về đơn hàng hoặc đổi trả? Xem trang Trung tâm Hỗ trợ Nari Home.
                          </span>
                        </div>
                        <Link
                          href="/ho-tro"
                          className="font-semibold text-[#b86b4b] hover:underline whitespace-nowrap"
                        >
                          Mở Trung tâm Hỗ trợ →
                        </Link>
                      </div>
                    </div>
                  </SectionCard>
                )}

                {/* Compact Mobile Quick Summary */}
                <div className="lg:hidden rounded-2xl border border-[#e6d5c5] bg-white p-4 text-xs space-y-2.5 shadow-[0_2px_14px_rgba(61,46,36,0.04)]">
                  <div className="flex items-center justify-between gap-2 text-[#6e5a4f]">
                    <span>Giỏ hàng hiện tại</span>
                    <Link href="/gio-hang" className="font-semibold text-[#b86b4b] hover:underline">
                      {cartCount} sản phẩm
                    </Link>
                  </div>
                  <div className="h-px bg-[#f3e8dd]" />
                  <div className="flex items-center justify-between gap-2 text-[#6e5a4f]">
                    <span className="shrink-0">Khu vực giao hàng</span>
                    <button
                      type="button"
                      onClick={() => setShowLocationModal(true)}
                      className="font-semibold text-[#3d2e24] underline truncate max-w-[180px]"
                    >
                      {userLocationShort}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      <Footer />
      {showLocationModal && <LocationDialog onClose={() => setShowLocationModal(false)} />}
    </>
  );
}
