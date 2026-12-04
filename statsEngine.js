/* ==========================================================================
   statsEngine.js — Descriptive Statistics, KDE, Pareto 80/20, MoM/YoY,
                    Seasonality & Root-Cause Driver Attribution
   ========================================================================== */

window.StatsEngine = (function () {
  function quantile(sorted, q) {
    if (!sorted.length) return null;
    const pos = (sorted.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    if (sorted[base + 1] !== undefined) {
      return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
    }
    return sorted[base];
  }

  /**
   * Compute Gaussian Kernel Density Estimate (KDE) scaled to histogram frequency
   */
  function computeKDEForBins(vals, bins, std) {
    const n = vals.length;
    if (n < 3 || !bins.length || !std || std <= 0) {
      return bins.map(b => b.count);
    }
    const binWidth = bins[0].to - bins[0].from;
    if (binWidth <= 0) return bins.map(b => b.count);

    // Silverman's rule of thumb bandwidth
    const bandwidth = Math.max(binWidth * 0.6, 1.06 * std * Math.pow(n, -0.2));
    // Subsample if huge dataset for instant UI responsiveness
    const step = n > 600 ? Math.ceil(n / 600) : 1;
    const sample = step === 1 ? vals : vals.filter((_, idx) => idx % step === 0);
    const m = sample.length;
    const invSqrt2Pi = 1 / Math.sqrt(2 * Math.PI);

    return bins.map(b => {
      const center = (b.from + b.to) / 2;
      let sum = 0;
      for (let i = 0; i < m; i++) {
        const u = (center - sample[i]) / bandwidth;
        sum += Math.exp(-0.5 * u * u) * invSqrt2Pi;
      }
      const density = sum / (m * bandwidth);
      return Number((density * n * binWidth).toFixed(2));
    });
  }

  function computeNumericStats(rows, colName) {
    const vals = [];
    const entries = [];
    let missing = 0;

    for (let i = 0; i < rows.length; i++) {
      const v = rows[i][colName];
      if (typeof v === 'number' && Number.isFinite(v)) {
        vals.push(v);
        entries.push({ rowIndex: rows[i].__rowIndex, value: v, row: rows[i] });
      } else {
        missing++;
      }
    }

    const n = vals.length;
    if (n === 0) {
      return {
        name: colName, count: 0, missing, missingPct: 100,
        sum: 0, mean: null, median: null, std: null, variance: null,
        min: null, q1: null, q3: null, iqr: null, max: null,
        skewness: null, cv: null, lowerFence: null, upperFence: null,
        outliers: [], outlierPct: 0, bins: [], kdeValues: []
      };
    }

    const sorted = [...vals].sort((a, b) => a - b);
    const sum = vals.reduce((acc, v) => acc + v, 0);
    const mean = sum / n;
    const median = quantile(sorted, 0.5);
    const q1 = quantile(sorted, 0.25);
    const q3 = quantile(sorted, 0.75);
    const iqr = q3 - q1;
    const min = sorted[0];
    const max = sorted[n - 1];

    let sumSq = 0;
    let sumCube = 0;
    for (const v of vals) {
      const d = v - mean;
      sumSq += d * d;
      sumCube += d * d * d;
    }
    const variance = n > 1 ? sumSq / (n - 1) : 0;
    const std = Math.sqrt(variance);
    const skewness = std > 0 && n > 2 ? (sumCube / n) / Math.pow(std, 3) : 0;
    const cv = mean !== 0 ? (std / Math.abs(mean)) * 100 : null;

    const lowerFence = q1 - 1.5 * iqr;
    const upperFence = q3 + 1.5 * iqr;
    const outliers = iqr > 0
      ? entries.filter(e => e.value < lowerFence || e.value > upperFence)
          .sort((a, b) => Math.abs(b.value - median) - Math.abs(a.value - median))
      : [];

    const binCount = Math.min(18, Math.max(8, Math.ceil(Math.log2(n) + 1)));
    const range = max - min;
    const bins = [];
    if (range > 0) {
      const step = range / binCount;
      for (let b = 0; b < binCount; b++) {
        bins.push({
          from: min + b * step,
          to: min + (b + 1) * step,
          count: 0
        });
      }
      for (const v of vals) {
        let idx = Math.floor((v - min) / step);
        if (idx >= binCount) idx = binCount - 1;
        if (idx < 0) idx = 0;
        bins[idx].count++;
      }
    } else {
      bins.push({ from: min, to: max, count: n });
    }

    const kdeValues = computeKDEForBins(vals, bins, std);

    return {
      name: colName,
      count: n,
      missing,
      missingPct: (missing / rows.length) * 100,
      sum, mean, median, std, variance,
      min, q1, q3, iqr, max,
      skewness, cv,
      lowerFence, upperFence,
      outliers,
      outlierPct: (outliers.length / n) * 100,
      bins,
      kdeValues
    };
  }

  function computeCategoricalStats(rows, colName) {
    const freq = new Map();
    let missing = 0;
    let count = 0;

    for (const r of rows) {
      const v = r[colName];
      if (v === null || v === undefined || v === '') {
        missing++;
      } else {
        count++;
        const key = String(v);
        freq.set(key, (freq.get(key) || 0) + 1);
      }
    }

    const sorted = Array.from(freq.entries())
      .map(([value, cnt]) => ({ value, count: cnt, pct: count > 0 ? (cnt / count) * 100 : 0 }))
      .sort((a, b) => b.count - a.count);

    const modeObj = sorted[0] || { value: '—', count: 0, pct: 0 };

    return {
      name: colName,
      count,
      missing,
      missingPct: rows.length > 0 ? (missing / rows.length) * 100 : 0,
      unique: sorted.length,
      mode: modeObj.value,
      modeCount: modeObj.count,
      modePct: modeObj.pct,
      topValues: sorted.slice(0, 12),
      allValues: sorted
    };
  }

  function computeDateStats(rows, colName) {
    const dates = [];
    let missing = 0;
    for (const r of rows) {
      const d = r[`__date_${colName}`];
      if (d instanceof Date && !isNaN(d.getTime())) {
        dates.push(d);
      } else {
        missing++;
      }
    }
    if (!dates.length) {
      return { name: colName, count: 0, missing, missingPct: 100, minDate: null, maxDate: null, spanDays: 0, granularity: 'day' };
    }
    dates.sort((a, b) => a - b);
    const minDate = dates[0];
    const maxDate = dates[dates.length - 1];
    const spanDays = Math.round((maxDate - minDate) / 86400000);
    const granularity = spanDays > 730 ? 'quarter' : spanDays > 90 ? 'month' : spanDays > 21 ? 'week' : 'day';

    return {
      name: colName,
      count: dates.length,
      missing,
      missingPct: (missing / rows.length) * 100,
      minDate: DataEngine.formatDateISO(minDate),
      maxDate: DataEngine.formatDateISO(maxDate),
      spanDays,
      granularity
    };
  }

  function computePairRelation(rows, colX, colY) {
    const xs = [];
    const ys = [];
    for (const r of rows) {
      const x = r[colX];
      const y = r[colY];
      if (typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)) {
        xs.push(x);
        ys.push(y);
      }
    }
    const n = xs.length;
    if (n < 3) return { r: 0, r2: 0, slope: 0, intercept: 0, n };

    const meanX = xs.reduce((a, b) => a + b, 0) / n;
    const meanY = ys.reduce((a, b) => a + b, 0) / n;
    let num = 0, denX = 0, denY = 0;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - meanX;
      const dy = ys[i] - meanY;
      num += dx * dy;
      denX += dx * dx;
      denY += dy * dy;
    }
    const denom = Math.sqrt(denX * denY);
    const r = denom > 0 ? num / denom : 0;
    const slope = denX > 0 ? num / denX : 0;
    const intercept = meanY - slope * meanX;
    return { r, r2: r * r, slope, intercept, n };
  }

  /**
   * Group rows by dimension and aggregate metric + Exact Cumulative Pareto %
   */
  function groupByAggregate(rows, dimCol, metricCol, method = 'sum') {
    const groups = new Map();
    for (const r of rows) {
      const key = r[dimCol] !== null && r[dimCol] !== undefined && r[dimCol] !== '' ? String(r[dimCol]) : '(Trống)';
      if (!groups.has(key)) groups.set(key, []);
      if (method === 'count') {
        groups.get(key).push(1);
      } else {
        const val = r[metricCol];
        if (typeof val === 'number' && Number.isFinite(val)) {
          groups.get(key).push(val);
        }
      }
    }

    const results = [];
    for (const [key, arr] of groups.entries()) {
      if (!arr.length) continue;
      let value = 0;
      if (method === 'count') value = arr.length;
      else if (method === 'sum') value = arr.reduce((a, b) => a + b, 0);
      else if (method === 'mean') value = arr.reduce((a, b) => a + b, 0) / arr.length;
      else if (method === 'max') value = Math.max(...arr);
      else if (method === 'min') value = Math.min(...arr);
      else if (method === 'median') {
        const s = [...arr].sort((a, b) => a - b);
        value = quantile(s, 0.5);
      }
      results.push({ key, value, count: arr.length, rawValues: arr });
    }
    results.sort((a, b) => b.value - a.value);
    const total = results.reduce((s, item) => s + Math.max(0, item.value), 0);
    let running = 0;
    results.forEach(item => {
      item.sharePct = total > 0 ? (Math.max(0, item.value) / total) * 100 : 0;
      running += item.sharePct;
      item.cumPct = Math.min(100, running);
    });
    return results;
  }

  /**
   * Compute Exact Pareto 80/20 Summary from grouped results
   */
  function computeParetoSummary(groups) {
    if (!groups || !groups.length) return null;
    const positive = groups.filter(g => g.value > 0);
    if (positive.length < 2) return null;

    let idx80 = positive.findIndex(g => g.cumPct >= 80);
    if (idx80 === -1) idx80 = positive.length - 1;
    const countFor80 = idx80 + 1;
    const pctGroupsFor80 = (countFor80 / positive.length) * 100;
    const actualShareAt80 = positive[idx80].cumPct;
    const coreGroups = positive.slice(0, countFor80).map(g => g.key);

    return {
      totalGroups: positive.length,
      countFor80,
      pctGroupsFor80,
      actualShareAt80,
      coreGroups
    };
  }

  /**
   * Time-series aggregation with MoM/PoP growth, YoY growth, and Seasonality detection
   */
  function timeSeriesAggregate(rows, dateCol, metricCol, method = 'sum', granularity = 'month') {
    const buckets = new Map();
    const bucketRows = new Map();

    for (const r of rows) {
      const d = r[`__date_${dateCol}`];
      if (!(d instanceof Date) || isNaN(d.getTime())) continue;

      let bucketKey;
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');

      if (granularity === 'year') {
        bucketKey = `${y}`;
      } else if (granularity === 'quarter') {
        const q = Math.floor(d.getMonth() / 3) + 1;
        bucketKey = `${y}-Q${q}`;
      } else if (granularity === 'month') {
        bucketKey = `${y}-${m}`;
      } else if (granularity === 'week') {
        const temp = new Date(d.getTime());
        const diff = (temp.getDay() + 6) % 7;
        temp.setDate(temp.getDate() - diff);
        bucketKey = DataEngine.formatDateISO(temp);
      } else {
        bucketKey = `${y}-${m}-${day}`;
      }

      if (!buckets.has(bucketKey)) {
        buckets.set(bucketKey, []);
        bucketRows.set(bucketKey, []);
      }
      bucketRows.get(bucketKey).push(r);
      if (method === 'count') {
        buckets.get(bucketKey).push(1);
      } else {
        const val = r[metricCol];
        if (typeof val === 'number' && Number.isFinite(val)) {
          buckets.get(bucketKey).push(val);
        }
      }
    }

    const keys = Array.from(buckets.keys()).sort();
    const valueByKey = new Map();

    const series = keys.map((k, idx) => {
      const arr = buckets.get(k);
      let value = 0;
      if (method === 'count') value = arr.length;
      else if (method === 'sum') value = arr.reduce((a, b) => a + b, 0);
      else if (method === 'mean') value = arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
      else if (method === 'median') {
        const s = [...arr].sort((a, b) => a - b);
        value = arr.length ? quantile(s, 0.5) : 0;
      }
      valueByKey.set(k, value);
      return { period: k, value, count: arr.length, popPct: null, yoyPct: null };
    });

    // Compute Period-over-Period (MoM / QoQ / WoW) & YoY growth
    let latestYoy = null;
    for (let i = 0; i < series.length; i++) {
      if (i > 0 && series[i - 1].value !== 0) {
        series[i].popPct = ((series[i].value - series[i - 1].value) / Math.abs(series[i - 1].value)) * 100;
      }
      // YoY lookup for month (YYYY-MM -> (YYYY-1)-MM) or quarter (YYYY-Qn -> (YYYY-1)-Qn)
      const p = series[i].period;
      let prevYearKey = null;
      if (granularity === 'month' && /^\d{4}-\d{2}$/.test(p)) {
        prevYearKey = `${Number(p.slice(0, 4)) - 1}${p.slice(4)}`;
      } else if (granularity === 'quarter' && /^\d{4}-Q\d$/.test(p)) {
        prevYearKey = `${Number(p.slice(0, 4)) - 1}${p.slice(4)}`;
      } else if (granularity === 'year' && /^\d{4}$/.test(p)) {
        prevYearKey = `${Number(p) - 1}`;
      }
      if (prevYearKey && valueByKey.has(prevYearKey)) {
        const base = valueByKey.get(prevYearKey);
        if (base !== 0) {
          series[i].yoyPct = ((series[i].value - base) / Math.abs(base)) * 100;
          latestYoy = { period: p, prevYearPeriod: prevYearKey, yoyPct: series[i].yoyPct, currentVal: series[i].value, prevVal: base };
        }
      }
    }

    // Half-over-half trend
    let trendPct = null;
    if (series.length >= 4) {
      const mid = Math.floor(series.length / 2);
      const firstAvg = series.slice(0, mid).reduce((s, p) => s + p.value, 0) / mid;
      const secondAvg = series.slice(mid).reduce((s, p) => s + p.value, 0) / (series.length - mid);
      if (firstAvg !== 0) {
        trendPct = ((secondAvg - firstAvg) / Math.abs(firstAvg)) * 100;
      }
    } else if (series.length >= 2 && series[0].value !== 0) {
      trendPct = ((series[series.length - 1].value - series[0].value) / Math.abs(series[0].value)) * 100;
    }

    const latest = series.length >= 2 ? series[series.length - 1] : null;
    const prev = series.length >= 2 ? series[series.length - 2] : null;

    let peak = null;
    let trough = null;
    for (const p of series) {
      if (!peak || p.value > peak.value) peak = p;
      if (!trough || p.value < trough.value) trough = p;
    }

    // Seasonality analysis by Calendar Quarter (Q1..Q4) when spanning >= 4 months
    let seasonality = null;
    if (series.length >= 4 && (granularity === 'month' || granularity === 'quarter' || granularity === 'week')) {
      const qBuckets = { Q1: [], Q2: [], Q3: [], Q4: [] };
      for (const p of series) {
        let qNum = null;
        if (granularity === 'quarter') qNum = Number(p.period.slice(-1));
        else if (/^\d{4}-\d{2}/.test(p.period)) {
          qNum = Math.floor((Number(p.period.slice(5, 7)) - 1) / 3) + 1;
        }
        if (qNum >= 1 && qNum <= 4) qBuckets[`Q${qNum}`].push(p.value);
      }
      const qAvgs = Object.entries(qBuckets)
        .filter(([, arr]) => arr.length > 0)
        .map(([q, arr]) => ({ quarter: q, avg: arr.reduce((a, b) => a + b, 0) / arr.length, count: arr.length }));
      if (qAvgs.length >= 3) {
        const overallAvg = qAvgs.reduce((s, q) => s + q.avg, 0) / qAvgs.length;
        qAvgs.sort((a, b) => b.avg - a.avg);
        const topQ = qAvgs[0];
        const lowQ = qAvgs[qAvgs.length - 1];
        const liftPct = overallAvg !== 0 ? ((topQ.avg - overallAvg) / Math.abs(overallAvg)) * 100 : 0;
        if (liftPct >= 10) {
          seasonality = { peakQuarter: topQ.quarter, lowQuarter: lowQ.quarter, liftPct, peakAvg: topQ.avg, lowAvg: lowQ.avg, overallAvg };
        }
      }
    }

    return {
      series,
      bucketRows,
      trendPct,
      latestPopPct: latest ? latest.popPct : null,
      latestPeriod: latest ? latest.period : null,
      prevPeriod: prev ? prev.period : null,
      latestYoy,
      seasonality,
      peak,
      trough,
      granularity
    };
  }

  /**
   * Root-Cause / Driver Attribution Analysis ("TẠI SAO biến động?")
   * Splits time-ordered dataset into Period A (first half) vs Period B (second half)
   * and quantifies which category segments contributed most to the total change.
   */
  function analyzeDrivers(rows, schema, dateCol, metricCol, method = 'sum') {
    if (!dateCol || !metricCol || rows.length < 6) return null;

    // Sort rows with valid dates chronologically
    const dated = rows.filter(r => r[`__date_${dateCol}`] instanceof Date)
      .sort((a, b) => a[`__date_${dateCol}`] - b[`__date_${dateCol}`]);
    if (dated.length < 6) return null;

    const mid = Math.floor(dated.length / 2);
    const periodA = dated.slice(0, mid);
    const periodB = dated.slice(mid);

    const calcTotal = arr => {
      const nums = arr.map(r => r[metricCol]).filter(v => typeof v === 'number' && Number.isFinite(v));
      if (!nums.length) return 0;
      if (method === 'count') return nums.length;
      if (method === 'mean') return nums.reduce((a, b) => a + b, 0) / nums.length;
      if (method === 'median') {
        nums.sort((a, b) => a - b);
        return quantile(nums, 0.5);
      }
      return nums.reduce((a, b) => a + b, 0);
    };

    const valA = calcTotal(periodA);
    const valB = calcTotal(periodB);
    const totalDelta = valB - valA;
    if (valA === 0 || Math.abs(totalDelta) < 1e-6) return null;
    const totalPctChange = (totalDelta / Math.abs(valA)) * 100;

    const candidateDims = schema.catCols.filter(c => {
      const u = new Set(dated.map(r => r[c.name]).filter(Boolean)).size;
      return u >= 2 && u <= 20;
    });
    if (!candidateDims.length) return null;

    const dimensionBreakdowns = [];

    for (const dim of candidateDims) {
      const grpA = new Map(groupByAggregate(periodA, dim.name, metricCol, method).map(g => [g.key, g.value]));
      const grpB = new Map(groupByAggregate(periodB, dim.name, metricCol, method).map(g => [g.key, g.value]));
      const allKeys = new Set([...grpA.keys(), ...grpB.keys()]);

      const deltas = [];
      for (const key of allKeys) {
        const a = grpA.get(key) || 0;
        const b = grpB.get(key) || 0;
        const delta = b - a;
        const pct = a !== 0 ? ((b - a) / Math.abs(a)) * 100 : null;
        // Contribution share toward total change (signed)
        const contribPct = totalDelta !== 0 ? (delta / totalDelta) * 100 : 0;
        deltas.push({ key, valA: a, valB: b, delta, pct, contribPct });
      }

      // Sort by contribution in direction of totalDelta
      const positiveDrivers = [...deltas].filter(d => d.delta > 0).sort((a, b) => b.delta - a.delta);
      const negativeDrivers = [...deltas].filter(d => d.delta < 0).sort((a, b) => a.delta - b.delta);
      const primaryDriver = totalDelta >= 0 ? positiveDrivers[0] : negativeDrivers[0];
      const counterDriver = totalDelta >= 0 ? negativeDrivers[0] : positiveDrivers[0];

      if (primaryDriver) {
        dimensionBreakdowns.push({
          dimName: dim.name,
          primaryDriver,
          counterDriver,
          deltas: deltas.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
        });
      }
    }

    if (!dimensionBreakdowns.length) return null;
    // Pick dimension with highest single-driver explanatory power
    dimensionBreakdowns.sort((a, b) => Math.abs(b.primaryDriver.contribPct) - Math.abs(a.primaryDriver.contribPct));

    return {
      periodARange: `${periodA[0][dateCol]} → ${periodA[periodA.length - 1][dateCol]}`,
      periodBRange: `${periodB[0][dateCol]} → ${periodB[periodB.length - 1][dateCol]}`,
      valA,
      valB,
      totalDelta,
      totalPctChange,
      topBreakdown: dimensionBreakdowns[0],
      allBreakdowns: dimensionBreakdowns
    };
  }

  function profileDataset(schema, rows) {
    const rowCount = rows.length;
    const colCount = schema.columns.length;
    const totalCells = rowCount * colCount;
    let missingCells = 0;

    const seenHashes = new Set();
    let duplicateRows = 0;
    const colNames = schema.columns.map(c => c.name);

    for (const r of rows) {
      const parts = [];
      for (const name of colNames) {
        const v = r[name];
        if (v === null || v === undefined || v === '') missingCells++;
        parts.push(v === null || v === undefined ? '' : String(v));
      }
      const sig = parts.join('\u0001');
      if (seenHashes.has(sig)) duplicateRows++;
      else seenHashes.add(sig);
    }

    const numericStats = {};
    const outlierRowSet = new Set();
    let totalOutliers = 0;

    for (const col of schema.numericCols) {
      const st = computeNumericStats(rows, col.name);
      numericStats[col.name] = st;
      totalOutliers += st.outliers.length;
      st.outliers.forEach(o => outlierRowSet.add(o.rowIndex));
    }

    const categoricalStats = {};
    for (const col of schema.catCols) {
      categoricalStats[col.name] = computeCategoricalStats(rows, col.name);
    }

    const dateStats = {};
    for (const col of schema.dateCols) {
      dateStats[col.name] = computeDateStats(rows, col.name);
    }

    const corrCols = schema.numericCols.slice(0, 12).map(c => c.name);
    const corrMatrix = [];
    const corrPairs = [];
    for (let i = 0; i < corrCols.length; i++) {
      const rowArr = [];
      for (let j = 0; j < corrCols.length; j++) {
        if (i === j) {
          rowArr.push(1);
        } else if (j < i) {
          rowArr.push(corrMatrix[j][i]);
        } else {
          const rel = computePairRelation(rows, corrCols[i], corrCols[j]);
          rowArr.push(rel.r);
          corrPairs.push({
            colX: corrCols[i],
            colY: corrCols[j],
            r: rel.r,
            r2: rel.r2,
            slope: rel.slope,
            intercept: rel.intercept,
            n: rel.n
          });
        }
      }
      corrMatrix.push(rowArr);
    }
    corrPairs.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));

    const completenessPct = totalCells > 0 ? ((totalCells - missingCells) / totalCells) * 100 : 100;
    const uniquenessPct = rowCount > 0 ? ((rowCount - duplicateRows) / rowCount) * 100 : 100;
    const outlierRatePct = (rowCount > 0 && schema.numericCols.length > 0)
      ? (outlierRowSet.size / rowCount) * 100
      : 0;

    const healthScore = Math.max(0, Math.min(100, Math.round(
      completenessPct * 0.55 +
      uniquenessPct * 0.30 +
      Math.max(0, 100 - outlierRatePct * 1.5) * 0.15
    )));

    return {
      rowCount,
      colCount,
      totalCells,
      missingCells,
      completenessPct,
      duplicateRows,
      uniquenessPct,
      totalOutliers,
      outlierRowSet,
      healthScore,
      numericStats,
      categoricalStats,
      dateStats,
      corrCols,
      corrMatrix,
      corrPairs
    };
  }

  function pickSmartDefaults(schema, profile) {
    const priorityMetricRe = /(doanh thu|revenue|sales|lợi nhuận|profit|lương|salary|giá trị|amount|tổng|total|value)/i;
    let primaryMetric = schema.numericCols.find(c => priorityMetricRe.test(c.name))?.name
      || schema.numericCols[0]?.name
      || null;

    let primaryDim = schema.catCols.find(c => {
      const u = profile.categoricalStats[c.name]?.unique || 0;
      return u >= 3 && u <= 12;
    })?.name
      || schema.catCols.find(c => (profile.categoricalStats[c.name]?.unique || 0) >= 2)?.name
      || null;

    let primaryDate = schema.dateCols[0]?.name || null;

    return { primaryMetric, primaryDim, primaryDate };
  }

  return {
    quantile,
    computeNumericStats,
    computeCategoricalStats,
    computeDateStats,
    computePairRelation,
    groupByAggregate,
    computeParetoSummary,
    timeSeriesAggregate,
    analyzeDrivers,
    profileDataset,
    pickSmartDefaults
  };
})();
