import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Calendar, Clock, ShoppingBag, Tag, User } from "lucide-react";
import { Header } from "@/components/sites/nari/header";
import { Footer } from "@/components/sites/nari/footer";
import {
  BEAUTY_GUIDE_ARTICLES,
  getBeautyGuideBySlug,
} from "@/lib/support-stores";
import { readStorefrontCatalog } from "@/lib/server/live-catalog-store";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const article = getBeautyGuideBySlug(slug);
  if (!article) {
    return {
      title: "Không tìm thấy bài viết | Cẩm nang Nari Home",
      robots: { index: false, follow: false },
    };
  }

  return {
    title: `${article.title} | Cẩm nang Nari Home`,
    description: article.summary,
    openGraph: {
      type: "article",
      locale: "vi_VN",
      siteName: "Nari Home",
      title: article.title,
      description: article.summary,
      images: [{ url: article.image, width: 1200, height: 630, alt: article.title }],
    },
  };
}

export default async function CamNangArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const article = getBeautyGuideBySlug(slug);
  if (!article) {
    notFound();
  }

  const liveCatalog = await readStorefrontCatalog();
  const relatedArticles = BEAUTY_GUIDE_ARTICLES.filter(
    (item) => item.slug !== article.slug,
  ).slice(0, 3);

  return (
    <>
      <Header liveCatalog={liveCatalog} />
      <main className="wrap" style={{ paddingTop: "14px", paddingBottom: "48px" }}>
        <div className="breadcrumbs">
          <Link href="/">Trang chủ</Link> ›{" "}
          <Link href="/cam-nang.html">Cẩm nang làm đẹp</Link> › {article.title}
        </div>

        <article
          style={{
            background: "#ffffff",
            border: "1px solid #ebd6c4",
            borderRadius: "10px",
            padding: "28px",
            maxWidth: "880px",
            margin: "0 auto 32px",
            boxShadow: "0 2px 10px rgba(61, 46, 36, 0.05)",
          }}
        >
          <div style={{ marginBottom: "14px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
            <span
              style={{
                background: "#faf5f0",
                color: "#3d2e24",
                border: "1px solid #ebd6c4",
                fontSize: "12px",
                fontWeight: 700,
                padding: "4px 12px",
                borderRadius: "16px",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
              }}
            >
              <Tag size={12} color="#b86b4b" />
              {article.topic}
            </span>

            <Link
              href="/cam-nang.html"
              style={{
                fontSize: "12.5px",
                fontWeight: 600,
                color: "#b86b4b",
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              <ArrowLeft size={14} /> Quay lại Cẩm nang
            </Link>
          </div>

          <h1
            style={{
              fontSize: "26px",
              fontWeight: 800,
              lineHeight: 1.35,
              color: "#3d2e24",
              margin: "0 0 12px",
            }}
          >
            {article.title}
          </h1>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "16px",
              fontSize: "12.5px",
              color: "#6e5a4f",
              paddingBottom: "16px",
              borderBottom: "1px solid #f0e6dc",
              marginBottom: "20px",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
              <User size={14} color="#b86b4b" />
              <strong>{article.author}</strong>
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
              <Calendar size={14} color="#b86b4b" />
              {article.date}
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
              <Clock size={14} color="#b86b4b" />
              {article.readTime}
            </span>
          </div>

          <div
            style={{
              position: "relative",
              width: "100%",
              height: "320px",
              borderRadius: "8px",
              overflow: "hidden",
              marginBottom: "22px",
              background: "#faf5f0",
            }}
          >
            <Image
              src={article.image}
              alt={article.title}
              fill
              priority
              unoptimized
              style={{ objectFit: "cover" }}
            />
          </div>

          {/* Summary callout */}
          <div
            style={{
              background: "#faf5f0",
              borderLeft: "4px solid #b86b4b",
              padding: "14px 18px",
              borderRadius: "0 6px 6px 0",
              fontSize: "14px",
              lineHeight: 1.65,
              color: "#3d2e24",
              marginBottom: "24px",
            }}
          >
            {article.summary}
          </div>

          {/* Article body sections */}
          <div style={{ display: "grid", gap: "22px", color: "#3d2e24", fontSize: "14.5px", lineHeight: 1.75 }}>
            {article.sections.map((section) => (
              <section key={section.heading}>
                <h2
                  style={{
                    fontSize: "18px",
                    fontWeight: 700,
                    color: "#3d2e24",
                    margin: "0 0 10px",
                  }}
                >
                  {section.heading}
                </h2>
                {section.paragraphs.map((paragraph, idx) => (
                  <p key={idx} style={{ margin: "0 0 10px", color: "#4a3b32" }}>
                    {paragraph}
                  </p>
                ))}
                {section.bullets && section.bullets.length > 0 && (
                  <ul
                    style={{
                      margin: "8px 0 0",
                      paddingLeft: "20px",
                      display: "grid",
                      gap: "8px",
                      color: "#4a3b32",
                    }}
                  >
                    {section.bullets.map((bullet, idx) => (
                      <li key={idx}>{bullet}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

          {/* Storefront Shopping CTA Card */}
          <div
            style={{
              marginTop: "28px",
              padding: "18px 20px",
              borderRadius: "8px",
              background: "#faf5f0",
              border: "1px solid #ebd6c4",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
            }}
          >
            <div>
              <div style={{ fontSize: "11px", fontWeight: 700, color: "#b86b4b", textTransform: "uppercase", letterSpacing: "0.6px" }}>
                Gợi ý mua sắm chính hãng tại Nari Home
              </div>
              <strong style={{ fontSize: "15px", color: "#3d2e24", display: "block", marginTop: "4px" }}>
                {article.relatedCategory.name}
              </strong>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              <Link
                href={article.relatedCategory.href}
                style={{
                  background: "#3d2e24",
                  color: "#ffffff",
                  padding: "8px 16px",
                  borderRadius: "5px",
                  fontSize: "12.5px",
                  fontWeight: 700,
                  textDecoration: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <ShoppingBag size={14} />
                Xem danh mục
              </Link>
              {article.relatedQuery && (
                <Link
                  href={article.relatedQuery.href}
                  style={{
                    background: "#b86b4b",
                    color: "#ffffff",
                    padding: "8px 16px",
                    borderRadius: "5px",
                    fontSize: "12.5px",
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  {article.relatedQuery.label}
                </Link>
              )}
            </div>
          </div>
        </article>

        {/* Related Articles */}
        <section style={{ maxWidth: "880px", margin: "0 auto" }}>
          <h2
            style={{
              fontSize: "18px",
              fontWeight: 700,
              color: "#3d2e24",
              margin: "0 0 14px",
            }}
          >
            Bài viết cùng chuyên mục Cẩm nang Nari Home
          </h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))",
              gap: "16px",
            }}
          >
            {relatedArticles.map((other) => (
              <Link
                key={other.slug}
                href={`/cam-nang/${other.slug}`}
                style={{
                  background: "#ffffff",
                  border: "1px solid #ebd6c4",
                  borderRadius: "8px",
                  padding: "16px",
                  textDecoration: "none",
                  color: "#3d2e24",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "10px",
                }}
              >
                <div>
                  <span
                    style={{
                      display: "inline-block",
                      fontSize: "11px",
                      fontWeight: 700,
                      color: "#b86b4b",
                      marginBottom: "6px",
                    }}
                  >
                    {other.topic}
                  </span>
                  <h3 style={{ fontSize: "14px", fontWeight: 700, margin: "0 0 6px", lineHeight: 1.4 }}>
                    {other.title}
                  </h3>
                  <p style={{ fontSize: "12px", color: "#6e5a4f", margin: 0, lineHeight: 1.5 }}>
                    {other.summary}
                  </p>
                </div>
                <span
                  style={{
                    fontSize: "12px",
                    fontWeight: 700,
                    color: "#b86b4b",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  Đọc bài viết <ArrowRight size={13} />
                </span>
              </Link>
            ))}
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
