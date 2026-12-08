/* ==========================================================================
   app.js — Full Application Controller: Workbook Audit, Date & Category
            Filters, Non-Destructive Cleaning Studio, Schema Override,
            MoM/YoY & Pareto Charts, Standalone HTML Export
   ========================================================================== */

(function () {
  const state = {
    fileName: '',
    sheetNames: [],
    rawSheets: {},       // Immutable original parsed sheets
    sheetAudits: [],
    activeSheet: '',
    // Non-destructive Clean Copy state
    isCleanMode: false,
    cleanedRawRows: null,
    cleanLog: null,
    // Schema & overrides
    typeOverrides: {},   // { [colName]: 'numeric' | 'categorical' | 'date' | 'id' }
    schema: null,
    allRows: [],
    filteredRows: [],
    // Filters
    filters: {},         // { [colName]: selectedValue }
    dateFilter: { from: '', to: '', preset: 'all' },
    // Analytics state
    profile: null,
    report: null,
    primaryMetric: null,
    primaryDim: null,
    primaryDate: null,
    aggMethod: 'sum',
    granularity: 'auto',
    activeTab: 'dashboard',
    insightCategory: 'all',
    pinnedCharts: [],
    lastKpis: [],
    lastChartCards: [],
    // Table state
    tableSearch: '',
    onlyOutliers: false,
    onlyMissing: false,
    sortCol: null,
    sortAsc: true,
    page: 1,
    pageSize: 50
  };

  const $ = id => document.getElementById(id);

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    const wrap = $('toastContainer');
    const div = document.createElement('div');
    div.className = 'toast';
    div.textContent = msg;
    wrap.appendChild(div);
    setTimeout(() => {
      div.style.opacity = '0';
      div.style.transition = 'opacity 0.25s';
      setTimeout(() => div.remove(), 260);
    }, 3200);
  }

  function refreshIcons() {
    if (typeof lucide !== 'undefined') lucide.createIcons();
  }

  /* ---------------- DATA LOADING & WORKBOOK AUDIT ---------------- */
  async function handleFileUpload(file) {
    if (!file) return;
    try {
      showToast(`Đang quét toàn bộ sheet trong "${file.name}"...`);
      const parsed = await DataEngine.parseFile(file);
      const targetSheet = parsed.recommendedMainSheet || parsed.sheetNames.find(s => parsed.sheets[s]?.length > 0);
      if (!targetSheet || !parsed.sheets[targetSheet]?.length) {
        showToast('File không có dữ liệu bảng hợp lệ. Vui lòng kiểm tra lại!');
        return;
      }
      state.fileName = parsed.fileName;
      state.sheetNames = parsed.sheetNames;
      state.rawSheets = parsed.sheets;
      state.sheetAudits = parsed.sheetAudits;
      loadSheet(targetSheet);
      const multiNote = parsed.sheetNames.length > 1 ? ` (tự chọn sheet chính: "${targetSheet}")` : '';
      showToast(`Đã phân tích xong "${file.name}"${multiNote}!`);
    } catch (err) {
      console.error(err);
      showToast('Không thể đọc file Excel/CSV. Kiểm tra định dạng file.');
    }
  }

  function loadSampleDataset(name, sheetName, rawRows) {
    state.fileName = name;
    state.sheetNames = [sheetName];
    state.rawSheets = { [sheetName]: rawRows };
    state.sheetAudits = DataEngine.buildSheetAudits(state.rawSheets);
    loadSheet(sheetName);
    showToast(`Đã nạp dữ liệu mẫu: ${name}`);
  }

  function loadSheet(sheetName) {
    const rawRows = state.rawSheets[sheetName] || [];
    if (!rawRows.length) {
      showToast(`Sheet "${sheetName}" đang trống.`);
      return;
    }

    state.activeSheet = sheetName;
    state.isCleanMode = false;
    state.cleanedRawRows = null;
    state.cleanLog = null;
    state.typeOverrides = {};
    state.filters = {};
    state.dateFilter = { from: '', to: '', preset: 'all' };
    state.pinnedCharts = [];
    state.tableSearch = '';
    state.onlyOutliers = false;
    state.onlyMissing = false;
    state.sortCol = null;
    state.page = 1;
    state.granularity = 'auto';

    rebuildFromActiveSource(true);

    $('landingView').classList.add('hidden');
    $('workspaceView').classList.remove('hidden');
    $('fileContext').classList.remove('hidden');
    $('btnUploadNew').classList.remove('hidden');
    $('btnExportMenu').classList.remove('hidden');

    $('activeFileName').textContent = state.fileName;
    const sheetSel = $('sheetSelector');
    if (state.sheetNames.length > 1) {
      $('sheetSelectorWrap').classList.remove('hidden');
      sheetSel.innerHTML = state.sheetNames
        .map(s => {
          const audit = state.sheetAudits.find(a => a.name === s);
          const star = audit?.isRecommendedMain ? ' ★' : '';
          return `<option value="${escapeHtml(s)}" ${s === sheetName ? 'selected' : ''}>Sheet: ${escapeHtml(s)}${star}</option>`;
        })
        .join('');
    } else {
      $('sheetSelectorWrap').classList.add('hidden');
    }

    switchTab('dashboard');
  }

  function rebuildFromActiveSource(resetDefaults = false) {
    const sourceRaw = state.isCleanMode && state.cleanedRawRows
      ? state.cleanedRawRows
      : state.rawSheets[state.activeSheet];

    state.schema = DataEngine.analyzeSchema(sourceRaw, state.typeOverrides);
    state.allRows = state.schema.rows;

    const initialProfile = StatsEngine.profileDataset(state.schema, state.allRows);
    if (resetDefaults || !state.schema.numericCols.some(c => c.name === state.primaryMetric)) {
      const defaults = StatsEngine.pickSmartDefaults(state.schema, initialProfile);
      state.primaryMetric = defaults.primaryMetric;
      if (resetDefaults || !state.schema.catCols.some(c => c.name === state.primaryDim)) {
        state.primaryDim = defaults.primaryDim;
      }
      state.primaryDate = defaults.primaryDate;
    } else {
      state.primaryDate = state.schema.dateCols[0]?.name || null;
    }

    updateCleaningBadges();
    setupDashboardSelectors();
    setupGlobalFilters(initialProfile);
    setupStudioSelectors();
    recomputeAndRender();
  }

  function updateCleaningBadges() {
    $('cleanModeBadge').classList.toggle('hidden', !state.isCleanMode);
    $('btnUseRawData').classList.toggle('hidden', !state.isCleanMode);
    const stBadge = $('cleanStatusBadge');
    if (state.isCleanMode && state.cleanLog) {
      stBadge.className = 'badge badge-emerald';
      stBadge.textContent = `Bản sao sạch: đã sửa ${state.cleanLog.totalChanges} mục (${state.cleanLog.removedDuplicates} trùng, ${state.cleanLog.imputedNumericCells + state.cleanLog.imputedCatCells} ô trống, ${state.cleanLog.normalizedCells} chuẩn hóa chữ)`;
    } else {
      stBadge.className = 'badge badge-neutral';
      stBadge.textContent = 'Đang xem: Dữ liệu gốc (nguyên bản)';
    }
  }

  /* ---------------- FILTERS & RECOMPUTATION ---------------- */
  function setupDashboardSelectors() {
    const metricSel = $('primaryMetricSelect');
    const dimSel = $('primaryDimSelect');
    const distSel = $('distColSelect');

    if (state.schema.numericCols.length > 0) {
      metricSel.innerHTML = state.schema.numericCols
        .map(c => `<option value="${escapeHtml(c.name)}" ${c.name === state.primaryMetric ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
        .join('');
      distSel.innerHTML = state.schema.numericCols
        .map(c => `<option value="${escapeHtml(c.name)}" ${c.name === state.primaryMetric ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
        .join('');
    } else {
      metricSel.innerHTML = '<option value="">(Không có cột số)</option>';
      distSel.innerHTML = '<option value="">(Không có cột số)</option>';
    }

    const dimCandidates = state.schema.catCols.length > 0 ? state.schema.catCols : state.schema.columns;
    dimSel.innerHTML = dimCandidates
      .map(c => `<option value="${escapeHtml(c.name)}" ${c.name === state.primaryDim ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
      .join('');
    $('aggMethodSelect').value = state.aggMethod;
    $('granularityGroup').classList.toggle('hidden', !state.primaryDate);
    $('granularitySelect').value = state.granularity;
  }

  function setupGlobalFilters(profile) {
    const container = $('filterControls');
    const parts = [];

    // 1. Date Range Filter (per rules.md Step 4)
    if (state.primaryDate && profile.dateStats[state.primaryDate]?.minDate) {
      const ds = profile.dateStats[state.primaryDate];
      parts.push(`
        <div class="date-filter-chip">
          <label>Ngày (${escapeHtml(state.primaryDate)}):</label>
          <select class="select-compact" id="datePresetSelect" title="Chọn nhanh khoảng thời gian">
            <option value="all" ${state.dateFilter.preset === 'all' ? 'selected' : ''}>Toàn thời gian</option>
            <option value="30d" ${state.dateFilter.preset === '30d' ? 'selected' : ''}>30 ngày cuối</option>
            <option value="90d" ${state.dateFilter.preset === '90d' ? 'selected' : ''}>90 ngày cuối</option>
            <option value="365d" ${state.dateFilter.preset === '365d' ? 'selected' : ''}>12 tháng cuối</option>
            <option value="custom" ${state.dateFilter.preset === 'custom' ? 'selected' : ''}>Tùy chọn</option>
          </select>
          <input type="date" id="dateFromInput" value="${state.dateFilter.from || ds.minDate}" min="${ds.minDate}" max="${ds.maxDate}" />
          <span>→</span>
          <input type="date" id="dateToInput" value="${state.dateFilter.to || ds.maxDate}" min="${ds.minDate}" max="${ds.maxDate}" />
        </div>
      `);
    }

    // 2. Categorical Dropdown Filters
    const filterableCols = state.schema.catCols
      .filter(c => {
        const u = profile.categoricalStats[c.name]?.unique || 0;
        return u >= 2 && u <= 25;
      })
      .slice(0, 4);

    for (const c of filterableCols) {
      const vals = profile.categoricalStats[c.name].allValues.map(v => v.value);
      const curVal = state.filters[c.name] || '';
      parts.push(`
        <div class="filter-chip">
          <label>${escapeHtml(c.name)}:</label>
          <select class="select-compact global-filter-select" data-col="${escapeHtml(c.name)}">
            <option value="">Tất cả (${vals.length})</option>
            ${vals.map(v => `<option value="${escapeHtml(v)}" ${v === curVal ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}
          </select>
        </div>
      `);
    }

    if (!parts.length) {
      $('filterBar').classList.add('hidden');
      return;
    }

    $('filterBar').classList.remove('hidden');
    container.innerHTML = parts.join('');

    // Wire Date Filter events
    if (state.primaryDate && profile.dateStats[state.primaryDate]?.minDate) {
      const ds = profile.dateStats[state.primaryDate];
      const maxDt = new Date(ds.maxDate + 'T00:00:00');
      const minDt = new Date(ds.minDate + 'T00:00:00');

      $('datePresetSelect')?.addEventListener('change', e => {
        const val = e.target.value;
        state.dateFilter.preset = val;
        if (val === 'all') {
          state.dateFilter.from = '';
          state.dateFilter.to = '';
          $('dateFromInput').value = ds.minDate;
          $('dateToInput').value = ds.maxDate;
        } else if (val === '30d' || val === '90d' || val === '365d') {
          const days = val === '30d' ? 30 : val === '90d' ? 90 : 365;
          const fromDt = new Date(Math.max(minDt.getTime(), maxDt.getTime() - days * 86400000));
          state.dateFilter.from = DataEngine.formatDateISO(fromDt);
          state.dateFilter.to = ds.maxDate;
          $('dateFromInput').value = state.dateFilter.from;
          $('dateToInput').value = state.dateFilter.to;
        }
        state.page = 1;
        recomputeAndRender();
      });

      const onDateManual = () => {
        state.dateFilter.preset = 'custom';
        state.dateFilter.from = $('dateFromInput').value;
        state.dateFilter.to = $('dateToInput').value;
        $('datePresetSelect').value = 'custom';
        state.page = 1;
        recomputeAndRender();
      };
      $('dateFromInput')?.addEventListener('change', onDateManual);
      $('dateToInput')?.addEventListener('change', onDateManual);
    }

    // Wire Categorical Filter events
    container.querySelectorAll('.global-filter-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const col = sel.getAttribute('data-col');
        if (sel.value === '') delete state.filters[col];
        else state.filters[col] = sel.value;
        state.page = 1;
        recomputeAndRender();
      });
    });
  }

  function applyFilters() {
    const activeCatKeys = Object.keys(state.filters);
    const hasDateFilter = Boolean(state.primaryDate && (state.dateFilter.from || state.dateFilter.to));
    $('btnResetFilters').classList.toggle('hidden', activeCatKeys.length === 0 && !hasDateFilter);

    if (!activeCatKeys.length && !hasDateFilter) {
      state.filteredRows = state.allRows;
      return;
    }

    const fromMs = state.dateFilter.from ? new Date(state.dateFilter.from + 'T00:00:00').getTime() : null;
    const toMs = state.dateFilter.to ? new Date(state.dateFilter.to + 'T23:59:59').getTime() : null;

    state.filteredRows = state.allRows.filter(row => {
      if (activeCatKeys.length && !activeCatKeys.every(col => String(row[col] ?? '') === state.filters[col])) {
        return false;
      }
      if (hasDateFilter) {
        const d = row[`__date_${state.primaryDate}`];
        if (!(d instanceof Date) || isNaN(d.getTime())) return false;
        const ms = d.getTime();
        if (fromMs !== null && ms < fromMs) return false;
        if (toMs !== null && ms > toMs) return false;
      }
      return true;
    });
  }

  function recomputeAndRender() {
    applyFilters();
    const rows = state.filteredRows;
    state.profile = StatsEngine.profileDataset(state.schema, rows);
    state.report = InsightEngine.generateReport(state.schema, rows, state.profile, {
      primaryMetric: state.primaryMetric,
      primaryDim: state.primaryDim,
      primaryDate: state.primaryDate,
      aggMethod: state.aggMethod,
      granularity: state.granularity
    });

    const filterNote = rows.length < state.allRows.length
      ? `${rows.length.toLocaleString('vi-VN')}/${state.allRows.length.toLocaleString('vi-VN')} dòng`
      : `${rows.length.toLocaleString('vi-VN')} dòng × ${state.schema.columns.length} cột`;
    $('datasetShapeBadge').textContent = filterNote;
    $('insightCountBadge').textContent = state.report.insights.length;

    $('printReportTitle').textContent = `Báo cáo Phân tích: ${state.fileName}`;
    $('printReportMeta').textContent = `Sheet: ${state.activeSheet} • ${filterNote} • ${state.isCleanMode ? 'Bản sao đã làm sạch' : 'Dữ liệu gốc'} • Xuất lúc: ${new Date().toLocaleString('vi-VN')}`;

    renderDashboardTab();
    renderInsightsTab();
    renderStatisticsTab();
    renderStudioPreview();
    renderDataTable();
    refreshIcons();
  }

  /* ---------------- TAB 1: DASHBOARD ---------------- */
  function renderDashboardTab() {
    const { schema, profile, report, primaryMetric, primaryDim, primaryDate, aggMethod, filteredRows } = state;
    const metricMeta = schema.columns.find(c => c.name === primaryMetric);
    const metricStat = primaryMetric ? profile.numericStats[primaryMetric] : null;

    // 1. KPI CARDS
    const kpis = [];
    kpis.push({
      label: 'Tổng bản ghi',
      value: profile.rowCount.toLocaleString('vi-VN'),
      sub: profile.rowCount < state.allRows.length
        ? `Đang lọc (${((profile.rowCount / state.allRows.length) * 100).toFixed(0)}% tổng số)`
        : `${profile.colCount} cột (${schema.numericCols.length} số, ${schema.catCols.length} phân loại)`,
      accent: 'var(--primary)'
    });

    if (metricStat) {
      const tr = report.tsResult;
      let trendHtml = `Min: ${DataEngine.formatNumber(metricStat.min, metricMeta, true)} • Max: ${DataEngine.formatNumber(metricStat.max, metricMeta, true)}`;
      if (tr && tr.trendPct !== null) {
        const cls = tr.trendPct >= 0 ? 'delta-up' : 'delta-down';
        const arrow = tr.trendPct >= 0 ? '▲' : '▼';
        const popBadge = tr.latestPopPct !== null
          ? ` • Kỳ cuối: <span class="${tr.latestPopPct >= 0 ? 'delta-up' : 'delta-down'}">${tr.latestPopPct >= 0 ? '+' : ''}${tr.latestPopPct.toFixed(1)}%</span>`
          : '';
        trendHtml = `<span class="${cls}">${arrow} ${Math.abs(tr.trendPct).toFixed(1)}%</span> xu hướng${popBadge}`;
      }
      kpis.push({
        label: `Tổng ${primaryMetric}`,
        value: DataEngine.formatNumber(metricStat.sum, metricMeta, true),
        sub: trendHtml,
        accent: 'var(--emerald)'
      });
      kpis.push({
        label: `Trung bình / Trung vị`,
        value: DataEngine.formatNumber(metricStat.mean, metricMeta, true),
        sub: `Trung vị: <strong>${DataEngine.formatNumber(metricStat.median, metricMeta, true)}</strong> • Std: ${DataEngine.formatNumber(metricStat.std, metricMeta, true)}`,
        accent: 'var(--violet)'
      });
    }

    // YoY KPI if available, otherwise Secondary Metric KPI
    if (report.tsResult?.latestYoy) {
      const y = report.tsResult.latestYoy;
      const cls = y.yoyPct >= 0 ? 'delta-up' : 'delta-down';
      kpis.push({
        label: `Tăng trưởng YoY (${y.period})`,
        value: `${y.yoyPct >= 0 ? '+' : ''}${y.yoyPct.toFixed(1)}%`,
        sub: `So với ${y.prevYearPeriod}: <span class="${cls}">${DataEngine.formatNumber(y.currentVal, metricMeta, true)} vs ${DataEngine.formatNumber(y.prevVal, metricMeta, true)}</span>`,
        accent: y.yoyPct >= 0 ? 'var(--emerald)' : 'var(--rose)'
      });
    } else {
      const secCol = schema.numericCols.find(c => c.name !== primaryMetric && /(lợi nhuận|profit|thưởng|bonus|đánh giá|rating|hiệu suất|score|chi phí|cost)/i.test(c.name))
        || schema.numericCols.find(c => c.name !== primaryMetric);
      if (secCol) {
        const secSt = profile.numericStats[secCol.name];
        const useMean = /(đánh giá|rating|điểm|score|hài lòng|chiết khấu|%|tỷ lệ|margin)/i.test(secCol.name);
        kpis.push({
          label: `${useMean ? 'TB ' : 'Tổng '}${secCol.name}`,
          value: DataEngine.formatNumber(useMean ? secSt.mean : secSt.sum, secCol, true),
          sub: useMean
            ? `Trung vị: ${DataEngine.formatNumber(secSt.median, secCol, false)}`
            : `TB/dòng: ${DataEngine.formatNumber(secSt.mean, secCol, true)}`,
          accent: 'var(--amber)'
        });
      }
    }

    const healthColor = profile.healthScore >= 90 ? 'var(--emerald)' : profile.healthScore >= 75 ? 'var(--amber)' : 'var(--rose)';
    kpis.push({
      label: 'Sức khỏe dữ liệu',
      value: `${profile.healthScore}/100`,
      sub: `Đầy đủ ${profile.completenessPct.toFixed(1)}% • ${profile.outlierRowSet.size} dòng ngoại lai`,
      accent: healthColor
    });

    state.lastKpis = kpis;

    $('kpiGrid').innerHTML = kpis.map(k => `
      <div class="kpi-card" style="--kpi-accent: ${k.accent}">
        <div class="kpi-top"><span class="kpi-label">${escapeHtml(k.label)}</span></div>
        <div class="kpi-value">${escapeHtml(k.value)}</div>
        <div class="kpi-sub">${k.sub}</div>
      </div>
    `).join('');

    // 2. BLUF BANNER
    $('dashboardBlufCard').innerHTML = `
      <div class="bluf-header">
        <div class="bluf-title"><i data-lucide="sparkles"></i> Tóm tắt điều hành (BLUF — Chuyện gì xảy ra & Tại sao?)</div>
        <button class="btn btn-xs btn-secondary no-print" id="btnGoToInsights">Xem ${report.insights.length} Insights chi tiết →</button>
      </div>
      <div class="bluf-grid">
        <div class="bluf-item">
          <div class="bluf-item-label">Phát hiện chính (What)</div>
          <div class="bluf-item-text">${escapeHtml(report.bluf.keyFinding)}</div>
        </div>
        <div class="bluf-item">
          <div class="bluf-item-label">Nguyên nhân & Tác động (Why)</div>
          <div class="bluf-item-text">${escapeHtml(report.bluf.impact)}</div>
        </div>
        <div class="bluf-item">
          <div class="bluf-item-label">Hành động ưu tiên (Action)</div>
          <div class="bluf-item-text">${escapeHtml(report.bluf.nextSteps)}</div>
        </div>
      </div>
    `;
    $('btnGoToInsights')?.addEventListener('click', () => switchTab('insights'));

    // 3. AUTO-VISUALIZATION DASHBOARD GRID (Rules.md Compliant!)
    const cards = [];

    if (primaryDate && primaryMetric && report.tsResult && report.tsResult.series.length >= 2) {
      const tr = report.tsResult;
      const pctText = tr.trendPct !== null
        ? `${tr.trendPct >= 0 ? 'tăng' : 'giảm'} ${Math.abs(tr.trendPct).toFixed(1)}%`
        : 'biến động qua thời gian';
      const hasGrowthBars = tr.series.filter(s => s.popPct !== null).length >= 2;

      cards.push({
        id: 'dash-chart-trend',
        span: hasGrowthBars ? 'span-7' : 'span-12',
        title: `${primaryMetric} ${pctText} — Đỉnh tại ${tr.peak.period} (${DataEngine.formatNumber(tr.peak.value, metricMeta, true)})`,
        sub: `Chuỗi thời gian (${tr.granularity}) • Nhãn trực tiếp tại điểm đầu, cuối, đỉnh & đáy`,
        render: id => ChartEngine.renderTrendChart(id, tr, primaryMetric, metricMeta)
      });

      if (hasGrowthBars) {
        const popTag = tr.granularity === 'month' ? 'MoM' : tr.granularity === 'quarter' ? 'QoQ' : tr.granularity === 'year' ? 'YoY' : 'Kỳ trước';
        cards.push({
          id: 'dash-chart-growth',
          span: 'span-5',
          title: `Tốc độ tăng trưởng ${popTag} (%) của ${primaryMetric}`,
          sub: `So sánh biến động phần trăm từng kỳ so với kỳ liền trước`,
          render: id => ChartEngine.renderGrowthChart(id, tr, primaryMetric)
        });
      }
    }

    if (primaryDim && primaryMetric && report.mainGroup && report.mainGroup.length > 0) {
      const ps = report.paretoSummary;
      const paretoTitle = ps
        ? `Pareto 80/20: ${ps.countFor80}/${ps.totalGroups} nhóm ${primaryDim} tạo ra ${ps.actualShareAt80.toFixed(0)}% ${primaryMetric}`
        : `Phân bổ ${primaryMetric} theo ${primaryDim}`;

      cards.push({
        id: 'dash-chart-pareto',
        span: 'span-7',
        title: paretoTitle,
        sub: `Biểu đồ Pareto kết hợp giá trị từng nhóm và đường % tích lũy (mốc 80%)`,
        render: id => ChartEngine.renderParetoChart(id, report.mainGroup, primaryMetric, metricMeta, 12)
      });

      const posCount = report.mainGroup.filter(g => g.value > 0).length;
      cards.push({
        id: 'dash-chart-comp',
        span: 'span-5',
        title: `Cơ cấu tỷ trọng ${primaryMetric} theo ${primaryDim}`,
        sub: posCount <= 4 ? `Biểu đồ Donut (${posCount} lát cắt ≤ 4 chuẩn tối giản)` : `Tự động chuyển sang Treemap vì có ${posCount} nhóm (> 4 lát cắt)`,
        render: id => ChartEngine.renderCompositionChart(id, report.mainGroup, primaryMetric, metricMeta)
      });
    }

    if (primaryMetric && metricStat) {
      cards.push({
        id: 'dash-chart-dist',
        span: 'span-6',
        title: `Phân phối & Mật độ KDE của ${primaryMetric} (Median ${DataEngine.formatNumber(metricStat.median, metricMeta, true)})`,
        sub: `Histogram + đường cong KDE mượt • ${metricStat.outliers.length} ngoại lai (1.5×IQR)`,
        render: id => ChartEngine.renderDistributionChart(id, metricStat, metricMeta)
      });
    }

    const topPair = profile.corrPairs[0];
    if (topPair && Math.abs(topPair.r) >= 0.35 && topPair.n >= 8) {
      const metaX = schema.columns.find(c => c.name === topPair.colX);
      const metaY = schema.columns.find(c => c.name === topPair.colY);
      cards.push({
        id: 'dash-chart-scatter',
        span: 'span-6',
        title: `Tương quan ${topPair.colX} vs ${topPair.colY} (r = ${topPair.r.toFixed(2)}, R² = ${(topPair.r2 * 100).toFixed(0)}%)`,
        sub: `Biểu đồ phân tán kèm đường hồi quy tuyến tính OLS`,
        render: id => ChartEngine.renderScatterWithTrend(id, filteredRows, topPair.colX, topPair.colY, metaX, metaY, primaryDim)
      });
    } else if (primaryDim && primaryMetric) {
      cards.push({
        id: 'dash-chart-box',
        span: 'span-6',
        title: `Độ phân tán (Boxplot) của ${primaryMetric} theo ${primaryDim}`,
        sub: `So sánh Min, Q1, Trung vị, Q3 và Max giữa các nhóm`,
        render: id => ChartEngine.renderBoxplotChart(id, filteredRows, primaryDim, primaryMetric, metricMeta, 8)
      });
    }

    const secDim = schema.catCols.find(c => c.name !== primaryDim && (profile.categoricalStats[c.name]?.unique || 0) >= 2 && (profile.categoricalStats[c.name]?.unique || 0) <= 15);
    if (secDim && primaryMetric) {
      const secGroups = StatsEngine.groupByAggregate(filteredRows, secDim.name, primaryMetric, aggMethod);
      if (secGroups.length >= 2) {
        cards.push({
          id: 'dash-chart-sec',
          span: 'span-6',
          title: `Xếp hạng theo ${secDim.name}: "${secGroups[0].key}" chiếm ${secGroups[0].sharePct.toFixed(1)}%`,
          sub: `Biểu đồ cột ngang có nhãn dữ liệu & tỷ trọng trực tiếp`,
          render: id => ChartEngine.renderRankedBarChart(id, secGroups, primaryMetric, metricMeta, 8)
        });
      }
      cards.push({
        id: 'dash-chart-box2',
        span: 'span-6',
        title: `Biến động phân phối ${primaryMetric} theo ${primaryDim || secDim.name}`,
        sub: `Boxplot phát hiện chênh lệch biên độ & độ lệch giữa các phân khúc`,
        render: id => ChartEngine.renderBoxplotChart(id, filteredRows, primaryDim || secDim.name, primaryMetric, metricMeta, 8)
      });
    }

    state.lastChartCards = cards;

    const grid = $('dashboardChartGrid');
    grid.innerHTML = cards.map(c => `
      <div class="chart-card ${c.span}">
        <div class="chart-card-head">
          <div>
            <h3 class="chart-card-title">${escapeHtml(c.title)}</h3>
            <div class="chart-card-sub">${escapeHtml(c.sub)}</div>
          </div>
          <div class="chart-card-actions no-print">
            <button class="btn btn-icon btn-xs download-chart-btn" data-chart-id="${c.id}" title="Tải ảnh PNG">
              <i data-lucide="image-down"></i>
            </button>
          </div>
        </div>
        <div class="chart-box" id="${c.id}"></div>
      </div>
    `).join('');

    cards.forEach(c => c.render(c.id));
    grid.querySelectorAll('.download-chart-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const cid = btn.getAttribute('data-chart-id');
        ChartEngine.downloadChartPng(cid, `${cid}.png`);
      });
    });

    renderPinnedCharts();
  }

  function renderPinnedCharts() {
    const sec = $('pinnedChartsSection');
    const grid = $('pinnedChartGrid');
    if (!state.pinnedCharts.length) {
      sec.classList.add('hidden');
      return;
    }
    sec.classList.remove('hidden');
    grid.innerHTML = state.pinnedCharts.map((cfg, idx) => `
      <div class="chart-card span-6">
        <div class="chart-card-head">
          <div>
            <h3 class="chart-card-title">${escapeHtml(cfg.title)}</h3>
            <div class="chart-card-sub">${escapeHtml(cfg.sub)}</div>
          </div>
          <div class="chart-card-actions no-print">
            <button class="btn btn-icon btn-xs download-pinned-btn" data-cid="pinned-chart-${idx}" title="Tải PNG">
              <i data-lucide="image-down"></i>
            </button>
            <button class="btn btn-icon btn-xs remove-pinned-btn" data-idx="${idx}" title="Gỡ khỏi Dashboard">
              <i data-lucide="trash-2"></i>
            </button>
          </div>
        </div>
        <div class="chart-box" id="pinned-chart-${idx}"></div>
      </div>
    `).join('');

    state.pinnedCharts.forEach((cfg, idx) => {
      ChartEngine.renderStudioChart(`pinned-chart-${idx}`, state.schema, state.filteredRows, cfg);
    });

    grid.querySelectorAll('.download-pinned-btn').forEach(b => {
      b.addEventListener('click', () => ChartEngine.downloadChartPng(b.getAttribute('data-cid'), `${b.getAttribute('data-cid')}.png`));
    });
    grid.querySelectorAll('.remove-pinned-btn').forEach(b => {
      b.addEventListener('click', () => {
        state.pinnedCharts.splice(Number(b.getAttribute('data-idx')), 1);
        renderPinnedCharts();
        refreshIcons();
      });
    });
  }

  /* ---------------- TAB 2: INSIGHTS & STORYTELLING ---------------- */
  function renderInsightsTab() {
    const { scr, insights } = state.report;

    $('scrContainer').innerHTML = `
      <div class="scr-card situation">
        <div class="scr-tag">1. Situation — Bối cảnh</div>
        <h3>Toàn cảnh dữ liệu hiện tại</h3>
        <ul>${scr.situation.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
      </div>
      <div class="scr-card complication">
        <div class="scr-tag">2. Complication — Nguyên nhân & Biến động</div>
        <h3>Tại sao số liệu biến động & điểm bất thường</h3>
        <ul>${scr.complication.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
      </div>
      <div class="scr-card resolution">
        <div class="scr-tag">3. Resolution — Hành động</div>
        <h3>Khuyến nghị ưu tiên</h3>
        <ul>${scr.resolution.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
      </div>
    `;

    const filtered = state.insightCategory === 'all'
      ? insights
      : insights.filter(i => i.category === state.insightCategory);

    const badgeMap = {
      driver: 'badge-emerald',
      trend: 'badge-blue',
      pareto: 'badge-violet',
      correlation: 'badge-emerald',
      anomaly: 'badge-rose',
      quality: 'badge-amber'
    };

    $('insightsList').innerHTML = filtered.length
      ? filtered.map(ins => `
          <article class="insight-card sev-${ins.severity}">
            <div class="insight-card-top">
              <span class="badge ${badgeMap[ins.category] || 'badge-neutral'}">${escapeHtml(ins.categoryLabel)}</span>
            </div>
            <h4>${escapeHtml(ins.title)}</h4>
            <p>${escapeHtml(ins.detail)}</p>
            <div class="insight-action"><strong>Khuyến nghị:</strong> ${escapeHtml(ins.action)}</div>
          </article>
        `).join('')
      : `<div class="card section-card">Không có Insight nào thuộc nhóm bộ lọc này.</div>`;

    const hasKey = Boolean(localStorage.getItem('excelinsight_gemini_key'));
    $('aiKeyHint').innerHTML = hasKey
      ? 'Đã kết nối Gemini API Key cá nhân. Bạn có thể bấm <strong>Tạo nhận định AI</strong> hoặc đặt câu hỏi trực tiếp ở trên.'
      : 'Hệ thống Insight tự động bên dưới hoạt động 100% offline không cần API key. Nếu muốn hỏi đáp ngôn ngữ tự nhiên, nhấn nút <strong>AI Assistant</strong> trên thanh công cụ để nhập Gemini API Key cá nhân.';
  }

  /* ---------------- TAB 3: STATISTICS, WORKBOOK AUDIT & SCHEMA OVERRIDE ---------------- */
  function renderSchemaSelect(col) {
    return `
      <select class="schema-override-select" data-col="${escapeHtml(col.name)}" title="Đổi kiểu dữ liệu cột (Schema Override)">
        <option value="numeric" ${col.type === 'numeric' ? 'selected' : ''}>Định lượng (Numeric)</option>
        <option value="categorical" ${col.type === 'categorical' ? 'selected' : ''}>Phân loại (Categorical)</option>
        <option value="date" ${col.type === 'date' ? 'selected' : ''}>Ngày tháng (Datetime)</option>
        <option value="id" ${col.type === 'id' ? 'selected' : ''}>Mã định danh (ID)</option>
      </select>
    `;
  }

  function renderStatisticsTab() {
    const { schema, profile } = state;

    // 1. Health Grid
    const scoreColor = profile.healthScore >= 90 ? 'var(--emerald)' : profile.healthScore >= 75 ? 'var(--amber)' : 'var(--rose)';
    $('healthGrid').innerHTML = `
      <div class="health-card">
        <div class="kpi-label">Điểm sức khỏe dữ liệu</div>
        <div class="health-score-ring" style="color: ${scoreColor}">${profile.healthScore}/100</div>
        <div class="progress-track"><div class="progress-fill" style="width:${profile.healthScore}%; background:${scoreColor}"></div></div>
      </div>
      <div class="health-card">
        <div class="kpi-label">Độ đầy đủ (Completeness)</div>
        <div class="kpi-value">${profile.completenessPct.toFixed(1)}%</div>
        <div class="kpi-sub">${profile.missingCells.toLocaleString('vi-VN')} ô trống / ${profile.totalCells.toLocaleString('vi-VN')} ô</div>
      </div>
      <div class="health-card">
        <div class="kpi-label">Bản ghi trùng lặp</div>
        <div class="kpi-value">${profile.duplicateRows.toLocaleString('vi-VN')}</div>
        <div class="kpi-sub">Tỷ lệ duy nhất: ${profile.uniquenessPct.toFixed(1)}%</div>
      </div>
      <div class="health-card">
        <div class="kpi-label">Giá trị ngoại lai (Outliers)</div>
        <div class="kpi-value">${profile.totalOutliers.toLocaleString('vi-VN')}</div>
        <div class="kpi-sub">Phát hiện trên ${profile.outlierRowSet.size} dòng (quy tắc 1.5×IQR)</div>
      </div>
    `;

    // 2. Workbook Audit Card (all sheets)
    if (state.sheetAudits && state.sheetAudits.length > 0) {
      $('workbookAuditCard').classList.remove('hidden');
      $('workbookAuditWrap').innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              <th>Tên Sheet</th>
              <th class="num">Số dòng</th>
              <th class="num">Số cột</th>
              <th class="num">Tỷ lệ thiếu (%)</th>
              <th>Đánh giá</th>
              <th class="no-print">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            ${state.sheetAudits.map(a => `
              <tr>
                <td><strong>${escapeHtml(a.name)}</strong> ${a.name === state.activeSheet ? '<span class="badge badge-blue">Đang mở</span>' : ''}</td>
                <td class="num">${a.rowCount.toLocaleString('vi-VN')}</td>
                <td class="num">${a.colCount}</td>
                <td class="num ${a.missingPct > 5 ? 'cell-missing' : ''}">${a.missingPct.toFixed(1)}%</td>
                <td>${a.isRecommendedMain ? '<span class="badge badge-emerald">Sheet dữ liệu chính ★</span>' : '<span class="badge badge-neutral">Sheet phụ</span>'}</td>
                <td class="no-print">
                  ${a.name === state.activeSheet
                    ? '<span style="color:var(--text-muted);font-size:12px;">Đang phân tích</span>'
                    : `<button class="btn btn-xs btn-secondary switch-sheet-btn" data-sheet="${escapeHtml(a.name)}">Chuyển sang</button>`}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
      $('workbookAuditWrap').querySelectorAll('.switch-sheet-btn').forEach(btn => {
        btn.addEventListener('click', () => loadSheet(btn.getAttribute('data-sheet')));
      });
    } else {
      $('workbookAuditCard').classList.add('hidden');
    }

    // 3. Numeric Table (with Schema Override!)
    if (schema.numericCols.length > 0) {
      $('numericStatsTableWrap').innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              <th>Tên cột</th>
              <th class="no-print">Kiểu cột</th>
              <th class="num">Hợp lệ</th>
              <th class="num">Thiếu (%)</th>
              <th class="num">Tổng</th>
              <th class="num">TB (Mean)</th>
              <th class="num">Trung vị</th>
              <th class="num">Độ lệch chuẩn</th>
              <th class="num">Min</th>
              <th class="num">Q1</th>
              <th class="num">Q3</th>
              <th class="num">Max</th>
              <th class="num">Skew</th>
              <th class="num">Outliers</th>
            </tr>
          </thead>
          <tbody>
            ${schema.numericCols.map(c => {
              const s = profile.numericStats[c.name];
              return `
                <tr>
                  <td><strong>${escapeHtml(c.name)}</strong></td>
                  <td class="no-print">${renderSchemaSelect(c)}</td>
                  <td class="num">${s.count.toLocaleString('vi-VN')}</td>
                  <td class="num ${s.missing > 0 ? 'cell-missing' : ''}">${s.missingPct.toFixed(1)}%</td>
                  <td class="num">${DataEngine.formatNumber(s.sum, c, true)}</td>
                  <td class="num">${DataEngine.formatNumber(s.mean, c, false)}</td>
                  <td class="num">${DataEngine.formatNumber(s.median, c, false)}</td>
                  <td class="num">${DataEngine.formatNumber(s.std, c, false)}</td>
                  <td class="num">${DataEngine.formatNumber(s.min, c, false)}</td>
                  <td class="num">${DataEngine.formatNumber(s.q1, c, false)}</td>
                  <td class="num">${DataEngine.formatNumber(s.q3, c, false)}</td>
                  <td class="num">${DataEngine.formatNumber(s.max, c, false)}</td>
                  <td class="num">${s.skewness !== null ? s.skewness.toFixed(2) : '—'}</td>
                  <td class="num ${s.outliers.length > 0 ? 'cell-outlier' : ''}">${s.outliers.length}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
    } else {
      $('numericStatsTableWrap').innerHTML = '<div style="padding:16px;color:var(--text-muted)">Không có cột định lượng (số) trong tập dữ liệu này.</div>';
    }

    // 4. Categorical & Date Table (with Schema Override!)
    const nonNumCols = [...schema.dateCols, ...schema.catCols, ...schema.idCols];
    $('categoricalStatsTableWrap').innerHTML = nonNumCols.length ? `
      <table class="data-table">
        <thead>
          <tr>
            <th>Tên cột</th>
            <th>Kiểu dữ liệu (Chỉnh tay nếu cần)</th>
            <th class="num">Hợp lệ</th>
            <th class="num">Thiếu (%)</th>
            <th class="num">Duy nhất</th>
            <th>Phổ biến nhất (Mode) / Phạm vi thời gian</th>
            <th class="num">Tỷ lệ Mode</th>
          </tr>
        </thead>
        <tbody>
          ${nonNumCols.map(c => {
            if (c.type === 'date') {
              const d = profile.dateStats[c.name];
              return `
                <tr>
                  <td><strong>${escapeHtml(c.name)}</strong></td>
                  <td>${renderSchemaSelect(c)}</td>
                  <td class="num">${d.count.toLocaleString('vi-VN')}</td>
                  <td class="num ${d.missing > 0 ? 'cell-missing' : ''}">${d.missingPct.toFixed(1)}%</td>
                  <td class="num">${c.uniqueCount}</td>
                  <td>${d.minDate || '—'} → ${d.maxDate || '—'} (${d.spanDays} ngày)</td>
                  <td class="num">—</td>
                </tr>
              `;
            }
            const s = profile.categoricalStats[c.name] || StatsEngine.computeCategoricalStats(state.filteredRows, c.name);
            return `
              <tr>
                <td><strong>${escapeHtml(c.name)}</strong></td>
                <td>${renderSchemaSelect(c)}</td>
                <td class="num">${s.count.toLocaleString('vi-VN')}</td>
                <td class="num ${s.missing > 0 ? 'cell-missing' : ''}">${s.missingPct.toFixed(1)}%</td>
                <td class="num">${s.unique.toLocaleString('vi-VN')}</td>
                <td>${escapeHtml(s.mode)}</td>
                <td class="num">${s.modePct.toFixed(1)}%</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    ` : '<div style="padding:16px;color:var(--text-muted)">Không có cột phân loại hoặc ngày tháng.</div>';

    // Bind Schema Override selectors
    document.querySelectorAll('.schema-override-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const col = sel.getAttribute('data-col');
        state.typeOverrides[col] = sel.value;
        rebuildFromActiveSource(false);
        showToast(`Đã đổi kiểu cột "${col}" sang ${sel.value} và tính lại toàn bộ phân tích.`);
      });
    });

    // 5. Correlation Matrix & Pairs
    if (profile.corrCols.length >= 2) {
      $('correlationSection').classList.remove('hidden');
      ChartEngine.renderCorrelationHeatmap('statsCorrHeatmap', profile.corrCols, profile.corrMatrix);

      $('corrPairsList').innerHTML = profile.corrPairs.slice(0, 12).map(p => {
        const abs = Math.abs(p.r);
        const level = abs >= 0.8 ? 'Rất mạnh' : abs >= 0.6 ? 'Mạnh' : abs >= 0.35 ? 'Trung bình' : 'Yếu';
        const dir = p.r >= 0 ? 'Thuận chiều' : 'Nghịch chiều';
        const color = p.r >= 0.6 ? 'var(--emerald)' : p.r <= -0.6 ? 'var(--rose)' : 'var(--text-secondary)';
        return `
          <div class="corr-pair-item">
            <div>
              <div class="corr-pair-name">${escapeHtml(p.colX)} ↔ ${escapeHtml(p.colY)}</div>
              <div class="corr-pair-desc">${dir} • Mức độ: ${level} • R² = ${(p.r2 * 100).toFixed(1)}%</div>
            </div>
            <div class="corr-val" style="color:${color}">${p.r >= 0 ? '+' : ''}${p.r.toFixed(2)}</div>
          </div>
        `;
      }).join('');
    } else {
      $('correlationSection').classList.add('hidden');
    }

    renderDistributionDeepDive();
  }

  function renderDistributionDeepDive() {
    const colName = $('distColSelect').value;
    if (!colName || !state.profile.numericStats[colName]) return;
    const st = state.profile.numericStats[colName];
    const meta = state.schema.columns.find(c => c.name === colName);

    ChartEngine.renderDistributionChart('statsDistChart', st, meta);

    const topOutliers = st.outliers.slice(0, 10);
    $('outlierDetailPanel').innerHTML = `
      <div class="outlier-stat-grid">
        <div class="outlier-stat"><span>Ngưỡng dưới (Q1 - 1.5×IQR)</span><strong>${DataEngine.formatNumber(st.lowerFence, meta, false)}</strong></div>
        <div class="outlier-stat"><span>Ngưỡng trên (Q3 + 1.5×IQR)</span><strong>${DataEngine.formatNumber(st.upperFence, meta, false)}</strong></div>
        <div class="outlier-stat"><span>Hệ số biến thiên (CV)</span><strong>${st.cv !== null ? st.cv.toFixed(1) + '%' : '—'}</strong></div>
        <div class="outlier-stat"><span>Số điểm ngoại lai</span><strong style="color:${st.outliers.length ? 'var(--rose)' : 'var(--emerald)'}">${st.outliers.length} (${st.outlierPct.toFixed(1)}%)</strong></div>
      </div>
      <div style="font-size:12.5px;font-weight:700;margin-bottom:8px;">Top bản ghi ngoại lai nhất:</div>
      ${topOutliers.length ? `
        <table class="data-table">
          <thead><tr><th>Dòng #</th><th class="num">Giá trị</th><th>So với Trung vị</th></tr></thead>
          <tbody>
            ${topOutliers.map(o => {
              const ratio = st.median ? (o.value / st.median).toFixed(2) + 'x' : '—';
              return `<tr><td class="mono">#${o.rowIndex}</td><td class="num cell-outlier">${DataEngine.formatNumber(o.value, meta, false)}</td><td class="mono">${ratio}</td></tr>`;
            }).join('')}
          </tbody>
        </table>
      ` : '<div style="font-size:12.5px;color:var(--emerald)">Không phát hiện giá trị ngoại lai nào trong cột này.</div>'}
    `;
  }

  /* ---------------- TAB 4: CHART STUDIO ---------------- */
  function setupStudioSelectors() {
    const { schema } = state;
    const xSel = $('studioXCol');
    const ySel = $('studioYCol');
    const sSel = $('studioSeriesCol');

    const xCols = [...schema.catCols, ...schema.dateCols, ...schema.numericCols];
    xSel.innerHTML = xCols.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)} (${c.type})</option>`).join('');
    if (state.primaryDim) xSel.value = state.primaryDim;

    ySel.innerHTML = schema.numericCols.length
      ? schema.numericCols.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('')
      : schema.columns.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
    if (state.primaryMetric) ySel.value = state.primaryMetric;

    sSel.innerHTML = '<option value="">(Không tách chuỗi)</option>' +
      schema.catCols.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
  }

  function getStudioConfig() {
    const chartType = $('studioChartType').value;
    const xCol = $('studioXCol').value;
    const yCol = $('studioYCol').value;
    const agg = $('studioAgg').value;
    const seriesCol = $('studioSeriesCol').value;
    const topN = $('studioTopN').value;
    const customTitle = $('studioCustomTitle').value.trim();

    const defaultTitle = chartType === 'scatter'
      ? `Tương quan ${xCol} vs ${yCol}`
      : chartType === 'boxplot'
        ? `Phân phối ${yCol} theo ${xCol}`
        : chartType === 'pareto'
          ? `Pareto 80/20 của ${yCol} theo ${xCol}`
          : `${yCol} (${agg}) theo ${xCol}${seriesCol ? ' — tách theo ' + seriesCol : ''}`;

    return {
      chartType, xCol, yCol, agg, seriesCol, topN,
      title: customTitle || defaultTitle,
      sub: `Biểu đồ tùy chỉnh • ${state.filteredRows.length.toLocaleString('vi-VN')} bản ghi`
    };
  }

  function renderStudioPreview() {
    if (!state.schema || !state.filteredRows.length) return;
    let cfg = getStudioConfig();

    if (cfg.chartType === 'scatter') {
      const metaX = state.schema.columns.find(c => c.name === cfg.xCol);
      if (metaX && metaX.type !== 'numeric' && state.schema.numericCols.length >= 2) {
        const alt = state.schema.numericCols.find(c => c.name !== cfg.yCol) || state.schema.numericCols[0];
        $('studioXCol').value = alt.name;
        cfg = getStudioConfig();
      }
    }

    $('studioAggGroup').classList.toggle('hidden', cfg.chartType === 'scatter' || cfg.chartType === 'boxplot');
    $('studioSeriesGroup').classList.toggle('hidden', cfg.chartType === 'pareto' || cfg.chartType === 'donut' || cfg.chartType === 'treemap' || cfg.chartType === 'boxplot');
    $('studioPreviewTitle').textContent = cfg.title;
    $('studioPreviewSub').textContent = cfg.sub;
    ChartEngine.renderStudioChart('studioChartBox', state.schema, state.filteredRows, cfg);
  }

  /* ---------------- TAB 5: DATA EXPLORER TABLE ---------------- */
  function renderDataTable() {
    const { schema, profile, filteredRows, tableSearch, onlyOutliers, onlyMissing, sortCol, sortAsc, page, pageSize } = state;
    const colNames = schema.columns.map(c => c.name);

    const outlierLookup = new Set();
    for (const col of schema.numericCols) {
      for (const o of profile.numericStats[col.name].outliers) {
        outlierLookup.add(`${o.rowIndex}\u0001${col.name}`);
      }
    }

    let rows = filteredRows;
    if (onlyOutliers) rows = rows.filter(r => profile.outlierRowSet.has(r.__rowIndex));
    if (onlyMissing) rows = rows.filter(r => colNames.some(c => r[c] === null || r[c] === undefined || r[c] === ''));
    if (tableSearch) {
      const q = tableSearch.toLowerCase();
      rows = rows.filter(r => colNames.some(c => String(r[c] ?? '').toLowerCase().includes(q)));
    }
    if (sortCol) {
      rows = [...rows].sort((a, b) => {
        const va = a[sortCol], vb = b[sortCol];
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        if (typeof va === 'number' && typeof vb === 'number') return sortAsc ? va - vb : vb - va;
        return sortAsc ? String(va).localeCompare(String(vb)) : String(vb).localeCompare(String(va));
      });
    }

    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    state.page = safePage;
    const start = (safePage - 1) * pageSize;
    const pageRows = rows.slice(start, start + pageSize);

    $('dataTableMeta').textContent = `Đang hiển thị ${pageRows.length} / ${total.toLocaleString('vi-VN')} dòng khớp điều kiện (ô màu đỏ = Outlier, màu vàng = Thiếu dữ liệu)`;

    $('dataExplorerWrap').innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th class="num">#</th>
            ${schema.columns.map(c => {
              const arrow = sortCol === c.name ? (sortAsc ? ' ▲' : ' ▼') : '';
              return `<th class="${c.type === 'numeric' ? 'num' : ''} sortable-th" data-col="${escapeHtml(c.name)}">${escapeHtml(c.name)}${arrow}</th>`;
            }).join('')}
          </tr>
        </thead>
        <tbody>
          ${pageRows.map(r => `
            <tr>
              <td class="num mono">${r.__rowIndex}</td>
              ${schema.columns.map(c => {
                const v = r[c.name];
                const isMiss = v === null || v === undefined || v === '';
                const isOut = !isMiss && c.type === 'numeric' && outlierLookup.has(`${r.__rowIndex}\u0001${c.name}`);
                const cls = [c.type === 'numeric' ? 'num' : '', isMiss ? 'cell-missing' : '', isOut ? 'cell-outlier' : ''].join(' ').trim();
                const display = isMiss ? '(Trống)' : (c.type === 'numeric' ? DataEngine.formatNumber(v, c, false) : String(v));
                return `<td class="${cls}" title="${escapeHtml(display)}">${escapeHtml(display)}</td>`;
              }).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;

    $('dataExplorerWrap').querySelectorAll('.sortable-th').forEach(th => {
      th.addEventListener('click', () => {
        const col = th.getAttribute('data-col');
        if (state.sortCol === col) state.sortAsc = !state.sortAsc;
        else { state.sortCol = col; state.sortAsc = true; }
        renderDataTable();
      });
    });

    $('paginationBar').innerHTML = `
      <div>Trang <strong>${safePage}</strong> / ${totalPages} (${total.toLocaleString('vi-VN')} dòng)</div>
      <div class="pagination-btns">
        <button class="btn btn-xs btn-secondary" id="pgPrev" ${safePage <= 1 ? 'disabled' : ''}>← Trước</button>
        <button class="btn btn-xs btn-secondary" id="pgNext" ${safePage >= totalPages ? 'disabled' : ''}>Sau →</button>
      </div>
    `;
    $('pgPrev')?.addEventListener('click', () => { state.page--; renderDataTable(); });
    $('pgNext')?.addEventListener('click', () => { state.page++; renderDataTable(); });
  }

  /* ---------------- NAVIGATION & EXPORTS ---------------- */
  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-tab') === tabName));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `panel-${tabName}`));
    setTimeout(() => ChartEngine.resizeAll(), 40);
  }

  function exportStandaloneHtmlReport() {
    if (typeof ExportHtml === 'undefined' || !state.schema) return;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    ExportHtml.generateStandaloneHtml({
      fileName: state.fileName,
      sheetName: state.activeSheet,
      filterNote: $('datasetShapeBadge').textContent,
      isCleanedMode: state.isCleanMode,
      kpis: state.lastKpis,
      report: state.report,
      chartCards: state.lastChartCards,
      isDark
    });
    showToast('Đã xuất Dashboard HTML độc lập (.html) kèm biểu đồ tương tác!');
  }

  function exportExcelReport() {
    if (typeof XLSX === 'undefined' || !state.schema) return;
    const wb = XLSX.utils.book_new();

    const cleanData = state.filteredRows.map(r => {
      const o = {};
      for (const c of state.schema.columns) o[c.name] = r[c.name];
      return o;
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cleanData), state.isCleanMode ? 'Du_Lieu_Da_Lam_Sach' : 'Du_Lieu_Da_Loc');

    const statsRows = state.schema.numericCols.map(c => {
      const s = state.profile.numericStats[c.name];
      return {
        'Cột': c.name, 'Số lượng': s.count, 'Thiếu (%)': +s.missingPct.toFixed(2),
        'Tổng': +s.sum.toFixed(2), 'Trung bình': +s.mean.toFixed(2),
        'Trung vị': +s.median.toFixed(2), 'Độ lệch chuẩn': +s.std.toFixed(2),
        'Min': s.min, 'Q1': s.q1, 'Q3': s.q3, 'Max': s.max,
        'Độ lệch (Skew)': +s.skewness.toFixed(3), 'Số Outlier': s.outliers.length
      };
    });
    if (statsRows.length) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(statsRows), 'Thong_Ke_Mo_Ta');
    }

    const insRows = state.report.insights.map((ins, i) => ({
      'STT': i + 1, 'Nhóm': ins.categoryLabel, 'Tiêu đề Insight': ins.title,
      'Chi tiết': ins.detail, 'Khuyến nghị': ins.action
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(insRows), 'Insights_Tu_Dong');

    const baseName = state.fileName.replace(/\.[^.]+$/, '') || 'Bao_Cao';
    XLSX.writeFile(wb, `${baseName}_PhanTich.xlsx`);
    showToast('Đã xuất file Excel báo cáo 3 sheet!');
  }

  function exportFilteredCsv() {
    const cols = state.schema.columns.map(c => c.name);
    const esc = v => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csvLines = [
      cols.map(esc).join(','),
      ...state.filteredRows.map(r => cols.map(c => esc(r[c])).join(','))
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, `${state.fileName.replace(/\.[^.]+$/, '')}_${state.isCleanMode ? 'cleaned' : 'filtered'}.csv`);
    showToast('Đã tải về file CSV!');
  }

  function exportMarkdown() {
    const md = InsightEngine.exportMarkdownReport(state.fileName, state.activeSheet, state.profile, state.report);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    triggerBlobDownload(blob, `${state.fileName.replace(/\.[^.]+$/, '')}_Insights.md`);
    showToast('Đã xuất báo cáo Insight (.md)!');
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------------- GEMINI AI OPTIONAL INTEGRATION ---------------- */
  async function runGeminiAnalysis(question = '') {
    const key = localStorage.getItem('excelinsight_gemini_key');
    const model = localStorage.getItem('excelinsight_gemini_model') || 'gemini-2.5-flash';
    if (!key) {
      $('aiModalBackdrop').classList.remove('hidden');
      showToast('Vui lòng nhập Gemini API Key để sử dụng tính năng hỏi đáp AI.');
      return;
    }

    const out = $('aiOutput');
    out.classList.remove('hidden');
    out.textContent = 'Đang phân tích tóm tắt thống kê với Gemini AI...';

    try {
      const payload = InsightEngine.buildAiSummaryPayload(
        state.fileName, state.activeSheet, state.schema, state.profile, state.report,
        state.primaryMetric, state.primaryDim
      );
      const answer = await InsightEngine.askGemini(key, model, payload, question);
      out.textContent = answer;
    } catch (err) {
      out.textContent = `Lỗi: ${err.message}`;
    }
  }

  /* ---------------- EVENT LISTENERS ---------------- */
  function initEvents() {
    const savedTheme = localStorage.getItem('excelinsight_theme') || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);
    $('btnThemeToggle').addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      const next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('excelinsight_theme', next);
      $('themeIcon').setAttribute('data-lucide', next === 'dark' ? 'sun' : 'moon');
      refreshIcons();
      if (state.schema) recomputeAndRender();
    });

    // Dropzone & File Input
    const dz = $('dropzone');
    const fi = $('fileInput');
    dz.addEventListener('click', () => fi.click());
    dz.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') fi.click(); });
    ['dragenter', 'dragover'].forEach(evt => dz.addEventListener(evt, e => { e.preventDefault(); dz.classList.add('dragover'); }));
    ['dragleave', 'drop'].forEach(evt => dz.addEventListener(evt, e => { e.preventDefault(); dz.classList.remove('dragover'); }));
    dz.addEventListener('drop', e => { const f = e.dataTransfer?.files?.[0]; if (f) handleFileUpload(f); });
    fi.addEventListener('change', () => { if (fi.files?.[0]) handleFileUpload(fi.files[0]); fi.value = ''; });

    $('btnUploadNew').addEventListener('click', () => fi.click());
    $('brandHomeBtn').addEventListener('click', () => {
      if (!state.schema) return;
      $('workspaceView').classList.add('hidden');
      $('landingView').classList.remove('hidden');
    });

    // Sample buttons
    $('btnLoadSampleSales').addEventListener('click', () => {
      loadSampleDataset('Kinh_Doanh_TMDT_2025_2026.xlsx', 'Don_Hang', SampleData.generateSalesData());
    });
    $('btnLoadSampleHr').addEventListener('click', () => {
      loadSampleDataset('Nhan_Su_Luong_Thuong_HR.xlsx', 'Nhan_Su', SampleData.generateHrData());
    });
    $('btnDownloadSampleXlsx').addEventListener('click', () => {
      SampleData.downloadSampleWorkbook();
      showToast('Đã tải xuống file Excel mẫu (2 sheet)!');
    });

    $('sheetSelector').addEventListener('change', e => loadSheet(e.target.value));

    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
    });

    // Reset all filters (category + date)
    $('btnResetFilters').addEventListener('click', () => {
      state.filters = {};
      state.dateFilter = { from: '', to: '', preset: 'all' };
      const initialProfile = StatsEngine.profileDataset(state.schema, state.allRows);
      setupGlobalFilters(initialProfile);
      recomputeAndRender();
    });

    // Dashboard controls
    $('primaryMetricSelect').addEventListener('change', e => {
      state.primaryMetric = e.target.value;
      $('distColSelect').value = e.target.value;
      recomputeAndRender();
    });
    $('primaryDimSelect').addEventListener('change', e => {
      state.primaryDim = e.target.value;
      recomputeAndRender();
    });
    $('aggMethodSelect').addEventListener('change', e => {
      state.aggMethod = e.target.value;
      recomputeAndRender();
    });
    $('granularitySelect').addEventListener('change', e => {
      state.granularity = e.target.value;
      recomputeAndRender();
    });

    // Non-Destructive Cleaning Studio
    $('btnApplyClean').addEventListener('click', () => {
      if (!state.activeSheet) return;
      const rawOrigin = state.rawSheets[state.activeSheet];
      const baseSchema = DataEngine.analyzeSchema(rawOrigin, state.typeOverrides);
      const res = DataEngine.cleanDataset(rawOrigin, baseSchema, {
        deduplicate: $('cleanDedup').checked,
        normalizeText: $('cleanText').checked,
        imputeNumeric: $('cleanNumImpute').value,
        imputeCategorical: $('cleanCatImpute').value
      });
      state.cleanedRawRows = res.cleanedRawRows;
      state.cleanLog = res.log;
      state.isCleanMode = true;
      rebuildFromActiveSource(false);
      showToast(`Đã tạo bản sao sạch (${res.log.totalChanges} mục được chuẩn hóa). Dữ liệu gốc vẫn giữ nguyên!`);
    });

    $('btnUseRawData').addEventListener('click', () => {
      state.isCleanMode = false;
      rebuildFromActiveSource(false);
      showToast('Đã quay về chế độ xem Dữ liệu gốc.');
    });

    // Insight pills
    $('insightFilterPills').querySelectorAll('.pill').forEach(p => {
      p.addEventListener('click', () => {
        $('insightFilterPills').querySelectorAll('.pill').forEach(x => x.classList.remove('active'));
        p.classList.add('active');
        state.insightCategory = p.getAttribute('data-cat');
        renderInsightsTab();
      });
    });

    $('distColSelect').addEventListener('change', renderDistributionDeepDive);

    // Chart Studio
    ['studioChartType', 'studioXCol', 'studioYCol', 'studioAgg', 'studioSeriesCol', 'studioTopN', 'studioCustomTitle'].forEach(id => {
      $(id).addEventListener('change', renderStudioPreview);
      if (id === 'studioCustomTitle') $(id).addEventListener('input', renderStudioPreview);
    });
    $('btnPinChart').addEventListener('click', () => {
      const cfg = getStudioConfig();
      state.pinnedCharts.push(cfg);
      renderPinnedCharts();
      refreshIcons();
      showToast('Đã ghim biểu đồ lên trang Dashboard!');
    });
    $('btnDownloadStudioPng').addEventListener('click', () => {
      ChartEngine.downloadChartPng('studioChartBox', 'custom-chart.png');
    });

    // Data Explorer Table
    $('tableSearchInput').addEventListener('input', e => { state.tableSearch = e.target.value.trim(); state.page = 1; renderDataTable(); });
    $('chkOnlyOutliers').addEventListener('change', e => { state.onlyOutliers = e.target.checked; state.page = 1; renderDataTable(); });
    $('chkOnlyMissing').addEventListener('change', e => { state.onlyMissing = e.target.checked; state.page = 1; renderDataTable(); });

    // Export Popover
    $('btnExportMenu').addEventListener('click', e => { e.stopPropagation(); $('exportPopover').classList.toggle('hidden'); });
    document.addEventListener('click', e => {
      if (!$('exportPopover').contains(e.target) && e.target !== $('btnExportMenu')) $('exportPopover').classList.add('hidden');
    });
    $('exportStandaloneHtml').addEventListener('click', () => { $('exportPopover').classList.add('hidden'); exportStandaloneHtmlReport(); });
    $('exportPrintPdf').addEventListener('click', () => { $('exportPopover').classList.add('hidden'); ChartEngine.resizeAll(); setTimeout(() => window.print(), 120); });
    $('exportStatsExcel').addEventListener('click', () => { $('exportPopover').classList.add('hidden'); exportExcelReport(); });
    $('exportFilteredCsv').addEventListener('click', () => { $('exportPopover').classList.add('hidden'); exportFilteredCsv(); });
    $('exportSummaryMarkdown').addEventListener('click', () => { $('exportPopover').classList.add('hidden'); exportMarkdown(); });

    // AI Modal
    $('btnAiSettings').addEventListener('click', () => {
      $('geminiKeyInput').value = localStorage.getItem('excelinsight_gemini_key') || '';
      $('geminiModelSelect').value = localStorage.getItem('excelinsight_gemini_model') || 'gemini-2.5-flash';
      $('aiModalBackdrop').classList.remove('hidden');
    });
    $('btnCloseAiModal').addEventListener('click', () => $('aiModalBackdrop').classList.add('hidden'));
    $('aiModalBackdrop').addEventListener('click', e => { if (e.target === $('aiModalBackdrop')) $('aiModalBackdrop').classList.add('hidden'); });
    $('btnSaveAiKey').addEventListener('click', () => {
      const k = $('geminiKeyInput').value.trim();
      const m = $('geminiModelSelect').value;
      if (k) localStorage.setItem('excelinsight_gemini_key', k);
      else localStorage.removeItem('excelinsight_gemini_key');
      localStorage.setItem('excelinsight_gemini_model', m);
      $('aiModalBackdrop').classList.add('hidden');
      if (state.schema) renderInsightsTab();
      showToast(k ? 'Đã lưu Gemini API Key!' : 'Đã xóa API Key.');
    });
    $('btnClearAiKey').addEventListener('click', () => {
      localStorage.removeItem('excelinsight_gemini_key');
      $('geminiKeyInput').value = '';
      if (state.schema) renderInsightsTab();
      showToast('Đã xóa Gemini API Key.');
    });
    $('btnRunAiDeepDive').addEventListener('click', () => runGeminiAnalysis(''));
    $('btnAskAi').addEventListener('click', () => { const q = $('aiQuestionInput').value.trim(); if (q) runGeminiAnalysis(q); });
    $('aiQuestionInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('btnAskAi').click(); });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initEvents();
    refreshIcons();
  });
})();
