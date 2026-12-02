"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Flame,
  Percent,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Ticket,
  Trash2,
  X,
} from "lucide-react";
import {
  EmptyStateCard,
  KpiStatCard,
  SectionCard,
  StatusBadge,
  type StatusTone,
} from "@/components/sites/nari/portal/portal-ui";
import { cn } from "@/lib/utils";

export type AdminVoucherDiscountType = "percent" | "fixed";

export interface AdminVoucherItem {
  id: string;
  code: string;
  title: string;
  description: string;
  discountType: AdminVoucherDiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  usageLimit: number | null;
  usedCount: number;
  perUserLimit: number;
  startsAt: string;
  endsAt: string | null;
  isActive: boolean;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminFlashSaleProductSlot {
  flashSaleId?: string;
  productId: string;
  sku?: string;
  slug?: string;
  productName?: string;
  originalPrice?: number;
  salePrice: number;
  stockLimit: number;
  soldCount: number;
}

export interface AdminFlashSaleItem {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  items: AdminFlashSaleProductSlot[];
}

interface AdminVouchersPanelProps {
  canManage?: boolean;
}

interface VoucherFormState {
  id: string | null;
  code: string;
  title: string;
  description: string;
  discountType: AdminVoucherDiscountType;
  discountValue: string;
  maxDiscountAmount: string;
  minOrderAmount: string;
  usageLimit: string;
  perUserLimit: string;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  isPublic: boolean;
}

interface FlashSaleFormItemRow {
  productId: string;
  salePrice: string;
  stockLimit: string;
}

interface FlashSaleFormState {
  id: string | null;
  slug: string;
  title: string;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  items: FlashSaleFormItemRow[];
}

interface CatalogProductOption {
  id: string;
  sku: string;
  name: string;
  price: number;
}

interface AdminProductsApiResponse {
  ok?: boolean;
  products?: Array<{
    id?: string;
    sku?: string;
    name?: string;
    price?: number;
    isDeleted?: boolean;
  }>;
}

let cachedCatalogProducts: CatalogProductOption[] | null = null;
let inflightCatalogProductsPromise: Promise<CatalogProductOption[]> | null = null;

async function fetchActiveCatalogProducts(): Promise<CatalogProductOption[]> {
  if (cachedCatalogProducts !== null) {
    return cachedCatalogProducts;
  }
  if (inflightCatalogProductsPromise) {
    return inflightCatalogProductsPromise;
  }
  const request = (async () => {
    const response = await fetch("/api/admin/products", {
      method: "GET",
      cache: "no-store",
    });
    const payload = (await response.json().catch(() => ({}))) as AdminProductsApiResponse;
    if (!response.ok || !payload.ok || !Array.isArray(payload.products)) {
      throw new Error("PRODUCTS_FETCH_FAILED");
    }
    const activeProducts = payload.products
      .filter(
        (product): product is { id: string; sku: string; name: string; price: number; isDeleted?: boolean } =>
          !product.isDeleted &&
          typeof product.id === "string" &&
          product.id.trim().length > 0 &&
          typeof product.sku === "string" &&
          typeof product.name === "string" &&
          typeof product.price === "number",
      )
      .map((product) => ({
        id: product.id,
        sku: product.sku,
        name: product.name,
        price: product.price,
      }))
      .sort((a, b) => a.sku.localeCompare(b.sku, "vi"));
    cachedCatalogProducts = activeProducts;
    return activeProducts;
  })();
  inflightCatalogProductsPromise = request;
  try {
    return await request;
  } finally {
    if (inflightCatalogProductsPromise === request) {
      inflightCatalogProductsPromise = null;
    }
  }
}

type PromotionSubTab = "vouchers" | "flash_sales";

const INPUT_CLASS =
  "w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/60 px-3.5 py-2 text-xs text-[#3d2e24] placeholder:text-[#9c877a] transition focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15";

const LABEL_CLASS = "mb-1 block text-[11px] font-semibold text-[#5c493e]";

function formatVnd(value: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.max(0, Math.floor(value)))} ₫`;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "Không giới hạn";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(localValue: string): string | null {
  const trimmed = localValue.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function getWindowStatus(
  isActive: boolean,
  startsAt: string,
  endsAt: string | null,
  nowMs: number,
  exhausted = false,
): { label: string; tone: StatusTone } {
  if (!isActive) return { label: "Tạm ngưng", tone: "neutral" };
  if (exhausted) return { label: "Hết lượt", tone: "danger" };
  const start = new Date(startsAt).getTime();
  const end = endsAt ? new Date(endsAt).getTime() : null;
  if (nowMs > 0 && !Number.isNaN(start) && nowMs < start) return { label: "Sắp diễn ra", tone: "info" };
  if (nowMs > 0 && end !== null && !Number.isNaN(end) && nowMs > end) return { label: "Đã kết thúc", tone: "warning" };
  return { label: "Đang chạy", tone: "success" };
}

function createEmptyVoucherForm(): VoucherFormState {
  const now = new Date();
  const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  return {
    id: null,
    code: "",
    title: "",
    description: "",
    discountType: "percent",
    discountValue: "10",
    maxDiscountAmount: "50000",
    minOrderAmount: "0",
    usageLimit: "100",
    perUserLimit: "1",
    startsAt: toDatetimeLocalValue(now.toISOString()),
    endsAt: toDatetimeLocalValue(in30Days.toISOString()),
    isActive: true,
    isPublic: true,
  };
}

function createEmptyFlashSaleForm(): FlashSaleFormState {
  const now = new Date();
  const in6Hours = new Date(now.getTime() + 6 * 60 * 60 * 1000);
  return {
    id: null,
    slug: "",
    title: "",
    startsAt: toDatetimeLocalValue(now.toISOString()),
    endsAt: toDatetimeLocalValue(in6Hours.toISOString()),
    isActive: true,
    items: [{ productId: "", salePrice: "", stockLimit: "20" }],
  };
}

export function AdminVouchersPanel({ canManage = true }: AdminVouchersPanelProps) {
  const [activeTab, setActiveTab] = useState<PromotionSubTab>("vouchers");
  const [vouchers, setVouchers] = useState<AdminVoucherItem[]>([]);
  const [flashSales, setFlashSales] = useState<AdminFlashSaleItem[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [modalError, setModalError] = useState("");

  const [voucherModalOpen, setVoucherModalOpen] = useState(false);
  const [voucherForm, setVoucherForm] = useState<VoucherFormState>(createEmptyVoucherForm);

  const [flashSaleModalOpen, setFlashSaleModalOpen] = useState(false);
  const [flashSaleForm, setFlashSaleForm] = useState<FlashSaleFormState>(createEmptyFlashSaleForm);
  const [catalogProducts, setCatalogProducts] = useState<CatalogProductOption[]>(
    () => cachedCatalogProducts ?? [],
  );
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsLoadFailed, setProductsLoadFailed] = useState(false);

  const ensureCatalogProductsLoaded = useCallback(async () => {
    if (cachedCatalogProducts !== null) {
      setCatalogProducts(cachedCatalogProducts);
      setProductsLoadFailed(false);
      return;
    }
    setProductsLoading(true);
    setProductsLoadFailed(false);
    try {
      const items = await fetchActiveCatalogProducts();
      setCatalogProducts(items);
    } catch {
      setProductsLoadFailed(true);
    } finally {
      setProductsLoading(false);
    }
  }, []);

  const fetchPromotionsPayload = useCallback(async () => {
    const response = await fetch("/api/admin/vouchers", {
      method: "GET",
      cache: "no-store",
    });
    const payload = (await response.json()) as {
      ok?: boolean;
      error?: string;
      vouchers?: AdminVoucherItem[];
      flashSales?: AdminFlashSaleItem[];
    };
    return { ok: response.ok && Boolean(payload.ok), payload };
  }, []);

  const loadPromotions = useCallback(async () => {
    setRefreshing(true);
    try {
      const { ok, payload } = await fetchPromotionsPayload();
      if (!ok) {
        setFeedback({
          type: "error",
          message: payload.error || "Không thể tải danh sách khuyến mãi.",
        });
        return;
      }
      setVouchers(Array.isArray(payload.vouchers) ? payload.vouchers : []);
      setFlashSales(Array.isArray(payload.flashSales) ? payload.flashSales : []);
      setNowMs(Date.now());
    } catch {
      setFeedback({
        type: "error",
        message: "Lỗi kết nối khi tải danh sách mã giảm giá và Flash Sale.",
      });
    } finally {
      setRefreshing(false);
    }
  }, [fetchPromotionsPayload]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { ok, payload } = await fetchPromotionsPayload();
        if (cancelled) return;
        if (!ok) {
          setFeedback({
            type: "error",
            message: payload.error || "Không thể tải danh sách khuyến mãi.",
          });
          return;
        }
        setVouchers(Array.isArray(payload.vouchers) ? payload.vouchers : []);
        setFlashSales(Array.isArray(payload.flashSales) ? payload.flashSales : []);
        setNowMs(Date.now());
      } catch {
        if (!cancelled) {
          setFeedback({
            type: "error",
            message: "Lỗi kết nối khi tải danh sách mã giảm giá và Flash Sale.",
          });
        }
      } finally {
        if (!cancelled) {
          setInitialLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchPromotionsPayload]);

  useEffect(() => {
    if (!voucherModalOpen && !flashSaleModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        setVoucherModalOpen(false);
        setFlashSaleModalOpen(false);
        setModalError("");
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [voucherModalOpen, flashSaleModalOpen, saving]);

  const stats = useMemo(() => {
    const activeVouchers = vouchers.filter((v) => {
      if (!v.isActive) return false;
      const start = new Date(v.startsAt).getTime();
      const end = v.endsAt ? new Date(v.endsAt).getTime() : null;
      const exhausted = v.usageLimit !== null && v.usedCount >= v.usageLimit;
      if (exhausted) return false;
      if (nowMs === 0) return true;
      return nowMs >= start && (end === null || nowMs <= end);
    }).length;
    const totalRedemptions = vouchers.reduce((sum, v) => sum + v.usedCount, 0);
    const liveFlashSales = flashSales.filter((fs) => {
      if (!fs.isActive) return false;
      if (nowMs === 0) return true;
      const start = new Date(fs.startsAt).getTime();
      const end = new Date(fs.endsAt).getTime();
      return nowMs >= start && nowMs <= end;
    }).length;
    return {
      totalVouchers: vouchers.length,
      activeVouchers,
      totalRedemptions,
      liveFlashSales,
    };
  }, [vouchers, flashSales, nowMs]);

  const filteredVouchers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vouchers.filter((v) => {
      if (statusFilter === "active" && !v.isActive) return false;
      if (statusFilter === "inactive" && v.isActive) return false;
      if (!q) return true;
      return (
        v.code.toLowerCase().includes(q) ||
        v.title.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q)
      );
    });
  }, [vouchers, searchQuery, statusFilter]);

  const openCreateVoucher = () => {
    setFeedback(null);
    setModalError("");
    setVoucherForm(createEmptyVoucherForm());
    setVoucherModalOpen(true);
  };

  const openEditVoucher = (voucher: AdminVoucherItem) => {
    setFeedback(null);
    setModalError("");
    setVoucherForm({
      id: voucher.id,
      code: voucher.code,
      title: voucher.title,
      description: voucher.description,
      discountType: voucher.discountType,
      discountValue: String(voucher.discountValue),
      maxDiscountAmount: voucher.maxDiscountAmount !== null ? String(voucher.maxDiscountAmount) : "",
      minOrderAmount: String(voucher.minOrderAmount),
      usageLimit: voucher.usageLimit !== null ? String(voucher.usageLimit) : "",
      perUserLimit: String(voucher.perUserLimit),
      startsAt: toDatetimeLocalValue(voucher.startsAt),
      endsAt: toDatetimeLocalValue(voucher.endsAt),
      isActive: voucher.isActive,
      isPublic: voucher.isPublic,
    });
    setVoucherModalOpen(true);
  };

  const handleSaveVoucher = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManage || saving) return;

    setSaving(true);
    setModalError("");
    setFeedback(null);
    try {
      const startsAtIso = fromDatetimeLocalValue(voucherForm.startsAt);
      const endsAtIso = fromDatetimeLocalValue(voucherForm.endsAt);

      const isEdit = Boolean(voucherForm.id);
      const bodyPayload = {
        ...(isEdit ? { id: voucherForm.id } : { code: voucherForm.code.trim().toUpperCase() }),
        title: voucherForm.title.trim(),
        description: voucherForm.description.trim(),
        discountType: voucherForm.discountType,
        discountValue: Number(voucherForm.discountValue),
        maxDiscountAmount:
          voucherForm.discountType === "percent" && voucherForm.maxDiscountAmount.trim() !== ""
            ? Number(voucherForm.maxDiscountAmount)
            : null,
        minOrderAmount: voucherForm.minOrderAmount.trim() === "" ? 0 : Number(voucherForm.minOrderAmount),
        usageLimit: voucherForm.usageLimit.trim() === "" ? null : Number(voucherForm.usageLimit),
        perUserLimit: voucherForm.perUserLimit.trim() === "" ? 1 : Number(voucherForm.perUserLimit),
        ...(startsAtIso ? { startsAt: startsAtIso } : {}),
        endsAt: endsAtIso,
        isActive: voucherForm.isActive,
        isPublic: voucherForm.isPublic,
      };

      const response = await fetch("/api/admin/vouchers", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (!response.ok || !data.ok) {
        setModalError(data.error || "Không thể lưu mã giảm giá.");
        return;
      }

      setVoucherModalOpen(false);
      setModalError("");
      setFeedback({ type: "success", message: data.message || "Đã lưu mã giảm giá." });
      await loadPromotions();
    } catch {
      setModalError("Lỗi kết nối khi lưu mã giảm giá.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleVoucherActive = async (voucher: AdminVoucherItem) => {
    if (!canManage || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/vouchers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: voucher.id, isActive: !voucher.isActive }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setFeedback({ type: "error", message: data.error || "Không thể cập nhật trạng thái voucher." });
        return;
      }
      setFeedback({
        type: "success",
        message: `Đã ${voucher.isActive ? "tạm ngưng" : "kích hoạt"} mã ${voucher.code}.`,
      });
      await loadPromotions();
    } catch {
      setFeedback({ type: "error", message: "Lỗi kết nối khi cập nhật trạng thái voucher." });
    } finally {
      setSaving(false);
    }
  };

  const openCreateFlashSale = () => {
    setFeedback(null);
    setModalError("");
    setFlashSaleForm(createEmptyFlashSaleForm());
    setFlashSaleModalOpen(true);
    void ensureCatalogProductsLoaded();
  };

  const openEditFlashSale = (flashSale: AdminFlashSaleItem) => {
    setFeedback(null);
    setModalError("");
    setFlashSaleForm({
      id: flashSale.id,
      slug: flashSale.slug,
      title: flashSale.title,
      startsAt: toDatetimeLocalValue(flashSale.startsAt),
      endsAt: toDatetimeLocalValue(flashSale.endsAt),
      isActive: flashSale.isActive,
      items:
        flashSale.items.length > 0
          ? flashSale.items.map((item) => ({
              productId: item.productId,
              salePrice: String(item.salePrice),
              stockLimit: String(item.stockLimit),
            }))
          : [{ productId: "", salePrice: "", stockLimit: "20" }],
    });
    setFlashSaleModalOpen(true);
    void ensureCatalogProductsLoaded();
  };

  const handleSaveFlashSale = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManage || saving) return;

    setSaving(true);
    setModalError("");
    setFeedback(null);
    try {
      const startsAtIso = fromDatetimeLocalValue(flashSaleForm.startsAt);
      const endsAtIso = fromDatetimeLocalValue(flashSaleForm.endsAt);
      if (!startsAtIso || !endsAtIso) {
        setModalError("Vui lòng chọn đầy đủ thời gian bắt đầu và kết thúc.");
        return;
      }

      const validItems = flashSaleForm.items
        .filter((row) => row.productId.trim() !== "")
        .map((row) => ({
          productId: row.productId.trim(),
          salePrice: Number(row.salePrice),
          stockLimit: Number(row.stockLimit),
        }));

      const isEdit = Boolean(flashSaleForm.id);
      const response = await fetch("/api/admin/vouchers", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "flash_sale",
          ...(isEdit ? { id: flashSaleForm.id } : {}),
          slug: flashSaleForm.slug.trim().toLowerCase(),
          title: flashSaleForm.title.trim(),
          startsAt: startsAtIso,
          endsAt: endsAtIso,
          isActive: flashSaleForm.isActive,
          items: validItems,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!response.ok || !data.ok) {
        setModalError(data.error || "Không thể lưu chương trình Flash Sale.");
        return;
      }

      setFlashSaleModalOpen(false);
      setModalError("");
      setFeedback({ type: "success", message: data.message || "Đã lưu chương trình Flash Sale." });
      await loadPromotions();
    } catch {
      setModalError("Lỗi kết nối khi lưu chương trình Flash Sale.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFlashSaleActive = async (flashSale: AdminFlashSaleItem) => {
    if (!canManage || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/vouchers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "flash_sale",
          id: flashSale.id,
          slug: flashSale.slug,
          title: flashSale.title,
          startsAt: flashSale.startsAt,
          endsAt: flashSale.endsAt,
          isActive: !flashSale.isActive,
        }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setFeedback({ type: "error", message: data.error || "Không thể cập nhật trạng thái Flash Sale." });
        return;
      }
      setFeedback({
        type: "success",
        message: `Đã ${flashSale.isActive ? "tạm ngưng" : "kích hoạt"} Flash Sale "${flashSale.title}".`,
      });
      await loadPromotions();
    } catch {
      setFeedback({ type: "error", message: "Lỗi kết nối khi cập nhật trạng thái Flash Sale." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <KpiStatCard
          label="Tổng mã giảm giá"
          value={stats.totalVouchers}
          hint="Toàn hệ thống Nari Home"
          icon={<Ticket className="h-4 w-4" />}
        />
        <KpiStatCard
          label="Voucher đang chạy"
          value={stats.activeVouchers}
          hint="Trong khung giờ & còn lượt"
          icon={<Percent className="h-4 w-4" />}
          tone="accent"
        />
        <KpiStatCard
          label="Lượt đã sử dụng"
          value={stats.totalRedemptions}
          hint="Đã áp dụng thành công"
          icon={<Tag className="h-4 w-4" />}
        />
        <KpiStatCard
          label="Flash Sale đang mở"
          value={stats.liveFlashSales}
          hint={`Tổng ${flashSales.length} đợt cấu hình`}
          icon={<Flame className="h-4 w-4" />}
          tone={stats.liveFlashSales > 0 ? "warning" : "default"}
        />
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className={cn(
            "flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium",
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-800",
          )}
        >
          <span className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
            )}
            {feedback.message}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded-lg p-1 opacity-70 transition hover:opacity-100"
            aria-label="Đóng thông báo"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Sub-tabs & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl border border-[#e6d5c5] bg-[#faf5f0] p-1">
          <button
            type="button"
            onClick={() => setActiveTab("vouchers")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition",
              activeTab === "vouchers"
                ? "bg-[#3d2e24] text-white shadow-sm"
                : "text-[#5c493e] hover:text-[#3d2e24]",
            )}
          >
            <Ticket className="h-3.5 w-3.5" />
            Mã giảm giá ({vouchers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("flash_sales")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition",
              activeTab === "flash_sales"
                ? "bg-[#3d2e24] text-white shadow-sm"
                : "text-[#5c493e] hover:text-[#3d2e24]",
            )}
          >
            <Flame className="h-3.5 w-3.5" />
            Flash Sale ({flashSales.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadPromotions()}
            disabled={initialLoading || refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-white px-3.5 py-2 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0] disabled:opacity-60"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", (initialLoading || refreshing) && "animate-spin")} />
            Làm mới
          </button>
          {canManage && activeTab === "vouchers" && (
            <button
              type="button"
              onClick={openCreateVoucher}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#b86b4b] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#9f593c]"
            >
              <Plus className="h-3.5 w-3.5" />
              Tạo mã giảm giá
            </button>
          )}
          {canManage && activeTab === "flash_sales" && (
            <button
              type="button"
              onClick={openCreateFlashSale}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#b86b4b] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#9f593c]"
            >
              <Plus className="h-3.5 w-3.5" />
              Tạo Flash Sale
            </button>
          )}
        </div>
      </div>

      {/* Vouchers Section */}
      {activeTab === "vouchers" && (
        <SectionCard
          title="Quản lý Mã giảm giá (Voucher)"
          description="Thiết lập mã khuyến mãi theo phần trăm hoặc số tiền cố định, giới hạn lượt dùng toàn hệ thống và theo từng khách hàng."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#9c877a]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm mã hoặc tiêu đề..."
                  className="w-48 rounded-xl border border-[#e6d5c5] bg-white py-1.5 pr-3 pl-8 text-xs text-[#3d2e24] placeholder:text-[#9c877a] focus:border-[#b86b4b] focus:outline-none sm:w-56"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "inactive")}
                aria-label="Lọc trạng thái voucher"
                className="rounded-xl border border-[#e6d5c5] bg-white px-3 py-1.5 text-xs text-[#3d2e24] focus:border-[#b86b4b] focus:outline-none"
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="active">Đang bật</option>
                <option value="inactive">Đang tạm ngưng</option>
              </select>
            </div>
          }
          contentClassName="p-0"
        >
          {initialLoading ? (
            <div className="p-8 text-center text-xs text-[#7c685c]">Đang tải danh sách mã giảm giá...</div>
          ) : vouchers.length === 0 ? (
            <div className="p-5">
              <EmptyStateCard
                icon={<Ticket className="h-5 w-5" />}
                title="Chưa có mã giảm giá nào"
                description="Khởi tạo voucher đầu tiên để kích hoạt ưu đãi tại giỏ hàng và trang thanh toán."
                action={
                  canManage ? (
                    <button
                      type="button"
                      onClick={openCreateVoucher}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#b86b4b] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#9f593c]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tạo mã giảm giá
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : filteredVouchers.length === 0 ? (
            <div className="p-5">
              <EmptyStateCard
                icon={<Search className="h-5 w-5" />}
                title="Không tìm thấy mã giảm giá khớp bộ lọc"
                description="Thử điều chỉnh từ khóa tìm kiếm hoặc đặt lại bộ lọc trạng thái để xem toàn bộ danh sách mã giảm giá."
                action={
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setStatusFilter("all");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-white px-4 py-2 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0]"
                  >
                    Xóa bộ lọc
                  </button>
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#efe2d4] bg-[#faf5f0]/70 text-[11px] font-semibold text-[#6e5a4f]">
                    <th className="px-4 py-3">Mã &amp; Tiêu đề</th>
                    <th className="px-4 py-3">Mức giảm</th>
                    <th className="px-4 py-3">Đơn tối thiểu</th>
                    <th className="px-4 py-3">Lượt sử dụng</th>
                    <th className="px-4 py-3">Hiệu lực</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    {canManage && <th className="px-4 py-3 text-right">Thao tác</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f2e6da]">
                  {filteredVouchers.map((voucher) => {
                    const exhausted = voucher.usageLimit !== null && voucher.usedCount >= voucher.usageLimit;
                    const badge = getWindowStatus(voucher.isActive, voucher.startsAt, voucher.endsAt, nowMs, exhausted);
                    return (
                      <tr key={voucher.id} className="transition hover:bg-[#faf5f0]/40">
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="rounded-lg border border-[#d8b89c] bg-[#faf5f0] px-2 py-0.5 font-mono text-xs font-bold text-[#3d2e24]">
                              {voucher.code}
                            </span>
                            {!voucher.isPublic && <StatusBadge tone="neutral">Riêng tư</StatusBadge>}
                          </div>
                          <div className="mt-1 font-medium text-[#3d2e24]">{voucher.title}</div>
                          {voucher.description && (
                            <div className="mt-0.5 line-clamp-1 text-[11px] text-[#7c685c]">{voucher.description}</div>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-[#b86b4b]">
                            {voucher.discountType === "percent"
                              ? `Giảm ${voucher.discountValue}%`
                              : `Giảm ${formatVnd(voucher.discountValue)}`}
                          </div>
                          {voucher.discountType === "percent" && voucher.maxDiscountAmount !== null && (
                            <div className="text-[11px] text-[#7c685c]">
                              Tối đa {formatVnd(voucher.maxDiscountAmount)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-[#3d2e24]">
                          {voucher.minOrderAmount > 0 ? formatVnd(voucher.minOrderAmount) : "0 ₫"}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-[#3d2e24]">
                            {voucher.usedCount} / {voucher.usageLimit ?? "∞"}
                          </div>
                          <div className="text-[11px] text-[#7c685c]">Tối đa {voucher.perUserLimit} lượt/khách</div>
                        </td>
                        <td className="px-4 py-3.5 text-[11px] text-[#5c493e]">
                          <div>Từ: {formatDateTime(voucher.startsAt)}</div>
                          <div>Đến: {formatDateTime(voucher.endsAt)}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                        </td>
                        {canManage && (
                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditVoucher(voucher)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#e6d5c5] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0]"
                              >
                                <Edit3 className="h-3 w-3" />
                                Sửa
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void handleToggleVoucherActive(voucher)}
                                className={cn(
                                  "rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition disabled:opacity-50",
                                  voucher.isActive
                                    ? "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                                    : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
                                )}
                              >
                                {voucher.isActive ? "Tắt" : "Bật"}
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {/* Flash Sales Section */}
      {activeTab === "flash_sales" && (
        <SectionCard
          title="Chương trình Flash Sale theo khung giờ"
          description="Cấu hình khung giờ ưu đãi giá sốc và giới hạn số suất bán cho từng sản phẩm."
        >
          {initialLoading ? (
            <div className="py-8 text-center text-xs text-[#7c685c]">Đang tải danh sách Flash Sale...</div>
          ) : flashSales.length === 0 ? (
            <EmptyStateCard
              icon={<Flame className="h-5 w-5" />}
              title="Chưa có đợt Flash Sale nào"
              description="Tạo khung giờ Flash Sale và gắn các sản phẩm chủ lực để thúc đẩy chuyển đổi."
              action={
                canManage ? (
                  <button
                    type="button"
                    onClick={openCreateFlashSale}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#b86b4b] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#9f593c]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tạo Flash Sale
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {flashSales.map((sale) => {
                const badge = getWindowStatus(sale.isActive, sale.startsAt, sale.endsAt, nowMs);
                return (
                  <div
                    key={sale.id}
                    className="rounded-2xl border border-[#e6d5c5] bg-[#faf5f0]/40 p-4 transition hover:border-[#d8b89c]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-sans text-sm font-bold text-[#3d2e24]">{sale.title}</h3>
                          <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-[#7c685c]">/{sale.slug}</p>
                      </div>
                      {canManage && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditFlashSale(sale)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#e6d5c5] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0]"
                          >
                            <Edit3 className="h-3 w-3" />
                            Sửa
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleToggleFlashSaleActive(sale)}
                            className={cn(
                              "rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition disabled:opacity-50",
                              sale.isActive
                                ? "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                                : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
                            )}
                          >
                            {sale.isActive ? "Tắt" : "Bật"}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-[#5c493e]">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3.5 w-3.5 text-[#b86b4b]" />
                        {formatDateTime(sale.startsAt)} — {formatDateTime(sale.endsAt)}
                      </span>
                    </div>

                    <div className="mt-3 border-t border-[#efe2d4] pt-3">
                      <div className="mb-2 text-[11px] font-semibold text-[#6e5a4f]">
                        Sản phẩm tham gia ({sale.items.length})
                      </div>
                      {sale.items.length === 0 ? (
                        <p className="text-[11px] text-[#8c776b]">Chưa gắn sản phẩm nào.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {sale.items.map((item) => (
                            <div
                              key={`${sale.id}:${item.productId}`}
                              className="flex items-center justify-between gap-2 rounded-xl border border-[#efe2d4] bg-white px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="truncate font-medium text-[#3d2e24]">
                                  {item.productName || item.productId}
                                </div>
                                <div className="font-mono text-[10px] text-[#8c776b]">
                                  {item.sku ? `SKU: ${item.sku}` : item.productId}
                                </div>
                              </div>
                              <div className="shrink-0 text-right">
                                <div className="font-bold text-[#b86b4b]">{formatVnd(item.salePrice)}</div>
                                <div className="text-[10px] text-[#7c685c]">
                                  Đã bán {item.soldCount}/{item.stockLimit}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* Voucher Create/Edit Modal */}
      {voucherModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#3d2e24]/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={voucherForm.id ? "Cập nhật mã giảm giá" : "Tạo mã giảm giá mới"}
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#e6d5c5] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#efe2d4] bg-[#faf5f0] px-5 py-4">
              <h3 className="font-sans text-sm font-bold text-[#3d2e24]">
                {voucherForm.id ? `Chỉnh sửa mã ${voucherForm.code}` : "Tạo mã giảm giá mới"}
              </h3>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setVoucherModalOpen(false);
                  setModalError("");
                }}
                className="rounded-lg p-1 text-[#6e5a4f] transition hover:bg-[#efe2d4] disabled:opacity-50"
                aria-label="Đóng hộp thoại"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveVoucher} className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="voucher-code">
                    Mã giảm giá *
                  </label>
                  <input
                    id="voucher-code"
                    type="text"
                    required
                    disabled={Boolean(voucherForm.id)}
                    value={voucherForm.code}
                    onChange={(e) => setVoucherForm((prev) => ({ ...prev, code: e.target.value.toUpperCase() }))}
                    placeholder="VD: NARI15"
                    className={cn(INPUT_CLASS, "font-mono uppercase", voucherForm.id && "opacity-65")}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="voucher-title">
                    Tiêu đề hiển thị *
                  </label>
                  <input
                    id="voucher-title"
                    type="text"
                    required
                    value={voucherForm.title}
                    onChange={(e) => setVoucherForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="VD: Giảm 15% đơn chăm sóc da"
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div>
                <label className={LABEL_CLASS} htmlFor="voucher-desc">
                  Mô tả điều kiện
                </label>
                <textarea
                  id="voucher-desc"
                  rows={2}
                  value={voucherForm.description}
                  onChange={(e) => setVoucherForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Áp dụng cho toàn bộ đơn hàng mỹ phẩm chính hãng..."
                  className={INPUT_CLASS}
                />
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <div>
                  <label className={LABEL_CLASS} htmlFor="voucher-type">
                    Loại giảm giá
                  </label>
                  <select
                    id="voucher-type"
                    value={voucherForm.discountType}
                    onChange={(e) =>
                      setVoucherForm((prev) => ({
                        ...prev,
                        discountType: e.target.value as AdminVoucherDiscountType,
                      }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="percent">Theo phần trăm (%)</option>
                    <option value="fixed">Số tiền cố định (₫)</option>
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="voucher-value">
                    {voucherForm.discountType === "percent" ? "Mức giảm (%) *" : "Số tiền giảm (₫) *"}
                  </label>
                  <input
                    id="voucher-value"
                    type="number"
                    min={1}
                    max={voucherForm.discountType === "percent" ? 100 : undefined}
                    required
                    value={voucherForm.discountValue}
                    onChange={(e) => setVoucherForm((prev) => ({ ...prev, discountValue: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="voucher-max">
                    Giảm tối đa (₫)
                  </label>
                  <input
                    id="voucher-max"
                    type="number"
                    min={0}
                    disabled={voucherForm.discountType !== "percent"}
                    value={voucherForm.maxDiscountAmount}
                    onChange={(e) => setVoucherForm((prev) => ({ ...prev, maxDiscountAmount: e.target.value }))}
                    placeholder="Bỏ trống = không giới hạn"
                    className={cn(INPUT_CLASS, voucherForm.discountType !== "percent" && "opacity-50")}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <div>
                  <label className={LABEL_CLASS} htmlFor="voucher-min-order">
                    Đơn tối thiểu (₫)
                  </label>
                  <input
                    id="voucher-min-order"
                    type="number"
                    min={0}
                    value={voucherForm.minOrderAmount}
                    onChange={(e) => setVoucherForm((prev) => ({ ...prev, minOrderAmount: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="voucher-usage-limit">
                    Tổng lượt áp dụng
                  </label>
                  <input
                    id="voucher-usage-limit"
                    type="number"
                    min={1}
                    value={voucherForm.usageLimit}
                    onChange={(e) => setVoucherForm((prev) => ({ ...prev, usageLimit: e.target.value }))}
                    placeholder="Không giới hạn"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="voucher-per-user">
                    Lượt / khách hàng *
                  </label>
                  <input
                    id="voucher-per-user"
                    type="number"
                    min={1}
                    required
                    value={voucherForm.perUserLimit}
                    onChange={(e) => setVoucherForm((prev) => ({ ...prev, perUserLimit: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="voucher-starts">
                    Bắt đầu áp dụng *
                  </label>
                  <input
                    id="voucher-starts"
                    type="datetime-local"
                    required
                    value={voucherForm.startsAt}
                    onChange={(e) => setVoucherForm((prev) => ({ ...prev, startsAt: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="voucher-ends">
                    Kết thúc (tùy chọn)
                  </label>
                  <input
                    id="voucher-ends"
                    type="datetime-local"
                    value={voucherForm.endsAt}
                    onChange={(e) => setVoucherForm((prev) => ({ ...prev, endsAt: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#3d2e24]">
                  <input
                    type="checkbox"
                    checked={voucherForm.isActive}
                    onChange={(e) => setVoucherForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                    className="h-4 w-4 rounded border-[#d8b89c] accent-[#b86b4b]"
                  />
                  Kích hoạt ngay
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#3d2e24]">
                  <input
                    type="checkbox"
                    checked={voucherForm.isPublic}
                    onChange={(e) => setVoucherForm((prev) => ({ ...prev, isPublic: e.target.checked }))}
                    className="h-4 w-4 rounded border-[#d8b89c] accent-[#b86b4b]"
                  />
                  Hiển thị công khai trên Storefront
                </label>
              </div>

              {modalError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-[#efe2d4] pt-4">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setVoucherModalOpen(false);
                    setModalError("");
                  }}
                  className="rounded-xl border border-[#e6d5c5] bg-white px-4 py-2 text-xs font-semibold text-[#5c493e] transition hover:bg-[#faf5f0] disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#3d2e24] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#2a1f18] disabled:opacity-60"
                >
                  {saving ? "Đang lưu..." : voucherForm.id ? "Cập nhật voucher" : "Tạo voucher"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Flash Sale Create/Edit Modal */}
      {flashSaleModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#3d2e24]/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={flashSaleForm.id ? "Cập nhật Flash Sale" : "Tạo chương trình Flash Sale"}
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#e6d5c5] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#efe2d4] bg-[#faf5f0] px-5 py-4">
              <h3 className="font-sans text-sm font-bold text-[#3d2e24]">
                {flashSaleForm.id ? "Chỉnh sửa Flash Sale" : "Tạo chương trình Flash Sale"}
              </h3>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setFlashSaleModalOpen(false);
                  setModalError("");
                }}
                className="rounded-lg p-1 text-[#6e5a4f] transition hover:bg-[#efe2d4] disabled:opacity-50"
                aria-label="Đóng hộp thoại"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveFlashSale} className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="fs-title">
                    Tên chương trình *
                  </label>
                  <input
                    id="fs-title"
                    type="text"
                    required
                    value={flashSaleForm.title}
                    onChange={(e) => setFlashSaleForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="VD: Flash Sale 12H Trưa"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="fs-slug">
                    Slug đường dẫn *
                  </label>
                  <input
                    id="fs-slug"
                    type="text"
                    required
                    value={flashSaleForm.slug}
                    onChange={(e) =>
                      setFlashSaleForm((prev) => ({ ...prev, slug: e.target.value.toLowerCase() }))
                    }
                    placeholder="VD: flash-sale-12h-trua"
                    className={cn(INPUT_CLASS, "font-mono")}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="fs-starts">
                    Bắt đầu *
                  </label>
                  <input
                    id="fs-starts"
                    type="datetime-local"
                    required
                    value={flashSaleForm.startsAt}
                    onChange={(e) => setFlashSaleForm((prev) => ({ ...prev, startsAt: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="fs-ends">
                    Kết thúc *
                  </label>
                  <input
                    id="fs-ends"
                    type="datetime-local"
                    required
                    value={flashSaleForm.endsAt}
                    onChange={(e) => setFlashSaleForm((prev) => ({ ...prev, endsAt: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#3d2e24]">
                <input
                  type="checkbox"
                  checked={flashSaleForm.isActive}
                  onChange={(e) => setFlashSaleForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                  className="h-4 w-4 rounded border-[#d8b89c] accent-[#b86b4b]"
                />
                Kích hoạt Flash Sale
              </label>

              <div className="space-y-2.5 rounded-2xl border border-[#efe2d4] bg-[#faf5f0]/50 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#3d2e24]">Danh sách sản phẩm áp giá sốc</span>
                  <button
                    type="button"
                    onClick={() =>
                      setFlashSaleForm((prev) => ({
                        ...prev,
                        items: [...prev.items, { productId: "", salePrice: "", stockLimit: "20" }],
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#d8b89c] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0]"
                  >
                    <Plus className="h-3 w-3" />
                    Thêm dòng
                  </button>
                </div>

                {flashSaleForm.items.map((item, idx) => {
                  const hasUnknownSelectedId =
                    item.productId.trim() !== "" &&
                    !catalogProducts.some((product) => product.id === item.productId);
                  return (
                    <div key={idx} className="grid grid-cols-12 items-end gap-2">
                      <div className="col-span-5">
                        <label className="mb-0.5 block text-[10px] font-medium text-[#6e5a4f]">
                          {productsLoadFailed ? "Mã sản phẩm (Product ID)" : "Sản phẩm"}
                        </label>
                        {productsLoadFailed ? (
                          <input
                            type="text"
                            value={item.productId}
                            onChange={(e) =>
                              setFlashSaleForm((prev) => ({
                                ...prev,
                                items: prev.items.map((row, i) =>
                                  i === idx ? { ...row, productId: e.target.value } : row,
                                ),
                              }))
                            }
                            placeholder="Nhập Product ID..."
                            className={INPUT_CLASS}
                          />
                        ) : (
                          <select
                            value={item.productId}
                            disabled={productsLoading && catalogProducts.length === 0}
                            onChange={(e) =>
                              setFlashSaleForm((prev) => ({
                                ...prev,
                                items: prev.items.map((row, i) =>
                                  i === idx ? { ...row, productId: e.target.value } : row,
                                ),
                              }))
                            }
                            aria-label="Chọn sản phẩm áp dụng Flash Sale"
                            className={INPUT_CLASS}
                          >
                            <option value="">
                              {productsLoading && catalogProducts.length === 0
                                ? "Đang tải danh sách sản phẩm..."
                                : "-- Chọn sản phẩm --"}
                            </option>
                            {hasUnknownSelectedId && (
                              <option value={item.productId}>
                                {item.productId} (Không còn trong danh mục hiển thị)
                              </option>
                            )}
                            {catalogProducts.map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.sku} — {product.name} ({formatVnd(product.price)})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <div className="col-span-3">
                        <label className="mb-0.5 block text-[10px] font-medium text-[#6e5a4f]">Giá Sale (₫)</label>
                        <input
                          type="number"
                          min={0}
                          value={item.salePrice}
                          onChange={(e) =>
                            setFlashSaleForm((prev) => ({
                              ...prev,
                              items: prev.items.map((row, i) =>
                                i === idx ? { ...row, salePrice: e.target.value } : row,
                              ),
                            }))
                          }
                          placeholder="199000"
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div className="col-span-3">
                        <label className="mb-0.5 block text-[10px] font-medium text-[#6e5a4f]">Suất bán</label>
                        <input
                          type="number"
                          min={1}
                          value={item.stockLimit}
                          onChange={(e) =>
                            setFlashSaleForm((prev) => ({
                              ...prev,
                              items: prev.items.map((row, i) =>
                                i === idx ? { ...row, stockLimit: e.target.value } : row,
                              ),
                            }))
                          }
                          placeholder="20"
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            setFlashSaleForm((prev) => ({
                              ...prev,
                              items: prev.items.filter((_, i) => i !== idx),
                            }))
                          }
                          className="rounded-lg p-2 text-[#8c776b] transition hover:bg-red-50 hover:text-red-600"
                          aria-label="Xóa sản phẩm khỏi Flash Sale"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {productsLoadFailed && (
                  <p className="text-[11px] text-amber-800">
                    Không thể tải danh sách sản phẩm tự động. Bạn có thể nhập thủ công Product ID.
                  </p>
                )}
              </div>

              {modalError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-[#efe2d4] pt-4">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setFlashSaleModalOpen(false);
                    setModalError("");
                  }}
                  className="rounded-xl border border-[#e6d5c5] bg-white px-4 py-2 text-xs font-semibold text-[#5c493e] transition hover:bg-[#faf5f0] disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#3d2e24] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#2a1f18] disabled:opacity-60"
                >
                  {saving ? "Đang lưu..." : "Lưu Flash Sale"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
