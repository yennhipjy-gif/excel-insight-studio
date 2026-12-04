/* ==========================================================================
   dataEngine.js — Smart Excel/CSV Ingestion, Workbook Audit, Schema Override
                   & Non-Destructive Data Cleaning Engine
   ========================================================================== */

window.DataEngine = (function () {
  /**
   * Parse an uploaded File (.xlsx, .xls, .csv, .tsv) using SheetJS
   * Performs full Workbook Audit across all sheets and detects the main tabular sheet.
   */
  async function parseFile(file) {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, {
      type: 'array',
      cellDates: true,
      dateNF: 'yyyy-mm-dd'
    });

    const sheets = {};
    const sheetAudits = [];

    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, blankrows: false });
      const rows = matrixToObjects(matrix);
      sheets[name] = rows;

      const rowCount = rows.length;
      const colNames = rowCount > 0 ? Object.keys(rows[0]).filter(k => k && !k.startsWith('__EMPTY')) : [];
      const colCount = colNames.length;
      let missingCells = 0;
      const totalCells = rowCount * colCount;
      for (let i = 0; i < rowCount; i++) {
        for (let c = 0; c < colCount; c++) {
          const v = rows[i][colNames[c]];
          if (v === null || v === undefined || String(v).trim() === '') missingCells++;
        }
      }
      const missingPct = totalCells > 0 ? (missingCells / totalCells) * 100 : 100;
      // Score prefers substantial tabular sheets with good density and >= 2 columns
      const densityFactor = Math.max(0.1, 1 - missingPct / 100);
      const tabularScore = rowCount > 0 && colCount >= 2
        ? Math.round(rowCount * Math.min(colCount, 20) * densityFactor)
        : rowCount;

      sheetAudits.push({
        name,
        rowCount,
        colCount,
        missingPct,
        tabularScore,
        isRecommendedMain: false
      });
    }

    // Pick best tabular sheet automatically
    let recommendedMainSheet = wb.SheetNames[0] || '';
    let bestAudit = null;
    for (const a of sheetAudits) {
      if (!bestAudit || a.tabularScore > bestAudit.tabularScore) {
        bestAudit = a;
      }
    }
    if (bestAudit && bestAudit.rowCount > 0) {
      bestAudit.isRecommendedMain = true;
      recommendedMainSheet = bestAudit.name;
    }

    return {
      fileName: file.name,
      sheetNames: wb.SheetNames,
      sheets,
      sheetAudits,
      recommendedMainSheet
    };
  }

  /**
   * Build Workbook Audit metadata for in-memory sample sheets
   */
  function buildSheetAudits(sheetsMap) {
    const audits = [];
    for (const [name, rows] of Object.entries(sheetsMap)) {
      const rowCount = rows.length;
      const colNames = rowCount > 0 ? Object.keys(rows[0]) : [];
      const colCount = colNames.length;
      let missing = 0;
      for (const r of rows) {
        for (const k of colNames) {
          if (r[k] === null || r[k] === undefined || String(r[k]).trim() === '') missing++;
        }
      }
      const total = rowCount * colCount;
      const missingPct = total > 0 ? (missing / total) * 100 : 0;
      audits.push({
        name,
        rowCount,
        colCount,
        missingPct,
        tabularScore: Math.round(rowCount * Math.min(colCount, 20) * (1 - missingPct / 100)),
        isRecommendedMain: false
      });
    }
    if (audits.length) {
      audits.reduce((best, cur) => (cur.tabularScore > best.tabularScore ? cur : best), audits[0]).isRecommendedMain = true;
    }
    return audits;
  }

  /**
   * Smart header row detector: skips banner/title rows at top of Excel sheet
   */
  function matrixToObjects(matrix) {
    if (!matrix || matrix.length === 0) return [];

    const scanLimit = Math.min(8, matrix.length);
    let bestRowIdx = 0;
    let bestScore = -1;

    for (let r = 0; r < scanLimit; r++) {
      const row = matrix[r] || [];
      let nonEmpty = 0;
      let stringCells = 0;
      for (const cell of row) {
        if (cell !== null && cell !== undefined && String(cell).trim() !== '') {
          nonEmpty++;
          if (typeof cell === 'string' && isNaN(Number(cell.replace(/[,.\s%₫$]/g, '')))) {
            stringCells++;
          }
        }
      }
      const score = nonEmpty * 2 + stringCells;
      if (score > bestScore && nonEmpty >= 2) {
        bestScore = score;
        bestRowIdx = r;
      }
    }

    const rawHeaders = matrix[bestRowIdx] || [];
    const usedNames = new Map();
    const headers = rawHeaders.map((h, idx) => {
      let base = h !== null && h !== undefined && String(h).trim() !== ''
        ? String(h).trim()
        : `Cột_${idx + 1}`;
      const count = usedNames.get(base) || 0;
      usedNames.set(base, count + 1);
      return count > 0 ? `${base}_${count + 1}` : base;
    });

    const objects = [];
    for (let r = bestRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!row) continue;
      let hasData = false;
      const obj = {};
      for (let c = 0; c < headers.length; c++) {
        let val = c < row.length ? row[c] : null;
        if (typeof val === 'string') {
          val = val.trim();
          if (val === '' || val.toLowerCase() === 'null' || val.toLowerCase() === 'n/a' || val === '-') {
            val = null;
          }
        }
        if (val !== null && val !== undefined) hasData = true;
        obj[headers[c]] = val;
      }
      if (hasData) objects.push(obj);
    }
    return objects;
  }

  /**
   * Attempt to parse a clean number from formatted strings (currency, %, thousand sep)
   */
  function parseNumeric(val) {
    if (val === null || val === undefined || typeof val === 'boolean') return null;
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    if (val instanceof Date) return null;

    let s = String(val).trim();
    if (!s) return null;
    if (/^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}/.test(s)) return null;

    let neg = false;
    if (s.startsWith('(') && s.endsWith(')')) {
      neg = true;
      s = s.slice(1, -1).trim();
    }

    s = s.replace(/(vnđ|vnd|usd|eur|đ|₫|\$|€|£|%|triệu|tr)/gi, '').trim();
    s = s.replace(/\s+/g, '');

    const commaCount = (s.match(/,/g) || []).length;
    const dotCount = (s.match(/\./g) || []).length;

    if (commaCount > 0 && dotCount > 0) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (commaCount > 1) {
      s = s.replace(/,/g, '');
    } else if (dotCount > 1) {
      s = s.replace(/\./g, '');
    } else if (commaCount === 1) {
      const parts = s.split(',');
      if (parts[1].length === 3 && parts[0].length <= 3) {
        s = parts.join('');
      } else {
        s = parts.join('.');
      }
    }

    if (!/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s)) return null;
    const n = Number(s);
    if (!Number.isFinite(n)) return null;
    return neg ? -n : n;
  }

  /**
   * Attempt to parse a Date object from JS Date, ISO, DD/MM/YYYY, YYYY/MM/DD, YYYY-MM
   */
  function parseDateValue(val) {
    if (val === null || val === undefined || typeof val === 'boolean') return null;
    if (val instanceof Date && !isNaN(val.getTime())) {
      const y = val.getFullYear();
      if (y >= 1900 && y <= 2100) return val;
      return null;
    }
    if (typeof val === 'number') return null;

    const s = String(val).trim();
    if (s.length < 6 || s.length > 30) return null;

    let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
    if (m) {
      const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      return isNaN(d.getTime()) ? null : d;
    }

    m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const y = Number(m[3]);
      const day = b > 12 ? b : a;
      const month = b > 12 ? a : b;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        const d = new Date(y, month - 1, day);
        return isNaN(d.getTime()) ? null : d;
      }
    }

    m = s.match(/^(\d{4})[-/](\d{1,2})$/);
    if (m) {
      const month = Number(m[2]);
      if (month >= 1 && month <= 12) {
        return new Date(Number(m[1]), month - 1, 1);
      }
    }

    return null;
  }

  /**
   * Detect clean display unit label from column name (for axis titles & charts)
   */
  function detectUnitLabel(colName, unitHint) {
    const paren = colName.match(/\(([^)]+)\)/);
    if (paren && paren[1].length <= 16) return paren[1].trim();
    if (unitHint === 'percent') return '%';
    if (/(triệu|tr\b)/i.test(colName)) return 'Triệu VNĐ';
    if (/(vnđ|vnd|₫)/i.test(colName)) return 'VNĐ';
    if (/(usd|\$)/i.test(colName)) return 'USD';
    if (/(giờ|hour)/i.test(colName)) return 'Giờ';
    if (/(năm|year)/i.test(colName)) return 'Năm';
    if (/(số lượng|qty|quantity|đơn)/i.test(colName)) return 'Đơn vị';
    return unitHint === 'currency' ? 'Giá trị' : '';
  }

  /**
   * Infer column schema (with optional user typeOverrides) and normalize rows
   */
  function analyzeSchema(rawRows, typeOverrides = {}) {
    if (!rawRows || rawRows.length === 0) {
      return { columns: [], rows: [], numericCols: [], dateCols: [], catCols: [], idCols: [] };
    }

    const colNames = Object.keys(rawRows[0]).filter(k => k && !k.startsWith('__EMPTY'));
    const totalRows = rawRows.length;
    const sampleSize = Math.min(totalRows, 400);

    const columns = colNames.map(name => {
      let nonNull = 0;
      let numMatches = 0;
      let dateMatches = 0;
      let hasCurrency = false;
      let hasPercent = false;
      const uniqueSet = new Set();

      for (let i = 0; i < totalRows; i++) {
        const raw = rawRows[i][name];
        if (raw === null || raw === undefined || String(raw).trim() === '') continue;
        nonNull++;
        uniqueSet.add(raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).trim());

        if (i < sampleSize) {
          const rawStr = String(raw);
          if (/(vnđ|vnd|₫|\$|€|usd|triệu)/i.test(rawStr) || /(vnđ|vnd|doanh thu|chi phí|lợi nhuận|lương|thưởng|giá|revenue|sales|profit|cost|price|salary|amount)/i.test(name)) {
            hasCurrency = true;
          }
          if (rawStr.includes('%') || /(%|tỷ lệ|chiết khấu|rate|pct|percent|margin)/i.test(name)) {
            hasPercent = true;
          }
          if (parseDateValue(raw) !== null) {
            dateMatches++;
          } else if (parseNumeric(raw) !== null) {
            numMatches++;
          }
        }
      }

      const sampledNonNull = Math.min(nonNull, sampleSize);
      const numRatio = sampledNonNull > 0 ? numMatches / sampledNonNull : 0;
      const dateRatio = sampledNonNull > 0 ? dateMatches / sampledNonNull : 0;
      const uniqueRatio = nonNull > 0 ? uniqueSet.size / nonNull : 0;

      const lowerName = name.toLowerCase();
      const looksLikeId = /^(id|mã|code|sku|stt|no\.?|order.?id|emp.?id)/i.test(lowerName) || /(^|[\s_])(id|code|mã)([\s_]|$)/i.test(lowerName);

      let inferredType = 'categorical';
      if (dateRatio >= 0.75) {
        inferredType = 'date';
      } else if (numRatio >= 0.8) {
        if (looksLikeId && uniqueRatio > 0.9 && !hasCurrency && !hasPercent) {
          inferredType = 'id';
        } else {
          inferredType = 'numeric';
        }
      } else if (looksLikeId || (uniqueRatio > 0.92 && uniqueSet.size > 30)) {
        inferredType = 'id';
      } else {
        inferredType = 'categorical';
      }

      const type = typeOverrides[name] || inferredType;
      const unitHint = hasPercent ? 'percent' : hasCurrency ? 'currency' : 'number';
      const unitLabel = detectUnitLabel(name, unitHint);

      return {
        name,
        type,
        inferredType,
        isOverridden: Boolean(typeOverrides[name] && typeOverrides[name] !== inferredType),
        unitHint,
        unitLabel,
        nonNull,
        missing: totalRows - nonNull,
        uniqueCount: uniqueSet.size
      };
    });

    const rows = rawRows.map((raw, idx) => {
      const clean = { __rowIndex: idx + 1 };
      for (const col of columns) {
        const val = raw[col.name];
        if (val === null || val === undefined || String(val).trim() === '') {
          clean[col.name] = null;
        } else if (col.type === 'numeric') {
          clean[col.name] = parseNumeric(val);
        } else if (col.type === 'date') {
          const d = parseDateValue(val);
          clean[col.name] = d ? formatDateISO(d) : String(val).trim();
          clean[`__date_${col.name}`] = d;
        } else {
          clean[col.name] = val instanceof Date ? formatDateISO(val) : String(val).trim();
        }
      }
      return clean;
    });

    return {
      columns,
      rows,
      numericCols: columns.filter(c => c.type === 'numeric'),
      dateCols: columns.filter(c => c.type === 'date'),
      catCols: columns.filter(c => c.type === 'categorical'),
      idCols: columns.filter(c => c.type === 'id')
    };
  }

  /**
   * Non-Destructive Data Cleaning Engine (always creates a clean copy; never mutates original!)
   * options: { deduplicate, normalizeText, imputeNumeric: 'none'|'median'|'mean'|'zero', imputeCategorical: 'none'|'mode'|'unknown' }
   */
  function cleanDataset(rawRows, schema, options) {
    const log = {
      originalRows: rawRows.length,
      removedDuplicates: 0,
      normalizedCells: 0,
      imputedNumericCells: 0,
      imputedCatCells: 0,
      totalChanges: 0
    };

    // Deep shallow-copy each row object so original rawRows is untouched
    let copy = rawRows.map(r => ({ ...r }));
    const colNames = schema.columns.map(c => c.name);

    // 1. Normalize extra whitespace & unify inconsistent casing on categorical columns
    if (options.normalizeText) {
      for (const col of schema.catCols) {
        const canonicalMap = new Map(); // lowerTrim -> Map<variant, count>
        for (const r of copy) {
          const v = r[col.name];
          if (typeof v !== 'string') continue;
          const compact = v.replace(/\s+/g, ' ').trim();
          if (!compact) continue;
          const key = compact.toLowerCase();
          if (!canonicalMap.has(key)) canonicalMap.set(key, new Map());
          const varMap = canonicalMap.get(key);
          varMap.set(compact, (varMap.get(compact) || 0) + 1);
        }

        // Choose most frequent casing for each lowercase key
        const bestVariant = new Map();
        for (const [key, varMap] of canonicalMap.entries()) {
          let best = '';
          let bestCnt = -1;
          for (const [variant, cnt] of varMap.entries()) {
            if (cnt > bestCnt) { best = variant; bestCnt = cnt; }
          }
          bestVariant.set(key, best);
        }

        for (const r of copy) {
          const v = r[col.name];
          if (typeof v !== 'string') continue;
          const compact = v.replace(/\s+/g, ' ').trim();
          const canon = compact ? (bestVariant.get(compact.toLowerCase()) || compact) : null;
          if (canon !== v) {
            r[col.name] = canon;
            log.normalizedCells++;
          }
        }
      }
    }

    // 2. Deduplicate exact rows
    if (options.deduplicate) {
      const seen = new Set();
      const deduped = [];
      for (const r of copy) {
        const sig = colNames.map(c => (r[c] === null || r[c] === undefined ? '' : String(r[c]))).join('\u0001');
        if (seen.has(sig)) {
          log.removedDuplicates++;
        } else {
          seen.add(sig);
          deduped.push(r);
        }
      }
      copy = deduped;
    }

    // 3. Impute numeric missing values (median / mean / zero)
    if (options.imputeNumeric && options.imputeNumeric !== 'none') {
      for (const col of schema.numericCols) {
        const valid = [];
        for (const r of copy) {
          const n = parseNumeric(r[col.name]);
          if (n !== null) valid.push(n);
        }
        if (!valid.length) continue;
        let fillVal = 0;
        if (options.imputeNumeric === 'mean') {
          fillVal = valid.reduce((a, b) => a + b, 0) / valid.length;
        } else if (options.imputeNumeric === 'median') {
          valid.sort((a, b) => a - b);
          const mid = Math.floor(valid.length / 2);
          fillVal = valid.length % 2 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
        }
        fillVal = Number(fillVal.toFixed(2));

        for (const r of copy) {
          if (r[col.name] === null || r[col.name] === undefined || String(r[col.name]).trim() === '') {
            r[col.name] = fillVal;
            log.imputedNumericCells++;
          }
        }
      }
    }

    // 4. Impute categorical missing values (mode / unknown)
    if (options.imputeCategorical && options.imputeCategorical !== 'none') {
      for (const col of schema.catCols) {
        let fillVal = 'Không xác định';
        if (options.imputeCategorical === 'mode') {
          const freq = new Map();
          for (const r of copy) {
            const v = r[col.name];
            if (v !== null && v !== undefined && String(v).trim() !== '') {
              const s = String(v).trim();
              freq.set(s, (freq.get(s) || 0) + 1);
            }
          }
          let top = 'Không xác định', topCnt = 0;
          for (const [k, cnt] of freq.entries()) {
            if (cnt > topCnt) { top = k; topCnt = cnt; }
          }
          fillVal = top;
        }
        for (const r of copy) {
          if (r[col.name] === null || r[col.name] === undefined || String(r[col.name]).trim() === '') {
            r[col.name] = fillVal;
            log.imputedCatCells++;
          }
        }
      }
    }

    log.cleanedRows = copy.length;
    log.totalChanges = log.removedDuplicates + log.normalizedCells + log.imputedNumericCells + log.imputedCatCells;

    return { cleanedRawRows: copy, log };
  }

  function formatDateISO(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatNumber(val, colMeta, compact = false) {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    const abs = Math.abs(val);

    if (colMeta && colMeta.unitHint === 'percent') {
      return `${val.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`;
    }

    if (compact) {
      if (abs >= 1e9) return `${(val / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tỷ`;
      if (abs >= 1e6) return `${(val / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tr`;
      if (abs >= 1e4) return `${(val / 1e3).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}K`;
    }

    const maxDec = abs >= 1000 ? 0 : abs >= 10 ? 1 : 2;
    return val.toLocaleString('vi-VN', { maximumFractionDigits: maxDec });
  }

  return {
    parseFile,
    buildSheetAudits,
    analyzeSchema,
    cleanDataset,
    formatNumber,
    formatDateISO
  };
})();
