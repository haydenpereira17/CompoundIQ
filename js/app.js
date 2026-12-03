// Main Application Controller for CompoundIQ
(function () {
  "use strict";

  const SNAP = window.MARKET_SNAPSHOT || { stocksAndEtfs: {}, mutualFunds: {} };
  const DATA = window.UNIVERSE_DATA;
  const A = window.Analytics;
  const C = window.Charts;

  const STORAGE_KEYS = {
    fisher: "compoundiq_fisher_v1",
    journal: "compoundiq_journal_v1",
    portfolio: "compoundiq_portfolio_v1"
  };

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtMoney(val, currency = "USD") {
    if (val === null || val === undefined || !Number.isFinite(val)) return "—";
    const sym = currency === "INR" ? "₹" : "$";
    if (Math.abs(val) >= 1e7 && currency === "INR") return sym + (val / 1e7).toFixed(2) + " Cr";
    if (Math.abs(val) >= 1e5 && currency === "INR") return sym + (val / 1e5).toFixed(2) + " L";
    if (Math.abs(val) >= 1e6) return sym + (val / 1e6).toFixed(2) + "M";
    if (Math.abs(val) >= 1000) return sym + val.toLocaleString(undefined, { maximumFractionDigits: 2 });
    return sym + val.toFixed(2);
  }

  function fmtPct(v, showPlus = true) {
    if (v === null || v === undefined || !Number.isFinite(v)) return "—";
    return (showPlus && v > 0 ? "+" : "") + v.toFixed(1) + "%";
  }

  function loadStore(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveStore(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  }

  const state = {
    activeView: "deck",
    liveMode: false,
    deck: {
      assetMode: "stocks",
      market: "ALL",
      lens: "all",
      sort: "conviction"
    },
    stock: {
      symbol: "MSFT",
      timeframeWeeks: 265,
      subPanel: "macd",
      showSma10: true,
      showSma40: true,
      subTab: "frameworks",
      dcf: { growth5Y: 13.5, terminalGrowth: 3.5, discountRate: 9.0, mosPct: 20 }
    },
    fund: {
      fundId: "122639",
      timeframeWeeks: 365,
      subPanel: "drawdown",
      subTab: "rolling",
      rollingYr: 3,
      sip: { monthly: 10000, years: 5, boostMult: 1.5, dipPct: 8 },
      fee: { initial: 500000, monthly: 10000, years: 25, gross: 11.5, erLow: 0.05, erHigh: 1.35 },
      peerId: "120716"
    },
    customStocks: {},
    customFunds: {},
    fisherScores: loadStore(STORAGE_KEYS.fisher, {}),
    journal: loadStore(STORAGE_KEYS.journal, [
      { id: "init1", symbol: "MSFT", date: "2026-12-01", thesis: "Core enterprise AI & cloud compounder. Hold unless ROIC falls below 18% or Azure structural share erodes." },
      { id: "init2", symbol: "122639", date: "2026-12-01", thesis: "PPFAS Flexi Cap: Global tech + Indian value core. Continue monthly SIP and boost during >10% drawdowns." }
    ]),
    portfolio: loadStore(STORAGE_KEYS.portfolio, {
      capital: 100000,
      holdings: [
        { id: "VOO", kind: "fund", weight: 35 },
        { id: "122639", kind: "fund", weight: 25 },
        { id: "MSFT", kind: "stock", weight: 15 },
        { id: "BRK-B", kind: "stock", weight: 15 },
        { id: "TCS.NS", kind: "stock", weight: 10 }
      ]
    })
  };

  // ==================== DATA ACCESSORS ====================
  function getBenchmarkSeries(benchSymbol) {
    return SNAP.stocksAndEtfs[benchSymbol]?.series || SNAP.stocksAndEtfs["^GSPC"]?.series || [];
  }

  function getStockRecord(symbol) {
    const curated = DATA.stocks.find(s => s.symbol === symbol);
    const custom = state.customStocks[symbol];
    const snap = SNAP.stocksAndEtfs[symbol];
    const base = curated || custom;
    if (!base) return null;

    const series = (custom?.liveSeries) || (snap?.series) || [];
    const livePrice = custom?.livePrice ?? snap?.price ?? (series.length ? series[series.length - 1].c : 100);
    const bench = getBenchmarkSeries(base.benchmark);
    const tech = A.computeTechnicals(series, bench);
    const graham = A.evaluateGraham(base, livePrice);
    const piotroski = A.evaluatePiotroski(base);
    const lynch = A.evaluateLynch(base, livePrice);
    const magic = A.evaluateMagicFormula(base, livePrice);
    const coffee = A.evaluateCoffeeCan(base);
    const radar = A.computeConvictionRadar(base, livePrice, tech);

    return {
      stock: base,
      isCustom: !curated,
      series,
      livePrice,
      high52: custom?.high52 ?? snap?.high52 ?? tech?.high52 ?? livePrice,
      low52: custom?.low52 ?? snap?.low52 ?? tech?.low52 ?? livePrice,
      tech,
      graham,
      piotroski,
      lynch,
      magic,
      coffee,
      radar
    };
  }

  function getFundRecord(fundId) {
    const curated = DATA.mutualFunds.find(f => f.id === fundId);
    const custom = state.customFunds[fundId];
    const meta = curated || custom;
    if (!meta) return null;

    let series = [];
    let latestVal = 0;
    let latestDate = "";

    if (custom?.liveSeries) {
      series = custom.liveSeries;
      latestVal = custom.latestVal;
      latestDate = custom.latestDate;
    } else if (meta.type === "AMFI_MF") {
      const mSnap = SNAP.mutualFunds[meta.id];
      series = mSnap?.series || [];
      latestVal = mSnap?.latestNav || (series.length ? series[series.length - 1].nav : 0);
      latestDate = mSnap?.latestDate || (series.length ? series[series.length - 1].d : "");
    } else {
      const ySnap = SNAP.stocksAndEtfs[meta.id];
      series = ySnap?.series || [];
      latestVal = ySnap?.price || (series.length ? series[series.length - 1].c : 0);
      latestDate = series.length ? series[series.length - 1].d : "";
    }

    const bench = getBenchmarkSeries(meta.benchmark);
    const tech = A.computeTechnicals(series, bench);
    const rf = meta.market === "IN" ? 6.5 : 4.2;
    const risk = A.computeFundRiskMetrics(series, bench, rf);

    return {
      fund: meta,
      isCustom: !curated,
      series,
      latestVal,
      latestDate,
      tech,
      risk
    };
  }

  // ==================== LIVE API PROXY PROBE & FETCH ====================
  async function probeLiveProxy() {
    const pill = document.getElementById("apiStatusPill");
    const textEl = document.getElementById("apiStatusText");
    if (window.location.protocol === "file:") {
      state.liveMode = false;
      pill.className = "status-pill snapshot";
      textEl.textContent = "LIVE MF · SNAPSHOT";
      pill.title = "Live AMFI Mutual Fund search enabled via CORS. Run start.bat for live Yahoo global equities.";
      return;
    }
    try {
      const r = await fetch("/api/health", { cache: "no-store" });
      if (r.ok) {
        state.liveMode = true;
        pill.className = "status-pill live";
        textEl.textContent = "LIVE PROXY";
        pill.title = "Connected to local live proxy (Yahoo Finance + AMFI MFapi.in)";
        return;
      }
    } catch {}
    state.liveMode = false;
    pill.className = "status-pill snapshot";
    textEl.textContent = "LIVE MF · SNAPSHOT";
    pill.title = "Live AMFI Mutual Funds via CORS + Verified Curated Equities Snapshot.";
  }

  async function loadExternalStock(symbol, nameHint, exchangeHint, sectorHint) {
    if (!state.liveMode) {
      alert("Live external ticker lookup requires running start.bat (local live proxy). Selecting closest curated stock.");
      return;
    }
    const cleanSym = symbol.trim().toUpperCase();
    const existing = DATA.stocks.find(s => s.symbol === cleanSym);
    if (existing) {
      openStock(cleanSym);
      return;
    }
    try {
      const resp = await fetch(`/api/stock?symbol=${encodeURIComponent(cleanSym)}&range=5y&interval=1wk`);
      const json = await resp.json();
      if (json.error || !json.series?.length) throw new Error(json.error || "No data returned");
      const isIndia = cleanSym.endsWith(".NS") || cleanSym.endsWith(".BO") || json.currency === "INR";
      const price = json.price || json.series[json.series.length - 1].c;
      state.customStocks[cleanSym] = {
        symbol: cleanSym,
        name: json.name || nameHint || cleanSym,
        market: isIndia ? "IN" : "US",
        currency: json.currency || (isIndia ? "INR" : "USD"),
        benchmark: isIndia ? "^NSEI" : "^GSPC",
        sector: sectorHint || json.exchange || exchangeHint || "Global Equity",
        marketCapLabel: "External Live",
        marketCapUsdB: 50,
        eps: Number((price / 22).toFixed(2)),
        bvps: Number((price / 4).toFixed(2)),
        fcfPerShare: Number((price / 28).toFixed(2)),
        roePct: 18,
        roicPct: 16,
        opMarginPct: 18,
        fcfYieldPct: 3.5,
        dividendYieldPct: 1.0,
        debtToEquity: 0.4,
        currentRatio: 1.6,
        revGrowth5Y: 12,
        epsGrowth5Y: 14,
        earningsYearsPositive10: 10,
        dividendStreakYrs: 5,
        insiderSkinPct: 5,
        isFinancial: false,
        lynchType: "Stalwart",
        piotroski: {
          positiveROA: true, positiveCFO: true, improvingROA: true, cfoAboveNetIncome: true,
          lowerDebtRatio: true, higherCurrentRatio: true, noDilution: true, higherGrossMargin: true, higherAssetTurnover: false
        },
        moatSummary: `Live price & technical series fetched from Yahoo Finance (${json.exchange || "Global Exchange"}). Customize fundamental ratios above to tailor DCF & Graham scoring.`,
        bullThesis: "Use the Technical Stage panel to verify Stage 2 structure and plug company EPS/ROIC figures above.",
        keyRisks: "External live lookup carries placeholder fundamental ratios until you enter latest reported EPS/ROIC/Debt.",
        dcfDefaults: { growth5Y: 12, terminalGrowth: isIndia ? 4.5 : 3.5, discountRate: isIndia ? 11.5 : 9.0, mosPct: 20 },
        liveSeries: json.series,
        livePrice: price,
        high52: json.high52,
        low52: json.low52
      };
      openStock(cleanSym);
    } catch (err) {
      alert("Could not load live ticker " + cleanSym + ": " + err.message);
    }
  }

  async function loadExternalMF(schemeCode, schemeName) {
    const code = String(schemeCode);
    const existing = DATA.mutualFunds.find(f => f.id === code);
    if (existing) {
      openFund(code);
      return;
    }
    try {
      let json;
      if (state.liveMode) {
        const resp = await fetch(`/api/mf?code=${encodeURIComponent(code)}`);
        json = await resp.json();
      } else {
        // Direct CORS-enabled MFapi.in fetch for static/GitHub Pages hosting
        const resp = await fetch(`https://api.mfapi.in/mf/${encodeURIComponent(code)}`);
        const raw = await resp.json();
        if (!raw.data || !raw.data.length) throw new Error("No NAV history");
        const cutoffMs = Date.now() - 7 * 365.25 * 86400000;
        const chronological = [];
        for (let i = raw.data.length - 1; i >= 0; i--) {
          const parts = raw.data[i].date.split("-");
          if (parts.length !== 3) continue;
          const iso = `${parts[2]}-${parts[1]}-${parts[0]}`;
          const ms = new Date(iso + "T00:00:00Z").getTime();
          if (ms < cutoffMs) continue;
          chronological.push({ d: iso, nav: Number(parseFloat(raw.data[i].nav).toFixed(4)) });
        }
        const weekly = chronological.filter((_, idx) => idx === 0 || idx === chronological.length - 1 || idx % 5 === 0);
        const latest = chronological[chronological.length - 1] || { nav: 0, d: "" };
        json = {
          schemeCode: code,
          schemeName: raw.meta?.scheme_name || schemeName,
          fundHouse: raw.meta?.fund_house || "AMFI Scheme",
          category: raw.meta?.scheme_category || "Indian Mutual Fund",
          latestNav: latest.nav,
          latestDate: latest.d,
          series: weekly
        };
      }
      if (json.error || !json.series?.length) throw new Error(json.error || "No NAV history");
      state.customFunds[code] = {
        id: code,
        type: "AMFI_MF",
        name: json.schemeName || schemeName,
        shortName: (json.schemeName || schemeName).slice(0, 24),
        market: "IN",
        currency: "INR",
        benchmark: "^NSEI",
        category: json.category || "Indian Mutual Fund",
        fundHouse: json.fundHouse || "AMFI Scheme",
        aumLabel: "Live AMFI",
        expenseRatio: 0.75,
        reportedSharpe: null,
        reportedBeta: null,
        reportedAlpha: null,
        manager: "AMFI Live Scheme Data",
        strategy: "Live historical NAV series retrieved directly from AMFI via api.mfapi.in. All CAGR, Sharpe, Sortino, Alpha, Beta, Rolling Returns, and SIP XIRR below are mathematically computed from actual historical NAVs.",
        topHoldings: [],
        sectors: [],
        liveSeries: json.series,
        latestVal: json.latestNav,
        latestDate: json.latestDate
      };
      openFund(code);
    } catch (err) {
      alert("Could not load AMFI scheme " + code + ": " + err.message);
    }
  }

  // ==================== NAVIGATION ====================
  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
    document.getElementById("view-" + viewName)?.classList.add("active");
    document.querySelectorAll("#mainNav .nav-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.view === viewName);
    });
    renderActiveView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openStock(symbol) {
    const rec = getStockRecord(symbol);
    if (!rec) return;
    state.stock.symbol = symbol;
    state.stock.dcf = { ...(rec.stock.dcfDefaults || { growth5Y: 12, terminalGrowth: 3.5, discountRate: 9, mosPct: 20 }) };
    switchView("stock");
  }

  function openFund(fundId) {
    const rec = getFundRecord(fundId);
    if (!rec) return;
    state.fund.fundId = fundId;
    state.fund.sip.monthly = rec.fund.market === "IN" ? 10000 : 500;
    state.fund.fee.initial = rec.fund.market === "IN" ? 500000 : 10000;
    state.fund.fee.monthly = rec.fund.market === "IN" ? 15000 : 500;
    state.fund.fee.erLow = Math.min(0.25, rec.fund.expenseRatio);
    state.fund.peerId = rec.fund.market === "IN"
      ? (fundId === "120716" ? "122639" : "120716")
      : (fundId === "VOO" ? "FCNTX" : "VOO");
    switchView("funds");
  }

  function renderActiveView() {
    if (state.activeView === "deck") renderDeck();
    else if (state.activeView === "stock") renderStockView();
    else if (state.activeView === "funds") renderFundView();
    else if (state.activeView === "portfolio") renderPortfolioView();
    else if (state.activeView === "library") renderLibraryView();
  }

  // ==================== VIEW 1: COMMAND DECK ====================
  function renderDeck() {
    // 1. Render Market Benchmarks (Howard Marks Cycle Pulse)
    const benchEl = document.getElementById("deckBenchmarks");
    const benchList = [
      { sym: "^GSPC", name: "S&P 500", cur: "USD" },
      { sym: "^NSEI", name: "Nifty 50", cur: "INR" }
    ];
    let bullishCount = 0;
    benchEl.innerHTML = benchList.map(b => {
      const snap = SNAP.stocksAndEtfs[b.sym];
      const tech = A.computeTechnicals(snap?.series || [], null);
      if (!tech) return "";
      if (tech.stage === 2) bullishCount++;
      const dist = tech.distFrom40WPct;
      return `
        <div class="bench-mini">
          <div class="bench-mini-top"><span>${b.name}</span><span class="${tech.stage === 2 ? "text-emerald" : "text-amber"}">${tech.stageLabel.split("·")[1]}</span></div>
          <div class="bench-mini-val">${Math.round(tech.price).toLocaleString()}</div>
          <div class="bench-mini-sub mono">${fmtPct(dist)} vs 200D · RSI ${tech.curRsi?.toFixed(0) || "—"}</div>
        </div>
      `;
    }).join("");
    document.getElementById("cycleLabel").textContent = bullishCount === 2 ? "Structural Bull · Selective Valuation" : "Mixed Regime · Patience & MoS";

    // 2. Render Lenses
    const stockLenses = [
      { id: "all", label: "All Compounders" },
      { id: "graham", label: "Graham Value (P/E<=25)" },
      { id: "lynch", label: "Lynch GARP (PEG<=1.6)" },
      { id: "quality", label: "Coffee Can / AKO (ROIC>=20%)" },
      { id: "stage2", label: "Weinstein Stage 2 Leaders" },
      { id: "magic", label: "Magic Formula Top Blend" }
    ];
    const fundLenses = [
      { id: "all", label: "All Curated Funds" },
      { id: "lowcost", label: "Bogle Low-Cost (ER <= 0.30%)" },
      { id: "sharpe", label: "High Risk-Adjusted (Sharpe >= 0.7)" },
      { id: "alpha", label: "Downside Defenders (DD < 20%)" },
      { id: "stage2", label: "Stage 2 Momentum" }
    ];
    const lenses = state.deck.assetMode === "stocks" ? stockLenses : fundLenses;
    if (!lenses.some(l => l.id === state.deck.lens)) state.deck.lens = "all";
    document.getElementById("deckLensBar").innerHTML = `<span class="label-mono" style="margin-right:4px">Book Lens:</span>` +
      lenses.map(l => `<button class="lens-pill ${state.deck.lens === l.id ? "active" : ""}" data-lens="${l.id}">${l.label}</button>`).join("");

    // 3. Populate Sort Options
    const sortSel = document.getElementById("deckSortSelect");
    const sortOpts = state.deck.assetMode === "stocks"
      ? [
          { v: "conviction", t: "Composite Conviction" },
          { v: "roic", t: "ROIC / Capital Efficiency" },
          { v: "pe", t: "Lowest P/E Valuation" },
          { v: "piotroski", t: "Piotroski F-Score" },
          { v: "tech", t: "Weinstein Technical Score" }
        ]
      : [
          { v: "cagr3", t: "3Y CAGR" },
          { v: "sharpe", t: "Sharpe Ratio" },
          { v: "er", t: "Lowest Expense Ratio" },
          { v: "dd", t: "Smallest Max Drawdown" }
        ];
    if (!sortOpts.some(o => o.v === state.deck.sort)) state.deck.sort = sortOpts[0].v;
    sortSel.innerHTML = sortOpts.map(o => `<option value="${o.v}" ${state.deck.sort === o.v ? "selected" : ""}>${o.t}</option>`).join("");

    if (state.deck.assetMode === "stocks") renderDeckStocks();
    else renderDeckFunds();
  }

  function renderDeckStocks() {
    document.getElementById("deckTableTitle").textContent = "Selected Long-Term Equities Matrix";
    document.getElementById("deckTableSub").textContent = "Fundamental Moats + Stan Weinstein Weekly Technical Stage · Click a row to open Lab";
    document.getElementById("deckScatterTitle").textContent = "Capital Efficiency (ROIC) vs. Valuation (P/E)";
    document.getElementById("deckScatterSub").textContent = "Top-left quadrant = High ROIC at Moderate P/E · Bubble size = Market Cap · Click bubble to inspect";

    let records = DATA.stocks
      .filter(s => state.deck.market === "ALL" || s.market === state.deck.market)
      .map(s => getStockRecord(s.symbol))
      .filter(Boolean);

    const lens = state.deck.lens;
    if (lens === "graham") records = records.filter(r => r.graham.pe <= 25 || r.graham.mosPct > -15);
    else if (lens === "lynch") records = records.filter(r => r.lynch.peg <= 1.65);
    else if (lens === "quality") records = records.filter(r => r.stock.roicPct >= 20 && r.coffee.passedAll);
    else if (lens === "stage2") records = records.filter(r => r.tech?.stage === 2);
    else if (lens === "magic") records = records.filter(r => r.magic.score >= 52);

    const sort = state.deck.sort;
    records.sort((a, b) => {
      if (sort === "roic") return b.stock.roicPct - a.stock.roicPct;
      if (sort === "pe") return a.graham.pe - b.graham.pe;
      if (sort === "piotroski") return b.piotroski.score - a.piotroski.score;
      if (sort === "tech") return (b.tech?.techScore || 0) - (a.tech?.techScore || 0);
      return b.radar.composite - a.radar.composite;
    });

    const table = document.getElementById("deckTable");
    table.innerHTML = `
      <thead>
        <tr>
          <th>Company</th>
          <th>Price</th>
          <th>P/E · PEG</th>
          <th>ROIC</th>
          <th>F-Score</th>
          <th>Weinstein Stage</th>
          <th>Conviction</th>
        </tr>
      </thead>
      <tbody>
        ${records.length ? records.map(r => {
          const st = r.tech;
          const badgeCls = st ? `badge-${st.stageBadge}` : "badge-neutral";
          return `
            <tr data-open-stock="${r.stock.symbol}">
              <td>
                <span class="row-title">${esc(r.stock.symbol)} · ${esc(r.stock.name)}</span>
                <span class="row-sub">${esc(r.stock.sector)} · ${r.stock.marketCapLabel}</span>
              </td>
              <td class="mono">${fmtMoney(r.livePrice, r.stock.currency)}</td>
              <td class="mono">${r.graham.pe.toFixed(1)}x <span class="text-muted">/ ${r.lynch.peg.toFixed(2)}</span></td>
              <td class="mono ${r.stock.roicPct >= 20 ? "text-emerald" : ""}">${r.stock.roicPct.toFixed(1)}%</td>
              <td class="mono"><span class="badge ${r.piotroski.score >= 7 ? "badge-bullish" : "badge-gold"}">${r.piotroski.score}/9</span></td>
              <td><span class="badge ${badgeCls}">${st ? st.stageLabel : "—"}</span></td>
              <td class="mono"><strong class="text-gold">${r.radar.composite}</strong>/100</td>
            </tr>
          `;
        }).join("") : `<tr><td colspan="7" class="text-muted" style="text-align:center;padding:24px;">No stocks match this combined Market + Book Lens filter. Switch to "All Compounders" to see all.</td></tr>`}
      </tbody>
    `;

    const stageColor = s => s === 2 ? "#10B981" : s === 1 ? "#38BDF8" : s === 3 ? "#F59E0B" : "#F43F5E";
    const bubbles = records.map(r => ({
      id: r.stock.symbol,
      label: r.stock.symbol.replace(".NS", ""),
      title: `${r.stock.symbol} · ${r.stock.name}`,
      x: Math.min(65, r.graham.pe),
      y: Math.min(95, r.stock.roicPct),
      r: Math.max(9, Math.min(24, Math.sqrt(r.stock.marketCapUsdB) * 0.48)),
      color: stageColor(r.tech?.stage || 1),
      sub1: `P/E: ${r.graham.pe.toFixed(1)}x · ROIC: ${r.stock.roicPct.toFixed(1)}%`,
      sub2: `${r.tech?.stageLabel || ""} · Score ${r.radar.composite}`
    }));

    C.renderBubbleScatter(document.getElementById("deckScatterCanvas"), bubbles, {
      xLabel: "Live P/E Valuation (capped at 65x)",
      yLabel: "Return on Invested Capital (ROIC %)",
      xUnit: "x",
      yUnit: "%",
      sweetSpotLabel: "QUALITY AT REASONABLE PRICE"
    }, sym => openStock(sym));

    document.getElementById("deckScatterLegend").innerHTML = `
      <span class="legend-dot"><i style="background:#10B981"></i>Stage 2 Advancing</span>
      <span class="legend-dot"><i style="background:#38BDF8"></i>Stage 1 Basing</span>
      <span class="legend-dot"><i style="background:#F59E0B"></i>Stage 3 Distribution</span>
      <span class="legend-dot"><i style="background:#F43F5E"></i>Stage 4 Declining</span>
    `;
  }

  function renderDeckFunds() {
    document.getElementById("deckTableTitle").textContent = "Mutual Funds & Core Index ETFs Matrix";
    document.getElementById("deckTableSub").textContent = "Live computed CAGR, Expense Ratio, Sharpe & Max Drawdown · Click a row to open Fund Lab";
    document.getElementById("deckScatterTitle").textContent = "Risk-Return Efficient Frontier (Volatility vs. 3Y CAGR)";
    document.getElementById("deckScatterSub").textContent = "Top-left quadrant = Higher CAGR with Lower Volatility · Color = Sharpe Efficiency";

    let records = DATA.mutualFunds
      .filter(f => state.deck.market === "ALL" || f.market === state.deck.market)
      .map(f => getFundRecord(f.id))
      .filter(Boolean);

    const lens = state.deck.lens;
    if (lens === "lowcost") records = records.filter(r => r.fund.expenseRatio <= 0.30);
    else if (lens === "sharpe") records = records.filter(r => (r.risk?.sharpe || 0) >= 0.7 || (r.fund.reportedSharpe || 0) >= 0.7);
    else if (lens === "alpha") records = records.filter(r => Math.abs(r.risk?.maxDD || -25) < 20);
    else if (lens === "stage2") records = records.filter(r => r.tech?.stage === 2);

    const sort = state.deck.sort;
    records.sort((a, b) => {
      if (sort === "er") return a.fund.expenseRatio - b.fund.expenseRatio;
      if (sort === "sharpe") return (b.risk?.sharpe || 0) - (a.risk?.sharpe || 0);
      if (sort === "dd") return (b.risk?.maxDD || -99) - (a.risk?.maxDD || -99);
      return (b.risk?.cagr3Y || 0) - (a.risk?.cagr3Y || 0);
    });

    const table = document.getElementById("deckTable");
    table.innerHTML = `
      <thead>
        <tr>
          <th>Fund / ETF</th>
          <th>NAV / Price</th>
          <th>Exp Ratio</th>
          <th>3Y CAGR</th>
          <th>5Y CAGR</th>
          <th>Sharpe</th>
          <th>Max DD</th>
        </tr>
      </thead>
      <tbody>
        ${records.length ? records.map(r => `
          <tr data-open-fund="${r.fund.id}">
            <td>
              <span class="row-title">${esc(r.fund.shortName)}</span>
              <span class="row-sub">${esc(r.fund.category)} · ${r.fund.aumLabel}</span>
            </td>
            <td class="mono">${fmtMoney(r.latestVal, r.fund.currency)}</td>
            <td class="mono ${r.fund.expenseRatio <= 0.25 ? "text-emerald" : ""}">${r.fund.expenseRatio.toFixed(2)}%</td>
            <td class="mono text-emerald">${r.risk?.cagr3Y != null ? r.risk.cagr3Y.toFixed(1) + "%" : "—"}</td>
            <td class="mono">${r.risk?.cagr5Y != null ? r.risk.cagr5Y.toFixed(1) + "%" : "—"}</td>
            <td class="mono">${r.risk ? r.risk.sharpe.toFixed(2) : "—"}</td>
            <td class="mono text-rose">${r.risk ? r.risk.maxDD.toFixed(1) + "%" : "—"}</td>
          </tr>
        `).join("") : `<tr><td colspan="7" class="text-muted" style="text-align:center;padding:24px;">No funds match this lens.</td></tr>`}
      </tbody>
    `;

    const shortMap = {
      "122639": "PPFAS Flexi",
      "118989": "HDFC Mid",
      "120716": "UTI Nifty50",
      "118778": "Nippon SC",
      "119835": "SBI Contra",
      "120586": "ICICI LC",
      "VOO": "VOO",
      "FXAIX": "FXAIX",
      "FCNTX": "FCNTX",
      "SCHD": "SCHD"
    };
    const bubbles = records.map(r => {
      const sh = r.risk?.sharpe || 0;
      const color = sh >= 0.85 ? "#10B981" : sh >= 0.5 ? "#38BDF8" : "#F59E0B";
      return {
        id: r.fund.id,
        label: shortMap[r.fund.id] || r.fund.shortName,
        title: r.fund.name,
        x: r.risk?.volAnnualPct || 14,
        y: r.risk?.cagr3Y || 12,
        r: Math.max(10, Math.min(22, 12 + sh * 6)),
        color,
        sub1: `3Y CAGR: ${r.risk?.cagr3Y?.toFixed(1) || "—"}% · Vol: ${r.risk?.volAnnualPct?.toFixed(1) || "—"}%`,
        sub2: `Sharpe: ${sh.toFixed(2)} · ER: ${r.fund.expenseRatio.toFixed(2)}%`
      };
    });

    C.renderBubbleScatter(document.getElementById("deckScatterCanvas"), bubbles, {
      xLabel: "Annualized Volatility (Risk %)",
      yLabel: "3-Year Annualized Return (CAGR %)",
      xUnit: "%",
      yUnit: "%",
      sweetSpotLabel: "EFFICIENT COMPOUNDING"
    }, id => openFund(id));

    document.getElementById("deckScatterLegend").innerHTML = `
      <span class="legend-dot"><i style="background:#10B981"></i>High Sharpe (>= 0.85)</span>
      <span class="legend-dot"><i style="background:#38BDF8"></i>Balanced Sharpe (0.50–0.84)</span>
      <span class="legend-dot"><i style="background:#F59E0B"></i>Higher Beta / Cyclical</span>
    `;
  }

  // ==================== VIEW 2: STOCK ANALYZER ====================
  function renderStockView() {
    const rec = getStockRecord(state.stock.symbol);
    if (!rec) return;
    const { stock, tech, graham, piotroski, lynch, magic, coffee, radar, livePrice, isCustom } = rec;

    // Quick switch pills
    const pills = DATA.stocks.map(s =>
      `<button class="asset-pill ${s.symbol === stock.symbol ? "active" : ""}" data-pick-stock="${s.symbol}">${s.symbol}</button>`
    ).join("") + (isCustom ? `<button class="asset-pill active">${esc(stock.symbol)} (Live)</button>` : "");
    document.getElementById("stockQuickPills").innerHTML = pills;

    // Header details
    document.getElementById("stockName").textContent = stock.name;
    document.getElementById("stockSymbol").textContent = stock.symbol;
    const stBadge = document.getElementById("stockStageBadge");
    stBadge.textContent = tech ? tech.stageLabel : "Stage N/A";
    stBadge.className = "badge badge-" + (tech?.stageBadge || "neutral");
    document.getElementById("stockLynchBadge").textContent = `Lynch: ${stock.lynchType}`;
    document.getElementById("stockMetaLine").textContent = `${stock.sector} · Market Cap: ${stock.marketCapLabel} · Benchmark: ${stock.benchmark}`;
    document.getElementById("stockPrice").textContent = fmtMoney(livePrice, stock.currency);
    document.getElementById("stockPriceMeta").textContent = `52W: ${fmtMoney(rec.low52, stock.currency)} – ${fmtMoney(rec.high52, stock.currency)} · DD ${tech ? tech.currentDD.toFixed(1) + "%" : "—"}`;

    // KPI Strip
    const kpis = [
      { l: "Live P/E Ratio", v: graham.pe.toFixed(1) + "x", s: `PEG: ${lynch.peg.toFixed(2)}x` },
      { l: "ROIC / ROCE", v: stock.roicPct.toFixed(1) + "%", s: `ROE: ${stock.roePct.toFixed(1)}%` },
      { l: "Op Margin", v: stock.opMarginPct.toFixed(1) + "%", s: `FCF Yield: ${stock.fcfYieldPct.toFixed(1)}%` },
      { l: "5Y Sales / EPS", v: `${stock.revGrowth5Y.toFixed(0)}% / ${stock.epsGrowth5Y.toFixed(0)}%`, s: `D/E: ${stock.debtToEquity.toFixed(2)}x` },
      { l: "Graham Number", v: fmtMoney(graham.grahamNumber, stock.currency), s: `MoS: ${fmtPct(graham.mosPct)}` },
      { l: "Piotroski F-Score", v: `${piotroski.score} / 9`, s: `${piotroski.tier} Accounting` }
    ];
    document.getElementById("stockKpiStrip").innerHTML = kpis.map(k => `
      <div class="kpi-tile">
        <div class="kpi-lbl">${k.l}</div>
        <div class="kpi-val">${k.v}</div>
        <div class="kpi-sub">${k.s}</div>
      </div>
    `).join("");

    // Custom External Equity Drawer
    const customDrawer = document.getElementById("customStockDrawer");
    if (isCustom) {
      customDrawer.classList.remove("hidden");
      const fields = [
        { k: "eps", lbl: "TTM EPS", val: stock.eps },
        { k: "bvps", lbl: "Book Value / Sh", val: stock.bvps },
        { k: "fcfPerShare", lbl: "FCF / Share", val: stock.fcfPerShare },
        { k: "roicPct", lbl: "ROIC %", val: stock.roicPct },
        { k: "roePct", lbl: "ROE %", val: stock.roePct },
        { k: "revGrowth5Y", lbl: "5Y Sales CAGR %", val: stock.revGrowth5Y },
        { k: "epsGrowth5Y", lbl: "5Y EPS CAGR %", val: stock.epsGrowth5Y },
        { k: "debtToEquity", lbl: "Debt / Equity", val: stock.debtToEquity }
      ];
      document.getElementById("customFundInputs").innerHTML = fields.map(f => `
        <div class="mini-field">
          <label>${f.lbl}</label>
          <input type="number" step="0.1" data-custom-key="${f.k}" value="${f.val}" />
        </div>
      `).join("");
    } else {
      customDrawer.classList.add("hidden");
    }

    // Technical Stage Chart & Summary
    document.getElementById("stockStageVerdict").textContent = tech ? tech.stageVerdict : "Insufficient price points.";
    if (tech) {
      C.renderTechnicalChart(document.getElementById("stockTechCanvas"), tech, {
        rangeWeeks: state.stock.timeframeWeeks,
        subPanel: state.stock.subPanel,
        showSma10: state.stock.showSma10,
        showSma40: state.stock.showSma40,
        currency: stock.currency,
        tooltipEl: document.getElementById("stockChartHud")
      });

      const techCards = [
        { l: "vs 200D (40W) SMA", v: fmtPct(tech.distFrom40WPct), c: tech.distFrom40WPct >= 0 ? "text-emerald" : "text-rose" },
        { l: "30W SMA Slope", v: fmtPct(tech.sma30SlopePct), c: tech.sma30SlopePct > 0.3 ? "text-emerald" : "text-amber" },
        { l: "13W Rel Strength", v: fmtPct(tech.rsSlope13W), c: tech.rsSlope13W >= 0 ? "text-emerald" : "text-rose" },
        { l: "MA Cross / RSI", v: `${tech.goldenCross ? "Golden" : "Death"} · ${tech.curRsi?.toFixed(0) || "—"}`, c: tech.goldenCross ? "text-cyan" : "text-rose" }
      ];
      document.getElementById("stockTechSummary").innerHTML = techCards.map(tc => `
        <div class="tech-mini">
          <div class="kpi-lbl">${tc.l}</div>
          <div class="mono ${tc.c}" style="font-weight:700;font-size:13.5px;margin-top:2px;">${tc.v}</div>
        </div>
      `).join("");
    }

    // Radar & Moat Box
    document.getElementById("stockCompositeOrb").textContent = radar.composite;
    document.getElementById("stockRadarWrap").innerHTML = C.renderRadarSVG(radar.axes);
    document.getElementById("stockThesisBox").innerHTML = `
      <p><strong>Economic Moat:</strong> ${esc(stock.moatSummary)}</p>
      <p><strong>Bull Case:</strong> ${esc(stock.bullThesis)}</p>
      <p><strong>Key Long-Term Risk:</strong> <span class="text-rose">${esc(stock.keyRisks)}</span></p>
    `;

    // Book Frameworks Tab
    document.getElementById("stockFrameworksGrid").innerHTML = `
      <div class="fw-card">
        <div class="fw-head">
          <div><div class="fw-author">Benjamin Graham · The Intelligent Investor</div><div class="fw-title">Defensive Value &amp; Graham Number</div></div>
          <span class="badge badge-gold">${graham.passed}/${graham.total} Rules</span>
        </div>
        <div class="check-list">
          ${graham.criteria.map(c => `
            <div class="check-row">
              <span>${c.label} <span class="text-muted">(${c.detail})</span></span>
              <span class="${c.pass ? "check-pass" : "check-fail"}">${c.pass ? "PASS" : "MISS"}</span>
            </div>
          `).join("")}
        </div>
      </div>

      <div class="fw-card">
        <div class="fw-head">
          <div><div class="fw-author">Joseph Piotroski · Financial Forensic Score</div><div class="fw-title">Piotroski 9-Point F-Score</div></div>
          <span class="badge ${piotroski.score >= 7 ? "badge-bullish" : "badge-gold"}">${piotroski.score}/9 · ${piotroski.tier}</span>
        </div>
        <div class="piotroski-pills">
          ${piotroski.items.map(it => `
            <div class="pio-pill ${it.pass ? "pass" : "fail"}">
              <strong>${it.pass ? "✓" : "✕"}</strong> ${it.label}
            </div>
          `).join("")}
        </div>
      </div>

      <div class="fw-card">
        <div class="fw-head">
          <div><div class="fw-author">Peter Lynch &amp; Joel Greenblatt</div><div class="fw-title">GARP (PEG) &amp; Magic Formula</div></div>
          <span class="badge badge-neutral">Magic Blend: ${magic.score}/100</span>
        </div>
        <div class="check-list">
          <div class="check-row"><span>Lynch Story Category</span><strong class="text-cyan">${lynch.category}</strong></div>
          <div class="check-row"><span>PEG Ratio (P/E ÷ 5Y EPS Growth)</span><strong class="${lynch.peg <= 1.4 ? "text-emerald" : "text-amber"}">${lynch.peg.toFixed(2)}x</strong></div>
          <div class="check-row"><span>Lynch Fair Value (EPS × Growth+Yield)</span><strong>${fmtMoney(lynch.fairValue, stock.currency)}</strong></div>
          <div class="check-row"><span>Greenblatt Return on Capital (ROIC)</span><strong class="text-emerald">${magic.roc.toFixed(1)}%</strong></div>
          <div class="check-row"><span>Greenblatt Earnings Yield (E/P)</span><strong>${magic.earningsYield.toFixed(2)}%</strong></div>
        </div>
      </div>

      <div class="fw-card">
        <div class="fw-head">
          <div><div class="fw-author">Saurabh Mukherjea &amp; AKO Capital</div><div class="fw-title">Coffee Can &amp; Quality Compounding</div></div>
          <span class="badge ${coffee.passedAll ? "badge-bullish" : "badge-warning"}">${coffee.score}/4 Pillars</span>
        </div>
        <div class="check-list">
          ${coffee.checks.map(c => `
            <div class="check-row">
              <span>${c.label} <span class="text-muted">(${c.val})</span></span>
              <span class="${c.pass ? "check-pass" : "check-fail"}">${c.pass ? "PASS" : "MISS"}</span>
            </div>
          `).join("")}
          <div class="check-row"><span>Insider / Promoter Skin-in-the-Game</span><strong class="text-gold">${stock.insiderSkinPct.toFixed(1)}%</strong></div>
        </div>
      </div>
    `;

    // DCF Tab
    renderDCF(rec);
    // Fisher Tab
    renderFisherChecklist(stock);
  }

  function renderDCF(rec) {
    const { stock, livePrice } = rec;
    const dcfCfg = state.stock.dcf;
    const baseCF = stock.fcfPerShare > 0 ? stock.fcfPerShare : stock.eps * 0.85;
    const sliders = [
      { key: "growth5Y", label: "Years 1–5 Cash Flow CAGR", min: 2, max: 35, step: 0.5, unit: "%" },
      { key: "terminalGrowth", label: "Terminal Perpetual Growth", min: 1.5, max: 6.5, step: 0.25, unit: "%" },
      { key: "discountRate", label: "Required Return / WACC Hurdle", min: 6.5, max: 16, step: 0.25, unit: "%" },
      { key: "mosPct", label: "Seth Klarman Margin of Safety", min: 0, max: 45, step: 5, unit: "%" }
    ];

    const sliderEl = document.getElementById("dcfSliders");
    if (!sliderEl.dataset.boundSymbol || sliderEl.dataset.boundSymbol !== stock.symbol) {
      sliderEl.dataset.boundSymbol = stock.symbol;
      sliderEl.innerHTML = sliders.map(s => `
        <div class="slider-item">
          <label><span>${s.label}</span><strong id="dcfVal-${s.key}">${dcfCfg[s.key]}${s.unit}</strong></label>
          <input type="range" data-dcf-key="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${dcfCfg[s.key]}" />
        </div>
      `).join("");
    }

    const res = A.computeDCF(baseCF, livePrice, dcfCfg.growth5Y, dcfCfg.terminalGrowth, dcfCfg.discountRate, dcfCfg.mosPct);
    const impliedGrowth = A.solveReverseDCF(baseCF, livePrice, dcfCfg.terminalGrowth, dcfCfg.discountRate);
    const pinPct = Math.max(4, Math.min(96, 50 - res.upsidePct * 0.7));

    document.getElementById("dcfResultsBox").innerHTML = `
      <div class="dcf-hero-nums">
        <div class="dcf-box">
          <div class="kpi-lbl">Intrinsic Value / Sh</div>
          <div class="kpi-val text-gold">${fmtMoney(res.intrinsicValue, stock.currency)}</div>
          <div class="kpi-sub">Base CF: ${fmtMoney(baseCF, stock.currency)}/sh</div>
        </div>
        <div class="dcf-box">
          <div class="kpi-lbl">Klarman Buy Target</div>
          <div class="kpi-val text-emerald">${fmtMoney(res.buyTarget, stock.currency)}</div>
          <div class="kpi-sub">After ${dcfCfg.mosPct}% Margin of Safety</div>
        </div>
        <div class="dcf-box">
          <div class="kpi-lbl">Market vs. Intrinsic</div>
          <div class="kpi-val ${res.upsidePct >= 0 ? "text-emerald" : "text-rose"}">${fmtPct(res.upsidePct)}</div>
          <div class="kpi-sub">Current: ${fmtMoney(livePrice, stock.currency)}</div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-muted)">
        <span>Undervalued / Margin of Safety</span><span>Fair Value</span><span>Priced for Perfection</span>
      </div>
      <div class="val-meter-track">
        <div class="val-meter-pin" style="left:${pinPct}%"></div>
      </div>

      <div class="reverse-dcf-banner">
        <strong>Reverse DCF ("What is Mr. Market pricing in?"):</strong> At a ${dcfCfg.discountRate}% hurdle rate, the current price of <strong>${fmtMoney(livePrice, stock.currency)}</strong> implies <strong>${impliedGrowth !== null ? impliedGrowth.toFixed(1) + "%" : "—"}</strong> annual FCF growth for the next 5 years (historical 5Y sales growth: ${stock.revGrowth5Y.toFixed(1)}%).
      </div>
    `;
  }

  function renderFisherChecklist(stock) {
    document.getElementById("fisherStockTitle").textContent = `${stock.name} (${stock.symbol})`;
    const saved = state.fisherScores[stock.symbol] || {};
    let total = 0;
    const grid = document.getElementById("fisherChecklistGrid");
    grid.innerHTML = DATA.fisherChecklist.map((item, idx) => {
      const val = saved[item.id] ?? (stock.roicPct >= 25 ? 4 : 3);
      total += val;
      return `
        <div class="fisher-item">
          <div>
            <div class="fisher-item-title">${idx + 1}. ${item.title}</div>
            <div class="fisher-item-prompt">${item.prompt}</div>
          </div>
          <div class="rating-dots">
            ${[1, 2, 3, 4, 5].map(n => `<button class="rate-btn ${val === n ? "active" : ""}" data-fisher-id="${item.id}" data-val="${n}">${n}</button>`).join("")}
          </div>
        </div>
      `;
    }).join("");
    document.getElementById("fisherScoreSummary").textContent = `Qualitative Moat Score: ${total} / 75`;
  }

  // ==================== VIEW 3: MUTUAL FUND LAB ====================
  function renderFundView() {
    const rec = getFundRecord(state.fund.fundId);
    if (!rec) return;
    const { fund, series, latestVal, latestDate, tech, risk, isCustom } = rec;

    const pills = DATA.mutualFunds.map(f =>
      `<button class="asset-pill ${f.id === fund.id ? "active" : ""}" data-pick-fund="${f.id}">${f.shortName}</button>`
    ).join("") + (isCustom ? `<button class="asset-pill active">${esc(fund.shortName)} (AMFI Live)</button>` : "");
    document.getElementById("fundQuickPills").innerHTML = pills;

    document.getElementById("fundName").textContent = fund.name;
    document.getElementById("fundCodeBadge").textContent = fund.type === "AMFI_MF" ? `AMFI #${fund.id}` : fund.id;
    document.getElementById("fundCatBadge").textContent = fund.category;
    document.getElementById("fundMetaLine").textContent = `${fund.fundHouse} · Manager: ${fund.manager} · AUM: ${fund.aumLabel} · Benchmark: ${fund.benchmark}`;
    document.getElementById("fundNavBig").textContent = fmtMoney(latestVal, fund.currency);
    document.getElementById("fundNavMeta").textContent = `Latest NAV/Price (${latestDate}) · Drawdown: ${tech ? tech.currentDD.toFixed(1) + "%" : "—"}`;

    const kpis = [
      { l: "1Y / 3Y / 5Y CAGR", v: `${risk?.cagr1Y?.toFixed(1) ?? "—"}% / ${risk?.cagr3Y?.toFixed(1) ?? "—"}% / ${risk?.cagr5Y?.toFixed(1) ?? "—"}%`, s: "Computed from actual NAVs" },
      { l: "Expense Ratio", v: fund.expenseRatio.toFixed(2) + "%", s: fund.expenseRatio <= 0.25 ? "Bogle Ultra Low-Cost" : "Active Direct Plan" },
      { l: "Sharpe / Sortino", v: `${risk ? risk.sharpe.toFixed(2) : "—"} / ${risk ? risk.sortino.toFixed(2) : "—"}`, s: "3Y Risk-Adjusted Return" },
      { l: "Alpha / Beta", v: `${risk ? fmtPct(risk.alphaPct) : "—"} / ${risk ? risk.beta.toFixed(2) : "—"}`, s: `vs ${fund.benchmark}` },
      { l: "Up / Down Capture", v: `${risk ? risk.upsideCapture.toFixed(0) : "—"}% / ${risk ? risk.downsideCapture.toFixed(0) : "—"}%`, s: "Bull / Bear Participation" },
      { l: "Max Drawdown", v: risk ? risk.maxDD.toFixed(1) + "%" : "—", s: `Ann Vol: ${risk ? risk.volAnnualPct.toFixed(1) + "%" : "—"}` }
    ];
    document.getElementById("fundKpiStrip").innerHTML = kpis.map(k => `
      <div class="kpi-tile">
        <div class="kpi-lbl">${k.l}</div>
        <div class="kpi-val">${k.v}</div>
        <div class="kpi-sub">${k.s}</div>
      </div>
    `).join("");

    if (tech) {
      C.renderTechnicalChart(document.getElementById("fundTechCanvas"), tech, {
        rangeWeeks: state.fund.timeframeWeeks,
        subPanel: state.fund.subPanel,
        showSma10: true,
        showSma40: true,
        currency: fund.currency,
        tooltipEl: document.getElementById("fundChartHud")
      });
    }

    // Portfolio Anatomy Box
    const holdingsHtml = fund.topHoldings?.length
      ? fund.topHoldings.map(h => `
          <div class="bar-row">
            <span>${esc(h.name)}</span><span class="mono">${h.weight.toFixed(1)}%</span>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, h.weight * 6)}%"></div></div>
          </div>
        `).join("")
      : `<p class="panel-sub">Holdings breakdown is curated for flagship funds; live external AMFI schemes compute full NAV technicals, rolling returns & SIP XIRR dynamically.</p>`;

    const sectorsHtml = fund.sectors?.length
      ? fund.sectors.map(s => `<span class="badge badge-outline">${esc(s.name)} ${s.pct}%</span>`).join(" ")
      : "";

    document.getElementById("fundAnatomyBox").innerHTML = `
      <div class="thesis-box"><p><strong>Investment Mandate:</strong> ${esc(fund.strategy)}</p></div>
      <div>
        <div class="label-mono" style="margin-bottom:8px;">Top Holdings Concentration</div>
        ${holdingsHtml}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">${sectorsHtml}</div>
    `;

    renderRollingSubtab(rec);
    renderSIPSubtab(rec);
    renderCompareSubtab(rec);
    renderFeeDragSubtab(rec);
  }

  function renderRollingSubtab(rec) {
    const rolling = A.computeRollingReturns(rec.series, state.fund.rollingYr);
    if (!rolling) {
      document.getElementById("rollingSummaryLine").textContent = "Not enough history for this rolling window; try 1-Year Rolling.";
      document.getElementById("rollingKpis").innerHTML = "";
      return;
    }
    document.getElementById("rollingSummaryLine").textContent = `${rolling.points.length} overlapping ${rolling.windowYears}-year investment horizons evaluated`;
    document.getElementById("rollingKpis").innerHTML = [
      { l: "Median Rolling CAGR", v: rolling.median.toFixed(1) + "%", c: "text-gold" },
      { l: "Worst Period (Min)", v: rolling.min.toFixed(1) + "%", c: rolling.min >= 0 ? "text-emerald" : "text-rose" },
      { l: "Best Period (Max)", v: rolling.max.toFixed(1) + "%", c: "text-emerald" },
      { l: "Positive Periods", v: rolling.pctPositive.toFixed(0) + "%", c: "text-cyan" },
      { l: "Beat 12% CAGR", v: rolling.pctAbove12.toFixed(0) + "%", c: "text-emerald" }
    ].map(k => `
      <div class="kpi-tile"><div class="kpi-lbl">${k.l}</div><div class="kpi-val ${k.c}">${k.v}</div></div>
    `).join("");

    C.renderRollingChart(document.getElementById("rollingCanvas"), rolling, document.getElementById("rollingHud"));
  }

  function renderSIPSubtab(rec) {
    const { fund, series } = rec;
    const cfg = state.fund.sip;
    const maxM = fund.currency === "INR" ? 100000 : 5000;
    const stepM = fund.currency === "INR" ? 2500 : 100;
    if (cfg.monthly < stepM) cfg.monthly = stepM;
    if (cfg.monthly > maxM) cfg.monthly = maxM;
    const sliderEl = document.getElementById("sipSliders");
    if (!sliderEl.dataset.boundFund || sliderEl.dataset.boundFund !== fund.id) {
      sliderEl.dataset.boundFund = fund.id;
      sliderEl.innerHTML = `
        <div class="slider-item">
          <label><span>Base Monthly SIP</span><strong id="sipVal-monthly">${fmtMoney(cfg.monthly, fund.currency)}</strong></label>
          <input type="range" data-sip-key="monthly" min="${stepM}" max="${maxM}" step="${stepM}" value="${cfg.monthly}" />
        </div>
        <div class="slider-item">
          <label><span>Backtest Horizon</span><strong id="sipVal-years">${cfg.years} Years</strong></label>
          <input type="range" data-sip-key="years" min="2" max="7" step="1" value="${cfg.years}" />
        </div>
        <div class="slider-item">
          <label><span>Technical Dip-Booster Multiplier</span><strong id="sipVal-boostMult">${cfg.boostMult}x</strong></label>
          <input type="range" data-sip-key="boostMult" min="1" max="3" step="0.25" value="${cfg.boostMult}" />
        </div>
        <div class="slider-item">
          <label><span>Drawdown Trigger (or &lt; 200D SMA)</span><strong id="sipVal-dipPct">-${cfg.dipPct}%</strong></label>
          <input type="range" data-sip-key="dipPct" min="3" max="20" step="1" value="${cfg.dipPct}" />
        </div>
      `;
    }

    const sim = A.simulateHistoricalSIP(series, cfg.monthly, cfg.years, cfg.boostMult, cfg.dipPct);
    if (!sim) return;

    document.getElementById("sipKpis").innerHTML = [
      { l: "Regular SIP Corpus", v: fmtMoney(sim.regFinal, fund.currency), s: `Invested ${fmtMoney(sim.regInvested, fund.currency)}`, c: "text-cyan" },
      { l: "Regular SIP XIRR", v: sim.regXirr.toFixed(1) + "%", s: `Gain: ${fmtPct(sim.regGainPct)}`, c: "text-cyan" },
      { l: "Dip-Booster Corpus", v: fmtMoney(sim.boostFinal, fund.currency), s: `${sim.boostedMonths} dip months boosted`, c: "text-emerald" },
      { l: "Dip-Booster XIRR", v: sim.boostXirr.toFixed(1) + "%", s: `Alpha vs Regular: ${fmtPct(sim.boostXirr - sim.regXirr)}`, c: "text-gold" }
    ].map(k => `<div class="kpi-tile"><div class="kpi-lbl">${k.l}</div><div class="kpi-val ${k.c}">${k.v}</div><div class="kpi-sub">${k.s}</div></div>`).join("");

    const rows = sim.timeline.map(t => ({
      label: t.d.slice(0, 7),
      base: t.invested,
      b: t.regValue,
      a: t.boostValue
    }));
    C.renderWealthTrajectory(document.getElementById("sipCanvas"), rows, {
      currencySym: fund.currency === "INR" ? "₹" : "$",
      colorA: "#10B981",
      colorB: "#38BDF8",
      diffFill: "rgba(16, 185, 129, 0.14)"
    });
  }

  function renderCompareSubtab(rec) {
    const peerSel = document.getElementById("comparePeerSelect");
    const peers = DATA.mutualFunds.filter(f => f.id !== rec.fund.id);
    peerSel.innerHTML = peers.map(p => `<option value="${p.id}" ${p.id === state.fund.peerId ? "selected" : ""}>${esc(p.shortName)} (${p.market})</option>`).join("");

    const peerRec = getFundRecord(state.fund.peerId) || getFundRecord(peers[0].id);
    const benchSeries = getBenchmarkSeries(rec.fund.benchmark);

    // Align to overlapping dates (last 3-5 years)
    function normalizeSeries(ser) {
      if (!ser || !ser.length) return [];
      const base = ser[0].nav ?? ser[0].c;
      return ser.map(pt => ({ d: pt.d, v: ((pt.nav ?? pt.c) / base) * 100 }));
    }

    const tail = (arr, n) => arr.slice(Math.max(0, arr.length - n));
    const minLen = Math.min(260, rec.series.length, peerRec?.series.length || 260, benchSeries.length);
    const s1 = normalizeSeries(tail(rec.series, minLen));
    const s2 = peerRec ? normalizeSeries(tail(peerRec.series, minLen)) : [];
    const sB = normalizeSeries(tail(benchSeries, minLen));

    const plotList = [
      { label: rec.fund.shortName, color: "#E5B869", points: s1 },
      ...(s2.length ? [{ label: peerRec.fund.shortName, color: "#38BDF8", points: s2 }] : []),
      { label: rec.fund.benchmark, color: "#94A3B8", dashed: true, points: sB }
    ];
    C.renderComparisonChart(document.getElementById("compareCanvas"), plotList, document.getElementById("compareHud"));

    if (peerRec) {
      document.getElementById("compareMetricsTable").innerHTML = `
        <table class="data-table">
          <thead><tr><th>Metric</th><th>${esc(rec.fund.shortName)}</th><th>${esc(peerRec.fund.shortName)}</th></tr></thead>
          <tbody>
            <tr><td>Expense Ratio</td><td class="mono">${rec.fund.expenseRatio.toFixed(2)}%</td><td class="mono">${peerRec.fund.expenseRatio.toFixed(2)}%</td></tr>
            <tr><td>3Y Annualized CAGR</td><td class="mono text-emerald">${rec.risk?.cagr3Y?.toFixed(1) ?? "—"}%</td><td class="mono text-emerald">${peerRec.risk?.cagr3Y?.toFixed(1) ?? "—"}%</td></tr>
            <tr><td>Sharpe / Sortino</td><td class="mono">${rec.risk?.sharpe.toFixed(2) ?? "—"} / ${rec.risk?.sortino.toFixed(2) ?? "—"}</td><td class="mono">${peerRec.risk?.sharpe.toFixed(2) ?? "—"} / ${peerRec.risk?.sortino.toFixed(2) ?? "—"}</td></tr>
            <tr><td>Upside / Downside Capture</td><td class="mono">${rec.risk?.upsideCapture.toFixed(0) ?? "—"}% / ${rec.risk?.downsideCapture.toFixed(0) ?? "—"}%</td><td class="mono">${peerRec.risk?.upsideCapture.toFixed(0) ?? "—"}% / ${peerRec.risk?.downsideCapture.toFixed(0) ?? "—"}%</td></tr>
            <tr><td>Max Historical Drawdown</td><td class="mono text-rose">${rec.risk?.maxDD.toFixed(1) ?? "—"}%</td><td class="mono text-rose">${peerRec.risk?.maxDD.toFixed(1) ?? "—"}%</td></tr>
          </tbody>
        </table>
      `;
    }
  }

  function renderFeeDragSubtab(rec) {
    const fCfg = state.fund.fee;
    const cur = rec.fund.currency;
    const step = cur === "INR" ? 5000 : 100;
    const maxM = cur === "INR" ? 100000 : 4000;
    if (fCfg.monthly < step) fCfg.monthly = step;
    if (fCfg.monthly > maxM) fCfg.monthly = maxM;
    const sliderEl = document.getElementById("feeSliders");
    if (!sliderEl.dataset.boundCur || sliderEl.dataset.boundCur !== cur) {
      sliderEl.dataset.boundCur = cur;
      sliderEl.innerHTML = `
        <div class="slider-item">
          <label><span>Monthly Contribution</span><strong id="feeVal-monthly">${fmtMoney(fCfg.monthly, cur)}</strong></label>
          <input type="range" data-fee-key="monthly" min="${step}" max="${maxM}" step="${step}" value="${fCfg.monthly}" />
        </div>
        <div class="slider-item">
          <label><span>Compounding Horizon</span><strong id="feeVal-years">${fCfg.years} Years</strong></label>
          <input type="range" data-fee-key="years" min="5" max="35" step="1" value="${fCfg.years}" />
        </div>
        <div class="slider-item">
          <label><span>Gross Market Return</span><strong id="feeVal-gross">${fCfg.gross}%</strong></label>
          <input type="range" data-fee-key="gross" min="6" max="16" step="0.5" value="${fCfg.gross}" />
        </div>
        <div class="slider-item">
          <label><span>Low-Cost Index ER</span><strong id="feeVal-erLow">${fCfg.erLow}%</strong></label>
          <input type="range" data-fee-key="erLow" min="0.01" max="0.5" step="0.02" value="${fCfg.erLow}" />
        </div>
        <div class="slider-item">
          <label><span>High-Fee Active / Regular ER</span><strong id="feeVal-erHigh">${fCfg.erHigh}%</strong></label>
          <input type="range" data-fee-key="erHigh" min="0.5" max="2.5" step="0.05" value="${fCfg.erHigh}" />
        </div>
      `;
    }

    const pts = A.simulateBogleFeeDrag(fCfg.initial, fCfg.monthly, fCfg.years, fCfg.gross, fCfg.erLow, fCfg.erHigh);
    const last = pts[pts.length - 1];
    const dragPct = last.balLow > 0 ? (last.feeLost / last.balLow) * 100 : 0;

    document.getElementById("feeKpis").innerHTML = [
      { l: `Low-Cost (${fCfg.erLow}%) Wealth`, v: fmtMoney(last.balLow, cur), c: "text-emerald" },
      { l: `High-Fee (${fCfg.erHigh}%) Wealth`, v: fmtMoney(last.balHigh, cur), c: "text-cyan" },
      { l: "Wealth Lost to Fees", v: fmtMoney(last.feeLost, cur), c: "text-rose" },
      { l: "% Terminal Wealth Eaten", v: dragPct.toFixed(1) + "%", c: "text-gold" }
    ].map(k => `<div class="kpi-tile"><div class="kpi-lbl">${k.l}</div><div class="kpi-val ${k.c}">${k.v}</div></div>`).join("");

    C.renderWealthTrajectory(document.getElementById("feeCanvas"), pts.map(p => ({
      label: "Yr " + p.year,
      base: p.contributed,
      a: p.balLow,
      b: p.balHigh
    })), {
      currencySym: cur === "INR" ? "₹" : "$",
      colorA: "#10B981",
      colorB: "#F43F5E",
      diffFill: "rgba(244, 63, 94, 0.16)"
    });
  }

  // ==================== VIEW 4: PORTFOLIO ARCHITECT ====================
  function renderPortfolioView() {
    const sel = document.getElementById("portAssetSelect");
    const allOpts = [
      ...DATA.mutualFunds.map(f => ({ id: f.id, kind: "fund", label: `[MF/ETF] ${f.shortName} (${f.market})` })),
      ...DATA.stocks.map(s => ({ id: s.symbol, kind: "stock", label: `[Stock] ${s.symbol} · ${s.name}` }))
    ];
    sel.innerHTML = allOpts.map(o => `<option value="${o.kind}:${o.id}">${esc(o.label)}</option>`).join("");

    const listEl = document.getElementById("portfolioAllocList");
    const totalW = state.portfolio.holdings.reduce((s, h) => s + h.weight, 0) || 1;

    listEl.innerHTML = state.portfolio.holdings.map((h, idx) => {
      const label = h.kind === "stock"
        ? (DATA.stocks.find(s => s.symbol === h.id)?.name || h.id)
        : (DATA.mutualFunds.find(f => f.id === h.id)?.shortName || h.id);
      return `
        <div class="alloc-row">
          <div>
            <div class="row-title">${esc(h.id)}</div>
            <div class="row-sub">${esc(label)}</div>
          </div>
          <input type="range" min="0" max="100" step="5" value="${h.weight}" data-port-idx="${idx}" />
          <div class="mono" style="text-align:right;font-weight:700">${h.weight}%</div>
          <button class="alloc-remove" data-port-del="${idx}" title="Remove">×</button>
        </div>
      `;
    }).join("");

    // Compute blended portfolio stats & normalized historical trajectory
    let weightedBeta = 0, weightedER = 0, weightedCagr = 0, maxDDBlend = 0;
    const seriesList = [];

    for (const h of state.portfolio.holdings) {
      const w = h.weight / totalW;
      if (h.kind === "stock") {
        const rec = getStockRecord(h.id);
        if (!rec) continue;
        const rMetrics = A.computeFundRiskMetrics(rec.series, getBenchmarkSeries(rec.stock.benchmark), 4.5);
        weightedBeta += w * (rMetrics?.beta || 1);
        weightedCagr += w * (rMetrics?.cagr3Y || 12);
        maxDDBlend += w * (rMetrics?.maxDD || -25);
        seriesList.push({ w, series: rec.series });
      } else {
        const rec = getFundRecord(h.id);
        if (!rec) continue;
        weightedBeta += w * (rec.risk?.beta || 1);
        weightedER += w * rec.fund.expenseRatio;
        weightedCagr += w * (rec.risk?.cagr3Y || 12);
        maxDDBlend += w * (rec.risk?.maxDD || -20);
        seriesList.push({ w, series: rec.series });
      }
    }

    document.getElementById("portKpis").innerHTML = [
      { l: "Allocation Sum", v: totalW + "%", c: totalW === 100 ? "text-emerald" : "text-amber" },
      { l: "Blended 3Y CAGR", v: weightedCagr.toFixed(1) + "%", c: "text-emerald" },
      { l: "Blended Beta", v: weightedBeta.toFixed(2), c: "text-cyan" },
      { l: "Blended Expense Ratio", v: weightedER.toFixed(2) + "%", c: "text-gold" }
    ].map(k => `<div class="kpi-tile"><div class="kpi-lbl">${k.l}</div><div class="kpi-val ${k.c}">${k.v}</div></div>`).join("");

    const cap = Number(state.portfolio.capital) || 100000;
    const histLoss = cap * (Math.abs(maxDDBlend) / 100);
    const bear30Loss = cap * 0.30 * Math.min(1.25, Math.max(0.65, weightedBeta));
    const proj10Y = cap * Math.pow(1 + Math.max(0.04, (weightedCagr - weightedER) / 100), 10);

    document.getElementById("portStressCards").innerHTML = `
      <div class="kpi-tile">
        <div class="kpi-lbl">Avg Historical Drawdown Fee</div>
        <div class="kpi-val text-rose">-${fmtMoney(histLoss, "USD")}</div>
        <div class="kpi-sub">Blended DD ~${maxDDBlend.toFixed(1)}%</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-lbl">-30% Market Crash Impact</div>
        <div class="kpi-val text-amber">-${fmtMoney(bear30Loss, "USD")}</div>
        <div class="kpi-sub">Remaining: ${fmtMoney(cap - bear30Loss, "USD")}</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-lbl">10Y Compounded Projection</div>
        <div class="kpi-val text-emerald">${fmtMoney(proj10Y, "USD")}</div>
        <div class="kpi-sub">At net ${(weightedCagr - weightedER).toFixed(1)}% CAGR</div>
      </div>
    `;

    // Build blended normalized 156-week (3Y) equity curve vs S&P 500
    const weeks = 156;
    const portCurve = [];
    if (seriesList.length) {
      for (let i = 0; i < weeks; i++) {
        let sumVal = 0;
        let dateLbl = "";
        for (const item of seriesList) {
          const tailStart = Math.max(0, item.series.length - weeks);
          const idx = Math.min(item.series.length - 1, tailStart + i);
          const startVal = item.series[tailStart]?.nav ?? item.series[tailStart]?.c ?? 1;
          const curVal = item.series[idx]?.nav ?? item.series[idx]?.c ?? startVal;
          dateLbl = item.series[idx]?.d || dateLbl;
          sumVal += item.w * (curVal / startVal) * 100;
        }
        portCurve.push({ d: dateLbl, v: sumVal });
      }
      const sp = getBenchmarkSeries("^GSPC");
      const spTail = sp.slice(Math.max(0, sp.length - weeks));
      const spBase = spTail[0]?.c || 1;
      const spCurve = spTail.map(p => ({ d: p.d, v: (p.c / spBase) * 100 }));
      C.renderComparisonChart(document.getElementById("portfolioCanvas"), [
        { label: "Your Custom Portfolio", color: "#E5B869", points: portCurve },
        { label: "S&P 500 Benchmark", color: "#38BDF8", dashed: true, points: spCurve }
      ], document.getElementById("portfolioHud"));
    }
  }

  // ==================== VIEW 5: MASTERS' LIBRARY ====================
  function renderLibraryView() {
    document.getElementById("booksGrid").innerHTML = DATA.books.map((b, idx) => `
      <article class="book-card">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="label-mono" style="color:${b.color}">${esc(b.pillar)}</span>
            <span class="label-mono">${esc(b.year)}</span>
          </div>
          <h3 class="book-title">${esc(b.title)}</h3>
          <div class="book-author">by ${esc(b.author)}</div>
          <blockquote class="book-quote">"${esc(b.quote)}"</blockquote>
          <p class="panel-sub" style="margin-bottom:10px;">${esc(b.thesis)}</p>
          <div class="book-formulas">
            ${b.formulas.map(f => `<div>› ${esc(f)}</div>`).join("")}
          </div>
        </div>
        <button class="btn btn-outline btn-sm" data-book-idx="${idx}">${esc(b.actionLabel)} →</button>
      </article>
    `).join("");

    renderJournal();
  }

  function renderJournal() {
    const el = document.getElementById("journalEntries");
    el.innerHTML = state.journal.map((j, idx) => `
      <div class="journal-note">
        <div>
          <strong class="text-gold mono">${esc(j.symbol)}</strong> <span class="text-muted mono" style="font-size:10px">${esc(j.date)}</span>
          <div style="margin-top:2px">${esc(j.thesis)}</div>
        </div>
        <button class="alloc-remove" data-journal-del="${idx}" title="Delete note">×</button>
      </div>
    `).join("");
  }

  // ==================== OMNIBOX SEARCH ====================
  let searchTimer = null;
  function handleSearchInput(q) {
    const drop = document.getElementById("globalSearchResults");
    const term = q.trim();
    if (!term) {
      drop.classList.add("hidden");
      return;
    }
    const lower = term.toLowerCase();
    const localStocks = DATA.stocks.filter(s => s.symbol.toLowerCase().includes(lower) || s.name.toLowerCase().includes(lower));
    const localFunds = DATA.mutualFunds.filter(f => f.name.toLowerCase().includes(lower) || f.id.includes(lower) || f.category.toLowerCase().includes(lower));

    let html = "";
    if (localStocks.length) {
      html += `<div class="omni-section">Selected Stocks</div>` + localStocks.map(s => `
        <div class="omni-item" data-omni-stock="${s.symbol}">
          <div><div class="omni-item-title">${esc(s.symbol)} · ${esc(s.name)}</div><div class="omni-item-sub">${esc(s.sector)}</div></div>
          <span class="badge badge-gold">${s.market}</span>
        </div>
      `).join("");
    }
    if (localFunds.length) {
      html += `<div class="omni-section">Curated Mutual Funds & ETFs</div>` + localFunds.map(f => `
        <div class="omni-item" data-omni-fund="${f.id}">
          <div><div class="omni-item-title">${esc(f.shortName)}</div><div class="omni-item-sub">${esc(f.category)} · ER ${f.expenseRatio}%</div></div>
          <span class="badge badge-neutral">${f.market}</span>
        </div>
      `).join("");
    }
    if (state.liveMode) {
      html += `<div class="omni-section" id="omniLiveHeader">Searching Live Global Stocks & AMFI Mutual Funds...</div><div id="omniLiveBody"></div>`;
    } else {
      html += `<div class="omni-section" id="omniLiveHeader">Searching Live AMFI Mutual Funds (40,000+ Schemes)...</div><div id="omniLiveBody"></div>`;
    }

    drop.innerHTML = html;
    drop.classList.remove("hidden");

    if (term.length >= 2) {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        try {
          const stockPromise = state.liveMode
            ? fetch(`/api/search-stocks?q=${encodeURIComponent(term)}`).then(r => r.json()).catch(() => ({ results: [] }))
            : Promise.resolve({ results: [] });
          const mfPromise = state.liveMode
            ? fetch(`/api/search-mf?q=${encodeURIComponent(term)}`).then(r => r.json()).catch(() => ({ results: [] }))
            : fetch(`https://api.mfapi.in/mf/search?q=${encodeURIComponent(term)}`).then(r => r.json()).then(arr => ({ results: Array.isArray(arr) ? arr : [] })).catch(() => ({ results: [] }));

          const [sRes, mRes] = await Promise.all([stockPromise, mfPromise]);
          const bodyEl = document.getElementById("omniLiveBody");
          const hdrEl = document.getElementById("omniLiveHeader");
          if (!bodyEl) return;
          const sq = (sRes.results || []).slice(0, 5);
          const mq = (mRes.results || []).slice(0, 6);
          if (hdrEl) {
            hdrEl.textContent = state.liveMode
              ? "Live Yahoo Finance & AMFI Results"
              : (mq.length ? "Live AMFI Mutual Fund Results" : "Live AMFI Search (Run start.bat for live Yahoo stocks)");
          }
          bodyEl.innerHTML =
            sq.map(qItem => `
              <div class="omni-item" data-live-stock="${esc(qItem.symbol)}" data-live-name="${esc(qItem.name)}" data-live-ex="${esc(qItem.exchange)}" data-live-sec="${esc(qItem.sector || "")}">
                <div><div class="omni-item-title">${esc(qItem.symbol)} · ${esc(qItem.name)}</div><div class="omni-item-sub">${esc(qItem.exchange)} · ${esc(qItem.type)}</div></div>
                <span class="badge badge-bullish">LIVE</span>
              </div>
            `).join("") +
            mq.map(mItem => `
              <div class="omni-item" data-live-mf="${esc(mItem.schemeCode)}" data-live-mfname="${esc(mItem.schemeName)}">
                <div><div class="omni-item-title">${esc(mItem.schemeName)}</div><div class="omni-item-sub">AMFI #${esc(mItem.schemeCode)}</div></div>
                <span class="badge badge-neutral">AMFI LIVE</span>
              </div>
            `).join("");
        } catch {}
      }, 280);
    }
  }

  // ==================== EVENT BINDING ====================
  function bindEvents() {
    document.getElementById("brandHome").addEventListener("click", () => switchView("deck"));

    document.getElementById("mainNav").addEventListener("click", e => {
      const btn = e.target.closest(".nav-btn");
      if (btn) switchView(btn.dataset.view);
    });

    // Deck controls
    document.getElementById("deckAssetSwitch").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.deck.assetMode = btn.dataset.asset;
      document.querySelectorAll("#deckAssetSwitch .seg-btn").forEach(b => b.classList.toggle("active", b === btn));
      renderDeck();
    });

    document.getElementById("deckMarketSwitch").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.deck.market = btn.dataset.market;
      document.querySelectorAll("#deckMarketSwitch .seg-btn").forEach(b => b.classList.toggle("active", b === btn));
      renderDeck();
    });

    document.getElementById("deckLensBar").addEventListener("click", e => {
      const pill = e.target.closest(".lens-pill");
      if (!pill) return;
      state.deck.lens = pill.dataset.lens;
      renderDeck();
    });

    document.getElementById("deckSortSelect").addEventListener("change", e => {
      state.deck.sort = e.target.value;
      renderDeck();
    });

    document.getElementById("deckTable").addEventListener("click", e => {
      const rowS = e.target.closest("[data-open-stock]");
      if (rowS) openStock(rowS.dataset.openStock);
      const rowF = e.target.closest("[data-open-fund]");
      if (rowF) openFund(rowF.dataset.openFund);
    });

    // Stock Analyzer events
    document.getElementById("stockQuickPills").addEventListener("click", e => {
      const btn = e.target.closest("[data-pick-stock]");
      if (btn) openStock(btn.dataset.pickStock);
    });

    document.getElementById("stockTimeframeBtns").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.stock.timeframeWeeks = Number(btn.dataset.weeks);
      document.querySelectorAll("#stockTimeframeBtns .seg-btn").forEach(b => b.classList.toggle("active", b === btn));
      renderStockView();
    });

    document.getElementById("stockSubPanelBtns").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.stock.subPanel = btn.dataset.sub;
      document.querySelectorAll("#stockSubPanelBtns .seg-btn").forEach(b => b.classList.toggle("active", b === btn));
      renderStockView();
    });

    document.getElementById("chkSma10").addEventListener("change", e => {
      state.stock.showSma10 = e.target.checked;
      renderStockView();
    });

    document.getElementById("chkSma40").addEventListener("change", e => {
      state.stock.showSma40 = e.target.checked;
      renderStockView();
    });

    document.getElementById("stockSubTabs").addEventListener("click", e => {
      const btn = e.target.closest(".subtab");
      if (!btn) return;
      state.stock.subTab = btn.dataset.tab;
      document.querySelectorAll("#stockSubTabs .subtab").forEach(b => b.classList.toggle("active", b === btn));
      document.querySelectorAll("#view-stock .subtab-content").forEach(c => c.classList.toggle("active", c.id === "stockTab-" + btn.dataset.tab));
    });

    document.getElementById("dcfSliders").addEventListener("input", e => {
      const key = e.target.dataset.dcfKey;
      if (!key) return;
      state.stock.dcf[key] = Number(e.target.value);
      const lbl = document.getElementById("dcfVal-" + key);
      if (lbl) lbl.textContent = e.target.value + "%";
      const rec = getStockRecord(state.stock.symbol);
      if (rec) renderDCF(rec);
    });

    document.getElementById("fisherChecklistGrid").addEventListener("click", e => {
      const btn = e.target.closest(".rate-btn");
      if (!btn) return;
      const sym = state.stock.symbol;
      if (!state.fisherScores[sym]) state.fisherScores[sym] = {};
      state.fisherScores[sym][btn.dataset.fisherId] = Number(btn.dataset.val);
      saveStore(STORAGE_KEYS.fisher, state.fisherScores);
      const rec = getStockRecord(sym);
      if (rec) renderFisherChecklist(rec.stock);
    });

    document.getElementById("applyCustomFundBtn").addEventListener("click", () => {
      const custom = state.customStocks[state.stock.symbol];
      if (!custom) return;
      document.querySelectorAll("[data-custom-key]").forEach(inp => {
        const val = Number(inp.value);
        if (Number.isFinite(val)) custom[inp.dataset.customKey] = val;
      });
      renderStockView();
    });

    // Fund Lab events
    document.getElementById("fundQuickPills").addEventListener("click", e => {
      const btn = e.target.closest("[data-pick-fund]");
      if (btn) openFund(btn.dataset.pickFund);
    });

    document.getElementById("fundTimeframeBtns").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.fund.timeframeWeeks = Number(btn.dataset.weeks);
      document.querySelectorAll("#fundTimeframeBtns .seg-btn").forEach(b => b.classList.toggle("active", b === btn));
      renderFundView();
    });

    document.getElementById("fundSubPanelBtns").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.fund.subPanel = btn.dataset.sub;
      document.querySelectorAll("#fundSubPanelBtns .seg-btn").forEach(b => b.classList.toggle("active", b === btn));
      renderFundView();
    });

    document.getElementById("fundSubTabs").addEventListener("click", e => {
      const btn = e.target.closest(".subtab");
      if (!btn) return;
      state.fund.subTab = btn.dataset.tab;
      document.querySelectorAll("#fundSubTabs .subtab").forEach(b => b.classList.toggle("active", b === btn));
      document.querySelectorAll("#view-funds .subtab-content").forEach(c => c.classList.toggle("active", c.id === "fundTab-" + btn.dataset.tab));
      renderFundView();
    });

    document.getElementById("rollingWindowBtns").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.fund.rollingYr = Number(btn.dataset.yr);
      document.querySelectorAll("#rollingWindowBtns .seg-btn").forEach(b => b.classList.toggle("active", b === btn));
      const rec = getFundRecord(state.fund.fundId);
      if (rec) renderRollingSubtab(rec);
    });

    document.getElementById("sipSliders").addEventListener("input", e => {
      const key = e.target.dataset.sipKey;
      if (!key) return;
      state.fund.sip[key] = Number(e.target.value);
      const rec = getFundRecord(state.fund.fundId);
      if (!rec) return;
      const lbl = document.getElementById("sipVal-" + key);
      if (lbl) {
        if (key === "monthly") lbl.textContent = fmtMoney(state.fund.sip[key], rec.fund.currency);
        else if (key === "years") lbl.textContent = state.fund.sip[key] + " Years";
        else if (key === "boostMult") lbl.textContent = state.fund.sip[key] + "x";
        else lbl.textContent = "-" + state.fund.sip[key] + "%";
      }
      renderSIPSubtab(rec);
    });

    document.getElementById("comparePeerSelect").addEventListener("change", e => {
      state.fund.peerId = e.target.value;
      const rec = getFundRecord(state.fund.fundId);
      if (rec) renderCompareSubtab(rec);
    });

    document.getElementById("feeSliders").addEventListener("input", e => {
      const key = e.target.dataset.feeKey;
      if (!key) return;
      state.fund.fee[key] = Number(e.target.value);
      const rec = getFundRecord(state.fund.fundId);
      if (!rec) return;
      const lbl = document.getElementById("feeVal-" + key);
      if (lbl) {
        lbl.textContent = key === "monthly" ? fmtMoney(state.fund.fee[key], rec.fund.currency)
          : key === "years" ? state.fund.fee[key] + " Years"
          : state.fund.fee[key] + "%";
      }
      renderFeeDragSubtab(rec);
    });

    // Portfolio Architect events
    document.getElementById("portfolioTemplates").addEventListener("click", e => {
      const btn = e.target.closest("[data-tpl]");
      if (!btn) return;
      const tpl = btn.dataset.tpl;
      if (tpl === "bogle") {
        state.portfolio.holdings = [
          { id: "VOO", kind: "fund", weight: 60 },
          { id: "SCHD", kind: "fund", weight: 20 },
          { id: "BRK-B", kind: "stock", weight: 10 },
          { id: "MSFT", kind: "stock", weight: 10 }
        ];
      } else if (tpl === "india") {
        state.portfolio.holdings = [
          { id: "120716", kind: "fund", weight: 35 },
          { id: "122639", kind: "fund", weight: 25 },
          { id: "118989", kind: "fund", weight: 15 },
          { id: "TCS.NS", kind: "stock", weight: 15 },
          { id: "HDFCBANK.NS", kind: "stock", weight: 10 }
        ];
      } else {
        state.portfolio.holdings = [
          { id: "VOO", kind: "fund", weight: 35 },
          { id: "122639", kind: "fund", weight: 25 },
          { id: "NVDA", kind: "stock", weight: 15 },
          { id: "V", kind: "stock", weight: 15 },
          { id: "TITAN.NS", kind: "stock", weight: 10 }
        ];
      }
      saveStore(STORAGE_KEYS.portfolio, state.portfolio);
      renderPortfolioView();
    });

    document.getElementById("portAddBtn").addEventListener("click", () => {
      const val = document.getElementById("portAssetSelect").value;
      const [kind, id] = val.split(":");
      if (!state.portfolio.holdings.some(h => h.id === id)) {
        state.portfolio.holdings.push({ id, kind, weight: 10 });
        saveStore(STORAGE_KEYS.portfolio, state.portfolio);
        renderPortfolioView();
      }
    });

    document.getElementById("portNormalizeBtn").addEventListener("click", () => {
      const sum = state.portfolio.holdings.reduce((s, h) => s + h.weight, 0);
      if (sum > 0) {
        let running = 0;
        state.portfolio.holdings.forEach((h, i) => {
          if (i === state.portfolio.holdings.length - 1) h.weight = Math.max(0, 100 - running);
          else {
            h.weight = Math.round((h.weight / sum) * 100);
            running += h.weight;
          }
        });
        saveStore(STORAGE_KEYS.portfolio, state.portfolio);
        renderPortfolioView();
      }
    });

    document.getElementById("portfolioAllocList").addEventListener("input", e => {
      const idx = e.target.dataset.portIdx;
      if (idx === undefined) return;
      state.portfolio.holdings[Number(idx)].weight = Number(e.target.value);
      saveStore(STORAGE_KEYS.portfolio, state.portfolio);
      renderPortfolioView();
    });

    document.getElementById("portfolioAllocList").addEventListener("click", e => {
      const idx = e.target.dataset.portDel;
      if (idx === undefined) return;
      state.portfolio.holdings.splice(Number(idx), 1);
      saveStore(STORAGE_KEYS.portfolio, state.portfolio);
      renderPortfolioView();
    });

    document.getElementById("portCapitalInput").addEventListener("input", e => {
      state.portfolio.capital = Number(e.target.value) || 100000;
      saveStore(STORAGE_KEYS.portfolio, state.portfolio);
      renderPortfolioView();
    });

    // Masters' Library & Journal
    document.getElementById("booksGrid").addEventListener("click", e => {
      const btn = e.target.closest("[data-book-idx]");
      if (!btn) return;
      const book = DATA.books[Number(btn.dataset.bookIdx)];
      if (!book) return;
      const f = book.actionFilter;
      if (f.view === "deck") {
        state.deck.assetMode = f.mode || "stocks";
        state.deck.lens = f.lens || "all";
        document.querySelectorAll("#deckAssetSwitch .seg-btn").forEach(b => b.classList.toggle("active", b.dataset.asset === state.deck.assetMode));
        switchView("deck");
      } else if (f.view === "stock") {
        if (f.tab) {
          state.stock.subTab = f.tab;
          document.querySelectorAll("#stockSubTabs .subtab").forEach(b => b.classList.toggle("active", b.dataset.tab === f.tab));
          document.querySelectorAll("#view-stock .subtab-content").forEach(c => c.classList.toggle("active", c.id === "stockTab-" + f.tab));
        }
        openStock(f.symbol);
      } else if (f.view === "funds") {
        if (f.tab) {
          state.fund.subTab = f.tab;
          document.querySelectorAll("#fundSubTabs .subtab").forEach(b => b.classList.toggle("active", b.dataset.tab === f.tab));
          document.querySelectorAll("#view-funds .subtab-content").forEach(c => c.classList.toggle("active", c.id === "fundTab-" + f.tab));
        }
        openFund(f.fundId);
      } else if (f.view === "portfolio") {
        switchView("portfolio");
      }
    });

    document.getElementById("journalSaveBtn").addEventListener("click", () => {
      const sym = document.getElementById("journalSymbol").value.trim().toUpperCase();
      const thesis = document.getElementById("journalThesis").value.trim();
      if (!sym || !thesis) return;
      state.journal.unshift({
        id: String(Date.now()),
        symbol: sym,
        date: new Date().toISOString().slice(0, 10),
        thesis
      });
      saveStore(STORAGE_KEYS.journal, state.journal);
      document.getElementById("journalSymbol").value = "";
      document.getElementById("journalThesis").value = "";
      renderJournal();
    });

    document.getElementById("journalEntries").addEventListener("click", e => {
      const idx = e.target.dataset.journalDel;
      if (idx === undefined) return;
      state.journal.splice(Number(idx), 1);
      saveStore(STORAGE_KEYS.journal, state.journal);
      renderJournal();
    });

    // Global Search Omnibox
    const searchInput = document.getElementById("globalSearchInput");
    const drop = document.getElementById("globalSearchResults");
    searchInput.addEventListener("input", e => handleSearchInput(e.target.value));
    searchInput.addEventListener("focus", e => { if (e.target.value.trim()) handleSearchInput(e.target.value); });

    drop.addEventListener("click", e => {
      const sItem = e.target.closest("[data-omni-stock]");
      if (sItem) { drop.classList.add("hidden"); searchInput.value = ""; openStock(sItem.dataset.omniStock); return; }
      const fItem = e.target.closest("[data-omni-fund]");
      if (fItem) { drop.classList.add("hidden"); searchInput.value = ""; openFund(fItem.dataset.omniFund); return; }
      const liveS = e.target.closest("[data-live-stock]");
      if (liveS) {
        drop.classList.add("hidden"); searchInput.value = "";
        loadExternalStock(liveS.dataset.liveStock, liveS.dataset.liveName, liveS.dataset.liveEx, liveS.dataset.liveSec);
        return;
      }
      const liveM = e.target.closest("[data-live-mf]");
      if (liveM) {
        drop.classList.add("hidden"); searchInput.value = "";
        loadExternalMF(liveM.dataset.liveMf, liveM.dataset.liveMfname);
      }
    });

    document.addEventListener("click", e => {
      if (!e.target.closest(".omnibox-wrap")) drop.classList.add("hidden");
    });

    document.addEventListener("keydown", e => {
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        searchInput.focus();
      } else if (e.key === "Escape") {
        drop.classList.add("hidden");
        searchInput.blur();
      }
    });

    let resizeT = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeT);
      resizeT = setTimeout(renderActiveView, 150);
    });
  }

  // ==================== BOOTSTRAP ====================
  async function init() {
    document.getElementById("footerTimestamp").textContent = "Snapshot updated: " + (SNAP.generatedAt || "2026-12-03").slice(0, 10);
    bindEvents();
    renderDeck();
    await probeLiveProxy();
  }

  init();
})();
