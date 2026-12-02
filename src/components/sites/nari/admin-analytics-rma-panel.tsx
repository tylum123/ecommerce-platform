"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Banknote,
  BarChart3,
  Building2,
  CheckCircle2,
  CreditCard,
  Loader2,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
} from "lucide-react";
import {
  EmptyStateCard,
  KpiStatCard,
  SectionCard,
  StatusBadge,
  type StatusTone,
} from "@/components/sites/nari/portal/portal-ui";
import { cn } from "@/lib/utils";

export interface AdminAnalyticsRmaPanelProps {
  canReadAnalytics?: boolean;
  canManageWarranty?: boolean;
}

type AnalyticsWindowDays = 7 | 30 | 90;

interface AnalyticsSummary {
  totalRevenue: number;
  deliveredRevenue: number;
  totalOrders: number;
  averageOrderValue: number;
  cancelRatePercent: number;
  returnRatePercent: number;
  newCustomers: number;
  lowStockSkus: number;
}

interface AnalyticsDailyPoint {
  date: string;
  orders: number;
  revenue: number;
}

interface AnalyticsBranchBreakdown {
  branchId: string;
  branchName: string;
  orders: number;
  revenue: number;
}

interface AnalyticsTopProduct {
  sku: string;
  productName: string;
  unitsSold: number;
  revenue: number;
}

interface AnalyticsPaymentBreakdown {
  method: string;
  count: number;
  amount: number;
}

interface BusinessAnalyticsPayload {
  windowDays: number;
  scopedBranchId: string | null;
  generatedAt: string;
  summary: AnalyticsSummary;
  dailySeries: AnalyticsDailyPoint[];
  byBranch: AnalyticsBranchBreakdown[];
  topProducts: AnalyticsTopProduct[];
  paymentBreakdown: AnalyticsPaymentBreakdown[];
}

interface AnalyticsApiResponse {
  ok?: boolean;
  success?: boolean;
  analytics?: BusinessAnalyticsPayload;
  code?: string;
  error?: string;
}

type WarrantyClaimType = "return_30d" | "warranty" | "exchange";
type WarrantyClaimStatus = "submitted" | "inspecting" | "approved" | "rejected" | "completed";
type WarrantyStatusFilter = "all" | WarrantyClaimStatus;

interface WarrantyClaimRecord {
  id: string;
  claimCode: string;
  orderId: string;
  orderCode: string;
  productSku: string;
  productName: string;
  userId: string | null;
  customerName: string;
  customerPhone: string;
  claimType: WarrantyClaimType;
  reason: string;
  serialNumber: string;
  status: WarrantyClaimStatus;
  resolutionNote: string;
  handledBy: string;
  createdAt: string;
  updatedAt: string;
}

interface WarrantyListApiResponse {
  ok?: boolean;
  success?: boolean;
  claims?: WarrantyClaimRecord[];
  total?: number;
  error?: string;
}

interface WarrantyPatchApiResponse {
  ok?: boolean;
  success?: boolean;
  claim?: WarrantyClaimRecord;
  error?: string;
}

const PERIOD_OPTIONS: readonly { days: AnalyticsWindowDays; label: string }[] = [
  { days: 7, label: "7 ngày" },
  { days: 30, label: "30 ngày" },
  { days: 90, label: "90 ngày" },
];

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cod: "Thanh toán khi nhận hàng (COD)",
  bank_transfer: "Chuyển khoản ngân hàng",
  vnpay: "VNPay QR / Thẻ",
  momo: "Ví MoMo",
  zalopay: "ZaloPay",
  card: "Thẻ tín dụng / Ghi nợ",
};

const CLAIM_TYPE_LABELS: Record<WarrantyClaimType, string> = {
  return_30d: "Đổi trả 30 ngày",
  warranty: "Bảo hành chính hãng",
  exchange: "Đổi mới sản phẩm",
};

const CLAIM_STATUS_META: Record<WarrantyClaimStatus, { label: string; tone: StatusTone }> = {
  submitted: { label: "Đã tiếp nhận", tone: "accent" },
  inspecting: { label: "Đang kiểm tra", tone: "warning" },
  approved: { label: "Đã duyệt", tone: "info" },
  rejected: { label: "Từ chối", tone: "danger" },
  completed: { label: "Hoàn tất", tone: "success" },
};

const STATUS_FILTER_OPTIONS: readonly { id: WarrantyStatusFilter; label: string }[] = [
  { id: "all", label: "Tất cả" },
  { id: "submitted", label: "Đã tiếp nhận" },
  { id: "inspecting", label: "Đang kiểm tra" },
  { id: "approved", label: "Đã duyệt" },
  { id: "rejected", label: "Từ chối" },
  { id: "completed", label: "Hoàn tất" },
];

const ALLOWED_NEXT_ACTIONS: Record<
  WarrantyClaimStatus,
  readonly { status: WarrantyClaimStatus; label: string; variant: "primary" | "secondary" | "danger" | "success" }[]
> = {
  submitted: [
    { status: "inspecting", label: "Đang kiểm tra", variant: "secondary" },
    { status: "approved", label: "Chấp thuận", variant: "primary" },
    { status: "rejected", label: "Từ chối", variant: "danger" },
    { status: "completed", label: "Hoàn tất", variant: "success" },
  ],
  inspecting: [
    { status: "approved", label: "Chấp thuận", variant: "primary" },
    { status: "rejected", label: "Từ chối", variant: "danger" },
    { status: "completed", label: "Hoàn tất", variant: "success" },
  ],
  approved: [
    { status: "completed", label: "Hoàn tất", variant: "success" },
    { status: "rejected", label: "Từ chối", variant: "danger" },
  ],
  rejected: [],
  completed: [],
};

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString("vi-VN")} ₫`;
}

function formatCompactVnd(amount: number): string {
  if (amount >= 1_000_000_000) return `${(amount / 1_000_000_000).toFixed(1)} tỷ`;
  if (amount >= 1_000_000) return `${(amount / 1_000_000).toFixed(1)} tr`;
  if (amount >= 1_000) return `${Math.round(amount / 1_000)}k`;
  return `${amount} ₫`;
}

function formatShortDay(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}`;
  }
  return isoDate;
}

function formatDateTime(value: string): string {
  if (!value) return "—";
  const ts = Date.parse(value);
  if (Number.isNaN(ts)) return value;
  return new Date(ts).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function resolvePaymentLabel(method: string): string {
  const normalized = method.trim().toLowerCase();
  return PAYMENT_METHOD_LABELS[normalized] || method.toUpperCase();
}

export function AdminAnalyticsRmaPanel({
  canReadAnalytics = true,
  canManageWarranty = true,
}: AdminAnalyticsRmaPanelProps) {
  // Section 1: Live Analytics state
  const [days, setDays] = useState<AnalyticsWindowDays>(30);
  const [analytics, setAnalytics] = useState<BusinessAnalyticsPayload | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState<boolean>(canReadAnalytics);
  const [analyticsError, setAnalyticsError] = useState("");
  const [analyticsRefreshKey, setAnalyticsRefreshKey] = useState(0);

  // Section 2: Live RMA Warranty state
  const [rmaStatusFilter, setRmaStatusFilter] = useState<WarrantyStatusFilter>("all");
  const [rmaSearch, setRmaSearch] = useState("");
  const [rmaAppliedSearch, setRmaAppliedSearch] = useState("");
  const [claims, setClaims] = useState<WarrantyClaimRecord[]>([]);
  const [rmaLoading, setRmaLoading] = useState<boolean>(canManageWarranty);
  const [rmaError, setRmaError] = useState("");
  const [rmaNotice, setRmaNotice] = useState("");
  const [rmaRefreshKey, setRmaRefreshKey] = useState(0);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [updatingClaimId, setUpdatingClaimId] = useState<string | null>(null);

  useEffect(() => {
    if (!canReadAnalytics) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/analytics?days=${days}`, { cache: "no-store" });
        const data: AnalyticsApiResponse = await response.json().catch(() => ({}));
        if (cancelled) return;
        if (!response.ok || data.ok !== true || !data.analytics) {
          setAnalyticsError(
            data.error ||
              (response.status === 401 || response.status === 403
                ? "Bạn chưa có quyền hoặc phiên đăng nhập chưa kích hoạt báo cáo doanh thu."
                : "Chưa thể tải báo cáo doanh thu lúc này."),
          );
          setAnalytics(null);
          return;
        }
        setAnalytics(data.analytics);
        setAnalyticsError("");
      } catch {
        if (!cancelled) {
          setAnalyticsError("Không thể kết nối tới dịch vụ báo cáo phân tích kinh doanh.");
        }
      } finally {
        if (!cancelled) {
          setAnalyticsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [canReadAnalytics, days, analyticsRefreshKey]);

  useEffect(() => {
    if (!canManageWarranty) return;
    let cancelled = false;
    void (async () => {
      try {
        const params = new URLSearchParams();
        if (rmaStatusFilter !== "all") {
          params.set("status", rmaStatusFilter);
        }
        if (rmaAppliedSearch.trim()) {
          params.set("search", rmaAppliedSearch.trim());
        }
        const qs = params.toString();
        const response = await fetch(`/api/warranty${qs ? `?${qs}` : ""}`, {
          cache: "no-store",
        });
        const data: WarrantyListApiResponse = await response.json().catch(() => ({}));
        if (cancelled) return;
        if (!response.ok || data.ok !== true || !Array.isArray(data.claims)) {
          setRmaError(
            data.error ||
              (response.status === 401 || response.status === 403
                ? "Bạn chưa có quyền quản lý danh sách bảo hành/đổi trả RMA."
                : "Chưa thể tải hàng đợi bảo hành RMA lúc này."),
          );
          setClaims([]);
          return;
        }
        setClaims(data.claims);
        setNoteDrafts((prev) => {
          const next = { ...prev };
          for (const claim of data.claims ?? []) {
            if (next[claim.id] === undefined) {
              next[claim.id] = claim.resolutionNote || "";
            }
          }
          return next;
        });
        setRmaError("");
      } catch {
        if (!cancelled) {
          setRmaError("Không thể kết nối tới dịch vụ quản lý bảo hành RMA.");
        }
      } finally {
        if (!cancelled) {
          setRmaLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [canManageWarranty, rmaStatusFilter, rmaAppliedSearch, rmaRefreshKey]);

  const handleTransitionClaim = useCallback(
    async (claim: WarrantyClaimRecord, nextStatus: WarrantyClaimStatus) => {
      setUpdatingClaimId(claim.id);
      setRmaError("");
      setRmaNotice("");
      const resolutionNote = (noteDrafts[claim.id] ?? claim.resolutionNote ?? "").trim();

      try {
        const response = await fetch("/api/warranty", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: claim.id,
            status: nextStatus,
            resolutionNote,
          }),
        });
        const data: WarrantyPatchApiResponse = await response.json().catch(() => ({}));
        if (!response.ok || data.ok !== true || !data.claim) {
          setRmaError(data.error || "Không thể cập nhật trạng thái hồ sơ RMA.");
          return;
        }

        const updated = data.claim;
        setClaims((prev) =>
          rmaStatusFilter !== "all" && updated.status !== rmaStatusFilter
            ? prev.filter((item) => item.id !== updated.id)
            : prev.map((item) => (item.id === updated.id ? updated : item)),
        );
        setNoteDrafts((prev) => ({
          ...prev,
          [updated.id]: updated.resolutionNote || "",
        }));
        setRmaNotice(
          `Đã chuyển hồ sơ ${updated.claimCode} sang trạng thái "${CLAIM_STATUS_META[updated.status].label}".`,
        );
      } catch {
        setRmaError("Không thể kết nối tới máy chủ để cập nhật hồ sơ RMA.");
      } finally {
        setUpdatingClaimId(null);
      }
    },
    [noteDrafts, rmaStatusFilter],
  );

  const handleRmaSearchSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setRmaLoading(true);
    setRmaAppliedSearch(rmaSearch.trim());
    setRmaRefreshKey((n) => n + 1);
  };

  const dailySeries = useMemo(() => analytics?.dailySeries ?? [], [analytics]);
  const maxDailyRevenue = useMemo(
    () => dailySeries.reduce((max, point) => Math.max(max, point.revenue), 0),
    [dailySeries],
  );
  const totalBranchRevenue = useMemo(
    () => (analytics?.byBranch ?? []).reduce((sum, item) => sum + item.revenue, 0),
    [analytics],
  );
  const totalPaymentAmount = useMemo(
    () => (analytics?.paymentBreakdown ?? []).reduce((sum, item) => sum + item.amount, 0),
    [analytics],
  );

  const labelStep = dailySeries.length > 35 ? 10 : dailySeries.length > 14 ? 5 : 1;

  if (!canReadAnalytics && !canManageWarranty) {
    return null;
  }

  return (
    <div className="space-y-6">
      {/* ================================================================= */}
      {/* SECTION 1: BÁO CÁO DOANH THU & KINH DOANH LIVE                     */}
      {/* ================================================================= */}
      {canReadAnalytics && (
        <SectionCard
          title="Báo cáo Doanh thu & Kinh doanh Live"
          description={
            analytics
              ? `Dữ liệu thực tế từ hệ thống trong ${analytics.windowDays} ngày gần nhất${
                  analytics.scopedBranchId ? ` · Chi nhánh: ${analytics.scopedBranchId}` : " · Toàn hệ thống"
                } · Cập nhật lúc ${formatDateTime(analytics.generatedAt)}`
              : "Tổng hợp doanh thu thực thu, đơn hàng, hiệu suất chi nhánh và SKU bán chạy theo thời gian thực."
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Chọn chu kỳ báo cáo"
                className="inline-flex rounded-xl border border-[#e6d5c5] bg-white p-1"
              >
                {PERIOD_OPTIONS.map((opt) => {
                  const active = days === opt.days;
                  return (
                    <button
                      key={opt.days}
                      type="button"
                      disabled={analyticsLoading}
                      onClick={() => {
                        if (days !== opt.days) {
                          setAnalyticsLoading(true);
                          setDays(opt.days);
                        }
                      }}
                      className={cn(
                        "rounded-lg px-3 py-1 text-xs font-semibold transition",
                        active
                          ? "bg-[#3d2e24] text-[#faf5f0] shadow-2xs"
                          : "text-[#6e5a4f] hover:bg-[#faf5f0] hover:text-[#3d2e24]",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={analyticsLoading}
                onClick={() => {
                  setAnalyticsLoading(true);
                  setAnalyticsRefreshKey((n) => n + 1);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-white px-3 py-1.5 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0] disabled:opacity-50"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", analyticsLoading && "animate-spin")} />
                <span>Làm mới</span>
              </button>
            </div>
          }
        >
          {analyticsError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{analyticsError}</span>
            </div>
          )}

          {analyticsLoading && !analytics ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs font-medium text-[#6e5a4f]">
              <Loader2 className="h-4 w-4 animate-spin text-[#b86b4b]" />
              <span>Đang tổng hợp báo cáo kinh doanh...</span>
            </div>
          ) : analytics ? (
            <div className="space-y-6">
              {/* 4 KPI Cards */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiStatCard
                  label="Doanh thu thực thu"
                  value={formatVnd(analytics.summary.deliveredRevenue)}
                  hint={`Tổng doanh thu đơn hợp lệ: ${formatVnd(analytics.summary.totalRevenue)}`}
                  icon={<Banknote className="h-4 w-4 text-[#b86b4b]" />}
                  tone="accent"
                />
                <KpiStatCard
                  label="Tổng đơn hàng"
                  value={analytics.summary.totalOrders.toLocaleString("vi-VN")}
                  hint={`${analytics.summary.newCustomers.toLocaleString("vi-VN")} khách hàng mới trong kỳ`}
                  icon={<ShoppingBag className="h-4 w-4 text-[#3d2e24]" />}
                />
                <KpiStatCard
                  label="Giá trị đơn TB"
                  value={formatVnd(analytics.summary.averageOrderValue)}
                  hint="Bình quân mỗi đơn hàng không hủy/hoàn"
                  icon={<TrendingUp className="h-4 w-4 text-[#b86b4b]" />}
                />
                <KpiStatCard
                  label="Tỉ lệ hủy / hoàn"
                  value={`${analytics.summary.cancelRatePercent.toFixed(1)}% / ${analytics.summary.returnRatePercent.toFixed(1)}%`}
                  hint={`${analytics.summary.lowStockSkus} SKU dưới ngưỡng tồn tối thiểu`}
                  icon={<RotateCcw className="h-4 w-4 text-[#b86b4b]" />}
                  tone={
                    analytics.summary.cancelRatePercent + analytics.summary.returnRatePercent >= 15
                      ? "warning"
                      : "default"
                  }
                />
              </div>

              {/* Daily Revenue CSS Vertical Bar Chart */}
              <div className="rounded-2xl border border-[#efe2d4] bg-[#faf5f0]/50 p-4">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-1.5 font-sans text-xs font-bold text-[#3d2e24]">
                      <BarChart3 className="h-4 w-4 text-[#b86b4b]" />
                      <span>Biểu đồ doanh thu theo ngày ({analytics.windowDays} ngày)</span>
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[#6e5a4f]">
                      Di chuột lên từng cột để xem chi tiết doanh thu và số đơn hàng trong ngày.
                    </p>
                  </div>
                  <StatusBadge tone="accent">
                    Đỉnh ngày: {formatCompactVnd(maxDailyRevenue)}
                  </StatusBadge>
                </div>

                {dailySeries.length === 0 || maxDailyRevenue === 0 ? (
                  <EmptyStateCard
                    icon={<BarChart3 className="h-5 w-5" />}
                    title="Chưa phát sinh doanh thu trong khoảng thời gian này"
                    description="Khi có đơn hàng mới trong kỳ, biểu đồ cột doanh thu hàng ngày sẽ tự động cập nhật."
                    className="py-8"
                  />
                ) : (
                  <div className="overflow-x-auto pb-1">
                    <div className={cn("pt-9", dailySeries.length > 30 ? "min-w-[640px]" : "w-full")}>
                      <div
                        className={cn(
                          "flex h-48 items-end border-b border-[#e6d5c5] pb-1 pt-2",
                          dailySeries.length > 30 ? "gap-px" : "gap-1",
                        )}
                      >
                        {dailySeries.map((point, index) => {
                          const pct =
                            maxDailyRevenue > 0
                              ? Math.max(point.revenue > 0 ? 6 : 2, Math.round((point.revenue / maxDailyRevenue) * 100))
                              : 2;
                          const isLeadingEdge = index < 3;
                          const isTrailingEdge = index >= dailySeries.length - 3;
                          return (
                            <div
                              key={point.date}
                              className="group relative flex h-full flex-1 flex-col items-center justify-end"
                              title={`${formatShortDay(point.date)}: ${formatVnd(point.revenue)} (${point.orders} đơn)`}
                            >
                              <div
                                className={cn(
                                  "pointer-events-none absolute -top-9 z-10 hidden whitespace-nowrap rounded-lg bg-[#3d2e24] px-2 py-1 text-[10px] font-medium text-[#faf5f0] shadow-md group-hover:block",
                                  isLeadingEdge
                                    ? "left-0 translate-x-0"
                                    : isTrailingEdge
                                      ? "right-0 left-auto translate-x-0"
                                      : "left-1/2 -translate-x-1/2",
                                )}
                              >
                                {formatShortDay(point.date)} · {formatCompactVnd(point.revenue)} ·{" "}
                                {point.orders} đơn
                              </div>
                              <div
                                className={cn(
                                  "w-full max-w-[28px] rounded-t-md transition-all",
                                  point.revenue > 0
                                    ? "bg-gradient-to-t from-[#3d2e24] to-[#b86b4b] group-hover:from-[#2a1f18] group-hover:to-[#c97a58]"
                                    : "bg-[#e6d5c5]/70",
                                )}
                                style={{ height: `${pct}%` }}
                              />
                            </div>
                          );
                        })}
                      </div>
                      <div
                        className={cn(
                          "mt-2 flex items-center justify-between text-[10px] text-[#7c685c]",
                          dailySeries.length > 30 ? "gap-px" : "gap-1",
                        )}
                      >
                        {dailySeries.map((point, index) => {
                          const showLabel =
                            index === 0 ||
                            index === dailySeries.length - 1 ||
                            index % labelStep === 0;
                          return (
                            <span
                              key={point.date}
                              className="flex-1 truncate text-center font-mono"
                            >
                              {showLabel ? formatShortDay(point.date) : ""}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Branch Revenue & Payment Method Breakdown */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Branch Revenue Table */}
                <div className="rounded-2xl border border-[#efe2d4] bg-white p-4 lg:col-span-7">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 font-sans text-xs font-bold text-[#3d2e24]">
                      <Building2 className="h-4 w-4 text-[#b86b4b]" />
                      <span>Doanh thu theo chi nhánh</span>
                    </h3>
                    <span className="text-[11px] text-[#7c685c]">
                      {analytics.byBranch.length} chi nhánh
                    </span>
                  </div>

                  {analytics.byBranch.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#7c685c]">
                      Chưa có dữ liệu doanh thu chi nhánh trong kỳ.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#efe2d4] text-[11px] font-semibold text-[#6e5a4f]">
                          <tr>
                            <th className="py-2 pr-3">Chi nhánh</th>
                            <th className="px-2 py-2 text-right">Đơn hàng</th>
                            <th className="px-2 py-2 text-right">Doanh thu</th>
                            <th className="py-2 pl-3 text-right">Tỷ trọng</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#efe2d4]/60">
                          {analytics.byBranch.map((branch) => {
                            const share =
                              totalBranchRevenue > 0
                                ? Math.round((branch.revenue / totalBranchRevenue) * 100)
                                : 0;
                            return (
                              <tr key={branch.branchId} className="hover:bg-[#faf5f0]/50">
                                <td className="py-2.5 pr-3 font-medium text-[#3d2e24]">
                                  {branch.branchName}
                                </td>
                                <td className="px-2 py-2.5 text-right text-[#5c493e]">
                                  {branch.orders.toLocaleString("vi-VN")}
                                </td>
                                <td className="whitespace-nowrap px-2 py-2.5 text-right font-semibold text-[#3d2e24]">
                                  {formatVnd(branch.revenue)}
                                </td>
                                <td className="w-28 py-2.5 pl-3">
                                  <div className="flex items-center justify-end gap-2">
                                    <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[#f6ece3]">
                                      <div
                                        className="h-full rounded-full bg-[#b86b4b]"
                                        style={{ width: `${share}%` }}
                                      />
                                    </div>
                                    <span className="w-8 text-right text-[11px] font-semibold text-[#6e5a4f]">
                                      {share}%
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Payment Method Breakdown */}
                <div className="rounded-2xl border border-[#efe2d4] bg-white p-4 lg:col-span-5">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 font-sans text-xs font-bold text-[#3d2e24]">
                      <CreditCard className="h-4 w-4 text-[#b86b4b]" />
                      <span>Cơ cấu phương thức thanh toán</span>
                    </h3>
                  </div>

                  {analytics.paymentBreakdown.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#7c685c]">
                      Chưa có giao dịch thanh toán trong kỳ.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {analytics.paymentBreakdown.map((pm) => {
                        const share =
                          totalPaymentAmount > 0
                            ? Math.round((pm.amount / totalPaymentAmount) * 100)
                            : 0;
                        return (
                          <div
                            key={pm.method}
                            className="rounded-xl border border-[#efe2d4] bg-[#faf5f0]/50 p-3"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-[#3d2e24]">
                                {resolvePaymentLabel(pm.method)}
                              </span>
                              <span className="font-bold text-[#3d2e24]">
                                {formatVnd(pm.amount)}
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center gap-2">
                              <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#e6d5c5]">
                                <div
                                  className="h-full rounded-full bg-[#3d2e24]"
                                  style={{ width: `${share}%` }}
                                />
                              </div>
                              <span className="text-[11px] font-semibold text-[#6e5a4f]">
                                {pm.count} đơn ({share}%)
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Top Selling SKUs Table */}
              <div className="rounded-2xl border border-[#efe2d4] bg-white p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 font-sans text-xs font-bold text-[#3d2e24]">
                    <Package className="h-4 w-4 text-[#b86b4b]" />
                    <span>Top SKU bán chạy nhất</span>
                  </h3>
                  <span className="text-[11px] text-[#7c685c]">
                    Top {analytics.topProducts.length} sản phẩm dẫn đầu doanh thu
                  </span>
                </div>

                {analytics.topProducts.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#7c685c]">
                    Chưa có SKU nào phát sinh doanh số trong kỳ.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#efe2d4] bg-[#faf5f0] text-[11px] font-semibold text-[#6e5a4f]">
                        <tr>
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2">SKU</th>
                          <th className="px-3 py-2">Tên sản phẩm</th>
                          <th className="px-3 py-2 text-right">Số lượng bán</th>
                          <th className="px-3 py-2 text-right">Doanh thu</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#efe2d4]/60">
                        {analytics.topProducts.map((item, idx) => (
                          <tr key={item.sku} className="hover:bg-[#faf5f0]/50">
                            <td className="px-3 py-2.5 font-bold text-[#b86b4b]">{idx + 1}</td>
                            <td className="px-3 py-2.5 font-mono font-semibold text-[#3d2e24]">
                              {item.sku}
                            </td>
                            <td className="max-w-[320px] truncate px-3 py-2.5 font-medium text-[#1e1b18]">
                              {item.productName}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold text-[#5c493e]">
                              {item.unitsSold.toLocaleString("vi-VN")}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold text-[#3d2e24]">
                              {formatVnd(item.revenue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </SectionCard>
      )}

      {/* ================================================================= */}
      {/* SECTION 2: QUẢN LÝ BẢO HÀNH & ĐỔI TRẢ RMA                          */}
      {/* ================================================================= */}
      {canManageWarranty && (
        <SectionCard
          title="Quản lý Bảo hành & Đổi trả RMA"
          description="Tiếp nhận, kiểm tra kỹ thuật, ghi chú xử lý và chuyển trạng thái hồ sơ RMA trực tiếp tới khách hàng."
          actions={
            <button
              type="button"
              disabled={rmaLoading}
              onClick={() => {
                setRmaLoading(true);
                setRmaRefreshKey((n) => n + 1);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-white px-3 py-1.5 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0] disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", rmaLoading && "animate-spin")} />
              <span>Đồng bộ RMA</span>
            </button>
          }
        >
          {/* Status filter pills + Search */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {STATUS_FILTER_OPTIONS.map((opt) => {
                const active = rmaStatusFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={rmaLoading}
                    onClick={() => {
                      if (rmaStatusFilter !== opt.id) {
                        setRmaLoading(true);
                        setRmaStatusFilter(opt.id);
                      }
                    }}
                    className={cn(
                      "rounded-xl px-3 py-1.5 text-xs font-semibold transition",
                      active
                        ? "bg-[#3d2e24] text-[#faf5f0] shadow-2xs"
                        : "border border-[#e6d5c5] bg-[#faf5f0] text-[#5c493e] hover:bg-[#f6ece3]",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={handleRmaSearchSubmit}
              className="flex items-center gap-2"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9c877a]" />
                <input
                  type="search"
                  value={rmaSearch}
                  onChange={(e) => setRmaSearch(e.target.value)}
                  placeholder="Mã RMA, mã đơn, SĐT, SKU..."
                  className="w-56 rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/60 py-1.5 pl-8 pr-3 text-xs text-[#3d2e24] placeholder:text-[#9c877a] focus:border-[#b86b4b] focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={rmaLoading}
                className="rounded-xl bg-[#3d2e24] px-3 py-1.5 text-xs font-semibold text-[#faf5f0] hover:bg-[#2a1f18] disabled:opacity-50"
              >
                Lọc
              </button>
            </form>
          </div>

          {rmaError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{rmaError}</span>
            </div>
          )}

          {rmaNotice && (
            <div
              role="status"
              className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>{rmaNotice}</span>
            </div>
          )}

          {rmaLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs font-medium text-[#6e5a4f]">
              <Loader2 className="h-4 w-4 animate-spin text-[#b86b4b]" />
              <span>Đang tải danh sách yêu cầu bảo hành RMA...</span>
            </div>
          ) : claims.length === 0 ? (
            <EmptyStateCard
              icon={<ShieldCheck className="h-6 w-6" />}
              title="Chưa có yêu cầu bảo hành / đổi trả phù hợp"
              description="Thử chọn bộ lọc trạng thái khác hoặc nhấn Đồng bộ RMA để kiểm tra hồ sơ mới nhất."
              className="py-10"
            />
          ) : (
            <div className="space-y-4">
              {claims.map((claim) => {
                const statusMeta = CLAIM_STATUS_META[claim.status];
                const actions = ALLOWED_NEXT_ACTIONS[claim.status];
                const isUpdating = updatingClaimId === claim.id;
                const noteValue = noteDrafts[claim.id] ?? claim.resolutionNote ?? "";

                return (
                  <article
                    key={claim.id}
                    className="rounded-2xl border border-[#e6d5c5] bg-[#faf5f0]/40 p-4 transition hover:border-[#d8b89c]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#efe2d4] pb-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-[#3d2e24]">
                            {claim.claimCode}
                          </span>
                          <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                          <StatusBadge tone="neutral">
                            {CLAIM_TYPE_LABELS[claim.claimType]}
                          </StatusBadge>
                        </div>
                        <p className="text-[11px] text-[#6e5a4f]">
                          Đơn hàng:{" "}
                          <strong className="font-mono text-[#3d2e24]">{claim.orderCode}</strong>
                          {" · "}Tạo lúc {formatDateTime(claim.createdAt)}
                          {" · "}Cập nhật {formatDateTime(claim.updatedAt)}
                        </p>
                      </div>
                      <div className="text-right text-xs">
                        <div className="font-semibold text-[#3d2e24]">{claim.customerName}</div>
                        <div className="font-mono text-[11px] text-[#6e5a4f]">
                          {claim.customerPhone}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 grid gap-3 text-xs md:grid-cols-12">
                      <div className="space-y-1 md:col-span-5">
                        <div className="font-semibold text-[#3d2e24]">
                          {claim.productName || claim.productSku}
                        </div>
                        <div className="font-mono text-[11px] text-[#6e5a4f]">
                          SKU: {claim.productSku}
                          {claim.serialNumber ? ` · Serial: ${claim.serialNumber}` : ""}
                        </div>
                        <p className="mt-1.5 rounded-lg border border-[#efe2d4] bg-white px-3 py-2 text-xs leading-relaxed text-[#5c493e]">
                          <strong className="text-[#3d2e24]">Lý do khách gửi:</strong> {claim.reason}
                        </p>
                      </div>

                      <div className="space-y-2.5 md:col-span-7">
                        <label className="block text-[11px] font-semibold text-[#5c493e]">
                          Ghi chú xử lý / Kết luận kỹ thuật (hiển thị cho khách khi tra cứu):
                          <input
                            type="text"
                            maxLength={1000}
                            disabled={isUpdating || actions.length === 0}
                            value={noteValue}
                            onChange={(e) =>
                              setNoteDrafts((prev) => ({
                                ...prev,
                                [claim.id]: e.target.value,
                              }))
                            }
                            placeholder="VD: Đã kiểm tra lỗi nguồn, duyệt đổi mới sản phẩm trong 24h..."
                            className="mt-1 w-full rounded-xl border border-[#e6d5c5] bg-white px-3 py-2 text-xs text-[#3d2e24] placeholder:text-[#9c877a] focus:border-[#b86b4b] focus:outline-none disabled:bg-[#f6ece3]/70 disabled:text-[#7c685c]"
                          />
                        </label>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {actions.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-2">
                              {actions.map((act) => (
                                <button
                                  key={act.status}
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() => {
                                    void handleTransitionClaim(claim, act.status);
                                  }}
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50",
                                    act.variant === "primary"
                                      ? "bg-[#3d2e24] text-[#faf5f0] hover:bg-[#2a1f18]"
                                      : act.variant === "success"
                                        ? "border border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                                        : act.variant === "danger"
                                          ? "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                                          : "border border-[#d8b89c] bg-[#f6ece3] text-[#3d2e24] hover:bg-[#efe2d4]",
                                  )}
                                >
                                  {isUpdating && <Loader2 className="h-3 w-3 animate-spin" />}
                                  <span>{act.label}</span>
                                </button>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[11px] font-medium text-[#7c685c]">
                              Hồ sơ đã đóng ở trạng thái cuối ({statusMeta.label}).
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
}
