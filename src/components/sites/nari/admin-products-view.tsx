"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  FolderTree,
  ImageIcon,
  Layers,
  Loader2,
  LogOut,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Upload,
  X,
} from "lucide-react";
import type {
  LiveCatalogOverridesState,
  LiveProductVariant,
  ManagedCatalogProduct,
} from "@/lib/live-catalog";
import { clearAuthSession, type AuthSessionUser } from "@/lib/auth";
import {
  CLOSED_SESSION_CAPABILITIES,
  getCachedSessionCapabilities,
  logoutProviderSession,
  subscribeSessionCapabilities,
} from "@/lib/session-capabilities";
import { AdminBannerEditor } from "@/components/sites/nari/admin-banner-editor";
import { AdminTableSkeleton } from "@/components/sites/nari/ui-skeletons";
import {
  BackofficeShell,
  type BackofficeNavGroup,
} from "@/components/sites/nari/portal/backoffice-shell";
import {
  EmptyStateCard,
  KpiStatCard,
  PortalPageHeader,
  SectionCard,
  StatusBadge,
} from "@/components/sites/nari/portal/portal-ui";
import { cn } from "@/lib/utils";

type ManagedProduct = ManagedCatalogProduct;
type PageTab = "products" | "references" | "banners";
type DrawerTab = "basic" | "variants" | "media" | "details";

interface VariantDraft {
  id: string;
  sku: string;
  variantLabel: string;
  optionType: string;
  price: string;
  old: string;
  imageUrl: string;
}

interface CategoryOption {
  id: string;
  label: string;
  slug: string;
}

interface CatalogResponse {
  ok?: boolean;
  error?: string;
  products?: ManagedProduct[];
  categories?: CategoryOption[];
  brands?: CategoryOption[];
  product?: ManagedProduct;
  url?: string;
  deletedSlugs?: string[];
  banners?: LiveCatalogOverridesState["banners"];
  reference?: CategoryOption;
}

export interface AdminProductsViewProps {
  initialUser?: AuthSessionUser;
  initialCatalog?: Partial<CatalogResponse>;
  embedded?: boolean;
}

const CATALOG_ADMIN_CACHE_TTL_MS = 45_000;

interface CatalogAdminCacheSnapshot {
  products: ManagedProduct[];
  categories: CategoryOption[];
  brands: CategoryOption[];
  banners: LiveCatalogOverridesState["banners"] | null;
  fetchedAt: number;
}

let catalogAdminCache: CatalogAdminCacheSnapshot | null = null;

export function clearCatalogAdminCache(): void {
  catalogAdminCache = null;
}

function hasValidBanners(
  value: unknown,
): value is LiveCatalogOverridesState["banners"] {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    Array.isArray((value as LiveCatalogOverridesState["banners"]).heroSlides) &&
    Array.isArray((value as LiveCatalogOverridesState["banners"]).sideBanners)
  );
}

function isValidCatalogUrl(rawValue: string): boolean {
  const value = rawValue.trim();
  if (!value || value.length > 2048) return false;
  if (
    value.includes("\\") ||
    [...value].some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)
  ) {
    return false;
  }
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const PRODUCT_SLUG_PATTERN = /^[a-z0-9][a-z0-9.-]{0,240}\.html$/;

function AdminImagePreview({
  src,
  alt,
  iconClassName,
}: {
  src?: string;
  alt: string;
  iconClassName: string;
}) {
  const trimmedSrc = src?.trim() || "";
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!trimmedSrc || failedSrc === trimmedSrc) {
    return <ImageIcon className={iconClassName} />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={trimmedSrc}
      alt={alt}
      onError={() => setFailedSrc(trimmedSrc)}
      className="h-full w-full object-cover"
    />
  );
}

interface ParsedCsvProductRow {
  rowNumber: number;
  sku: string;
  slug: string;
  name: string;
  brandInput: string;
  categoryInput: string;
  resolvedBrandId: string;
  resolvedBrandLabel: string;
  resolvedCategoryId: string;
  resolvedCategorySlug: string;
  price: number;
  old: number;
  image: string;
  description: string;
  errors: string[];
}

interface CsvImportRowResult {
  status: "success" | "error";
  message: string;
}

const CSV_HEADER_COLUMNS = [
  "sku",
  "slug",
  "name",
  "brand",
  "category",
  "price",
  "old",
  "image",
  "description",
] as const;

const SKU_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

function parseCsvMatrix(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") {
        i += 1;
      }
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim() !== "")) {
        rows.push(row);
      }
      row = [];
    } else if (ch === "\n") {
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim() !== "")) {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) {
    rows.push(row);
  }
  return rows;
}

function matchReferenceOption(
  input: string,
  options: CategoryOption[],
): CategoryOption | undefined {
  const clean = input.trim().toLowerCase();
  if (!clean) return undefined;
  const cleanWithoutHtml = clean.replace(/\.html$/, "");
  return options.find((opt) => {
    const id = opt.id.trim().toLowerCase();
    const slug = opt.slug.trim().toLowerCase();
    const label = opt.label.trim().toLowerCase();
    return (
      id === clean ||
      slug === clean ||
      slug.replace(/\.html$/, "") === cleanWithoutHtml ||
      label === clean
    );
  });
}

function parseBulkProductCsv(
  rawText: string,
  brands: CategoryOption[],
  categories: CategoryOption[],
): { rows: ParsedCsvProductRow[]; headerError: string } {
  if (!rawText.trim()) {
    return { rows: [], headerError: "" };
  }

  const matrix = parseCsvMatrix(rawText);
  if (matrix.length === 0) {
    return { rows: [], headerError: "" };
  }

  const headers = matrix[0].map((col) => col.trim().toLowerCase());
  const indexOf = (name: string) => headers.indexOf(name);
  const requiredHeaders = ["sku", "name", "brand", "category", "price", "image"];
  const missingHeaders = requiredHeaders.filter((col) => indexOf(col) === -1);

  if (missingHeaders.length > 0) {
    return {
      rows: [],
      headerError: `Thiếu cột tiêu đề bắt buộc: ${missingHeaders.join(", ")}. Chuẩn header: ${CSV_HEADER_COLUMNS.join(",")}`,
    };
  }

  const cell = (row: string[], col: string) => {
    const idx = indexOf(col);
    return idx >= 0 && idx < row.length ? row[idx].trim() : "";
  };

  const parsedRows: ParsedCsvProductRow[] = [];
  for (let i = 1; i < matrix.length; i += 1) {
    const rawRow = matrix[i];
    const rowNumber = i + 1;
    const sku = cell(rawRow, "sku");
    const slug = cell(rawRow, "slug");
    const name = cell(rawRow, "name");
    const brandInput = cell(rawRow, "brand");
    const categoryInput = cell(rawRow, "category");
    const priceRaw = cell(rawRow, "price");
    const oldRaw = cell(rawRow, "old");
    const image = cell(rawRow, "image");
    const description = cell(rawRow, "description");

    const errors: string[] = [];

    if (!sku || !SKU_PATTERN.test(sku)) {
      errors.push("SKU không hợp lệ (chỉ gồm chữ, số, _ hoặc -)");
    }
    if (!name || name.length > 300) {
      errors.push("Tên sản phẩm bắt buộc (tối đa 300 ký tự)");
    }

    const matchedBrand = matchReferenceOption(brandInput, brands);
    if (!matchedBrand) {
      errors.push(`Không khớp thương hiệu "${brandInput || "(trống)"}"`);
    }

    const matchedCategory = matchReferenceOption(categoryInput, categories);
    if (!matchedCategory) {
      errors.push(`Không khớp danh mục "${categoryInput || "(trống)"}"`);
    }

    const price = priceRaw !== "" ? Number(priceRaw) : Number.NaN;
    const old = oldRaw !== "" ? Number(oldRaw) : price;
    if (!Number.isSafeInteger(price) || price < 0) {
      errors.push("Giá bán phải là số nguyên không âm");
    }
    if (!Number.isSafeInteger(old) || (Number.isSafeInteger(price) && old < price)) {
      errors.push("Giá gốc phải là số nguyên >= giá bán");
    }

    if (!image) {
      errors.push("Thiếu đường dẫn ảnh chính");
    } else if (!isValidCatalogUrl(image)) {
      errors.push("Đường dẫn ảnh chính phải bắt đầu bằng / hoặc URL HTTPS hợp lệ");
    }
    if (slug) {
      if (slug.length > 246 || !PRODUCT_SLUG_PATTERN.test(slug)) {
        errors.push("Slug phải gồm chữ thường không dấu, số, dấu gạch ngang/chấm và kết thúc bằng .html");
      }
    }

    parsedRows.push({
      rowNumber,
      sku,
      slug,
      name,
      brandInput,
      categoryInput,
      resolvedBrandId: matchedBrand?.id || "",
      resolvedBrandLabel: matchedBrand?.label || brandInput,
      resolvedCategoryId: matchedCategory?.id || "",
      resolvedCategorySlug: matchedCategory?.slug || categoryInput,
      price: Number.isSafeInteger(price) ? price : 0,
      old: Number.isSafeInteger(old) ? old : 0,
      image,
      description,
      errors,
    });
  }

  return { rows: parsedRows, headerError: "" };
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

const emptyProduct = {
  id: "",
  expectedUpdatedAt: "",
  brandId: "",
  categoryId: "",
  sku: "",
  slug: "",
  name: "",
  brand: "",
  category: "",
  price: "",
  old: "",
  image: "",
  description: "",
  englishName: "",
  imagesText: "",
  overviewHtml: "",
  ingredientsHtml: "",
  usageHtml: "",
  specsText: "",
};

const inputClass =
  "mt-1.5 w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/50 px-3.5 py-2 text-sm font-normal text-[#1e1b18] placeholder:text-[#9c877a] transition focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15 disabled:cursor-not-allowed disabled:bg-[#f6ece3]/70 disabled:text-[#7c685c]";

const ADMIN_PRODUCTS_NAV_GROUPS: BackofficeNavGroup[] = [
  {
    title: "Vận hành",
    items: [
      { id: "dashboard", label: "Tổng quan ERP", href: "/quan-tri", icon: "dashboard" },
      { id: "orders", label: "Đơn hàng Fulfillment", href: "/quan-tri?tab=orders", icon: "orders" },
      { id: "inventory", label: "Tồn kho chi nhánh", href: "/quan-tri?tab=inventory", icon: "inventory" },
      {
        id: "products",
        label: "Quản lý sản phẩm & Banner",
        href: "/quan-tri/san-pham",
        icon: "products",
        active: true,
      },
      { id: "vouchers", label: "Khuyến mãi & Voucher", href: "/quan-tri?tab=vouchers", icon: "mcp" },
      {
        id: "analytics_rma",
        label: "Báo cáo & Bảo hành RMA",
        href: "/quan-tri?tab=analytics_rma",
        icon: "support",
      },
      {
        id: "reviews",
        label: "Đánh giá & Hỏi đáp",
        href: "/quan-tri?tab=reviews",
        icon: "support",
      },
    ],
  },
  {
    title: "Khách hàng & Tổ chức",
    items: [
      { id: "users", label: "Khách hàng CRM", href: "/quan-tri?tab=users", icon: "users" },
      { id: "staff", label: "Nhân sự & Chi nhánh", href: "/quan-tri?tab=staff", icon: "staff" },
    ],
  },
  {
    title: "Hệ thống",
    items: [
      { id: "mcp", label: "SEO & AI Hub", href: "/quan-tri?tab=mcp", icon: "mcp" },
      { id: "staff-portal", label: "Cổng nhân viên", href: "/nhan-vien", icon: "store" },
    ],
  },
];

async function requestCatalog(url: string, init?: RequestInit): Promise<CatalogResponse> {
  const response = await fetch(url, { ...init, cache: "no-store" });
  const data: CatalogResponse = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) {
    if (response.status === 401) {
      throw new Error("Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.");
    }
    if (response.status === 403) {
      throw new Error("Bạn không có quyền thực hiện thao tác này.");
    }
    if (response.status === 409) {
      throw new Error(
        data.error ||
          "Sản phẩm đã thay đổi hoặc SKU/đường dẫn đã tồn tại. Tải lại danh mục và mở lại sản phẩm trước khi lưu.",
      );
    }
    throw new Error(data.error || "Không thể kết nối dịch vụ quản lý sản phẩm.");
  }
  return data;
}

export function AdminProductsView({
  initialUser,
  initialCatalog,
  embedded = false,
}: AdminProductsViewProps = {}) {
  const router = useRouter();
  const hasCompleteInitialCatalog =
    Array.isArray(initialCatalog?.products) &&
    Array.isArray(initialCatalog?.categories) &&
    Array.isArray(initialCatalog?.brands);

  const [initialSeed] = useState<CatalogAdminCacheSnapshot | null>(() => {
    if (hasCompleteInitialCatalog) {
      return {
        products: initialCatalog!.products!,
        categories: initialCatalog!.categories!,
        brands: initialCatalog!.brands!,
        banners: hasValidBanners(initialCatalog?.banners) ? initialCatalog!.banners : null,
        fetchedAt: Date.now(),
      };
    }
    if (catalogAdminCache) {
      return catalogAdminCache;
    }
    return null;
  });

  const sessionCapabilities = useSyncExternalStore(
    subscribeSessionCapabilities,
    getCachedSessionCapabilities,
    () => CLOSED_SESSION_CAPABILITIES,
  );

  const [activeTab, setActiveTab] = useState<PageTab>("products");
  const [products, setProducts] = useState<ManagedProduct[]>(() => initialSeed?.products ?? []);
  const [categories, setCategories] = useState<CategoryOption[]>(
    () => initialSeed?.categories ?? [],
  );
  const [brands, setBrands] = useState<CategoryOption[]>(() => initialSeed?.brands ?? []);
  const [form, setForm] = useState(emptyProduct);
  const [variantDrafts, setVariantDrafts] = useState<VariantDraft[]>([]);
  const [editing, setEditing] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("basic");
  const [initialLoading, setInitialLoading] = useState(() => initialSeed === null);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [visibility, setVisibility] = useState("visible");
  const [banners, setBanners] = useState<LiveCatalogOverridesState["banners"] | null>(
    () => initialSeed?.banners ?? null,
  );
  const [bannerSyncVersion, setBannerSyncVersion] = useState(0);
  const [referenceForm, setReferenceForm] = useState({
    kind: "brand",
    label: "",
    slug: "",
    parentId: "",
  });

  // Bulk CSV Import state
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [csvFileName, setCsvFileName] = useState("");
  const [csvFileError, setCsvFileError] = useState("");
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvProgress, setCsvProgress] = useState<{ completed: number; total: number }>({
    completed: 0,
    total: 0,
  });
  const [csvResults, setCsvResults] = useState<Record<number, CsvImportRowResult>>({});

  const busy = initialLoading || refreshing || saving || uploading || csvImporting;

  const parsedCsv = useMemo(
    () => parseBulkProductCsv(csvText, brands, categories),
    [csvText, brands, categories],
  );
  const validCsvRows = useMemo(
    () => parsedCsv.rows.filter((row) => row.errors.length === 0),
    [parsedCsv.rows],
  );
  const invalidCsvRowsCount = parsedCsv.rows.length - validCsvRows.length;

  const categoryLabelBySlug = useMemo(
    () => new Map(categories.map((cat) => [cat.slug, cat.label])),
    [categories],
  );
  const categoryLabelById = useMemo(
    () => new Map(categories.map((cat) => [cat.id, cat.label])),
    [categories],
  );

  const loadProducts = useCallback(
    async (options?: { syncBanners?: boolean; background?: boolean }) => {
      const shouldSyncBanners = Boolean(options?.syncBanners);
      if (options?.background || catalogAdminCache !== null) {
        setRefreshing(true);
      } else {
        setInitialLoading(true);
      }
      setError("");
      try {
        const data = await requestCatalog("/api/admin/products");
        if (
          !Array.isArray(data.products) ||
          !Array.isArray(data.categories) ||
          !Array.isArray(data.brands)
        ) {
          throw new Error("Dữ liệu trả về không hợp lệ.");
        }
        const nextBanners = hasValidBanners(data.banners) ? data.banners : null;
        catalogAdminCache = {
          products: data.products,
          categories: data.categories,
          brands: data.brands,
          banners: nextBanners,
          fetchedAt: Date.now(),
        };
        setProducts(data.products);
        setCategories(data.categories);
        setBrands(data.brands);
        if (nextBanners) {
          setBanners((prev) => {
            if (prev === null || shouldSyncBanners) {
              setBannerSyncVersion((v) => v + 1);
            }
            return nextBanners;
          });
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Không thể tải danh mục.");
      } finally {
        setInitialLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (hasCompleteInitialCatalog && initialSeed) {
      catalogAdminCache = initialSeed;
      return;
    }

    const cacheFresh =
      catalogAdminCache !== null &&
      Date.now() - catalogAdminCache.fetchedAt < CATALOG_ADMIN_CACHE_TTL_MS;
    if (cacheFresh) {
      return;
    }

    let cancelled = false;
    const isWarmRefresh = catalogAdminCache !== null;
    if (isWarmRefresh) {
      setRefreshing(true);
    }
    void (async () => {
      try {
        const data = await requestCatalog("/api/admin/products");
        if (cancelled) return;
        if (
          !Array.isArray(data.products) ||
          !Array.isArray(data.categories) ||
          !Array.isArray(data.brands)
        ) {
          throw new Error("Dữ liệu trả về không hợp lệ.");
        }
        const nextBanners = hasValidBanners(data.banners) ? data.banners : null;
        catalogAdminCache = {
          products: data.products,
          categories: data.categories,
          brands: data.brands,
          banners: nextBanners,
          fetchedAt: Date.now(),
        };
        setProducts(data.products);
        setCategories(data.categories);
        setBrands(data.brands);
        if (nextBanners) {
          setBanners(nextBanners);
          setBannerSyncVersion((v) => v + 1);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Không thể tải danh mục.");
        }
      } finally {
        if (!cancelled) {
          setInitialLoading(false);
          setRefreshing(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hasCompleteInitialCatalog, initialSeed]);

  const closeProductDrawer = useCallback(() => {
    if (busy) return;
    setDrawerOpen(false);
    setError("");
  }, [busy]);

  const closeCsvModal = useCallback(() => {
    if (csvImporting) return;
    setCsvModalOpen(false);
    setCsvFileError("");
  }, [csvImporting]);

  useEffect(() => {
    if (!drawerOpen && !csvModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (csvModalOpen && !csvImporting) {
        closeCsvModal();
      } else if (drawerOpen && !busy) {
        closeProductDrawer();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen, csvModalOpen, csvImporting, busy, closeCsvModal, closeProductDrawer]);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logoutProviderSession();
    } catch {
      // Ignore if already signed out
    } finally {
      catalogAdminCache = null;
      clearAuthSession();
      router.push("/dang-nhap");
      router.refresh();
    }
  }

  async function createReference(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const data = await requestCatalog("/api/admin/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: referenceForm.kind === "brand" ? "create_brand" : "create_category",
          label: referenceForm.label,
          slug: referenceForm.slug,
          ...(referenceForm.kind === "category" && referenceForm.parentId
            ? { parentId: referenceForm.parentId }
            : {}),
        }),
      });
      if (!data.reference?.id) throw new Error("Máy chủ chưa xác nhận dữ liệu đã lưu.");
      setNotice(
        `Đã tạo ${referenceForm.kind === "brand" ? "thương hiệu" : "danh mục"}: ${data.reference.label}.`,
      );
      setReferenceForm({ ...referenceForm, label: "", slug: "", parentId: "" });
      await loadProducts({ background: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể tạo thương hiệu hoặc danh mục.");
    } finally {
      setSaving(false);
    }
  }

  function openBulkCsvModal() {
    setCsvText("");
    setCsvFileName("");
    setCsvFileError("");
    setCsvProgress({ completed: 0, total: 0 });
    setCsvResults({});
    setCsvModalOpen(true);
  }

  function downloadSampleCsv() {
    const sampleBrand = brands[0]?.label || brands[0]?.slug || "La Roche-Posay";
    const sampleCategory = categories[0]?.slug || categories[0]?.label || "cham-soc-da-mat.html";
    const sampleRows = [
      CSV_HEADER_COLUMNS.join(","),
      [
        "NARI-CSV-001",
        "sua-rua-mat-diu-nhe-nari-csv-001.html",
        "Sữa Rửa Mặt Dịu Nhẹ Chăm Sóc Da Nhạy Cảm 200ml",
        sampleBrand,
        sampleCategory,
        "285000",
        "350000",
        "/nari-home-banner.jpg",
        "Làm sạch sâu, cân bằng độ pH tự nhiên cho làn da nhạy cảm.",
      ]
        .map(escapeCsvCell)
        .join(","),
      [
        "NARI-CSV-002",
        "",
        "Tinh Chất Dưỡng Ẩm Phục Hồi Da Chuyên Sâu 30ml",
        sampleBrand,
        sampleCategory,
        "420000",
        "495000",
        "/nari-home-banner.jpg",
        "Cấp ẩm đa tầng, hỗ trợ phục hồi hàng rào bảo vệ da.",
      ]
        .map(escapeCsvCell)
        .join(","),
    ];

    const blob = new Blob([`\uFEFF${sampleRows.join("\r\n")}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "nari-products-template.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async function handleCsvFileSelected(file: File | undefined) {
    if (!file) return;
    setCsvFileError("");
    if (file.size > 2 * 1024 * 1024) {
      setCsvFileError("Tệp CSV vượt quá giới hạn 2 MB. Vui lòng chia nhỏ tệp và thử lại.");
      return;
    }
    const content = await file.text();
    setCsvFileName(file.name);
    setCsvText(content);
    setCsvProgress({ completed: 0, total: 0 });
    setCsvResults({});
  }

  async function runBulkCsvImport() {
    if (csvImporting || validCsvRows.length === 0) return;

    setCsvImporting(true);
    setCsvProgress({ completed: 0, total: validCsvRows.length });
    setCsvResults({});
    setCsvFileError("");
    setError("");
    setNotice("");

    const existingBySku = new Map(products.map((p) => [p.sku.toLowerCase(), p]));
    let successCount = 0;
    let failCount = 0;

    for (let idx = 0; idx < validCsvRows.length; idx += 1) {
      const row = validCsvRows[idx];
      const existing = existingBySku.get(row.sku.toLowerCase());
      const mergedImages = existing
        ? [...new Set([row.image, ...(existing.images || []).filter(Boolean)])].slice(0, 30)
        : [row.image];
      try {
        const data = await requestCatalog("/api/admin/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "upsert_product",
            id: existing?.id || "",
            expectedUpdatedAt: existing?.updatedAt || "",
            sku: existing ? existing.sku : row.sku,
            slug: existing ? existing.slug : row.slug || undefined,
            name: row.name,
            brandId: row.resolvedBrandId,
            categoryId: row.resolvedCategoryId,
            brand: row.resolvedBrandLabel,
            category: row.resolvedCategorySlug,
            price: row.price,
            old: row.old,
            image: row.image,
            images: mergedImages,
            description: row.description,
            englishName: existing?.englishName || "",
            overviewHtml: existing?.overviewHtml || "",
            ingredientsHtml: existing?.ingredientsHtml || "",
            usageHtml: existing?.usageHtml || "",
            specs: existing?.specs || [],
          }),
        });
        if (!data.product?.slug) {
          throw new Error("Máy chủ chưa xác nhận sản phẩm đã lưu.");
        }
        existingBySku.set(row.sku.toLowerCase(), data.product);
        successCount += 1;
        setCsvResults((prev) => ({
          ...prev,
          [row.rowNumber]: {
            status: "success",
            message: existing ? "Đã cập nhật thành công" : "Đã tạo mới thành công",
          },
        }));
      } catch (cause) {
        failCount += 1;
        setCsvResults((prev) => ({
          ...prev,
          [row.rowNumber]: {
            status: "error",
            message: cause instanceof Error ? cause.message : "Không thể nhập dòng sản phẩm này.",
          },
        }));
      } finally {
        setCsvProgress({ completed: idx + 1, total: validCsvRows.length });
      }
    }

    setCsvImporting(false);
    if (successCount > 0) {
      setNotice(
        `Hoàn tất nhập CSV: thành công ${successCount}/${validCsvRows.length} sản phẩm${
          failCount > 0 ? `, lỗi ${failCount} dòng` : ""
        }.`,
      );
      await loadProducts({ background: true });
    }
  }

  function openCreateDrawer() {
    setForm(emptyProduct);
    setVariantDrafts([]);
    setEditing(false);
    setDrawerTab("basic");
    setError("");
    setNotice("");
    setDrawerOpen(true);
  }

  function editProduct(product: ManagedProduct) {
    const primaryImage = (product.image || "").trim();
    const extraGalleryImages = (product.images || [])
      .map((img) => img.trim())
      .filter((img) => Boolean(img) && img !== primaryImage);
    setForm({
      id: product.id || "",
      expectedUpdatedAt: product.updatedAt,
      brandId: product.brandId,
      categoryId: product.categoryId,
      sku: product.sku,
      slug: product.slug,
      name: product.name,
      brand: product.brand,
      category: product.category,
      price: String(product.price),
      old: String(product.old),
      image: primaryImage,
      description: product.description || "",
      englishName: product.englishName || "",
      imagesText: extraGalleryImages.join("\n"),
      overviewHtml: product.overviewHtml || "",
      ingredientsHtml: product.ingredientsHtml || "",
      usageHtml: product.usageHtml || "",
      specsText: (product.specs || []).map((spec) => `${spec.label}|${spec.value}`).join("\n"),
    });
    setVariantDrafts(
      (product.variants || [])
        .filter((v) => v.isActive)
        .map((v) => ({
          id: v.id,
          sku: v.sku,
          variantLabel: v.variantLabel,
          optionType: v.optionType || "Dung tích",
          price: String(v.price),
          old: String(v.old),
          imageUrl: v.imageUrl || "",
        })),
    );
    setEditing(true);
    setDrawerTab("basic");
    setNotice("");
    setError("");
    setDrawerOpen(true);
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");

    const cleanName = form.name.trim();
    const cleanSku = form.sku.trim();
    const cleanSlug = form.slug.trim();
    const priceRaw = form.price.trim();
    const oldRaw = form.old.trim();

    if (!cleanName || cleanName.length > 300) {
      setDrawerTab("basic");
      setError("Vui lòng nhập Tên sản phẩm hợp lệ (tối đa 300 ký tự).");
      return;
    }
    if (!cleanSku || !SKU_PATTERN.test(cleanSku)) {
      setDrawerTab("basic");
      setError("SKU không hợp lệ (chỉ gồm chữ cái không dấu, số, _ hoặc -, tối đa 80 ký tự).");
      return;
    }
    if (cleanSlug && (cleanSlug.length > 246 || !PRODUCT_SLUG_PATTERN.test(cleanSlug))) {
      setDrawerTab("basic");
      setError("Đường dẫn (slug) không hợp lệ (chữ thường không dấu, số, -/. và kết thúc bằng .html).");
      return;
    }
    if (!form.brandId || !form.categoryId) {
      setDrawerTab("basic");
      setError("Vui lòng chọn đầy đủ Thương hiệu và Danh mục.");
      return;
    }
    if (priceRaw === "") {
      setDrawerTab("basic");
      setError("Vui lòng nhập Giá bán (VND).");
      return;
    }

    const price = Number(priceRaw);
    const old = oldRaw === "" ? price : Number(oldRaw);
    if (!Number.isSafeInteger(price) || price < 0 || !Number.isSafeInteger(old) || old < price) {
      setDrawerTab("basic");
      setError("Giá phải là số nguyên VND không âm; giá gốc phải lớn hơn hoặc bằng giá bán.");
      return;
    }

    const primaryImage = form.image.trim();
    if (!primaryImage) {
      setDrawerTab("media");
      setError("Vui lòng cung cấp đường dẫn ảnh chính hoặc tải ảnh lên.");
      return;
    }
    if (!isValidCatalogUrl(primaryImage)) {
      setDrawerTab("media");
      setError("Đường dẫn ảnh chính phải bắt đầu bằng / hoặc URL HTTPS hợp lệ (không chứa khoảng trắng).");
      return;
    }

    const extraGallery = form.imagesText
      .split("\n")
      .map((image) => image.trim())
      .filter(Boolean);
    const invalidGalleryUrl = extraGallery.find((image) => !isValidCatalogUrl(image));
    if (invalidGalleryUrl) {
      setDrawerTab("media");
      setError(
        `Đường dẫn ảnh bổ sung không hợp lệ: "${invalidGalleryUrl}". Chỉ nhận đường dẫn /nội-bộ hoặc URL HTTPS.`,
      );
      return;
    }
    const gallery = [...new Set([primaryImage, ...extraGallery])];
    if (gallery.length > 30) {
      setDrawerTab("media");
      setError("Album tối đa 30 ảnh, gồm ảnh chính.");
      return;
    }

    const specs = form.specsText
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => {
        const separator = line.indexOf("|");
        return {
          label: line.slice(0, separator).trim(),
          value: line.slice(separator + 1).trim(),
          valid: separator > 0,
        };
      });
    if (specs.some((spec) => !spec.valid || !spec.label || !spec.value)) {
      setDrawerTab("details");
      setError("Mỗi thông số cần có tên và giá trị ngăn cách bằng dấu |.");
      return;
    }
    if (specs.length > 100) {
      setDrawerTab("details");
      setError("Tối đa 100 dòng thông số kỹ thuật.");
      return;
    }

    const parsedVariants: LiveProductVariant[] = [];
    const seenVariantSkus = new Set<string>();
    for (let idx = 0; idx < variantDrafts.length; idx += 1) {
      const draft = variantDrafts[idx];
      const vSku = draft.sku.trim();
      const vLabel = draft.variantLabel.trim();
      const vOption = draft.optionType.trim() || "Dung tích";
      const vPriceRaw = draft.price.trim();
      const vOldRaw = draft.old.trim();
      const vImageUrl = draft.imageUrl.trim();

      if (!vSku || !SKU_PATTERN.test(vSku)) {
        setDrawerTab("variants");
        setError(`Biến thể #${idx + 1}: SKU không hợp lệ (chỉ gồm chữ không dấu, số, _ hoặc -).`);
        return;
      }
      const skuKey = vSku.toLowerCase();
      if (seenVariantSkus.has(skuKey)) {
        setDrawerTab("variants");
        setError(`Biến thể #${idx + 1}: SKU "${vSku}" bị trùng với biến thể khác.`);
        return;
      }
      seenVariantSkus.add(skuKey);

      if (!vLabel || vLabel.length > 120) {
        setDrawerTab("variants");
        setError(`Biến thể #${idx + 1}: Vui lòng nhập tên phân loại (tối đa 120 ký tự).`);
        return;
      }
      if (vPriceRaw === "") {
        setDrawerTab("variants");
        setError(`Biến thể #${idx + 1}: Vui lòng nhập giá bán (VND).`);
        return;
      }
      const vPrice = Number(vPriceRaw);
      const vOld = vOldRaw === "" ? vPrice : Number(vOldRaw);
      if (
        !Number.isSafeInteger(vPrice) ||
        vPrice < 0 ||
        !Number.isSafeInteger(vOld) ||
        vOld < vPrice
      ) {
        setDrawerTab("variants");
        setError(`Biến thể #${idx + 1}: Giá bán phải là số nguyên không âm và giá gốc >= giá bán.`);
        return;
      }
      if (vImageUrl && !isValidCatalogUrl(vImageUrl)) {
        setDrawerTab("variants");
        setError(`Biến thể #${idx + 1}: Ảnh riêng phải là đường dẫn /nội-bộ hoặc URL HTTPS hợp lệ.`);
        return;
      }
      parsedVariants.push({
        id: draft.id.trim() || "",
        sku: vSku,
        variantLabel: vLabel,
        optionType: vOption,
        price: vPrice,
        old: vOld,
        imageUrl: vImageUrl || undefined,
        sortOrder: idx,
        isActive: true,
      });
    }

    setSaving(true);
    try {
      const { imagesText: _imagesText, specsText: _specsText, ...productFields } = form;
      void _imagesText;
      void _specsText;
      const data = await requestCatalog("/api/admin/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsert_product",
          ...productFields,
          name: cleanName,
          sku: cleanSku,
          slug: cleanSlug || undefined,
          image: primaryImage,
          price,
          old,
          images: gallery,
          specs: specs.map(({ label, value }) => ({ label, value })),
          variants: parsedVariants,
        }),
      });
      if (!data.product?.slug) throw new Error("Máy chủ chưa xác nhận sản phẩm đã lưu.");
      setNotice(`Máy chủ đã lưu sản phẩm: ${data.product.name}.`);
      setForm(emptyProduct);
      setVariantDrafts([]);
      setEditing(false);
      setDrawerOpen(false);
      await loadProducts({ background: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể lưu sản phẩm.");
    } finally {
      setSaving(false);
    }
  }

  async function setProductHidden(product: ManagedProduct) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const action = product.isDeleted ? "restore_product" : "delete_product";
      const data = await requestCatalog("/api/admin/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          id: product.id,
          expectedUpdatedAt: product.updatedAt,
        }),
      });
      if (
        !Array.isArray(data.deletedSlugs) ||
        data.deletedSlugs.includes(product.slug) === Boolean(product.isDeleted)
      ) {
        throw new Error("Máy chủ chưa xác nhận trạng thái hiển thị sản phẩm.");
      }
      setNotice(`${product.isDeleted ? "Đã khôi phục" : "Đã ẩn"} sản phẩm: ${product.name}.`);
      if (form.slug === product.slug) {
        setForm(emptyProduct);
        setVariantDrafts([]);
        setEditing(false);
        setDrawerOpen(false);
      }
      await loadProducts({ background: true });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Không thể thay đổi trạng thái sản phẩm.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveBanners(nextBanners: LiveCatalogOverridesState["banners"]) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const data = await requestCatalog("/api/admin/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_banners", ...nextBanners }),
      });
      if (!hasValidBanners(data.banners)) {
        throw new Error("Máy chủ chưa xác nhận danh sách banner.");
      }
      setBanners(data.banners);
      setBannerSyncVersion((v) => v + 1);
      if (catalogAdminCache) {
        catalogAdminCache = {
          ...catalogAdminCache,
          banners: data.banners,
          fetchedAt: Date.now(),
        };
      }
      setNotice("Máy chủ đã lưu banner trang chủ.");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Không thể lưu banner.";
      setError(message);
      throw cause instanceof Error ? cause : new Error(message);
    } finally {
      setSaving(false);
    }
  }

  async function uploadImage(file: File | undefined) {
    if (!file) return;
    setError("");
    setNotice("");
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setError("Chỉ nhận JPEG, PNG hoặc WebP tối đa 5 MB.");
      return;
    }
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const data = await requestCatalog("/api/admin/upload", { method: "POST", body });
      if (typeof data.url !== "string" || !/^https:\/\//.test(data.url)) {
        throw new Error("Máy chủ chưa trả đường dẫn ảnh hợp lệ.");
      }
      setForm((current) => ({ ...current, image: data.url || "" }));
      setNotice("Đã tải ảnh lên Storage. Bấm lưu sản phẩm để áp dụng.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể tải ảnh lên.");
    } finally {
      setUploading(false);
    }
  }

  const visibleCount = useMemo(
    () => products.filter((p) => !p.isDeleted).length,
    [products],
  );
  const hiddenCount = useMemo(
    () => products.filter((p) => Boolean(p.isDeleted)).length,
    [products],
  );
  const totalBannersCount = banners
    ? banners.heroSlides.length + banners.sideBanners.length
    : 0;

  const filtered = useMemo(
    () =>
      products.filter(
        (product) =>
          (visibility === "all" || Boolean(product.isDeleted) === (visibility === "hidden")) &&
          `${product.name} ${product.sku} ${product.brand}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [products, visibility, query],
  );

  const userLabel =
    initialUser?.fullName ||
    initialUser?.email ||
    (sessionCapabilities.authenticated ? sessionCapabilities.email || "Quản trị viên" : undefined);
  const roleLabel = initialUser
    ? initialUser.role === "admin"
      ? "Admin ERP"
      : initialUser.role === "warehouse_staff"
        ? "Quản lý Kho"
        : initialUser.role === "customer"
          ? "Khách hàng"
          : initialUser.roleLabel
    : sessionCapabilities.authenticated
      ? "Admin ERP"
      : undefined;
  const branchLabel =
    initialUser?.branchName ||
    (initialUser || sessionCapabilities.authenticated ? "Toàn hệ thống Nari Home" : undefined);

  const content = (
    <>
      <PortalPageHeader
        title="Quản lý Sản phẩm & Banner"
        badge={
          <StatusBadge tone="accent">
            {products.length} sản phẩm · {brands.length} thương hiệu
          </StatusBadge>
        }
        actions={
          embedded ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void loadProducts({ syncBanners: true, background: true });
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-white px-3 py-2 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0] disabled:opacity-50"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", (initialLoading || refreshing) && "animate-spin")} />
                <span>{initialLoading || refreshing ? "Đang tải…" : "Đồng bộ"}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={openCreateDrawer}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#3d2e24] px-3.5 py-2 text-xs font-semibold text-[#faf5f0] shadow-sm transition hover:bg-[#2a1f18] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm sản phẩm</span>
              </button>
            </>
          ) : undefined
        }
      />

      {/* Alerts */}
      {error && (
        <div
          role="alert"
          className="mb-5 flex items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError("")}
            aria-label="Đóng thông báo lỗi"
            className="rounded-lg p-1 text-red-600 hover:bg-red-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="mb-5 flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>{notice}</span>
          </span>
          <button
            type="button"
            onClick={() => setNotice("")}
            aria-label="Đóng thông báo"
            className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 3-Tab Switcher */}
      <div
        role="tablist"
        aria-label="Phân mục quản lý danh mục"
        className="mb-6 inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-[#e6d5c5] bg-white p-1.5 shadow-[0_2px_10px_rgba(61,46,36,0.03)]"
      >
        {[
          { id: "products" as const, label: "Sản phẩm", count: products.length, icon: Package },
          {
            id: "references" as const,
            label: "Thương hiệu & Danh mục",
            count: brands.length + categories.length,
            icon: FolderTree,
          },
          {
            id: "banners" as const,
            label: "Banner trang chủ",
            count: totalBannersCount,
            icon: ImageIcon,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition",
                isActive
                  ? "bg-[#3d2e24] text-[#faf5f0] shadow-sm"
                  : "text-[#6e5a4f] hover:bg-[#faf5f0] hover:text-[#3d2e24]",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-bold",
                  isActive ? "bg-white/20 text-[#faf5f0]" : "bg-[#f6ece3] text-[#5c493e]",
                )}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: SẢN PHẨM                                                   */}
      {/* ================================================================= */}
      {activeTab === "products" && (
        <div className="space-y-6">
          {/* KPI Row */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <KpiStatCard
              label="Tổng sản phẩm"
              value={products.length}
              hint="Đồng bộ trực tiếp từ cơ sở dữ liệu"
              icon={<Package className="h-4 w-4" />}
              tone="accent"
            />
            <KpiStatCard
              label="Đang hiển thị"
              value={visibleCount}
              hint="Đang mở bán trên storefront"
              icon={<Eye className="h-4 w-4" />}
            />
            <KpiStatCard
              label="Đang ẩn"
              value={hiddenCount}
              hint="Có thể khôi phục bất cứ lúc nào"
              icon={<EyeOff className="h-4 w-4" />}
              tone={hiddenCount > 0 ? "warning" : "default"}
            />
            <KpiStatCard
              label="Thương hiệu"
              value={brands.length}
              hint={`${categories.length} danh mục đang hoạt động`}
              icon={<Tag className="h-4 w-4" />}
            />
          </div>

          <SectionCard
            title="Danh sách sản phẩm"
            description="Tìm kiếm, lọc trạng thái hiển thị, nhập hàng loạt bằng CSV hoặc mở ngăn kéo bên phải để thêm mới và chỉnh sửa chi tiết."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={openBulkCsvModal}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#d8b89c] bg-[#faf5f0] px-3.5 py-2 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#f6ece3] disabled:opacity-50"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#b86b4b]" />
                  <span>Nhập CSV hàng loạt</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={openCreateDrawer}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#3d2e24] px-4 py-2 text-xs font-semibold text-[#faf5f0] shadow-sm transition hover:bg-[#2a1f18] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Thêm sản phẩm</span>
                </button>
              </div>
            }
          >
            {/* Filter Toolbar */}
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <div className="relative min-w-[240px] flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9e7656]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm theo tên sản phẩm, SKU hoặc thương hiệu..."
                  aria-label="Tìm tên hoặc SKU"
                  className="w-full rounded-xl border border-[#e6d5c5] bg-[#faf5f0]/50 py-2 pl-10 pr-3.5 text-sm text-[#1e1b18] placeholder:text-[#9c877a] transition focus:border-[#b86b4b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#b86b4b]/15"
                />
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="product-visibility-filter" className="text-xs font-semibold text-[#6e5a4f]">
                  Hiển thị:
                </label>
                <select
                  id="product-visibility-filter"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value)}
                  className="rounded-xl border border-[#e6d5c5] bg-white px-3 py-2 text-xs font-medium text-[#3d2e24] focus:border-[#b86b4b] focus:outline-none"
                >
                  <option value="visible">Đang hiển thị ({visibleCount})</option>
                  <option value="hidden">Đã ẩn ({hiddenCount})</option>
                  <option value="all">Tất cả ({products.length})</option>
                </select>
              </div>
            </div>

            {saving && (
              <div role="status" className="mb-3 flex items-center gap-2 text-xs font-medium text-[#9e7656]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Đang gửi thay đổi tới máy chủ…</span>
              </div>
            )}

            {initialLoading ? (
              <AdminTableSkeleton rows={5} />
            ) : filtered.length === 0 ? (
              <EmptyStateCard
                icon={<Package className="h-6 w-6" />}
                title={error ? "Chưa thể tải danh mục" : "Không tìm thấy sản phẩm phù hợp"}
                description={
                  error
                    ? "Vui lòng nhấn Đồng bộ để thử tải lại dữ liệu từ máy chủ."
                    : "Thử thay đổi từ khóa tìm kiếm, bộ lọc hiển thị hoặc thêm sản phẩm mới."
                }
                action={
                  !error && (
                    <button
                      type="button"
                      onClick={openCreateDrawer}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#3d2e24] px-4 py-2 text-xs font-semibold text-[#faf5f0] hover:bg-[#2a1f18]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Thêm sản phẩm đầu tiên</span>
                    </button>
                  )
                }
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#efe2d4]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#efe2d4] bg-[#faf5f0] text-[11px] font-semibold uppercase tracking-wider text-[#6e5a4f]">
                    <tr>
                      <th className="px-4 py-3">Sản phẩm & SKU</th>
                      <th className="px-3 py-3">Thương hiệu</th>
                      <th className="px-3 py-3 text-right">Giá bán</th>
                      <th className="px-3 py-3 text-center">Trạng thái</th>
                      <th className="px-4 py-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#efe2d4]/70 bg-white">
                    {filtered.map((product) => (
                      <tr
                        key={product.slug}
                        className="transition-colors hover:bg-[#faf5f0]/60"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#e6d5c5] bg-[#faf5f0]">
                              <AdminImagePreview
                                src={product.image}
                                alt={product.name}
                                iconClassName="h-4 w-4 text-[#9e7656]"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="max-w-[320px] truncate font-semibold text-[#1e1b18]">
                                {product.name}
                              </p>
                              <p className="mt-0.5 font-mono text-[11px] text-[#7c685c]">
                                SKU: {product.sku}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <span className="font-semibold text-[#3d2e24]">{product.brand || "—"}</span>
                          {product.category && (
                            <span className="mt-0.5 block text-[11px] text-[#7c685c]">
                              {categoryLabelById.get(product.categoryId) ||
                                categoryLabelBySlug.get(product.category) ||
                                product.category}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right">
                          <span className="font-bold text-[#3d2e24]">
                            {product.price.toLocaleString("vi-VN")} ₫
                          </span>
                          {product.old > product.price && (
                            <span className="block text-[11px] text-[#9c877a] line-through">
                              {product.old.toLocaleString("vi-VN")} ₫
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <StatusBadge tone={product.isDeleted ? "neutral" : "success"}>
                            {product.isDeleted ? "Đã ẩn" : "Đang hiển thị"}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={busy || product.isDeleted}
                              onClick={() => editProduct(product)}
                              aria-label={`Sửa ${product.name}`}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#e6d5c5] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#3d2e24] transition hover:border-[#b86b4b] hover:bg-[#faf5f0] disabled:opacity-40"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>Sửa</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                void setProductHidden(product);
                              }}
                              aria-label={`${product.isDeleted ? "Khôi phục" : "Ẩn"} ${product.name}`}
                              className={cn(
                                "inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-40",
                                product.isDeleted
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                  : "border-[#e6d5c5] bg-[#faf5f0] text-[#6e5a4f] hover:border-red-200 hover:bg-red-50 hover:text-red-700",
                              )}
                            >
                              {product.isDeleted ? (
                                <>
                                  <RotateCcw className="h-3 w-3" />
                                  <span>Khôi phục</span>
                                </>
                              ) : (
                                <>
                                  <EyeOff className="h-3 w-3" />
                                  <span>Ẩn</span>
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: THƯƠNG HIỆU & DANH MỤC                                     */}
      {/* ================================================================= */}
      {activeTab === "references" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <SectionCard
              title="Tạo thương hiệu & danh mục"
              description="Đường dẫn dùng chữ thường không dấu và dấu gạch ngang; có thể kết thúc bằng .html."
            >
              <form onSubmit={createReference}>
                <fieldset disabled={busy} className="min-w-0 space-y-4">
                  <label className="block text-xs font-semibold text-[#5c493e]">
                    Loại dữ liệu
                    <select
                      value={referenceForm.kind}
                      onChange={(e) =>
                        setReferenceForm({ ...referenceForm, kind: e.target.value, parentId: "" })
                      }
                      className={inputClass}
                    >
                      <option value="brand">Thương hiệu</option>
                      <option value="category">Danh mục sản phẩm</option>
                    </select>
                  </label>

                  <label className="block text-xs font-semibold text-[#5c493e]">
                    Tên hiển thị
                    <input
                      required
                      maxLength={200}
                      value={referenceForm.label}
                      onChange={(e) =>
                        setReferenceForm({ ...referenceForm, label: e.target.value })
                      }
                      placeholder={
                        referenceForm.kind === "brand" ? "VD: La Roche-Posay" : "VD: Chăm sóc da mặt"
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="block text-xs font-semibold text-[#5c493e]">
                    Đường dẫn (Slug)
                    <input
                      required
                      maxLength={125}
                      pattern="[a-z0-9]([a-z0-9]|-){0,119}([.]html)?"
                      value={referenceForm.slug}
                      onChange={(e) =>
                        setReferenceForm({ ...referenceForm, slug: e.target.value })
                      }
                      placeholder={
                        referenceForm.kind === "brand" ? "la-roche-posay" : "cham-soc-da-mat.html"
                      }
                      className={inputClass}
                    />
                  </label>

                  {referenceForm.kind === "category" && (
                    <label className="block text-xs font-semibold text-[#5c493e]">
                      Danh mục cha (không bắt buộc)
                      <select
                        value={referenceForm.parentId}
                        onChange={(e) =>
                          setReferenceForm({ ...referenceForm, parentId: e.target.value })
                        }
                        className={inputClass}
                      >
                        <option value="">Danh mục gốc</option>
                        {categories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#3d2e24] px-5 py-2.5 text-sm font-semibold text-[#faf5f0] shadow-sm transition hover:bg-[#2a1f18] disabled:opacity-50"
                  >
                    {saving ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>Tạo {referenceForm.kind === "brand" ? "thương hiệu" : "danh mục"}</span>
                  </button>
                </fieldset>
              </form>
            </SectionCard>
          </div>

          <div className="space-y-6 lg:col-span-7">
            <SectionCard
              title="Thương hiệu hiện có"
              description="Các thương hiệu đang được kích hoạt để gán cho sản phẩm."
              actions={<StatusBadge tone="accent">{brands.length} thương hiệu</StatusBadge>}
            >
              {brands.length === 0 ? (
                <EmptyStateCard
                  icon={<Tag className="h-5 w-5" />}
                  title="Chưa có thương hiệu nào"
                  className="py-8"
                />
              ) : (
                <div className="flex flex-wrap gap-2">
                  {brands.map((brand) => (
                    <span
                      key={brand.id}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-[#faf5f0] px-3 py-1.5 text-xs font-medium text-[#3d2e24]"
                    >
                      <span className="font-semibold">{brand.label}</span>
                      <span className="font-mono text-[10px] text-[#8c7568]">/{brand.slug}</span>
                    </span>
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Danh mục sản phẩm"
              description="Cấu trúc phân loại ngành hàng đang hiển thị trên hệ thống."
              actions={<StatusBadge tone="accent">{categories.length} danh mục</StatusBadge>}
            >
              {categories.length === 0 ? (
                <EmptyStateCard
                  icon={<FolderTree className="h-5 w-5" />}
                  title="Chưa có danh mục nào"
                  className="py-8"
                />
              ) : (
                <div className="flex flex-wrap gap-2">
                  {categories.map((category) => (
                    <span
                      key={category.id}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-[#faf5f0] px-3 py-1.5 text-xs font-medium text-[#3d2e24]"
                    >
                      <span className="font-semibold">{category.label}</span>
                      <span className="font-mono text-[10px] text-[#8c7568]">/{category.slug}</span>
                    </span>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: BANNER TRANG CHỦ (kept mounted once loaded to preserve edits) */}
      {/* ================================================================= */}
      <div className={activeTab === "banners" ? "" : "hidden"}>
        {banners ? (
          <AdminBannerEditor
            initialBanners={banners}
            serverSyncVersion={bannerSyncVersion}
            disabled={busy}
            onSave={saveBanners}
          />
        ) : initialLoading ? (
          <SectionCard title="Banner trang chủ">
            <AdminTableSkeleton rows={3} />
          </SectionCard>
        ) : (
          <EmptyStateCard
            icon={<ImageIcon className="h-6 w-6" />}
            title="Chưa tải được cấu hình banner"
            description="Nhấn Đồng bộ ở thanh công cụ phía trên để tải dữ liệu banner trang chủ."
          />
        )}
      </div>

      {/* ================================================================= */}
      {/* MODAL: NHẬP CSV HÀNG LOẠT                                         */}
      {/* ================================================================= */}
      {csvModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#1e1b18]/50 backdrop-blur-[2px]"
            onClick={closeCsvModal}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-csv-modal-title"
            className="relative z-10 flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#e6d5c5] bg-white shadow-2xl"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[#efe2d4] bg-[#faf5f0] px-6 py-4">
              <div className="min-w-0">
                <h2
                  id="bulk-csv-modal-title"
                  className="flex items-center gap-2 font-display text-lg font-semibold text-[#3d2e24]"
                >
                  <FileSpreadsheet className="h-5 w-5 shrink-0 text-[#b86b4b]" />
                  <span>Nhập sản phẩm hàng loạt từ CSV</span>
                </h2>
                <p className="mt-0.5 text-xs text-[#6e5a4f]">
                  Cột chuẩn:{" "}
                  <code className="break-all rounded bg-[#f6ece3] px-1.5 py-0.5 font-mono text-[11px] text-[#3d2e24]">
                    sku,slug,name,brand,category,price,old,image,description
                  </code>
                </p>
              </div>
              <button
                type="button"
                disabled={csvImporting}
                onClick={closeCsvModal}
                aria-label="Đóng cửa sổ nhập CSV"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#e6d5c5] bg-white text-[#5c493e] transition hover:bg-[#f6ece3] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {csvFileError && (
                <div
                  role="alert"
                  className="flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
                >
                  <span className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                    <span>{csvFileError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setCsvFileError("")}
                    aria-label="Đóng thông báo lỗi tệp CSV"
                    className="rounded-lg p-0.5 text-red-600 hover:bg-red-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Actions row: Upload file + Download sample */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6d5c5] bg-[#faf5f0]/70 p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#3d2e24] px-4 py-2 text-xs font-semibold text-[#faf5f0] transition hover:bg-[#2a1f18]">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Chọn tệp .CSV</span>
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      disabled={csvImporting}
                      onChange={(e) => {
                        void handleCsvFileSelected(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={csvImporting}
                    onClick={downloadSampleCsv}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#d8b89c] bg-white px-3.5 py-2 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#f6ece3] disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5 text-[#b86b4b]" />
                    <span>Tải mẫu CSV</span>
                  </button>
                </div>
                {csvFileName && (
                  <span className="rounded-lg bg-[#f6ece3] px-2.5 py-1 text-xs font-medium text-[#3d2e24]">
                    Tệp: {csvFileName}
                  </span>
                )}
              </div>

              {/* Paste CSV Textarea */}
              <div>
                <label
                  htmlFor="bulk-csv-textarea"
                  className="block text-xs font-semibold text-[#5c493e]"
                >
                  Hoặc dán trực tiếp nội dung CSV vào đây:
                </label>
                <textarea
                  id="bulk-csv-textarea"
                  rows={5}
                  disabled={csvImporting}
                  value={csvText}
                  onChange={(e) => {
                    setCsvText(e.target.value);
                    setCsvFileError("");
                    setCsvResults({});
                    setCsvProgress({ completed: 0, total: 0 });
                  }}
                  placeholder={
                    'sku,slug,name,brand,category,price,old,image,description\nNARI-001,,Sữa rửa mặt dịu nhẹ,La Roche-Posay,cham-soc-da-mat.html,285000,350000,/nari-home-banner.jpg,"Làm sạch sâu, dịu nhẹ"'
                  }
                  className={`${inputClass} font-mono text-xs`}
                />
                <p className="mt-1.5 text-[11px] text-[#7c685c]">
                  Cột <strong>brand</strong> và <strong>category</strong> hỗ trợ khớp theo Tên hiển
                  thị, Slug hoặc ID đã có trong hệ thống ({brands.length} thương hiệu,{" "}
                  {categories.length} danh mục).
                </p>
              </div>

              {/* Header Error */}
              {parsedCsv.headerError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{parsedCsv.headerError}</span>
                </div>
              )}

              {/* Progress Counter */}
              {csvProgress.total > 0 && (
                <div className="rounded-xl border border-[#e6d5c5] bg-[#faf5f0] p-4">
                  <div className="mb-2 flex items-center justify-between text-xs font-semibold text-[#3d2e24]">
                    <span className="flex items-center gap-2">
                      {csvImporting && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#b86b4b]" />}
                      <span>
                        Đã nhập {csvProgress.completed}/{csvProgress.total} sản phẩm
                      </span>
                    </span>
                    <span>
                      {Math.round((csvProgress.completed / csvProgress.total) * 100)}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#e6d5c5]">
                    <div
                      className="h-full rounded-full bg-[#b86b4b] transition-all duration-300"
                      style={{
                        width: `${Math.round((csvProgress.completed / csvProgress.total) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Preview Table */}
              {parsedCsv.rows.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-[#3d2e24]">
                      Xem trước dữ liệu ({parsedCsv.rows.length} dòng)
                    </h3>
                    <div className="flex items-center gap-2">
                      <StatusBadge tone="success">Hợp lệ: {validCsvRows.length}</StatusBadge>
                      {invalidCsvRowsCount > 0 && (
                        <StatusBadge tone="danger">Lỗi: {invalidCsvRowsCount}</StatusBadge>
                      )}
                    </div>
                  </div>

                  <div className="max-h-72 overflow-auto rounded-xl border border-[#efe2d4]">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 border-b border-[#efe2d4] bg-[#faf5f0] text-[11px] font-semibold text-[#6e5a4f]">
                        <tr>
                          <th className="px-3 py-2">Dòng</th>
                          <th className="px-3 py-2">SKU</th>
                          <th className="px-3 py-2">Sản phẩm</th>
                          <th className="px-3 py-2">Thương hiệu / Danh mục</th>
                          <th className="px-3 py-2 text-right">Giá bán</th>
                          <th className="px-3 py-2">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#efe2d4]/70 bg-white">
                        {parsedCsv.rows.map((row) => {
                          const hasValidationError = row.errors.length > 0;
                          const importResult = csvResults[row.rowNumber];
                          return (
                            <tr
                              key={row.rowNumber}
                              className={
                                hasValidationError
                                  ? "bg-red-50/60"
                                  : importResult?.status === "error"
                                    ? "bg-red-50/40"
                                    : importResult?.status === "success"
                                      ? "bg-emerald-50/40"
                                      : ""
                              }
                            >
                              <td className="px-3 py-2 font-mono text-[11px] text-[#7c685c]">
                                #{row.rowNumber}
                              </td>
                              <td className="px-3 py-2 font-mono font-semibold text-[#3d2e24]">
                                {row.sku || "—"}
                              </td>
                              <td className="max-w-[200px] truncate px-3 py-2 font-medium text-[#1e1b18]">
                                {row.name || "—"}
                              </td>
                              <td className="px-3 py-2 text-[11px] text-[#5c493e]">
                                <div>{row.resolvedBrandLabel || "—"}</div>
                                <div className="text-[#8c7568]">{row.resolvedCategorySlug || "—"}</div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-[#3d2e24]">
                                {row.price.toLocaleString("vi-VN")} ₫
                              </td>
                              <td className="px-3 py-2">
                                {hasValidationError ? (
                                  <div className="text-[11px] font-medium text-red-700">
                                    {row.errors.join("; ")}
                                  </div>
                                ) : importResult ? (
                                  <StatusBadge
                                    tone={importResult.status === "success" ? "success" : "danger"}
                                  >
                                    {importResult.message}
                                  </StatusBadge>
                                ) : (
                                  <StatusBadge tone="accent">Sẵn sàng nhập</StatusBadge>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#efe2d4] bg-[#faf5f0] px-6 py-4">
              <span className="text-xs text-[#6e5a4f]">
                Các dòng lỗi sẽ tự động được bỏ qua; dòng hợp lệ được gửi tuần tự lên máy chủ.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={csvImporting}
                  onClick={closeCsvModal}
                  className="rounded-xl border border-[#e6d5c5] bg-white px-4 py-2 text-xs font-semibold text-[#5c493e] transition hover:bg-[#f6ece3] disabled:opacity-50"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={csvImporting || validCsvRows.length === 0 || Boolean(parsedCsv.headerError)}
                  onClick={() => {
                    void runBulkCsvImport();
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#3d2e24] px-5 py-2 text-xs font-semibold text-[#faf5f0] shadow-sm transition hover:bg-[#2a1f18] disabled:opacity-50"
                >
                  {csvImporting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>
                        Đang nhập ({csvProgress.completed}/{csvProgress.total})…
                      </span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5" />
                      <span>Nhập {validCsvRows.length} sản phẩm hợp lệ</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SLIDE-OVER DRAWER: THÊM / SỬA SẢN PHẨM                            */}
      {/* ================================================================= */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-[#1e1b18]/50 backdrop-blur-[2px]"
            onClick={closeProductDrawer}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="drawer-product-title"
            className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-[#e6d5c5] bg-white shadow-2xl"
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[#efe2d4] bg-[#faf5f0] px-6 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="drawer-product-title" className="font-display text-lg font-semibold text-[#3d2e24]">
                    {editing ? "Chỉnh sửa sản phẩm" : "Thêm sản phẩm mới"}
                  </h2>
                  {editing && form.sku && (
                    <StatusBadge tone="accent">SKU: {form.sku}</StatusBadge>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#6e5a4f]">
                  Thay đổi được bảo vệ bằng khóa phiên bản (optimistic lock) khi lưu lên máy chủ.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={closeProductDrawer}
                aria-label="Đóng ngăn kéo chỉnh sửa"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#e6d5c5] bg-white text-[#5c493e] transition hover:bg-[#f6ece3] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Sub-tab Bar */}
            <div className="flex flex-wrap items-center gap-1 border-b border-[#efe2d4] bg-white px-6 py-2.5">
              {[
                { id: "basic" as const, label: "Thông tin cơ bản", icon: Layers },
                { id: "variants" as const, label: `Biến thể (${variantDrafts.length})`, icon: Tag },
                { id: "media" as const, label: "Hình ảnh & Storage", icon: ImageIcon },
                { id: "details" as const, label: "Mô tả & Thông số", icon: FileText },
              ].map((st) => {
                const Icon = st.icon;
                const active = drawerTab === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setDrawerTab(st.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition",
                      active
                        ? "bg-[#f6ece3] text-[#3d2e24] ring-1 ring-[#d8b89c]"
                        : "text-[#7c685c] hover:bg-[#faf5f0] hover:text-[#3d2e24]",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{st.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Form Body */}
            <form onSubmit={saveProduct} noValidate className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto px-6 py-5">
                {error && (
                  <div
                    role="alert"
                    className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
                  >
                    {error}
                  </div>
                )}
                {notice && (
                  <div
                    role="status"
                    className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span>{notice}</span>
                  </div>
                )}

                <fieldset disabled={busy} className="min-w-0">
                  {/* SUB-TAB 1: BASIC */}
                  <div className={drawerTab === "basic" ? "grid gap-4 sm:grid-cols-2" : "hidden"}>
                    <label className="text-xs font-semibold text-[#5c493e] sm:col-span-2">
                      Tên sản phẩm *
                      <input
                        id="product-name"
                        required
                        maxLength={300}
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        placeholder="Nhập tên sản phẩm hiển thị trên storefront"
                        className={inputClass}
                      />
                    </label>

                    <label className="text-xs font-semibold text-[#5c493e] sm:col-span-2">
                      Tên tiếng Anh
                      <input
                        value={form.englishName}
                        onChange={(e) => setForm({ ...form, englishName: e.target.value })}
                        placeholder="Tên quốc tế (không bắt buộc)"
                        className={inputClass}
                      />
                    </label>

                    <label className="text-xs font-semibold text-[#5c493e]">
                      SKU *
                      <input
                        required
                        pattern="[a-zA-Z0-9_-]{1,80}"
                        disabled={editing}
                        value={form.sku}
                        onChange={(e) => setForm({ ...form, sku: e.target.value })}
                        placeholder="VD: 422208973"
                        className={inputClass}
                      />
                    </label>

                    <label className="text-xs font-semibold text-[#5c493e]">
                      Thương hiệu *
                      <select
                        required
                        value={form.brandId}
                        onChange={(e) => setForm({ ...form, brandId: e.target.value })}
                        className={inputClass}
                      >
                        <option value="">Chọn thương hiệu</option>
                        {brands.map((brand) => (
                          <option key={brand.id} value={brand.id}>
                            {brand.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-xs font-semibold text-[#5c493e] sm:col-span-2">
                      Danh mục *
                      <select
                        required
                        value={form.categoryId}
                        onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                        className={inputClass}
                      >
                        <option value="">Chọn danh mục</option>
                        {categories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-xs font-semibold text-[#5c493e]">
                      Giá bán (VND) *
                      <input
                        required
                        type="number"
                        min="0"
                        step="1"
                        value={form.price}
                        onChange={(e) => setForm({ ...form, price: e.target.value })}
                        className={inputClass}
                      />
                    </label>

                    <label className="text-xs font-semibold text-[#5c493e]">
                      Giá gốc (VND)
                      <input
                        type="number"
                        min={form.price || "0"}
                        step="1"
                        value={form.old}
                        onChange={(e) => setForm({ ...form, old: e.target.value })}
                        className={inputClass}
                      />
                    </label>

                    <label className="text-xs font-semibold text-[#5c493e] sm:col-span-2">
                      Mô tả ngắn
                      <textarea
                        rows={3}
                        value={form.description}
                        onChange={(e) => setForm({ ...form, description: e.target.value })}
                        placeholder="Mô tả tóm tắt đặc điểm nổi bật của sản phẩm"
                        className={inputClass}
                      />
                    </label>
                  </div>

                  {/* SUB-TAB 2: VARIANTS */}
                  <div className={drawerTab === "variants" ? "space-y-4" : "hidden"}>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#efe2d4] bg-[#faf5f0] px-4 py-3">
                      <div className="text-xs text-[#5c493e]">
                        <strong className="text-[#3d2e24]">Biến thể dung tích / màu sắc (tùy chọn)</strong>
                        <p className="mt-0.5 text-[11px] text-[#7c685c]">
                          Mỗi biến thể có SKU và giá riêng. Tồn kho chi nhánh dùng chung theo sản phẩm gốc.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setVariantDrafts((prev) => [
                            ...prev,
                            {
                              id: "",
                              sku: form.sku ? `${form.sku}-V${prev.length + 1}` : "",
                              variantLabel: "",
                              optionType: "Dung tích",
                              price: form.price || "",
                              old: form.old || form.price || "",
                              imageUrl: "",
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#3d2e24] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#523d30]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Thêm biến thể</span>
                      </button>
                    </div>

                    {variantDrafts.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#e6d5c5] px-4 py-8 text-center text-xs text-[#7c685c]">
                        Sản phẩm này chưa có biến thể riêng. Nhấn &quot;Thêm biến thể&quot; để tạo các tùy chọn dung tích hoặc màu sắc.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {variantDrafts.map((draft, idx) => (
                          <div
                            key={`${draft.id || "draft"}-${idx}`}
                            className="rounded-xl border border-[#e6d5c5] bg-white p-3.5"
                          >
                            <div className="mb-2 flex items-center justify-between">
                              <span className="text-xs font-bold text-[#3d2e24]">Biến thể #{idx + 1}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setVariantDrafts((prev) => prev.filter((_, rowIndex) => rowIndex !== idx))
                                }
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                              >
                                <X className="h-3.5 w-3.5" />
                                Xóa
                              </button>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <label className="text-xs font-semibold text-[#5c493e]">
                                SKU biến thể *
                                <input
                                  value={draft.sku}
                                  onChange={(e) =>
                                    setVariantDrafts((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, sku: e.target.value } : item)),
                                    )
                                  }
                                  placeholder="NARI-SRM-001-50ML"
                                  className={inputClass}
                                />
                              </label>
                              <label className="text-xs font-semibold text-[#5c493e]">
                                Tên phân loại *
                                <input
                                  value={draft.variantLabel}
                                  onChange={(e) =>
                                    setVariantDrafts((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, variantLabel: e.target.value } : item,
                                      ),
                                    )
                                  }
                                  placeholder="50ml / Màu #01 Hồng Đất"
                                  className={inputClass}
                                />
                              </label>
                              <label className="text-xs font-semibold text-[#5c493e]">
                                Nhóm thuộc tính
                                <input
                                  value={draft.optionType}
                                  onChange={(e) =>
                                    setVariantDrafts((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, optionType: e.target.value } : item,
                                      ),
                                    )
                                  }
                                  placeholder="Dung tích"
                                  className={inputClass}
                                />
                              </label>
                              <label className="text-xs font-semibold text-[#5c493e]">
                                Ảnh riêng (tùy chọn)
                                <input
                                  value={draft.imageUrl}
                                  onChange={(e) =>
                                    setVariantDrafts((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, imageUrl: e.target.value } : item,
                                      ),
                                    )
                                  }
                                  placeholder="https://... hoặc /..."
                                  className={inputClass}
                                />
                              </label>
                              <label className="text-xs font-semibold text-[#5c493e]">
                                Giá bán (VND) *
                                <input
                                  type="number"
                                  min={0}
                                  value={draft.price}
                                  onChange={(e) =>
                                    setVariantDrafts((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, price: e.target.value } : item)),
                                    )
                                  }
                                  className={inputClass}
                                />
                              </label>
                              <label className="text-xs font-semibold text-[#5c493e]">
                                Giá gốc (VND)
                                <input
                                  type="number"
                                  min={0}
                                  value={draft.old}
                                  onChange={(e) =>
                                    setVariantDrafts((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, old: e.target.value } : item)),
                                    )
                                  }
                                  className={inputClass}
                                />
                              </label>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* SUB-TAB 3: MEDIA */}
                  <div className={drawerTab === "media" ? "space-y-4" : "hidden"}>
                    <div className="flex flex-col gap-4 rounded-2xl border border-[#e6d5c5] bg-[#faf5f0]/60 p-4 sm:flex-row sm:items-center">
                      <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#e6d5c5] bg-white">
                        <AdminImagePreview
                          src={form.image}
                          alt={form.name || "Ảnh sản phẩm"}
                          iconClassName="h-7 w-7 text-[#9e7656]"
                        />
                      </div>
                      <div className="flex-1 space-y-2">
                        <p className="text-xs font-semibold text-[#3d2e24]">
                          Tải ảnh lên Supabase Storage
                        </p>
                        <p className="text-[11px] text-[#6e5a4f]">
                          Hỗ trợ JPEG, PNG hoặc WebP tối đa 5 MB. Sau khi tải xong đường dẫn sẽ tự động điền vào ảnh chính.
                        </p>
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#d8b89c] bg-white px-3.5 py-2 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#f6ece3]">
                          {uploading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" />
                          )}
                          <span>{uploading ? "Đang tải ảnh…" : "Chọn tệp ảnh từ máy"}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => {
                              void uploadImage(e.target.files?.[0]);
                              e.target.value = "";
                            }}
                            className="sr-only"
                          />
                        </label>
                      </div>
                    </div>

                    <label className="block text-xs font-semibold text-[#5c493e]">
                      Đường dẫn ảnh chính *
                      <input
                        required
                        value={form.image}
                        onChange={(e) => setForm({ ...form, image: e.target.value })}
                        placeholder="https://... hoặc /sites/nari/..."
                        className={inputClass}
                      />
                    </label>

                    <label className="block text-xs font-semibold text-[#5c493e]">
                      Album ảnh bổ sung (mỗi dòng một đường dẫn, tối đa 30 ảnh)
                      <textarea
                        rows={5}
                        value={form.imagesText}
                        onChange={(e) => setForm({ ...form, imagesText: e.target.value })}
                        placeholder="https://.../anh-2.jpg&#10;https://.../anh-3.jpg"
                        className={inputClass}
                      />
                    </label>
                  </div>

                  {/* SUB-TAB 3: DETAILS */}
                  <div className={drawerTab === "details" ? "space-y-4" : "hidden"}>
                    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
                      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                      <span>Nội dung HTML hiện hiển thị dưới dạng văn bản an toàn trên cửa hàng.</span>
                    </div>

                    <label className="block text-xs font-semibold text-[#5c493e]">
                      Tổng quan (HTML)
                      <textarea
                        rows={4}
                        value={form.overviewHtml}
                        onChange={(e) => setForm({ ...form, overviewHtml: e.target.value })}
                        className={inputClass}
                      />
                    </label>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block text-xs font-semibold text-[#5c493e]">
                        Thành phần (HTML)
                        <textarea
                          rows={4}
                          value={form.ingredientsHtml}
                          onChange={(e) => setForm({ ...form, ingredientsHtml: e.target.value })}
                          className={inputClass}
                        />
                      </label>

                      <label className="block text-xs font-semibold text-[#5c493e]">
                        Hướng dẫn sử dụng (HTML)
                        <textarea
                          rows={4}
                          value={form.usageHtml}
                          onChange={(e) => setForm({ ...form, usageHtml: e.target.value })}
                          className={inputClass}
                        />
                      </label>
                    </div>

                    <label className="block text-xs font-semibold text-[#5c493e]">
                      Thông số kỹ thuật (mỗi dòng: tên|giá trị)
                      <textarea
                        rows={4}
                        value={form.specsText}
                        onChange={(e) => setForm({ ...form, specsText: e.target.value })}
                        placeholder="Dung tích|473ml&#10;Xuất xứ|Pháp"
                        className={inputClass}
                      />
                    </label>
                  </div>
                </fieldset>
              </div>

              {/* Sticky Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#efe2d4] bg-[#faf5f0] px-6 py-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setForm(emptyProduct);
                    setVariantDrafts([]);
                    setEditing(false);
                    setError("");
                    setNotice("");
                    setDrawerTab("basic");
                  }}
                  className="rounded-xl border border-[#e6d5c5] bg-white px-4 py-2 text-xs font-semibold text-[#5c493e] transition hover:bg-[#f6ece3] disabled:opacity-50"
                >
                  Đặt lại biểu mẫu
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={closeProductDrawer}
                    className="rounded-xl px-4 py-2 text-xs font-semibold text-[#6e5a4f] transition hover:bg-[#efe2d4]/60"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={busy || categories.length === 0 || brands.length === 0}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#3d2e24] px-5 py-2.5 text-xs font-semibold text-[#faf5f0] shadow-sm transition hover:bg-[#2a1f18] disabled:opacity-50"
                  >
                    {(saving || uploading) && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    <span>
                      {saving ? "Đang lưu…" : uploading ? "Đang tải ảnh…" : "Lưu sản phẩm"}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </aside>
        </div>
      )}
    </>
  );

  if (embedded) {
    return content;
  }

  return (
    <BackofficeShell
      sectionLabel="Quản trị ERP"
      userLabel={userLabel}
      roleLabel={roleLabel}
      branchLabel={branchLabel}
      navGroups={ADMIN_PRODUCTS_NAV_GROUPS}
      topbarActions={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void loadProducts({ syncBanners: true, background: true });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6d5c5] bg-white px-3 py-1.5 text-xs font-semibold text-[#3d2e24] transition hover:bg-[#faf5f0] disabled:opacity-50"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", (initialLoading || refreshing) && "animate-spin")} />
            <span>{initialLoading || refreshing ? "Đang tải…" : "Đồng bộ"}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={openCreateDrawer}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#3d2e24] px-3.5 py-1.5 text-xs font-semibold text-[#faf5f0] shadow-sm transition hover:bg-[#2a1f18] disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm sản phẩm</span>
          </button>
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => {
              void handleLogout();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50/70 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{loggingOut ? "Đang thoát…" : "Đăng xuất"}</span>
          </button>
        </>
      }
    >
      {content}
    </BackofficeShell>
  );
}
