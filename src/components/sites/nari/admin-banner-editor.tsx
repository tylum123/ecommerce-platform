"use client";

import { useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ImageIcon,
  ImageOff,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import type { LiveBannerItem, LiveCatalogOverridesState } from "@/lib/live-catalog";
import { EmptyStateCard, SectionCard, StatusBadge } from "@/components/sites/nari/portal/portal-ui";

type Banners = LiveCatalogOverridesState["banners"];
type BannerGroup = keyof Banners;

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BANNER_IMAGE_BYTES = 5 * 1024 * 1024;

const inputClass =
  "mt-1.5 w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/50 px-3.5 py-2 text-sm font-normal text-[#1e1b18] placeholder:text-[#9c877a] transition focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15 disabled:cursor-not-allowed disabled:bg-[#f6ece3]/60 disabled:opacity-70";

function createBannerId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `banner-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function validUrl(value: string): boolean {
  if (!value || value.length > 2048) return false;
  if ([...value].some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)) {
    return false;
  }
  if (value.startsWith("/") && !value.startsWith("//") && !value.includes("\\")) {
    return true;
  }
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function BannerImagePreview({
  src,
  alt,
  group,
}: {
  src: string;
  alt: string;
  group: BannerGroup;
}) {
  const trimmedSrc = src.trim();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const aspectClass = group === "heroSlides" ? "aspect-[16/5]" : "aspect-[16/9]";
  const ratioHint = group === "heroSlides" ? "Tỉ lệ khuyên dùng 16:5" : "Tỉ lệ khuyên dùng 16:9";
  const hasBrokenImage = Boolean(trimmedSrc) && failedSrc === trimmedSrc;
  const canPreview = Boolean(trimmedSrc) && !hasBrokenImage;

  return (
    <div className="w-full shrink-0 sm:w-52">
      <div
        className={`relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-[#e6d5c5] bg-[#faf5f0] ${aspectClass}`}
      >
        {canPreview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={trimmedSrc}
            alt={alt.trim() || "Xem trước banner"}
            onError={() => setFailedSrc(trimmedSrc)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 px-2 text-center text-[#9e7656]">
            {hasBrokenImage ? (
              <ImageOff className="h-5 w-5 text-[#b86b4b]" aria-hidden="true" />
            ) : (
              <ImageIcon className="h-5 w-5" aria-hidden="true" />
            )}
            <span className="text-[11px] font-medium leading-tight text-[#7c685c]">
              {hasBrokenImage ? "Không tải được ảnh" : "Chưa có ảnh xem trước"}
            </span>
          </div>
        )}
      </div>
      <p className="mt-1.5 text-[11px] text-[#8c7568]">{ratioHint}</p>
    </div>
  );
}

export function AdminBannerEditor({
  initialBanners,
  serverSyncVersion = 0,
  disabled,
  onSave,
}: {
  initialBanners: Banners;
  serverSyncVersion?: number;
  disabled: boolean;
  onSave: (banners: Banners) => Promise<void>;
}) {
  const [banners, setBanners] = useState(initialBanners);
  const [syncedVersion, setSyncedVersion] = useState(serverSyncVersion);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uploadingBannerId, setUploadingBannerId] = useState<string | null>(null);

  if (serverSyncVersion !== syncedVersion) {
    setSyncedVersion(serverSyncVersion);
    setBanners(initialBanners);
  }

  const isBusy = disabled || uploadingBannerId !== null;

  function updateBannerById(
    group: BannerGroup,
    bannerId: string,
    field: keyof LiveBannerItem,
    value: string,
  ) {
    setBanners((current) => ({
      ...current,
      [group]: current[group].map((banner) =>
        banner.id === bannerId ? { ...banner, [field]: value } : banner,
      ),
    }));
  }

  async function uploadBannerImage(
    group: BannerGroup,
    bannerId: string,
    file: File | undefined,
  ) {
    if (!file) return;
    setError("");
    setNotice("");

    if (!ALLOWED_IMAGE_TYPES.has(file.type) || file.size <= 0 || file.size > MAX_BANNER_IMAGE_BYTES) {
      setError("Chỉ nhận ảnh JPEG, PNG hoặc WebP dung lượng tối đa 5 MB.");
      return;
    }

    setUploadingBannerId(bannerId);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch("/api/admin/upload", {
        method: "POST",
        body: formData,
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        url?: string;
        error?: string;
      };

      if (!response.ok || data.ok !== true) {
        if (response.status === 401) {
          throw new Error("Phiên đăng nhập chưa hợp lệ để tải ảnh lên Storage.");
        }
        if (response.status === 403) {
          throw new Error("Bạn không có quyền tải ảnh lên Storage.");
        }
        if (response.status === 413) {
          throw new Error("Dung lượng ảnh vượt quá giới hạn 5 MB.");
        }
        throw new Error(data.error || "Không thể tải ảnh banner lên. Vui lòng thử lại.");
      }

      if (typeof data.url !== "string" || !/^https:\/\//.test(data.url)) {
        throw new Error("Máy chủ chưa trả về đường dẫn ảnh HTTPS hợp lệ.");
      }

      updateBannerById(group, bannerId, "src", data.url);
      setNotice("Đã tải ảnh lên Storage và tự động điền URL. Nhấn “Lưu banner” để áp dụng.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể tải ảnh banner lên.");
    } finally {
      setUploadingBannerId(null);
    }
  }

  function addBanner(group: BannerGroup) {
    setBanners((current) => ({
      ...current,
      [group]: [
        ...current[group],
        { id: createBannerId(), src: "", alt: "", href: "/" },
      ],
    }));
  }

  function moveBanner(group: BannerGroup, index: number, direction: -1 | 1) {
    setBanners((current) => {
      const items = [...current[group]];
      const targetIndex = index + direction;
      if (index < 0 || index >= items.length || targetIndex < 0 || targetIndex >= items.length) {
        return current;
      }
      [items[index], items[targetIndex]] = [items[targetIndex], items[index]];
      return { ...current, [group]: items };
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");

    const normalizeList = (items: LiveBannerItem[]) =>
      items.map((banner) => ({
        ...banner,
        src: banner.src.trim(),
        href: banner.href.trim(),
        alt: banner.alt.trim(),
      }));

    const normalizedBanners: Banners = {
      heroSlides: normalizeList(banners.heroSlides),
      sideBanners: normalizeList(banners.sideBanners),
    };

    const allNormalized = [...normalizedBanners.heroSlides, ...normalizedBanners.sideBanners];
    if (allNormalized.length > 40) {
      setError("Tổng số banner không được vượt quá 40 mục.");
      return;
    }

    if (!allNormalized.every((banner) => validUrl(banner.src) && validUrl(banner.href))) {
      setError("Ảnh và liên kết cần là đường dẫn /nội-bộ hoặc URL HTTPS hợp lệ.");
      return;
    }

    if (!allNormalized.every((banner) => banner.alt.length > 0)) {
      setError("Vui lòng nhập văn bản thay thế (Alt) cho từng banner.");
      return;
    }

    setBanners(normalizedBanners);
    try {
      await onSave(normalizedBanners);
      setNotice("Đã lưu cấu hình banner trang chủ lên máy chủ.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Không thể lưu cấu hình banner. Vui lòng thử lại.",
      );
    }
  }

  const total = banners.heroSlides.length + banners.sideBanners.length;

  return (
    <SectionCard
      title="Banner trang chủ"
      description="Chỉnh ảnh, liên kết và thứ tự hiển thị. Thêm hoặc bỏ banner chỉ được áp dụng khi bấm lưu (tối đa 40 banner)."
      actions={
        <StatusBadge tone="accent">
          {total} / 40 banner
        </StatusBadge>
      }
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}

      <form onSubmit={save} noValidate>
        <fieldset disabled={isBusy} className="min-w-0 space-y-6">
          {(["heroSlides", "sideBanners"] as const).map((group) => {
            const groupLabel =
              group === "heroSlides" ? "Banner chính (Hero Slides)" : "Banner bên cạnh (Side Banners)";
            return (
              <section
                key={group}
                aria-label={group === "heroSlides" ? "Banner chính" : "Banner bên cạnh"}
                className="space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#efe2d4] pb-2.5">
                  <div className="flex items-center gap-2">
                    <h3 className="font-sans text-sm font-bold text-[#3d2e24]">{groupLabel}</h3>
                    <StatusBadge tone="neutral">{banners[group].length}</StatusBadge>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy || total >= 40}
                    onClick={() => addBanner(group)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-[#faf5f0] px-3 py-1.5 text-xs font-semibold text-[#3d2e24] transition hover:border-[#d8b89c] hover:bg-[#f6ece3] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Thêm banner</span>
                  </button>
                </div>

                {banners[group].length === 0 ? (
                  <EmptyStateCard
                    icon={<ImageIcon className="h-5 w-5" />}
                    title="Chưa có banner trong nhóm này"
                    description="Nhấn “Thêm banner” để bổ sung hình ảnh quảng bá mới cho trang chủ."
                    className="py-8"
                  />
                ) : (
                  <div className="space-y-3">
                    {banners[group].map((banner, index) => (
                      <div
                        key={banner.id}
                        className="rounded-2xl border border-[#e6d5c5] bg-[#faf5f0]/40 p-4 transition hover:border-[#d8b89c]"
                      >
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#3d2e24] text-[11px] font-bold text-[#faf5f0]">
                              {index + 1}
                            </span>
                            <span className="text-xs font-semibold text-[#5c493e]">
                              {group === "heroSlides" ? "Slide chính" : "Banner phụ"} #{index + 1}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy || index === 0}
                              onClick={() => moveBanner(group, index, -1)}
                              aria-label={`Đưa banner ${index + 1} lên`}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#e6d5c5] bg-white px-2.5 py-1.5 text-xs font-medium text-[#3d2e24] transition hover:bg-[#f6ece3] disabled:opacity-40"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                              <span>Lên</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || index === banners[group].length - 1}
                              onClick={() => moveBanner(group, index, 1)}
                              aria-label={`Đưa banner ${index + 1} xuống`}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#e6d5c5] bg-white px-2.5 py-1.5 text-xs font-medium text-[#3d2e24] transition hover:bg-[#f6ece3] disabled:opacity-40"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                              <span>Xuống</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setBanners((current) => ({
                                  ...current,
                                  [group]: current[group].filter((item) => item.id !== banner.id),
                                }))
                              }
                              aria-label={`Bỏ banner ${index + 1}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Bỏ</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                          <BannerImagePreview
                            src={banner.src}
                            alt={banner.alt}
                            group={group}
                          />

                          <div className="grid min-w-0 flex-1 gap-3.5 sm:grid-cols-2">
                            <div className="min-w-0 text-xs font-semibold text-[#5c493e]">
                              <div className="flex min-h-[28px] items-center justify-between gap-2">
                                <label htmlFor={`banner-src-${banner.id}`}>Đường dẫn ảnh</label>
                                <label
                                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#e6d5c5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#3d2e24] transition ${
                                    isBusy
                                      ? "cursor-not-allowed opacity-50"
                                      : "cursor-pointer hover:border-[#b86b4b] hover:bg-[#f6ece3]"
                                  }`}
                                >
                                  {uploadingBannerId === banner.id ? (
                                    <>
                                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#b86b4b]" />
                                      <span>Đang tải…</span>
                                    </>
                                  ) : (
                                    <>
                                      <Upload className="h-3.5 w-3.5 text-[#b86b4b]" />
                                      <span>Tải ảnh lên</span>
                                    </>
                                  )}
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    disabled={isBusy}
                                    className="sr-only"
                                    onChange={(e) => {
                                      const file = e.target.files?.[0];
                                      e.target.value = "";
                                      void uploadBannerImage(group, banner.id, file);
                                    }}
                                  />
                                </label>
                              </div>
                              <input
                                id={`banner-src-${banner.id}`}
                                required
                                value={banner.src}
                                onChange={(e) =>
                                  updateBannerById(group, banner.id, "src", e.target.value)
                                }
                                placeholder="https://... hoặc /sites/nari/..."
                                className={inputClass}
                              />
                            </div>

                            <div className="min-w-0 text-xs font-semibold text-[#5c493e]">
                              <div className="flex min-h-[28px] items-center justify-between gap-2">
                                <label htmlFor={`banner-href-${banner.id}`}>Liên kết khi bấm</label>
                              </div>
                              <input
                                id={`banner-href-${banner.id}`}
                                required
                                value={banner.href}
                                onChange={(e) =>
                                  updateBannerById(group, banner.id, "href", e.target.value)
                                }
                                placeholder="/thuong-hieu hoặc https://..."
                                className={inputClass}
                              />
                            </div>

                            <div className="min-w-0 text-xs font-semibold text-[#5c493e] sm:col-span-2">
                              <label htmlFor={`banner-alt-${banner.id}`}>
                                Văn bản thay thế (Alt)
                              </label>
                              <input
                                id={`banner-alt-${banner.id}`}
                                required
                                value={banner.alt}
                                onChange={(e) =>
                                  updateBannerById(group, banner.id, "alt", e.target.value)
                                }
                                placeholder="Mô tả ngắn nội dung banner"
                                className={inputClass}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}

          <div className="flex flex-wrap items-center gap-3 border-t border-[#efe2d4] pt-4">
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex items-center gap-2 rounded-xl bg-[#3d2e24] px-5 py-2.5 text-sm font-semibold text-[#faf5f0] shadow-sm transition hover:bg-[#2a1f18] disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>{isBusy ? "Đang xử lý…" : "Lưu banner"}</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setBanners(initialBanners);
                setError("");
                setNotice("");
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-[#e6d5c5] bg-white px-4 py-2.5 text-sm font-medium text-[#5c493e] transition hover:bg-[#faf5f0] disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Hủy thay đổi banner</span>
            </button>
          </div>
        </fieldset>
      </form>
    </SectionCard>
  );
}
