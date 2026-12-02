"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function readFile(relPath) {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

test("Wave P8: AdminProductsView & AdminBannerEditor fix preview, bold inputs, hidden-tab submit & empty variant price", () => {
  const bannerSrc = readFile("src/components/sites/nari/admin-banner-editor.tsx");
  assert.match(bannerSrc, /font-normal/, "banner inputClass should reset inherited font-semibold");
  assert.match(bannerSrc, /BannerImagePreview/, "banner editor should render live image preview");
  assert.match(bannerSrc, /onError/, "banner image preview should gracefully handle broken image URLs");
  assert.match(bannerSrc, /min-w-0/, "banner fieldset should guard against flex/grid overflow");

  const productsSrc = readFile("src/components/sites/nari/admin-products-view.tsx");
  assert.match(productsSrc, /font-normal/, "product inputClass should reset inherited font-semibold");
  assert.match(productsSrc, /<form[^>]*noValidate/, "product drawer form must use noValidate so hidden tabs never block submit");
  assert.match(productsSrc, /vPriceRaw\s*=\s*draft\.price\.trim\(\)[\s\S]*?vPriceRaw\s*===\s*""/, "variant validation must reject empty price string instead of coercing to 0");
  assert.doesNotMatch(productsSrc, /placeholder-product\.jpg/, "sample CSV must not reference non-existent placeholder-product.jpg");
  assert.doesNotMatch(productsSrc, /<span>\+\s*Thêm sản phẩm<\/span>/, "Add Product button must not duplicate the + sign next to Plus icon");
  assert.match(productsSrc, /\/quan-tri\?tab=reviews/, "Products sidebar should include Đánh giá & Hỏi đáp link");
  assert.match(productsSrc, /catalogAdminCache/, "AdminProductsView should cache catalog payload to avoid table skeleton flash");
  assert.match(productsSrc, /Escape/, "AdminProductsView should support Escape key dismissal for drawers/modals");
});

test("Wave P8: Backoffice skeletons, PortalUI typography, legacy /quan-tri auth & Luxury Silk AccessDenied", () => {
  const skeletonsSrc = readFile("src/components/sites/nari/ui-skeletons.tsx");
  assert.match(
    skeletonsSrc,
    /AdminErpSkeleton[\s\S]*?lg:grid-cols-\[260px_minmax\(0,1fr\)\]/,
    "AdminErpSkeleton must match BackofficeShell 260px sidebar grid",
  );

  const portalUiSrc = readFile("src/components/sites/nari/portal/portal-ui.tsx");
  assert.match(portalUiSrc, /<h2[^>]*font-sans/, "SectionCard compact h2 should use font-sans");
  assert.match(portalUiSrc, /<h3[^>]*font-sans/, "EmptyStateCard compact h3 should use font-sans");

  const quanTriPageSrc = readFile("src/app/quan-tri/page.tsx");
  assert.match(quanTriPageSrc, /initialTab/, "QuanTriPage should pass initialTab from searchParams");
  assert.match(
    quanTriPageSrc,
    /return\s*\(?\s*<AdminErpLoader[\s\S]*?initialSession=\{user\}[\s\S]*?permissions=\{getRolePermissions\(session\.role\)\}/,
    "Legacy cookie path in QuanTriPage must pass initialSession to avoid locking out authenticated staff",
  );

  const deniedSrc = readFile("src/components/sites/nari/admin-access-denied.tsx");
  assert.doesNotMatch(deniedSrc, /nari_identity\.provisioned_identities/, "Access denied view must not expose internal DB table names");
  assert.doesNotMatch(deniedSrc, /bg-\[#f3f6f4\]/, "Access denied view should use Luxury Silk palette instead of legacy mint-gray");

  assert.ok(fs.existsSync(path.join(process.cwd(), "src/app/nhan-vien/loading.tsx")), "Staff portal should have a route-level loading.tsx");
});

test("Wave P8: AdminErpView cache, toast z-[60], negative stock input, keep-alive sub-tabs & PortalPageHeader", () => {
  const erpSrc = readFile("src/components/sites/nari/admin-erp-view.tsx");
  assert.match(erpSrc, /adminErpCache/, "AdminErpView should cache datasets across SPA transitions");
  assert.match(erpSrc, /Promise\.allSettled/, "AdminErpView should use Promise.allSettled so one failing endpoint does not wipe all data");
  assert.match(erpSrc, /z-\[60\]/, "AdminErpView toast must sit above z-50 modals");
  assert.match(erpSrc, /mountedSubTabs/, "AdminErpView should keep visited sub-panels mounted across tab switches");
  assert.match(erpSrc, /onSelect:\s*\(\)\s*=>\s*selectTab\("products"\)/, "AdminErpView sidebar should switch to products tab client-side without full route reload");
  assert.match(erpSrc, /<AdminProductsView\s+embedded/, "AdminErpView should embed AdminProductsView in keep-alive mode");
  assert.match(erpSrc, /title="Khuyến mãi & Voucher"/, "Vouchers tab should render consistent PortalPageHeader");
  assert.match(erpSrc, /title="Báo cáo & Bảo hành RMA"/, "Analytics/RMA tab should render consistent PortalPageHeader");
  assert.match(erpSrc, /title="Đánh giá & Hỏi đáp"/, "Reviews tab should render consistent PortalPageHeader");
  assert.match(erpSrc, /canCancelPendingOrders/, "AdminErpView should honor orders:cancel_pending permission");
});

test("Wave P8: Admin sub-panels (RMA, Vouchers, Reviews) & StaffWorkspace isolation and error handling", () => {
  const rmaSrc = readFile("src/components/sites/nari/admin-analytics-rma-panel.tsx");
  assert.match(rmaSrc, /handleRmaSearchSubmit/, "RMA search submit should always trigger reload via rmaRefreshKey without permanent loading freeze");

  const vouchersSrc = readFile("src/components/sites/nari/admin-vouchers-panel.tsx");
  assert.match(vouchersSrc, /modalError/, "Voucher & Flash Sale modals must display inline modalError above backdrop");
  assert.match(vouchersSrc, /\/api\/admin\/products/, "Flash Sale modal should load active products for a product picker");

  const reviewsSrc = readFile("src/components/sites/nari/admin-reviews-panel.tsx");
  assert.match(reviewsSrc, /debouncedSearch/, "AdminReviewsPanel should debounce search queries");
  assert.match(reviewsSrc, /embedded\?:/, "AdminReviewsPanel should support embedded mode for CSKH workspace");
  assert.doesNotMatch(reviewsSrc, /"★"\.repeat/, "AdminReviewsPanel should use Lucide Star icons instead of raw Unicode stars");

  const staffViewSrc = readFile("src/components/sites/nari/staff-workspace-view.tsx");
  assert.match(staffViewSrc, /key=\{workspace\.slug\}/, "StaffWorkspaceConsole must be keyed by workspace.slug to prevent stale state bleed");
  assert.match(staffViewSrc, /href:\s*"\/quan-tri"/, "StaffWorkspaceView should provide a sidebar link back to /quan-tri");

  const staffConsoleSrc = readFile("src/components/sites/nari/staff-workspace-console.tsx");
  assert.match(staffConsoleSrc, /fetchJsonChecked/, "StaffWorkspaceConsole should surface HTTP/API errors instead of swallowing them");
  assert.match(staffConsoleSrc, /confirmCancelOrderId/, "StaffWorkspaceConsole should require confirmation before cancelling an order");
});
