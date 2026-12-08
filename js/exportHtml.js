/* ==========================================================================
   exportHtml.js — Standalone Single-File Interactive HTML Dashboard Exporter
   ========================================================================== */

window.ExportHtml = (function () {
  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Build a self-contained single-file HTML Dashboard with live interactive ECharts
   */
  function generateStandaloneHtml({ fileName, sheetName, filterNote, isCleanedMode, kpis, report, chartCards, isDark }) {
    const themeVars = isDark
      ? `--bg:#0b1120;--card:#111827;--subtle:#1e293b;--border:#243044;--text:#f1f5f9;--muted:#94a3b8;--primary:#3b82f6;--emerald:#10b981;--amber:#f59e0b;--rose:#fb7185;--violet:#a78bfa;`
      : `--bg:#f6f8fb;--card:#ffffff;--subtle:#eef2f7;--border:#dfe5ef;--text:#0f172a;--muted:#64748b;--primary:#2563eb;--emerald:#059669;--amber:#d97706;--rose:#e11d48;--violet:#7c3aed;`;

    const embeddedCharts = chartCards.map(c => ({
      id: c.id,
      span: c.span,
      title: c.title,
      sub: c.sub,
      option: ChartEngine.getExportSpec(c.id)
    })).filter(c => c.option);

    const safeJson = JSON.stringify(embeddedCharts).replace(/<\/script>/gi, '<\\/script>');

    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Báo cáo Dashboard — ${esc(fileName)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <script src="https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js"><\/script>
  <style>
    :root { ${themeVars} }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--text); font-family: 'Inter', -apple-system, sans-serif; font-size: 14px; line-height: 1.55; }
    .container { max-width: 1360px; margin: 0 auto; padding: 28px 24px 56px; }
    .header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 12px; padding-bottom: 18px; border-bottom: 1px solid var(--border); margin-bottom: 22px; }
    .header h1 { margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.02em; }
    .meta { color: var(--muted); font-size: 12.5px; margin-top: 4px; }
    .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; background: var(--subtle); color: var(--primary); font-size: 12px; font-weight: 600; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px; margin-bottom: 20px; }
    .kpi { background: var(--card); border: 1px solid var(--border); border-top: 3px solid var(--accent, var(--primary)); border-radius: 12px; padding: 16px 18px; }
    .kpi-label { font-size: 11.5px; font-weight: 700; text-transform: uppercase; color: var(--muted); }
    .kpi-val { font-size: 24px; font-weight: 800; margin: 4px 0; }
    .kpi-sub { font-size: 12px; color: var(--muted); }
    .bluf { background: var(--card); border: 1px solid var(--primary); border-radius: 12px; padding: 18px 20px; margin-bottom: 22px; }
    .bluf-title { font-size: 13px; font-weight: 800; text-transform: uppercase; color: var(--primary); margin-bottom: 10px; }
    .bluf-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
    .bluf-box { background: var(--subtle); border-radius: 8px; padding: 12px 14px; }
    .bluf-box strong { display: block; font-size: 11px; text-transform: uppercase; color: var(--muted); margin-bottom: 4px; }
    .chart-grid { display: grid; grid-template-columns: repeat(12, 1fr); gap: 16px; margin-bottom: 24px; }
    .chart-card { grid-column: span 6; background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 18px; }
    .chart-card.span-12 { grid-column: span 12; }
    .chart-card.span-7 { grid-column: span 7; }
    .chart-card.span-5 { grid-column: span 5; }
    .chart-card h3 { margin: 0 0 3px; font-size: 15px; }
    .chart-card p { margin: 0 0 12px; font-size: 12px; color: var(--muted); }
    .chart-box { width: 100%; height: 320px; }
    .insights-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 12px; }
    .ins-card { background: var(--card); border: 1px solid var(--border); border-left: 4px solid var(--primary); border-radius: 10px; padding: 14px 16px; }
    .ins-card h4 { margin: 6px 0; font-size: 14px; }
    .ins-card p { margin: 0 0 8px; font-size: 13px; color: var(--muted); }
    .ins-act { font-size: 12.5px; background: var(--subtle); padding: 8px 10px; border-radius: 6px; }
    .footer { text-align: center; color: var(--muted); font-size: 12px; margin-top: 32px; padding-top: 16px; border-top: 1px solid var(--border); }
    @media (max-width: 960px) { .chart-card, .chart-card.span-7, .chart-card.span-5 { grid-column: span 12; } }
  </style>
</head>
<body>
  <div class="container">
    <header class="header">
      <div>
        <h1>Báo cáo Phân tích & Dashboard: ${esc(fileName)}</h1>
        <div class="meta">Sheet: <strong>${esc(sheetName)}</strong> • Quy mô: ${esc(filterNote)} • Chế độ: ${isCleanedMode ? 'Bản sao đã làm sạch' : 'Dữ liệu gốc'} • Xuất lúc: ${esc(new Date().toLocaleString('vi-VN'))}</div>
      </div>
      <span class="badge">ExcelInsight Studio • Interactive Report</span>
    </header>

    <section class="kpi-grid">
      ${kpis.map(k => `
        <div class="kpi" style="--accent:${k.accent}">
          <div class="kpi-label">${esc(k.label)}</div>
          <div class="kpi-val">${esc(k.value)}</div>
          <div class="kpi-sub">${k.sub}</div>
        </div>
      `).join('')}
    </section>

    <section class="bluf">
      <div class="bluf-title">Tóm tắt điều hành (BLUF — Bottom Line Up Front)</div>
      <div class="bluf-grid">
        <div class="bluf-box"><strong>Phát hiện chính</strong>${esc(report.bluf.keyFinding)}</div>
        <div class="bluf-box"><strong>Nguyên nhân & Tác động</strong>${esc(report.bluf.impact)}</div>
        <div class="bluf-box"><strong>Hành động ưu tiên</strong>${esc(report.bluf.nextSteps)}</div>
      </div>
    </section>

    <section class="chart-grid">
      ${embeddedCharts.map((c, i) => `
        <div class="chart-card ${c.span}">
          <h3>${esc(c.title)}</h3>
          <p>${esc(c.sub)}</p>
          <div class="chart-box" id="exp-chart-${i}"></div>
        </div>
      `).join('')}
    </section>

    <h2 style="font-size:17px;margin:0 0 12px;">Nhận định chuyên sâu & Khuyến nghị hành động (${report.insights.length})</h2>
    <section class="insights-grid">
      ${report.insights.map(ins => `
        <div class="ins-card">
          <span class="badge">${esc(ins.categoryLabel)}</span>
          <h4>${esc(ins.title)}</h4>
          <p>${esc(ins.detail)}</p>
          <div class="ins-act"><strong>Đề xuất:</strong> ${esc(ins.action)}</div>
        </div>
      `).join('')}
    </section>

    <div class="footer">Tạo tự động bởi ExcelInsight Studio — File HTML độc lập, hỗ trợ tương tác trực tiếp trên trình duyệt.</div>
  </div>

  <script>
    const CHARTS = ${safeJson};
    const instances = [];
    CHARTS.forEach((c, idx) => {
      const el = document.getElementById('exp-chart-' + idx);
      if (!el || typeof echarts === 'undefined') return;
      const chart = echarts.init(el);
      chart.setOption(c.option);
      instances.push(chart);
    });
    window.addEventListener('resize', () => instances.forEach(ch => ch.resize()));
  <\/script>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName.replace(/\.[^.]+$/, '') || 'Dashboard'}_Interactive.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return { generateStandaloneHtml };
})();
