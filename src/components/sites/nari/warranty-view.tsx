"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Header } from "@/components/sites/nari/header";
import { Footer } from "@/components/sites/nari/footer";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  FileCheck,
  Loader2,
  Package,
  Phone,
  Search,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { getWarrantyPolicyData } from "@/lib/support-stores";

type WarrantyClaimType = "return_30d" | "warranty" | "exchange";
type WarrantyClaimStatus = "submitted" | "inspecting" | "approved" | "rejected" | "completed";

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

interface WarrantyLookupApiResponse {
  ok?: boolean;
  success?: boolean;
  claims?: WarrantyClaimRecord[];
  total?: number;
  code?: string;
  error?: string;
}

interface WarrantyCreateApiResponse {
  ok?: boolean;
  success?: boolean;
  claimCode?: string;
  claim?: WarrantyClaimRecord;
  code?: string;
  error?: string;
}

const CLAIM_TYPE_LABELS: Record<WarrantyClaimType, string> = {
  return_30d: "Đổi trả 30 ngày",
  warranty: "Bảo hành chính hãng",
  exchange: "Đổi mới sản phẩm",
};

const CLAIM_STATUS_META: Record<
  WarrantyClaimStatus,
  { label: string; badgeClass: string; stepIndex: number }
> = {
  submitted: {
    label: "Đã tiếp nhận",
    badgeClass: "border-[#d8b89c] bg-[#f6ece3] text-[#3d2e24]",
    stepIndex: 0,
  },
  inspecting: {
    label: "Đang kiểm tra",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-900",
    stepIndex: 1,
  },
  approved: {
    label: "Đã duyệt",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-900",
    stepIndex: 2,
  },
  rejected: {
    label: "Từ chối",
    badgeClass: "border-red-200 bg-red-50 text-red-800",
    stepIndex: 2,
  },
  completed: {
    label: "Hoàn tất",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-900",
    stepIndex: 3,
  },
};

const PHONE_REGEX = /^0\d{9}$/;

function formatDateTime(value: string): string {
  if (!value) return "—";
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) return value;
  return new Date(timestamp).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function ClaimTimeline({ claim }: { claim: WarrantyClaimRecord }) {
  const isRejected = claim.status === "rejected";
  const currentStep = CLAIM_STATUS_META[claim.status].stepIndex;

  const steps = isRejected
    ? [
        { key: "submitted", label: "Đã tiếp nhận", time: formatDateTime(claim.createdAt) },
        { key: "inspecting", label: "Đang kiểm tra", time: "" },
        { key: "rejected", label: "Từ chối", time: formatDateTime(claim.updatedAt) },
      ]
    : [
        { key: "submitted", label: "Đã tiếp nhận", time: formatDateTime(claim.createdAt) },
        { key: "inspecting", label: "Đang kiểm tra", time: "" },
        { key: "approved", label: "Đã duyệt", time: "" },
        {
          key: "completed",
          label: "Hoàn tất",
          time: claim.status === "completed" ? formatDateTime(claim.updatedAt) : "",
        },
      ];

  return (
    <div className="mt-4 rounded-xl border border-[#efe2d4] bg-[#faf5f0]/70 p-3.5">
      <p className="mb-3 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#6e5a4f]">
        <Clock className="h-3.5 w-3.5 text-[#b86b4b]" />
        Tiến trình xử lý RMA
      </p>
      <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
        {steps.map((step, index) => {
          const reached = index <= currentStep;
          const isCurrent = index === currentStep;
          const isTerminalReject = isRejected && step.key === "rejected";
          return (
            <li
              key={step.key}
              className={`rounded-lg border px-3 py-2 text-xs transition ${
                isTerminalReject
                  ? "border-red-200 bg-red-50 text-red-900"
                  : isCurrent
                    ? "border-[#b86b4b] bg-white text-[#3d2e24] shadow-2xs"
                    : reached
                      ? "border-[#e6d5c5] bg-[#f6ece3]/70 text-[#3d2e24]"
                      : "border-[#efe2d4] bg-white/60 text-[#9c877a]"
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                {isTerminalReject ? (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />
                ) : reached ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#b86b4b]" />
                ) : (
                  <span className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-[#d4beaa]" />
                )}
                <span>{step.label}</span>
              </div>
              {step.time && (
                <span className="mt-1 block text-[10px] text-[#7c685c]">{step.time}</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function WarrantyView() {
  const [activeTab, setActiveTab] = useState<"lookup" | "request" | "policy">("lookup");

  // Live RMA lookup state
  const [lookupPhone, setLookupPhone] = useState("");
  const [lookupCode, setLookupCode] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [lookupClaims, setLookupClaims] = useState<WarrantyClaimRecord[]>([]);
  const [lookupSearched, setLookupSearched] = useState(false);

  // Live RMA submission form state
  const [orderCode, setOrderCode] = useState("");
  const [phone, setPhone] = useState("");
  const [productSku, setProductSku] = useState("");
  const [claimType, setClaimType] = useState<WarrantyClaimType>("return_30d");
  const [serialNumber, setSerialNumber] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [createdClaim, setCreatedClaim] = useState<WarrantyClaimRecord | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const policyData = getWarrantyPolicyData();

  async function runLookup(targetPhone: string, targetCode: string) {
    const cleanPhone = targetPhone.trim();
    const cleanCode = targetCode.trim();

    if (!PHONE_REGEX.test(cleanPhone)) {
      setLookupError("Vui lòng nhập số điện thoại hợp lệ gồm 10 chữ số bắt đầu bằng 0.");
      setLookupSearched(false);
      return;
    }
    if (!cleanCode) {
      setLookupError("Vui lòng nhập mã yêu cầu RMA (vd: RMA-...) hoặc mã đơn hàng.");
      setLookupSearched(false);
      return;
    }

    setLookupLoading(true);
    setLookupError("");
    setLookupSearched(false);

    try {
      const params = new URLSearchParams({
        phone: cleanPhone,
        code: cleanCode,
      });
      const response = await fetch(`/api/warranty?${params.toString()}`, {
        cache: "no-store",
      });
      const data: WarrantyLookupApiResponse = await response.json().catch(() => ({}));

      if (!response.ok || data.ok !== true) {
        setLookupClaims([]);
        setLookupError(
          data.error ||
            "Chưa thể tra cứu hồ sơ bảo hành/đổi trả lúc này. Vui lòng thử lại sau.",
        );
        return;
      }

      setLookupClaims(Array.isArray(data.claims) ? data.claims : []);
      setLookupSearched(true);
    } catch {
      setLookupClaims([]);
      setLookupError("Không thể kết nối tới máy chủ tra cứu bảo hành. Vui lòng thử lại.");
    } finally {
      setLookupLoading(false);
    }
  }

  const handleLookupSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void runLookup(lookupPhone, lookupCode);
  };

  const handleRequestSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitError("");

    const cleanOrderCode = orderCode.trim();
    const cleanPhone = phone.trim();
    const cleanSku = productSku.trim();
    const cleanReason = reason.trim();
    const cleanSerial = serialNumber.trim();

    if (!cleanOrderCode) {
      setSubmitError("Vui lòng nhập mã đơn hàng đã giao thành công.");
      return;
    }
    if (!PHONE_REGEX.test(cleanPhone)) {
      setSubmitError("Vui lòng nhập số điện thoại mua hàng hợp lệ gồm 10 chữ số bắt đầu bằng 0.");
      return;
    }
    if (!cleanSku) {
      setSubmitError("Vui lòng nhập mã sản phẩm (SKU) nằm trong đơn hàng.");
      return;
    }
    if (cleanReason.length < 5) {
      setSubmitError("Vui lòng mô tả lý do bảo hành hoặc đổi trả tối thiểu 5 ký tự.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/warranty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderCode: cleanOrderCode,
          phone: cleanPhone,
          productSku: cleanSku,
          claimType,
          serialNumber: cleanSerial,
          reason: cleanReason,
        }),
      });
      const data: WarrantyCreateApiResponse = await response.json().catch(() => ({}));

      if (!response.ok || data.ok !== true || !data.claim) {
        setSubmitError(
          data.error ||
            "Chưa thể tiếp nhận yêu cầu bảo hành/đổi trả lúc này. Vui lòng kiểm tra thông tin đơn hàng và thử lại.",
        );
        return;
      }

      setCreatedClaim(data.claim);
      setCopiedCode(false);
    } catch {
      setSubmitError("Không thể kết nối tới máy chủ tiếp nhận bảo hành. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyClaimCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
    } catch {
      setCopiedCode(false);
    }
  };

  const handleJumpToLookup = (claim: WarrantyClaimRecord) => {
    setLookupPhone(claim.customerPhone);
    setLookupCode(claim.claimCode);
    setActiveTab("lookup");
    void runLookup(claim.customerPhone, claim.claimCode);
  };

  return (
    <div className="warranty-center-page flex min-h-screen flex-col bg-[#faf5f0]">
      <Header />

      {/* Breadcrumb */}
      <div className="border-b border-[#e6d5c5] bg-white">
        <div className="wrap flex items-center gap-1.5 py-2.5 text-xs text-[#6e5a4f]">
          <Link href="/" className="hover:text-[#3d2e24]">
            Trang chủ
          </Link>
          <ChevronRight className="h-3 w-3 text-[#9c877a]" />
          <span className="font-medium text-[#3d2e24]">Trung tâm bảo hành &amp; Đổi trả RMA</span>
        </div>
      </div>

      <main className="wrap flex-1 py-6">
        {/* Banner Hero */}
        <section className="mb-6 rounded-2xl bg-gradient-to-r from-[#3d2e24] to-[#261c15] p-6 text-[#faf5f0] shadow-sm sm:p-8">
          <div className="max-w-3xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#b86b4b]/40 bg-[#b86b4b]/20 px-3 py-1 text-xs font-semibold text-[#f6ece3]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#f6ece3]" />
              <span>BẢO HÀNH CHÍNH HÃNG &amp; ĐỔI TRẢ 30 NGÀY</span>
            </div>
            <h1 className="mb-2 text-2xl font-bold sm:text-3xl">
              Trung Tâm Bảo Hành &amp; Đổi Trả RMA Nari Home
            </h1>
            <p className="mb-4 text-sm leading-relaxed text-[#f6ece3]/90">
              Tra cứu trạng thái hồ sơ bảo hành / đổi trả 30 ngày theo thời gian thực bằng số điện
              thoại và mã RMA hoặc mã đơn hàng, gửi yêu cầu trực tuyến và theo dõi phản hồi từ bộ
              phận kỹ thuật Nari Home.
            </p>
            <div className="flex flex-wrap items-center gap-4 text-xs text-[#e6d5c5]">
              <span className="flex items-center gap-1">
                <Phone className="h-3.5 w-3.5" /> Hotline: 1800 6324 (Miễn phí)
              </span>
              <span>·</span>
              <a
                href="https://narihome.io.vn/bao-hanh"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-[#f6ece3] hover:underline"
              >
                Cổng bảo hành chính thức <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </section>

        {/* Tab Navigation Controls */}
        <div className="flex flex-wrap rounded-t-2xl border-b border-[#e6d5c5] bg-white px-4 pt-2 shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab("lookup")}
            className={`flex items-center gap-2 border-b-2 px-5 py-3.5 text-sm font-bold transition-colors ${
              activeTab === "lookup"
                ? "border-[#b86b4b] text-[#3d2e24]"
                : "border-transparent text-[#7c685c] hover:text-[#3d2e24]"
            }`}
          >
            <Search className="h-4 w-4" />
            Tra cứu hồ sơ RMA
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("request")}
            className={`flex items-center gap-2 border-b-2 px-5 py-3.5 text-sm font-bold transition-colors ${
              activeTab === "request"
                ? "border-[#b86b4b] text-[#3d2e24]"
                : "border-transparent text-[#7c685c] hover:text-[#3d2e24]"
            }`}
          >
            <Send className="h-4 w-4" />
            Gửi yêu cầu Bảo hành / Đổi trả 30 ngày
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("policy")}
            className={`flex items-center gap-2 border-b-2 px-5 py-3.5 text-sm font-bold transition-colors ${
              activeTab === "policy"
                ? "border-[#b86b4b] text-[#3d2e24]"
                : "border-transparent text-[#7c685c] hover:text-[#3d2e24]"
            }`}
          >
            <FileCheck className="h-4 w-4" />
            Chính sách &amp; Quy định
          </button>
        </div>

        {/* Tab 1: Tra cứu bảo hành / RMA */}
        {activeTab === "lookup" && (
          <div className="mb-8 rounded-b-2xl border-x border-b border-[#e6d5c5] bg-white p-6 shadow-2xs">
            <div className="mx-auto max-w-3xl py-2">
              <h2 className="mb-2 text-center text-lg font-bold text-[#3d2e24]">
                Tra Cứu Trạng Thái Bảo Hành &amp; Đổi Trả (RMA)
              </h2>
              <p className="mb-6 text-center text-xs text-[#6e5a4f]">
                Nhập đồng thời số điện thoại đặt hàng và mã yêu cầu RMA (hoặc mã đơn hàng) để xác
                thực và xem tiến độ xử lý trực tiếp.
              </p>

              <form onSubmit={handleLookupSubmit} className="mb-6 grid gap-3 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <label
                    htmlFor="warranty-lookup-phone"
                    className="mb-1 block text-xs font-semibold text-[#5c493e]"
                  >
                    Số điện thoại mua hàng <span className="text-[#b86b4b]">*</span>
                  </label>
                  <input
                    id="warranty-lookup-phone"
                    type="tel"
                    value={lookupPhone}
                    onChange={(e) => setLookupPhone(e.target.value)}
                    placeholder="VD: 0901234567"
                    className="w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/50 px-3.5 py-2.5 text-sm text-[#3d2e24] placeholder:text-[#9c877a] focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label
                    htmlFor="warranty-lookup-code"
                    className="mb-1 block text-xs font-semibold text-[#5c493e]"
                  >
                    Mã RMA hoặc Mã đơn hàng <span className="text-[#b86b4b]">*</span>
                  </label>
                  <input
                    id="warranty-lookup-code"
                    type="text"
                    value={lookupCode}
                    onChange={(e) => setLookupCode(e.target.value)}
                    placeholder="VD: RMA-20261201-A1B2C3 hoặc NARI-..."
                    className="w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/50 px-3.5 py-2.5 text-sm text-[#3d2e24] placeholder:text-[#9c877a] focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15"
                  />
                </div>
                <div className="flex items-end sm:col-span-2">
                  <button
                    type="submit"
                    disabled={lookupLoading}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#3d2e24] px-4 py-2.5 text-sm font-bold text-[#faf5f0] shadow-xs transition hover:bg-[#2a1f18] disabled:opacity-60"
                  >
                    {lookupLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                    <span>Tra cứu</span>
                  </button>
                </div>
              </form>

              {lookupError && (
                <div
                  role="alert"
                  className="mb-6 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{lookupError}</span>
                </div>
              )}

              {/* Lookup Results */}
              {lookupSearched && lookupClaims.length === 0 && !lookupError && (
                <div className="rounded-2xl border border-dashed border-[#d9c5b2] bg-[#faf5f0]/70 p-6 text-center">
                  <AlertCircle className="mx-auto mb-2 h-8 w-8 text-[#b86b4b]" />
                  <h3 className="text-sm font-bold text-[#3d2e24]">
                    Không tìm thấy hồ sơ bảo hành / đổi trả khớp thông tin
                  </h3>
                  <p className="mt-1 text-xs text-[#6e5a4f]">
                    Vui lòng kiểm tra lại số điện thoại và mã RMA hoặc mã đơn hàng, hoặc tạo yêu
                    cầu mới ở mục bên cạnh.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("request")}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#3d2e24] px-4 py-2 text-xs font-semibold text-[#faf5f0] hover:bg-[#2a1f18]"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Tạo yêu cầu Bảo hành / Đổi trả
                  </button>
                </div>
              )}

              {lookupClaims.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-[#6e5a4f]">
                    <span>
                      Tìm thấy <strong className="text-[#3d2e24]">{lookupClaims.length}</strong> hồ
                      sơ RMA khớp thông tin
                    </span>
                  </div>

                  {lookupClaims.map((claim) => {
                    const statusMeta = CLAIM_STATUS_META[claim.status];
                    return (
                      <article
                        key={claim.id}
                        className="rounded-2xl border border-[#e6d5c5] bg-white p-5 shadow-2xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#efe2d4] pb-3.5">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-bold text-[#3d2e24]">
                                {claim.claimCode}
                              </span>
                              <span className="rounded-full border border-[#e6d5c5] bg-[#faf5f0] px-2.5 py-0.5 text-[11px] font-semibold text-[#5c493e]">
                                {CLAIM_TYPE_LABELS[claim.claimType]}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-[#6e5a4f]">
                              Đơn hàng: <strong className="font-mono text-[#3d2e24]">{claim.orderCode}</strong>
                              {" · "}
                              Tạo lúc {formatDateTime(claim.createdAt)}
                            </p>
                          </div>
                          <span
                            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>

                        <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                          <div className="rounded-xl border border-[#efe2d4] bg-[#faf5f0]/40 p-3">
                            <span className="block text-[11px] text-[#7c685c]">Sản phẩm</span>
                            <span className="mt-0.5 flex items-center gap-1.5 font-semibold text-[#3d2e24]">
                              <Package className="h-3.5 w-3.5 shrink-0 text-[#b86b4b]" />
                              {claim.productName || claim.productSku}
                            </span>
                            <span className="mt-0.5 block font-mono text-[11px] text-[#6e5a4f]">
                              SKU: {claim.productSku}
                              {claim.serialNumber ? ` · Serial: ${claim.serialNumber}` : ""}
                            </span>
                          </div>
                          <div className="rounded-xl border border-[#efe2d4] bg-[#faf5f0]/40 p-3">
                            <span className="block text-[11px] text-[#7c685c]">Khách hàng</span>
                            <span className="mt-0.5 block font-semibold text-[#3d2e24]">
                              {claim.customerName}
                            </span>
                            <span className="mt-0.5 block text-[11px] text-[#6e5a4f]">
                              SĐT: {claim.customerPhone}
                            </span>
                          </div>
                          <div className="sm:col-span-2">
                            <span className="block text-[11px] font-semibold text-[#6e5a4f]">
                              Lý do yêu cầu:
                            </span>
                            <p className="mt-1 text-xs leading-relaxed text-[#3d2e24]">
                              {claim.reason}
                            </p>
                          </div>
                        </div>

                        {claim.resolutionNote && (
                          <div className="mt-3 rounded-xl border-l-4 border-[#b86b4b] bg-[#f6ece3]/70 px-3.5 py-2.5 text-xs text-[#3d2e24]">
                            <strong className="mb-0.5 block text-[#3d2e24]">
                              Phản hồi từ Trung tâm Bảo hành Nari Home:
                            </strong>
                            <p className="leading-relaxed">{claim.resolutionNote}</p>
                          </div>
                        )}

                        <ClaimTimeline claim={claim} />
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Gửi yêu cầu Bảo hành / Đổi trả 30 ngày */}
        {activeTab === "request" && (
          <div className="mb-8 rounded-b-2xl border-x border-b border-[#e6d5c5] bg-white p-6 shadow-2xs">
            <div className="mx-auto max-w-xl py-2">
              <h2 className="mb-2 text-center text-lg font-bold text-[#3d2e24]">
                Gửi Yêu Cầu Bảo Hành / Đổi Trả 30 Ngày
              </h2>
              <p className="mb-6 text-center text-xs text-[#6e5a4f]">
                Áp dụng cho các đơn hàng đã giao thành công tại Nari Home. Hệ thống sẽ đối soát mã
                đơn, số điện thoại và mã SKU sản phẩm để cấp mã RMA ngay lập tức.
              </p>

              {createdClaim ? (
                <div className="rounded-2xl border border-[#d8b89c] bg-[#faf5f0] p-6 text-center">
                  <CheckCircle2 className="mx-auto mb-3 h-12 w-12 text-[#b86b4b]" />
                  <h3 className="mb-1 text-base font-bold text-[#3d2e24]">
                    Tiếp Nhận Yêu Cầu RMA Thành Công!
                  </h3>
                  <p className="mb-4 text-xs leading-relaxed text-[#5c493e]">
                    Hồ sơ <strong>{CLAIM_TYPE_LABELS[createdClaim.claimType]}</strong> cho sản phẩm{" "}
                    <strong>{createdClaim.productName || createdClaim.productSku}</strong> (đơn hàng{" "}
                    <span className="font-mono font-semibold">{createdClaim.orderCode}</span>) đã
                    được lưu vào hệ thống.
                  </p>

                  <div className="mx-auto mb-5 max-w-sm rounded-xl border border-[#e6d5c5] bg-white p-4">
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#7c685c]">
                      Mã theo dõi RMA của bạn
                    </span>
                    <div className="mt-1.5 flex items-center justify-center gap-2">
                      <span className="font-mono text-lg font-bold text-[#3d2e24]">
                        {createdClaim.claimCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopyClaimCode(createdClaim.claimCode);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#e6d5c5] bg-[#faf5f0] px-2.5 py-1 text-[11px] font-semibold text-[#3d2e24] hover:bg-[#f6ece3]"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{copiedCode ? "Đã chép" : "Sao chép"}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleJumpToLookup(createdClaim)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#3d2e24] px-4 py-2.5 text-xs font-semibold text-[#faf5f0] transition hover:bg-[#2a1f18]"
                    >
                      <Search className="h-3.5 w-3.5" />
                      Tra cứu tiến độ ngay
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCreatedClaim(null);
                        setOrderCode("");
                        setPhone("");
                        setProductSku("");
                        setClaimType("return_30d");
                        setSerialNumber("");
                        setReason("");
                        setSubmitError("");
                      }}
                      className="rounded-xl border border-[#e6d5c5] bg-white px-4 py-2.5 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#f6ece3]"
                    >
                      Gửi yêu cầu khác
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleRequestSubmit} className="space-y-4" noValidate>
                  {submitError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="rma-order-code"
                        className="mb-1 block text-xs font-semibold text-[#5c493e]"
                      >
                        Mã đơn hàng <span className="text-[#b86b4b]">*</span>
                      </label>
                      <input
                        id="rma-order-code"
                        type="text"
                        required
                        value={orderCode}
                        onChange={(e) => setOrderCode(e.target.value)}
                        placeholder="VD: NARI-20261201-ABCD"
                        className="w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/50 px-3.5 py-2.5 text-sm text-[#3d2e24] placeholder:text-[#9c877a] focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="rma-phone"
                        className="mb-1 block text-xs font-semibold text-[#5c493e]"
                      >
                        Số điện thoại mua hàng <span className="text-[#b86b4b]">*</span>
                      </label>
                      <input
                        id="rma-phone"
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="10 chữ số bắt đầu bằng 0"
                        className="w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/50 px-3.5 py-2.5 text-sm text-[#3d2e24] placeholder:text-[#9c877a] focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="rma-sku"
                        className="mb-1 block text-xs font-semibold text-[#5c493e]"
                      >
                        Mã sản phẩm (SKU) <span className="text-[#b86b4b]">*</span>
                      </label>
                      <input
                        id="rma-sku"
                        type="text"
                        required
                        value={productSku}
                        onChange={(e) => setProductSku(e.target.value)}
                        placeholder="VD: 422208973"
                        className="w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/50 px-3.5 py-2.5 text-sm text-[#3d2e24] placeholder:text-[#9c877a] focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="rma-claim-type"
                        className="mb-1 block text-xs font-semibold text-[#5c493e]"
                      >
                        Loại yêu cầu <span className="text-[#b86b4b]">*</span>
                      </label>
                      <select
                        id="rma-claim-type"
                        value={claimType}
                        onChange={(e) => setClaimType(e.target.value as WarrantyClaimType)}
                        className="w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/50 px-3.5 py-2.5 text-sm text-[#3d2e24] focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15"
                      >
                        <option value="return_30d">Đổi trả 30 ngày</option>
                        <option value="warranty">Bảo hành chính hãng</option>
                        <option value="exchange">Đổi mới sản phẩm lỗi</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="rma-serial"
                      className="mb-1 block text-xs font-semibold text-[#5c493e]"
                    >
                      Số Serial / Mã lô sản xuất (không bắt buộc)
                    </label>
                    <input
                      id="rma-serial"
                      type="text"
                      maxLength={120}
                      value={serialNumber}
                      onChange={(e) => setSerialNumber(e.target.value)}
                      placeholder="Nhập mã Serial trên thân thiết bị hoặc hộp sản phẩm..."
                      className="w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/50 px-3.5 py-2.5 text-sm text-[#3d2e24] placeholder:text-[#9c877a] focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="rma-reason"
                      className="mb-1 block text-xs font-semibold text-[#5c493e]"
                    >
                      Lý do yêu cầu / Mô tả tình trạng sản phẩm{" "}
                      <span className="text-[#b86b4b]">*</span>
                    </label>
                    <textarea
                      id="rma-reason"
                      rows={4}
                      required
                      minLength={5}
                      maxLength={1000}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Mô tả chi tiết tình trạng lỗi, lý do đổi trả 30 ngày hoặc nhu cầu bảo hành (tối thiểu 5 ký tự)..."
                      className="w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/50 px-3.5 py-2.5 text-sm text-[#3d2e24] placeholder:text-[#9c877a] focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#3d2e24] py-3 text-sm font-bold text-[#faf5f0] shadow-xs transition hover:bg-[#2a1f18] disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Đang xác thực &amp; tạo hồ sơ RMA...</span>
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4" />
                        <span>Gửi yêu cầu Bảo hành / Đổi trả 30 ngày</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Chính sách bảo hành */}
        {activeTab === "policy" && (
          <div className="mb-8 rounded-b-2xl border-x border-b border-[#e6d5c5] bg-white p-6 shadow-2xs sm:p-8">
            <div className="mx-auto max-w-4xl space-y-8">
              <div>
                <h2 className="mb-2 text-xl font-bold text-[#3d2e24]">{policyData.title}</h2>
                <p className="text-sm leading-relaxed text-[#5c493e]">{policyData.policySummary}</p>
              </div>

              <div className="rounded-2xl border border-[#e6d5c5] bg-[#faf5f0] p-5">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#3d2e24]">
                  <CheckCircle2 className="h-4 w-4 text-[#b86b4b]" />
                  Quy Định Chung Về Bảo Hành &amp; Đổi Trả
                </h3>
                <ul className="space-y-2 text-xs text-[#5c493e] sm:text-sm">
                  {policyData.generalTerms.map((term, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="font-bold text-[#b86b4b]">•</span>
                      <span>{term}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-5">
                <h3 className="text-base font-bold text-[#3d2e24]">
                  Thời Gian &amp; Điều Kiện Áp Dụng Từng Nhóm Thiết Bị
                </h3>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                  {policyData.categories.map((cat, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col justify-between rounded-2xl border border-[#e6d5c5] bg-white p-5 shadow-2xs"
                    >
                      <div>
                        <div className="mb-2 inline-block rounded-md bg-[#f6ece3] px-2.5 py-1 text-xs font-bold text-[#3d2e24]">
                          {cat.period}
                        </div>
                        <h4 className="mb-2 text-sm font-bold text-[#3d2e24]">{cat.title}</h4>
                        <div className="mb-3 text-xs text-[#6e5a4f]">
                          <b>Thương hiệu:</b> {cat.brands.join(", ")}
                        </div>

                        <div className="mb-3 space-y-1 text-xs text-[#5c493e]">
                          <b className="block text-[#3d2e24]">Phạm vi bảo hành:</b>
                          {cat.coverage.map((c, cIdx) => (
                            <p key={cIdx}>- {c}</p>
                          ))}
                        </div>
                      </div>

                      <div className="border-t border-[#efe2d4] pt-3 text-[11px] text-[#6e5a4f]">
                        <b className="mb-0.5 block text-[#3d2e24]">Điều kiện hợp lệ:</b>
                        {cat.conditions.map((cd, cdIdx) => (
                          <p key={cdIdx}>• {cd}</p>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#efe2d4] pt-6">
                <h3 className="mb-4 text-base font-bold text-[#3d2e24]">
                  Quy Trình 3 Bước Tiếp Nhận &amp; Xử Lý Bảo Hành
                </h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  {policyData.processSteps.map((step) => (
                    <div
                      key={step.step}
                      className="rounded-2xl border border-[#e6d5c5] bg-[#faf5f0] p-4"
                    >
                      <div className="mb-2 flex h-7 w-7 items-center justify-center rounded-full bg-[#3d2e24] text-xs font-bold text-[#faf5f0]">
                        {step.step}
                      </div>
                      <h4 className="mb-1 text-sm font-bold text-[#3d2e24]">{step.title}</h4>
                      <p className="text-xs leading-relaxed text-[#5c493e]">{step.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Store network locator shortcut */}
        <div className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-[#e6d5c5] bg-white p-6 shadow-2xs sm:flex-row">
          <div>
            <h3 className="mb-1 flex items-center gap-2 text-base font-bold text-[#3d2e24]">
              <Building2 className="h-5 w-5 text-[#b86b4b]" />
              Tiếp Nhận Bảo Hành Tại Toàn Bộ Hệ Thống Cửa Hàng
            </h3>
            <p className="text-xs text-[#6e5a4f]">
              Quý khách có thể mang trực tiếp thiết bị tới bất kỳ cửa hàng nào trong hệ thống chi
              nhánh Nari Home để được nhân viên hỗ trợ tiếp nhận và kiểm tra kỹ thuật.
            </p>
          </div>
          <Link
            href="/he-thong-cua-hang"
            className="shrink-0 rounded-xl bg-[#3d2e24] px-5 py-2.5 text-xs font-bold text-[#faf5f0] transition-colors hover:bg-[#2a1f18]"
          >
            Tìm cửa hàng gần nhất
          </Link>
        </div>
      </main>

      <Footer />
    </div>
  );
}
