"use client";

import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ShoppingCart,
  CheckCircle2,
  MapPin,
  Truck,
  AlertTriangle,
  Copy,
  Check,
  Loader2,
  Tag,
  X,
  BookUser,
} from "lucide-react";
import { cartItemKey, readCart, saveCart } from "@/lib/cart";
import { money, findCatalogProduct } from "@/lib/catalog";
import {
  calculateShippingFee,
  DEFAULT_SHIPPING_FEE,
  doesBranchMatchProvince,
  evaluateNariNowEligibility,
  NARINOW_FREE_SHIPPING_THRESHOLD,
  STANDARD_FREE_SHIPPING_THRESHOLD,
  type DeliveryType,
} from "@/lib/shipping-policy";
import type { StoreBranchInfo } from "@/lib/backend-contracts";
import type { LiveCatalogOverridesState } from "@/lib/live-catalog";
import { getNewArrivals } from "@/lib/new-arrivals";
import {
  VIETNAM_LOCATIONS,
  readLocation,
  formatLocationShort,
  isNariNowDistrict,
  LOCATION_CHANGE_EVENT,
  type LocationSelection,
} from "@/lib/campaigns-location";
import { Footer } from "@/components/sites/nari/footer";
import { NariHomeLogo } from "@/components/sites/nari/nari-home-logo";
import { AUTH_CHANGE_EVENT } from "@/lib/auth";
import { fetchSessionCapabilities } from "@/lib/session-capabilities";

const subscribe = (callback: () => void) => {
  window.addEventListener("demo-cart-change", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("demo-cart-change", callback);
    window.removeEventListener("storage", callback);
  };
};

const snapshot = () => localStorage.getItem("nari-cart") ?? "[]";

const MANUAL_PROVINCE_VALUE = "__MANUAL__";

export interface CheckoutRowItem {
  slug: string;
  quantity: number;
  variantSku?: string;
  variantLabel?: string;
  product: {
    slug: string;
    brand: string;
    name: string;
    price: number;
    image?: string;
  };
}

interface CheckoutVietQrSummary {
  qrUrl: string;
  bankId?: string;
  accountNo?: string;
  accountName?: string;
  amount?: number;
  orderCode?: string;
}

interface SubmittedOrderSummary {
  orderCode: string;
  recipientName: string;
  recipientPhone: string;
  shippingAddress: string;
  branchName: string;
  deliveryType: string;
  note: string;
  paymentMethod: string;
  totalAmount: number;
  voucherCode: string | null;
  discountAmount: number;
  vietQr: CheckoutVietQrSummary | null;
}

interface PublicVoucherItem {
  id: string;
  code: string;
  title: string;
  description: string;
  discountType: "percent" | "fixed";
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  endsAt: string | null;
}

interface AppliedVoucherState {
  code: string;
  title: string;
  discountAmount: number;
  quotedSubtotal: number;
}

interface SavedCustomerAddress {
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

const CHECKOUT_CACHE_TTL_MS = 60_000;
let checkoutVouchersCache: { items: PublicVoucherItem[]; fetchedAt: number } | null = null;
let checkoutAddressesCache: { items: SavedCustomerAddress[]; fetchedAt: number } | null = null;

if (typeof window !== "undefined") {
  window.addEventListener(AUTH_CHANGE_EVENT, () => {
    checkoutAddressesCache = null;
  });
}

function readFreshCheckoutVouchers(): PublicVoucherItem[] | null {
  if (!checkoutVouchersCache) return null;
  if (Date.now() - checkoutVouchersCache.fetchedAt >= CHECKOUT_CACHE_TTL_MS) {
    checkoutVouchersCache = null;
    return null;
  }
  return checkoutVouchersCache.items;
}

function readFreshCheckoutAddresses(): SavedCustomerAddress[] | null {
  if (!checkoutAddressesCache) return null;
  if (Date.now() - checkoutAddressesCache.fetchedAt >= CHECKOUT_CACHE_TTL_MS) {
    checkoutAddressesCache = null;
    return null;
  }
  return checkoutAddressesCache.items;
}

function parseVietQr(raw: unknown): CheckoutVietQrSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.qrUrl !== "string" || !record.qrUrl) return null;
  return {
    qrUrl: record.qrUrl,
    bankId: typeof record.bankId === "string" ? record.bankId : undefined,
    accountNo: typeof record.accountNo === "string" ? record.accountNo : undefined,
    accountName: typeof record.accountName === "string" ? record.accountName : undefined,
    amount: typeof record.amount === "number" ? record.amount : undefined,
    orderCode: typeof record.orderCode === "string" ? record.orderCode : undefined,
  };
}

function parsePublicVouchers(raw: unknown): PublicVoucherItem[] {
  if (!Array.isArray(raw)) return [];
  const list: PublicVoucherItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.code !== "string" || !item.code) continue;
    list.push({
      id: typeof item.id === "string" ? item.id : item.code,
      code: item.code,
      title: typeof item.title === "string" ? item.title : item.code,
      description: typeof item.description === "string" ? item.description : "",
      discountType: item.discountType === "percent" ? "percent" : "fixed",
      discountValue: typeof item.discountValue === "number" ? item.discountValue : 0,
      maxDiscountAmount:
        typeof item.maxDiscountAmount === "number" ? item.maxDiscountAmount : null,
      minOrderAmount: typeof item.minOrderAmount === "number" ? item.minOrderAmount : 0,
      endsAt: typeof item.endsAt === "string" ? item.endsAt : null,
    });
  }
  return list;
}

function parseSavedAddresses(raw: unknown): SavedCustomerAddress[] {
  if (!Array.isArray(raw)) return [];
  const list: SavedCustomerAddress[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || !item.id) continue;
    list.push({
      id: item.id,
      label: typeof item.label === "string" && item.label ? item.label : "Địa chỉ",
      recipientName: typeof item.recipientName === "string" ? item.recipientName : "",
      recipientPhone: typeof item.recipientPhone === "string" ? item.recipientPhone : "",
      province: typeof item.province === "string" ? item.province : "",
      district: typeof item.district === "string" ? item.district : "",
      ward: typeof item.ward === "string" ? item.ward : "",
      streetAddress: typeof item.streetAddress === "string" ? item.streetAddress : "",
      fullAddress: typeof item.fullAddress === "string" ? item.fullAddress : "",
      isDefault: item.isDefault === true,
    });
  }
  return list;
}

function findMatchingProvince(provinceName: string) {
  const normalized = provinceName.trim().toLowerCase();
  if (!normalized) return null;
  return (
    VIETNAM_LOCATIONS.find(
      (prov) =>
        prov.name.toLowerCase() === normalized ||
        normalized.includes(prov.name.toLowerCase()) ||
        prov.name.toLowerCase().includes(normalized),
    ) ?? null
  );
}

function findMatchingDistrict(provinceName: string, districtName: string) {
  const prov = findMatchingProvince(provinceName);
  if (!prov) return null;
  const normalized = districtName.trim().toLowerCase();
  if (!normalized) return null;
  return (
    prov.districts.find(
      (dist) =>
        dist.name.toLowerCase() === normalized ||
        normalized.includes(dist.name.toLowerCase()) ||
        dist.name.toLowerCase().includes(normalized),
    ) ?? null
  );
}

function formatVoucherBenefit(voucher: PublicVoucherItem): string {
  if (voucher.discountType === "percent") {
    return voucher.maxDiscountAmount
      ? `Giảm ${voucher.discountValue}% (tối đa ${money(voucher.maxDiscountAmount)})`
      : `Giảm ${voucher.discountValue}%`;
  }
  return `Giảm ${money(voucher.discountValue)}`;
}

function findMatchingBranchForProvince(
  branches: StoreBranchInfo[],
  provinceName: string,
): StoreBranchInfo | null {
  if (!provinceName.trim() || branches.length === 0) return null;
  return (
    branches.find((branch) => doesBranchMatchProvince(branch.city, provinceName)) ?? null
  );
}

function getInitialAddressState() {
  const loc = readLocation();
  if (loc && loc.province) {
    const matchedProvince = findMatchingProvince(loc.province);
    if (matchedProvince) {
      const matchedDistrict = loc.district
        ? findMatchingDistrict(matchedProvince.name, loc.district)
        : null;
      return {
        province: matchedProvince.name,
        district: matchedDistrict?.name ?? "",
        streetOrWard: loc.ward || "",
        manualMode: false,
        manualAddress: "",
      };
    }
    const parts = [loc.ward, loc.district, loc.province].filter(Boolean);
    return {
      province: "",
      district: "",
      streetOrWard: "",
      manualMode: true,
      manualAddress: parts.join(", "),
    };
  }
  return {
    province: "",
    district: "",
    streetOrWard: "",
    manualMode: false,
    manualAddress: "",
  };
}

export function CheckoutView({
  liveCatalog,
  branches = [],
}: {
  liveCatalog?: LiveCatalogOverridesState;
  branches?: StoreBranchInfo[];
}) {
  const cart = useSyncExternalStore(subscribe, snapshot, () => "[]");
  const items = cart === "[]" ? [] : readCart();

  const rows: CheckoutRowItem[] = [];
  const unknownSlugs: string[] = [];

  for (const item of items) {
    if (liveCatalog?.deletedSlugs.includes(item.slug)) continue;
    const catalogItem = findCatalogProduct(item.slug, liveCatalog);
    if (catalogItem) {
      const matchedVariant = item.variantSku
        ? (catalogItem.variants || []).find(
            (v) => v.isActive && v.sku.toLowerCase() === item.variantSku!.toLowerCase(),
          )
        : undefined;
      rows.push({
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
      });
      continue;
    }

    const observed = getNewArrivals(liveCatalog).find((p) => p.slug === item.slug);
    if (observed) {
      rows.push({
        ...item,
        product: {
          slug: observed.slug,
          brand: observed.brand,
          name: observed.name,
          price: observed.numericPrice,
          image: observed.detail?.images[0] || observed.image,
        },
      });
      continue;
    }

    unknownSlugs.push(item.slug);
  }

  const [initialAddr] = useState(getInitialAddressState);

  const [branchId, setBranchId] = useState<string>(() => {
    const matched = findMatchingBranchForProvince(branches, initialAddr.province);
    return matched?.id ?? branches[0]?.id ?? "";
  });
  const [selectedProvince, setSelectedProvince] = useState<string>(initialAddr.province);
  const [selectedDistrict, setSelectedDistrict] = useState<string>(initialAddr.district);
  const [streetAddress, setStreetAddress] = useState<string>(initialAddr.streetOrWard);
  const [manualAddressMode, setManualAddressMode] = useState<boolean>(initialAddr.manualMode);
  const [manualAddress, setManualAddress] = useState<string>(initialAddr.manualAddress);
  const [deliveryType, setDeliveryType] = useState<DeliveryType>(() => {
    const initialProvinceRec = VIETNAM_LOCATIONS.find((p) => p.name === initialAddr.province);
    const eligibility = evaluateNariNowEligibility({
      province: initialAddr.province,
      district: initialAddr.district,
      manualAddressMode: initialAddr.manualMode,
      branches,
      isDistrictEligible:
        Boolean(initialAddr.province && initialAddr.district) &&
        isNariNowDistrict(initialAddr.province, initialAddr.district),
      provinceHasAnyEligibleDistrict: initialProvinceRec
        ? initialProvinceRec.districts.some((d) => d.isNariNowEligible)
        : undefined,
    });
    return eligibility.eligible ? "NariNow 2H" : "Tiêu chuẩn";
  });

  const [savedAddresses, setSavedAddresses] = useState<SavedCustomerAddress[]>(
    () => readFreshCheckoutAddresses() ?? [],
  );
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState<string>("");

  const [availableVouchers, setAvailableVouchers] = useState<PublicVoucherItem[]>(
    () => readFreshCheckoutVouchers() ?? [],
  );
  const [voucherInput, setVoucherInput] = useState<string>("");
  const [appliedVoucher, setAppliedVoucher] = useState<AppliedVoucherState | null>(null);
  const [voucherBusy, setVoucherBusy] = useState<boolean>(false);
  const [voucherError, setVoucherError] = useState<string>("");

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [note, setNote] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [payment, setPayment] = useState("cod");
  const [review, setReview] = useState(false);
  const [savedLoc, setSavedLoc] = useState<LocationSelection | null>(() => readLocation());
  const [createdOrderCode, setCreatedOrderCode] = useState<string>("");
  const [submittedSummary, setSubmittedSummary] = useState<SubmittedOrderSummary | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [copiedOrderCode, setCopiedOrderCode] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  const selectedProvinceRecord =
    VIETNAM_LOCATIONS.find((prov) => prov.name === selectedProvince) ?? null;
  const availableDistricts = selectedProvinceRecord?.districts ?? [];
  const hasStructuredRegion = !manualAddressMode && Boolean(selectedProvince);
  const nariNowEligibility = evaluateNariNowEligibility({
    province: selectedProvince,
    district: selectedDistrict,
    manualAddressMode,
    branches,
    isDistrictEligible:
      Boolean(selectedProvince && selectedDistrict) &&
      isNariNowDistrict(selectedProvince, selectedDistrict),
    provinceHasAnyEligibleDistrict: selectedProvinceRecord
      ? selectedProvinceRecord.districts.some((d) => d.isNariNowEligible)
      : undefined,
  });
  const isNariNowAvailable = nariNowEligibility.eligible;
  const effectiveDeliveryType: DeliveryType = isNariNowAvailable ? deliveryType : "Tiêu chuẩn";
  const regionNariNowStatus: "eligible" | "standard-only" | "unknown" =
    nariNowEligibility.reason === "eligible"
      ? "eligible"
      : nariNowEligibility.reason === "unknown"
        ? "unknown"
        : "standard-only";

  const composedShippingAddress = manualAddressMode
    ? manualAddress.trim()
    : [streetAddress.trim(), selectedDistrict.trim(), selectedProvince.trim()]
        .filter(Boolean)
        .join(", ");

  const subtotal = rows.reduce((sum, row) => sum + row.product.price * row.quantity, 0);
  const discountAmount = appliedVoucher
    ? Math.min(subtotal, Math.max(0, appliedVoucher.discountAmount))
    : 0;
  const estimatedShippingFee =
    rows.length > 0 ? calculateShippingFee(subtotal, effectiveDeliveryType) : 0;
  const estimatedTotal = Math.max(0, subtotal - discountAmount) + estimatedShippingFee;

  useEffect(() => {
    idempotencyKeyRef.current = null;
  }, [
    cart,
    name,
    phone,
    recipientEmail,
    composedShippingAddress,
    note,
    payment,
    branchId,
    effectiveDeliveryType,
    appliedVoucher?.code,
  ]);

  // Fetch public active vouchers & customer saved addresses (only for authenticated sessions)
  useEffect(() => {
    const controller = new AbortController();

    if (!readFreshCheckoutVouchers()) {
      fetch("/api/vouchers", { cache: "no-store", signal: controller.signal })
        .then(async (res) => {
          if (!res.ok) return;
          const data: unknown = await res.json().catch(() => null);
          if (controller.signal.aborted || !data || typeof data !== "object") return;
          const obj = data as Record<string, unknown>;
          const parsed = parsePublicVouchers(obj.vouchers);
          checkoutVouchersCache = { items: parsed, fetchedAt: Date.now() };
          setAvailableVouchers(parsed);
        })
        .catch(() => {});
    }

    if (!readFreshCheckoutAddresses()) {
      void fetchSessionCapabilities()
        .then(async (session) => {
          if (controller.signal.aborted || !session.authenticated) return;
          const res = await fetch("/api/customer/addresses", {
            cache: "no-store",
            signal: controller.signal,
          });
          if (!res.ok) return;
          const data: unknown = await res.json().catch(() => null);
          if (controller.signal.aborted || !data || typeof data !== "object") return;
          const obj = data as Record<string, unknown>;
          const parsed = parseSavedAddresses(obj.addresses);
          checkoutAddressesCache = { items: parsed, fetchedAt: Date.now() };
          setSavedAddresses(parsed);
        })
        .catch(() => {});
    }

    const handleAuthChange = () => {
      checkoutAddressesCache = null;
      setSavedAddresses([]);
      setSelectedSavedAddressId("");
      void fetchSessionCapabilities()
        .then(async (session) => {
          if (controller.signal.aborted || !session.authenticated) return;
          const res = await fetch("/api/customer/addresses", {
            cache: "no-store",
            signal: controller.signal,
          });
          if (!res.ok) return;
          const data: unknown = await res.json().catch(() => null);
          if (controller.signal.aborted || !data || typeof data !== "object") return;
          const obj = data as Record<string, unknown>;
          const parsed = parseSavedAddresses(obj.addresses);
          checkoutAddressesCache = { items: parsed, fetchedAt: Date.now() };
          setSavedAddresses(parsed);
        })
        .catch(() => {});
    };

    window.addEventListener(AUTH_CHANGE_EVENT, handleAuthChange);

    return () => {
      controller.abort();
      window.removeEventListener(AUTH_CHANGE_EVENT, handleAuthChange);
    };
  }, []);

  // Re-validate applied voucher asynchronously when cart subtotal changes
  useEffect(() => {
    if (!appliedVoucher || subtotal <= 0 || appliedVoucher.quotedSubtotal === subtotal) return;
    const controller = new AbortController();

    fetch("/api/vouchers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: appliedVoucher.code,
        subtotal,
        phone: phone.trim() || undefined,
      }),
      signal: controller.signal,
    })
      .then(async (res) => {
        const data: unknown = await res.json().catch(() => null);
        if (controller.signal.aborted) return;
        const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
        if (!res.ok || !obj?.ok) {
          setAppliedVoucher(null);
          setVoucherError(
            typeof obj?.error === "string"
              ? obj.error
              : "Mã ưu đãi không còn thỏa điều kiện giỏ hàng hiện tại.",
          );
          return;
        }
        const nextDiscount =
          typeof obj.discountAmount === "number" ? obj.discountAmount : 0;
        setAppliedVoucher((prev) =>
          prev
            ? { ...prev, discountAmount: nextDiscount, quotedSubtotal: subtotal }
            : null,
        );
      })
      .catch(() => {});

    return () => controller.abort();
  }, [appliedVoucher, subtotal, phone]);

  useEffect(() => {
    const handleLocChange = () => {
      const loc = readLocation();
      setSavedLoc(loc);
      if (loc && loc.province) {
        const matchedProv = findMatchingProvince(loc.province);
        if (matchedProv) {
          const matchedDist = loc.district
            ? findMatchingDistrict(matchedProv.name, loc.district)
            : null;
          setSelectedProvince((prev) => (prev ? prev : matchedProv.name));
          if (matchedDist) {
            setSelectedDistrict((prev) => (prev ? prev : matchedDist.name));
            if (!isNariNowDistrict(matchedProv.name, matchedDist.name)) {
              setDeliveryType("Tiêu chuẩn");
            }
          }
          if (loc.ward) {
            setStreetAddress((prev) => (prev ? prev : loc.ward));
          }
        }
      }
    };

    window.addEventListener(LOCATION_CHANGE_EVENT, handleLocChange);
    window.addEventListener("storage", handleLocChange);
    return () => {
      window.removeEventListener(LOCATION_CHANGE_EVENT, handleLocChange);
      window.removeEventListener("storage", handleLocChange);
    };
  }, []);

  function handleSelectSavedAddress(addr: SavedCustomerAddress) {
    setSelectedSavedAddressId(addr.id);
    if (addr.recipientName) setName(addr.recipientName);
    if (addr.recipientPhone) setPhone(addr.recipientPhone);

    const matchedProv = addr.province ? findMatchingProvince(addr.province) : null;
    if (matchedProv) {
      const matchedDist = addr.district
        ? findMatchingDistrict(matchedProv.name, addr.district)
        : null;
      const streetWithWard = [addr.streetAddress, addr.ward].filter(Boolean).join(", ");
      setManualAddressMode(false);
      setSelectedProvince(matchedProv.name);
      setSelectedDistrict(matchedDist?.name ?? "");
      setStreetAddress(streetWithWard || addr.fullAddress);
      if (matchedDist) {
        if (!isNariNowDistrict(matchedProv.name, matchedDist.name)) {
          setDeliveryType("Tiêu chuẩn");
        }
      } else if (!matchedProv.districts.some((d) => d.isNariNowEligible)) {
        setDeliveryType("Tiêu chuẩn");
      }
    } else {
      setManualAddressMode(true);
      setManualAddress(addr.fullAddress || addr.streetAddress);
      setSelectedProvince("");
      setSelectedDistrict("");
      setDeliveryType("Tiêu chuẩn");
    }
  }

  function handleProvinceChange(value: string) {
    setSelectedSavedAddressId("");
    if (value === MANUAL_PROVINCE_VALUE) {
      const currentCombined = [streetAddress.trim(), selectedDistrict.trim(), selectedProvince.trim()]
        .filter(Boolean)
        .join(", ");
      setManualAddressMode(true);
      if (currentCombined && !manualAddress) {
        setManualAddress(currentCombined);
      }
      setSelectedProvince("");
      setSelectedDistrict("");
      setDeliveryType("Tiêu chuẩn");
      return;
    }

    setManualAddressMode(false);
    setSelectedProvince(value);
    setSelectedDistrict("");
    setFieldErrors((prev) => ({ ...prev, province: "", district: "" }));
    const matchedBranch = findMatchingBranchForProvince(branches, value);
    if (matchedBranch) {
      setBranchId(matchedBranch.id);
    }
    const prov = VIETNAM_LOCATIONS.find((item) => item.name === value);
    const nextEligibility = evaluateNariNowEligibility({
      province: value,
      district: "",
      manualAddressMode: false,
      branches,
      isDistrictEligible: false,
      provinceHasAnyEligibleDistrict: prov
        ? prov.districts.some((d) => d.isNariNowEligible)
        : undefined,
    });
    if (!nextEligibility.eligible) {
      setDeliveryType("Tiêu chuẩn");
    }
  }

  function handleDistrictChange(value: string) {
    setSelectedSavedAddressId("");
    setSelectedDistrict(value);
    setFieldErrors((prev) => ({ ...prev, district: "" }));
    const nextEligibility = evaluateNariNowEligibility({
      province: selectedProvince,
      district: value,
      manualAddressMode: false,
      branches,
      isDistrictEligible:
        Boolean(selectedProvince && value) && isNariNowDistrict(selectedProvince, value),
    });
    if (!nextEligibility.eligible) {
      setDeliveryType("Tiêu chuẩn");
    }
  }

  function handleToggleManualMode() {
    setSelectedSavedAddressId("");
    if (!manualAddressMode) {
      const combined = [streetAddress.trim(), selectedDistrict.trim(), selectedProvince.trim()]
        .filter(Boolean)
        .join(", ");
      if (combined) setManualAddress(combined);
      setManualAddressMode(true);
      setDeliveryType("Tiêu chuẩn");
    } else {
      setManualAddressMode(false);
    }
  }

  async function applyVoucherCode(rawCode: string) {
    const normalized = rawCode.trim().toUpperCase();
    if (!normalized) {
      setVoucherError("Vui lòng nhập mã ưu đãi cần áp dụng.");
      return;
    }
    if (voucherBusy) return;

    setVoucherBusy(true);
    setVoucherError("");
    try {
      const response = await fetch("/api/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: normalized,
          subtotal,
          phone: phone.trim() || undefined,
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      const obj = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;

      if (!response.ok || !obj?.ok) {
        setVoucherError(
          typeof obj?.error === "string" && obj.error
            ? obj.error
            : "Mã ưu đãi không hợp lệ hoặc chưa đủ điều kiện áp dụng.",
        );
        return;
      }

      const voucherObj =
        obj.voucher && typeof obj.voucher === "object"
          ? (obj.voucher as Record<string, unknown>)
          : null;
      const confirmedCode =
        typeof obj.code === "string" && obj.code ? obj.code : normalized;
      const confirmedTitle =
        voucherObj && typeof voucherObj.title === "string" && voucherObj.title
          ? voucherObj.title
          : confirmedCode;
      const discount = typeof obj.discountAmount === "number" ? obj.discountAmount : 0;

      setAppliedVoucher({
        code: confirmedCode,
        title: confirmedTitle,
        discountAmount: discount,
        quotedSubtotal: subtotal,
      });
      setVoucherInput(confirmedCode);
      setVoucherError("");
    } catch {
      setVoucherError("Không thể kết nối máy chủ kiểm tra mã ưu đãi. Vui lòng thử lại.");
    } finally {
      setVoucherBusy(false);
    }
  }

  function handleRemoveVoucher() {
    setAppliedVoucher(null);
    setVoucherInput("");
    setVoucherError("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !rows.length) return;

    const nextErrors: Record<string, string> = {};
    if (!name.trim()) {
      nextErrors.name = "Vui lòng nhập họ và tên người nhận.";
    }
    const normalizedPhone = phone.trim();
    if (!normalizedPhone) {
      nextErrors.phone = "Vui lòng nhập số điện thoại nhận hàng.";
    } else if (!/^0\d{9}$/.test(normalizedPhone)) {
      nextErrors.phone = "Số điện thoại phải gồm đúng 10 chữ số và bắt đầu bằng số 0.";
    }
    const trimmedEmail = recipientEmail.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email = "Email không đúng định dạng (ví dụ: ten@email.com).";
    }
    if (!manualAddressMode) {
      if (!selectedProvince.trim()) {
        nextErrors.province = "Vui lòng chọn Tỉnh / Thành phố.";
      }
      if (selectedProvince.trim() && !selectedDistrict.trim()) {
        nextErrors.district = "Vui lòng chọn Quận / Huyện.";
      }
      if (!streetAddress.trim()) {
        nextErrors.address = "Vui lòng nhập số nhà, tên đường, phường/xã.";
      }
    } else if (!manualAddress.trim()) {
      nextErrors.address = "Vui lòng nhập đầy đủ địa chỉ nhận hàng.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setSubmitError("Vui lòng kiểm tra và điền đầy đủ thông tin nhận hàng bên dưới.");
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    setSubmitError("");
    setReview(false);

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = crypto.randomUUID();
    }

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          branchId: branchId || undefined,
          recipientName: name.trim(),
          recipientPhone: normalizedPhone,
          recipientEmail: trimmedEmail || undefined,
          shippingAddress: composedShippingAddress,
          note,
          deliveryType: effectiveDeliveryType,
          paymentMethod: payment,
          voucherCode: appliedVoucher?.code || undefined,
          items: rows.map((row) => ({
            slug: row.slug,
            ...(row.variantSku ? { sku: row.variantSku } : {}),
            quantity: row.quantity,
          })),
        }),
      });

      const payload: unknown = await response.json().catch(() => null);
      const obj = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;

      if (!response.ok) {
        if (response.status >= 400 && response.status < 500) {
          idempotencyKeyRef.current = null;
        }
        const serverError = obj && typeof obj.error === "string" && obj.error ? obj.error : null;
        throw new Error(
          serverError ||
            "Chưa thể tạo đơn hàng. Dịch vụ đặt hàng hiện chưa khả dụng; giỏ hàng của bạn được giữ nguyên.",
        );
      }

      const returnedCode =
        obj && typeof obj.orderCode === "string" && obj.orderCode
          ? obj.orderCode
          : obj && typeof obj.code === "string" && obj.code
            ? obj.code
            : "";
      if (!returnedCode) {
        throw new Error("Máy chủ chưa trả mã xác nhận đơn hàng. Vui lòng thử lại sau.");
      }

      const orderRecord =
        obj?.order && typeof obj.order === "object" ? (obj.order as Record<string, unknown>) : null;
      const serverTotal =
        orderRecord && typeof orderRecord.totalAmount === "number"
          ? orderRecord.totalAmount
          : estimatedTotal;
      const serverDiscount =
        orderRecord && typeof orderRecord.discountAmount === "number"
          ? orderRecord.discountAmount
          : discountAmount;
      const vietQr = parseVietQr(obj?.vietQr);

      const selectedBranch = branches.find((b) => b.id === branchId);

      setSubmittedSummary({
        orderCode: returnedCode,
        recipientName: name.trim(),
        recipientPhone: normalizedPhone,
        shippingAddress: composedShippingAddress,
        branchName: selectedBranch
          ? `${selectedBranch.name} (${selectedBranch.district}, ${selectedBranch.city})`
          : "",
        deliveryType: effectiveDeliveryType,
        note,
        paymentMethod: payment,
        totalAmount: serverTotal,
        voucherCode: appliedVoucher?.code ?? null,
        discountAmount: serverDiscount,
        vietQr,
      });

      saveCart([], { skipServerSync: true });
      void fetch("/api/customer/cart", { method: "DELETE" }).catch(() => {});
      idempotencyKeyRef.current = null;
      setCreatedOrderCode(returnedCode);
      setReview(true);
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "Không thể kết nối dịch vụ đặt hàng. Vui lòng thử lại sau.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="cart-top">
        <div className="wrap">
          <Link href="/" aria-label="Nari Home">
            <NariHomeLogo theme="light" compact={true} />
          </Link>
          <div>
            <ShoppingCart /> THÔNG TIN ĐẶT HÀNG
          </div>
          <Link href="/gio-hang">Quay lại giỏ hàng</Link>
        </div>
      </div>

      <main className="wrap cart-page">
        <div className="breadcrumbs">
          <Link href="/">Trang chủ</Link> › <Link href="/gio-hang">Giỏ hàng</Link> › Thanh toán
        </div>
        <h1>
          Thông tin đặt hàng <small>({rows.length} sản phẩm)</small>
        </h1>

        {unknownSlugs.length > 0 && (
          <div
            role="alert"
            className="mb-3.5 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
          >
            <AlertTriangle size={16} className="shrink-0" />
            <span>
              {unknownSlugs.length} sản phẩm không còn khớp với danh mục trực tiếp nên đã được loại
              khỏi đơn thanh toán.
            </span>
          </div>
        )}

        {!rows.length && !review ? (
          <section className="cart-empty">
            <ShoppingCart size={52} />
            <p>Giỏ hàng của bạn đang trống</p>
            <Link href="/">TIẾP TỤC MUA SẮM</Link>
          </section>
        ) : !review ? (
          <div className="cart-layout">
            <div>
              <form id="checkout-form" className="cart-box checkout-form" onSubmit={submit} noValidate>
                <h2>Thông tin nhận hàng</h2>
                <p className="checkout-note">
                  Giá, mã ưu đãi và tồn kho được xác thực trực tiếp từ máy chủ khi xác nhận đơn hàng.
                </p>

                {savedLoc && (
                  <div className="mb-3 flex items-center gap-1.5 rounded-lg border border-[#e6d5c5] bg-[#faf5f0] px-3 py-2 text-xs text-[#3d2e24]">
                    <MapPin size={14} className="shrink-0 text-[#b86b4b]" />
                    <span>
                      Khu vực đã chọn: <strong>{formatLocationShort(savedLoc)}</strong>
                    </span>
                    {isNariNowDistrict(savedLoc.province, savedLoc.district) && (
                      <span className="ml-auto rounded bg-[#3d2e24] px-1.5 py-0.5 text-[10px] font-bold text-[#faf5f0]">
                        NariNow 2H
                      </span>
                    )}
                  </div>
                )}

                {savedAddresses.length > 0 && (
                  <div className="mb-4 rounded-xl border border-[#e6d5c5] bg-[#faf5f0] p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3d2e24]">
                        <BookUser className="h-3.5 w-3.5 text-[#b86b4b]" />
                        <span>Chọn từ sổ địa chỉ ({savedAddresses.length})</span>
                      </span>
                      <Link
                        href="/khach-hang/so-dia-chi"
                        className="text-[11px] font-medium text-[#b86b4b] hover:underline"
                      >
                        Quản lý sổ địa chỉ
                      </Link>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {savedAddresses.map((addr) => {
                        const isSelected = selectedSavedAddressId === addr.id;
                        return (
                          <button
                            key={addr.id}
                            type="button"
                            onClick={() => handleSelectSavedAddress(addr)}
                            className={`rounded-lg border p-2.5 text-left transition ${
                              isSelected
                                ? "border-[#b86b4b] bg-[#f6ece3] ring-1 ring-[#b86b4b]/30"
                                : "border-[#e6d5c5] bg-white hover:border-[#b86b4b]/60 hover:bg-[#faf5f0]/60"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="truncate text-xs font-semibold text-[#3d2e24]">
                                {addr.recipientName}
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                <span className="rounded bg-[#f6ece3] px-1.5 py-0.5 text-[10px] font-medium text-[#3d2e24]">
                                  {addr.label}
                                </span>
                                {addr.isDefault && (
                                  <span className="rounded bg-[#3d2e24] px-1.5 py-0.5 text-[10px] font-semibold text-[#faf5f0]">
                                    Mặc định
                                  </span>
                                )}
                              </div>
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#6e5a4f]">{addr.recipientPhone}</p>
                            <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#5c493e]">
                              {addr.fullAddress || addr.streetAddress}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <label>
                  Họ và tên{" "}
                  <input
                    name="name"
                    autoComplete="name"
                    placeholder="Nhập họ và tên"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: "" }));
                    }}
                    aria-invalid={Boolean(fieldErrors.name)}
                    required
                  />
                  {fieldErrors.name && (
                    <span role="alert" className="mt-1 block text-xs font-medium text-red-700">
                      {fieldErrors.name}
                    </span>
                  )}
                </label>
                <label>
                  Số điện thoại{" "}
                  <input
                    name="phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    placeholder="Nhập số điện thoại (10 chữ số)"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: "" }));
                    }}
                    pattern="0[0-9]{9}"
                    title="Nhập 10 chữ số bắt đầu bằng 0"
                    aria-invalid={Boolean(fieldErrors.phone)}
                    required
                  />
                  {fieldErrors.phone && (
                    <span role="alert" className="mt-1 block text-xs font-medium text-red-700">
                      {fieldErrors.phone}
                    </span>
                  )}
                </label>
                <label>
                  Email nhận thông báo đơn hàng <span className="font-normal text-[#6e5a4f]">(tùy chọn)</span>{" "}
                  <input
                    name="recipientEmail"
                    type="email"
                    autoComplete="email"
                    placeholder="Nhập email để nhận xác nhận & tiến độ giao hàng..."
                    value={recipientEmail}
                    onChange={(e) => {
                      setRecipientEmail(e.target.value);
                      if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: "" }));
                    }}
                    aria-invalid={Boolean(fieldErrors.email)}
                  />
                  {fieldErrors.email && (
                    <span role="alert" className="mt-1 block text-xs font-medium text-red-700">
                      {fieldErrors.email}
                    </span>
                  )}
                </label>

                <div className="my-3 rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/60 p-3.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#3d2e24]">
                      Địa chỉ nhận hàng
                    </span>
                    <button
                      type="button"
                      onClick={handleToggleManualMode}
                      className="text-[11px] font-semibold text-[#b86b4b] hover:underline"
                    >
                      {manualAddressMode
                        ? "Chọn theo Tỉnh/Thành & Quận/Huyện"
                        : "Nhập địa chỉ thủ công"}
                    </button>
                  </div>

                  {!manualAddressMode ? (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <label style={{ margin: 0 }}>
                          Tỉnh / Thành phố
                          <select
                            name="province"
                            value={selectedProvince}
                            onChange={(e) => handleProvinceChange(e.target.value)}
                            required
                          >
                            <option value="">-- Chọn Tỉnh / Thành phố --</option>
                            {VIETNAM_LOCATIONS.map((prov) => (
                              <option key={prov.code} value={prov.name}>
                                {prov.name}
                              </option>
                            ))}
                            <option value={MANUAL_PROVINCE_VALUE}>
                              Tỉnh / Thành khác (nhập thủ công)
                            </option>
                          </select>
                          {fieldErrors.province && (
                            <span role="alert" className="mt-1 block text-xs font-medium text-red-700">
                              {fieldErrors.province}
                            </span>
                          )}
                        </label>

                        <label style={{ margin: 0 }}>
                          Quận / Huyện
                          <select
                            name="district"
                            value={selectedDistrict}
                            onChange={(e) => handleDistrictChange(e.target.value)}
                            disabled={!hasStructuredRegion}
                            required={hasStructuredRegion}
                          >
                            <option value="">
                              {hasStructuredRegion
                                ? "-- Chọn Quận / Huyện --"
                                : "Chọn Tỉnh/Thành trước"}
                            </option>
                            {availableDistricts.map((dist) => (
                              <option key={dist.name} value={dist.name}>
                                {dist.name}
                                {dist.isNariNowEligible &&
                                (branches.length === 0 ||
                                  Boolean(findMatchingBranchForProvince(branches, selectedProvince)?.supportsNowfree2h))
                                  ? " (NariNow 2H)"
                                  : ""}
                              </option>
                            ))}
                          </select>
                          {fieldErrors.district && (
                            <span role="alert" className="mt-1 block text-xs font-medium text-red-700">
                              {fieldErrors.district}
                            </span>
                          )}
                        </label>
                      </div>

                      <label style={{ margin: 0 }}>
                        Số nhà, tên đường, phường/xã
                        <input
                          name="address"
                          autoComplete="street-address"
                          placeholder="Ví dụ: 88 Đồng Khởi, Phường Bến Nghé..."
                          value={streetAddress}
                          onChange={(e) => {
                            setStreetAddress(e.target.value);
                            if (fieldErrors.address) setFieldErrors((prev) => ({ ...prev, address: "" }));
                          }}
                          aria-invalid={Boolean(fieldErrors.address)}
                          required
                        />
                        {fieldErrors.address && (
                          <span role="alert" className="mt-1 block text-xs font-medium text-red-700">
                            {fieldErrors.address}
                          </span>
                        )}
                      </label>
                    </div>
                  ) : (
                    <label style={{ margin: 0 }}>
                      Địa chỉ đầy đủ (Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành)
                      <input
                        name="address"
                        autoComplete="street-address"
                        placeholder="Nhập đầy đủ địa chỉ nhận hàng..."
                        value={manualAddress}
                        onChange={(e) => {
                          setManualAddress(e.target.value);
                          if (fieldErrors.address) setFieldErrors((prev) => ({ ...prev, address: "" }));
                        }}
                        aria-invalid={Boolean(fieldErrors.address)}
                        required
                      />
                      {fieldErrors.address && (
                        <span role="alert" className="mt-1 block text-xs font-medium text-red-700">
                          {fieldErrors.address}
                        </span>
                      )}
                    </label>
                  )}

                  {regionNariNowStatus === "eligible" && (
                    <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                      <Truck className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                      <span>
                        Khu vực <strong>{selectedDistrict}, {selectedProvince}</strong> hỗ trợ giao
                        siêu tốc <strong>NariNow 2H</strong>.
                      </span>
                    </div>
                  )}

                  {regionNariNowStatus === "standard-only" && (
                    <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-[#e6d5c5] bg-[#f6ece3] px-2.5 py-1.5 text-[11px] text-[#3d2e24]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#b86b4b]" />
                      <span>
                        {nariNowEligibility.reason === "manual-address"
                          ? "Đang nhập địa chỉ thủ công — hệ thống mặc định Giao hàng tiêu chuẩn (2 - 4 ngày)."
                          : nariNowEligibility.reason === "no-branch-in-province"
                            ? `Khu vực ${selectedProvince || "đã chọn"} hiện chưa có chi nhánh NariNow 2H — đã tự động chuyển sang Giao hàng tiêu chuẩn (2 - 4 ngày).`
                            : `Khu vực ${selectedDistrict ? `${selectedDistrict}, ` : ""}${selectedProvince} nằm ngoài vùng phủ NariNow 2H — đã tự động chuyển sang Giao hàng tiêu chuẩn.`}
                      </span>
                    </div>
                  )}

                  {composedShippingAddress && (
                    <p className="mt-2 text-[11px] text-[#6e5a4f]">
                      Địa chỉ giao hàng:{" "}
                      <strong className="text-[#3d2e24]">{composedShippingAddress}</strong>
                    </p>
                  )}
                </div>

                <label>
                  Ghi chú{" "}
                  <textarea
                    name="note"
                    placeholder="Ghi chú cho đơn hàng (ví dụ: giao giờ hành chính, gọi trước khi đến...)"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>

                {branches.length > 0 && (
                  <label>
                    Chi nhánh xử lý & giữ tồn kho{" "}
                    <select
                      name="branchId"
                      value={branchId}
                      onChange={(e) => setBranchId(e.target.value)}
                    >
                      {branches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.name} — {branch.district}, {branch.city}
                          {branch.supportsNowfree2h ? " (Hỗ trợ NariNow 2H)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <fieldset className="checkout-options">
                  <legend>Phương thức vận chuyển</legend>
                  <label
                    style={!isNariNowAvailable ? { opacity: 0.55, cursor: "not-allowed" } : undefined}
                    title={
                      !isNariNowAvailable
                        ? "Khu vực hiện chưa hỗ trợ giao nhanh NariNow 2H"
                        : undefined
                    }
                  >
                    <input
                      type="radio"
                      name="deliveryType"
                      value="NariNow 2H"
                      checked={effectiveDeliveryType === "NariNow 2H"}
                      disabled={!isNariNowAvailable}
                      onChange={() => {
                        if (isNariNowAvailable) setDeliveryType("NariNow 2H");
                      }}
                    />
                    <Truck size={16} className="shrink-0 text-[#3d2e24]" />
                    <strong>Giao hàng NariNow 2H</strong>
                    <span
                      style={{
                        color: !isNariNowAvailable ? "#8c7769" : "#b86b4b",
                        marginLeft: "auto",
                        fontWeight: 600,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {!isNariNowAvailable
                        ? "Chưa hỗ trợ khu vực này"
                        : subtotal >= NARINOW_FREE_SHIPPING_THRESHOLD
                          ? "Miễn phí"
                          : money(25000)}
                    </span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="deliveryType"
                      value="Tiêu chuẩn"
                      checked={effectiveDeliveryType === "Tiêu chuẩn"}
                      onChange={() => setDeliveryType("Tiêu chuẩn")}
                    />
                    <span>Giao hàng tiêu chuẩn (2 - 4 ngày)</span>
                    <span
                      style={{
                        color: "#b86b4b",
                        marginLeft: "auto",
                        fontWeight: 600,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {subtotal >= STANDARD_FREE_SHIPPING_THRESHOLD
                        ? "Miễn phí"
                        : money(DEFAULT_SHIPPING_FEE)}
                    </span>
                  </label>
                  <p>
                    Miễn phí vận chuyển NariNow 2H cho đơn từ{" "}
                    {money(NARINOW_FREE_SHIPPING_THRESHOLD)} và giao tiêu chuẩn toàn quốc từ{" "}
                    {money(STANDARD_FREE_SHIPPING_THRESHOLD)}.
                  </p>
                </fieldset>

                <fieldset className="checkout-options">
                  <legend>Phương thức thanh toán</legend>
                  <label>
                    <input
                      type="radio"
                      name="payment"
                      value="cod"
                      checked={payment === "cod"}
                      onChange={(e) => setPayment(e.target.value)}
                    />{" "}
                    Thanh toán khi nhận hàng (COD)
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="payment"
                      value="vietqr"
                      checked={payment === "vietqr"}
                      onChange={(e) => setPayment(e.target.value)}
                    />{" "}
                    Chuyển khoản nhanh VietQR (NAPAS 247)
                  </label>
                  <p>
                    Đơn hàng được xác thực số tiền và mã giao dịch trực tiếp từ máy chủ Nari Home.
                  </p>
                </fieldset>
              </form>

              <section className="cart-box checkout-items">
                <h2>Sản phẩm ({rows.length})</h2>
                {rows.map((row) => {
                  const { product, quantity } = row;
                  return (
                  <div
                    key={cartItemKey(row)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      padding: "8px 0",
                      borderBottom: "1px solid #f3f4f6",
                    }}
                  >
                    {product.image && (
                      <Image
                        src={product.image}
                        alt={product.name}
                        width={44}
                        height={44}
                        unoptimized
                        style={{ objectFit: "contain", borderRadius: 4 }}
                      />
                    )}
                    <div style={{ flex: 1 }}>
                      <Link
                        href={`/san-pham/${product.slug}`}
                        style={{ fontWeight: 500, fontSize: 13, color: "#1f2937" }}
                      >
                        {product.name}
                      </Link>
                      <small style={{ display: "block", color: "#6b7280" }}>{product.brand}</small>
                    </div>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>
                      {quantity} × {money(product.price)}
                    </span>
                  </div>
                  );
                })}
                <Link
                  href="/gio-hang"
                  style={{
                    display: "inline-block",
                    marginTop: 12,
                    fontSize: 13,
                    color: "#b86b4b",
                    fontWeight: 500,
                  }}
                >
                  ← Sửa giỏ hàng
                </Link>
              </section>
            </div>

            <aside className="cart-box cart-summary">
              <h2>Thông tin đơn hàng</h2>

              {/* Voucher / Mã ưu đãi */}
              <section className="mb-4 rounded-xl border border-[#e6d5c5] bg-[#faf5f0] p-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#3d2e24]">
                  <Tag className="h-3.5 w-3.5 text-[#b86b4b]" />
                  <span>Mã ưu đãi / Voucher</span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={voucherInput}
                    onChange={(e) => {
                      setVoucherInput(e.target.value.toUpperCase());
                      if (voucherError) setVoucherError("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void applyVoucherCode(voucherInput);
                      }
                    }}
                    placeholder="Nhập mã giảm giá..."
                    maxLength={32}
                    disabled={voucherBusy}
                    aria-label="Nhập mã ưu đãi"
                    className="min-w-0 flex-1 rounded-lg border border-[#d4beaa] bg-white px-2.5 py-2 text-xs font-medium uppercase tracking-wide text-[#3d2e24] placeholder:normal-case placeholder:tracking-normal placeholder:text-[#9c887b] focus:border-[#b86b4b] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={voucherBusy || !voucherInput.trim()}
                    onClick={() => void applyVoucherCode(voucherInput)}
                    className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg bg-[#3d2e24] px-3 py-2 text-xs font-semibold text-[#faf5f0] transition hover:bg-[#2a1f18] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {voucherBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      "Áp dụng"
                    )}
                  </button>
                </div>

                {voucherError && (
                  <p role="alert" className="mt-1.5 text-[11px] font-medium text-red-700">
                    {voucherError}
                  </p>
                )}

                {appliedVoucher && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-[#b86b4b]/40 bg-[#f6ece3] px-2.5 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-[#3d2e24] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#faf5f0]">
                          {appliedVoucher.code}
                        </span>
                        <span className="font-semibold text-[#b86b4b]">
                          -{money(discountAmount)}
                        </span>
                      </div>
                      {appliedVoucher.title !== appliedVoucher.code && (
                        <span className="mt-0.5 block truncate text-[11px] text-[#5c493e]">
                          {appliedVoucher.title}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleRemoveVoucher}
                      aria-label="Gỡ mã ưu đãi"
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[#d4beaa] bg-white px-2 py-1 text-[11px] font-medium text-[#3d2e24] transition hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                    >
                      <X className="h-3 w-3" />
                      <span>Gỡ</span>
                    </button>
                  </div>
                )}

                {availableVouchers.length > 0 && (
                  <div className="mt-2.5">
                    <span className="block text-[11px] font-medium text-[#6e5a4f]">
                      Ưu đãi đang mở (nhấn để áp dụng):
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {availableVouchers.slice(0, 6).map((voucher) => {
                        const isApplied = appliedVoucher?.code === voucher.code;
                        const meetsMin = subtotal >= voucher.minOrderAmount;
                        return (
                          <button
                            key={voucher.id}
                            type="button"
                            disabled={voucherBusy}
                            onClick={() => void applyVoucherCode(voucher.code)}
                            title={`${voucher.title} — ${formatVoucherBenefit(voucher)}${
                              voucher.minOrderAmount > 0
                                ? ` · Đơn tối thiểu ${money(voucher.minOrderAmount)}`
                                : ""
                            }`}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                              isApplied
                                ? "border-[#b86b4b] bg-[#3d2e24] text-[#faf5f0]"
                                : meetsMin
                                  ? "border-[#e6d5c5] bg-white text-[#3d2e24] hover:border-[#b86b4b] hover:bg-[#f6ece3]"
                                  : "border-[#e6d5c5] bg-white/70 text-[#7c685c] hover:border-[#d4beaa]"
                            }`}
                          >
                            <Tag className="h-3 w-3 shrink-0 text-[#b86b4b]" />
                            <span className="font-mono">{voucher.code}</span>
                            <span className="font-normal opacity-80">
                              ({voucher.discountType === "percent"
                                ? `-${voucher.discountValue}%`
                                : `-${money(voucher.discountValue)}`})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              <div>
                <span>Tạm tính</span>
                <b>{money(subtotal)}</b>
              </div>
              {appliedVoucher && discountAmount > 0 && (
                <div>
                  <span className="text-[#3d2e24]">
                    Giảm giá (<span className="font-mono font-semibold">{appliedVoucher.code}</span>)
                  </span>
                  <span style={{ color: "#b86b4b", fontWeight: 700 }}>
                    -{money(discountAmount)}
                  </span>
                </div>
              )}
              <div>
                <span>Phí vận chuyển</span>
                <span style={{ color: "#b86b4b", fontWeight: 600 }}>
                  {estimatedShippingFee === 0 ? "Miễn phí" : money(estimatedShippingFee)}
                </span>
              </div>
              <hr />
              <div>
                <strong>Tổng thanh toán</strong>
                <strong style={{ color: "#b86b4b", fontSize: 18 }}>{money(estimatedTotal)}</strong>
              </div>
              <p>Giá đã bao gồm thuế VAT và dịch vụ NariNow 2H.</p>
              {submitError && (
                <p role="alert" style={{ color: "#b91c1c", fontSize: 13 }}>
                  {submitError}
                </p>
              )}
              <button
                type="submit"
                form="checkout-form"
                disabled={submitting || review}
                style={{
                  background: "#3d2e24",
                  color: "#fff",
                  fontWeight: "bold",
                  cursor: submitting ? "wait" : "pointer",
                  opacity: submitting ? 0.8 : 1,
                }}
              >
                {submitting ? (
                  <span className="inline-flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ĐANG XỬ LÝ ĐƠN HÀNG...
                  </span>
                ) : (
                  "ĐẶT HÀNG NGAY"
                )}
              </button>
            </aside>
          </div>
        ) : null}

        {review && submittedSummary && (
          <section
            className="cart-box checkout-review"
            role="status"
            style={{ borderLeft: "4px solid #3d2e24" }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <CheckCircle2 className="text-[#3d2e24]" size={24} />
              <h2 style={{ margin: 0, color: "#3d2e24" }}>Đã ghi nhận đơn hàng thành công!</h2>
            </div>
            {createdOrderCode && (
              <div
                className="checkout-order-code"
                style={{
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 10,
                  fontSize: 15,
                  fontWeight: "bold",
                  color: "#1f2937",
                  margin: "6px 0",
                }}
              >
                <span>
                  Mã đơn hàng:{" "}
                  <span style={{ color: "#b86b4b", letterSpacing: 0.5 }}>{createdOrderCode}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof navigator !== "undefined" && navigator.clipboard) {
                      void navigator.clipboard.writeText(createdOrderCode).then(() => {
                        setCopiedOrderCode(true);
                        setTimeout(() => setCopiedOrderCode(false), 2000);
                      });
                    }
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 10px",
                    borderRadius: 5,
                    border: "1px solid #d4beaa",
                    background: "#faf5f0",
                    color: "#3d2e24",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {copiedOrderCode ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedOrderCode ? "Đã sao chép" : "Sao chép mã đơn"}</span>
                </button>
              </div>
            )}
            <p>
              Người nhận: <strong>{submittedSummary.recipientName}</strong> · SĐT:{" "}
              <strong>{submittedSummary.recipientPhone}</strong>
            </p>
            <p>
              Địa chỉ nhận hàng: <strong>{submittedSummary.shippingAddress}</strong>
            </p>
            {submittedSummary.branchName && (
              <p>
                Chi nhánh xử lý: <strong>{submittedSummary.branchName}</strong>
              </p>
            )}
            <p>
              Vận chuyển: <strong>{submittedSummary.deliveryType}</strong>
            </p>
            {submittedSummary.note && <p>Ghi chú: {submittedSummary.note}</p>}
            {submittedSummary.voucherCode && submittedSummary.discountAmount > 0 && (
              <p>
                Mã ưu đãi áp dụng:{" "}
                <strong className="font-mono text-[#3d2e24]">{submittedSummary.voucherCode}</strong>{" "}
                (<strong className="text-[#b86b4b]">-{money(submittedSummary.discountAmount)}</strong>)
              </p>
            )}
            <p>
              Hình thức thanh toán:{" "}
              <strong>
                {submittedSummary.paymentMethod === "cod"
                  ? "Thanh toán khi nhận hàng (COD)"
                  : submittedSummary.paymentMethod === "vietqr"
                    ? "Chuyển khoản nhanh VietQR (NAPAS 247)"
                    : "Thanh toán trực tuyến"}
              </strong>
            </p>
            <p>
              Tổng thanh toán:{" "}
              <strong style={{ color: "#b86b4b" }}>{money(submittedSummary.totalAmount)}</strong>
            </p>

            {submittedSummary.vietQr && (
              <div
                style={{
                  marginTop: 14,
                  padding: 14,
                  background: "#f9fafb",
                  border: "1px solid #e5e7eb",
                  borderRadius: 8,
                }}
              >
                <p style={{ margin: "0 0 8px", fontWeight: 700, fontSize: 13 }}>
                  Quét mã VietQR để thanh toán đơn hàng {submittedSummary.orderCode}
                </p>
                <Image
                  src={submittedSummary.vietQr.qrUrl}
                  alt={`Mã VietQR thanh toán đơn ${submittedSummary.orderCode}`}
                  width={220}
                  height={220}
                  unoptimized
                  style={{ borderRadius: 6, border: "1px solid #e5e7eb", background: "#fff" }}
                />
                <p style={{ margin: "8px 0 0", fontSize: 12, color: "#4b5563" }}>
                  Ngân hàng: <strong>{submittedSummary.vietQr.bankId}</strong> · STK:{" "}
                  <strong>{submittedSummary.vietQr.accountNo}</strong> · Chủ TK:{" "}
                  <strong>{submittedSummary.vietQr.accountName}</strong>
                </p>
                <p style={{ margin: "4px 0 0", fontSize: 12, color: "#3d2e24" }}>
                  Nội dung CK: <strong>{submittedSummary.orderCode}</strong> · Số tiền:{" "}
                  <strong style={{ color: "#b86b4b" }}>{money(submittedSummary.totalAmount)}</strong>
                </p>
              </div>
            )}

            <div style={{ marginTop: 14, display: "flex", flexWrap: "wrap", gap: 10 }}>
              <Link
                href={
                  createdOrderCode
                    ? `/tra-cuu-don-hang?code=${encodeURIComponent(createdOrderCode)}`
                    : "/tra-cuu-don-hang"
                }
                className="checkout-portal-link"
                style={{
                  display: "inline-block",
                  padding: "8px 16px",
                  background: "#3d2e24",
                  color: "#ffffff",
                  borderRadius: 6,
                  fontWeight: 600,
                  fontSize: 13,
                  textDecoration: "none",
                }}
              >
                Tra cứu trạng thái đơn hàng →
              </Link>
              <Link
                href="/"
                style={{
                  display: "inline-block",
                  padding: "8px 16px",
                  background: "#f3f4f6",
                  color: "#1f2937",
                  borderRadius: 6,
                  fontWeight: 600,
                  fontSize: 13,
                  textDecoration: "none",
                }}
              >
                Tiếp tục mua sắm
              </Link>
            </div>
          </section>
        )}
      </main>

      <Footer />
    </>
  );
}
