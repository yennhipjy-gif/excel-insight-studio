/* ==========================================================================
   insightEngine.js — Automated Data Storytelling (BLUF + SCR), Root-Cause
                      Driver Attribution, MoM/YoY, Seasonality & Exact Pareto
   ========================================================================== */

window.InsightEngine = (function () {
  function fmt(val, colMeta, compact = true) {
    return DataEngine.formatNumber(val, colMeta, compact);
  }

  function getColMeta(schema, name) {
    return schema.columns.find(c => c.name === name) || null;
  }

  function generateReport(schema, rows, profile, opts) {
    const primaryMetric = opts.primaryMetric;
    const primaryDim = opts.primaryDim;
    const primaryDate = opts.primaryDate;
    const aggMethod = opts.aggMethod || 'sum';
    const requestedGranularity = opts.granularity || 'auto';

    const insights = [];
    const metricMeta = getColMeta(schema, primaryMetric);
    const metricStats = primaryMetric ? profile.numericStats[primaryMetric] : null;

    // 1. TIME-SERIES TREND, MoM / YoY & SEASONALITY
    let tsResult = null;
    let driverResult = null;

    if (primaryDate && primaryMetric) {
      const dateInfo = profile.dateStats[primaryDate];
      const gran = requestedGranularity === 'auto' ? (dateInfo?.granularity || 'month') : requestedGranularity;
      tsResult = StatsEngine.timeSeriesAggregate(rows, primaryDate, primaryMetric, aggMethod, gran);
      driverResult = StatsEngine.analyzeDrivers(rows, schema, primaryDate, primaryMetric, aggMethod);

      if (tsResult.series.length >= 2 && tsResult.trendPct !== null) {
        const pct = tsResult.trendPct;
        const absPct = Math.abs(pct);
        const dirWord = pct >= 0 ? 'tăng trưởng' : 'suy giảm';
        const sev = pct >= 8 ? 'positive' : pct <= -8 ? 'high' : 'info';

        const popLabel = gran === 'month' ? 'MoM' : gran === 'quarter' ? 'QoQ' : gran === 'year' ? 'YoY' : 'kỳ gần nhất';
        const popPart = tsResult.latestPopPct !== null
          ? ` Biến động ${popLabel} (${tsResult.latestPeriod} so với ${tsResult.prevPeriod}): ${tsResult.latestPopPct >= 0 ? '+' : ''}${tsResult.latestPopPct.toFixed(1)}%.`
          : '';
        const yoyPart = tsResult.latestYoy
          ? ` So với cùng kỳ năm trước (YoY ${tsResult.latestYoy.period} vs ${tsResult.latestYoy.prevYearPeriod}): ${tsResult.latestYoy.yoyPct >= 0 ? '+' : ''}${tsResult.latestYoy.yoyPct.toFixed(1)}%.`
          : '';

        insights.push({
          id: 'trend-main',
          category: 'trend',
          categoryLabel: 'Xu hướng & MoM/YoY',
          severity: sev,
          title: `${primaryMetric} ${dirWord} ${absPct.toFixed(1)}% qua ${tsResult.series.length} kỳ (${tsResult.series[0].period} → ${tsResult.series[tsResult.series.length - 1].period})`,
          detail: `Đỉnh cao nhất đạt ${fmt(tsResult.peak.value, metricMeta)} tại ${tsResult.peak.period}, đáy thấp nhất là ${fmt(tsResult.trough.value, metricMeta)} tại ${tsResult.trough.period}.${popPart}${yoyPart}`,
          action: pct >= 0
            ? `Duy trì đà tăng trưởng và chuẩn bị năng lực/tồn kho dựa trên tốc độ ${popLabel} hiện tại, đặc biệt theo dõi mốc đỉnh ${tsResult.peak.period}.`
            : `Khẩn trương rà soát các phân khúc suy giảm kể từ sau đỉnh ${tsResult.peak.period} và đặt mục tiêu phục hồi từng kỳ.`
        });
      }

      // Seasonality insight
      if (tsResult.seasonality) {
        const s = tsResult.seasonality;
        insights.push({
          id: 'seasonality-main',
          category: 'trend',
          categoryLabel: 'Tính mùa vụ',
          severity: 'info',
          title: `Phát hiện tính mùa vụ rõ rệt: ${s.peakQuarter} cao hơn bình quân +${s.liftPct.toFixed(1)}%`,
          detail: `Bình quân mỗi kỳ trong ${s.peakQuarter} đạt ${fmt(s.peakAvg, metricMeta)}, vượt xa quý thấp điểm nhất (${s.lowQuarter}: ${fmt(s.lowAvg, metricMeta)}).`,
          action: `Phân bổ ngân sách, nhân lực và kế hoạch chiến dịch tập trung trước thềm ${s.peakQuarter}, đồng thời có chương trình kích cầu cho ${s.lowQuarter}.`
        });
      }

      // 2. ROOT-CAUSE DRIVER ATTRIBUTION ("TẠI SAO BIẾN ĐỘNG?")
      if (driverResult && driverResult.topBreakdown) {
        const tb = driverResult.topBreakdown;
        const p = tb.primaryDriver;
        const c = tb.counterDriver;
        const dirWord = driverResult.totalDelta >= 0 ? 'tăng' : 'giảm';
        const contribAbs = Math.min(100, Math.abs(p.contribPct));
        const deltaSign = p.delta >= 0 ? '+' : '';
        const counterText = c && Math.abs(c.delta) > Math.abs(driverResult.totalDelta) * 0.08
          ? ` Ở chiều ngược lại, nhóm "${c.key}" biến động ${c.delta >= 0 ? '+' : ''}${fmt(c.delta, metricMeta)} làm hãm bớt đà ${dirWord}.`
          : '';

        // Add secondary dimension confirmation if available
        const secB = driverResult.allBreakdowns[1];
        const secText = secB
          ? ` Xét thêm theo "${secB.dimName}", động lực mạnh nhất là "${secB.primaryDriver.key}" (${secB.primaryDriver.delta >= 0 ? '+' : ''}${fmt(secB.primaryDriver.delta, metricMeta)}).`
          : '';

        insights.push({
          id: 'driver-root-cause',
          category: 'driver',
          categoryLabel: 'Nguyên nhân biến động',
          severity: driverResult.totalDelta >= 0 ? 'positive' : 'high',
          title: `Tại sao ${primaryMetric} ${dirWord} ${Math.abs(driverResult.totalPctChange).toFixed(1)}%? Nhóm "${p.key}" (${tb.dimName}) quyết định ${contribAbs.toFixed(0)}% mức biến động`,
          detail: `So sánh nửa sau (${driverResult.periodBRange}) với nửa đầu (${driverResult.periodARange}), tổng mức thay đổi là ${driverResult.totalDelta >= 0 ? '+' : ''}${fmt(driverResult.totalDelta, metricMeta)}. Riêng "${p.key}" đóng góp ${deltaSign}${fmt(p.delta, metricMeta)} (${p.pct !== null ? `${p.pct >= 0 ? '+' : ''}${p.pct.toFixed(1)}%` : 'mới phát sinh'}).${counterText}${secText}`,
          action: driverResult.totalDelta >= 0
            ? `Tập trung nhân rộng mô hình thành công của "${p.key}" (${tb.dimName}) sang các phân khúc có tốc độ tăng chậm hơn.`
            : `Ưu tiên xử lý điểm nghẽn trực tiếp tại "${p.key}" (${tb.dimName}) vì đây là nguyên nhân lớn nhất kéo giảm toàn hệ thống.`
        });
      }
    }

    // 3. EXACT PARETO 80/20 & SEGMENTATION INSIGHTS
    let mainGroup = null;
    let paretoSummary = null;
    if (primaryDim && primaryMetric) {
      mainGroup = StatsEngine.groupByAggregate(rows, primaryDim, primaryMetric, aggMethod);
      paretoSummary = StatsEngine.computeParetoSummary(mainGroup);

      if (mainGroup.length >= 2 && paretoSummary) {
        const top1 = mainGroup[0];
        const bottom1 = mainGroup[mainGroup.length - 1];
        const ratio = bottom1.value > 0 ? top1.value / bottom1.value : null;
        const isHighConcentration = paretoSummary.pctGroupsFor80 <= 45;

        insights.push({
          id: 'pareto-main',
          category: 'pareto',
          categoryLabel: 'Pareto 80/20',
          severity: isHighConcentration ? 'warn' : 'positive',
          title: `Quy luật Pareto: Chỉ ${paretoSummary.countFor80}/${paretoSummary.totalGroups} nhóm (${paretoSummary.pctGroupsFor80.toFixed(0)}%) theo ${primaryDim} tạo ra ${paretoSummary.actualShareAt80.toFixed(1)}% ${primaryMetric}`,
          detail: `Các nhóm cốt lõi gồm: ${paretoSummary.coreGroups.slice(0, 4).join(', ')}${paretoSummary.coreGroups.length > 4 ? '...' : ''}. Dẫn đầu tuyệt đối là "${top1.key}" (${top1.sharePct.toFixed(1)}%)${ratio ? `, cao gấp ${ratio.toFixed(1)} lần nhóm thấp nhất ("${bottom1.key}": ${fmt(bottom1.value, metricMeta)})` : ''}.`,
          action: isHighConcentration
            ? `Độ tập trung cao: xây dựng chính sách bảo vệ trọng điểm cho nhóm "${top1.key}" (tránh rủi ro phụ thuộc), đồng thời kiểm tra biên lợi nhuận để nâng nhóm đáy.`
            : `Phân bổ doanh số tương đối cân bằng; tiếp tục tối ưu hiệu suất tại "${top1.key}" và xem xét tái cấu trúc nhóm "${bottom1.key}".`
        });
      }
    }

    // Secondary dimensions check
    for (const col of schema.catCols) {
      if (col.name === primaryDim || !primaryMetric) continue;
      const catStat = profile.categoricalStats[col.name];
      if (!catStat || catStat.unique < 2 || catStat.unique > 25) continue;
      const grp = StatsEngine.groupByAggregate(rows, col.name, primaryMetric, aggMethod);
      if (grp.length >= 2 && grp[0].sharePct >= 38) {
        insights.push({
          id: `seg-${col.name}`,
          category: 'pareto',
          categoryLabel: 'Phân khúc nổi bật',
          severity: 'info',
          title: `Theo ${col.name}: "${grp[0].key}" chiếm ưu thế với ${grp[0].sharePct.toFixed(1)}% tỷ trọng`,
          detail: `Đạt ${fmt(grp[0].value, metricMeta)} trên ${grp[0].count} bản ghi, cao hơn vị trí thứ hai là "${grp[1].key}" (${grp[1].sharePct.toFixed(1)}%).`,
          action: `Đối chiếu cấu trúc đơn giá/chi phí giữa "${grp[0].key}" và "${grp[1].key}" để tìm dư địa tăng trưởng mới.`
        });
      }
    }

    // 4. CORRELATION INSIGHTS
    const strongCorrs = profile.corrPairs.filter(p => Math.abs(p.r) >= 0.6 && p.n >= 10).slice(0, 3);
    for (const pair of strongCorrs) {
      const isPos = pair.r > 0;
      const strength = Math.abs(pair.r) >= 0.85 ? 'rất mạnh' : 'mạnh';
      insights.push({
        id: `corr-${pair.colX}-${pair.colY}`,
        category: 'correlation',
        categoryLabel: 'Tương quan thống kê',
        severity: isPos ? 'positive' : 'warn',
        title: `Tương quan ${isPos ? 'thuận' : 'nghịch'} ${strength} giữa ${pair.colX} và ${pair.colY} (r = ${pair.r.toFixed(2)})`,
        detail: `Hệ số xác định R² = ${(pair.r2 * 100).toFixed(1)}%, nghĩa là biến động của "${pair.colX}" giải thích khoảng ${(pair.r2 * 100).toFixed(0)}% biến động của "${pair.colY}" (n = ${pair.n}).`,
        action: isPos
          ? `Sử dụng "${pair.colX}" làm chỉ số dẫn dắt (leading indicator) để dự báo và lập kế hoạch mục tiêu cho "${pair.colY}".`
          : `Cần thiết lập ngưỡng cân bằng tối ưu cho "${pair.colX}" để tránh kéo giảm hiệu quả của "${pair.colY}".`
      });
    }

    // 5. OUTLIERS & SKEWNESS
    const colsWithOutliers = Object.values(profile.numericStats)
      .filter(s => s.outliers.length > 0)
      .sort((a, b) => b.outliers.length - a.outliers.length)
      .slice(0, 3);

    for (const st of colsWithOutliers) {
      const meta = getColMeta(schema, st.name);
      const topOutlier = st.outliers[0];
      const multiple = st.median && st.median !== 0 ? Math.abs(topOutlier.value / st.median) : null;
      insights.push({
        id: `outlier-${st.name}`,
        category: 'anomaly',
        categoryLabel: 'Bất thường (Outlier)',
        severity: st.outlierPct >= 5 ? 'high' : 'warn',
        title: `Phát hiện ${st.outliers.length} giá trị ngoại lai (${st.outlierPct.toFixed(1)}%) ở cột ${st.name}`,
        detail: `Ngưỡng bình thường (1.5×IQR): [${fmt(st.lowerFence, meta, false)} – ${fmt(st.upperFence, meta, false)}]. Cực trị lớn nhất tại dòng #${topOutlier.rowIndex} đạt ${fmt(topOutlier.value, meta, false)}${multiple && multiple >= 1.5 ? ` (gấp ${multiple.toFixed(1)} lần trung vị)` : ''}.`,
        action: `Mở tab "Dữ liệu gốc" → bật "Chỉ hiện dòng có Outlier" để xác nhận đây là giao dịch đột biến thật hay lỗi nhập liệu.`
      });
    }

    if (metricStats && Math.abs(metricStats.skewness) >= 1.2) {
      const dir = metricStats.skewness > 0 ? 'lệch phải (đuôi dài về giá trị lớn)' : 'lệch trái';
      insights.push({
        id: 'skew-primary',
        category: 'anomaly',
        categoryLabel: 'Phân phối dữ liệu',
        severity: 'info',
        title: `Phân phối của ${primaryMetric} bị ${dir} (Skewness = ${metricStats.skewness.toFixed(2)})`,
        detail: `Trung bình (${fmt(metricStats.mean, metricMeta)}) chênh lệch rõ so với Trung vị (${fmt(metricStats.median, metricMeta)}) do một nhóm nhỏ bản ghi giá trị rất lớn kéo lệch bình quân.`,
        action: `Nên sử dụng Trung vị (${fmt(metricStats.median, metricMeta)}) làm mốc đánh giá điển hình thay vì chỉ nhìn Trung bình.`
      });
    }

    // 6. DATA QUALITY
    const missingCols = schema.columns.filter(c => {
      const st = profile.numericStats[c.name] || profile.categoricalStats[c.name] || profile.dateStats[c.name];
      return st && st.missing > 0;
    });

    if (missingCols.length > 0 || profile.duplicateRows > 0) {
      const missSummary = missingCols.slice(0, 4).map(c => {
        const st = profile.numericStats[c.name] || profile.categoricalStats[c.name] || profile.dateStats[c.name];
        return `${c.name} (${st.missing} ô, ${st.missingPct.toFixed(1)}%)`;
      }).join(', ');

      insights.push({
        id: 'data-quality',
        category: 'quality',
        categoryLabel: 'Chất lượng dữ liệu',
        severity: profile.healthScore < 85 ? 'high' : 'warn',
        title: `Điểm sức khỏe dữ liệu đạt ${profile.healthScore}/100 — Khuyến nghị làm sạch trên bản sao`,
        detail: `${missingCols.length > 0 ? `Có ${profile.missingCells} ô trống tại ${missingCols.length} cột: ${missSummary}. ` : ''}${profile.duplicateRows > 0 ? `Phát hiện ${profile.duplicateRows} dòng trùng lặp hoàn toàn.` : 'Không có dòng trùng lặp.'}`,
        action: `Mở tab "Dữ liệu gốc" → sử dụng công cụ "Làm sạch không phá hủy (Clean Copy)" để xử lý ô trống & dòng trùng mà vẫn giữ nguyên dữ liệu gốc.`
      });
    } else {
      insights.push({
        id: 'data-quality-clean',
        category: 'quality',
        categoryLabel: 'Chất lượng dữ liệu',
        severity: 'positive',
        title: `Dữ liệu sạch hoàn hảo (Điểm sức khỏe ${profile.healthScore}/100)`,
        detail: `Toàn bộ ${profile.rowCount.toLocaleString('vi-VN')} dòng × ${profile.colCount} cột đạt 100% độ đầy đủ và không có bản ghi trùng lặp.`,
        action: `Dữ liệu đạt chuẩn tin cậy để trích xuất báo cáo quản trị và chia sẻ Dashboard HTML.`
      });
    }

    // 7. BLUF EXECUTIVE SUMMARY (What + Why + Action)
    const keyFindingParts = [];
    if (primaryMetric && metricStats) {
      keyFindingParts.push(`Tổng ${primaryMetric} đạt ${fmt(metricStats.sum, metricMeta)} (TB ${fmt(metricStats.mean, metricMeta)} / Trung vị ${fmt(metricStats.median, metricMeta)} trên ${profile.rowCount.toLocaleString('vi-VN')} dòng).`);
    } else {
      keyFindingParts.push(`Tập dữ liệu gồm ${profile.rowCount.toLocaleString('vi-VN')} dòng × ${profile.colCount} cột (sức khỏe ${profile.healthScore}/100).`);
    }
    if (tsResult && tsResult.trendPct !== null) {
      keyFindingParts.push(`Xu hướng chung ${tsResult.trendPct >= 0 ? 'tăng' : 'giảm'} ${Math.abs(tsResult.trendPct).toFixed(1)}%${tsResult.latestYoy ? ` (YoY ${tsResult.latestYoy.yoyPct >= 0 ? '+' : ''}${tsResult.latestYoy.yoyPct.toFixed(1)}%)` : ''}.`);
    }

    const impactParts = [];
    if (driverResult && driverResult.topBreakdown) {
      const tb = driverResult.topBreakdown;
      impactParts.push(`Nguyên nhân chính: "${tb.primaryDriver.key}" (${tb.dimName}) đóng góp ${Math.min(100, Math.abs(tb.primaryDriver.contribPct)).toFixed(0)}% mức biến động.`);
    }
    if (paretoSummary) {
      impactParts.push(`${paretoSummary.countFor80}/${paretoSummary.totalGroups} nhóm theo ${primaryDim} tạo ra ${paretoSummary.actualShareAt80.toFixed(0)}% tổng giá trị.`);
    }
    if (!impactParts.length && strongCorrs.length > 0) {
      impactParts.push(`"${strongCorrs[0].colX}" tương quan mạnh với "${strongCorrs[0].colY}" (r = ${strongCorrs[0].r.toFixed(2)}).`);
    }
    if (!impactParts.length) {
      impactParts.push(`Phân bổ dữ liệu ổn định, ghi nhận ${profile.outlierRowSet.size} bản ghi ngoại lai cần rà soát.`);
    }

    const nextSteps = [];
    if (driverResult && driverResult.topBreakdown) {
      const tb = driverResult.topBreakdown;
      nextSteps.push(driverResult.totalDelta >= 0
        ? `Nhân rộng yếu tố tăng trưởng từ "${tb.primaryDriver.key}" (${tb.dimName}).`
        : `Tập trung khắc phục suy giảm tại "${tb.primaryDriver.key}" (${tb.dimName}).`);
    } else if (mainGroup && mainGroup.length >= 2) {
      nextSteps.push(`Bảo vệ phân khúc cốt lõi "${mainGroup[0].key}" và tối ưu nhóm đáy "${mainGroup[mainGroup.length - 1].key}".`);
    }
    if (profile.missingCells > 0 || profile.duplicateRows > 0) {
      nextSteps.push(`Chạy "Làm sạch không phá hủy" ở tab Dữ liệu gốc để xử lý ${profile.missingCells} ô trống / ${profile.duplicateRows} dòng trùng.`);
    } else if (profile.outlierRowSet.size > 0) {
      nextSteps.push(`Rà soát ${profile.outlierRowSet.size} dòng ngoại lai trước khi chốt báo cáo.`);
    }

    const bluf = {
      keyFinding: keyFindingParts.join(' '),
      impact: impactParts.join(' '),
      nextSteps: nextSteps.join(' ') || 'Sử dụng Xưởng biểu đồ để phân tích sâu thêm hoặc xuất Dashboard HTML độc lập.'
    };

    // 8. SCR STORYTELLING FRAMEWORK
    const situation = [
      `Phạm vi dữ liệu: ${profile.rowCount.toLocaleString('vi-VN')} bản ghi, ${profile.colCount} cột (${schema.numericCols.length} số, ${schema.catCols.length} phân loại, ${schema.dateCols.length} ngày tháng).`,
      primaryDate && profile.dateStats[primaryDate]?.minDate
        ? `Khung thời gian: ${profile.dateStats[primaryDate].minDate} → ${profile.dateStats[primaryDate].maxDate} (${profile.dateStats[primaryDate].spanDays} ngày).`
        : `Dữ liệu cắt ngang không có trục thời gian chính.`,
      primaryMetric && metricStats
        ? `Chỉ số trọng tâm "${primaryMetric}": Tổng = ${fmt(metricStats.sum, metricMeta)}, TB = ${fmt(metricStats.mean, metricMeta)}, Trung vị = ${fmt(metricStats.median, metricMeta)}.`
        : `Độ đầy đủ dữ liệu đạt ${profile.completenessPct.toFixed(1)}%.`
    ];

    const complication = insights
      .filter(i => i.category === 'driver' || i.severity === 'high' || i.severity === 'warn' || i.category === 'trend')
      .slice(0, 4)
      .map(i => i.title);
    if (!complication.length) {
      complication.push('Các chỉ số vận hành ổn định, chưa ghi nhận điểm nghẽn nghiêm trọng.');
    }

    const resolution = insights.slice(0, 4).map(i => i.action);

    return {
      bluf,
      scr: { situation, complication, resolution },
      insights,
      tsResult,
      driverResult,
      mainGroup,
      paretoSummary
    };
  }

  function buildAiSummaryPayload(fileName, sheetName, schema, profile, report, primaryMetric, primaryDim) {
    const numSummary = Object.values(profile.numericStats).slice(0, 10).map(s => ({
      column: s.name,
      sum: Number(s.sum?.toFixed(2)),
      mean: Number(s.mean?.toFixed(2)),
      median: Number(s.median?.toFixed(2)),
      min: s.min,
      max: s.max,
      outliers: s.outliers.length,
      missingPct: Number(s.missingPct.toFixed(1))
    }));

    const topSegments = report.mainGroup ? report.mainGroup.slice(0, 8).map(g => ({
      segment: g.key,
      value: Number(g.value.toFixed(2)),
      sharePct: Number(g.sharePct.toFixed(1)),
      cumPct: Number(g.cumPct.toFixed(1)),
      count: g.count
    })) : [];

    const topCorrs = profile.corrPairs.slice(0, 5).map(p => ({
      pair: `${p.colX} vs ${p.colY}`,
      r: Number(p.r.toFixed(3))
    }));

    return JSON.stringify({
      file: fileName,
      sheet: sheetName,
      rows: profile.rowCount,
      columns: profile.colCount,
      healthScore: profile.healthScore,
      primaryMetric,
      primaryDim,
      numericSummary: numSummary,
      topSegments,
      pareto80: report.paretoSummary,
      rootCauseDriver: report.driverResult ? {
        totalPctChange: Number(report.driverResult.totalPctChange.toFixed(1)),
        topDimension: report.driverResult.topBreakdown.dimName,
        primaryDriver: report.driverResult.topBreakdown.primaryDriver
      } : null,
      topCorrelations: topCorrs,
      trend: report.tsResult ? {
        trendPct: report.tsResult.trendPct !== null ? Number(report.tsResult.trendPct.toFixed(1)) : null,
        latestPopPct: report.tsResult.latestPopPct !== null ? Number(report.tsResult.latestPopPct.toFixed(1)) : null,
        latestYoy: report.tsResult.latestYoy,
        seasonality: report.tsResult.seasonality,
        peak: report.tsResult.peak,
        trough: report.tsResult.trough
      } : null,
      automatedInsights: report.insights.map(i => i.title)
    }, null, 2);
  }

  async function askGemini(apiKey, model, payloadJson, userQuestion) {
    const prompt = userQuestion
      ? `Bạn là Chuyên viên Phân tích Dữ liệu Cấp cao (Senior Data Analyst & BI Developer). Dưới đây là bản tóm tắt thống kê của một file Excel:\n\n${payloadJson}\n\nHãy trả lời câu hỏi sau bằng tiếng Việt súc tích, trả lời rõ "TẠI SAO biến động" bằng số liệu cụ thể và đề xuất hành động thiết thực:\n"${userQuestion}"`
      : `Bạn là Chuyên viên Phân tích Dữ liệu Cấp cao (Senior Data Analyst & BI Developer). Dựa trên bản tóm tắt thống kê dưới đây của file Excel:\n\n${payloadJson}\n\nHãy viết một bản phân tích chuyên sâu bằng tiếng Việt gồm 3 phần ngắn gọn:\n1. Tóm tắt 3–5 Key Findings cốt lõi (giải thích rõ TẠI SAO biến động)\n2. 3 rủi ro hoặc cơ hội tiềm ẩn cần đặc biệt chú ý\n3. 3 khuyến nghị hành động ưu tiên có thể thực thi ngay.`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 1200 }
      })
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Lỗi gọi Gemini API (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text).join('\n');
    if (!text) throw new Error('Không nhận được phản hồi từ Gemini AI.');
    return text;
  }

  function exportMarkdownReport(fileName, sheetName, profile, report) {
    const lines = [
      `# Báo cáo Phân tích Dữ liệu: ${fileName}`,
      `> Sheet: **${sheetName}** | Quy mô: **${profile.rowCount} dòng × ${profile.colCount} cột** | Điểm sức khỏe dữ liệu: **${profile.healthScore}/100**`,
      '',
      '## 1. Tóm tắt điều hành (BLUF)',
      `- **Phát hiện chính:** ${report.bluf.keyFinding}`,
      `- **Nguyên nhân & Tác động:** ${report.bluf.impact}`,
      `- **Hành động ưu tiên:** ${report.bluf.nextSteps}`,
      '',
      '## 2. Kể chuyện dữ liệu (SCR Framework)',
      '### Bối cảnh (Situation)',
      ...report.scr.situation.map(s => `- ${s}`),
      '',
      '### Vấn đề & Nguyên nhân (Complication)',
      ...report.scr.complication.map(s => `- ${s}`),
      '',
      '### Khuyến nghị hành động (Resolution)',
      ...report.scr.resolution.map(s => `- ${s}`),
      '',
      '## 3. Chi tiết các Insight tự động',
      ...report.insights.flatMap((ins, idx) => [
        `### ${idx + 1}. [${ins.categoryLabel}] ${ins.title}`,
        `${ins.detail}`,
        `- **Đề xuất:** ${ins.action}`,
        ''
      ])
    ];
    return lines.join('\n');
  }

  return {
    generateReport,
    buildAiSummaryPayload,
    askGemini,
    exportMarkdownReport
  };
})();
