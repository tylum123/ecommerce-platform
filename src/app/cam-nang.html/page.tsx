"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BookOpen, Clock, Sparkles, User } from "lucide-react";
import { Header } from "@/components/sites/nari/header";
import { Footer } from "@/components/sites/nari/footer";
import {
  BEAUTY_GUIDE_ARTICLES,
  BEAUTY_GUIDE_TOPICS,
} from "@/lib/support-stores";

export default function CamNangPage() {
  const [selectedTopic, setSelectedTopic] = useState<string>("Tất cả");

  const filteredArticles = BEAUTY_GUIDE_ARTICLES.filter((item) => {
    if (selectedTopic === "Tất cả") return true;
    return item.topic === selectedTopic;
  });

  return (
    <>
      <Header />
      <main className="wrap" style={{ paddingTop: "14px", paddingBottom: "40px" }}>
        <div className="breadcrumbs">
          <Link href="/">Trang chủ</Link> › Cẩm nang làm đẹp &amp; Chăm sóc da
        </div>

        {/* Luxury Silk Editorial Hero */}
        <section
          style={{
            background: "linear-gradient(135deg, #3d2e24 0%, #5c3d2e 60%, #b86b4b 100%)",
            color: "#faf5f0",
            padding: "32px 28px",
            borderRadius: "10px",
            marginBottom: "22px",
            boxShadow: "0 4px 16px rgba(61, 46, 36, 0.14)",
          }}
        >
          <span
            style={{
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "1.2px",
              textTransform: "uppercase",
              background: "rgba(250, 245, 240, 0.16)",
              border: "1px solid rgba(250, 245, 240, 0.25)",
              padding: "4px 12px",
              borderRadius: "20px",
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              marginBottom: "12px",
            }}
          >
            <Sparkles size={13} />
            Cẩm nang mỹ phẩm chính hãng
          </span>
          <h1 style={{ fontSize: "26px", fontWeight: 800, margin: "0 0 10px", lineHeight: 1.3 }}>
            Cẩm Nang Chăm Sóc Da &amp; Mỹ Phẩm Nari Home
          </h1>
          <p
            style={{
              fontSize: "14px",
              lineHeight: 1.65,
              color: "#f6ece3",
              margin: 0,
              maxWidth: "780px",
            }}
          >
            Kiến thức chăm sóc da khoa học, hướng dẫn chọn lựa mỹ phẩm chính hãng và gợi ý xây dựng chu trình dưỡng da tối ưu cho từng loại da từ Nari Home.
          </p>
        </section>

        {/* Topic Filter Pills */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "8px",
            background: "#ffffff",
            padding: "14px 18px",
            borderRadius: "8px",
            border: "1px solid #ebd6c4",
            marginBottom: "24px",
          }}
        >
          {BEAUTY_GUIDE_TOPICS.map((topic) => {
            const count =
              topic === "Tất cả"
                ? BEAUTY_GUIDE_ARTICLES.length
                : BEAUTY_GUIDE_ARTICLES.filter((a) => a.topic === topic).length;
            const isActive = selectedTopic === topic;
            return (
              <button
                key={topic}
                type="button"
                onClick={() => setSelectedTopic(topic)}
                style={{
                  padding: "7px 14px",
                  borderRadius: "20px",
                  border: isActive ? "1px solid #3d2e24" : "1px solid #ebd6c4",
                  background: isActive ? "#3d2e24" : "#faf5f0",
                  color: isActive ? "#ffffff" : "#3d2e24",
                  fontSize: "13px",
                  fontWeight: isActive ? 700 : 500,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  transition: "all 0.15s ease",
                }}
              >
                <span>{topic}</span>
                <span
                  style={{
                    fontSize: "11px",
                    background: isActive ? "rgba(255,255,255,0.22)" : "#ebd6c4",
                    color: isActive ? "#ffffff" : "#3d2e24",
                    padding: "1px 7px",
                    borderRadius: "10px",
                    fontWeight: 600,
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Articles Grid */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
            gap: "20px",
            marginBottom: "36px",
          }}
        >
          {filteredArticles.map((article) => (
            <article
              key={article.slug}
              style={{
                background: "#ffffff",
                borderRadius: "8px",
                border: "1px solid #ebd6c4",
                overflow: "hidden",
                display: "flex",
                flexDirection: "column",
                boxShadow: "0 1px 4px rgba(61, 46, 36, 0.05)",
              }}
            >
              <Link
                href={`/cam-nang/${article.slug}`}
                style={{
                  position: "relative",
                  display: "block",
                  width: "100%",
                  height: "176px",
                  background: "#faf5f0",
                }}
              >
                <Image
                  src={article.image}
                  alt={article.title}
                  fill
                  style={{ objectFit: "cover" }}
                  unoptimized
                />
                <span
                  style={{
                    position: "absolute",
                    top: "10px",
                    left: "10px",
                    background: "#3d2e24",
                    color: "#faf5f0",
                    fontSize: "11px",
                    fontWeight: 700,
                    padding: "4px 9px",
                    borderRadius: "4px",
                  }}
                >
                  {article.topic}
                </span>
              </Link>

              <div style={{ padding: "16px", flex: 1, display: "flex", flexDirection: "column" }}>
                <div
                  style={{
                    fontSize: "11px",
                    color: "#6e5a4f",
                    marginBottom: "8px",
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                    <User size={12} /> {article.author}
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                    <Clock size={12} /> {article.readTime}
                  </span>
                </div>

                <h2
                  style={{
                    fontSize: "15px",
                    fontWeight: 700,
                    lineHeight: 1.4,
                    margin: "0 0 8px",
                    color: "#3d2e24",
                  }}
                >
                  <Link
                    href={`/cam-nang/${article.slug}`}
                    style={{ color: "inherit", textDecoration: "none" }}
                  >
                    {article.title}
                  </Link>
                </h2>

                <p
                  style={{
                    fontSize: "12.5px",
                    color: "#5b4a40",
                    lineHeight: 1.55,
                    margin: "0 0 14px",
                    display: "-webkit-box",
                    WebkitLineClamp: 3,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                    flex: 1,
                  }}
                >
                  {article.summary}
                </p>

                <div
                  style={{
                    borderTop: "1px solid #f0e6dc",
                    paddingTop: "12px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <Link
                    href={`/cam-nang/${article.slug}`}
                    style={{
                      color: "#b86b4b",
                      fontWeight: 700,
                      fontSize: "12px",
                      textDecoration: "none",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    Đọc chi tiết <ArrowRight size={13} />
                  </Link>
                  <Link
                    href={article.relatedCategory.href}
                    style={{
                      fontSize: "11px",
                      background: "#faf5f0",
                      color: "#3d2e24",
                      border: "1px solid #ebd6c4",
                      padding: "4px 8px",
                      borderRadius: "4px",
                      fontWeight: 600,
                      textDecoration: "none",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <BookOpen size={11} />
                    {article.relatedCategory.name}
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      </main>
      <Footer />
    </>
  );
}
