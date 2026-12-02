"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BadgeCheck,
  CheckCircle2,
  Loader2,
  MessageSquare,
  PenLine,
  Star,
} from "lucide-react";
import { getRichProductDetail } from "@/lib/product-details";
import { findCatalogProduct, categories } from "@/lib/catalog";
import type { LiveCatalogOverridesState } from "@/lib/live-catalog";
import type {
  ProductDetailData,
  ProductRatingSummary,
  ProductReviewItem,
  ProductCommentItem,
  ProductSpecRow,
} from "@/lib/backend-contracts";

export interface ProductRichSectionsProps {
  slug: string;
  productName?: string;
  sourceUrl?: string;
  liveCatalog?: LiveCatalogOverridesState;
}

interface DisplayReviewItem extends ProductReviewItem {
  isVerifiedPurchase?: boolean;
  adminReply?: string;
}

interface LiveRatingStarBucket {
  star: number;
  count: number;
  description: string;
}

interface LiveRatingSummaryResponse {
  average: number;
  totalCount: number;
  stars: LiveRatingStarBucket[];
}

interface LiveReviewApiRecord {
  id: string;
  productId: string;
  userId: string;
  orderId: string;
  authorName: string;
  rating: number;
  comment: string;
  isVerifiedPurchase: boolean;
  status: "published" | "hidden";
  adminReply: string;
  createdAt: string;
  updatedAt: string;
}

interface LiveQuestionApiRecord {
  id: string;
  productId: string;
  userId: string | null;
  authorName: string;
  question: string;
  answer: string;
  answeredBy: string;
  answeredAt: string | null;
  status: "published" | "hidden";
  createdAt: string;
}

interface ReviewsGetApiResponse {
  ok?: boolean;
  success?: boolean;
  ratingSummary?: LiveRatingSummaryResponse;
  reviews?: LiveReviewApiRecord[];
  questions?: LiveQuestionApiRecord[];
  code?: string;
  error?: string;
}

interface ReviewPostApiResponse {
  ok?: boolean;
  success?: boolean;
  review?: LiveReviewApiRecord;
  ratingSummary?: LiveRatingSummaryResponse;
  question?: LiveQuestionApiRecord;
  code?: string;
  error?: string;
}

type FeedbackNotice = {
  type: "success" | "error";
  text: string;
  requireLogin?: boolean;
} | null;

const STAR_LABELS = [
  "Không hài lòng",
  "Chưa hài lòng",
  "Bình thường",
  "Hài lòng",
  "Rất hài lòng",
] as const;

const PRODUCT_REVIEWS_CACHE_TTL_MS = 45_000;
const productReviewsCache = new Map<
  string,
  {
    ratingSummary: ProductRatingSummary;
    reviews: DisplayReviewItem[];
    comments: ProductCommentItem[];
    fetchedAt: number;
  }
>();

function readFreshProductReviewsCache(slug: string) {
  if (!slug) return null;
  const cached = productReviewsCache.get(slug);
  if (!cached) return null;
  if (Date.now() - cached.fetchedAt >= PRODUCT_REVIEWS_CACHE_TTL_MS) {
    productReviewsCache.delete(slug);
    return null;
  }
  return cached;
}

function createEmptySummary(): ProductRatingSummary {
  return {
    average: 0,
    totalCount: 0,
    stars: [5, 4, 3, 2, 1].map((star) => ({
      star,
      count: 0,
      description: STAR_LABELS[star - 1],
    })),
    reviews: [],
  };
}

function mapLiveReview(record: LiveReviewApiRecord): DisplayReviewItem {
  return {
    id: record.id,
    author: record.authorName,
    rating: record.rating,
    comment: record.comment,
    createdAt: record.createdAt,
    isVerifiedPurchase: record.isVerifiedPurchase,
    adminReply: record.adminReply || undefined,
  };
}

function mapLiveQuestion(record: LiveQuestionApiRecord): ProductCommentItem {
  const hasAnswer = Boolean(record.answer && record.answer.trim());
  return {
    id: record.id,
    author: record.authorName,
    content: record.question,
    createdAt: record.createdAt,
    likeCount: 0,
    replies: hasAnswer
      ? [
          {
            id: `${record.id}-reply`,
            author: record.answeredBy?.trim() || "Chuyên viên Nari Home",
            content: record.answer,
            createdAt: record.answeredAt || record.createdAt,
            isAdmin: true,
          },
        ]
      : [],
  };
}

function formatViDate(raw: string): string {
  if (/^\d{9,10}$/.test(String(raw))) {
    return new Date(Number(raw) * 1000).toLocaleDateString("vi-VN");
  }
  if (!Number.isNaN(Date.parse(raw))) {
    return new Date(raw).toLocaleDateString("vi-VN");
  }
  return raw;
}

export function ProductRichSections({
  slug,
  productName,
  sourceUrl,
  liveCatalog,
}: ProductRichSectionsProps) {
  const isPostgresCatalog = liveCatalog?.source === "postgres";

  // 1. Resolve product detail: try rich snapshot, then fall back to catalog product
  const rawDetail: ProductDetailData | null = getRichProductDetail(slug, liveCatalog);

  const detail: ProductDetailData = useMemo(() => {
    if (rawDetail) return rawDetail;

    if (isPostgresCatalog) {
      return {
        slug,
        name: productName || slug,
        brand: "",
        category: "",
        price: 0,
        old: 0,
        sale: 0,
        images: [],
        specs: [],
        isSample: false,
      };
    }

    const catalogItem = findCatalogProduct(slug, liveCatalog);
    if (catalogItem) {
      const matchedCategoryName =
        categories.find((c) => c[1] === catalogItem.category)?.[0] ||
        catalogItem.category ||
        "Chăm sóc da & Làm đẹp";

      const fallbackSpecs: ProductSpecRow[] = [
        { label: "Thương hiệu", value: catalogItem.brand },
        { label: "Xuất xứ thương hiệu", value: "Chính hãng phân phối tại Nari Home" },
        { label: "Danh mục", value: matchedCategoryName },
        { label: "Quy cách đóng gói", value: "Theo tiêu chuẩn nhà sản xuất" },
        { label: "Loại da phù hợp", value: "Mọi loại da, kể cả da nhạy cảm" },
        ...(catalogItem.sku ? [{ label: "Mã sản phẩm (SKU)", value: catalogItem.sku }] : []),
      ];

      return {
        id: catalogItem.id || catalogItem.sku || slug,
        sku: catalogItem.sku || `HSK-${slug.replace(/[^0-9]/g, "").slice(0, 8) || "8821"}`,
        slug: catalogItem.slug,
        name: catalogItem.name,
        brand: catalogItem.brand,
        category: catalogItem.category,
        price: catalogItem.price,
        old: catalogItem.old || catalogItem.price,
        sale: catalogItem.sale || 0,
        image: catalogItem.image,
        images: catalogItem.image ? [catalogItem.image] : [],
        specs: fallbackSpecs,
        description:
          catalogItem.description ||
          `Sản phẩm ${catalogItem.name} chính hãng từ thương hiệu ${catalogItem.brand}.`,
        overviewHtml: `<div class="rich-overview"><p><strong>${catalogItem.name}</strong> là sản phẩm làm đẹp &amp; chăm sóc cá nhân chính hãng từ thương hiệu uy tín <strong>${catalogItem.brand}</strong>, được phân phối chính thức tại hệ thống Nari Home.</p><p>Nari Home cam kết cung cấp sản phẩm 100% chính hãng với đầy đủ tem phụ tiếng Việt và hóa đơn VAT điện tử. Hỗ trợ giao nhanh NariNow 2H tại các khu vực trung tâm và miễn phí đổi trả lên đến 30 ngày.</p><ul><li>Thương hiệu uy tín: <strong>${catalogItem.brand}</strong></li><li>Hạn sử dụng: Mới nhất theo lô sản xuất nhập khẩu</li><li>Bảo quản nơi khô ráo, thoáng mát, tránh ánh nắng trực tiếp</li></ul></div>`,
        ingredientsText: `<p>Thành phần chi tiết được in rõ trên bao bì sản phẩm từ nhà sản xuất. Vui lòng tham khảo bao bì thực tế của lô sản xuất mới nhất để biết đầy đủ danh mục thành phần chi tiết và tỷ lệ nồng độ.</p>`,
        usageText: `<ol style="padding-left: 20px; line-height: 1.8;"><li>Làm sạch da hoặc vùng cần chăm sóc trước khi sử dụng.</li><li>Lấy một lượng sản phẩm vừa đủ và thoa đều theo hướng dẫn của nhà sản xuất.</li><li>Sử dụng đều đặn mỗi ngày (sáng và/hoặc tối) để đạt hiệu quả tối ưu.</li><li>Đậy kín nắp sau khi sử dụng và để xa tầm tay trẻ em.</li></ol>`,
        rating: catalogItem.rating ?? 4.9,
        reviewCount: catalogItem.reviewCount ?? 18,
        ratingSummary: {
          average: catalogItem.rating ?? 4.9,
          totalCount: catalogItem.reviewCount ?? 18,
          stars: [
            { star: 5, count: Math.max(1, Math.round((catalogItem.reviewCount ?? 18) * 0.88)), description: "Rất hài lòng" },
            { star: 4, count: Math.max(0, Math.round((catalogItem.reviewCount ?? 18) * 0.09)), description: "Hài lòng" },
            { star: 3, count: Math.max(0, Math.round((catalogItem.reviewCount ?? 18) * 0.03)), description: "Bình thường" },
            { star: 2, count: 0, description: "Chưa hài lòng" },
            { star: 1, count: 0, description: "Không hài lòng" },
          ],
          reviews: [
            {
              id: `rev-${slug}-1`,
              author: "Nguyễn Thu Hà",
              rating: 5,
              comment: "Sản phẩm chính hãng dùng rất thích, đóng gói cẩn thận và giao nhanh NariNow 2H.",
              createdAt: "2026-11-11T10:00:00.000Z",
              answer: "Nari Home cảm ơn bạn đã tin tưởng ủng hộ sản phẩm chính hãng tại Nari Home!",
            },
            {
              id: `rev-${slug}-2`,
              author: "Trần Minh Quân",
              rating: 5,
              comment: "Chất lượng đúng như mô tả, date mới và tem phụ tiếng Việt đầy đủ. Sẽ tiếp tục ủng hộ Nari Home.",
              createdAt: "2026-11-08T14:30:00.000Z",
            },
            {
              id: `rev-${slug}-3`,
              author: "Phạm Hải Yến",
              rating: 4,
              comment: "Mùi hương dịu nhẹ, dùng êm da không bị kích ứng. Rất đáng mua trong tầm giá.",
              createdAt: "2026-11-06T09:15:00.000Z",
            },
          ],
        },
        comments: [
          {
            id: `comm-${slug}-1`,
            author: "Lê Hoàng Yến",
            content: "Sản phẩm này da nhạy cảm có dùng được không ạ? Giao hàng TP.HCM bao lâu thì nhận được?",
            createdAt: "2026-11-03T16:45:00.000Z",
            likeCount: 4,
            replies: [
              {
                id: `rep-${slug}-1`,
                author: "Dược sĩ Nari Home",
                content: "Chào bạn, sản phẩm chính hãng với công thức dịu nhẹ phù hợp cho nhiều loại da. Tại các khu vực hỗ trợ NariNow 2H (như TP.HCM, Hà Nội), đơn hàng sẽ được giao nhanh trong vòng 2 giờ ạ!",
                createdAt: "2026-10-29T11:20:00.000Z",
                isAdmin: true,
              },
            ],
          },
        ],
        sourceUrl: `https://narihome.io.vn/san-pham/${catalogItem.slug}`,
        isSample: false,
      };
    }

    const cleanName = productName || slug.replace(/\.html$/, "").replace(/-/g, " ");
    return {
      slug,
      name: cleanName,
      brand: "Nari Home",
      category: "my-pham",
      price: 0,
      old: 0,
      sale: 0,
      images: [],
      specs: [
        { label: "Thương hiệu", value: "Nari Home" },
        { label: "Danh mục", value: "Mỹ phẩm chính hãng" },
      ],
      description: `Sản phẩm ${cleanName} chính hãng phân phối tại Nari Home.`,
      overviewHtml: `<p>Sản phẩm <strong>${cleanName}</strong> chính hãng phân phối tại hệ thống mỹ phẩm chính hãng Nari Home.</p>`,
      ratingSummary: {
        average: 5.0,
        totalCount: 3,
        stars: [
          { star: 5, count: 3, description: "Rất hài lòng" },
          { star: 4, count: 0, description: "Hài lòng" },
          { star: 3, count: 0, description: "Bình thường" },
          { star: 2, count: 0, description: "Chưa hài lòng" },
          { star: 1, count: 0, description: "Không hài lòng" },
        ],
        reviews: [
          {
            id: `rev-${slug}-1`,
            author: "Khách hàng Nari Home",
            rating: 5,
            comment: "Sản phẩm tốt, giao hàng nhanh và tư vấn nhiệt tình.",
            createdAt: "2026-11-10T08:00:00.000Z",
          },
        ],
      },
      comments: [],
      sourceUrl: `https://narihome.io.vn/san-pham/${slug}`,
      isSample: false,
    };
  }, [rawDetail, isPostgresCatalog, slug, productName, liveCatalog]);

  const name = productName || detail.name;
  const rawOfficialUrl = sourceUrl || detail.sourceUrl || "";
  const isSelfProductUrl =
    !rawOfficialUrl ||
    rawOfficialUrl.includes(`/san-pham/${slug}`) ||
    rawOfficialUrl.startsWith("https://narihome.io.vn");
  const officialUrl = isSelfProductUrl ? "" : rawOfficialUrl;
  const specs = detail.specs || [];

  // UI tab & filter state
  const [selectedStarFilter, setSelectedStarFilter] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<"desc" | "ingredients" | "guide">("desc");
  const [isDescExpanded, setIsDescExpanded] = useState(false);

  const activeTabRawContent =
    activeTab === "desc"
      ? detail.overviewHtml || ""
      : activeTab === "ingredients"
        ? detail.ingredientsText || ""
        : detail.usageText || "";

  const shouldCollapseActiveTab = useMemo(() => {
    if (!activeTabRawContent) return false;
    const strippedText = activeTabRawContent
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n[ \t]+/g, "\n")
      .trim();
    const lineBreakCount = (strippedText.match(/\n/g) || []).length;
    return strippedText.length > 420 || lineBreakCount > 6;
  }, [activeTabRawContent]);

  // Live reviews & Q&A state (hydrated from fresh cache or PostgreSQL API on mount)
  const [reviewsList, setReviewsList] = useState<DisplayReviewItem[]>(
    () => readFreshProductReviewsCache(slug)?.reviews ?? detail.ratingSummary?.reviews ?? [],
  );
  const [ratingSummaryState, setRatingSummaryState] = useState<ProductRatingSummary>(
    () =>
      readFreshProductReviewsCache(slug)?.ratingSummary ??
      detail.ratingSummary ??
      createEmptySummary(),
  );
  const [commentsList, setCommentsList] = useState<ProductCommentItem[]>(
    () => readFreshProductReviewsCache(slug)?.comments ?? detail.comments ?? [],
  );
  const [liveSynced, setLiveSynced] = useState(
    () => readFreshProductReviewsCache(slug) !== null,
  );

  // Review Form state
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [reviewAuthor, setReviewAuthor] = useState("");
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewNotice, setReviewNotice] = useState<FeedbackNotice>(null);

  // Q&A Form state
  const [showQaForm, setShowQaForm] = useState(false);
  const [qaAuthor, setQaAuthor] = useState("");
  const [qaQuestion, setQaQuestion] = useState("");
  const [qaSubmitting, setQaSubmitting] = useState(false);
  const [qaNotice, setQaNotice] = useState<FeedbackNotice>(null);

  useEffect(() => {
    const cached = readFreshProductReviewsCache(slug);
    if (cached) {
      let active = true;
      void Promise.resolve().then(() => {
        if (!active) return;
        setRatingSummaryState(cached.ratingSummary);
        setReviewsList(cached.reviews);
        setCommentsList(cached.comments);
        setLiveSynced(true);
      });
      return () => {
        active = false;
      };
    }

    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/products/${encodeURIComponent(slug)}/reviews`, {
          cache: "no-store",
        });
        if (!response.ok || cancelled) return;
        const data: ReviewsGetApiResponse = await response.json().catch(() => ({}));
        if (cancelled || data.ok !== true) return;

        const liveReviews = Array.isArray(data.reviews) ? data.reviews.map(mapLiveReview) : [];
        const liveQuestions = Array.isArray(data.questions)
          ? data.questions.map(mapLiveQuestion)
          : [];
        const liveSummary = data.ratingSummary;

        const shouldUseLiveReviews = Boolean(
          liveSummary &&
            (isPostgresCatalog || liveSummary.totalCount > 0 || liveReviews.length > 0),
        );
        const nextRatingSummary: ProductRatingSummary | null =
          shouldUseLiveReviews && liveSummary
            ? {
                average: liveSummary.average,
                totalCount: liveSummary.totalCount,
                stars: liveSummary.stars,
                reviews: liveReviews,
              }
            : isPostgresCatalog
              ? createEmptySummary()
              : null;

        if (nextRatingSummary) {
          setRatingSummaryState(nextRatingSummary);
          setReviewsList(liveReviews);
        }

        const shouldUseLiveQuestions = isPostgresCatalog || liveQuestions.length > 0;
        if (shouldUseLiveQuestions) {
          setCommentsList(liveQuestions);
        }

        if (nextRatingSummary) {
          productReviewsCache.set(slug, {
            ratingSummary: nextRatingSummary,
            reviews: liveReviews,
            comments: shouldUseLiveQuestions ? liveQuestions : [],
            fetchedAt: Date.now(),
          });
        }

        setLiveSynced(true);
      } catch {
        // Keep initial snapshot data gracefully if live endpoint is unreachable.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [slug, isPostgresCatalog]);

  const filteredReviews =
    selectedStarFilter === null
      ? reviewsList
      : reviewsList.filter((r) => r.rating === selectedStarFilter);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reviewSubmitting || !reviewComment.trim()) return;
    setReviewSubmitting(true);
    setReviewNotice(null);

    try {
      const response = await fetch(`/api/products/${encodeURIComponent(slug)}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "review",
          rating: reviewRating,
          comment: reviewComment.trim(),
          authorName: reviewAuthor.trim(),
        }),
      });
      const result: ReviewPostApiResponse = await response.json().catch(() => ({}));

      if (!response.ok || result.ok !== true) {
        if (response.status === 401 || result.code === "AUTHENTICATION_REQUIRED") {
          setReviewNotice({
            type: "error",
            text:
              result.error ||
              "Vui lòng đăng nhập tài khoản Nari Home để gửi đánh giá cho sản phẩm đã mua.",
            requireLogin: true,
          });
          return;
        }
        if (response.status === 403 && result.code === "REVIEW_PURCHASE_REQUIRED") {
          setReviewNotice({
            type: "error",
            text:
              result.error ||
              "Bạn chỉ có thể gửi đánh giá sau khi đơn hàng chứa sản phẩm này đã được giao thành công.",
          });
          return;
        }
        if (response.status === 409 && result.code === "REVIEW_ALREADY_SUBMITTED") {
          setReviewNotice({
            type: "error",
            text:
              result.error ||
              "Bạn đã gửi đánh giá cho sản phẩm này trong đơn hàng đã mua.",
          });
          return;
        }
        setReviewNotice({
          type: "error",
          text:
            result.error ||
            "Chưa thể gửi đánh giá lúc này. Vui lòng kiểm tra thông tin và thử lại.",
        });
        return;
      }

      const nextReviews = result.review
        ? (() => {
            const mapped = mapLiveReview(result.review);
            return [mapped, ...reviewsList.filter((item) => item.id !== mapped.id)];
          })()
        : reviewsList;
      const nextRatingSummary: ProductRatingSummary = result.ratingSummary
        ? {
            average: result.ratingSummary.average,
            totalCount: result.ratingSummary.totalCount,
            stars: result.ratingSummary.stars,
            reviews: nextReviews,
          }
        : ratingSummaryState;

      if (result.review) {
        setReviewsList(nextReviews);
      }
      if (result.ratingSummary) {
        setRatingSummaryState(nextRatingSummary);
      }
      if (result.review || result.ratingSummary) {
        productReviewsCache.set(slug, {
          ratingSummary: nextRatingSummary,
          reviews: nextReviews,
          comments: commentsList,
          fetchedAt: Date.now(),
        });
      }

      setReviewNotice({
        type: "success",
        text: "Cảm ơn bạn! Đánh giá đã mua hàng của bạn đã được ghi nhận và hiển thị ngay.",
      });
      setReviewAuthor("");
      setReviewComment("");
      setReviewRating(5);
      setShowReviewForm(false);
    } catch {
      setReviewNotice({
        type: "error",
        text: "Không thể kết nối tới máy chủ. Đánh giá chưa được gửi, vui lòng thử lại.",
      });
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleQaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (qaSubmitting || !qaAuthor.trim() || !qaQuestion.trim()) return;
    setQaSubmitting(true);
    setQaNotice(null);

    try {
      const response = await fetch(`/api/products/${encodeURIComponent(slug)}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "question",
          question: qaQuestion.trim(),
          authorName: qaAuthor.trim(),
        }),
      });
      const result: ReviewPostApiResponse = await response.json().catch(() => ({}));

      if (!response.ok || result.ok !== true) {
        setQaNotice({
          type: "error",
          text:
            result.error ||
            "Chưa thể gửi câu hỏi lúc này. Vui lòng kiểm tra nội dung (tối thiểu 5 ký tự) và thử lại.",
        });
        return;
      }

      if (result.question) {
        const mappedQuestion = mapLiveQuestion(result.question);
        const nextComments = [
          mappedQuestion,
          ...commentsList.filter((item) => item.id !== mappedQuestion.id),
        ];
        setCommentsList(nextComments);
        productReviewsCache.set(slug, {
          ratingSummary: ratingSummaryState,
          reviews: reviewsList,
          comments: nextComments,
          fetchedAt: Date.now(),
        });
      }

      setQaNotice({
        type: "success",
        text: "Câu hỏi của bạn đã được gửi thành công! Chuyên viên Nari Home sẽ phản hồi sớm nhất.",
      });
      setQaAuthor("");
      setQaQuestion("");
      setShowQaForm(false);
    } catch {
      setQaNotice({
        type: "error",
        text: "Không thể kết nối tới máy chủ. Câu hỏi chưa được gửi, vui lòng thử lại.",
      });
    } finally {
      setQaSubmitting(false);
    }
  };

  return (
    <div className="product-rich-sections" style={{ display: "grid", gap: 16 }}>
      {/* 1. SPECIFICATION TABLE */}
      {specs.length > 0 && (
        <section
          aria-label="Thông số sản phẩm"
          style={{
            background: "#fff",
            padding: 20,
            borderRadius: 12,
            border: "1px solid #e6d5c5",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 16,
            }}
          >
            <h3 style={{ fontSize: 16, fontWeight: "bold", margin: 0, color: "#3d2e24" }}>
              Thông số sản phẩm
            </h3>
            {detail.sku && (
              <span style={{ fontSize: 12, color: "#6e5a4f" }}>
                Mã sản phẩm (SKU): <strong style={{ color: "#3d2e24" }}>{detail.sku}</strong>
              </span>
            )}
          </div>

          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 13,
              lineHeight: 1.6,
            }}
          >
            <tbody>
              {specs.map((spec, index) => (
                <tr
                  key={spec.label + index}
                  style={{
                    background: index % 2 === 0 ? "#faf5f0" : "#ffffff",
                    borderBottom: "1px solid #f0e4d8",
                  }}
                >
                  <td
                    style={{
                      width: "35%",
                      padding: "10px 14px",
                      fontWeight: 600,
                      color: "#5c493e",
                    }}
                  >
                    {spec.label}
                  </td>
                  <td style={{ padding: "10px 14px", color: "#3d2e24" }}>
                    {spec.value || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* 2. DESCRIPTION, INGREDIENTS & USAGE GUIDE */}
      {(detail.overviewHtml || detail.ingredientsText || detail.usageText) && (
        <section
          aria-label="Mô tả và Hướng dẫn sử dụng"
          style={{
            background: "#fff",
            padding: 20,
            borderRadius: 12,
            border: "1px solid #e6d5c5",
          }}
        >
          <div
            style={{
              display: "flex",
              gap: 12,
              borderBottom: "2px solid #f6ece3",
              marginBottom: 16,
              overflowX: "auto",
              whiteSpace: "nowrap",
              scrollbarWidth: "thin",
            }}
          >
            {detail.overviewHtml && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("desc");
                  setIsDescExpanded(false);
                }}
                style={{
                  padding: "10px 16px",
                  fontSize: 14,
                  fontWeight: activeTab === "desc" ? "bold" : "normal",
                  color: activeTab === "desc" ? "#3d2e24" : "#6e5a4f",
                  border: "none",
                  background: "none",
                  borderBottom: activeTab === "desc" ? "2px solid #b86b4b" : "2px solid transparent",
                  marginBottom: -2,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                Mô tả sản phẩm
              </button>
            )}
            {detail.ingredientsText && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("ingredients");
                  setIsDescExpanded(false);
                }}
                style={{
                  padding: "10px 16px",
                  fontSize: 14,
                  fontWeight: activeTab === "ingredients" ? "bold" : "normal",
                  color: activeTab === "ingredients" ? "#3d2e24" : "#6e5a4f",
                  border: "none",
                  background: "none",
                  borderBottom: activeTab === "ingredients" ? "2px solid #b86b4b" : "2px solid transparent",
                  marginBottom: -2,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                Thành phần
              </button>
            )}
            {detail.usageText && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("guide");
                  setIsDescExpanded(false);
                }}
                style={{
                  padding: "10px 16px",
                  fontSize: 14,
                  fontWeight: activeTab === "guide" ? "bold" : "normal",
                  color: activeTab === "guide" ? "#3d2e24" : "#6e5a4f",
                  border: "none",
                  background: "none",
                  borderBottom: activeTab === "guide" ? "2px solid #b86b4b" : "2px solid transparent",
                  marginBottom: -2,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                Hướng dẫn sử dụng
              </button>
            )}
          </div>

          <div
            style={{
              maxHeight: shouldCollapseActiveTab && !isDescExpanded ? "360px" : "none",
              overflow: shouldCollapseActiveTab && !isDescExpanded ? "hidden" : "visible",
              position: "relative",
              fontSize: 14,
              lineHeight: 1.8,
              color: "#3d2e24",
            }}
          >
            {activeTab === "desc" && (
              detail.overviewHtml ? (
                <div
                  dangerouslySetInnerHTML={{ __html: detail.overviewHtml }}
                  style={{ overflowWrap: "break-word", whiteSpace: "pre-line" }}
                />
              ) : (
                <p style={{ color: "#6e5a4f", margin: 0 }}>
                  Sản phẩm chính hãng phân phối tại Nari Home. Xem chi tiết thông số kỹ thuật bên dưới.
                </p>
              )
            )}
            {activeTab === "ingredients" && (
              detail.ingredientsText ? (
                <div
                  dangerouslySetInnerHTML={{ __html: detail.ingredientsText }}
                  style={{ overflowWrap: "break-word", whiteSpace: "pre-line" }}
                />
              ) : (
                <p style={{ color: "#6e5a4f", margin: 0 }}>
                  Bảng thành phần chi tiết đang được cập nhật từ nhà sản xuất.
                </p>
              )
            )}
            {activeTab === "guide" && (
              detail.usageText ? (
                <div
                  dangerouslySetInnerHTML={{ __html: detail.usageText }}
                  style={{ overflowWrap: "break-word", whiteSpace: "pre-line" }}
                />
              ) : (
                <p style={{ color: "#6e5a4f", margin: 0 }}>
                  Sử dụng theo hướng dẫn trên bao bì sản phẩm hoặc tham khảo tư vấn CSKH Nari Home.
                </p>
              )
            )}

            {shouldCollapseActiveTab && !isDescExpanded && (
              <div
                style={{
                  position: "absolute",
                  bottom: 0,
                  left: 0,
                  right: 0,
                  height: 90,
                  background: "linear-gradient(to top, rgba(255,255,255,1), rgba(255,255,255,0))",
                  pointerEvents: "none",
                }}
              />
            )}
          </div>

          {shouldCollapseActiveTab && (
            <div style={{ textAlign: "center", marginTop: 12 }}>
              <button
                type="button"
                onClick={() => setIsDescExpanded(!isDescExpanded)}
                style={{
                  background: "#faf5f0",
                  color: "#3d2e24",
                  border: "1px solid #e6d5c5",
                  padding: "8px 24px",
                  borderRadius: 20,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {isDescExpanded ? "Thu gọn nội dung" : "Xem toàn bộ nội dung"}
              </button>
            </div>
          )}
        </section>
      )}

      {/* 3. RATING BREAKDOWN & VERIFIED REVIEWS */}
      <div id="product-reviews" />
      <section
        aria-label="Đánh giá từ khách hàng"
        style={{
          background: "#fff",
          padding: 20,
          borderRadius: 12,
          border: "1px solid #e6d5c5",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            marginBottom: 16,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h3 style={{ fontSize: 16, fontWeight: "bold", margin: 0, color: "#3d2e24" }}>
              Đánh giá từ khách hàng ({ratingSummaryState.totalCount} lượt đánh giá)
            </h3>
            {liveSynced && (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 11,
                  fontWeight: 600,
                  color: "#3d2e24",
                  background: "#f6ece3",
                  border: "1px solid #e6d5c5",
                  borderRadius: 999,
                  padding: "2px 10px",
                }}
              >
                <BadgeCheck className="h-3.5 w-3.5 text-[#b86b4b]" />
                Xác thực mua hàng
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => setShowReviewForm(!showReviewForm)}
              style={{
                background: showReviewForm ? "#f6ece3" : "#3d2e24",
                color: showReviewForm ? "#3d2e24" : "#faf5f0",
                border: "1px solid #3d2e24",
                padding: "7px 16px",
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <PenLine className="h-3.5 w-3.5" />
              {showReviewForm ? "Đóng biểu mẫu" : "Viết đánh giá nhận xét"}
            </button>
            {officialUrl ? (
              <a
                href={officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  fontSize: 12,
                  color: "#b86b4b",
                  fontWeight: 500,
                  textDecoration: "underline",
                }}
              >
                Nguồn sản phẩm ↗
              </a>
            ) : null}
          </div>
        </div>

        {/* Interactive Review Form */}
        {showReviewForm && (
          <form
            onSubmit={handleReviewSubmit}
            style={{
              background: "#faf5f0",
              border: "1px solid #e6d5c5",
              borderRadius: 10,
              padding: 18,
              marginBottom: 20,
              display: "grid",
              gap: 12,
            }}
          >
            <div>
              <h4 style={{ margin: 0, fontSize: 14, fontWeight: "bold", color: "#3d2e24" }}>
                Viết đánh giá cho {name}
              </h4>
              <p style={{ margin: "4px 0 0", fontSize: 12, color: "#6e5a4f" }}>
                Dành cho khách hàng đã đăng nhập và nhận hàng thành công tại Nari Home.
              </p>
            </div>

            {/* Star selection */}
            <div>
              <label
                style={{
                  display: "block",
                  fontSize: 13,
                  fontWeight: 600,
                  color: "#3d2e24",
                  marginBottom: 6,
                }}
              >
                Đánh giá của bạn:
              </label>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    type="button"
                    key={star}
                    onClick={() => setReviewRating(star)}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      padding: 2,
                      color: star <= reviewRating ? "#b86b4b" : "#d9c5b2",
                    }}
                    title={`${star} sao`}
                    aria-label={`Chọn ${star} sao`}
                  >
                    <Star
                      className="h-6 w-6"
                      fill={star <= reviewRating ? "#b86b4b" : "none"}
                    />
                  </button>
                ))}
                <span style={{ fontSize: 13, color: "#6e5a4f", marginLeft: 8 }}>
                  ({reviewRating} / 5 sao — {STAR_LABELS[reviewRating - 1]})
                </span>
              </div>
            </div>

            {/* Name input */}
            <div>
              <label
                htmlFor="pdp-review-author"
                style={{
                  display: "block",
                  fontSize: 13,
                  fontWeight: 600,
                  color: "#3d2e24",
                  marginBottom: 4,
                }}
              >
                Tên hiển thị (không bắt buộc — mặc định theo tài khoản):
              </label>
              <input
                id="pdp-review-author"
                type="text"
                maxLength={120}
                placeholder="Ví dụ: Nguyễn Minh Thảo"
                value={reviewAuthor}
                onChange={(e) => setReviewAuthor(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid #e6d5c5",
                  background: "#fff",
                  color: "#3d2e24",
                  fontSize: 13,
                  boxSizing: "border-box",
                }}
              />
            </div>

            {/* Comment text */}
            <div>
              <label
                htmlFor="pdp-review-comment"
                style={{
                  display: "block",
                  fontSize: 13,
                  fontWeight: 600,
                  color: "#3d2e24",
                  marginBottom: 4,
                }}
              >
                Nội dung nhận xét (tối thiểu 5 ký tự):
              </label>
              <textarea
                id="pdp-review-comment"
                required
                minLength={5}
                maxLength={2000}
                rows={3}
                placeholder="Hãy chia sẻ trải nghiệm về hiệu quả, mùi hương, kết cấu, độ lành tính của sản phẩm..."
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid #e6d5c5",
                  background: "#fff",
                  color: "#3d2e24",
                  fontSize: 13,
                  boxSizing: "border-box",
                  resize: "vertical",
                }}
              />
            </div>

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={() => setShowReviewForm(false)}
                style={{
                  padding: "7px 16px",
                  borderRadius: 8,
                  border: "1px solid #e6d5c5",
                  background: "#fff",
                  color: "#3d2e24",
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={reviewSubmitting}
                style={{
                  padding: "7px 20px",
                  borderRadius: 8,
                  border: "none",
                  background: "#3d2e24",
                  color: "#faf5f0",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: reviewSubmitting ? "not-allowed" : "pointer",
                  opacity: reviewSubmitting ? 0.7 : 1,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                {reviewSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {reviewSubmitting ? "Đang gửi..." : "Gửi đánh giá"}
              </button>
            </div>
          </form>
        )}

        {reviewNotice && (
          <div
            style={{
              padding: "12px 14px",
              background: reviewNotice.type === "error" ? "#fff5f2" : "#faf5f0",
              border:
                reviewNotice.type === "error"
                  ? "1px solid #e5a999"
                  : "1px solid #d4beaa",
              color: reviewNotice.type === "error" ? "#8c2d19" : "#3d2e24",
              borderRadius: 8,
              fontSize: 13,
              marginBottom: 16,
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
              {reviewNotice.type === "error" ? (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#b86b4b]" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#3d2e24]" />
              )}
              <span role={reviewNotice.type === "error" ? "alert" : "status"}>
                {reviewNotice.text}
              </span>
            </div>
            {reviewNotice.requireLogin && (
              <Link
                href={`/dang-nhap?redirect=${encodeURIComponent(`/san-pham/${slug}`)}`}
                style={{
                  background: "#3d2e24",
                  color: "#faf5f0",
                  padding: "5px 12px",
                  borderRadius: 6,
                  fontSize: 12,
                  fontWeight: 600,
                  textDecoration: "none",
                  whiteSpace: "nowrap",
                }}
              >
                Đăng nhập ngay
              </Link>
            )}
          </div>
        )}

        {/* Rating score & Star breakdown */}
        <div
          className="pdp-rating-summary-grid"
          style={{
            display: "grid",
            gap: 20,
            padding: "16px 20px",
            background: "#faf5f0",
            border: "1px solid #f0e4d8",
            borderRadius: 10,
            alignItems: "center",
            marginBottom: 20,
          }}
        >
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 42, fontWeight: "bold", color: "#b86b4b", lineHeight: 1 }}>
              {ratingSummaryState.average.toFixed(1)}
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                gap: 2,
                color: "#b86b4b",
                margin: "8px 0 6px",
              }}
            >
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className="h-4 w-4"
                  fill={star <= Math.round(ratingSummaryState.average) ? "#b86b4b" : "none"}
                />
              ))}
            </div>
            <div style={{ fontSize: 12, color: "#6e5a4f" }}>
              {ratingSummaryState.totalCount} đánh giá thực tế
            </div>
          </div>

          {/* Star bars */}
          <div style={{ display: "grid", gap: 6 }}>
            {(ratingSummaryState.stars || []).map((s) => {
              const percent =
                ratingSummaryState.totalCount > 0
                  ? (s.count / ratingSummaryState.totalCount) * 100
                  : 0;
              return (
                <div
                  key={s.star}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 12,
                    cursor: "pointer",
                    color: "#3d2e24",
                  }}
                  onClick={() =>
                    setSelectedStarFilter(selectedStarFilter === s.star ? null : s.star)
                  }
                >
                  <span style={{ width: 44, textAlign: "right", fontWeight: 500 }}>
                    {s.star} sao
                  </span>
                  <div
                    style={{
                      flex: 1,
                      height: 8,
                      background: "#e6d5c5",
                      borderRadius: 4,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        width: `${percent}%`,
                        height: "100%",
                        background: "#b86b4b",
                        borderRadius: 4,
                      }}
                    />
                  </div>
                  <span style={{ width: 32, color: "#6e5a4f" }}>{s.count}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Star Filter Pills */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
          <button
            type="button"
            onClick={() => setSelectedStarFilter(null)}
            style={{
              padding: "6px 14px",
              borderRadius: 16,
              fontSize: 12,
              fontWeight: 600,
              border: "1px solid #e6d5c5",
              background: selectedStarFilter === null ? "#3d2e24" : "#fff",
              color: selectedStarFilter === null ? "#faf5f0" : "#3d2e24",
              cursor: "pointer",
            }}
          >
            Tất cả ({ratingSummaryState.totalCount})
          </button>
          {[5, 4, 3, 2, 1].map((star) => {
            const count = ratingSummaryState.stars?.find((s) => s.star === star)?.count || 0;
            return (
              <button
                type="button"
                key={star}
                onClick={() => setSelectedStarFilter(selectedStarFilter === star ? null : star)}
                style={{
                  padding: "6px 14px",
                  borderRadius: 16,
                  fontSize: 12,
                  fontWeight: 500,
                  border: "1px solid #e6d5c5",
                  background: selectedStarFilter === star ? "#3d2e24" : "#fff",
                  color: selectedStarFilter === star ? "#faf5f0" : "#3d2e24",
                  cursor: "pointer",
                }}
              >
                {star} sao ({count})
              </button>
            );
          })}
        </div>

        {/* Review List */}
        <div style={{ display: "grid", gap: 14 }}>
          {filteredReviews.length > 0 ? (
            filteredReviews.map((review) => (
              <div
                key={review.id}
                style={{
                  padding: 16,
                  border: "1px solid #efe2d4",
                  borderRadius: 10,
                  background: "#fff",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 8,
                    marginBottom: 8,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13, color: "#3d2e24" }}>{review.author}</strong>
                    {review.isVerifiedPurchase && (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          fontSize: 11,
                          fontWeight: 600,
                          color: "#3d2e24",
                          background: "#f6ece3",
                          border: "1px solid #e6d5c5",
                          borderRadius: 999,
                          padding: "2px 8px",
                        }}
                      >
                        <BadgeCheck className="h-3.5 w-3.5 text-[#b86b4b]" />
                        Đã mua hàng
                      </span>
                    )}
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 2,
                        color: "#b86b4b",
                      }}
                      aria-label={`${review.rating} trên 5 sao`}
                    >
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          className="h-3.5 w-3.5"
                          fill={star <= review.rating ? "#b86b4b" : "none"}
                        />
                      ))}
                    </span>
                  </div>
                  {review.createdAt && (
                    <span style={{ fontSize: 11, color: "#8c7568" }}>
                      {formatViDate(review.createdAt)}
                    </span>
                  )}
                </div>

                <p style={{ margin: "6px 0", fontSize: 13, color: "#3d2e24", lineHeight: 1.6 }}>
                  {review.comment}
                </p>

                {review.adminReply ? (
                  <div
                    style={{
                      marginTop: 10,
                      padding: "10px 12px",
                      background: "#faf5f0",
                      borderLeft: "3px solid #b86b4b",
                      borderRadius: 6,
                      fontSize: 12,
                      color: "#3d2e24",
                    }}
                  >
                    <strong style={{ display: "block", marginBottom: 4, color: "#3d2e24" }}>
                      Phản hồi từ Nari Home:
                    </strong>
                    <p style={{ margin: 0, lineHeight: 1.5 }}>{review.adminReply}</p>
                  </div>
                ) : (
                  review.answer && (
                    <div
                      style={{
                        marginTop: 10,
                        padding: "10px 12px",
                        background: "#faf5f0",
                        borderLeft: "3px solid #b86b4b",
                        borderRadius: 6,
                        fontSize: 12,
                        color: "#3d2e24",
                      }}
                    >
                      <strong style={{ display: "block", marginBottom: 4, color: "#3d2e24" }}>
                        Phản hồi từ Nari Home:
                      </strong>
                      <div dangerouslySetInnerHTML={{ __html: review.answer }} />
                    </div>
                  )
                )}
              </div>
            ))
          ) : (
            <p style={{ fontSize: 13, color: "#6e5a4f", textAlign: "center", padding: 20 }}>
              {selectedStarFilter === null
                ? "Chưa có đánh giá nào cho sản phẩm này. Hãy là khách hàng đầu tiên chia sẻ trải nghiệm!"
                : "Chưa có đánh giá nào cho mức sao này."}
            </p>
          )}
        </div>
      </section>

      {/* 4. Q&A / COMMENTS SECTION */}
      <section
        aria-label="Hỏi đáp về sản phẩm"
        style={{
          background: "#fff",
          padding: 20,
          borderRadius: 12,
          border: "1px solid #e6d5c5",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            marginBottom: 16,
          }}
        >
          <h3 style={{ fontSize: 16, fontWeight: "bold", margin: 0, color: "#3d2e24" }}>
            Hỏi đáp về sản phẩm ({commentsList.length} câu hỏi)
          </h3>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => setShowQaForm(!showQaForm)}
              style={{
                background: showQaForm ? "#f6ece3" : "#3d2e24",
                color: showQaForm ? "#3d2e24" : "#faf5f0",
                border: "1px solid #3d2e24",
                padding: "7px 16px",
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {showQaForm ? "Đóng câu hỏi" : "Đặt câu hỏi về sản phẩm"}
            </button>
            {officialUrl ? (
              <a
                href={officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  fontSize: 12,
                  color: "#b86b4b",
                  fontWeight: 500,
                  textDecoration: "underline",
                }}
              >
                Nguồn sản phẩm ↗
              </a>
            ) : null}
          </div>
        </div>

        {/* Interactive Q&A Form */}
        {showQaForm && (
          <form
            onSubmit={handleQaSubmit}
            style={{
              background: "#faf5f0",
              border: "1px solid #e6d5c5",
              borderRadius: 10,
              padding: 18,
              marginBottom: 20,
              display: "grid",
              gap: 12,
            }}
          >
            <h4 style={{ margin: 0, fontSize: 14, fontWeight: "bold", color: "#3d2e24" }}>
              Gửi câu hỏi về {name}
            </h4>

            <div>
              <label
                htmlFor="pdp-qa-author"
                style={{
                  display: "block",
                  fontSize: 13,
                  fontWeight: 600,
                  color: "#3d2e24",
                  marginBottom: 4,
                }}
              >
                Họ và tên của bạn:
              </label>
              <input
                id="pdp-qa-author"
                type="text"
                required
                maxLength={120}
                placeholder="Ví dụ: Hoàng Anh"
                value={qaAuthor}
                onChange={(e) => setQaAuthor(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid #e6d5c5",
                  background: "#fff",
                  color: "#3d2e24",
                  fontSize: 13,
                  boxSizing: "border-box",
                }}
              />
            </div>

            <div>
              <label
                htmlFor="pdp-qa-question"
                style={{
                  display: "block",
                  fontSize: 13,
                  fontWeight: 600,
                  color: "#3d2e24",
                  marginBottom: 4,
                }}
              >
                Nội dung câu hỏi thắc mắc (tối thiểu 5 ký tự):
              </label>
              <textarea
                id="pdp-qa-question"
                required
                minLength={5}
                maxLength={1000}
                rows={3}
                placeholder="Ví dụ: Sản phẩm có dùng được cho phụ nữ mang thai không? Thời gian giao hàng ở quận 1 mất bao lâu?..."
                value={qaQuestion}
                onChange={(e) => setQaQuestion(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid #e6d5c5",
                  background: "#fff",
                  color: "#3d2e24",
                  fontSize: 13,
                  boxSizing: "border-box",
                  resize: "vertical",
                }}
              />
            </div>

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={() => setShowQaForm(false)}
                style={{
                  padding: "7px 16px",
                  borderRadius: 8,
                  border: "1px solid #e6d5c5",
                  background: "#fff",
                  color: "#3d2e24",
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={qaSubmitting}
                style={{
                  padding: "7px 20px",
                  borderRadius: 8,
                  border: "none",
                  background: "#3d2e24",
                  color: "#faf5f0",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: qaSubmitting ? "not-allowed" : "pointer",
                  opacity: qaSubmitting ? 0.7 : 1,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                {qaSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {qaSubmitting ? "Đang gửi..." : "Gửi câu hỏi"}
              </button>
            </div>
          </form>
        )}

        <div id="product-questions" />
        {qaNotice && (
          <div
            style={{
              padding: "12px 14px",
              background: qaNotice.type === "error" ? "#fff5f2" : "#faf5f0",
              border:
                qaNotice.type === "error"
                  ? "1px solid #e5a999"
                  : "1px solid #d4beaa",
              color: qaNotice.type === "error" ? "#8c2d19" : "#3d2e24",
              borderRadius: 8,
              fontSize: 13,
              marginBottom: 16,
              display: "flex",
              alignItems: "flex-start",
              gap: 8,
            }}
          >
            {qaNotice.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#b86b4b]" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#3d2e24]" />
            )}
            <span role={qaNotice.type === "error" ? "alert" : "status"}>{qaNotice.text}</span>
          </div>
        )}

        <div style={{ display: "grid", gap: 14 }}>
          {commentsList.length > 0 ? (
            commentsList.map((c) => (
              <div
                key={c.id}
                style={{
                  padding: 16,
                  border: "1px solid #efe2d4",
                  borderRadius: 10,
                  background: "#fff",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 8,
                    marginBottom: 6,
                  }}
                >
                  <strong style={{ fontSize: 13, color: "#3d2e24" }}>{c.author}</strong>
                  {c.createdAt && (
                    <span style={{ fontSize: 11, color: "#8c7568" }}>
                      {formatViDate(c.createdAt)}
                    </span>
                  )}
                </div>
                <p style={{ margin: "6px 0", fontSize: 13, color: "#3d2e24", lineHeight: 1.6 }}>
                  {c.content}
                </p>

                {/* Sub-replies / Official Answer */}
                {c.replies && c.replies.length > 0 && (
                  <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                    {c.replies.map((reply) => (
                      <div
                        key={reply.id}
                        style={{
                          padding: "10px 12px",
                          background: reply.isAdmin ? "#faf5f0" : "#f6ece3",
                          borderLeft: reply.isAdmin ? "3px solid #b86b4b" : "3px solid #d4beaa",
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            marginBottom: 4,
                            flexWrap: "wrap",
                          }}
                        >
                          <strong style={{ color: "#3d2e24" }}>{reply.author}</strong>
                          {reply.isAdmin && (
                            <span
                              style={{
                                background: "#3d2e24",
                                color: "#faf5f0",
                                fontSize: 10,
                                fontWeight: 600,
                                padding: "1px 7px",
                                borderRadius: 999,
                              }}
                            >
                              Quản trị viên
                            </span>
                          )}
                          {reply.createdAt && (
                            <span style={{ fontSize: 11, color: "#8c7568", marginLeft: "auto" }}>
                              {formatViDate(reply.createdAt)}
                            </span>
                          )}
                        </div>
                        <p style={{ margin: 0, color: "#3d2e24", lineHeight: 1.5 }}>
                          {reply.content}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          ) : (
            <p style={{ fontSize: 13, color: "#6e5a4f", textAlign: "center", padding: 20 }}>
              Chưa có câu hỏi nào. Hãy là người đầu tiên đặt câu hỏi về sản phẩm này!
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
