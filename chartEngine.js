/* ==========================================================================
   chartEngine.js — Rules-Compliant Auto-Visualization & Chart Studio (ECharts 5)
                    Includes: Donut <= 4 slices, Histogram + KDE, Pareto 80/20,
                    MoM/PoP Growth Bar, Direct Key Data Labels & Axis Units
   ========================================================================== */

window.ChartEngine = (function () {
  const instances = new Map();
  const exportSpecs = new Map(); // Stores JSON-safe options for Standalone HTML export

  const PALETTE = [
    '#2563eb', '#7c3aed', '#059669', '#d97706', '#e11d48',
    '#0891b2', '#4f46e5', '#65a30d', '#ea580c', '#db2777'
  ];

  function getThemeTokens() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    return {
      isDark,
      text: isDark ? '#e2e8f0' : '#0f172a',
      muted: isDark ? '#94a3b8' : '#64748b',
      gridLine: isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.07)',
      axisLine: isDark ? '#334155' : '#cbd5e1',
      tooltipBg: isDark ? '#1e293b' : '#ffffff',
      tooltipBorder: isDark ? '#334155' : '#e2e8f0',
      barNeutral: isDark ? '#475569' : '#94a3b8',
      primary: isDark ? '#3b82f6' : '#2563eb',
      emerald: isDark ? '#10b981' : '#059669',
      amber: isDark ? '#f59e0b' : '#d97706',
      rose: isDark ? '#fb7185' : '#e11d48',
      violet: isDark ? '#a78bfa' : '#7c3aed'
    };
  }

  function sanitizeOptionForExport(obj) {
    if (obj === null || obj === undefined) return obj;
    if (typeof obj === 'function') return undefined;
    if (Array.isArray(obj)) return obj.map(sanitizeOptionForExport).filter(v => v !== undefined);
    if (typeof obj === 'object') {
      // Convert echarts LinearGradient to solid soft rgba for clean standalone JSON
      if (obj.type === 'linear' && Array.isArray(obj.colorStops)) {
        return obj.colorStops[0]?.color || 'rgba(37,99,235,0.2)';
      }
      const out = {};
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === 'function') continue;
        const clean = sanitizeOptionForExport(v);
        if (clean !== undefined) out[k] = clean;
      }
      return out;
    }
    return obj;
  }

  function mountChart(containerId, option) {
    const el = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
    if (!el || typeof echarts === 'undefined') return null;

    if (instances.has(el.id)) {
      try { instances.get(el.id).dispose(); } catch (_) {}
      instances.delete(el.id);
    }

    const chart = echarts.init(el, null, { renderer: 'canvas' });
    chart.setOption(option, true);
    instances.set(el.id, chart);
    exportSpecs.set(el.id, sanitizeOptionForExport(option));
    return chart;
  }

  function getExportSpec(containerId) {
    return exportSpecs.get(containerId) || null;
  }

  function resizeAll() {
    instances.forEach(chart => {
      try { chart.resize(); } catch (_) {}
    });
  }

  function disposeAll() {
    instances.forEach(chart => {
      try { chart.dispose(); } catch (_) {}
    });
    instances.clear();
    exportSpecs.clear();
  }

  function downloadChartPng(containerId, filename = 'chart.png') {
    const chart = instances.get(containerId);
    if (!chart) return;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const url = chart.getDataURL({
      type: 'png',
      pixelRatio: 2,
      backgroundColor: isDark ? '#111827' : '#ffffff'
    });
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  }

  function baseTooltip(t) {
    return {
      backgroundColor: t.tooltipBg,
      borderColor: t.tooltipBorder,
      borderWidth: 1,
      textStyle: { color: t.text, fontSize: 12.5, fontFamily: 'Inter, sans-serif' }
    };
  }

  /**
   * 1. Time-Series Trend Area/Line Chart (with Unit Label & Direct Key Point Labels)
   */
  function renderTrendChart(containerId, tsResult, metricName, metricMeta) {
    const t = getThemeTokens();
    const labels = tsResult.series.map(s => s.period);
    const unitLabel = metricMeta?.unitLabel ? `(${metricMeta.unitLabel})` : '';

    // Identify indices of key points (first, last, peak, trough) to show direct labels cleanly
    let peakIdx = 0, troughIdx = 0;
    tsResult.series.forEach((s, idx) => {
      if (s.value > tsResult.series[peakIdx].value) peakIdx = idx;
      if (s.value < tsResult.series[troughIdx].value) troughIdx = idx;
    });
    const keyIndices = new Set([0, tsResult.series.length - 1, peakIdx, troughIdx]);

    const values = tsResult.series.map((s, idx) => {
      const numVal = Number(s.value.toFixed(2));
      const isKey = keyIndices.has(idx);
      const isPeak = idx === peakIdx;
      const isTrough = idx === troughIdx;
      return {
        value: numVal,
        popPct: s.popPct,
        symbolSize: isPeak || isTrough ? 9 : isKey ? 7 : 5,
        itemStyle: isPeak ? { color: t.emerald } : isTrough ? { color: t.rose } : { color: t.primary },
        label: isKey ? {
          show: true,
          position: isTrough ? 'bottom' : 'top',
          distance: 6,
          color: isPeak ? t.emerald : isTrough ? t.rose : t.text,
          fontSize: 11,
          fontWeight: 700,
          formatter: () => DataEngine.formatNumber(numVal, metricMeta, true)
        } : { show: false }
      };
    });

    const option = {
      animationDuration: 450,
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        formatter: params => {
          const p = params[0];
          const d = p.data;
          const popStr = d.popPct !== null && d.popPct !== undefined
            ? `<br/>So với kỳ trước: <b style="color:${d.popPct >= 0 ? t.emerald : t.rose}">${d.popPct >= 0 ? '+' : ''}${d.popPct.toFixed(1)}%</b>`
            : '';
          return `<strong>${p.name}</strong><br/>${metricName}: <b>${DataEngine.formatNumber(d.value, metricMeta, false)}</b>${popStr}`;
        }
      },
      grid: { left: 16, right: 28, top: 38, bottom: 26, containLabel: true },
      xAxis: {
        type: 'category',
        data: labels,
        boundaryGap: false,
        axisLine: { lineStyle: { color: t.axisLine } },
        axisLabel: { color: t.muted, fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        name: unitLabel,
        nameTextStyle: { color: t.muted, fontSize: 11, align: 'left' },
        splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
        axisLabel: {
          color: t.muted,
          fontSize: 11,
          formatter: v => DataEngine.formatNumber(v, metricMeta, true)
        }
      },
      series: [{
        name: metricName,
        type: 'line',
        smooth: 0.28,
        symbol: 'circle',
        data: values,
        lineStyle: { width: 3, color: t.primary },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: 'rgba(37, 99, 235, 0.25)' },
            { offset: 1, color: 'rgba(37, 99, 235, 0.01)' }
          ])
        },
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: t.amber, width: 1.5 },
          label: {
            color: t.amber,
            backgroundColor: t.tooltipBg,
            padding: [2, 5],
            borderRadius: 4,
            fontSize: 11,
            formatter: p => `TB: ${DataEngine.formatNumber(p.value, metricMeta, true)}`
          },
          data: [{ type: 'average', name: 'Trung bình' }]
        }
      }]
    };

    return mountChart(containerId, option);
  }

  /**
   * 1B. Period-over-Period Growth Rate Bar Chart (MoM / QoQ / WoW %)
   */
  function renderGrowthChart(containerId, tsResult, metricName) {
    const t = getThemeTokens();
    const validSeries = tsResult.series.filter(s => s.popPct !== null && Number.isFinite(s.popPct));
    const labels = validSeries.map(s => s.period);
    const data = validSeries.map(s => {
      const pct = Number(s.popPct.toFixed(1));
      return {
        value: pct,
        itemStyle: {
          color: pct >= 0 ? t.emerald : t.rose,
          borderRadius: pct >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4]
        },
        label: {
          show: validSeries.length <= 16,
          position: pct >= 0 ? 'top' : 'bottom',
          fontSize: 10.5,
          fontWeight: 600,
          color: pct >= 0 ? t.emerald : t.rose,
          formatter: `${pct >= 0 ? '+' : ''}${pct}%`
        }
      };
    });

    const option = {
      animationDuration: 450,
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: params => {
          const p = params[0];
          return `<strong>${p.name}</strong><br/>Tăng trưởng ${metricName}: <b style="color:${p.value >= 0 ? t.emerald : t.rose}">${p.value >= 0 ? '+' : ''}${p.value}%</b>`;
        }
      },
      grid: { left: 16, right: 20, top: 32, bottom: 26, containLabel: true },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: t.axisLine } },
        axisLabel: { color: t.muted, fontSize: 10.5, rotate: labels.length > 8 ? 22 : 0 }
      },
      yAxis: {
        type: 'value',
        name: '(%)',
        nameTextStyle: { color: t.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
        axisLabel: { color: t.muted, fontSize: 11, formatter: '{value}%' }
      },
      series: [{
        name: 'Tăng trưởng (%)',
        type: 'bar',
        barMaxWidth: 30,
        data,
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { color: t.axisLine, width: 1.5 },
          label: { show: false },
          data: [{ yAxis: 0 }]
        }
      }]
    };

    return mountChart(containerId, option);
  }

  /**
   * 2. Ranked Horizontal Bar Chart (Accent top performer, direct labels + unit)
   */
  function renderRankedBarChart(containerId, groups, metricName, metricMeta, limit = 10) {
    const t = getThemeTokens();
    const sliced = groups.slice(0, limit).reverse();
    const labels = sliced.map(g => g.key);
    const maxVal = sliced.length ? Math.max(...sliced.map(g => g.value)) : 0;
    const unitLabel = metricMeta?.unitLabel ? `(${metricMeta.unitLabel})` : '';

    const data = sliced.map((g, idx) => ({
      value: Number(g.value.toFixed(2)),
      sharePct: g.sharePct,
      cumPct: g.cumPct,
      count: g.count,
      itemStyle: {
        color: idx === sliced.length - 1 ? t.primary : (idx === sliced.length - 2 ? t.violet : t.barNeutral),
        borderRadius: [0, 6, 6, 0]
      }
    }));

    const option = {
      animationDuration: 450,
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: params => {
          const p = params[0];
          const d = p.data;
          return `<strong>${p.name}</strong><br/>${metricName}: <b>${DataEngine.formatNumber(d.value, metricMeta, false)}</b><br/>Tỷ trọng: <b>${d.sharePct.toFixed(1)}%</b> (${d.count} dòng)`;
        }
      },
      grid: { left: 10, right: 72, top: 14, bottom: 26, containLabel: true },
      xAxis: {
        type: 'value',
        name: unitLabel,
        nameLocation: 'end',
        nameTextStyle: { color: t.muted, fontSize: 10.5 },
        max: maxVal > 0 ? maxVal * 1.18 : undefined,
        splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
        axisLabel: {
          color: t.muted,
          fontSize: 11,
          formatter: v => DataEngine.formatNumber(v, metricMeta, true)
        }
      },
      yAxis: {
        type: 'category',
        data: labels,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: t.text,
          fontSize: 12,
          width: 145,
          overflow: 'truncate'
        }
      },
      series: [{
        type: 'bar',
        barMaxWidth: 26,
        data,
        label: {
          show: true,
          position: 'right',
          color: t.text,
          fontSize: 11.5,
          fontWeight: 600,
          formatter: p => `${DataEngine.formatNumber(p.value, metricMeta, true)} (${p.data.sharePct.toFixed(0)}%)`
        }
      }]
    };

    return mountChart(containerId, option);
  }

  /**
   * 2B. Pareto 80/20 Combo Chart (Ranked Bars + Cumulative % Line + 80% Line)
   */
  function renderParetoChart(containerId, groups, metricName, metricMeta, limit = 12) {
    const t = getThemeTokens();
    const positive = groups.filter(g => g.value > 0).slice(0, limit);
    const labels = positive.map(g => g.key);
    const unitLabel = metricMeta?.unitLabel ? `(${metricMeta.unitLabel})` : '';

    const barData = positive.map(g => ({
      value: Number(g.value.toFixed(2)),
      sharePct: g.sharePct,
      itemStyle: {
        color: g.cumPct <= 82 ? t.primary : t.barNeutral,
        borderRadius: [5, 5, 0, 0]
      }
    }));
    const cumData = positive.map(g => Number(g.cumPct.toFixed(1)));

    const option = {
      animationDuration: 450,
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        formatter: params => {
          const bar = params[0];
          const line = params[1];
          return `<strong>${bar.name}</strong><br/>${metricName}: <b>${DataEngine.formatNumber(bar.value, metricMeta, false)}</b> (${bar.data.sharePct.toFixed(1)}%)<br/>Tích lũy Pareto: <b>${line?.value ?? 0}%</b>`;
        }
      },
      legend: { bottom: 0, textStyle: { color: t.muted, fontSize: 11 } },
      grid: { left: 16, right: 20, top: 30, bottom: 44, containLabel: true },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: t.axisLine } },
        axisLabel: { color: t.muted, fontSize: 10.5, rotate: labels.length > 5 ? 20 : 0, width: 100, overflow: 'truncate' }
      },
      yAxis: [
        {
          type: 'value',
          name: unitLabel,
          nameTextStyle: { color: t.muted, fontSize: 10.5 },
          splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
          axisLabel: { color: t.muted, fontSize: 11, formatter: v => DataEngine.formatNumber(v, metricMeta, true) }
        },
        {
          type: 'value',
          name: 'Tích lũy (%)',
          min: 0,
          max: 100,
          nameTextStyle: { color: t.amber, fontSize: 10.5 },
          splitLine: { show: false },
          axisLabel: { color: t.amber, fontSize: 11, formatter: '{value}%' }
        }
      ],
      series: [
        {
          name: metricName,
          type: 'bar',
          barMaxWidth: 34,
          data: barData,
          label: {
            show: positive.length <= 8,
            position: 'top',
            fontSize: 10.5,
            color: t.text,
            formatter: p => DataEngine.formatNumber(p.value, metricMeta, true)
          }
        },
        {
          name: '% Tích lũy (Pareto)',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.25,
          symbol: 'circle',
          symbolSize: 6,
          itemStyle: { color: t.amber },
          lineStyle: { color: t.amber, width: 2.5 },
          data: cumData,
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: t.rose, type: 'dashed', width: 1.5 },
            label: {
              color: t.rose,
              backgroundColor: t.tooltipBg,
              padding: [2, 5],
              borderRadius: 4,
              fontSize: 10.5,
              formatter: 'Mốc 80%'
            },
            data: [{ yAxis: 80 }]
          }
        }
      ]
    };

    return mountChart(containerId, option);
  }

  /**
   * 3. Composition Chart: Strict Rules.md — Donut ONLY if <= 4 slices, Treemap if >= 5!
   */
  function renderCompositionChart(containerId, groups, metricName, metricMeta) {
    const t = getThemeTokens();
    const positiveGroups = groups.filter(g => g.value > 0);

    if (positiveGroups.length <= 4) {
      const option = {
        animationDuration: 450,
        color: PALETTE,
        tooltip: {
          ...baseTooltip(t),
          trigger: 'item',
          formatter: p => `<strong>${p.name}</strong><br/>${metricName}: <b>${DataEngine.formatNumber(p.value, metricMeta, false)}</b> (${p.percent}%)`
        },
        legend: {
          bottom: 0,
          type: 'scroll',
          textStyle: { color: t.muted, fontSize: 11.5 }
        },
        series: [{
          name: metricName,
          type: 'pie',
          radius: ['46%', '72%'],
          center: ['50%', '45%'],
          avoidLabelOverlap: true,
          itemStyle: { borderRadius: 6, borderColor: t.isDark ? '#111827' : '#ffffff', borderWidth: 2 },
          label: {
            color: t.text,
            fontSize: 11.5,
            fontWeight: 600,
            formatter: '{b}\n{d}%'
          },
          data: positiveGroups.map(g => ({ name: g.key, value: Number(g.value.toFixed(2)) }))
        }]
      };
      return mountChart(containerId, option);
    }

    // Treemap for >= 5 categories (cleaner & avoids cluttered pie slices)
    const option = {
      animationDuration: 450,
      color: PALETTE,
      tooltip: {
        ...baseTooltip(t),
        formatter: p => `<strong>${p.name}</strong><br/>${metricName}: <b>${DataEngine.formatNumber(p.value, metricMeta, false)}</b>`
      },
      series: [{
        type: 'treemap',
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        label: {
          show: true,
          formatter: p => `${p.name}\n${DataEngine.formatNumber(p.value, metricMeta, true)}`,
          fontSize: 12,
          fontWeight: 600
        },
        itemStyle: { borderColor: t.isDark ? '#111827' : '#ffffff', borderWidth: 2, borderRadius: 6 },
        data: positiveGroups.slice(0, 18).map(g => ({ name: g.key, value: Number(g.value.toFixed(2)) }))
      }]
    };
    return mountChart(containerId, option);
  }

  /**
   * 4. Distribution Histogram + Smooth KDE Curve + Mean/Median Pill Badges
   */
  function renderDistributionChart(containerId, numStat, colMeta) {
    const t = getThemeTokens();
    const bins = numStat.bins || [];
    const labels = bins.map(b => `${DataEngine.formatNumber(b.from, colMeta, true)}–${DataEngine.formatNumber(b.to, colMeta, true)}`);
    const counts = bins.map(b => b.count);
    const kde = numStat.kdeValues || [];

    const findBinIdx = val => {
      if (!bins.length || val === null) return 0;
      const idx = bins.findIndex(b => val >= b.from && val <= b.to);
      return idx >= 0 ? idx : bins.length - 1;
    };

    const meanIdx = findBinIdx(numStat.mean);
    const medianIdx = findBinIdx(numStat.median);

    const option = {
      animationDuration: 450,
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: params => {
          const bar = params[0];
          const pct = numStat.count > 0 ? ((bar.value / numStat.count) * 100).toFixed(1) : 0;
          return `Khoảng: <strong>${bar.name}</strong><br/>Tần suất: <b>${bar.value}</b> (${pct}%)`;
        }
      },
      legend: { bottom: 0, textStyle: { color: t.muted, fontSize: 11 } },
      grid: { left: 16, right: 20, top: 46, bottom: 44, containLabel: true },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: t.axisLine } },
        axisLabel: { color: t.muted, fontSize: 10.5, rotate: 22 }
      },
      yAxis: {
        type: 'value',
        name: 'Tần suất',
        nameGap: 16,
        nameTextStyle: { color: t.muted, fontSize: 11, align: 'right' },
        splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
        axisLabel: { color: t.muted, fontSize: 11 }
      },
      series: [
        {
          name: 'Histogram (Tần suất)',
          type: 'bar',
          barCategoryGap: '8%',
          data: counts,
          itemStyle: { color: t.primary, borderRadius: [4, 4, 0, 0], opacity: 0.72 },
          markLine: {
            symbol: 'none',
            silent: true,
            data: [
              {
                xAxis: meanIdx,
                lineStyle: { color: t.rose, type: 'dashed', width: 2 },
                label: {
                  color: t.rose,
                  backgroundColor: t.tooltipBg,
                  borderColor: t.rose,
                  borderWidth: 1,
                  borderRadius: 4,
                  padding: [3, 6],
                  fontSize: 11,
                  fontWeight: 600,
                  position: 'end',
                  formatter: `Mean: ${DataEngine.formatNumber(numStat.mean, colMeta, true)}`
                }
              },
              {
                xAxis: medianIdx,
                lineStyle: { color: t.emerald, type: 'solid', width: 2 },
                label: {
                  color: t.emerald,
                  backgroundColor: t.tooltipBg,
                  borderColor: t.emerald,
                  borderWidth: 1,
                  borderRadius: 4,
                  padding: [3, 6],
                  fontSize: 11,
                  fontWeight: 600,
                  position: 'insideMiddleTop',
                  distance: 6,
                  formatter: `Median: ${DataEngine.formatNumber(numStat.median, colMeta, true)}`
                }
              }
            ]
          }
        },
        {
          name: 'Đường mật độ (KDE)',
          type: 'line',
          smooth: 0.45,
          symbol: 'none',
          lineStyle: { color: t.violet, width: 2.5 },
          itemStyle: { color: t.violet },
          data: kde
        }
      ]
    };

    return mountChart(containerId, option);
  }

  /**
   * 5. Correlation Matrix Heatmap
   */
  function renderCorrelationHeatmap(containerId, corrCols, corrMatrix) {
    const t = getThemeTokens();
    const heatData = [];
    for (let i = 0; i < corrCols.length; i++) {
      for (let j = 0; j < corrCols.length; j++) {
        heatData.push([j, i, Number((corrMatrix[i][j] || 0).toFixed(2))]);
      }
    }

    const option = {
      animationDuration: 400,
      tooltip: {
        ...baseTooltip(t),
        position: 'top',
        formatter: p => {
          const xName = corrCols[p.value[0]];
          const yName = corrCols[p.value[1]];
          return `<strong>${yName}</strong> × <strong>${xName}</strong><br/>Hệ số Pearson r = <b>${p.value[2]}</b>`;
        }
      },
      grid: { left: 10, right: 20, top: 10, bottom: 54, containLabel: true },
      xAxis: {
        type: 'category',
        data: corrCols,
        axisLabel: { color: t.muted, fontSize: 10.5, rotate: 28, width: 100, overflow: 'truncate' },
        splitArea: { show: true }
      },
      yAxis: {
        type: 'category',
        data: corrCols,
        axisLabel: { color: t.muted, fontSize: 10.5, width: 115, overflow: 'truncate' },
        splitArea: { show: true }
      },
      visualMap: {
        min: -1,
        max: 1,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        itemWidth: 14,
        itemHeight: 160,
        textStyle: { color: t.muted, fontSize: 11 },
        inRange: {
          color: ['#e11d48', '#fda4af', t.isDark ? '#1e293b' : '#f8fafc', '#93c5fd', '#1d4ed8']
        }
      },
      series: [{
        type: 'heatmap',
        data: heatData,
        label: { show: corrCols.length <= 9, fontSize: 11, color: t.text },
        emphasis: { itemStyle: { shadowBlur: 8, shadowColor: 'rgba(0,0,0,0.25)' } }
      }]
    };

    return mountChart(containerId, option);
  }

  /**
   * 6. Scatter Plot with Linear Regression Trendline
   */
  function renderScatterWithTrend(containerId, rows, colX, colY, metaX, metaY, seriesCol = null) {
    const t = getThemeTokens();
    const rel = StatsEngine.computePairRelation(rows, colX, colY);

    let minX = Infinity, maxX = -Infinity;
    const seriesMap = new Map();

    for (const r of rows) {
      const x = r[colX];
      const y = r[colY];
      if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;

      const sKey = seriesCol ? String(r[seriesCol] ?? '(Trống)') : 'Bản ghi';
      if (!seriesMap.has(sKey)) seriesMap.set(sKey, []);
      seriesMap.get(sKey).push([x, y, r.__rowIndex]);
    }

    const scatterSeries = Array.from(seriesMap.entries()).slice(0, 10).map(([name, pts], i) => ({
      name,
      type: 'scatter',
      symbolSize: 8,
      itemStyle: { color: PALETTE[i % PALETTE.length], opacity: 0.72 },
      data: pts
    }));

    if (Number.isFinite(minX) && Number.isFinite(maxX) && maxX > minX) {
      scatterSeries.push({
        name: `Hồi quy OLS (r = ${rel.r.toFixed(2)})`,
        type: 'line',
        symbol: 'none',
        lineStyle: { color: t.rose, width: 2, type: 'dashed' },
        data: [
          [minX, rel.slope * minX + rel.intercept],
          [maxX, rel.slope * maxX + rel.intercept]
        ]
      });
    }

    const option = {
      animationDuration: 450,
      tooltip: {
        ...baseTooltip(t),
        trigger: 'item',
        formatter: p => {
          if (p.seriesType === 'line') return `${p.seriesName}<br/>R² = ${(rel.r2 * 100).toFixed(1)}%`;
          return `<strong>${p.seriesName}</strong> (Dòng #${p.value[2]})<br/>${colX}: <b>${DataEngine.formatNumber(p.value[0], metaX, false)}</b><br/>${colY}: <b>${DataEngine.formatNumber(p.value[1], metaY, false)}</b>`;
        }
      },
      legend: { show: seriesCol !== null || scatterSeries.length > 1, bottom: 0, type: 'scroll', textStyle: { color: t.muted, fontSize: 11 } },
      grid: { left: 16, right: 24, top: 36, bottom: 44, containLabel: true },
      xAxis: {
        type: 'value',
        name: colX,
        nameLocation: 'middle',
        nameGap: 26,
        nameTextStyle: { color: t.muted, fontSize: 11.5 },
        splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
        axisLabel: { color: t.muted, fontSize: 11, formatter: v => DataEngine.formatNumber(v, metaX, true) }
      },
      yAxis: {
        type: 'value',
        name: colY,
        nameTextStyle: { color: t.muted, fontSize: 11.5 },
        splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
        axisLabel: { color: t.muted, fontSize: 11, formatter: v => DataEngine.formatNumber(v, metaY, true) }
      },
      series: scatterSeries
    };

    return mountChart(containerId, option);
  }

  /**
   * 7. Grouped Boxplot
   */
  function renderBoxplotChart(containerId, rows, dimCol, metricCol, metricMeta, limit = 10) {
    const t = getThemeTokens();
    const groups = StatsEngine.groupByAggregate(rows, dimCol, metricCol, 'median').slice(0, limit);
    const categories = groups.map(g => g.key);
    const boxData = [];
    const unitLabel = metricMeta?.unitLabel ? `(${metricMeta.unitLabel})` : '';

    for (const g of groups) {
      const s = [...g.rawValues].sort((a, b) => a - b);
      boxData.push([
        s[0],
        StatsEngine.quantile(s, 0.25),
        StatsEngine.quantile(s, 0.5),
        StatsEngine.quantile(s, 0.75),
        s[s.length - 1]
      ]);
    }

    const option = {
      animationDuration: 450,
      tooltip: {
        ...baseTooltip(t),
        trigger: 'item',
        formatter: p => {
          const v = p.value;
          return `<strong>${p.name}</strong><br/>Max: <b>${DataEngine.formatNumber(v[5], metricMeta, false)}</b><br/>Q3: <b>${DataEngine.formatNumber(v[4], metricMeta, false)}</b><br/>Trung vị: <b>${DataEngine.formatNumber(v[3], metricMeta, false)}</b><br/>Q1: <b>${DataEngine.formatNumber(v[2], metricMeta, false)}</b><br/>Min: <b>${DataEngine.formatNumber(v[1], metricMeta, false)}</b>`;
        }
      },
      grid: { left: 16, right: 20, top: 28, bottom: 38, containLabel: true },
      xAxis: {
        type: 'category',
        data: categories,
        axisLine: { lineStyle: { color: t.axisLine } },
        axisLabel: { color: t.muted, fontSize: 11, rotate: categories.length > 5 ? 18 : 0, width: 110, overflow: 'truncate' }
      },
      yAxis: {
        type: 'value',
        name: unitLabel,
        nameTextStyle: { color: t.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
        axisLabel: { color: t.muted, fontSize: 11, formatter: v => DataEngine.formatNumber(v, metricMeta, true) }
      },
      series: [{
        name: metricCol,
        type: 'boxplot',
        data: boxData,
        itemStyle: {
          color: t.isDark ? 'rgba(59,130,246,0.28)' : 'rgba(37,99,235,0.16)',
          borderColor: t.primary,
          borderWidth: 2
        }
      }]
    };

    return mountChart(containerId, option);
  }

  /**
   * 8. Custom Studio Chart Renderer (9 types including Pareto 80/20)
   */
  function renderStudioChart(containerId, schema, rows, config) {
    const { chartType, xCol, yCol, agg, seriesCol, topN } = config;
    const t = getThemeTokens();
    const metaX = schema.columns.find(c => c.name === xCol);
    const metaY = schema.columns.find(c => c.name === yCol);
    const limit = Number(topN) || 0;

    if (chartType === 'scatter') {
      return renderScatterWithTrend(containerId, rows, xCol, yCol, metaX, metaY, seriesCol || null);
    }

    if (chartType === 'boxplot') {
      return renderBoxplotChart(containerId, rows, xCol, yCol, metaY, limit || 12);
    }

    if (chartType === 'pareto') {
      const groups = StatsEngine.groupByAggregate(rows, xCol, yCol, agg);
      return renderParetoChart(containerId, groups, yCol, metaY, limit || 12);
    }

    if (!seriesCol) {
      let groups;
      if (metaX && metaX.type === 'date') {
        const ts = StatsEngine.timeSeriesAggregate(rows, xCol, yCol, agg, 'month');
        groups = ts.series.map(s => ({ key: s.period, value: s.value, count: s.count, sharePct: 0, cumPct: 0 }));
      } else {
        groups = StatsEngine.groupByAggregate(rows, xCol, yCol, agg);
        if (limit > 0) groups = groups.slice(0, limit);
      }

      if (chartType === 'hbar') {
        return renderRankedBarChart(containerId, groups, yCol, metaY, limit || groups.length);
      }
      if (chartType === 'donut') {
        // Respect <= 4 slice rule unless user explicitly picks Donut (still cap to 4 + Khác if > 4!)
        const pos = groups.filter(g => g.value > 0);
        let finalGroups = pos;
        if (pos.length > 4) {
          const top3 = pos.slice(0, 3);
          const restVal = pos.slice(3).reduce((s, g) => s + g.value, 0);
          finalGroups = [...top3, { key: `Khác (${pos.length - 3} nhóm)`, value: restVal, count: 0, sharePct: 0 }];
        }
        return renderCompositionChart(containerId, finalGroups, yCol, metaY);
      }
      if (chartType === 'treemap') {
        const option = {
          color: PALETTE,
          tooltip: {
            ...baseTooltip(t),
            formatter: p => `<strong>${p.name}</strong><br/>${yCol}: <b>${DataEngine.formatNumber(p.value, metaY, false)}</b>`
          },
          series: [{
            type: 'treemap',
            roam: false,
            breadcrumb: { show: false },
            label: { show: true, formatter: p => `${p.name}\n${DataEngine.formatNumber(p.value, metaY, true)}` },
            data: groups.filter(g => g.value > 0).map(g => ({ name: g.key, value: Number(g.value.toFixed(2)) }))
          }]
        };
        return mountChart(containerId, option);
      }

      const isLine = chartType === 'line' || chartType === 'area';
      const unitLabel = metaY?.unitLabel ? `(${metaY.unitLabel})` : '';
      const option = {
        animationDuration: 400,
        tooltip: {
          ...baseTooltip(t),
          trigger: 'axis',
          valueFormatter: v => DataEngine.formatNumber(v, metaY, false)
        },
        grid: { left: 16, right: 24, top: 28, bottom: 38, containLabel: true },
        xAxis: {
          type: 'category',
          data: groups.map(g => g.key),
          axisLine: { lineStyle: { color: t.axisLine } },
          axisLabel: { color: t.muted, fontSize: 11, rotate: groups.length > 7 ? 24 : 0, width: 110, overflow: 'truncate' }
        },
        yAxis: {
          type: 'value',
          name: unitLabel,
          nameTextStyle: { color: t.muted, fontSize: 11 },
          splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
          axisLabel: { color: t.muted, fontSize: 11, formatter: v => DataEngine.formatNumber(v, metaY, true) }
        },
        series: [{
          name: yCol,
          type: isLine ? 'line' : 'bar',
          smooth: isLine ? 0.3 : false,
          barMaxWidth: 38,
          itemStyle: { color: t.primary, borderRadius: isLine ? 0 : [6, 6, 0, 0] },
          areaStyle: chartType === 'area' ? { opacity: 0.2 } : undefined,
          label: {
            show: groups.length <= 12,
            position: 'top',
            fontSize: 10.5,
            color: t.text,
            formatter: p => DataEngine.formatNumber(p.value, metaY, true)
          },
          data: groups.map(g => Number(g.value.toFixed(2)))
        }]
      };
      return mountChart(containerId, option);
    }

    // Multi-series (grouped/stacked bar or multi-line)
    const isDateX = metaX && metaX.type === 'date';
    const xKeysSet = new Set();
    const sKeysCount = new Map();

    const getXVal = r => {
      if (isDateX) {
        const d = r[`__date_${xCol}`];
        return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : null;
      }
      return r[xCol] !== null && r[xCol] !== undefined ? String(r[xCol]) : '(Trống)';
    };

    const bucket = new Map();
    for (const r of rows) {
      const xv = getXVal(r);
      if (xv === null) continue;
      const sv = r[seriesCol] !== null && r[seriesCol] !== undefined ? String(r[seriesCol]) : '(Trống)';
      xKeysSet.add(xv);
      sKeysCount.set(sv, (sKeysCount.get(sv) || 0) + 1);
      const bk = `${xv}\u0001${sv}`;
      if (!bucket.has(bk)) bucket.set(bk, []);
      if (agg === 'count') bucket.get(bk).push(1);
      else if (typeof r[yCol] === 'number' && Number.isFinite(r[yCol])) bucket.get(bk).push(r[yCol]);
    }

    let xKeys = Array.from(xKeysSet);
    if (isDateX) xKeys.sort();
    else if (limit > 0) xKeys = xKeys.slice(0, limit);

    const sKeys = Array.from(sKeysCount.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(e => e[0]);

    const aggArr = arr => {
      if (!arr || !arr.length) return 0;
      if (agg === 'count') return arr.length;
      if (agg === 'sum') return arr.reduce((a, b) => a + b, 0);
      if (agg === 'mean') return arr.reduce((a, b) => a + b, 0) / arr.length;
      if (agg === 'max') return Math.max(...arr);
      if (agg === 'min') return Math.min(...arr);
      const s = [...arr].sort((a, b) => a - b);
      return StatsEngine.quantile(s, 0.5);
    };

    const isLine = chartType === 'line' || chartType === 'area';
    const series = sKeys.map((sk, idx) => ({
      name: sk,
      type: isLine ? 'line' : 'bar',
      smooth: isLine ? 0.3 : false,
      stack: chartType === 'hbar' ? 'total' : undefined,
      areaStyle: chartType === 'area' ? { opacity: 0.16 } : undefined,
      itemStyle: { color: PALETTE[idx % PALETTE.length] },
      data: xKeys.map(xk => Number(aggArr(bucket.get(`${xk}\u0001${sk}`)).toFixed(2)))
    }));

    const isHorizontal = chartType === 'hbar';
    const option = {
      animationDuration: 400,
      color: PALETTE,
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        valueFormatter: v => DataEngine.formatNumber(v, metaY, false)
      },
      legend: { bottom: 0, type: 'scroll', textStyle: { color: t.muted, fontSize: 11.5 } },
      grid: { left: 16, right: 24, top: 20, bottom: 44, containLabel: true },
      xAxis: isHorizontal
        ? { type: 'value', splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } }, axisLabel: { color: t.muted, fontSize: 11, formatter: v => DataEngine.formatNumber(v, metaY, true) } }
        : { type: 'category', data: xKeys, axisLabel: { color: t.muted, fontSize: 11, rotate: xKeys.length > 7 ? 24 : 0 } },
      yAxis: isHorizontal
        ? { type: 'category', data: xKeys, axisLabel: { color: t.text, fontSize: 11 } }
        : { type: 'value', splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } }, axisLabel: { color: t.muted, fontSize: 11, formatter: v => DataEngine.formatNumber(v, metaY, true) } },
      series
    };

    return mountChart(containerId, option);
  }

  window.addEventListener('resize', () => {
    clearTimeout(window.__chartResizeTimer);
    window.__chartResizeTimer = setTimeout(resizeAll, 120);
  });

  return {
    renderTrendChart,
    renderGrowthChart,
    renderRankedBarChart,
    renderParetoChart,
    renderCompositionChart,
    renderDistributionChart,
    renderCorrelationHeatmap,
    renderScatterWithTrend,
    renderBoxplotChart,
    renderStudioChart,
    getExportSpec,
    resizeAll,
    disposeAll,
    downloadChartPng
  };
})();
