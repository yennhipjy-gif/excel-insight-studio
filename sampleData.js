/* ==========================================================================
   sampleData.js — Realistic Vietnamese Business & HR Datasets for Instant Demo
   ========================================================================== */

window.SampleData = (function () {
  // Deterministic PRNG so sample datasets are reproducible
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick(rng, arr, weights) {
    if (!weights) return arr[Math.floor(rng() * arr.length)];
    const total = weights.reduce((s, w) => s + w, 0);
    let r = rng() * total;
    for (let i = 0; i < arr.length; i++) {
      r -= weights[i];
      if (r <= 0) return arr[i];
    }
    return arr[arr.length - 1];
  }

  function generateSalesData() {
    const rng = mulberry32(202604);
    const categories = [
      { name: 'Điện tử & Công nghệ', basePrice: 14500000, margin: 0.24, weight: 34 },
      { name: 'Gia dụng thông minh', basePrice: 5200000, margin: 0.31, weight: 26 },
      { name: 'Thời trang cao cấp', basePrice: 1850000, margin: 0.44, weight: 18 },
      { name: 'Mỹ phẩm & Chăm sóc', basePrice: 1200000, margin: 0.48, weight: 13 },
      { name: 'Phụ kiện văn phòng', basePrice: 780000, margin: 0.38, weight: 9 }
    ];
    const regions = ['TP. Hồ Chí Minh', 'Hà Nội', 'Đà Nẵng', 'Cần Thơ', 'Hải Phòng'];
    const regionWeights = [42, 31, 13, 8, 6];
    const channels = ['Website trực tiếp', 'Shopee Mall', 'TikTok Shop', 'Đại lý B2B'];
    const channelWeights = [34, 30, 22, 14];
    const segments = ['Doanh nghiệp (B2B)', 'Khách hàng VIP', 'Khách lẻ phổ thông'];
    const segmentWeights = [22, 28, 50];

    const rows = [];
    const start = new Date(2025, 0, 1);

    for (let i = 1; i <= 300; i++) {
      const dayOffset = Math.floor(rng() * 450); // 15 months (Jan 2025 - Mar 2026)
      const dt = new Date(start.getTime() + dayOffset * 86400000);
      const monthIndex = (dt.getFullYear() - 2025) * 12 + dt.getMonth();

      // Built-in upward growth trend + Q4 seasonal boost
      const growthFactor = 1 + monthIndex * 0.032;
      const seasonBoost = dt.getMonth() >= 9 ? 1.28 : 1.0;

      const cat = pick(rng, categories, categories.map(c => c.weight));
      const region = pick(rng, regions, regionWeights);
      const channel = pick(rng, channels, channelWeights);
      const segment = channel === 'Đại lý B2B'
        ? 'Doanh nghiệp (B2B)'
        : pick(rng, segments, segmentWeights);

      let qty = segment === 'Doanh nghiệp (B2B)'
        ? Math.floor(4 + rng() * 14)
        : Math.floor(1 + rng() * 4);

      const discountPct = channel === 'TikTok Shop'
        ? Math.round((8 + rng() * 14) * 10) / 10
        : Math.round((2 + rng() * 10) * 10) / 10;

      const unitPrice = Math.round(cat.basePrice * (0.82 + rng() * 0.42) / 10000) * 10000;
      let revenue = Math.round(unitPrice * qty * (1 - discountPct / 100) * growthFactor * seasonBoost);

      // Inject 5 realistic enterprise spike outliers for anomaly detection showcase
      if (i === 48 || i === 127 || i === 215 || i === 264 || i === 289) {
        qty = Math.floor(28 + rng() * 20);
        revenue = Math.round(unitPrice * qty * 1.15);
      }

      const marginNoise = (rng() - 0.5) * 0.08;
      const effectiveMargin = Math.max(0.08, cat.margin - discountPct / 220 + marginNoise);
      const cost = Math.round(revenue * (1 - effectiveMargin));
      const profit = revenue - cost;
      const adSpend = Math.round(revenue * (0.06 + rng() * 0.07));
      const rating = i % 37 === 0 ? null : Math.min(5.0, Math.max(2.6, Math.round((4.15 + (rng() - 0.35) * 1.3 - discountPct * 0.01) * 10) / 10));

      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const d = String(dt.getDate()).padStart(2, '0');

      rows.push({
        'Mã đơn': `ORD-${String(1000 + i)}`,
        'Ngày đặt hàng': `${y}-${m}-${d}`,
        'Danh mục': cat.name,
        'Khu vực': region,
        'Kênh bán': channel,
        'Phân khúc KH': segment,
        'Số lượng': qty,
        'Chiết khấu (%)': discountPct,
        'Doanh thu (VNĐ)': revenue,
        'Chi phí (VNĐ)': cost,
        'Lợi nhuận (VNĐ)': profit,
        'Chi phí Marketing (VNĐ)': adSpend,
        'Đánh giá (1-5)': rating
      });
    }

    // Sort chronologically
    rows.sort((a, b) => a['Ngày đặt hàng'].localeCompare(b['Ngày đặt hàng']));
    return rows;
  }

  function generateHrData() {
    const rng = mulberry32(998877);
    const depts = ['Kỹ thuật & Sản phẩm', 'Kinh doanh', 'Marketing', 'Vận hành', 'Tài chính & Kế toán', 'Nhân sự'];
    const deptWeights = [34, 24, 15, 14, 7, 6];
    const levels = ['Junior', 'Middle', 'Senior', 'Lead / Manager'];
    const levelBase = { Junior: 16, Middle: 26, Senior: 42, 'Lead / Manager': 64 };
    const locations = ['TP. Hồ Chí Minh', 'Hà Nội', 'Đà Nẵng', 'Remote'];
    const rows = [];

    for (let i = 1; i <= 200; i++) {
      const dept = pick(rng, depts, deptWeights);
      const level = pick(rng, levels, [28, 36, 25, 11]);
      const loc = pick(rng, locations, [45, 35, 12, 8]);
      const exp = level === 'Junior' ? +(0.5 + rng() * 2).toFixed(1)
        : level === 'Middle' ? +(2.2 + rng() * 3.3).toFixed(1)
        : level === 'Senior' ? +(5 + rng() * 4.5).toFixed(1)
        : +(7.5 + rng() * 7).toFixed(1);

      const techBonus = dept === 'Kỹ thuật & Sản phẩm' ? 1.18 : dept === 'Kinh doanh' ? 1.06 : 1.0;
      let salary = Math.round((levelBase[level] * techBonus + exp * 1.45 + (rng() - 0.5) * 6) * 10) / 10;
      if (i === 19 || i === 142) salary = +(salary * 1.85).toFixed(1); // Executive outlier

      const perfScore = Math.min(5, Math.max(2.2, +(3.5 + (rng() - 0.42) * 1.6 + (exp > 5 ? 0.2 : 0)).toFixed(2)));
      const bonus = +(salary * (perfScore >= 4.3 ? 2.4 : perfScore >= 3.6 ? 1.4 : 0.6) * (0.85 + rng() * 0.3)).toFixed(1);
      const satisfaction = i % 29 === 0 ? null : Math.min(10, Math.max(3, +(5.8 + (perfScore - 3.5) * 1.1 + (rng() - 0.5) * 2.4).toFixed(1)));
      const overtimeHrs = Math.max(0, Math.round((dept === 'Kỹ thuật & Sản phẩm' ? 14 : 9) + (rng() - 0.35) * 18));
      const status = (satisfaction !== null && satisfaction < 5.3 && rng() < 0.55) || rng() < 0.08 ? 'Đã nghỉ việc' : 'Đang làm việc';

      const joinYear = Math.max(2017, 2026 - Math.ceil(exp));
      const joinMonth = String(1 + Math.floor(rng() * 12)).padStart(2, '0');
      const joinDay = String(1 + Math.floor(rng() * 28)).padStart(2, '0');

      rows.push({
        'Mã NV': `EMP-${String(100 + i)}`,
        'Ngày gia nhập': `${joinYear}-${joinMonth}-${joinDay}`,
        'Phòng ban': dept,
        'Cấp bậc': level,
        'Địa điểm': loc,
        'Kinh nghiệm (Năm)': exp,
        'Lương tháng (Triệu VNĐ)': salary,
        'Thưởng năm (Triệu VNĐ)': bonus,
        'Điểm hiệu suất (1-5)': perfScore,
        'Mức hài lòng (1-10)': satisfaction,
        'Giờ tăng ca / tháng': overtimeHrs,
        'Trạng thái': status
      });
    }
    return rows;
  }

  function downloadSampleWorkbook() {
    if (typeof XLSX === 'undefined') return;
    const wb = XLSX.utils.book_new();
    const wsSales = XLSX.utils.json_to_sheet(generateSalesData());
    const wsHr = XLSX.utils.json_to_sheet(generateHrData());
    XLSX.utils.book_append_sheet(wb, wsSales, 'Kinh_Doanh_TMDT');
    XLSX.utils.book_append_sheet(wb, wsHr, 'Nhan_Su_HR');
    XLSX.writeFile(wb, 'Mau_Du_Lieu_ExcelInsight.xlsx');
  }

  return {
    generateSalesData,
    generateHrData,
    downloadSampleWorkbook
  };
})();
