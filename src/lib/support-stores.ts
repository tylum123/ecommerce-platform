/**
 * Support, Store Locator, Warranty & Footer service module.
 * Store branches derive from PostgreSQL data when supplied; returns [] cleanly when absent.
 */

import type { StoreBranchInfo, SupportTopic } from "@/lib/backend-contracts";
import { BRAND_CONFIG } from "@/lib/brand-config";
import { matchesVietnameseSearch } from "@/lib/text-search";
export type { StoreBranchInfo, SupportTopic };

export interface WarrantyPolicySection {
  title: string;
  period: string;
  coverage: string[];
  conditions: string[];
  brands: string[];
}

export interface WarrantyPolicyData {
  title: string;
  hotline: string;
  policySummary: string;
  generalTerms: string[];
  categories: WarrantyPolicySection[];
  processSteps: Array<{
    step: number;
    title: string;
    description: string;
  }>;
}

export interface WarrantyLookupResult {
  found: boolean;
  query: string;
  customerName?: string;
  phone?: string;
  serialNumber?: string;
  productName?: string;
  brand?: string;
  purchaseDate?: string;
  warrantyExpireDate?: string;
  warrantyStatus?: "active" | "expired" | "processing";
  branchName?: string;
  message: string;
}

export interface FooterLinkItem {
  name: string;
  href: string;
  isExternal?: boolean;
}

export interface FooterColumn {
  title: string;
  links: FooterLinkItem[];
}

export interface FooterData {
  hotline: {
    shopping: string;
    hours: string;
    email: string;
  };
  benefits: Array<{
    title: string;
    description: string;
    icon: string;
  }>;
  columns: FooterColumn[];
  topKeywords: Array<{
    name: string;
    url: string;
  }>;
  companyInfo: {
    name: string;
    license: string;
    address: string;
    copyright: string;
  };
}

// ----------------------------------------------------------------------
// Store Locator Services
// ----------------------------------------------------------------------

export function getStoreBranches(branches: StoreBranchInfo[] = []): StoreBranchInfo[] {
  return branches;
}

export function getStoreCities(branches: StoreBranchInfo[] = []): string[] {
  const cities = Array.from(new Set(branches.map((b) => b.city)));
  return ["Tất cả Tỉnh/Thành", ...cities];
}

export function getStoreDistricts(city?: string, branches: StoreBranchInfo[] = []): string[] {
  if (!city || city === "Tất cả Tỉnh/Thành") {
    const districts = Array.from(new Set(branches.map((b) => b.district)));
    return ["Tất cả Quận/Huyện", ...districts];
  }
  const filtered = branches.filter((b) => b.city.toLowerCase() === city.toLowerCase());
  const districts = Array.from(new Set(filtered.map((b) => b.district)));
  return ["Tất cả Quận/Huyện", ...districts];
}

export function filterStoreBranches(
  options: {
    city?: string;
    district?: string;
    query?: string;
  },
  branches: StoreBranchInfo[] = []
): StoreBranchInfo[] {
  return branches.filter((branch) => {
    if (options.city && options.city !== "Tất cả Tỉnh/Thành") {
      if (branch.city.toLowerCase() !== options.city.toLowerCase()) {
        return false;
      }
    }
    if (options.district && options.district !== "Tất cả Quận/Huyện") {
      if (branch.district.toLowerCase() !== options.district.toLowerCase()) {
        return false;
      }
    }
    if (options.query && options.query.trim()) {
      const haystack = `${branch.name} ${branch.address} ${branch.city} ${branch.district}`;
      if (!matchesVietnameseSearch(haystack, options.query)) {
        return false;
      }
    }
    return true;
  });
}

// ----------------------------------------------------------------------
// Support Topic & FAQ Services
// ----------------------------------------------------------------------

const supportTopics: SupportTopic[] = [
  {
    slug: "huong-dan-dat-hang",
    title: "Hướng dẫn đặt hàng tại Nari Home",
    category: "Mua hàng & Giao nhanh 2H",
    summary:
      "Quy trình tìm kiếm sản phẩm, thêm vào giỏ hàng, kiểm tra ưu đãi và hoàn tất thông tin nhận hàng tại Nari Home.",
    sourceUrl: "https://narihome.io.vn/ho-tro/huong-dan-dat-hang",
    sections: [
      {
        heading: "Bước 1: Tìm kiếm và chọn sản phẩm",
        body: [
          "Sử dụng thanh tìm kiếm hoặc danh mục sản phẩm để chọn mặt hàng mong muốn.",
          "Kiểm tra giá, thông số, dung tích và nhấn Thêm vào giỏ hàng hoặc Mua ngay.",
        ],
      },
      {
        heading: "Bước 2: Kiểm tra giỏ hàng và địa chỉ nhận hàng",
        body: [
          "Điền đầy đủ họ tên, số điện thoại 10 chữ số và địa chỉ tỉnh/thành, quận/huyện, phường/xã.",
          "Chọn phương thức thanh toán (COD khi nhận hàng hoặc thanh toán trực tuyến) và xác nhận đơn.",
        ],
      },
    ],
  },
  {
    slug: "giao-nhanh-2h",
    title: "Chính sách Giao nhanh miễn phí 2H (NariNow)",
    category: "Mua hàng & Giao nhanh 2H",
    summary:
      "Dịch vụ giao hàng nhanh trong 2 giờ áp dụng cho đơn từ 90.000đ tại các khu vực có hệ thống cửa hàng Nari Home.",
    sourceUrl: "https://narihome.io.vn/ho-tro/giao-nhanh-2h",
    sections: [
      {
        heading: "Điều kiện áp dụng NariNow 2H",
        body: [
          "Áp dụng cho đơn hàng từ 90.000đ trở lên tại các quận/huyện nội thành có chi nhánh Nari Home.",
          "Khung giờ đặt hàng từ 08:00 - 18:00 sẽ được giao trong vòng 2 giờ cùng ngày.",
        ],
      },
      {
        heading: "Cam kết giao đúng hẹn",
        body: [
          "Trường hợp trễ hẹn ngoài lý do bất khả kháng, khách hàng được tặng phiếu mua hàng 100.000đ theo quy định của Nari Home.",
        ],
      },
    ],
  },
  {
    slug: "phuong-thuc-thanh-toan",
    title: "Phương thức thanh toán",
    category: "Thanh toán & Đổi trả",
    summary:
      "Nari Home hỗ trợ đa dạng hình thức thanh toán an toàn: COD tiền mặt, chuyển khoản VietQR, VNPAY, MoMo và thẻ ngân hàng.",
    sourceUrl: "https://narihome.io.vn/ho-tro/phuong-thuc-thanh-toan",
    sections: [
      {
        heading: "Thanh toán khi nhận hàng (COD)",
        body: [
          "Khách hàng được kiểm tra ngoại quan kiện hàng trước khi thanh toán cho nhân viên giao vận.",
        ],
      },
      {
        heading: "Thanh toán trực tuyến an toàn",
        body: [
          "Hỗ trợ quét mã VietQR, ví điện tử và thẻ ATM/Visa/Mastercard với xác thực bảo mật.",
        ],
      },
    ],
  },
  {
    slug: "chinh-sach-doi-tra",
    title: "Chính sách đổi trả trong 30 ngày",
    category: "Thanh toán & Đổi trả",
    summary:
      "Cam kết hỗ trợ đổi trả miễn phí trong vòng 30 ngày đối với sản phẩm lỗi từ nhà sản xuất hoặc giao nhầm.",
    sourceUrl: "https://narihome.io.vn/ho-tro/chinh-sach-doi-tra",
    sections: [
      {
        heading: "Điều kiện đổi trả",
        body: [
          "Sản phẩm còn nguyên tem mác, hóa đơn mua hàng và chưa qua sử dụng (ngoại trừ trường hợp lỗi kỹ thuật/kích ứng theo xác nhận chuyên môn).",
        ],
      },
      {
        heading: "Hình thức tiếp nhận",
        body: [
          "Quý khách có thể mang trực tiếp đến hệ thống cửa hàng Nari Home hoặc liên hệ hotline 1800 6324 để được thu hồi tận nơi.",
        ],
      },
    ],
  },
  {
    slug: "tai-khoan",
    title: "Hướng dẫn đăng ký và quản lý tài khoản",
    category: "Tài khoản & Xác thực",
    summary:
      "Đăng ký thành viên Nari Home để tích điểm Nari Rewards, theo dõi đơn hàng và quản lý sổ địa chỉ nhận hàng.",
    sourceUrl: "https://narihome.io.vn/ho-tro/tai-khoan",
    sections: [
      {
        heading: "Quyền lợi thành viên Nari Rewards",
        body: [
          "Tích điểm trên mọi hóa đơn mua sắm mỹ phẩm chính hãng tại Nari Home.",
          "Nhận ưu đãi sinh nhật và miễn phí vận chuyển theo hạng thành viên.",
        ],
      },
    ],
  },
  {
    slug: "ma-xac-thuc-otp",
    title: "Xác thực email & Khôi phục mật khẩu tài khoản",
    category: "Tài khoản & Xác thực",
    summary:
      "Hướng dẫn xác thực email khi đăng ký tài khoản Nari Home bằng Email & Mật khẩu và cách khôi phục mật khẩu qua email khi cần.",
    sourceUrl: "https://narihome.io.vn/ho-tro/ma-xac-thuc-otp",
    sections: [
      {
        heading: "Đăng nhập và xác thực email tài khoản",
        body: [
          "Tài khoản Nari Home sử dụng cơ chế đăng ký và đăng nhập bằng Email và Mật khẩu bảo mật.",
          "Sau khi đăng ký, hệ thống có thể gửi email xác thực đến hộp thư bạn đã cung cấp để kích hoạt và bảo vệ tài khoản.",
        ],
      },
      {
        heading: "Khôi phục mật khẩu qua email",
        body: [
          "Nếu quên mật khẩu, hãy chọn \"Quên mật khẩu\" tại màn hình đăng nhập và nhập đúng email đã đăng ký để nhận liên kết đặt lại mật khẩu.",
          "Trường hợp không thấy email trong hộp thư đến, vui lòng kiểm tra thư mục Spam/Quảng cáo trước khi gửi lại yêu cầu, hoặc liên hệ tổng đài 1800 6324 để được hỗ trợ.",
        ],
      },
    ],
  },
  {
    slug: "gioi-thieu",
    title: "Giới thiệu Nari Home — Chất lượng thật, Giá trị thật",
    category: "Giới thiệu & Liên hệ",
    summary:
      "Nari Home phân phối mỹ phẩm và sản phẩm chăm sóc sắc đẹp chính hãng 100% trên toàn quốc.",
    sourceUrl: "https://narihome.io.vn/ho-tro/gioi-thieu",
    sections: [
      {
        heading: "Sứ mệnh & Cam kết chính hãng",
        body: [
          "Nari Home cam kết 100% sản phẩm có nguồn gốc xuất xứ rõ ràng, đầy đủ tem phụ tiếng Việt và hóa đơn VAT.",
          "Đền bù 200% giá trị đơn hàng nếu phát hiện hàng không chính hãng.",
        ],
      },
    ],
  },
  {
    slug: "chinh-sach-bao-mat",
    title: "Chính sách bảo mật thông tin khách hàng",
    category: "Chính sách & Bảo mật",
    summary:
      "Quy định về thu thập, lưu trữ, mã hóa và bảo vệ dữ liệu cá nhân của khách hàng tại Nari Home.",
    sourceUrl: "https://narihome.io.vn/ho-tro/chinh-sach-bao-mat",
    sections: [
      {
        heading: "Phạm vi bảo vệ dữ liệu",
        body: [
          "Thông tin cá nhân, địa chỉ giao hàng và lịch sử đơn hàng được bảo mật tuyệt đối và chỉ phục vụ xử lý đơn hàng, bảo hành và chăm sóc khách hàng.",
        ],
      },
    ],
  },
  {
    slug: "dieu-khoan-su-dung",
    title: "Điều khoản sử dụng và quy định giao dịch chung",
    category: "Chính sách & Bảo mật",
    summary:
      "Các điều khoản chung áp dụng khi mua sắm sản phẩm trực tuyến trên hệ thống Nari Home.",
    sourceUrl: "https://narihome.io.vn/ho-tro/dieu-khoan-su-dung",
    sections: [
      {
        heading: "Quy định giao dịch",
        body: [
          "Giá niêm yết trên website đã bao gồm thuế VAT theo quy định hiện hành.",
          "Mọi khiếu nại phát sinh được tiếp nhận và giải quyết minh bạch qua tổng đài CSKH.",
        ],
      },
    ],
  },
  {
    slug: "lien-he",
    title: "Thông tin liên hệ & Tổng đài tư vấn",
    category: "Giới thiệu & Liên hệ",
    summary:
      "Kênh liên hệ trực tiếp với bộ phận Chăm sóc khách hàng Nari Home hoạt động từ 08:00 - 22:00 mỗi ngày.",
    sourceUrl: "https://narihome.io.vn/ho-tro/lien-he",
    sections: [
      {
        heading: "Tổng đài miễn cước",
        body: [
          `Tư vấn mua hàng & khiếu nại: ${BRAND_CONFIG.hotline} (Miễn phí).`,
          `Email hỗ trợ: ${BRAND_CONFIG.supportEmail}.`,
        ],
      },
    ],
  },
];

export function getSupportCategories(): string[] {
  return Array.from(new Set(supportTopics.map((t) => t.category)));
}

export function getSupportTopics(): SupportTopic[] {
  return supportTopics;
}

export function getSupportTopicBySlug(slug: string): SupportTopic | undefined {
  return supportTopics.find((t) => t.slug === slug);
}

export function searchSupportTopics(query: string): SupportTopic[] {
  if (!query || !query.trim()) return supportTopics;
  return supportTopics.filter((t) => {
    const sectionsText = t.sections
      .map((s) => `${s.heading} ${s.body.join(" ")}`)
      .join(" ");
    return matchesVietnameseSearch(`${t.title} ${t.summary} ${t.category} ${sectionsText}`, query);
  });
}

// ----------------------------------------------------------------------
// Warranty Policy & Lookup Services
// ----------------------------------------------------------------------

const warrantyPolicyData: WarrantyPolicyData = {
  title: "Trung Tâm Bảo Hành & Chính Sách Hậu Mãi Nari Home",
  hotline: "1800 6324 (Phím 1 hoặc gửi yêu cầu online)",
  policySummary:
    "Nari Home cam kết phân phối 100% hàng chính hãng, đầy đủ hóa đơn chứng từ VAT và tem phụ tiếng Việt. Tất cả sản phẩm thiết bị làm đẹp, phụ kiện điện tử và đồ gia dụng do Nari Home phân phối đều được hưởng chế độ bảo hành chính hãng từ nhà sản xuất hoặc trung tâm bảo hành ủy quyền.",
  generalTerms: [
    "Thời hạn bảo hành được tính từ ngày xuất hóa đơn mua hàng thành công tại Nari Home.",
    "Khách hàng có thể mang máy đến trực tiếp bất kỳ chi nhánh Nari Home nào trên toàn quốc hoặc gửi qua bưu điện/chuyển phát nhanh.",
    "Sản phẩm bảo hành cần có hóa đơn mua hàng / số điện thoại đặt hàng hoặc tem bảo hành, số Serial còn nguyên vẹn.",
    "Lỗi kỹ thuật từ nhà sản xuất trong vòng 30 ngày đầu được áp dụng chính sách 1 đổi 1 miễn phí.",
  ],
  categories: [
    {
      title: "Thiết bị làm đẹp & Chăm sóc cá nhân",
      period: "12 – 24 tháng (tùy theo nhãn hàng)",
      brands: ["Halio", "Foreo", "Panasonic", "Philips", "Emmié by Happy Skin"],
      coverage: [
        "Máy rửa mặt, máy đẩy tinh chất dưỡng da, máy massage mặt và mắt.",
        "Máy sấy tóc ion, máy uốn/duỗi tóc tạo kiểu chuyên nghiệp.",
        "Lỗi không lên nguồn, pin không nhận sạc, lỗi motor rung, lỗi sóng rung siêu âm.",
      ],
      conditions: [
        "Thân máy không có dấu hiệu nứt vỡ, cạy mở, biến dạng do va đập hoặc ngâm nước ngoài chuẩn kháng nước quy định.",
        "Sản phẩm còn nguyên số Serial hoặc tem bảo hành chính hãng.",
      ],
    },
    {
      title: "Phụ kiện điện tử, Củ sạc & Cáp sạc",
      period: "12 – 18 tháng (1 đổi 1)",
      brands: ["Anker", "Ugreen", "Baseus", "Energizer", "JBL"],
      coverage: [
        "Củ sạc nhanh GaN, pin sạc dự phòng, cáp sạc USB-C / Lightning, tai nghe.",
        "Lỗi không vào điện, ngắt sạc bất thường, không kích hoạt sạc nhanh chuẩn PD/QC.",
      ],
      conditions: [
        "Cáp không bị đứt gãy lõi dây, chân tiếp xúc không bị rỉ sét do hóa chất hoặc cháy chập ngoại vi.",
        "Củ sạc còn nguyên vẹn tem bảo hành và vỏ ngoài.",
      ],
    },
    {
      title: "Đồ gia dụng & Thiết bị thông minh",
      period: "12 – 24 tháng chính hãng",
      brands: ["Havatek", "Philips", "Gaabor", "BlueStone", "LocknLock"],
      coverage: [
        "Nồi chiên không dầu, ấm đun nước, máy lọc không khí mini, bàn ủi hơi nước.",
        "Lỗi mâm nhiệt, bo mạch điều khiển điện tử, quạt hút tản nhiệt.",
      ],
      conditions: [
        "Sử dụng đúng điện áp quy định (220V), không can thiệp sửa chữa tại bên thứ ba chưa được cấp phép.",
      ],
    },
  ],
  processSteps: [
    {
      step: 1,
      title: "Đăng ký yêu cầu bảo hành",
      description:
        "Nhập số điện thoại hoặc mã đơn hàng/Serial tại trang Tra cứu bảo hành hoặc liên hệ hotline 1800 6324.",
    },
    {
      step: 2,
      title: "Tiếp nhận và kiểm định thiết bị",
      description:
        "Gửi sản phẩm tại cửa hàng Nari Home gần nhất hoặc gửi qua chuyển phát bưu điện về Trung tâm bảo hành.",
    },
    {
      step: 3,
      title: "Xử lý bảo hành / Đổi mới",
      description:
        "Kỹ thuật viên hãng kiểm tra, xử lý trong 3 - 7 ngày làm việc và gửi trả tận tay khách hàng.",
    },
  ],
};

export function getWarrantyPolicyData(): WarrantyPolicyData {
  return warrantyPolicyData;
}

export function lookupWarrantyDraft(query: string): WarrantyLookupResult {
  return {
    found: false,
    query: query.trim(),
    message:
      "Chưa kết nối dữ liệu bảo hành đã xác minh. Không thể xác nhận bảo hành; vui lòng liên hệ trực tiếp Nari Home.",
  };
}

// ----------------------------------------------------------------------
// Footer Data Service
// ----------------------------------------------------------------------

export function getFooterData(): FooterData {
  return {
    hotline: {
      shopping: `${BRAND_CONFIG.hotline} (Miễn phí)`,
      hours: "08:00 - 22:00 mỗi ngày",
      email: BRAND_CONFIG.supportEmail,
    },
    benefits: [
      {
        title: "Thanh toán khi nhận hàng",
        description: "Kiểm tra hàng trước khi thanh toán COD",
        icon: "CreditCard",
      },
      {
        title: "Giao nhanh miễn phí 2H",
        description: "NariNow áp dụng đơn từ 90K tại nội thành",
        icon: "Truck",
      },
      {
        title: "30 ngày đổi trả miễn phí",
        description: "Đổi trả tận tâm nếu lỗi kỹ thuật từ nhà sản xuất",
        icon: "RotateCcw",
      },
      {
        title: "Thương hiệu uy tín toàn cầu",
        description: "100% chính hãng, đền 200% nếu phát hiện hàng giả",
        icon: "ShieldCheck",
      },
    ],
    columns: [
      {
        title: "HỖ TRỢ KHÁCH HÀNG",
        links: [
          { name: "Hotline CSKH: 1800 6324 (Miễn phí)", href: "tel:18006324" },
          { name: "Hệ thống cửa hàng toàn quốc", href: "/he-thong-cua-hang" },
          { name: "Trung tâm bảo hành Nari Home", href: "/bao-hanh" },
          { name: "Trung tâm hỗ trợ & FAQ", href: "/ho-tro" },
          { name: "Hướng dẫn đặt hàng", href: "/ho-tro/huong-dan-dat-hang" },
          { name: "Giao nhanh 2H (NariNow)", href: "/ho-tro/giao-nhanh-2h" },
          { name: "Phương thức thanh toán", href: "/ho-tro/phuong-thuc-thanh-toan" },
          { name: "Chính sách đổi trả 30 ngày", href: "/ho-tro/chinh-sach-doi-tra" },
        ],
      },
      {
        title: "VỀ NARI HOME",
        links: [
          { name: "Giới thiệu Nari Home", href: "/gioi-thieu" },
          { name: "Chính sách bảo mật thông tin", href: "/ho-tro/chinh-sach-bao-mat" },
          { name: "Điều khoản sử dụng", href: "/ho-tro/dieu-khoan-su-dung" },
          { name: "Thông tin liên hệ & Văn phòng", href: "/ho-tro/lien-he" },
          { name: "Xác thực email & khôi phục mật khẩu", href: "/ho-tro/ma-xac-thuc-otp" },
          { name: "Tài khoản thành viên", href: "/ho-tro/tai-khoan" },
        ],
      },
      {
        title: "HỢP TÁC & DỊCH VỤ",
        links: [
          { name: "Chăm sóc da mặt", href: "/danh-muc/cham-soc-da-mat-c4.html" },
          { name: "Tra cứu hệ thống chi nhánh", href: "/he-thong-cua-hang" },
          { name: "Tra cứu kích hoạt bảo hành", href: "/bao-hanh" },
          { name: "Tra cứu đơn hàng", href: "/tra-cuu-don-hang" },
        ],
      },
      {
        title: "KẾT NỐI VỚI NARI HOME",
        links: [
          { name: "Hotline CSKH: 1800 6324", href: "tel:18006324" },
          { name: "Trung tâm hỗ trợ trực tuyến", href: "/ho-tro" },
          { name: "Fanpage Nari Home", href: "https://www.facebook.com/narihome.vn", isExternal: true },
        ],
      },
    ],
    topKeywords: [
      { name: "Chăm Sóc Da Mặt", url: "/danh-muc/cham-soc-da-mat-c4.html" },
      { name: "Sữa Rửa Mặt", url: "/danh-muc/sua-rua-mat-c19.html" },
      { name: "Nari Botanicals", url: "/thuong-hieu/nari-botanicals.html" },
      { name: "Nari Lab", url: "/thuong-hieu/nari-lab.html" },
      { name: "Serum Phục Hồi", url: "/tim-kiem?q=serum" },
      { name: "Gel Rửa Mặt Dịu Nhẹ", url: "/tim-kiem?q=sua+rua+mat" },
      { name: "Nari Deals", url: "/deals-dang-dien-ra.html" },
      { name: "Sản Phẩm Bán Chạy", url: "/san-pham-ban-chay.html" },
      { name: "Hàng Mới Về", url: "/hang-moi-ve.html" },
      { name: "Hệ Thống Cửa Hàng", url: "/he-thong-cua-hang" },
    ],
    companyInfo: {
      name: "CÔNG TY CỔ PHẦN MỸ PHẨM NARI HOME",
      license: "Giấy chứng nhận ĐKKD số 0313612829 do Sở Kế hoạch và Đầu tư TP.HCM cấp ngày 13/01/2016",
      address: "Trụ sở chính: 71 Hoàng Hoa Thám, Phường Tân Bình, Thành phố Hồ Chí Minh",
      copyright: "Bản quyền © 2016 - 2026 Nari Home.",
    },
  };
}

// ----------------------------------------------------------------------
// Beauty Guide Articles (Cẩm nang chăm sóc da & mỹ phẩm Nari Home)
// ----------------------------------------------------------------------

export interface BeautyGuideSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface BeautyGuideArticle {
  slug: string;
  title: string;
  topic: string;
  author: string;
  date: string;
  readTime: string;
  image: string;
  summary: string;
  sections: BeautyGuideSection[];
  relatedCategory: {
    name: string;
    href: string;
  };
  relatedQuery?: {
    label: string;
    href: string;
  };
}

export const BEAUTY_GUIDE_TOPICS = [
  "Tất cả",
  "Làm sạch & Cân bằng",
  "Serum & Đặc trị",
  "Chống nắng & Bảo vệ",
  "Dưỡng ẩm & Phục hồi",
] as const;

export const BEAUTY_GUIDE_ARTICLES: readonly BeautyGuideArticle[] = [
  {
    slug: "quy-trinh-lam-sach-kep-double-cleansing",
    title: "Quy trình làm sạch kép Double Cleansing giúp lỗ chân lông thông thoáng mỗi tối",
    topic: "Làm sạch & Cân bằng",
    author: "Ban Biên Tập Nari Home",
    date: "18/11/2026",
    readTime: "5 phút đọc",
    image: "/nari-home-banner.jpg",
    summary:
      "Làm sạch kép kết hợp tẩy trang và sữa rửa mặt dịu nhẹ là bước nền tảng giúp loại bỏ hoàn toàn kem chống nắng, bụi mịn và dầu thừa mà vẫn giữ độ ẩm tự nhiên của làn da.",
    sections: [
      {
        heading: "Vì sao một bước rửa mặt là chưa đủ vào cuối ngày?",
        paragraphs: [
          "Kem chống nắng bám bền, lớp trang điểm và bã nhờn oxy hóa đều có gốc dầu nên rất khó hòa tan hoàn toàn chỉ với nước hoặc sữa rửa mặt tạo bọt thông thường.",
          "Áp dụng quy trình làm sạch kép giúp hòa tan tạp chất gốc dầu trước, sau đó làm sạch cặn bụi bẩn gốc nước mà không cần chà xát mạnh gây tổn thương hàng rào da.",
        ],
      },
      {
        heading: "2 bước thực hiện đúng chuẩn tại nhà",
        paragraphs: [
          "Bạn chỉ cần dành 2 phút mỗi buổi tối với thao tác nhẹ nhàng theo chuyển động tròn từ trong ra ngoài.",
        ],
        bullets: [
          "Bước 1 — Tẩy trang: Dùng nước tẩy trang micellar hoặc dầu/sáp tẩy trang để hòa tan kem chống nắng và lớp makeup. Nếu dùng dầu tẩy trang, nhớ nhũ hóa kỹ với nước ấm.",
          "Bước 2 — Sữa rửa mặt dịu nhẹ: Tạo bọt mịn trên lòng bàn tay trước khi áp lên da, massage 40–60 giây tập trung vùng chữ T rồi rửa sạch bằng nước mát.",
          "Hoàn thiện: Thấm khô bằng khăn mềm dùng riêng và cân bằng ẩm ngay với toner trong vòng 60 giây.",
        ],
      },
    ],
    relatedCategory: {
      name: "Chăm Sóc Da Mặt",
      href: "/danh-muc/cham-soc-da-mat-c4.html",
    },
    relatedQuery: {
      label: "Khám phá sữa rửa mặt dịu nhẹ",
      href: "/danh-muc/sua-rua-mat-c19.html",
    },
  },
  {
    slug: "cach-chon-sua-rua-mat-ph-can-bang",
    title: "Cách chọn sữa rửa mặt pH 5.5 dịu nhẹ cho từng loại da: Da dầu, da khô và da nhạy cảm",
    topic: "Làm sạch & Cân bằng",
    author: "Chuyên Viên Tư Vấn Nari Home",
    date: "15/11/2026",
    readTime: "4 phút đọc",
    image: "/nari-home-banner.jpg",
    summary:
      "Lựa chọn đúng độ pH và kết cấu sữa rửa mặt quyết định cảm giác mềm mượt sau khi rửa và giúp hạn chế tình trạng khô căng, đổ dầu bù vào giữa ngày.",
    sections: [
      {
        heading: "Ý nghĩa của độ pH cân bằng 5.0 – 5.5",
        paragraphs: [
          "Bề mặt da khỏe mạnh có lớp màng acid tự nhiên ở mức pH khoảng 4.7 đến 5.5. Sữa rửa mặt có tính kiềm quá cao dễ lấy đi lipid bảo vệ, khiến da khô rát và nhanh tiết dầu hơn.",
          "Công thức pH cân bằng giúp làm sạch hiệu quả nhưng vẫn giữ nguyên cảm giác ẩm mịn tự nhiên sau khi lau khô.",
        ],
      },
      {
        heading: "Gợi ý chọn kết cấu theo từng tình trạng da",
        paragraphs: [
          "Quan sát cảm giác da sau 15 phút rửa mặt để điều chỉnh sản phẩm phù hợp nhất với nhu cầu hiện tại.",
        ],
        bullets: [
          "Da dầu & hỗn hợp thiên dầu: Ưu tiên dạng gel tạo bọt mịn chứa thành phần hỗ trợ kiểm soát bã nhờn và làm sạch lỗ chân lông.",
          "Da khô & thiếu nước: Chọn dạng kem hoặc sữa ít bọt bổ sung Glycerin, Hyaluronic Acid hoặc Ceramide.",
          "Da nhạy cảm: Ưu tiên bảng thành phần tối giản, không hương liệu nồng, không cồn khô và có thành phần làm dịu như Panthenol (B5) hoặc chiết xuất rau má.",
        ],
      },
    ],
    relatedCategory: {
      name: "Sữa Rửa Mặt Chính Hãng",
      href: "/danh-muc/sua-rua-mat-c19.html",
    },
    relatedQuery: {
      label: "Tìm kiếm gel rửa mặt dịu nhẹ",
      href: "/tim-kiem?q=sua+rua+mat",
    },
  },
  {
    slug: "huong-dan-dung-vitamin-c-sang-da",
    title: "Hướng dẫn kết hợp Serum Vitamin C buổi sáng để dưỡng sáng đều màu và tăng hiệu quả bảo vệ da",
    topic: "Serum & Đặc trị",
    author: "Ban Biên Tập Nari Home",
    date: "12/11/2026",
    readTime: "5 phút đọc",
    image: "/nari-home-banner.jpg",
    summary:
      "Vitamin C là hoạt chất chống oxy hóa kinh điển giúp cải thiện làn da xỉn màu, mờ thâm và hỗ trợ kem chống nắng bảo vệ da trước tác nhân môi trường.",
    sections: [
      {
        heading: "Chọn nồng độ và dẫn xuất Vitamin C phù hợp",
        paragraphs: [
          "Nếu bạn mới bắt đầu làm quen với Vitamin C, nồng độ 5% – 10% hoặc các dẫn xuất ổn định như SAP, MAP, Ethyl Ascorbic Acid sẽ giúp da thích nghi êm ái hơn.",
          "Với làn da đã quen dùng hoạt chất, L-Ascorbic Acid nồng độ 10% – 15% kết hợp Vitamin E và Ferulic Acid mang lại hiệu quả cải thiện độ rạng rỡ rõ rệt.",
        ],
      },
      {
        heading: "Thứ tự sử dụng và cách bảo quản serum",
        paragraphs: [
          "Thoa 2 – 3 giọt serum Vitamin C trên nền da sạch sau bước toner, vỗ nhẹ để thấm đều rồi tiếp tục kem dưỡng mỏng và kem chống nắng phổ rộng.",
        ],
        bullets: [
          "Đậy kín nắp ngay sau khi lấy tinh chất để hạn chế tiếp xúc không khí.",
          "Bảo quản nơi khô mát, tránh ánh nắng trực tiếp hoặc đặt trong ngăn mát tủ lạnh chuyên dụng cho mỹ phẩm.",
          "Ngưng sử dụng nếu dung dịch chuyển sang màu nâu sẫm và có mùi lạ do oxy hóa.",
        ],
      },
    ],
    relatedCategory: {
      name: "Chăm Sóc Da Mặt",
      href: "/danh-muc/cham-soc-da-mat-c4.html",
    },
    relatedQuery: {
      label: "Tìm kiếm Serum Vitamin C",
      href: "/tim-kiem?q=serum",
    },
  },
  {
    slug: "niacinamide-va-b5-phuc-hoi-da",
    title: "Bộ đôi Niacinamide và Vitamin B5: Bí quyết củng cố hàng rào bảo vệ và làm dịu làn da nhạy cảm",
    topic: "Serum & Đặc trị",
    author: "Chuyên Viên Tư Vấn Nari Home",
    date: "09/11/2026",
    readTime: "5 phút đọc",
    image: "/nari-home-banner.jpg",
    summary:
      "Khi làn da căng rát do thay đổi thời tiết hoặc dùng hoạt chất mạnh, bộ đôi Niacinamide nồng độ vừa phải và Panthenol (B5) giúp cân bằng ẩm và phục hồi bề mặt êm ái.",
    sections: [
      {
        heading: "Cơ chế phối hợp ăn ý của Niacinamide và B5",
        paragraphs: [
          "Niacinamide (Vitamin B3) hỗ trợ thúc đẩy tổng hợp Ceramide nội sinh, giúp bề mặt da săn chắc, điều tiết bã nhờn và đều màu hơn.",
          "Panthenol (Pro-Vitamin B5) đóng vai trò hút ẩm và làm dịu cảm giác châm chích, mang lại cảm giác mềm mịn tức thì khi da đang nhạy cảm.",
        ],
      },
      {
        heading: "Mẹo kết hợp trong chu trình sáng – tối",
        paragraphs: [
          "Hai hoạt chất này có tính tương thích rất cao và phù hợp với hầu hết mọi loại da.",
        ],
        bullets: [
          "Chọn Niacinamide 4% – 5% nếu da dễ nhạy cảm; tránh vội dùng nồng độ quá cao ngay từ đầu.",
          "Thoa serum B5 trên nền da còn hơi ẩm sau toner để tối ưu khả năng giữ nước.",
          "Khóa ẩm bằng kem dưỡng chứa Ceramide hoặc Squalane vào buổi tối để duy trì độ mềm mượt đến sáng hôm sau.",
        ],
      },
    ],
    relatedCategory: {
      name: "Chăm Sóc Da Mặt",
      href: "/danh-muc/cham-soc-da-mat-c4.html",
    },
    relatedQuery: {
      label: "Xem sản phẩm phục hồi da",
      href: "/tim-kiem?q=phuc+hoi",
    },
  },
  {
    slug: "chon-kem-chong-nang-pho-rong-spf50",
    title: "Hiểu đúng về chỉ số SPF, PA và cách thoa lại kem chống nắng phổ rộng suốt ngày dài",
    topic: "Chống nắng & Bảo vệ",
    author: "Ban Biên Tập Nari Home",
    date: "06/11/2026",
    readTime: "6 phút đọc",
    image: "/nari-home-banner.jpg",
    summary:
      "Chống nắng đầy đủ là bước quan trọng nhất để giữ gìn làn da tươi trẻ, ngăn sạm nám và bảo toàn thành quả của toàn bộ chu trình dưỡng da mỗi ngày.",
    sections: [
      {
        heading: "Phân biệt chỉ số SPF và PA trên bao bì",
        paragraphs: [
          "SPF phản ánh khả năng bảo vệ da trước tia UVB (tác nhân gây bỏng rát và sạm da), trong khi chỉ số PA (từ PA+ đến PA++++) hoặc ký hiệu Broad Spectrum thể hiện mức độ bảo vệ trước tia UVA gây lão hóa sớm.",
          "Với khí hậu nhiệt đới nhiều nắng tại Việt Nam, kem chống nắng SPF 50+ và PA++++ là lựa chọn lý tưởng cho sinh hoạt hằng ngày.",
        ],
      },
      {
        heading: "Lượng dùng chuẩn và mẹo thoa lại gọn nhẹ",
        paragraphs: [
          "Thoa thiếu lượng khiến chỉ số bảo vệ thực tế giảm đi đáng kể so với công bố trên bao bì.",
        ],
        bullets: [
          "Lượng khuyến nghị cho toàn mặt khoảng 2 đốt ngón tay (tương đương 1/4 muỗng cà phê), chia thành 2 lớp mỏng để thấm đều không vón.",
          "Thoa trước khi ra ngoài 15 – 20 phút và đừng quên vùng cổ, gáy và vành tai.",
          "Khi hoạt động ngoài trời hoặc ra nhiều mồ hôi, thấm nhẹ dầu thừa bằng giấy thấm dầu và thoa lại sau mỗi 2 – 3 giờ.",
        ],
      },
    ],
    relatedCategory: {
      name: "Chăm Sóc Da Mặt",
      href: "/danh-muc/cham-soc-da-mat-c4.html",
    },
    relatedQuery: {
      label: "Tìm kem chống nắng chính hãng",
      href: "/tim-kiem?q=chong+nang",
    },
  },
  {
    slug: "chong-nang-cho-da-dau-mun-khong-bi-tach",
    title: "Tiêu chí chọn kem chống nắng kiềm dầu mỏng nhẹ cho da dầu mụn không gây bít tắc",
    topic: "Chống nắng & Bảo vệ",
    author: "Chuyên Viên Tư Vấn Nari Home",
    date: "03/11/2026",
    readTime: "4 phút đọc",
    image: "/nari-home-banner.jpg",
    summary:
      "Làn da dầu mụn vẫn rất cần bảo vệ trước tia UV mỗi ngày. Chọn đúng kết cấu sữa lỏng hoặc gel khô thoáng giúp da nhẹ tênh suốt 8 giờ làm việc.",
    sections: [
      {
        heading: "Nhận diện kết cấu thân thiện với da dầu",
        paragraphs: [
          "Các dòng kem chống nắng dạng sữa (fluid), gel-cream hoặc công thức ghi chú Oil-Free / Non-Comedogenic giúp hạn chế cảm giác nhờn dính và giảm nguy cơ bít tắc lỗ chân lông.",
          "Lớp finish ráo mịn tự nhiên còn giúp bạn dễ dàng dặm thêm phấn phủ kiềm dầu mà không bị trượt nền.",
        ],
      },
      {
        heading: "Lưu ý làm sạch cuối ngày",
        paragraphs: [
          "Dù chỉ thoa kem chống nắng không trang điểm, bạn vẫn nên tẩy trang kỹ mỗi tối trước khi dùng sữa rửa mặt để đảm bảo lỗ chân lông luôn thông thoáng.",
        ],
        bullets: [
          "Tránh chồng quá nhiều lớp dưỡng dày trước kem chống nắng vào buổi sáng.",
          "Ưu tiên sản phẩm có bổ sung thành phần kiểm soát dầu nhẹ như Silica hoặc Niacinamide.",
          "Thử trước một lượng nhỏ ở vùng quai hàm khi chuyển sang dòng chống nắng mới.",
        ],
      },
    ],
    relatedCategory: {
      name: "Chăm Sóc Da Mặt",
      href: "/danh-muc/cham-soc-da-mat-c4.html",
    },
    relatedQuery: {
      label: "Xem ưu đãi Flash Deal hôm nay",
      href: "/deals-dang-dien-ra.html",
    },
  },
  {
    slug: "khoa-am-da-tang-voi-hyaluronic-acid",
    title: "Phương pháp cấp ẩm đa tầng với Hyaluronic Acid và Ceramide giúp da căng mịn mùa hanh khô",
    topic: "Dưỡng ẩm & Phục hồi",
    author: "Ban Biên Tập Nari Home",
    date: "30/10/2026",
    readTime: "5 phút đọc",
    image: "/nari-home-banner.jpg",
    summary:
      "Cấp nước và khóa ẩm là hai mảnh ghép bổ trợ cho nhau: Hyaluronic Acid hút giữ độ ẩm còn Ceramide củng cố lớp màng lipid ngăn thất thoát nước qua biểu bì.",
    sections: [
      {
        heading: "Hiểu đúng nguyên lý cấp nước — khóa ẩm",
        paragraphs: [
          "Hyaluronic Acid (HA) đa phân tử có thể ngậm lượng nước gấp nhiều lần trọng lượng của chính nó, giúp bề mặt da trông căng mọng và mềm mại hơn.",
          "Tuy nhiên, trong môi trường điều hòa khô lạnh, bạn luôn cần một lớp kem dưỡng chứa Ceramide hoặc Glycerin phía trên để giữ lượng ẩm đó ổn định suốt nhiều giờ.",
        ],
      },
      {
        heading: "3 bước dưỡng ẩm tối ưu buổi tối",
        paragraphs: [
          "Thực hiện ngay khi da còn ẩm nhẹ sau bước làm sạch để tăng hiệu quả thẩm thấu.",
        ],
        bullets: [
          "Bước 1: Vỗ 1 – 2 lớp toner cấp ẩm không cồn để làm mềm lớp sừng.",
          "Bước 2: Thoa serum Hyaluronic Acid lên nền da ẩm và ấn nhẹ bằng lòng bàn tay.",
          "Bước 3: Khóa ẩm với lượng kem dưỡng vừa đủ (cỡ hạt đậu) cho toàn mặt và cổ.",
        ],
      },
    ],
    relatedCategory: {
      name: "Chăm Sóc Da Mặt",
      href: "/danh-muc/cham-soc-da-mat-c4.html",
    },
    relatedQuery: {
      label: "Tìm kiếm sản phẩm dưỡng ẩm",
      href: "/tim-kiem?q=duong+am",
    },
  },
  {
    slug: "xay-dung-chu-trinh-skincare-toi-gian",
    title: "Xây dựng chu trình chăm sóc da tối giản 4 bước cho người bận rộn nhưng vẫn hiệu quả",
    topic: "Dưỡng ẩm & Phục hồi",
    author: "Chuyên Viên Tư Vấn Nari Home",
    date: "26/10/2026",
    readTime: "4 phút đọc",
    image: "/nari-home-banner.jpg",
    summary:
      "Không cần hàng chục bước cầu kỳ, duy trì đều đặn 4 bước cốt lõi Làm sạch — Cân bằng — Dưỡng ẩm — Chống nắng với sản phẩm chính hãng là chìa khóa cho làn da khỏe đẹp bền vững.",
    sections: [
      {
        heading: "Triết lý chăm sóc da tối giản (Skinimalism)",
        paragraphs: [
          "Sử dụng quá nhiều sản phẩm cùng lúc không chỉ tốn thời gian mà còn dễ khiến da quá tải và khó nhận biết thành phần nào đang thực sự phù hợp.",
          "Chu trình tinh gọn giúp bạn dễ duy trì mỗi ngày, tối ưu chi phí và tập trung đầu tư vào những sản phẩm chất lượng cao.",
        ],
      },
      {
        heading: "Lịch trình sáng và tối trong 5 phút",
        paragraphs: [
          "Duy trì đều đặn ít nhất 4 tuần trước khi bổ sung thêm các bước tinh chất chuyên sâu.",
        ],
        bullets: [
          "Buổi sáng: Sữa rửa mặt dịu nhẹ → Toner/Serum cấp ẩm mỏng → Kem chống nắng phổ rộng SPF 50+.",
          "Buổi tối: Tẩy trang → Sữa rửa mặt pH cân bằng → Kem dưỡng ẩm phục hồi.",
          "Cuối tuần: Bổ sung 1 lần mặt nạ cấp ẩm hoặc tẩy tế bào chết dịu nhẹ tùy tình trạng da.",
        ],
      },
    ],
    relatedCategory: {
      name: "Sản Phẩm Bán Chạy Nari Home",
      href: "/san-pham-ban-chay.html",
    },
    relatedQuery: {
      label: "Xem tất cả sản phẩm chính hãng",
      href: "/tim-kiem",
    },
  },
];

export function getBeautyGuideBySlug(slug: string): BeautyGuideArticle | undefined {
  const clean = slug.replace(/\.html$/i, "").trim().toLowerCase();
  return BEAUTY_GUIDE_ARTICLES.find((article) => article.slug.toLowerCase() === clean);
}
