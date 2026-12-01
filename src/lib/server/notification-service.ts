import type { CatalogSqlConnection } from "@/lib/server/postgres-catalog-repository";

export type NotificationProvider = "resend" | "brevo";

export type OrderLifecycleEventType =
  | "order_created"
  | "order_confirmed"
  | "order_shipping"
  | "order_delivered"
  | "order_cancelled"
  | "warranty_submitted"
  | "warranty_updated";

export interface OrderLifecycleNotificationEvent {
  type: OrderLifecycleEventType;
  recipientEmail?: string | null;
  recipientName: string;
  orderCode: string;
  claimCode?: string;
  totalAmount?: number;
  statusLabel?: string;
  trackingCode?: string;
  note?: string;
}

export interface NotificationDeliveryResult {
  sent: boolean;
  skipped: boolean;
  provider?: NotificationProvider;
  reason?:
    | "PROVIDER_UNCONFIGURED"
    | "RECIPIENT_EMAIL_MISSING"
    | "PROVIDER_HTTP_ERROR"
    | "PROVIDER_NETWORK_ERROR";
  statusCode?: number;
  messageId?: string;
}

type NotificationEnv = Readonly<Record<string, string | undefined>>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REQUEST_TIMEOUT_MS = 5000;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.max(0, Math.round(amount)))}₫`;
}

function resolveNotificationConfig(env: NotificationEnv): {
  provider: NotificationProvider;
  apiKey: string;
  from: string;
} | null {
  const rawProvider = (env.NARI_EMAIL_PROVIDER || "").trim().toLowerCase();
  const apiKey = (env.NARI_EMAIL_API_KEY || "").trim();
  const from = (env.NARI_EMAIL_FROM || "").trim();

  if ((rawProvider !== "resend" && rawProvider !== "brevo") || !apiKey || !from) {
    return null;
  }

  return {
    provider: rawProvider,
    apiKey,
    from,
  };
}

function buildEmailContent(event: OrderLifecycleNotificationEvent): { subject: string; html: string } {
  const safeName = escapeHtml(event.recipientName.trim() || "Quý khách");
  const safeOrderCode = escapeHtml(event.orderCode.trim());
  const safeClaimCode = event.claimCode ? escapeHtml(event.claimCode.trim()) : "";
  const safeStatus = event.statusLabel ? escapeHtml(event.statusLabel.trim()) : "";
  const safeTracking = event.trackingCode ? escapeHtml(event.trackingCode.trim()) : "";
  const safeNote = event.note ? escapeHtml(event.note.trim()) : "";

  let subject = `[Nari Home] Cập nhật đơn hàng ${event.orderCode}`;
  let headline = `Đơn hàng ${safeOrderCode} đã được cập nhật`;

  switch (event.type) {
    case "order_created":
      subject = `[Nari Home] Xác nhận tiếp nhận đơn hàng ${event.orderCode}`;
      headline = `Cảm ơn bạn đã đặt hàng tại Nari Home (${safeOrderCode})`;
      break;
    case "order_confirmed":
      subject = `[Nari Home] Đơn hàng ${event.orderCode} đã được xác nhận`;
      headline = `Đơn hàng ${safeOrderCode} đang được chuẩn bị`;
      break;
    case "order_shipping":
      subject = `[Nari Home] Đơn hàng ${event.orderCode} đang trên đường giao`;
      headline = `Đơn hàng ${safeOrderCode} đã bàn giao cho đơn vị vận chuyển`;
      break;
    case "order_delivered":
      subject = `[Nari Home] Đơn hàng ${event.orderCode} đã giao thành công`;
      headline = `Đơn hàng ${safeOrderCode} đã hoàn tất giao hàng`;
      break;
    case "order_cancelled":
      subject = `[Nari Home] Thông báo hủy đơn hàng ${event.orderCode}`;
      headline = `Đơn hàng ${safeOrderCode} đã được hủy`;
      break;
    case "warranty_submitted":
      subject = `[Nari Home] Tiếp nhận yêu cầu bảo hành/đổi trả ${event.claimCode || event.orderCode}`;
      headline = `Đã tiếp nhận yêu cầu ${safeClaimCode || safeOrderCode}`;
      break;
    case "warranty_updated":
      subject = `[Nari Home] Cập nhật yêu cầu bảo hành/đổi trả ${event.claimCode || event.orderCode}`;
      headline = `Yêu cầu ${safeClaimCode || safeOrderCode} có cập nhật mới`;
      break;
  }

  const detailRows: string[] = [];
  if (safeStatus) detailRows.push(`<li><strong>Trạng thái:</strong> ${safeStatus}</li>`);
  if (typeof event.totalAmount === "number" && Number.isFinite(event.totalAmount)) {
    detailRows.push(`<li><strong>Giá trị đơn hàng:</strong> ${escapeHtml(formatVnd(event.totalAmount))}</li>`);
  }
  if (safeTracking) detailRows.push(`<li><strong>Mã vận đơn:</strong> ${safeTracking}</li>`);
  if (safeNote) detailRows.push(`<li><strong>Ghi chú:</strong> ${safeNote}</li>`);

  const html = [
    `<div style="font-family:'Be Vietnam Pro',Arial,sans-serif;max-width:600px;margin:0 auto;color:#1e1b18;background:#faf5f0;border:1px solid #e6d5c5;border-radius:12px;padding:24px">`,
    `<div style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#9e7656;font-weight:700;margin-bottom:6px">NARI HOME</div>`,
    `<h2 style="color:#3d2e24;margin:0 0 12px;font-size:20px">${headline}</h2>`,
    `<p style="margin:0 0 12px">Xin chào <strong>${safeName}</strong>,</p>`,
    detailRows.length > 0 ? `<ul style="padding-left:18px;line-height:1.7;background:#ffffff;border:1px solid #efe2d4;border-radius:8px;padding:12px 16px 12px 30px">${detailRows.join("")}</ul>` : "",
    `<p style="font-size:13px;color:#6e5a4f;margin-top:20px;border-top:1px solid #e6d5c5;padding-top:12px">Email tự động từ hệ thống Nari Home (narihome.io.vn). Vui lòng không trả lời trực tiếp email này.</p>`,
    `</div>`,
  ].join("");

  return { subject, html };
}

/** Resolve a customer's email address from `customer_profiles` by `userId` or `orderId` (non-throwing). */
export async function resolveCustomerNotificationEmail(
  db: CatalogSqlConnection,
  lookup: { userId?: string | null; orderId?: string | null },
): Promise<string | null> {
  try {
    if (lookup.userId && lookup.userId.trim()) {
      const res = await db.query(
        `SELECT email FROM nari_identity.customer_profiles WHERE user_id = $1::uuid LIMIT 1`,
        [lookup.userId.trim()],
      );
      const email = typeof res.rows[0]?.email === "string" ? res.rows[0].email.trim() : "";
      return EMAIL_PATTERN.test(email) ? email : null;
    }
    if (lookup.orderId && lookup.orderId.trim()) {
      const res = await db.query(
        `SELECT cp.email
         FROM nari_orders.orders o
         JOIN nari_identity.customer_profiles cp ON cp.user_id = o.user_id
         WHERE o.id = $1
         LIMIT 1`,
        [lookup.orderId.trim()],
      );
      const email = typeof res.rows[0]?.email === "string" ? res.rows[0].email.trim() : "";
      return EMAIL_PATTERN.test(email) ? email : null;
    }
  } catch {
    // Non-blocking lookup: absence of email or table must never break order/RMA mutations.
  }
  return null;
}

/**
 * Fail-closed email notification adapter for order and RMA lifecycle events.
 * Never throws and never claims delivery when email provider credentials are absent.
 */
export async function sendOrderLifecycleNotification(
  event: OrderLifecycleNotificationEvent,
  options?: { env?: NotificationEnv; fetchImpl?: typeof fetch },
): Promise<NotificationDeliveryResult> {
  const env = options?.env ?? process.env;
  const config = resolveNotificationConfig(env);
  if (!config) {
    return {
      sent: false,
      skipped: true,
      reason: "PROVIDER_UNCONFIGURED",
    };
  }

  const recipientEmail = (event.recipientEmail || "").trim().toLowerCase();
  if (!recipientEmail || recipientEmail.length > 254 || !EMAIL_PATTERN.test(recipientEmail)) {
    return {
      sent: false,
      skipped: true,
      provider: config.provider,
      reason: "RECIPIENT_EMAIL_MISSING",
    };
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return {
      sent: false,
      skipped: false,
      provider: config.provider,
      reason: "PROVIDER_NETWORK_ERROR",
    };
  }

  const { subject, html } = buildEmailContent(event);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    let response: Response;
    if (config.provider === "resend") {
      response = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          from: config.from,
          to: [recipientEmail],
          subject,
          html,
        }),
        signal: controller.signal,
      });
    } else {
      response = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-key": config.apiKey,
        },
        body: JSON.stringify({
          sender: { email: config.from, name: "Nari Home" },
          to: [{ email: recipientEmail, name: event.recipientName.trim() || "Khách hàng" }],
          subject,
          htmlContent: html,
        }),
        signal: controller.signal,
      });
    }

    if (!response.ok) {
      return {
        sent: false,
        skipped: false,
        provider: config.provider,
        reason: "PROVIDER_HTTP_ERROR",
        statusCode: response.status,
      };
    }

    let messageId: string | undefined;
    try {
      const payload = (await response.json()) as Record<string, unknown>;
      if (typeof payload.id === "string") messageId = payload.id;
      else if (typeof payload.messageId === "string") messageId = payload.messageId;
    } catch {
      // Upstream returned 2xx with empty/non-JSON body.
    }

    return {
      sent: true,
      skipped: false,
      provider: config.provider,
      statusCode: response.status,
      messageId,
    };
  } catch {
    return {
      sent: false,
      skipped: false,
      provider: config.provider,
      reason: "PROVIDER_NETWORK_ERROR",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
