"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Star,
} from "lucide-react";
import { EmptyStateCard, SectionCard, StatusBadge } from "@/components/sites/nari/portal/portal-ui";

interface AdminReviewRow {
  id: string;
  productSlug: string;
  productName: string;
  productSku: string;
  authorName: string;
  rating: number;
  comment: string;
  isVerifiedPurchase: boolean;
  status: "published" | "hidden";
  adminReply: string;
  createdAt: string;
}

interface AdminQuestionRow {
  id: string;
  productSlug: string;
  productName: string;
  productSku: string;
  authorName: string;
  question: string;
  answer: string;
  answeredBy: string;
  answeredAt: string | null;
  status: "published" | "hidden";
  createdAt: string;
}

interface AdminFeedbackResponse {
  ok?: boolean;
  error?: string;
  reviews?: AdminReviewRow[];
  questions?: AdminQuestionRow[];
  counts?: {
    totalReviews: number;
    unansweredReviews: number;
    totalQuestions: number;
    unansweredQuestions: number;
  };
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function AdminReviewsPanel() {
  const [subTab, setSubTab] = useState<"questions" | "reviews">("questions");
  const [unansweredOnly, setUnansweredOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "published" | "hidden">("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reviews, setReviews] = useState<AdminReviewRow[]>([]);
  const [questions, setQuestions] = useState<AdminQuestionRow[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const [reloadNonce, setReloadNonce] = useState(0);

  const loadFeedback = () => {
    setLoading(true);
    setError("");
    setReloadNonce((n) => n + 1);
  };

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    params.set("status", statusFilter);
    if (unansweredOnly) params.set("unanswered", "true");
    if (search.trim()) params.set("search", search.trim());

    fetch(`/api/admin/reviews?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as AdminFeedbackResponse | null;
        if (controller.signal.aborted) return;
        if (!res.ok || !data?.ok) {
          setError(data?.error || "Không thể tải danh sách đánh giá và hỏi đáp.");
          setLoading(false);
          return;
        }
        const nextReviews = Array.isArray(data.reviews) ? data.reviews : [];
        const nextQuestions = Array.isArray(data.questions) ? data.questions : [];
        setReviews(nextReviews);
        setQuestions(nextQuestions);
        setError("");
        setReplyDrafts((prev) => {
          const merged = { ...prev };
          for (const r of nextReviews) {
            if (merged[r.id] === undefined) merged[r.id] = r.adminReply || "";
          }
          for (const q of nextQuestions) {
            if (merged[q.id] === undefined) merged[q.id] = q.answer || "";
          }
          return merged;
        });
        setLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError("Không thể kết nối máy chủ kiểm duyệt phản hồi.");
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [statusFilter, unansweredOnly, search, reloadNonce]);

  async function submitModeration(input: {
    kind: "review" | "question";
    id: string;
    reply: string;
    status?: "published" | "hidden";
  }) {
    setSavingId(input.id);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) {
        setError(json?.error || "Không thể cập nhật phản hồi.");
        return;
      }
      setNotice(
        input.kind === "question"
          ? "Đã lưu câu trả lời CSKH cho câu hỏi sản phẩm."
          : "Đã cập nhật phản hồi/trạng thái đánh giá.",
      );
      loadFeedback();
    } catch {
      setError("Lỗi kết nối khi lưu phản hồi.");
    } finally {
      setSavingId(null);
    }
  }

  const unansweredQuestionsCount = questions.filter((q) => !q.answer.trim()).length;
  const unansweredReviewsCount = reviews.filter((r) => !r.adminReply.trim()).length;

  return (
    <SectionCard
      title="Kiểm duyệt Đánh giá & Hỏi đáp Sản phẩm"
      description="Phản hồi câu hỏi khách hàng và quản lý hiển thị đánh giá Verified Purchase trên trang chi tiết sản phẩm."
      actions={
        <button
          type="button"
          onClick={() => void loadFeedback()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-white px-3 py-1.5 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#f6ece3] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Làm mới
        </button>
      }
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab("questions")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === "questions"
                ? "bg-[#3d2e24] text-[#faf5f0]"
                : "border border-[#e6d5c5] bg-white text-[#5c493e] hover:bg-[#faf5f0]"
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Hỏi đáp ({questions.length})
            {unansweredQuestionsCount > 0 && (
              <span className="rounded-full bg-[#b86b4b] px-1.5 py-0.5 text-[10px] font-bold text-white">
                {unansweredQuestionsCount} chờ
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab("reviews")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === "reviews"
                ? "bg-[#3d2e24] text-[#faf5f0]"
                : "border border-[#e6d5c5] bg-white text-[#5c493e] hover:bg-[#faf5f0]"
            }`}
          >
            <Star className="h-3.5 w-3.5" />
            Đánh giá ({reviews.length})
            {unansweredReviewsCount > 0 && (
              <span className="rounded-full bg-[#b86b4b] px-1.5 py-0.5 text-[10px] font-bold text-white">
                {unansweredReviewsCount} mới
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#8c786a]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm SP, khách hàng, nội dung..."
              className="rounded-xl border border-[#e6d5c5] bg-white py-1.5 pl-8 pr-3 text-xs text-[#1e1b18] focus:border-[#b86b4b] focus:outline-none"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "all" | "published" | "hidden")}
            className="rounded-xl border border-[#e6d5c5] bg-white px-2.5 py-1.5 text-xs text-[#3d2e24]"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="published">Đang hiển thị</option>
            <option value="hidden">Đã ẩn</option>
          </select>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-[#faf5f0] px-2.5 py-1.5 text-xs font-medium text-[#5c493e]">
            <input
              type="checkbox"
              checked={unansweredOnly}
              onChange={(e) => setUnansweredOnly(e.target.checked)}
              className="accent-[#b86b4b]"
            />
            Chưa phản hồi
          </label>
        </div>
      </div>

      {error && (
        <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#6e5a4f]">
          <Loader2 className="h-4 w-4 animate-spin text-[#b86b4b]" />
          <span>Đang tải dữ liệu đánh giá &amp; hỏi đáp...</span>
        </div>
      ) : subTab === "questions" ? (
        questions.length === 0 ? (
          <EmptyStateCard
            icon={<MessageSquare className="h-6 w-6" />}
            title="Chưa có câu hỏi nào phù hợp bộ lọc"
            description="Khi khách đặt câu hỏi trên trang chi tiết sản phẩm, câu hỏi sẽ xuất hiện tại đây để CSKH trả lời."
          />
        ) : (
          <div className="space-y-3">
            {questions.map((item) => {
              const draft = replyDrafts[item.id] ?? item.answer;
              const isBusy = savingId === item.id;
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/40 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-[#3d2e24]">{item.authorName}</strong>
                      <span className="text-[#7c685c]">· {formatDate(item.createdAt)}</span>
                      <Link
                        href={`/san-pham/${item.productSlug}`}
                        target="_blank"
                        className="font-semibold text-[#b86b4b] hover:underline"
                      >
                        {item.productName} ({item.productSku})
                      </Link>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge tone={item.answer.trim() ? "success" : "warning"}>
                        {item.answer.trim() ? "Đã trả lời" : "Chờ CSKH"}
                      </StatusBadge>
                      <StatusBadge tone={item.status === "published" ? "neutral" : "danger"}>
                        {item.status === "published" ? "Hiển thị" : "Đã ẩn"}
                      </StatusBadge>
                    </div>
                  </div>
                  <p className="mt-2 rounded-lg bg-white px-3 py-2 text-sm text-[#1e1b18] border border-[#efe2d4]">
                    {item.question}
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <input
                      value={draft}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Nhập câu trả lời CSKH Nari Home..."
                      className="flex-1 rounded-xl border border-[#d4beaa] bg-white px-3 py-2 text-xs text-[#1e1b18] focus:border-[#b86b4b] focus:outline-none"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void submitModeration({
                            kind: "question",
                            id: item.id,
                            reply: draft,
                            status: item.status,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-[#3d2e24] px-3 py-2 text-xs font-semibold text-white hover:bg-[#523d30] disabled:opacity-50"
                      >
                        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                        Trả lời
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void submitModeration({
                            kind: "question",
                            id: item.id,
                            reply: draft,
                            status: item.status === "published" ? "hidden" : "published",
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-[#e6d5c5] bg-white px-2.5 py-2 text-xs font-semibold text-[#5c493e] hover:bg-[#f6ece3] disabled:opacity-50"
                      >
                        {item.status === "published" ? (
                          <>
                            <EyeOff className="h-3.5 w-3.5" /> Ẩn
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5" /> Hiện
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : reviews.length === 0 ? (
        <EmptyStateCard
          icon={<Star className="h-6 w-6" />}
          title="Chưa có đánh giá nào phù hợp bộ lọc"
          description="Đánh giá từ khách đã mua hàng (đơn delivered) sẽ xuất hiện tại đây để CSKH phản hồi."
        />
      ) : (
        <div className="space-y-3">
          {reviews.map((item) => {
            const draft = replyDrafts[item.id] ?? item.adminReply;
            const isBusy = savingId === item.id;
            return (
              <div
                key={item.id}
                className="rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/40 p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-[#3d2e24]">{item.authorName}</strong>
                    <span className="font-bold text-amber-600">{"★".repeat(item.rating)} ({item.rating}/5)</span>
                    <span className="text-[#7c685c]">· {formatDate(item.createdAt)}</span>
                    <Link
                      href={`/san-pham/${item.productSlug}`}
                      target="_blank"
                      className="font-semibold text-[#b86b4b] hover:underline"
                    >
                      {item.productName} ({item.productSku})
                    </Link>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {item.isVerifiedPurchase && <StatusBadge tone="success">Đã mua hàng</StatusBadge>}
                    <StatusBadge tone={item.status === "published" ? "neutral" : "danger"}>
                      {item.status === "published" ? "Hiển thị" : "Đã ẩn"}
                    </StatusBadge>
                  </div>
                </div>
                <p className="mt-2 rounded-lg border border-[#efe2d4] bg-white px-3 py-2 text-sm text-[#1e1b18]">
                  {item.comment}
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    value={draft}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    placeholder="Nhập phản hồi chính thức của Nari Home..."
                    className="flex-1 rounded-xl border border-[#d4beaa] bg-white px-3 py-2 text-xs text-[#1e1b18] focus:border-[#b86b4b] focus:outline-none"
                  />
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void submitModeration({
                          kind: "review",
                          id: item.id,
                          reply: draft,
                          status: item.status,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-[#3d2e24] px-3 py-2 text-xs font-semibold text-white hover:bg-[#523d30] disabled:opacity-50"
                    >
                      {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                      Phản hồi
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void submitModeration({
                          kind: "review",
                          id: item.id,
                          reply: draft,
                          status: item.status === "published" ? "hidden" : "published",
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-[#e6d5c5] bg-white px-2.5 py-2 text-xs font-semibold text-[#5c493e] hover:bg-[#f6ece3] disabled:opacity-50"
                    >
                      {item.status === "published" ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" /> Ẩn
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" /> Hiện
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}
