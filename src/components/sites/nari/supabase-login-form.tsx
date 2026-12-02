"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { createBrowserClient } from "@supabase/ssr";
import {
  AlertCircle,
  ArrowRight,
  BriefcaseBusiness,
  CheckCircle2,
  Eye,
  EyeOff,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Package,
  UserRound,
} from "lucide-react";
import { AUTH_CHANGE_EVENT, clearAuthSession } from "@/lib/auth";
import {
  CLOSED_SESSION_CAPABILITIES,
  fetchSessionCapabilities,
  getCachedSessionCapabilities,
  invalidateSessionCapabilitiesCache,
  subscribeSessionCapabilities,
  type SessionCapabilities,
} from "@/lib/session-capabilities";

const GOOGLE_OAUTH_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED === "true";

function getServerSessionCapabilities(): SessionCapabilities {
  return CLOSED_SESSION_CAPABILITIES;
}

export function SupabaseLoginForm({ redirectTo = "" }: { redirectTo?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"status" | "error">("status");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const cachedCapabilities = useSyncExternalStore(
    subscribeSessionCapabilities,
    getCachedSessionCapabilities,
    getServerSessionCapabilities,
  );
  const [localSession, setLocalSession] = useState<SessionCapabilities | null>(null);
  const effectiveCapabilities = localSession ?? cachedCapabilities;
  const authenticated = effectiveCapabilities.authenticated;
  const catalogAccess = effectiveCapabilities.catalogAccess;
  const staffPortalAccess = effectiveCapabilities.staffPortalAccess;

  useEffect(() => {
    void fetchSessionCapabilities();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setMessageTone("status");
    setLocalSession(null);
    try {
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "Đăng nhập chưa khả dụng.");
      }
      clearAuthSession();
      const hasCatalog = data.catalogAccess === true;
      const hasStaff = data.staffPortalAccess === true;
      invalidateSessionCapabilitiesCache();
      window.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
      void fetchSessionCapabilities(true).then(() => {
        setLocalSession(null);
      });
      setPassword("");
      setLocalSession({
        authenticated: true,
        catalogAccess: hasCatalog,
        staffPortalAccess: hasStaff,
        email: email.trim().toLowerCase() || undefined,
      });

      if (redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")) {
        router.push(redirectTo);
        router.refresh();
        return;
      }

      setMessageTone("status");
      setMessage(
        hasCatalog || hasStaff
          ? "Đã xác thực tài khoản. Bạn có thể mở cổng khách hàng hoặc màn hình quản trị bên dưới."
          : "Đăng nhập thành công! Mở Cổng Khách Hàng để xem tài khoản và đơn hàng của bạn.",
      );
    } catch (error) {
      setMessageTone("error");
      setMessage(error instanceof Error ? error.message : "Không thể kết nối.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleLogin() {
    if (busy || googleBusy) return;
    setMessage("");
    setMessageTone("status");

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
    if (!supabaseUrl || !supabaseKey) {
      setMessageTone("error");
      setMessage(
        "Đăng nhập bằng Google hiện chưa được cấu hình trên môi trường này. Vui lòng đăng nhập bằng Email và Mật khẩu.",
      );
      return;
    }

    setGoogleBusy(true);
    try {
      const supabase = createBrowserClient(supabaseUrl, supabaseKey);
      const safeNext =
        redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")
          ? redirectTo
          : "/khach-hang/tai-khoan";
      const callbackUrl = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl,
        },
      });
      if (error) {
        const lowerMsg = (error.message || "").toLowerCase();
        setMessageTone("error");
        setMessage(
          lowerMsg.includes("provider") || lowerMsg.includes("disabled") || lowerMsg.includes("unsupported")
            ? "Đăng nhập bằng Google hiện chưa được kích hoạt trên hệ thống. Vui lòng đăng nhập bằng Email và Mật khẩu."
            : "Không thể khởi tạo đăng nhập Google lúc này. Vui lòng thử lại sau.",
        );
        setGoogleBusy(false);
      }
    } catch {
      setMessageTone("error");
      setMessage("Không thể kết nối dịch vụ đăng nhập Google. Vui lòng thử lại sau.");
      setGoogleBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error("Chưa thể đăng xuất. Vui lòng thử lại.");
      clearAuthSession();
      setLocalSession(null);
      invalidateSessionCapabilitiesCache();
      window.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
      setPassword("");
      setMessageTone("status");
      setMessage("Đã đăng xuất.");
    } catch (error) {
      setMessageTone("error");
      setMessage(error instanceof Error ? error.message : "Không thể kết nối.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {message &&
        (messageTone === "error" ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 p-3.5 text-sm text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{message}</span>
          </div>
        ) : (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-sm text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{message}</span>
          </div>
        ))}

      {authenticated ? (
        <div className="rounded-xl border border-[#e6d5c5] bg-[#faf5f0] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e6d5c5]/80 pb-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#3d2e24]">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>Phiên đăng nhập đang hoạt động</span>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={logout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#e6d5c5] bg-white px-3 py-1.5 text-xs font-medium text-[#3d2e24] transition-colors hover:border-[#9e7656] hover:bg-[#f6ece3] disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Đăng xuất</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Link
              href="/khach-hang/tai-khoan"
              className="group flex items-center justify-between rounded-xl border border-[#e6d5c5] bg-white px-4 py-3 text-sm font-medium text-[#3d2e24] transition-all hover:border-[#9e7656] hover:bg-[#fdfaf7]"
            >
              <span className="flex items-center gap-2.5">
                <UserRound className="h-4 w-4 text-[#b86b4b]" aria-hidden="true" />
                <span>Cổng khách hàng</span>
              </span>
              <ArrowRight className="h-4 w-4 text-[#9e7656] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>

            {(catalogAccess || staffPortalAccess) && (
              <Link
                href="/quan-tri"
                className="group flex items-center justify-between rounded-xl border border-[#e6d5c5] bg-white px-4 py-3 text-sm font-medium text-[#3d2e24] transition-all hover:border-[#9e7656] hover:bg-[#fdfaf7]"
              >
                <span className="flex items-center gap-2.5">
                  <LayoutDashboard className="h-4 w-4 text-[#b86b4b]" aria-hidden="true" />
                  <span>Cổng quản trị ERP</span>
                </span>
                <ArrowRight className="h-4 w-4 text-[#9e7656] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            )}

            {catalogAccess && (
              <Link
                href="/quan-tri/san-pham"
                className="group flex items-center justify-between rounded-xl border border-[#e6d5c5] bg-white px-4 py-3 text-sm font-medium text-[#3d2e24] transition-all hover:border-[#9e7656] hover:bg-[#fdfaf7]"
              >
                <span className="flex items-center gap-2.5">
                  <Package className="h-4 w-4 text-[#b86b4b]" aria-hidden="true" />
                  <span>Quản lý sản phẩm</span>
                </span>
                <ArrowRight className="h-4 w-4 text-[#9e7656] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            )}

            {staffPortalAccess && (
              <Link
                href="/nhan-vien"
                className="group flex items-center justify-between rounded-xl border border-[#e6d5c5] bg-white px-4 py-3 text-sm font-medium text-[#3d2e24] transition-all hover:border-[#9e7656] hover:bg-[#fdfaf7]"
              >
                <span className="flex items-center gap-2.5">
                  <BriefcaseBusiness className="h-4 w-4 text-[#b86b4b]" aria-hidden="true" />
                  <span>Cổng nhân viên</span>
                </span>
                <ArrowRight className="h-4 w-4 text-[#9e7656] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="mb-1.5 block text-sm font-medium text-[#3d2e24]">
              Email
            </label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9e7656]"
                aria-hidden="true"
              />
              <input
                id="login-email"
                type="email"
                autoComplete="username"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ban@email.com"
                disabled={busy}
                className="w-full rounded-xl border border-[#e6d5c5] bg-white py-2.5 pl-10 pr-3.5 text-sm text-[#1e1b18] placeholder:text-[#9e8c80] transition-all focus:border-[#9e7656] focus:outline-none focus:ring-2 focus:ring-[#9e7656]/25 disabled:bg-[#faf5f0] disabled:opacity-70"
              />
            </div>
          </div>

          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-sm font-medium text-[#3d2e24]">
              Mật khẩu
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9e7656]"
                aria-hidden="true"
              />
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu của bạn"
                disabled={busy}
                className="w-full rounded-xl border border-[#e6d5c5] bg-white py-2.5 pl-10 pr-11 text-sm text-[#1e1b18] placeholder:text-[#9e8c80] transition-all focus:border-[#9e7656] focus:outline-none focus:ring-2 focus:ring-[#9e7656]/25 disabled:bg-[#faf5f0] disabled:opacity-70"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                disabled={busy}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#6e5a4f] transition-colors hover:text-[#3d2e24] disabled:opacity-50"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || googleBusy}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#3d2e24] px-5 py-3 text-sm font-semibold text-[#faf5f0] transition-colors hover:bg-[#2a1f18] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>{busy ? "Đang xử lý…" : "Đăng nhập"}</span>
          </button>

          {GOOGLE_OAUTH_ENABLED && (
            <>
              <div className="relative py-1">
                <div className="absolute inset-0 flex items-center" aria-hidden="true">
                  <div className="w-full border-t border-[#e6d5c5]" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-3 text-[#7c685c]">hoặc</span>
                </div>
              </div>

              <button
                type="button"
                disabled={busy || googleBusy}
                onClick={() => void handleGoogleLogin()}
                className="inline-flex w-full items-center justify-center gap-2.5 rounded-xl border border-[#e6d5c5] bg-white px-5 py-2.5 text-sm font-semibold text-[#3d2e24] transition-colors hover:border-[#b86b4b] hover:bg-[#faf5f0] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {googleBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#b86b4b]" aria-hidden="true" />
                ) : (
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45c-.28 1.48-1.12 2.74-2.38 3.58v2.98h3.85c2.25-2.07 3.57-5.12 3.57-8.59z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.85-2.98c-1.07.72-2.44 1.15-4.1 1.15-3.15 0-5.82-2.13-6.77-4.99H1.25v3.08C3.23 21.29 7.3 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.23 14.27A7.2 7.2 0 0 1 4.85 12c0-.79.14-1.56.38-2.27V6.65H1.25A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.25 5.35l3.98-3.08z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0 7.3 0 3.23 2.71 1.25 6.65l3.98 3.08c.95-2.86 3.62-4.98 6.77-4.98z"
                    />
                  </svg>
                )}
                <span>{googleBusy ? "Đang chuyển hướng Google..." : "Tiếp tục với Google"}</span>
              </button>
            </>
          )}
        </form>
      )}
    </div>
  );
}
