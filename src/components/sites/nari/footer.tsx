"use client";

import Link from "next/link";
import { 
  CreditCard, 
  Truck, 
  RotateCcw, 
  ShieldCheck, 
  Smartphone, 
  Headphones, 
  MapPin, 
  Phone, 
  Mail, 
  Clock
} from "lucide-react";
import { NariHomeLogo } from "@/components/sites/nari/nari-home-logo";
import { getFooterData } from "@/lib/support-stores";
import { BRAND_CONFIG } from "@/lib/brand-config";

export function Footer() {
  const footerData = getFooterData();

  const iconMap: Record<string, React.ReactNode> = {
    CreditCard: <CreditCard className="w-8 h-8 text-[#3d2e24]" />,
    Truck: <Truck className="w-8 h-8 text-[#3d2e24]" />,
    RotateCcw: <RotateCcw className="w-8 h-8 text-[#3d2e24]" />,
    ShieldCheck: <ShieldCheck className="w-8 h-8 text-[#3d2e24]" />
  };

  return (
    <footer className="footer-unified">
      {/* 4 Core Value Propositions */}
      <div className="footer-benefits wrap">
        {footerData.benefits.map((benefit) => (
          <div key={benefit.title} className="benefit-item">
            <div className="benefit-icon">
              {iconMap[benefit.icon] || <ShieldCheck className="w-8 h-8 text-[#3d2e24]" />}
            </div>
            <div className="benefit-text">
              <b>{benefit.title}</b>
              <p className="text-xs text-muted-foreground hidden sm:block">{benefit.description}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Main Footer Multi-column Grid */}
      <div className="wrap footer-grid">
        {/* Column 1: Customer Support */}
        <div>
          <b>HỖ TRỢ KHÁCH HÀNG</b>
          <p className="hotline-highlight">
            <Phone className="inline-block w-4 h-4 mr-1 text-[#b86b4b]" />
            Hotline: <a href="tel:18006324" className="font-bold text-[#b86b4b] hover:underline">1800 6324</a>
            <span className="text-xs text-muted-foreground block">(Miễn phí, 08:00 - 22:00 mỗi ngày)</span>
          </p>
          <p><Link href="/he-thong-cua-hang" prefetch={false} className="hover:text-[#b86b4b] flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> Hệ thống cửa hàng toàn quốc</Link></p>
          <p><Link href="/bao-hanh" prefetch={false} className="hover:text-[#b86b4b] flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" /> Trung tâm bảo hành</Link></p>
          <p><Link href="/ho-tro" prefetch={false} className="hover:text-[#b86b4b] flex items-center gap-1"><Headphones className="w-3.5 h-3.5" /> Các câu hỏi thường gặp</Link></p>
          <p><Link href="/ho-tro/huong-dan-dat-hang" prefetch={false} className="hover:text-[#b86b4b]">Hướng dẫn đặt hàng</Link></p>
          <p><Link href="/ho-tro/giao-nhanh-2h" prefetch={false} className="hover:text-[#b86b4b]">Giao nhanh NariNow 2H</Link></p>
          <p><Link href="/ho-tro/phuong-thuc-thanh-toan" prefetch={false} className="hover:text-[#b86b4b]">Phương thức thanh toán</Link></p>
          <p><Link href="/ho-tro/chinh-sach-doi-tra" prefetch={false} className="hover:text-[#b86b4b]">Chính sách đổi trả 30 ngày</Link></p>
        </div>

        {/* Column 2: About Nari Home */}
        <div>
          <b>VỀ NARI HOME</b>
          <p><Link href="/ho-tro/gioi-thieu" prefetch={false} className="hover:text-[#b86b4b]">Giới thiệu Nari Home</Link></p>
          <p><Link href="/ho-tro/chinh-sach-bao-mat" prefetch={false} className="hover:text-[#b86b4b]">Chính sách bảo mật</Link></p>
          <p><Link href="/ho-tro/dieu-khoan-su-dung" prefetch={false} className="hover:text-[#b86b4b]">Điều khoản sử dụng</Link></p>
          <p><Link href="/ho-tro/lien-he" prefetch={false} className="hover:text-[#b86b4b]">Thông tin liên hệ</Link></p>
          <p><Link href="/ho-tro/ma-xac-thuc-otp" prefetch={false} className="hover:text-[#b86b4b]">Xác thực tài khoản &amp; Bảo mật</Link></p>
          <p><Link href="/ho-tro/tai-khoan" prefetch={false} className="hover:text-[#b86b4b]">Tài khoản thành viên</Link></p>
        </div>

        {/* Column 3: Services & Utilities */}
        <div>
          <b>HỢP TÁC &amp; TIỆN ÍCH</b>
          <p><Link href="/danh-muc/cham-soc-da-mat-c4.html" prefetch={false} className="hover:text-[#b86b4b]">Chăm sóc da mặt</Link></p>
          <p><Link href="/he-thong-cua-hang" prefetch={false} className="hover:text-[#b86b4b]">Hệ thống chi nhánh toàn quốc</Link></p>
          <p><Link href="/bao-hanh" prefetch={false} className="hover:text-[#b86b4b]">Tra cứu bảo hành thiết bị</Link></p>
          <p><Link href="/tra-cuu-don-hang" prefetch={false} className="hover:text-[#b86b4b]">Tra cứu đơn hàng</Link></p>
        </div>

        {/* Column 4: App & Connect */}
        <div>
          <b>CẬP NHẬT &amp; KẾT NỐI</b>
          <p className="text-xs text-muted-foreground mb-3">Tải ứng dụng Nari Home để nhận voucher ưu đãi đặc quyền cho đơn hàng đầu tiên.</p>
          <Link
            href="/ho-tro"
            prefetch={false}
            className="app-label inline-flex items-center gap-2 hover:bg-[#1e1b18] transition-colors"
          >
            <Smartphone className="w-4 h-4" /> TẢI ỨNG DỤNG NARI HOME
          </Link>
          <div className="mt-4 text-xs text-muted-foreground space-y-1">
            <p className="flex items-center gap-1"><Clock className="w-3 h-3" /> Mua sắm: 08:00 - 22:00</p>
            <p className="flex items-center gap-1"><Mail className="w-3 h-3" /> Email: {BRAND_CONFIG.supportEmail}</p>
          </div>
        </div>
      </div>

      {/* Top Search Keywords Row */}
      <div className="wrap border-t border-[#e6d5c5] py-3 text-xs text-muted-foreground flex flex-wrap items-center gap-2">
        <span className="font-semibold text-gray-700">Top tìm kiếm:</span>
        {footerData.topKeywords.map((item, idx) => (
          <span key={item.name} className="flex items-center">
            <Link href={item.url} prefetch={false} className="hover:text-[#b86b4b] hover:underline">
              {item.name}
            </Link>
            {idx < footerData.topKeywords.length - 1 && <span className="mx-1.5 text-gray-300">·</span>}
          </span>
        ))}
      </div>

      {/* Bottom Company Legal & Copyright Notice */}
      <div className="wrap footer-bottom">
        <div className="mb-3">
          <NariHomeLogo theme="light" compact={true} />
        </div>
        <b>NARI HOME — KHƠI NGUỒN VẺ ĐẸP · KIẾN TẠO KHÍ CHẤT</b>
        <p className="company-meta text-xs text-muted-foreground mt-1">
          Hệ thống phân phối mỹ phẩm chính hãng toàn quốc Nari Home.
          <br />
          {footerData.companyInfo.license}
          <br />
          {footerData.companyInfo.address}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Bản quyền © 2026 Nari Home. Khơi nguồn vẻ đẹp - Kiến tạo khí chất.
        </p>
      </div>
    </footer>
  );
}
