"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Loader2,
  MessageSquarePlus,
  PackageCheck,
  Printer,
  RefreshCw,
  Search,
  Truck,
  Users,
  Warehouse,
  XCircle,
} from "lucide-react";
import type {
  ErpOrderRecord,
  ErpOrderStatus,
  InventoryAuditLog,
  InventoryRecord,
  StaffRecord,
  UserRecord,
} from "@/lib/erp-types";
import type { StaffWorkspace } from "@/lib/staff-workspaces";
import { EmptyStateCard, SectionCard, StatusBadge } from "@/components/sites/nari/portal/portal-ui";
import { AdminReviewsPanel } from "@/components/sites/nari/admin-reviews-panel";

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatMoney(value: number): string {
  return `${Math.round(value).toLocaleString("vi-VN")} ₫`;
}

export function printPackingSlip(order: ErpOrderRecord): void {
  if (typeof window === "undefined") return;
  const win = window.open("", "_blank", "width=760,height=900");
  if (!win) return;
  const itemRows = order.items
    .map(
      (item, idx) => `
      <tr>
        <td style="padding:8px;border:1px solid #ddd;text-align:center;">${idx + 1}</td>
        <td style="padding:8px;border:1px solid #ddd;">${escapeHtml(item.sku)}</td>
        <td style="padding:8px;border:1px solid #ddd;">${escapeHtml(item.name)}</td>
        <td style="padding:8px;border:1px solid #ddd;text-align:center;">${item.quantity}</td>
        <td style="padding:8px;border:1px solid #ddd;text-align:right;">${formatMoney(item.price * item.quantity)}</td>
      </tr>`,
    )
    .join("");

  win.document.write(`<!doctype html>
  <html lang="vi">
  <head>
    <meta charset="utf-8" />
    <title>Phiếu giao hàng ${escapeHtml(order.orderCode)}</title>
    <style>
      body { font-family: Arial, sans-serif; color: #1e1b18; margin: 24px; }
      h1 { margin: 0 0 4px; font-size: 20px; }
      table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
      .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 14px; font-size: 13px; border: 1px solid #e6d5c5; padding: 12px; border-radius: 8px; }
      .totals { margin-top: 14px; text-align: right; font-size: 14px; }
      @media print { button { display: none; } }
    </style>
  </head>
  <body>
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #3d2e24;padding-bottom:10px;">
      <div>
        <h1>NARI HOME — PHIẾU ĐÓNG GÓI &amp; GIAO HÀNG</h1>
        <div style="font-size:12px;color:#6e5a4f;">Chi nhánh xuất: ${escapeHtml(order.branchName)} · Hotline: 1800 6324</div>
      </div>
      <div style="text-align:right;">
        <div style="font-weight:bold;font-size:16px;">${escapeHtml(order.orderCode)}</div>
        <div style="font-size:12px;">${escapeHtml(order.deliveryType)}</div>
      </div>
    </div>
    <div class="meta">
      <div>
        <strong>Người nhận:</strong> ${escapeHtml(order.customerName)}<br/>
        <strong>SĐT:</strong> ${escapeHtml(order.customerPhone)}<br/>
        <strong>Địa chỉ:</strong> ${escapeHtml(order.shippingAddress)}
      </div>
      <div>
        <strong>Thanh toán:</strong> ${escapeHtml(order.paymentMethod.toUpperCase())} (${order.paymentStatus === "paid" ? "ĐÃ THANH TOÁN" : "THU HỘ / CHƯA THU"})<br/>
        <strong>Trạng thái:</strong> ${escapeHtml(order.statusLabel)}<br/>
        ${order.trackingCode ? `<strong>Vận đơn:</strong> ${escapeHtml([order.shippingCarrier, order.trackingCode].filter(Boolean).join(" - "))}<br/>` : ""}
        ${order.notes ? `<strong>Ghi chú:</strong> ${escapeHtml(order.notes)}` : ""}
      </div>
    </div>
    <table>
      <thead>
        <tr style="background:#f6ece3;">
          <th style="padding:8px;border:1px solid #ddd;">#</th>
          <th style="padding:8px;border:1px solid #ddd;">SKU</th>
          <th style="padding:8px;border:1px solid #ddd;">Sản phẩm</th>
          <th style="padding:8px;border:1px solid #ddd;">SL</th>
          <th style="padding:8px;border:1px solid #ddd;">Thành tiền</th>
        </tr>
      </thead>
      <tbody>${itemRows}</tbody>
    </table>
    <div class="totals">
      <div>Tạm tính: ${formatMoney(order.subtotal)}</div>
      <div>Phí vận chuyển: ${formatMoney(order.shippingFee)}</div>
      ${order.discountAmount ? `<div>Giảm giá: -${formatMoney(order.discountAmount)}</div>` : ""}
      <div style="font-size:17px;font-weight:bold;margin-top:6px;">
        Tổng thanh toán: ${formatMoney(order.total)} ${order.paymentStatus === "paid" ? "(Đã thanh toán 0 ₫)" : "(Thu hộ COD)"}
      </div>
    </div>
    <div style="margin-top:24px;text-align:right;">
      <button onclick="window.print()" style="padding:8px 16px;background:#3d2e24;color:#fff;border:none;border-radius:6px;cursor:pointer;">In phiếu</button>
    </div>
  </body>
  </html>`);
  win.document.close();
}

const ORDER_STATUS_TONES: Record<ErpOrderStatus, "neutral" | "accent" | "success" | "warning" | "danger"> = {
  pending: "warning",
  confirmed: "accent",
  packing: "accent",
  shipping: "accent",
  delivered: "success",
  cancelled: "danger",
  returned: "danger",
};

interface CheckedJsonResult<T> {
  ok: boolean;
  status: number;
  data: Partial<T> & { ok?: boolean; error?: string };
  error?: string;
}

async function fetchJsonChecked<T extends Record<string, unknown>>(
  url: string,
): Promise<CheckedJsonResult<T>> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json().catch(() => ({}))) as Partial<T> & {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || data.ok === false) {
    const fallback =
      res.status === 401 || res.status === 403
        ? "Phiên đăng nhập hết hạn hoặc bạn không có quyền truy cập dữ liệu này."
        : res.status === 503
          ? "Dịch vụ hệ thống tạm thời gián đoạn. Vui lòng thử lại sau."
          : "Không thể tải dữ liệu nghiệp vụ cho phân hệ này.";
    return {
      ok: false,
      status: res.status,
      data,
      error: typeof data.error === "string" && data.error.trim() ? data.error : fallback,
    };
  }
  return { ok: true, status: res.status, data };
}

export function StaffWorkspaceConsole({
  workspace,
  userBranchId,
}: {
  workspace: StaffWorkspace;
  userBranchId?: string;
}) {
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");

  const [orders, setOrders] = useState<ErpOrderRecord[]>([]);
  const [inventory, setInventory] = useState<InventoryRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<InventoryAuditLog[]>([]);
  const [staff, setStaff] = useState<StaffRecord[]>([]);
  const [customers, setCustomers] = useState<UserRecord[]>([]);

  const [activeSubTab, setActiveSubTab] = useState<"primary" | "secondary" | "tertiary">("primary");
  const [selectedBranchId, setSelectedBranchId] = useState<string>(userBranchId || "");
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(null);
  const [noteDraftByOrder, setNoteDraftByOrder] = useState<Record<string, string>>({});
  const [paymentRefByOrder, setPaymentRefByOrder] = useState<Record<string, string>>({});
  const [stockDeltaBySku, setStockDeltaBySku] = useState<Record<string, string>>({});
  const [stockReasonBySku, setStockReasonBySku] = useState<Record<string, string>>({});

  const fetchWorkspacePayload = useCallback(async () => {
    const errors: string[] = [];
    const collectError = (result: { ok: boolean; error?: string }) => {
      if (!result.ok && result.error && !errors.includes(result.error)) {
        errors.push(result.error);
      }
    };

    if (workspace.slug === "kho") {
      const [ordRes, invRes] = await Promise.all([
        fetchJsonChecked<{ orders: ErpOrderRecord[] }>("/api/admin/orders"),
        fetchJsonChecked<{ inventory: InventoryRecord[]; auditLogs: InventoryAuditLog[] }>(
          "/api/admin/inventory?includeLogs=true",
        ),
      ]);
      collectError(ordRes);
      collectError(invRes);
      return {
        orders: ordRes.ok && Array.isArray(ordRes.data.orders) ? ordRes.data.orders : null,
        inventory: invRes.ok && Array.isArray(invRes.data.inventory) ? invRes.data.inventory : null,
        auditLogs: invRes.ok && Array.isArray(invRes.data.auditLogs) ? invRes.data.auditLogs : null,
        staff: null,
        customers: null,
        errorMessage: errors.join(" "),
      };
    }
    if (workspace.slug === "cua-hang") {
      const [ordRes, invRes, staffRes] = await Promise.all([
        fetchJsonChecked<{ orders: ErpOrderRecord[] }>("/api/admin/orders"),
        fetchJsonChecked<{ inventory: InventoryRecord[] }>("/api/admin/inventory"),
        fetchJsonChecked<{ staff: StaffRecord[] }>("/api/admin/staff"),
      ]);
      collectError(ordRes);
      collectError(invRes);
      collectError(staffRes);
      return {
        orders: ordRes.ok && Array.isArray(ordRes.data.orders) ? ordRes.data.orders : null,
        inventory: invRes.ok && Array.isArray(invRes.data.inventory) ? invRes.data.inventory : null,
        auditLogs: null,
        staff: staffRes.ok && Array.isArray(staffRes.data.staff) ? staffRes.data.staff : null,
        customers: null,
        errorMessage: errors.join(" "),
      };
    }
    const [ordRes, userRes] = await Promise.all([
      fetchJsonChecked<{ orders: ErpOrderRecord[] }>("/api/admin/orders"),
      fetchJsonChecked<{ users: UserRecord[] }>("/api/admin/users"),
    ]);
    collectError(ordRes);
    collectError(userRes);
    return {
      orders: ordRes.ok && Array.isArray(ordRes.data.orders) ? ordRes.data.orders : null,
      inventory: null,
      auditLogs: null,
      staff: null,
      customers: userRes.ok && Array.isArray(userRes.data.users) ? userRes.data.users : null,
      errorMessage: errors.join(" "),
    };
  }, [workspace.slug]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const payload = await fetchWorkspacePayload();
      if (payload.orders) setOrders(payload.orders);
      if (payload.inventory) setInventory(payload.inventory);
      if (payload.auditLogs) setAuditLogs(payload.auditLogs);
      if (payload.staff) setStaff(payload.staff);
      if (payload.customers) setCustomers(payload.customers);
      setError(payload.errorMessage);
    } catch {
      setError("Không thể tải dữ liệu nghiệp vụ cho phân hệ này.");
    } finally {
      setLoading(false);
    }
  }, [fetchWorkspacePayload]);

  useEffect(() => {
    let active = true;
    fetchWorkspacePayload()
      .then((payload) => {
        if (!active) return;
        if (payload.orders) setOrders(payload.orders);
        if (payload.inventory) setInventory(payload.inventory);
        if (payload.auditLogs) setAuditLogs(payload.auditLogs);
        if (payload.staff) setStaff(payload.staff);
        if (payload.customers) setCustomers(payload.customers);
        setError(payload.errorMessage);
      })
      .catch(() => {
        if (active) setError("Không thể tải dữ liệu nghiệp vụ cho phân hệ này.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchWorkspacePayload]);

  const mutateOrder = async (
    order: ErpOrderRecord,
    payload: Record<string, unknown>,
  ) => {
    setBusyId(order.id);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          expectedVersion: order.version,
          ...payload,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Không thể cập nhật đơn hàng.");
        return;
      }
      if (data.order) {
        setOrders((prev) => prev.map((item) => (item.id === order.id ? data.order : item)));
      }
      setNotice(data.message || "Cập nhật đơn hàng thành công.");
      setNoteDraftByOrder((prev) => ({ ...prev, [order.id]: "" }));
      setPaymentRefByOrder((prev) => ({ ...prev, [order.id]: "" }));
    } catch {
      setError("Lỗi kết nối khi cập nhật đơn hàng.");
    } finally {
      setBusyId(null);
    }
  };

  const branchOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of inventory) {
      for (const bs of item.branchStock) {
        if (bs.branchId && !map.has(bs.branchId)) {
          map.set(bs.branchId, bs.branchName || bs.branchCode || bs.branchId);
        }
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [inventory]);

  const effectiveBranchId = userBranchId || selectedBranchId || branchOptions[0]?.id || "";

  const adjustStock = async (item: InventoryRecord) => {
    const rawDelta = Number(stockDeltaBySku[item.sku] ?? "");
    const branchId = effectiveBranchId || item.branchStock[0]?.branchId || "";
    if (!Number.isInteger(rawDelta) || rawDelta === 0) {
      setError("Vui lòng nhập số lượng điều chỉnh nguyên khác 0 (ví dụ +10 hoặc -2).");
      return;
    }
    if (!branchId) {
      setError("Không xác định được chi nhánh thao tác tồn kho.");
      return;
    }
    setBusyId(item.sku);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sku: item.sku,
          branchId,
          delta: rawDelta,
          reason: stockReasonBySku[item.sku]?.trim() || "Điều chỉnh nhanh tại Cổng Kho",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Không thể điều chỉnh tồn kho.");
        return;
      }
      if (data.updatedItem) {
        setInventory((prev) => prev.map((row) => (row.sku === item.sku ? data.updatedItem : row)));
      }
      if (data.auditLog) {
        setAuditLogs((prev) => [data.auditLog, ...prev]);
      }
      setStockDeltaBySku((prev) => ({ ...prev, [item.sku]: "" }));
      setStockReasonBySku((prev) => ({ ...prev, [item.sku]: "" }));
      setNotice(data.message || `Đã cập nhật tồn kho SKU ${item.sku}`);
    } catch {
      setError("Lỗi kết nối khi điều chỉnh tồn kho.");
    } finally {
      setBusyId(null);
    }
  };

  const workspaceOrders = useMemo(() => {
    if (workspace.slug === "kho") {
      return orders.filter((o) => ["confirmed", "packing", "shipping"].includes(o.status));
    }
    return orders;
  }, [orders, workspace.slug]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return workspaceOrders;
    return workspaceOrders.filter(
      (o) =>
        o.orderCode.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.includes(q),
    );
  }, [workspaceOrders, search]);

  const filteredInventory = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return inventory;
    return inventory.filter(
      (item) =>
        item.sku.toLowerCase().includes(q) ||
        item.productName.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q),
    );
  }, [inventory, search]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.email.toLowerCase().includes(q),
    );
  }, [customers, search]);

  const filteredAuditLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (log) =>
        log.sku.toLowerCase().includes(q) ||
        (log.productName || "").toLowerCase().includes(q) ||
        log.reason.toLowerCase().includes(q) ||
        log.staffCode.toLowerCase().includes(q) ||
        log.branchName.toLowerCase().includes(q),
    );
  }, [auditLogs, search]);

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter(
      (member) =>
        member.fullName.toLowerCase().includes(q) ||
        member.employeeCode.toLowerCase().includes(q) ||
        member.email.toLowerCase().includes(q) ||
        member.phone.includes(q) ||
        member.roleLabel.toLowerCase().includes(q) ||
        member.branchName.toLowerCase().includes(q),
    );
  }, [staff, search]);

  const tabs =
    workspace.slug === "kho"
      ? [
          { id: "primary" as const, label: `Cần soạn & giao (${workspaceOrders.length})`, icon: Truck },
          { id: "secondary" as const, label: `Tồn kho chi nhánh (${inventory.length})`, icon: Warehouse },
          { id: "tertiary" as const, label: `Nhật ký xuất nhập (${auditLogs.length})`, icon: ClipboardList },
        ]
      : workspace.slug === "cua-hang"
        ? [
            { id: "primary" as const, label: `Đơn hàng chi nhánh (${orders.length})`, icon: PackageCheck },
            { id: "secondary" as const, label: `Tồn kho (${inventory.length})`, icon: Warehouse },
            { id: "tertiary" as const, label: `Nhân sự cửa hàng (${staff.length})`, icon: Users },
          ]
        : [
            { id: "primary" as const, label: `Tra cứu & hỗ trợ đơn (${orders.length})`, icon: ClipboardList },
            { id: "secondary" as const, label: `Hồ sơ khách hàng (${customers.length})`, icon: Users },
            { id: "tertiary" as const, label: "Đánh giá & Hỏi đáp", icon: MessageSquarePlus },
          ];

  const hideParentSearch = workspace.slug === "cskh" && activeSubTab === "tertiary";

  return (
    <SectionCard
      title={`Bảng điều hành — ${workspace.title}`}
      description="Kết nối trực tiếp hệ thống theo đúng vai trò và phạm vi chi nhánh được máy chủ xác minh."
      className="mt-6"
      actions={
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-white px-3 py-1.5 text-xs font-medium text-[#3d2e24] transition hover:border-[#b86b4b]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Làm mới</span>
        </button>
      }
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-[#3d2e24] text-[#faf5f0]"
                    : "border border-[#e6d5c5] bg-[#faf5f0]/60 text-[#3d2e24] hover:border-[#b86b4b]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {!hideParentSearch && (
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9c877a]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã đơn, SĐT, SKU, khách hàng..."
              className="w-full rounded-xl border border-[#e6d5c5] bg-white py-2 pl-8 pr-3 text-xs text-[#1e1b18] focus:border-[#b86b4b] focus:outline-none"
            />
          </div>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-700">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#6e5a4f]">
          <Loader2 className="h-4 w-4 animate-spin text-[#b86b4b]" />
          <span>Đang tải dữ liệu nghiệp vụ...</span>
        </div>
      ) : activeSubTab === "primary" ? (
        filteredOrders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#e6d5c5] bg-[#faf5f0]/50 py-10 text-center text-xs text-[#6e5a4f]">
            Chưa có đơn hàng nào khớp bộ lọc trong phạm vi phân hệ này.
          </p>
        ) : (
          <div className="space-y-3">
            {filteredOrders.map((order) => {
              const isBusy = busyId === order.id;
              return (
                <div
                  key={order.id}
                  className="rounded-2xl border border-[#e6d5c5] bg-[#faf5f0]/40 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#3d2e24]">
                          {order.orderCode}
                        </span>
                        <StatusBadge tone={ORDER_STATUS_TONES[order.status]}>
                          {order.statusLabel}
                        </StatusBadge>
                        <StatusBadge tone={order.paymentStatus === "paid" ? "success" : "neutral"}>
                          {order.paymentStatus === "paid" ? "Đã thanh toán" : "Chưa thanh toán"}
                        </StatusBadge>
                      </div>
                      <p className="mt-1 text-xs text-[#5c493e]">
                        {order.customerName} · {order.customerPhone} · {order.branchName} ·{" "}
                        <strong>{formatMoney(order.total)}</strong> ({order.deliveryType})
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#7c685c]">{order.shippingAddress}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => printPackingSlip(order)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#e6d5c5] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#3d2e24] hover:border-[#b86b4b]"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>In phiếu</span>
                      </button>

                      {workspace.slug === "kho" && order.status === "confirmed" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void mutateOrder(order, {
                              status: "packing",
                              note: "Kho tiếp nhận soạn & đóng gói",
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-[#3d2e24] px-3 py-1.5 text-[11px] font-semibold text-[#faf5f0] hover:bg-[#523e31] disabled:opacity-50"
                        >
                          <PackageCheck className="h-3.5 w-3.5" />
                          <span>Đóng gói</span>
                        </button>
                      )}

                      {workspace.slug === "kho" && order.status === "packing" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void mutateOrder(order, {
                              status: "shipping",
                              note: "Kho bàn giao đơn vị giao vận",
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-[#b86b4b] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#9f583b] disabled:opacity-50"
                        >
                          <Truck className="h-3.5 w-3.5" />
                          <span>Giao vận</span>
                        </button>
                      )}

                      {workspace.slug === "cua-hang" && order.status === "pending" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void mutateOrder(order, {
                              status: "confirmed",
                              note: "Quản lý cửa hàng xác nhận đơn",
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-[#3d2e24] px-3 py-1.5 text-[11px] font-semibold text-[#faf5f0] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Xác nhận</span>
                        </button>
                      )}

                      {workspace.slug === "cua-hang" && order.status === "shipping" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void mutateOrder(order, {
                              status: "delivered",
                              note: "Xác nhận giao thành công tại cửa hàng",
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Hoàn tất</span>
                        </button>
                      )}

                      {(workspace.slug === "cskh" || workspace.slug === "cua-hang") &&
                        order.status === "pending" &&
                        (confirmCancelOrderId === order.id ? (
                          <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px]">
                            <span className="font-medium text-rose-800">
                              Xác nhận hủy {order.orderCode}?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setConfirmCancelOrderId(null);
                                void mutateOrder(order, {
                                  status: "cancelled",
                                  note:
                                    noteDraftByOrder[order.id]?.trim() ||
                                    "Hủy đơn theo yêu cầu khách hàng",
                                });
                              }}
                              className="rounded-md bg-rose-700 px-2 py-0.5 font-semibold text-white transition hover:bg-rose-800 disabled:opacity-50"
                            >
                              Xác nhận hủy
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmCancelOrderId(null)}
                              className="rounded-md border border-rose-200 bg-white px-2 py-0.5 font-medium text-[#5c493e] transition hover:bg-[#faf5f0]"
                            >
                              Giữ lại
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmCancelOrderId(order.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Hủy đơn</span>
                          </button>
                        ))}
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] text-[#5c493e]">
                    {order.items.map((item) => (
                      <span
                        key={`${order.id}-${item.sku}`}
                        className="rounded-lg border border-[#e6d5c5] bg-white px-2 py-0.5"
                      >
                        {item.sku} × {item.quantity} ({item.name})
                      </span>
                    ))}
                  </div>

                  {workspace.slug === "cua-hang" &&
                    order.paymentStatus === "unpaid" &&
                    order.status !== "cancelled" &&
                    order.status !== "returned" && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#efe2d4] pt-2.5">
                        <input
                          type="text"
                          value={paymentRefByOrder[order.id] ?? ""}
                          onChange={(e) =>
                            setPaymentRefByOrder((prev) => ({ ...prev, [order.id]: e.target.value }))
                          }
                          placeholder="Mã GD ngân hàng / biên nhận thu tiền..."
                          className="min-w-[200px] flex-1 rounded-lg border border-[#e6d5c5] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void mutateOrder(order, {
                              action: "confirm_payment",
                              paymentReference: paymentRefByOrder[order.id]?.trim() || "",
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          <span>Xác nhận đã thu tiền</span>
                        </button>
                      </div>
                    )}

                  {workspace.slug === "cskh" && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#efe2d4] pt-2.5">
                      <input
                        type="text"
                        value={noteDraftByOrder[order.id] ?? ""}
                        onChange={(e) =>
                          setNoteDraftByOrder((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                        placeholder="Ghi chú hỗ trợ CSKH (lưu vào lịch sử đơn hàng)..."
                        className="min-w-[200px] flex-1 rounded-lg border border-[#e6d5c5] bg-white px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={isBusy || !(noteDraftByOrder[order.id]?.trim())}
                        onClick={() =>
                          void mutateOrder(order, {
                            action: "add_note",
                            note: noteDraftByOrder[order.id]?.trim(),
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#3d2e24] px-3 py-1.5 text-[11px] font-semibold text-[#faf5f0] disabled:opacity-50"
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5" />
                        <span>Lưu ghi chú</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : activeSubTab === "secondary" && workspace.slug !== "cskh" ? (
        <div className="space-y-3">
          {workspace.slug === "kho" && !userBranchId && branchOptions.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/70 px-3.5 py-2.5 text-xs">
              <label
                htmlFor="kho-admin-branch-select"
                className="flex items-center gap-1.5 font-semibold text-[#3d2e24]"
              >
                <Warehouse className="h-3.5 w-3.5 text-[#b86b4b]" />
                <span>Chi nhánh điều chỉnh tồn kho (Quản trị viên):</span>
              </label>
              <select
                id="kho-admin-branch-select"
                value={effectiveBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="rounded-xl border border-[#d8b89c] bg-white px-3 py-1.5 text-xs font-medium text-[#3d2e24] focus:border-[#b86b4b] focus:outline-none"
              >
                {branchOptions.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {filteredInventory.length === 0 ? (
            <EmptyStateCard
              icon={<Warehouse className="h-5 w-5" />}
              title={
                inventory.length === 0
                  ? "Chưa có dữ liệu tồn kho"
                  : "Không tìm thấy sản phẩm tồn kho khớp bộ lọc"
              }
              description={
                inventory.length === 0
                  ? "Danh sách tồn kho theo chi nhánh hiện đang trống."
                  : "Thử điều chỉnh từ khóa SKU, tên sản phẩm hoặc thương hiệu."
              }
              action={
                search.trim() ? (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="rounded-xl border border-[#e6d5c5] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0]"
                  >
                    Xóa từ khóa
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e6d5c5] text-[11px] uppercase text-[#7c685c]">
                    <th className="py-2 pr-3">SKU</th>
                    <th className="py-2 pr-3">Sản phẩm</th>
                    <th className="py-2 pr-3 text-right">Tổng</th>
                    <th className="py-2 pr-3 text-right">Đang giữ</th>
                    <th className="py-2 pr-3 text-right">Khả dụng</th>
                    {workspace.slug === "kho" && <th className="py-2">Điều chỉnh nhanh</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efe2d4]">
                  {filteredInventory.map((item) => (
                    <tr key={item.sku}>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#3d2e24]">{item.sku}</td>
                      <td className="py-2.5 pr-3">{item.productName}</td>
                      <td className="py-2.5 pr-3 text-right">{item.totalStock}</td>
                      <td className="py-2.5 pr-3 text-right text-amber-700">{item.reservedStock}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold">{item.availableStock}</td>
                      {workspace.slug === "kho" && (
                        <td className="py-2.5">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              value={stockDeltaBySku[item.sku] ?? ""}
                              onChange={(e) =>
                                setStockDeltaBySku((prev) => ({ ...prev, [item.sku]: e.target.value }))
                              }
                              placeholder="+10 / -2"
                              className="w-20 rounded-lg border border-[#e6d5c5] bg-white px-2 py-1 text-xs"
                            />
                            <input
                              type="text"
                              value={stockReasonBySku[item.sku] ?? ""}
                              onChange={(e) =>
                                setStockReasonBySku((prev) => ({ ...prev, [item.sku]: e.target.value }))
                              }
                              placeholder="Lý do..."
                              className="w-32 rounded-lg border border-[#e6d5c5] bg-white px-2 py-1 text-xs"
                            />
                            <button
                              type="button"
                              disabled={busyId === item.sku}
                              onClick={() => void adjustStock(item)}
                              className="rounded-lg bg-[#3d2e24] px-2.5 py-1 text-[11px] font-semibold text-[#faf5f0] disabled:opacity-50"
                            >
                              Lưu
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeSubTab === "secondary" && workspace.slug === "cskh" ? (
        filteredCustomers.length === 0 ? (
          <EmptyStateCard
            icon={<Users className="h-5 w-5" />}
            title={
              customers.length === 0
                ? "Chưa có hồ sơ khách hàng"
                : "Không tìm thấy khách hàng khớp bộ lọc"
            }
            description={
              customers.length === 0
                ? "Hồ sơ khách hàng sẽ hiển thị tại đây khi hệ thống có tài khoản khách hàng."
                : "Thử tìm lại theo họ tên, số điện thoại hoặc email."
            }
            action={
              search.trim() ? (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="rounded-xl border border-[#e6d5c5] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0]"
                >
                  Xóa từ khóa
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#e6d5c5] text-[11px] uppercase text-[#7c685c]">
                  <th className="py-2 pr-3">Khách hàng</th>
                  <th className="py-2 pr-3">SĐT / Email</th>
                  <th className="py-2 pr-3">Hạng</th>
                  <th className="py-2 pr-3 text-right">Điểm</th>
                  <th className="py-2 text-right">Đơn / Tổng chi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efe2d4]">
                {filteredCustomers.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 pr-3 font-semibold text-[#3d2e24]">{c.fullName}</td>
                    <td className="py-2.5 pr-3">
                      <div>{c.phone || "—"}</div>
                      <div className="text-[11px] text-[#7c685c]">{c.email}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge tone="accent">{c.tier}</StatusBadge>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold">{c.loyaltyPoints}</td>
                    <td className="py-2.5 text-right">
                      {c.ordersCount} đơn · {formatMoney(c.totalSpent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : activeSubTab === "tertiary" && workspace.slug === "cskh" ? (
        <AdminReviewsPanel embedded />
      ) : workspace.slug === "kho" ? (
        filteredAuditLogs.length === 0 ? (
          <EmptyStateCard
            icon={<ClipboardList className="h-5 w-5" />}
            title={
              auditLogs.length === 0
                ? "Chưa có nhật ký xuất nhập kho"
                : "Không tìm thấy nhật ký khớp bộ lọc"
            }
            description={
              auditLogs.length === 0
                ? "Mọi điều chỉnh tồn kho sẽ được ghi nhận tự động tại đây."
                : "Thử tìm theo SKU, lý do điều chỉnh, mã nhân viên hoặc chi nhánh."
            }
            action={
              search.trim() ? (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="rounded-xl border border-[#e6d5c5] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0]"
                >
                  Xóa từ khóa
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-2">
            {filteredAuditLogs.slice(0, 30).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#efe2d4] bg-[#faf5f0]/40 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-[#3d2e24]">{log.sku}</span>{" "}
                  <span className={log.delta > 0 ? "font-bold text-emerald-700" : "font-bold text-rose-700"}>
                    {log.delta > 0 ? `+${log.delta}` : log.delta}
                  </span>{" "}
                  <span className="text-[#6e5a4f]">
                    ({log.previousStock} → {log.newStock}) · {log.reason}
                  </span>
                </div>
                <div className="text-[11px] text-[#7c685c]">
                  {log.staffCode} · {log.branchName}
                </div>
              </div>
            ))}
          </div>
        )
      ) : filteredStaff.length === 0 ? (
        <EmptyStateCard
          icon={<Users className="h-5 w-5" />}
          title={
            staff.length === 0
              ? "Chưa có nhân sự trong phạm vi cửa hàng"
              : "Không tìm thấy nhân sự khớp bộ lọc"
          }
          description={
            staff.length === 0
              ? "Danh sách nhân sự chi nhánh hiện chưa có hồ sơ nào."
              : "Thử tìm lại theo họ tên, vai trò, email, số điện thoại hoặc chi nhánh."
          }
          action={
            search.trim() ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="rounded-xl border border-[#e6d5c5] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0]"
              >
                Xóa từ khóa
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {filteredStaff.map((member) => (
            <div
              key={member.id}
              className="rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/40 p-3.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[#3d2e24]">{member.fullName}</strong>
                <StatusBadge tone={member.status === "active" ? "success" : "danger"}>
                  {member.status === "active" ? "Đang làm việc" : "Đã khóa"}
                </StatusBadge>
              </div>
              <p className="mt-1 text-[#6e5a4f]">
                {member.roleLabel} · {member.branchName}
              </p>
              <p className="mt-0.5 text-[11px] text-[#7c685c]">
                {member.email} · {member.phone}
              </p>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}
