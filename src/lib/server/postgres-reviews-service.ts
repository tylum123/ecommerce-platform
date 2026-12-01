import { randomUUID } from "node:crypto";
import type { CatalogSqlConnection, CatalogSqlDatabase } from "@/lib/server/postgres-catalog-repository";

export type ReviewErrorStatus = 400 | 403 | 404 | 409;

export class ReviewServiceError extends Error {
  readonly code: string;
  readonly status: ReviewErrorStatus;

  constructor(code: string, status: ReviewErrorStatus = 400, message?: string) {
    super(message || code);
    this.name = "ReviewServiceError";
    this.code = code;
    this.status = status;
  }
}

export interface ReviewStarBucket {
  star: 1 | 2 | 3 | 4 | 5;
  count: number;
  description: string;
}

export interface ProductRatingSummary {
  average: number;
  totalCount: number;
  stars: ReviewStarBucket[];
}

export interface ProductReviewRecord {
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

export interface ProductQuestionRecord {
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

export interface ProductReviewsAndQaResult {
  ratingSummary: ProductRatingSummary;
  reviews: ProductReviewRecord[];
  questions: ProductQuestionRecord[];
}

export interface SubmitVerifiedProductReviewInput {
  slug: string;
  userId: string;
  authorName: string;
  rating: number;
  comment: string;
}

export interface SubmitProductQuestionInput {
  slug: string;
  userId?: string | null;
  authorName: string;
  question: string;
}

export interface ReplyAdminReviewOrQuestionInput {
  kind: "review" | "question";
  id: string;
  reply: string;
  actorName: string;
  status?: "published" | "hidden";
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STAR_DESCRIPTIONS: Record<1 | 2 | 3 | 4 | 5, string> = {
  5: "Rất hài lòng",
  4: "Hài lòng",
  3: "Bình thường",
  2: "Không hài lòng",
  1: "Rất tệ",
};

export function createEmptyRatingSummary(): ProductRatingSummary {
  return {
    average: 0,
    totalCount: 0,
    stars: ([5, 4, 3, 2, 1] as const).map((star) => ({
      star,
      count: 0,
      description: STAR_DESCRIPTIONS[star],
    })),
  };
}

function getPgErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const record = error as { code?: unknown; cause?: { code?: unknown } };
  if (typeof record.code === "string") return record.code;
  if (record.cause && typeof record.cause.code === "string") return record.cause.code;
  return null;
}

function isMissingRelationError(error: unknown): boolean {
  return getPgErrorCode(error) === "42P01";
}

function toIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return new Date(0).toISOString();
}

function toNullableIsoString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return toIsoString(value);
}

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function mapReviewRow(row: Record<string, unknown>): ProductReviewRecord {
  return {
    id: String(row.id ?? ""),
    productId: String(row.product_id ?? ""),
    userId: String(row.user_id ?? ""),
    orderId: String(row.order_id ?? ""),
    authorName: String(row.author_name ?? ""),
    rating: Math.trunc(toNumber(row.rating)),
    comment: String(row.comment ?? ""),
    isVerifiedPurchase: Boolean(row.is_verified_purchase),
    status: row.status === "hidden" ? "hidden" : "published",
    adminReply: String(row.admin_reply ?? ""),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapQuestionRow(row: Record<string, unknown>): ProductQuestionRecord {
  return {
    id: String(row.id ?? ""),
    productId: String(row.product_id ?? ""),
    userId: typeof row.user_id === "string" ? row.user_id : null,
    authorName: String(row.author_name ?? ""),
    question: String(row.question ?? ""),
    answer: String(row.answer ?? ""),
    answeredBy: String(row.answered_by ?? ""),
    answeredAt: toNullableIsoString(row.answered_at),
    status: row.status === "hidden" ? "hidden" : "published",
    createdAt: toIsoString(row.created_at),
  };
}

function buildRatingSummaryFromCounts(
  average: number,
  totalCount: number,
  counts: Record<1 | 2 | 3 | 4 | 5, number>,
): ProductRatingSummary {
  return {
    average: totalCount > 0 ? Math.round(average * 100) / 100 : 0,
    totalCount,
    stars: ([5, 4, 3, 2, 1] as const).map((star) => ({
      star,
      count: counts[star] ?? 0,
      description: STAR_DESCRIPTIONS[star],
    })),
  };
}

async function recalculateProductRatingStats(
  connection: CatalogSqlConnection,
  productId: string,
): Promise<ProductRatingSummary> {
  const aggResult = await connection.query(
    `SELECT
       COALESCE(ROUND(AVG(rating)::numeric, 2), 0) AS avg_rating,
       COUNT(*)::bigint AS total_count,
       COUNT(*) FILTER (WHERE rating = 5)::int AS star_5,
       COUNT(*) FILTER (WHERE rating = 4)::int AS star_4,
       COUNT(*) FILTER (WHERE rating = 3)::int AS star_3,
       COUNT(*) FILTER (WHERE rating = 2)::int AS star_2,
       COUNT(*) FILTER (WHERE rating = 1)::int AS star_1
     FROM nari_catalog.product_reviews
     WHERE product_id = $1 AND status = 'published'`,
    [productId],
  );

  const row = aggResult.rows[0] ?? {};
  const totalCount = Math.trunc(toNumber(row.total_count));
  const average = totalCount > 0 ? Math.round(toNumber(row.avg_rating) * 100) / 100 : 0;

  await connection.query(
    `UPDATE nari_catalog.products
     SET observed_rating = $2,
         observed_review_count = $3,
         updated_at = clock_timestamp()
     WHERE id = $1`,
    [productId, totalCount > 0 ? average : null, totalCount],
  );

  return buildRatingSummaryFromCounts(average, totalCount, {
    5: Math.trunc(toNumber(row.star_5)),
    4: Math.trunc(toNumber(row.star_4)),
    3: Math.trunc(toNumber(row.star_3)),
    2: Math.trunc(toNumber(row.star_2)),
    1: Math.trunc(toNumber(row.star_1)),
  });
}

/** Public read of published verified reviews and Q&A for a product slug. Gracefully handles 42P01. */
export async function listProductReviewsAndQa(
  db: CatalogSqlConnection,
  slug: string,
): Promise<ProductReviewsAndQaResult> {
  const cleanSlug = slug.trim();
  if (!cleanSlug) {
    return {
      ratingSummary: createEmptyRatingSummary(),
      reviews: [],
      questions: [],
    };
  }

  try {
    const productRes = await db.query(
      `SELECT id
       FROM nari_catalog.products
       WHERE slug = $1 AND hidden_at IS NULL AND NOT is_demo
       LIMIT 1`,
      [cleanSlug],
    );
    if (productRes.rows.length !== 1) {
      return {
        ratingSummary: createEmptyRatingSummary(),
        reviews: [],
        questions: [],
      };
    }

    const productId = String(productRes.rows[0].id);

    const [reviewsRes, aggRes, questionsRes] = await Promise.all([
      db.query(
        `SELECT id, product_id, user_id, order_id, author_name, rating, comment,
                is_verified_purchase, status, admin_reply, created_at, updated_at
         FROM nari_catalog.product_reviews
         WHERE product_id = $1 AND status = 'published'
         ORDER BY created_at DESC
         LIMIT 100`,
        [productId],
      ),
      db.query(
        `SELECT
           COALESCE(ROUND(AVG(rating)::numeric, 2), 0) AS avg_rating,
           COUNT(*)::bigint AS total_count,
           COUNT(*) FILTER (WHERE rating = 5)::int AS star_5,
           COUNT(*) FILTER (WHERE rating = 4)::int AS star_4,
           COUNT(*) FILTER (WHERE rating = 3)::int AS star_3,
           COUNT(*) FILTER (WHERE rating = 2)::int AS star_2,
           COUNT(*) FILTER (WHERE rating = 1)::int AS star_1
         FROM nari_catalog.product_reviews
         WHERE product_id = $1 AND status = 'published'`,
        [productId],
      ),
      db.query(
        `SELECT id, product_id, user_id, author_name, question, answer,
                answered_by, answered_at, status, created_at
         FROM nari_catalog.product_questions
         WHERE product_id = $1 AND status = 'published'
         ORDER BY created_at DESC
         LIMIT 100`,
        [productId],
      ),
    ]);

    const aggRow = aggRes.rows[0] ?? {};
    const totalCount = Math.trunc(toNumber(aggRow.total_count));
    const average = totalCount > 0 ? toNumber(aggRow.avg_rating) : 0;

    return {
      ratingSummary: buildRatingSummaryFromCounts(average, totalCount, {
        5: Math.trunc(toNumber(aggRow.star_5)),
        4: Math.trunc(toNumber(aggRow.star_4)),
        3: Math.trunc(toNumber(aggRow.star_3)),
        2: Math.trunc(toNumber(aggRow.star_2)),
        1: Math.trunc(toNumber(aggRow.star_1)),
      }),
      reviews: reviewsRes.rows.map(mapReviewRow),
      questions: questionsRes.rows.map(mapQuestionRow),
    };
  } catch (error) {
    if (isMissingRelationError(error)) {
      return {
        ratingSummary: createEmptyRatingSummary(),
        reviews: [],
        questions: [],
      };
    }
    throw error;
  }
}

/**
 * Submit a verified-purchase product review.
 * Enforces a delivered order containing the product, prevents duplicate review per order,
 * and atomically recalculates products.observed_rating and observed_review_count.
 */
export async function submitVerifiedProductReview(
  db: CatalogSqlDatabase,
  input: SubmitVerifiedProductReviewInput,
): Promise<{ review: ProductReviewRecord; ratingSummary: ProductRatingSummary }> {
  const slug = input.slug.trim();
  const userId = input.userId.trim();
  const authorName = input.authorName.trim();
  const comment = input.comment.trim();
  const rating = input.rating;

  if (!slug) {
    throw new ReviewServiceError("REVIEW_PRODUCT_NOT_FOUND", 404, "Không tìm thấy sản phẩm.");
  }
  if (!UUID_PATTERN.test(userId)) {
    throw new ReviewServiceError("REVIEW_USER_INVALID", 400, "Tài khoản đánh giá không hợp lệ.");
  }
  if (authorName.length < 1 || authorName.length > 120) {
    throw new ReviewServiceError("REVIEW_AUTHOR_INVALID", 400, "Vui lòng nhập tên hiển thị hợp lệ.");
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ReviewServiceError("REVIEW_RATING_INVALID", 400, "Điểm đánh giá phải từ 1 đến 5 sao.");
  }
  if (comment.length < 5 || comment.length > 2000) {
    throw new ReviewServiceError(
      "REVIEW_COMMENT_INVALID",
      400,
      "Nội dung đánh giá phải từ 5 đến 2000 ký tự.",
    );
  }

  return db.transaction(async (tx) => {
    const productRes = await tx.query(
      `SELECT id
       FROM nari_catalog.products
       WHERE slug = $1 AND hidden_at IS NULL AND NOT is_demo
       FOR UPDATE`,
      [slug],
    );
    if (productRes.rows.length !== 1) {
      throw new ReviewServiceError("REVIEW_PRODUCT_NOT_FOUND", 404, "Không tìm thấy sản phẩm.");
    }
    const productId = String(productRes.rows[0].id);

    const eligibleRes = await tx.query(
      `SELECT o.id AS order_id,
              (r.id IS NOT NULL) AS already_reviewed
       FROM nari_orders.orders o
       INNER JOIN nari_orders.order_items oi ON oi.order_id = o.id
       LEFT JOIN nari_catalog.product_reviews r
         ON r.order_id = o.id AND r.product_id = $2 AND r.user_id = $1::uuid
       WHERE o.user_id = $1::uuid
         AND o.status = 'delivered'
         AND oi.product_id = $2
       ORDER BY (r.id IS NULL) DESC, o.updated_at DESC, o.created_at DESC
       LIMIT 1`,
      [userId, productId],
    );

    if (eligibleRes.rows.length === 0) {
      throw new ReviewServiceError(
        "REVIEW_PURCHASE_REQUIRED",
        403,
        "Bạn chỉ có thể đánh giá sau khi đơn hàng chứa sản phẩm này đã giao thành công.",
      );
    }

    if (eligibleRes.rows[0].already_reviewed === true) {
      throw new ReviewServiceError(
        "REVIEW_ALREADY_SUBMITTED",
        409,
        "Bạn đã gửi đánh giá cho sản phẩm này trong đơn hàng đã mua.",
      );
    }

    const orderId = String(eligibleRes.rows[0].order_id);
    const reviewId = `rev-${randomUUID()}`;

    let insertedRow: Record<string, unknown>;
    try {
      const insertRes = await tx.query(
        `INSERT INTO nari_catalog.product_reviews (
           id, product_id, user_id, order_id, author_name, rating, comment, is_verified_purchase, status
         )
         VALUES ($1, $2, $3::uuid, $4, $5, $6, $7, true, 'published')
         RETURNING id, product_id, user_id, order_id, author_name, rating, comment,
                   is_verified_purchase, status, admin_reply, created_at, updated_at`,
        [reviewId, productId, userId, orderId, authorName, rating, comment],
      );
      insertedRow = insertRes.rows[0];
    } catch (error) {
      if (getPgErrorCode(error) === "23505") {
        throw new ReviewServiceError(
          "REVIEW_ALREADY_SUBMITTED",
          409,
          "Bạn đã gửi đánh giá cho sản phẩm này trong đơn hàng đã mua.",
        );
      }
      throw error;
    }

    const ratingSummary = await recalculateProductRatingStats(tx, productId);
    return {
      review: mapReviewRow(insertedRow),
      ratingSummary,
    };
  });
}

/** Submit a public product question (guest or signed-in user). */
export async function submitProductQuestion(
  db: CatalogSqlConnection,
  input: SubmitProductQuestionInput,
): Promise<ProductQuestionRecord> {
  const slug = input.slug.trim();
  const authorName = input.authorName.trim();
  const question = input.question.trim();
  const userId = input.userId?.trim() || null;

  if (!slug) {
    throw new ReviewServiceError("REVIEW_PRODUCT_NOT_FOUND", 404, "Không tìm thấy sản phẩm.");
  }
  if (userId && !UUID_PATTERN.test(userId)) {
    throw new ReviewServiceError("REVIEW_USER_INVALID", 400, "Tài khoản không hợp lệ.");
  }
  if (authorName.length < 1 || authorName.length > 120) {
    throw new ReviewServiceError("QUESTION_AUTHOR_INVALID", 400, "Vui lòng nhập tên của bạn.");
  }
  if (question.length < 5 || question.length > 1000) {
    throw new ReviewServiceError(
      "QUESTION_CONTENT_INVALID",
      400,
      "Nội dung câu hỏi phải từ 5 đến 1000 ký tự.",
    );
  }

  const productRes = await db.query(
    `SELECT id
     FROM nari_catalog.products
     WHERE slug = $1 AND hidden_at IS NULL AND NOT is_demo
     LIMIT 1`,
    [slug],
  );
  if (productRes.rows.length !== 1) {
    throw new ReviewServiceError("REVIEW_PRODUCT_NOT_FOUND", 404, "Không tìm thấy sản phẩm.");
  }

  const productId = String(productRes.rows[0].id);
  const questionId = `qa-${randomUUID()}`;

  const insertRes = await db.query(
    `INSERT INTO nari_catalog.product_questions (
       id, product_id, user_id, author_name, question, status
     )
     VALUES ($1, $2, $3::uuid, $4, $5, 'published')
     RETURNING id, product_id, user_id, author_name, question, answer,
               answered_by, answered_at, status, created_at`,
    [questionId, productId, userId, authorName, question],
  );

  return mapQuestionRow(insertRes.rows[0]);
}

/** Staff/admin reply or moderation update for a product review or Q&A entry. */
export async function replyAdminReviewOrQuestion(
  db: CatalogSqlDatabase,
  input: ReplyAdminReviewOrQuestionInput,
): Promise<
  | { kind: "review"; review: ProductReviewRecord; ratingSummary: ProductRatingSummary }
  | { kind: "question"; question: ProductQuestionRecord }
> {
  const id = input.id.trim();
  const reply = input.reply.trim();
  const actorName = input.actorName.trim();
  const nextStatus = input.status;

  if (!id) {
    throw new ReviewServiceError("FEEDBACK_ID_REQUIRED", 400, "Thiếu mã đánh giá hoặc câu hỏi.");
  }
  if (reply.length > 2000) {
    throw new ReviewServiceError("FEEDBACK_REPLY_TOO_LONG", 400, "Nội dung phản hồi tối đa 2000 ký tự.");
  }
  if (!actorName) {
    throw new ReviewServiceError("FEEDBACK_ACTOR_REQUIRED", 400, "Thiếu thông tin người phản hồi.");
  }
  if (nextStatus !== undefined && nextStatus !== "published" && nextStatus !== "hidden") {
    throw new ReviewServiceError("FEEDBACK_STATUS_INVALID", 400, "Trạng thái hiển thị không hợp lệ.");
  }

  if (input.kind === "review") {
    return db.transaction(async (tx) => {
      const existingRes = await tx.query(
        `SELECT id, product_id, status
         FROM nari_catalog.product_reviews
         WHERE id = $1
         FOR UPDATE`,
        [id],
      );
      if (existingRes.rows.length !== 1) {
        throw new ReviewServiceError("REVIEW_NOT_FOUND", 404, "Không tìm thấy đánh giá.");
      }

      const productId = String(existingRes.rows[0].product_id);
      const effectiveStatus = nextStatus ?? (existingRes.rows[0].status === "hidden" ? "hidden" : "published");

      const updatedRes = await tx.query(
        `UPDATE nari_catalog.product_reviews
         SET admin_reply = $2,
             status = $3,
             updated_at = clock_timestamp()
         WHERE id = $1
         RETURNING id, product_id, user_id, order_id, author_name, rating, comment,
                   is_verified_purchase, status, admin_reply, created_at, updated_at`,
        [id, reply, effectiveStatus],
      );

      const ratingSummary = await recalculateProductRatingStats(tx, productId);
      return {
        kind: "review",
        review: mapReviewRow(updatedRes.rows[0]),
        ratingSummary,
      };
    });
  }

  const updatedRes = await db.query(
    `UPDATE nari_catalog.product_questions
     SET answer = $2,
         answered_by = $3,
         answered_at = CASE WHEN $2 <> '' THEN clock_timestamp() ELSE answered_at END,
         status = COALESCE($4, status)
     WHERE id = $1
     RETURNING id, product_id, user_id, author_name, question, answer,
               answered_by, answered_at, status, created_at`,
    [id, reply, actorName, nextStatus ?? null],
  );

  if (updatedRes.rows.length !== 1) {
    throw new ReviewServiceError("QUESTION_NOT_FOUND", 404, "Không tìm thấy câu hỏi.");
  }

  return {
    kind: "question",
    question: mapQuestionRow(updatedRes.rows[0]),
  };
}

export interface AdminFeedbackReviewItem extends ProductReviewRecord {
  productSlug: string;
  productName: string;
  productSku: string;
}

export interface AdminFeedbackQuestionItem extends ProductQuestionRecord {
  productSlug: string;
  productName: string;
  productSku: string;
}

export interface ListAdminProductFeedbackResult {
  reviews: AdminFeedbackReviewItem[];
  questions: AdminFeedbackQuestionItem[];
  counts: {
    totalReviews: number;
    unansweredReviews: number;
    totalQuestions: number;
    unansweredQuestions: number;
  };
}

/** List product reviews & Q&A across catalog for Admin/CSKH moderation queues. */
export async function listAdminProductFeedback(
  db: CatalogSqlDatabase,
  filters?: {
    kind?: "all" | "review" | "question";
    status?: "all" | "published" | "hidden";
    unansweredOnly?: boolean;
    search?: string;
    limit?: number;
  },
): Promise<ListAdminProductFeedbackResult> {
  const kind = filters?.kind || "all";
  const status = filters?.status || "all";
  const unansweredOnly = Boolean(filters?.unansweredOnly);
  const search = (filters?.search || "").trim();
  const limit = Number.isFinite(filters?.limit)
    ? Math.min(200, Math.max(1, Math.floor(filters!.limit!)))
    : 100;

  let reviews: AdminFeedbackReviewItem[] = [];
  let questions: AdminFeedbackQuestionItem[] = [];

  try {
    if (kind === "all" || kind === "review") {
      const reviewConditions: string[] = [];
      const reviewValues: unknown[] = [];
      if (status === "published" || status === "hidden") {
        reviewValues.push(status);
        reviewConditions.push(`r.status = $${reviewValues.length}`);
      }
      if (unansweredOnly) {
        reviewConditions.push(`btrim(COALESCE(r.admin_reply, '')) = ''`);
      }
      if (search) {
        reviewValues.push(`%${search}%`);
        const idx = reviewValues.length;
        reviewConditions.push(
          `(p.name ILIKE $${idx} OR p.sku ILIKE $${idx} OR r.author_name ILIKE $${idx} OR r.comment ILIKE $${idx})`,
        );
      }
      reviewValues.push(limit);
      const whereClause = reviewConditions.length > 0 ? `WHERE ${reviewConditions.join(" AND ")}` : "";
      const res = await db.query(
        `SELECT r.id, r.product_id, r.user_id, r.order_id, r.author_name, r.rating, r.comment,
                r.is_verified_purchase, r.status, r.admin_reply, r.created_at, r.updated_at,
                p.slug AS product_slug, p.name AS product_name, p.sku AS product_sku
         FROM nari_catalog.product_reviews r
         JOIN nari_catalog.products p ON p.id = r.product_id
         ${whereClause}
         ORDER BY r.created_at DESC
         LIMIT $${reviewValues.length}`,
        reviewValues,
      );
      reviews = res.rows.map((row) => ({
        ...mapReviewRow(row),
        productSlug: String(row.product_slug ?? ""),
        productName: String(row.product_name ?? ""),
        productSku: String(row.product_sku ?? ""),
      }));
    }

    if (kind === "all" || kind === "question") {
      const qConditions: string[] = [];
      const qValues: unknown[] = [];
      if (status === "published" || status === "hidden") {
        qValues.push(status);
        qConditions.push(`q.status = $${qValues.length}`);
      }
      if (unansweredOnly) {
        qConditions.push(`btrim(COALESCE(q.answer, '')) = ''`);
      }
      if (search) {
        qValues.push(`%${search}%`);
        const idx = qValues.length;
        qConditions.push(
          `(p.name ILIKE $${idx} OR p.sku ILIKE $${idx} OR q.author_name ILIKE $${idx} OR q.question ILIKE $${idx})`,
        );
      }
      qValues.push(limit);
      const whereClause = qConditions.length > 0 ? `WHERE ${qConditions.join(" AND ")}` : "";
      const res = await db.query(
        `SELECT q.id, q.product_id, q.user_id, q.author_name, q.question, q.answer,
                q.answered_by, q.answered_at, q.status, q.created_at,
                p.slug AS product_slug, p.name AS product_name, p.sku AS product_sku
         FROM nari_catalog.product_questions q
         JOIN nari_catalog.products p ON p.id = q.product_id
         ${whereClause}
         ORDER BY q.created_at DESC
         LIMIT $${qValues.length}`,
        qValues,
      );
      questions = res.rows.map((row) => ({
        ...mapQuestionRow(row),
        productSlug: String(row.product_slug ?? ""),
        productName: String(row.product_name ?? ""),
        productSku: String(row.product_sku ?? ""),
      }));
    }
  } catch (error) {
    const sqlCode = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (sqlCode === "42P01") {
      return {
        reviews: [],
        questions: [],
        counts: { totalReviews: 0, unansweredReviews: 0, totalQuestions: 0, unansweredQuestions: 0 },
      };
    }
    throw error;
  }

  return {
    reviews,
    questions,
    counts: {
      totalReviews: reviews.length,
      unansweredReviews: reviews.filter((r) => !r.adminReply.trim()).length,
      totalQuestions: questions.length,
      unansweredQuestions: questions.filter((q) => !q.answer.trim()).length,
    },
  };
}
