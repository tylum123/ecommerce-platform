"use client";

import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="vi">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "#faf5f0",
          color: "#1e1b18",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: 460,
            width: "100%",
            background: "#ffffff",
            border: "1px solid #e6d5c5",
            borderRadius: 16,
            padding: "32px 24px",
            textAlign: "center",
          }}
        >
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: "0.14em",
              color: "#9e7656",
              textTransform: "uppercase",
            }}
          >
            NARI HOME
          </div>
          <h1 style={{ margin: "12px 0 8px", fontSize: 24, color: "#3d2e24" }}>
            Hệ thống đang tạm gián đoạn
          </h1>
          <p style={{ margin: "0 0 20px", fontSize: 14, lineHeight: 1.6, color: "#6e5a4f" }}>
            Vui lòng thử tải lại trang. Nếu sự cố tiếp diễn, hãy liên hệ CSKH Nari Home qua hotline 1800 6324.
          </p>
          {error?.digest && (
            <p style={{ margin: "0 0 18px", fontSize: 12, color: "#8c786a", fontFamily: "monospace" }}>
              Mã sự cố: {error.digest}
            </p>
          )}
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                border: 0,
                borderRadius: 10,
                background: "#b86b4b",
                color: "#ffffff",
                padding: "10px 18px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Thử tải lại
            </button>
            <Link
              href="/"
              style={{
                borderRadius: 10,
                border: "1px solid #d4beaa",
                background: "#faf5f0",
                color: "#3d2e24",
                padding: "10px 18px",
                fontSize: 13,
                fontWeight: 700,
                textDecoration: "none",
              }}
            >
              Về trang chủ
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
