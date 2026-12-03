// Pure Quantitative, Fundamental, Technical & Mutual Fund Analytics Engine
window.Analytics = (function () {
  "use strict";

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function safeNum(v, fallback = 0) {
    return Number.isFinite(v) ? v : fallback;
  }

  function computeSMA(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length < period || period <= 0) return out;
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[i];
      if (i >= period) sum -= values[i - period];
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }

  function computeEMA(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length < period || period <= 0) return out;
    const k = 2 / (period + 1);
    let sum = 0;
    for (let i = 0; i < period; i++) sum += values[i];
    let ema = sum / period;
    out[period - 1] = ema;
    for (let i = period; i < values.length; i++) {
      ema = values[i] * k + ema * (1 - k);
      out[i] = ema;
    }
    return out;
  }

  function computeMACD(values, fast = 12, slow = 26, signalP = 9) {
    const emaFast = computeEMA(values, fast);
    const emaSlow = computeEMA(values, slow);
    const macdLine = new Array(values.length).fill(null);
    const validMacd = [];
    const validIdx = [];
    for (let i = 0; i < values.length; i++) {
      if (emaFast[i] !== null && emaSlow[i] !== null) {
        const m = emaFast[i] - emaSlow[i];
        macdLine[i] = m;
        validMacd.push(m);
        validIdx.push(i);
      }
    }
    const sigCompact = computeEMA(validMacd, signalP);
    const signalLine = new Array(values.length).fill(null);
    const hist = new Array(values.length).fill(null);
    for (let j = 0; j < validIdx.length; j++) {
      const idx = validIdx[j];
      if (sigCompact[j] !== null) {
        signalLine[idx] = sigCompact[j];
        hist[idx] = macdLine[idx] - sigCompact[j];
      }
    }
    return { macdLine, signalLine, hist };
  }

  function computeRSI(values, period = 14) {
    const out = new Array(values.length).fill(null);
    if (values.length <= period) return out;
    let avgGain = 0;
    let avgLoss = 0;
    for (let i = 1; i <= period; i++) {
      const diff = values[i] - values[i - 1];
      if (diff >= 0) avgGain += diff;
      else avgLoss += Math.abs(diff);
    }
    avgGain /= period;
    avgLoss /= period;
    out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

    for (let i = period + 1; i < values.length; i++) {
      const diff = values[i] - values[i - 1];
      const gain = diff > 0 ? diff : 0;
      const loss = diff < 0 ? Math.abs(diff) : 0;
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
    return out;
  }

  function dateToMs(dStr) {
    return new Date(dStr + "T00:00:00Z").getTime();
  }

  // Align benchmark close values onto asset dates using nearest prior/nearby date within 10 days
  function alignBenchmark(assetDates, benchmarkSeries) {
    if (!benchmarkSeries || benchmarkSeries.length === 0) return new Array(assetDates.length).fill(null);
    const benchMs = benchmarkSeries.map(p => ({ ms: dateToMs(p.d), v: p.c ?? p.nav ?? p.ac }));
    const aligned = new Array(assetDates.length).fill(null);
    let bIdx = 0;
    const maxGapMs = 12 * 86400000;
    for (let i = 0; i < assetDates.length; i++) {
      const target = dateToMs(assetDates[i]);
      while (bIdx + 1 < benchMs.length && Math.abs(benchMs[bIdx + 1].ms - target) <= Math.abs(benchMs[bIdx].ms - target)) {
        bIdx++;
      }
      if (Math.abs(benchMs[bIdx].ms - target) <= maxGapMs) {
        aligned[i] = benchMs[bIdx].v;
      }
    }
    return aligned;
  }

  function computeDrawdownSeries(values) {
    let peak = -Infinity;
    let maxDD = 0;
    const ddSeries = new Array(values.length).fill(0);
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (v > peak) peak = v;
      const dd = peak > 0 ? ((v - peak) / peak) * 100 : 0;
      ddSeries[i] = dd;
      if (dd < maxDD) maxDD = dd;
    }
    const currentDD = ddSeries.length ? ddSeries[ddSeries.length - 1] : 0;
    return { ddSeries, maxDD, currentDD };
  }

  // Full Technical & Stan Weinstein Stage Analysis on weekly price/NAV series
  function computeTechnicals(rawSeries, benchmarkSeries) {
    if (!rawSeries || rawSeries.length < 15) {
      return null;
    }
    const dates = rawSeries.map(p => p.d);
    const closes = rawSeries.map(p => safeNum(p.c ?? p.nav));
    const volumes = rawSeries.map(p => safeNum(p.v, 0));

    // Weekly equivalences: 10W ~ 50-Day SMA, 30W ~ Weinstein 150-Day SMA, 40W ~ 200-Day SMA
    const sma10W = computeSMA(closes, 10);
    const sma30W = computeSMA(closes, 30);
    const sma40W = computeSMA(closes, 40);
    const macd = computeMACD(closes, 12, 26, 9);
    const rsi = computeRSI(closes, 14);
    const dd = computeDrawdownSeries(closes);

    const benchAligned = alignBenchmark(dates, benchmarkSeries);
    const rsLine = new Array(closes.length).fill(null);
    let baseRatio = null;
    for (let i = 0; i < closes.length; i++) {
      if (benchAligned[i] && benchAligned[i] > 0) {
        const ratio = closes[i] / benchAligned[i];
        if (baseRatio === null) baseRatio = ratio;
        rsLine[i] = (ratio / baseRatio) * 100;
      }
    }

    const last = closes.length - 1;
    const price = closes[last];
    const s10 = sma10W[last];
    const s30 = sma30W[last];
    const s40 = sma40W[last];
    const s30Prev = last >= 6 && sma30W[last - 6] ? sma30W[last - 6] : s30;
    const sma30SlopePct = s30 && s30Prev ? ((s30 - s30Prev) / s30Prev) * 100 : 0;
    const distFrom40WPct = s40 ? ((price - s40) / s40) * 100 : 0;
    const distFrom10WPct = s10 ? ((price - s10) / s10) * 100 : 0;

    // 13-week Relative Strength momentum
    let rsSlope13W = 0;
    if (last >= 13 && rsLine[last] !== null && rsLine[last - 13] !== null && rsLine[last - 13] > 0) {
      rsSlope13W = ((rsLine[last] - rsLine[last - 13]) / rsLine[last - 13]) * 100;
    }

    // 52-week high/low from trailing 52 weekly bars
    const slice52 = closes.slice(Math.max(0, closes.length - 52));
    const high52 = Math.max(...slice52);
    const low52 = Math.min(...slice52);

    // Golden Cross / Death Cross detection (10W / 50D vs 40W / 200D)
    const goldenCross = s10 !== null && s40 !== null ? s10 > s40 : false;
    let lastCrossType = null;
    let lastCrossDate = null;
    for (let i = Math.max(1, closes.length - 104); i < closes.length; i++) {
      if (sma10W[i - 1] !== null && sma40W[i - 1] !== null && sma10W[i] !== null && sma40W[i] !== null) {
        if (sma10W[i - 1] <= sma40W[i - 1] && sma10W[i] > sma40W[i]) {
          lastCrossType = "Golden Cross";
          lastCrossDate = dates[i];
        } else if (sma10W[i - 1] >= sma40W[i - 1] && sma10W[i] < sma40W[i]) {
          lastCrossType = "Death Cross";
          lastCrossDate = dates[i];
        }
      }
    }

    // Stan Weinstein Stage Classification
    const curRsi = rsi[last];
    const curMacd = macd.macdLine[last];
    const curSig = macd.signalLine[last];
    const macdBullish = curMacd !== null && curSig !== null ? curMacd > curSig : false;

    let stage = 1;
    let stageLabel = "Stage 1 · Basing";
    let stageBadge = "neutral";
    let stageVerdict = "Sideways accumulation / flat long-term trend";

    if (s30 !== null) {
      if (price > s30 && sma30SlopePct > 0.3) {
        stage = 2;
        stageLabel = "Stage 2 · Advancing";
        stageBadge = "bullish";
        stageVerdict = rsSlope13W >= 0
          ? "Primary structural uptrend above rising 30W/200D SMA with market-leading Relative Strength."
          : "Structural uptrend above rising 30W/200D SMA, though lagging benchmark momentum recently.";
      } else if (price < s30 && sma30SlopePct < -0.3) {
        stage = 4;
        stageLabel = "Stage 4 · Declining";
        stageBadge = "bearish";
        stageVerdict = "Downtrend beneath falling 30W/200D SMA — Weinstein rule advises avoiding new buys until base forms.";
      } else if ((price <= s30 * 1.03 && sma30SlopePct >= -0.3 && sma30SlopePct <= 0.45 && dd.currentDD > -18 && dd.currentDD < -3) || (price < s30 && goldenCross)) {
        stage = 3;
        stageLabel = "Stage 3 · Distribution";
        stageBadge = "warning";
        stageVerdict = "Momentum flattening near highs around the 30W/200D SMA — watch support closely for Stage 4 breakdown or Stage 2 re-acceleration.";
      } else {
        stage = 1;
        stageLabel = "Stage 1 · Basing";
        stageBadge = "neutral";
        stageVerdict = price >= s30
          ? "Early emergence above flattening 30W/200D SMA — watch for volume & RS expansion into Stage 2."
          : "Consolidation below flattening 30W/200D SMA — wait for decisive Stage 2 breakout confirmation.";
      }
    }

    // Technical Composite Score (0-100) for long-term entry quality
    let techScore = 50;
    if (stage === 2) techScore += 22;
    else if (stage === 1) techScore += 6;
    else if (stage === 3) techScore -= 6;
    else if (stage === 4) techScore -= 24;

    if (goldenCross) techScore += 10; else techScore -= 8;
    if (macdBullish) techScore += 8; else techScore -= 5;
    if (rsSlope13W > 2) techScore += 8;
    else if (rsSlope13W < -4) techScore -= 8;
    if (curRsi !== null) {
      if (curRsi >= 50 && curRsi <= 72) techScore += 7;
      else if (curRsi > 80) techScore -= 6; // stretched
      else if (curRsi < 38) techScore -= 4;
    }
    techScore = clamp(Math.round(techScore), 5, 98);

    return {
      dates,
      closes,
      volumes,
      sma10W,
      sma30W,
      sma40W,
      macd,
      rsi,
      rsLine,
      ddSeries: dd.ddSeries,
      maxDD: dd.maxDD,
      currentDD: dd.currentDD,
      price,
      high52,
      low52,
      s10,
      s30,
      s40,
      sma30SlopePct,
      distFrom10WPct,
      distFrom40WPct,
      rsSlope13W,
      goldenCross,
      lastCrossType,
      lastCrossDate,
      curRsi,
      curMacd,
      curSig,
      macdBullish,
      stage,
      stageLabel,
      stageBadge,
      stageVerdict,
      techScore
    };
  }

  // Evaluate Benjamin Graham's Defensive Criteria & Graham Number
  function evaluateGraham(stock, livePrice) {
    const pe = stock.eps > 0 ? livePrice / stock.eps : 999;
    const pb = stock.bvps > 0 ? livePrice / stock.bvps : 999;
    const peTimesPb = pe * pb;
    const grahamNumber = stock.eps > 0 && stock.bvps > 0 ? Math.sqrt(22.5 * stock.eps * stock.bvps) : 0;
    const mosPct = grahamNumber > 0 ? ((grahamNumber - livePrice) / grahamNumber) * 100 : -100;

    const criteria = [
      { label: "Adequate Enterprise Size", pass: stock.marketCapUsdB >= 10, detail: `Market Cap ${stock.marketCapLabel}` },
      { label: "Strong Liquidity (Current >= 2x or Financial)", pass: stock.isFinancial ? stock.debtToEquity < 1.2 : stock.currentRatio >= 1.5, detail: `Current Ratio ${stock.currentRatio.toFixed(2)}x, D/E ${stock.debtToEquity.toFixed(2)}` },
      { label: "10-Year Unbroken Earnings", pass: stock.earningsYearsPositive10 >= 10, detail: `${stock.earningsYearsPositive10}/10 profitable years` },
      { label: "Consistent Dividend Record", pass: stock.dividendStreakYrs >= 10, detail: `${stock.dividendStreakYrs} consecutive yrs` },
      { label: "Earnings Growth (>33% over 10Y / >4% CAGR)", pass: stock.epsGrowth5Y >= 5, detail: `5Y EPS CAGR ${stock.epsGrowth5Y.toFixed(1)}%` },
      { label: "Moderate P/E (<= 20x modern / <= 15x classic)", pass: pe <= 20, detail: `Live P/E ${pe.toFixed(1)}x` },
      { label: "Moderate P/E × P/B (<= 22.5 classic / <= 35 modern)", pass: peTimesPb <= 35, detail: `P/E × P/B = ${peTimesPb.toFixed(1)}` }
    ];
    const passed = criteria.filter(c => c.pass).length;
    return { pe, pb, peTimesPb, grahamNumber, mosPct, criteria, passed, total: criteria.length };
  }

  function evaluatePiotroski(stock) {
    const p = stock.piotroski || {};
    const items = [
      { key: "positiveROA", label: "Positive Return on Assets", cat: "Profitability", pass: !!p.positiveROA },
      { key: "positiveCFO", label: "Positive Operating Cash Flow", cat: "Profitability", pass: !!p.positiveCFO },
      { key: "improvingROA", label: "Improving ROA YoY", cat: "Profitability", pass: !!p.improvingROA },
      { key: "cfoAboveNetIncome", label: "Operating Cash Flow > Net Income (Low Accruals)", cat: "Profitability", pass: !!p.cfoAboveNetIncome },
      { key: "lowerDebtRatio", label: "Declining / Minimal Leverage Ratio", cat: "Leverage", pass: !!p.lowerDebtRatio },
      { key: "higherCurrentRatio", label: "Improving Current Liquidity Ratio", cat: "Liquidity", pass: !!p.higherCurrentRatio },
      { key: "noDilution", label: "No Net Equity Share Dilution", cat: "Capital", pass: !!p.noDilution },
      { key: "higherGrossMargin", label: "Expanding / Durable Gross Margin", cat: "Efficiency", pass: !!p.higherGrossMargin },
      { key: "higherAssetTurnover", label: "Improving Asset Turnover", cat: "Efficiency", pass: !!p.higherAssetTurnover }
    ];
    const score = items.filter(i => i.pass).length;
    const tier = score >= 7 ? "Fortress" : score >= 5 ? "Healthy" : "Watch";
    return { score, items, tier };
  }

  function evaluateLynch(stock, livePrice) {
    const pe = stock.eps > 0 ? livePrice / stock.eps : 999;
    const growthPlusYield = stock.epsGrowth5Y + stock.dividendYieldPct;
    const peg = stock.epsGrowth5Y > 0 ? pe / stock.epsGrowth5Y : 99;
    const pegy = growthPlusYield > 0 ? pe / growthPlusYield : 99;
    const fairValue = stock.eps * clamp(growthPlusYield, 5, 35);
    let verdict = "Fairly Priced GARP";
    if (peg <= 1.1) verdict = "Attractive GARP Bargain";
    else if (peg > 2.2) verdict = "Rich Multiple — Future Execution Priced In";
    return { pe, peg, pegy, fairValue, category: stock.lynchType, verdict };
  }

  function evaluateMagicFormula(stock, livePrice) {
    const pe = stock.eps > 0 ? livePrice / stock.eps : 999;
    const earningsYield = pe > 0 ? (100 / pe) : 0;
    const roc = stock.roicPct;
    // Normalized 0-100 Quality+Value blend
    const rocScore = clamp((roc / 50) * 60, 0, 60);
    const eyScore = clamp((earningsYield / 8) * 40, 0, 40);
    const score = Math.round(rocScore + eyScore);
    return { earningsYield, roc, score };
  }

  function evaluateCoffeeCan(stock) {
    const checks = [
      { label: "High Capital Efficiency (ROIC/ROCE >= 15%)", pass: stock.roicPct >= 15 || (stock.isFinancial && stock.roePct >= 14), val: `${stock.roicPct.toFixed(1)}%` },
      { label: "Structural Growth (5Y Sales CAGR >= 10%)", pass: stock.revGrowth5Y >= 10, val: `${stock.revGrowth5Y.toFixed(1)}%` },
      { label: "Cash-Backed Earnings (CFO > Net Income)", pass: !!stock.piotroski?.cfoAboveNetIncome, val: stock.piotroski?.cfoAboveNetIncome ? "Clean" : "Check" },
      { label: "Conservative Leverage (D/E <= 0.6x or Bank)", pass: stock.isFinancial || stock.debtToEquity <= 0.65, val: `${stock.debtToEquity.toFixed(2)}x` }
    ];
    const score = checks.filter(c => c.pass).length;
    return { checks, score, passedAll: score >= 3 };
  }

  function computeDCF(baseCashPerShare, livePrice, growth5Y, terminalGrowth, discountRate, mosPct) {
    const g1 = growth5Y / 100;
    const tg = terminalGrowth / 100;
    const r = Math.max(discountRate / 100, tg + 0.015);
    let pvSum = 0;
    let cf = Math.max(baseCashPerShare, 0.01);
    const cashFlows = [];

    for (let yr = 1; yr <= 10; yr++) {
      const yrGrowth = yr <= 5 ? g1 : g1 + ((tg - g1) * (yr - 5)) / 5;
      cf = cf * (1 + yrGrowth);
      const pv = cf / Math.pow(1 + r, yr);
      pvSum += pv;
      cashFlows.push({ yr, cf, pv, yrGrowth: yrGrowth * 100 });
    }
    const terminalVal = (cf * (1 + tg)) / (r - tg);
    const pvTerminal = terminalVal / Math.pow(1 + r, 10);
    const intrinsicValue = pvSum + pvTerminal;
    const buyTarget = intrinsicValue * (1 - mosPct / 100);
    const upsidePct = livePrice > 0 ? ((intrinsicValue - livePrice) / livePrice) * 100 : 0;

    return { intrinsicValue, buyTarget, upsidePct, pvOperating: pvSum, pvTerminal, cashFlows };
  }

  function solveReverseDCF(baseCashPerShare, livePrice, terminalGrowth, discountRate) {
    if (baseCashPerShare <= 0 || livePrice <= 0) return null;
    let lo = -10;
    let hi = 55;
    for (let iter = 0; iter < 32; iter++) {
      const mid = (lo + hi) / 2;
      const res = computeDCF(baseCashPerShare, livePrice, mid, terminalGrowth, discountRate, 0);
      if (res.intrinsicValue < livePrice) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  function computeConvictionRadar(stock, livePrice, tech) {
    const graham = evaluateGraham(stock, livePrice);
    const piotroski = evaluatePiotroski(stock);
    const lynch = evaluateLynch(stock, livePrice);

    const moatScore = clamp(Math.round((stock.roicPct * 1.1) + (stock.opMarginPct * 0.65)), 20, 99);
    const valScore = clamp(Math.round(55 + clamp(graham.mosPct, -40, 40) * 0.8 + (lynch.peg < 1.3 ? 18 : lynch.peg > 2.5 ? -15 : 0)), 12, 98);
    const balanceScore = clamp(Math.round((stock.isFinancial ? 75 : 88 - stock.debtToEquity * 25) + (stock.currentRatio >= 1.5 ? 10 : 0)), 25, 98);
    const growthScore = clamp(Math.round(35 + stock.revGrowth5Y * 1.8 + stock.epsGrowth5Y * 1.2), 20, 99);
    const cashScore = clamp(Math.round((piotroski.score / 9) * 80 + stock.fcfYieldPct * 4), 25, 99);
    const techScore = tech ? tech.techScore : 55;

    const composite = Math.round((moatScore * 0.22 + valScore * 0.18 + balanceScore * 0.16 + growthScore * 0.18 + cashScore * 0.14 + techScore * 0.12));

    return {
      composite,
      axes: [
        { label: "Moat & ROIC", val: moatScore },
        { label: "Valuation MoS", val: valScore },
        { label: "Balance Sheet", val: balanceScore },
        { label: "Growth Runway", val: growthScore },
        { label: "Cash & F-Score", val: cashScore },
        { label: "Technical Stage", val: techScore }
      ]
    };
  }

  // Mutual Fund & Risk-Adjusted Return Metrics from weekly NAV/Price series
  function computeFundRiskMetrics(series, benchmarkSeries, rfAnnualPct = 4.5) {
    if (!series || series.length < 20) return null;
    const dates = series.map(p => p.d);
    const vals = series.map(p => safeNum(p.nav ?? p.ac ?? p.c));
    const n = vals.length;
    const lastDateMs = dateToMs(dates[n - 1]);

    function getLookbackCagr(years) {
      const targetMs = lastDateMs - years * 365.25 * 86400000;
      let startIdx = -1;
      let bestDiff = Infinity;
      for (let i = 0; i < n; i++) {
        const diff = Math.abs(dateToMs(dates[i]) - targetMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          startIdx = i;
        }
      }
      if (startIdx < 0 || startIdx >= n - 2 || bestDiff > 45 * 86400000) return null;
      const actualYears = (lastDateMs - dateToMs(dates[startIdx])) / (365.25 * 86400000);
      if (actualYears < 0.4 || vals[startIdx] <= 0) return null;
      return (Math.pow(vals[n - 1] / vals[startIdx], 1 / actualYears) - 1) * 100;
    }

    const cagr1Y = getLookbackCagr(1);
    const cagr3Y = getLookbackCagr(3);
    const cagr5Y = getLookbackCagr(5);

    // Weekly returns (last 3 years ~ 156 weeks or max available)
    const startW = Math.max(1, n - 157);
    const benchAligned = alignBenchmark(dates, benchmarkSeries);
    const weeklyRets = [];
    const benchRets = [];
    for (let i = startW; i < n; i++) {
      if (vals[i - 1] > 0) {
        const rA = vals[i] / vals[i - 1] - 1;
        weeklyRets.push(rA);
        if (benchAligned[i] && benchAligned[i - 1] && benchAligned[i - 1] > 0) {
          benchRets.push(benchAligned[i] / benchAligned[i - 1] - 1);
        } else {
          benchRets.push(null);
        }
      }
    }

    const meanA = weeklyRets.reduce((a, b) => a + b, 0) / weeklyRets.length;
    const varA = weeklyRets.reduce((a, b) => a + Math.pow(b - meanA, 2), 0) / Math.max(1, weeklyRets.length - 1);
    const volAnnualPct = Math.sqrt(varA) * Math.sqrt(52) * 100;

    const rfWeekly = Math.pow(1 + rfAnnualPct / 100, 1 / 52) - 1;
    const annRet = (Math.pow(1 + meanA, 52) - 1) * 100;
    const sharpe = volAnnualPct > 0 ? (annRet - rfAnnualPct) / volAnnualPct : 0;

    // Sortino Ratio (downside deviation relative to rfWeekly)
    const downsideSq = weeklyRets.reduce((acc, r) => acc + (r < rfWeekly ? Math.pow(r - rfWeekly, 2) : 0), 0) / Math.max(1, weeklyRets.length);
    const downsideDevAnn = Math.sqrt(downsideSq) * Math.sqrt(52) * 100;
    const sortino = downsideDevAnn > 0 ? (annRet - rfAnnualPct) / downsideDevAnn : 0;

    // Beta, Alpha, Upside & Downside Capture vs Benchmark
    const paired = [];
    for (let i = 0; i < weeklyRets.length; i++) {
      if (benchRets[i] !== null) paired.push({ a: weeklyRets[i], b: benchRets[i] });
    }
    let beta = 1.0;
    let alphaPct = 0;
    let upsideCapture = 100;
    let downsideCapture = 100;

    if (paired.length >= 26) {
      const mA = paired.reduce((s, p) => s + p.a, 0) / paired.length;
      const mB = paired.reduce((s, p) => s + p.b, 0) / paired.length;
      let cov = 0;
      let varB = 0;
      for (const p of paired) {
        cov += (p.a - mA) * (p.b - mB);
        varB += Math.pow(p.b - mB, 2);
      }
      beta = varB > 0 ? cov / varB : 1.0;
      const annB = (Math.pow(1 + mB, 52) - 1) * 100;
      const annAPaired = (Math.pow(1 + mA, 52) - 1) * 100;
      alphaPct = annAPaired - (rfAnnualPct + beta * (annB - rfAnnualPct));

      // Up / Down market capture ratios
      const upWeeks = paired.filter(p => p.b > 0);
      const downWeeks = paired.filter(p => p.b < 0);
      if (upWeeks.length > 5) {
        const upA = upWeeks.reduce((s, p) => s * (1 + p.a), 1) - 1;
        const upB = upWeeks.reduce((s, p) => s * (1 + p.b), 1) - 1;
        upsideCapture = upB !== 0 ? (upA / upB) * 100 : 100;
      }
      if (downWeeks.length > 5) {
        const dnA = downWeeks.reduce((s, p) => s * (1 + p.a), 1) - 1;
        const dnB = downWeeks.reduce((s, p) => s * (1 + p.b), 1) - 1;
        downsideCapture = dnB !== 0 ? (dnA / dnB) * 100 : 100;
      }
    }

    const dd = computeDrawdownSeries(vals);

    return {
      cagr1Y,
      cagr3Y,
      cagr5Y,
      volAnnualPct,
      sharpe,
      sortino,
      beta,
      alphaPct,
      upsideCapture,
      downsideCapture,
      maxDD: dd.maxDD,
      currentDD: dd.currentDD
    };
  }

  // Rolling Returns (1Y, 3Y, 5Y) computed across every weekly step
  function computeRollingReturns(series, windowYears = 3) {
    if (!series || series.length < 30) return null;
    const dates = series.map(p => p.d);
    const vals = series.map(p => safeNum(p.nav ?? p.ac ?? p.c));
    const msArr = dates.map(dateToMs);
    const windowMs = windowYears * 365.25 * 86400000;
    const points = [];

    let j = 0;
    for (let i = 0; i < vals.length; i++) {
      const targetStart = msArr[i] - windowMs;
      if (targetStart < msArr[0] - 14 * 86400000) continue;
      while (j + 1 < i && Math.abs(msArr[j + 1] - targetStart) <= Math.abs(msArr[j] - targetStart)) {
        j++;
      }
      const actualYears = (msArr[i] - msArr[j]) / (365.25 * 86400000);
      if (actualYears >= windowYears * 0.9 && vals[j] > 0) {
        const cagr = (Math.pow(vals[i] / vals[j], 1 / actualYears) - 1) * 100;
        points.push({ d: dates[i], cagr });
      }
    }
    if (points.length === 0) return null;
    const sorted = [...points].map(p => p.cagr).sort((a, b) => a - b);
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    const median = sorted[Math.floor(sorted.length / 2)];
    const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    const pctPositive = (sorted.filter(v => v > 0).length / sorted.length) * 100;
    const pctAbove12 = (sorted.filter(v => v >= 12).length / sorted.length) * 100;

    return { windowYears, points, min, max, median, mean, pctPositive, pctAbove12 };
  }

  // Newton-Raphson XIRR solver for irregular cashflows [{ms, amount}] (negative = outflow, positive = final value)
  function computeXIRR(cashflows) {
    if (!cashflows || cashflows.length < 2) return 0;
    const t0 = cashflows[0].ms;
    const yrMs = 365.25 * 86400000;
    let rate = 0.12;
    for (let iter = 0; iter < 60; iter++) {
      let f = 0;
      let df = 0;
      for (const cf of cashflows) {
        const t = (cf.ms - t0) / yrMs;
        const base = Math.max(0.05, 1 + rate);
        f += cf.amount / Math.pow(base, t);
        df -= (t * cf.amount) / Math.pow(base, t + 1);
      }
      if (Math.abs(df) < 1e-9) break;
      const nextRate = rate - f / df;
      if (Math.abs(nextRate - rate) < 1e-6) {
        rate = nextRate;
        break;
      }
      rate = clamp(nextRate, -0.9, 5.0);
    }
    return rate * 100;
  }

  // Historical Monthly SIP Simulator comparing Regular SIP vs Technical Dip-Booster SIP (double down when below 40W SMA / drawdown)
  function simulateHistoricalSIP(series, monthlyAmount = 500, years = 5, dipBoostMultiplier = 1.5, dipThresholdPct = 8) {
    if (!series || series.length < 24) return null;
    const vals = series.map(p => safeNum(p.nav ?? p.ac ?? p.c));
    const sma40W = computeSMA(vals, 40);
    const dd = computeDrawdownSeries(vals);
    const lastMs = dateToMs(series[series.length - 1].d);
    const startMs = lastMs - years * 365.25 * 86400000;

    let regUnits = 0;
    let regInvested = 0;
    let boostUnits = 0;
    let boostInvested = 0;
    const regFlows = [];
    const boostFlows = [];
    const timeline = [];
    let lastMonthKey = "";
    let boostedMonths = 0;

    for (let i = 0; i < series.length; i++) {
      const ms = dateToMs(series[i].d);
      if (ms < startMs) continue;
      const monthKey = series[i].d.slice(0, 7);
      const nav = vals[i];
      if (nav <= 0) continue;

      if (monthKey !== lastMonthKey) {
        lastMonthKey = monthKey;
        regUnits += monthlyAmount / nav;
        regInvested += monthlyAmount;
        regFlows.push({ ms, amount: -monthlyAmount });

        const belowSma = sma40W[i] !== null && nav < sma40W[i];
        const deepDip = dd.ddSeries[i] <= -dipThresholdPct;
        const amt = (belowSma || deepDip) ? monthlyAmount * dipBoostMultiplier : monthlyAmount;
        if (amt > monthlyAmount) boostedMonths++;
        boostUnits += amt / nav;
        boostInvested += amt;
        boostFlows.push({ ms, amount: -amt });
      }
      timeline.push({
        d: series[i].d,
        invested: regInvested,
        regValue: regUnits * nav,
        boostInvested,
        boostValue: boostUnits * nav
      });
    }

    if (timeline.length === 0) return null;
    const finalNav = vals[vals.length - 1];
    const finalMs = dateToMs(series[series.length - 1].d);
    const regFinal = regUnits * finalNav;
    const boostFinal = boostUnits * finalNav;

    regFlows.push({ ms: finalMs, amount: regFinal });
    boostFlows.push({ ms: finalMs, amount: boostFinal });

    return {
      regInvested,
      regFinal,
      regGainPct: regInvested > 0 ? ((regFinal - regInvested) / regInvested) * 100 : 0,
      regXirr: computeXIRR(regFlows),
      boostInvested,
      boostFinal,
      boostGainPct: boostInvested > 0 ? ((boostFinal - boostInvested) / boostInvested) * 100 : 0,
      boostXirr: computeXIRR(boostFlows),
      boostedMonths,
      timeline
    };
  }

  function simulateBogleFeeDrag(initial, monthly, years, grossAnnualPct, erLowPct, erHighPct) {
    const netLow = (grossAnnualPct - erLowPct) / 100;
    const netHigh = (grossAnnualPct - erHighPct) / 100;
    const points = [];
    let balLow = initial;
    let balHigh = initial;
    let contributed = initial;

    points.push({ year: 0, contributed, balLow, balHigh, feeLost: 0 });
    for (let y = 1; y <= years; y++) {
      for (let m = 0; m < 12; m++) {
        balLow = (balLow + monthly) * Math.pow(1 + netLow, 1 / 12);
        balHigh = (balHigh + monthly) * Math.pow(1 + netHigh, 1 / 12);
        contributed += monthly;
      }
      points.push({
        year: y,
        contributed,
        balLow,
        balHigh,
        feeLost: Math.max(0, balLow - balHigh)
      });
    }
    return points;
  }

  return {
    computeSMA,
    computeEMA,
    computeMACD,
    computeRSI,
    alignBenchmark,
    computeDrawdownSeries,
    computeTechnicals,
    evaluateGraham,
    evaluatePiotroski,
    evaluateLynch,
    evaluateMagicFormula,
    evaluateCoffeeCan,
    computeDCF,
    solveReverseDCF,
    computeConvictionRadar,
    computeFundRiskMetrics,
    computeRollingReturns,
    simulateHistoricalSIP,
    simulateBogleFeeDrag
  };
})();
