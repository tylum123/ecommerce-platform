"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Heart } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ensureWishlistLoaded,
  isSlugInWishlist,
  subscribeWishlist,
  toggleWishlistSlug,
} from "@/lib/wishlist-client";

export interface WishlistButtonProps {
  slug: string;
  productName: string;
  variant?: "icon" | "button";
  className?: string;
}

export function WishlistButton({
  slug,
  productName,
  variant = "icon",
  className,
}: WishlistButtonProps) {
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const saved = useSyncExternalStore(
    subscribeWishlist,
    () => isSlugInWishlist(slug),
    () => false,
  );

  useEffect(() => {
    void ensureWishlistLoaded();
  }, []);

  const handleToggle = async (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (pending) return;

    setPending(true);
    setFeedback(null);
    try {
      const result = await toggleWishlistSlug(slug);
      if (result.requireLogin) {
        setFeedback(result.message || "Vui lòng đăng nhập để lưu sản phẩm yêu thích.");
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("nari-open-account"));
        }
        return;
      }
      if (!result.ok && result.message) {
        setFeedback(result.message);
      }
    } finally {
      setPending(false);
    }
  };

  const ariaLabel = saved
    ? `Bỏ ${productName} khỏi danh sách yêu thích`
    : `Lưu ${productName} vào danh sách yêu thích`;
  const titleText = feedback || (saved ? "Đã yêu thích" : "Thêm vào yêu thích");

  if (variant === "button") {
    return (
      <button
        type="button"
        onClick={handleToggle}
        disabled={pending}
        aria-pressed={saved}
        aria-label={ariaLabel}
        title={titleText}
        className={cn(
          "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[5px] border px-4 py-[10px] text-[13px] font-bold transition-colors disabled:opacity-60",
          saved
            ? "border-[#b86b4b] bg-[#fbf0ea] text-[#b86b4b]"
            : "border-[#d4beaa] bg-white text-[#3d2e24] hover:border-[#b86b4b] hover:bg-[#faf5f0]",
          className,
        )}
      >
        <Heart
          size={16}
          strokeWidth={2}
          color={saved ? "#b86b4b" : "#6e5a4f"}
          fill={saved ? "#b86b4b" : "none"}
          aria-hidden="true"
        />
        <span>{saved ? "Đã yêu thích" : "Yêu thích"}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      disabled={pending}
      aria-pressed={saved}
      aria-label={ariaLabel}
      title={titleText}
      className={cn(
        "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#ebd6c4] bg-white/90 shadow-sm backdrop-blur-[2px] transition-colors hover:border-[#b86b4b] hover:bg-[#fbf0ea] disabled:opacity-60",
        className,
      )}
    >
      <Heart
        size={15}
        strokeWidth={2}
        color={saved ? "#b86b4b" : "#6e5a4f"}
        fill={saved ? "#b86b4b" : "none"}
        aria-hidden="true"
      />
    </button>
  );
}
