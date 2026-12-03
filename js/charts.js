// High-DPI Interactive Canvas & SVG Charting Engine
window.Charts = (function () {
  "use strict";

  const PALETTE = {
    bg: "#0B0F17",
    grid: "rgba(148, 163, 184, 0.09)",
    axisText: "#7F8EA3",
    text: "#E2E8F0",
    gold: "#E5B869",
    emerald: "#10B981",
    emeraldFill: "rgba(16, 185, 129, 0.14)",
    rose: "#F43F5E",
    roseFill: "rgba(244, 63, 94, 0.14)",
    cyan: "#38BDF8",
    indigo: "#818CF8",
    amber: "#F59E0B",
    violet: "#A78BFA"
  };

  function setupCanvas(canvas) {
    if (!canvas) return null;
    if (canvas._chartAbort) {
      canvas._chartAbort.abort();
    }
    const ctrl = new AbortController();
    canvas._chartAbort = ctrl;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.round(rect.width || canvas.parentElement?.clientWidth || 720));
    const h = Math.max(180, Math.round(rect.height || 360));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h, signal: ctrl.signal };
  }

  function formatCompactVal(val, currency) {
    if (val === null || val === undefined || !Number.isFinite(val)) return "—";
    const sym = currency === "INR" ? "₹" : currency === "USD" ? "$" : "";
    if (Math.abs(val) >= 10000) return sym + Math.round(val).toLocaleString();
    if (Math.abs(val) >= 100) return sym + val.toFixed(1);
    return sym + val.toFixed(2);
  }

  function niceTicks(min, max, count = 5) {
    if (min === max) {
      min -= 1;
      max += 1;
    }
    const range = max - min;
    const rough = range / Math.max(1, count - 1);
    const mag = Math.pow(10, Math.floor(Math.log10(rough)));
    const norm = rough / mag;
    let step = mag;
    if (norm >= 5) step = 5 * mag;
    else if (norm >= 2) step = 2 * mag;
    const start = Math.floor(min / step) * step;
    const end = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = start; v <= end + step * 0.1; v += step) {
      ticks.push(v);
    }
    return { ticks, min: Math.min(min, ticks[0]), max: Math.max(max, ticks[ticks.length - 1]) };
  }

  // Interactive Multi-Panel Technical & Price Chart (Stocks & Mutual Funds)
  function renderTechnicalChart(canvas, tech, opts = {}) {
    const setup = setupCanvas(canvas);
    if (!setup || !tech || !tech.closes.length) return;
    const { ctx, w, h, signal } = setup;

    const rangeWeeks = opts.rangeWeeks || tech.closes.length;
    const startIdx = Math.max(0, tech.closes.length - rangeWeeks);
    const endIdx = tech.closes.length - 1;
    const len = endIdx - startIdx + 1;

    const showSma10 = opts.showSma10 !== false;
    const showSma40 = opts.showSma40 !== false;
    const subPanel = opts.subPanel || "macd"; // macd | rsi | rs | drawdown
    const currency = opts.currency || "USD";
    const tooltipEl = opts.tooltipEl;

    const padL = 14;
    const padR = 64;
    const padT = 18;
    const gap = 22;
    const padB = 26;
    const mainH = Math.round((h - padT - padB - gap) * 0.68);
    const subTop = padT + mainH + gap;
    const subH = h - subTop - padB;
    const plotW = w - padL - padR;

    function xFor(localIdx) {
      return padL + (len <= 1 ? 0 : (localIdx / (len - 1)) * plotW);
    }

    // Price range
    let pMin = Infinity;
    let pMax = -Infinity;
    for (let i = startIdx; i <= endIdx; i++) {
      const candidates = [tech.closes[i]];
      if (showSma10 && tech.sma10W[i] !== null) candidates.push(tech.sma10W[i]);
      if (showSma40 && tech.sma40W[i] !== null) candidates.push(tech.sma40W[i]);
      for (const v of candidates) {
        if (v < pMin) pMin = v;
        if (v > pMax) pMax = v;
      }
    }
    const pPad = (pMax - pMin) * 0.08 || 1;
    const pScale = niceTicks(pMin - pPad, pMax + pPad, 5);
    function yPrice(v) {
      return padT + mainH - ((v - pScale.min) / (pScale.max - pScale.min || 1)) * mainH;
    }

    function drawFrame(hoverLocalIdx = null) {
      ctx.clearRect(0, 0, w, h);

      // Subtle Weinstein regime ribbon along bottom of main panel (Price > 30W SMA = bullish emerald, below = rose)
      for (let k = 0; k < len - 1; k++) {
        const gi = startIdx + k;
        const s30 = tech.sma30W[gi];
        if (s30 !== null) {
          const x1 = xFor(k);
          const x2 = xFor(k + 1);
          const isAbove = tech.closes[gi] >= s30;
          ctx.fillStyle = isAbove ? "rgba(16, 185, 129, 0.045)" : "rgba(244, 63, 94, 0.045)";
          ctx.fillRect(x1, padT, x2 - x1 + 0.6, mainH);
        }
      }

      // Main gridlines & right Y-axis labels
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      for (const tv of pScale.ticks) {
        const y = yPrice(tv);
        if (y < padT - 2 || y > padT + mainH + 2) continue;
        ctx.strokeStyle = PALETTE.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
        ctx.fillStyle = PALETTE.axisText;
        ctx.fillText(formatCompactVal(tv, currency), w - padR + 7, y);
      }

      // Price area gradient fill
      const grad = ctx.createLinearGradient(0, padT, 0, padT + mainH);
      const isUpOverall = tech.closes[endIdx] >= tech.closes[startIdx];
      grad.addColorStop(0, isUpOverall ? "rgba(56, 189, 248, 0.22)" : "rgba(244, 63, 94, 0.20)");
      grad.addColorStop(1, "rgba(11, 15, 23, 0)");
      ctx.beginPath();
      for (let k = 0; k < len; k++) {
        const x = xFor(k);
        const y = yPrice(tech.closes[startIdx + k]);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineTo(xFor(len - 1), padT + mainH);
      ctx.lineTo(xFor(0), padT + mainH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Price line
      ctx.beginPath();
      for (let k = 0; k < len; k++) {
        const x = xFor(k);
        const y = yPrice(tech.closes[startIdx + k]);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Helper for SMA lines
      function drawLineSeries(arr, color, dash = []) {
        ctx.save();
        ctx.setLineDash(dash);
        ctx.beginPath();
        let started = false;
        for (let k = 0; k < len; k++) {
          const val = arr[startIdx + k];
          if (val === null || val === undefined) {
            started = false;
            continue;
          }
          const x = xFor(k);
          const y = yPrice(val);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.65;
        ctx.stroke();
        ctx.restore();
      }

      if (showSma10) drawLineSeries(tech.sma10W, PALETTE.cyan);
      if (showSma40) drawLineSeries(tech.sma40W, PALETTE.gold, [5, 3]);

      // Golden Cross / Death Cross Markers inside visible range
      if (showSma10 && showSma40) {
        for (let k = 1; k < len; k++) {
          const gi = startIdx + k;
          const a0 = tech.sma10W[gi - 1], b0 = tech.sma40W[gi - 1];
          const a1 = tech.sma10W[gi], b1 = tech.sma40W[gi];
          if (a0 !== null && b0 !== null && a1 !== null && b1 !== null) {
            if (a0 <= b0 && a1 > b1) {
              const cx = xFor(k), cy = yPrice(a1);
              ctx.fillStyle = PALETTE.emerald;
              ctx.beginPath();
              ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.font = 'bold 10px "Plus Jakarta Sans", sans-serif';
              ctx.fillText("GC", cx + 6, cy - 6);
            } else if (a0 >= b0 && a1 < b1) {
              const cx = xFor(k), cy = yPrice(a1);
              ctx.fillStyle = PALETTE.rose;
              ctx.beginPath();
              ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.font = 'bold 10px "Plus Jakarta Sans", sans-serif';
              ctx.fillText("DC", cx + 6, cy + 8);
            }
          }
        }
      }

      // Sub-panel divider & label
      ctx.strokeStyle = "rgba(148,163,184,0.16)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, subTop - 8);
      ctx.lineTo(w - padR, subTop - 8);
      ctx.stroke();

      // Render Sub-Panel
      if (subPanel === "rsi") {
        const yRsi = v => subTop + subH - (v / 100) * subH;
        // Bullish 50-70 & Overbought/Oversold bands
        ctx.fillStyle = "rgba(16, 185, 129, 0.06)";
        ctx.fillRect(padL, yRsi(70), plotW, yRsi(50) - yRsi(70));
        [30, 50, 70].forEach(lvl => {
          const y = yRsi(lvl);
          ctx.strokeStyle = lvl === 50 ? "rgba(148,163,184,0.22)" : PALETTE.grid;
          ctx.beginPath();
          ctx.moveTo(padL, y);
          ctx.lineTo(w - padR, y);
          ctx.stroke();
          ctx.fillStyle = PALETTE.axisText;
          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.fillText(String(lvl), w - padR + 7, y);
        });
        ctx.beginPath();
        let started = false;
        for (let k = 0; k < len; k++) {
          const val = tech.rsi[startIdx + k];
          if (val === null) continue;
          const x = xFor(k), y = yRsi(val);
          if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = PALETTE.violet;
        ctx.lineWidth = 1.7;
        ctx.stroke();
      } else if (subPanel === "macd") {
        let mMin = 0, mMax = 0;
        for (let i = startIdx; i <= endIdx; i++) {
          const ml = tech.macd.macdLine[i];
          const sl = tech.macd.signalLine[i];
          const hs = tech.macd.hist[i];
          if (ml !== null) { mMin = Math.min(mMin, ml); mMax = Math.max(mMax, ml); }
          if (sl !== null) { mMin = Math.min(mMin, sl); mMax = Math.max(mMax, sl); }
          if (hs !== null) { mMin = Math.min(mMin, hs); mMax = Math.max(mMax, hs); }
        }
        const mPad = (mMax - mMin) * 0.12 || 1;
        mMin -= mPad; mMax += mPad;
        const yMacd = v => subTop + subH - ((v - mMin) / (mMax - mMin || 1)) * subH;
        const yZero = yMacd(0);
        ctx.strokeStyle = "rgba(148,163,184,0.25)";
        ctx.beginPath();
        ctx.moveTo(padL, yZero);
        ctx.lineTo(w - padR, yZero);
        ctx.stroke();

        const barW = Math.max(1.5, (plotW / len) * 0.62);
        for (let k = 0; k < len; k++) {
          const hs = tech.macd.hist[startIdx + k];
          if (hs === null) continue;
          const x = xFor(k) - barW / 2;
          const y = yMacd(hs);
          ctx.fillStyle = hs >= 0 ? "rgba(16, 185, 129, 0.55)" : "rgba(244, 63, 94, 0.55)";
          ctx.fillRect(x, Math.min(y, yZero), barW, Math.abs(y - yZero));
        }

        function drawSubLine(arr, color) {
          ctx.beginPath();
          let s = false;
          for (let k = 0; k < len; k++) {
            const val = arr[startIdx + k];
            if (val === null) continue;
            const x = xFor(k), y = yMacd(val);
            if (!s) { ctx.moveTo(x, y); s = true; } else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        drawSubLine(tech.macd.macdLine, PALETTE.cyan);
        drawSubLine(tech.macd.signalLine, PALETTE.amber);
        ctx.fillStyle = PALETTE.axisText;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText("0", w - padR + 7, yZero);
      } else if (subPanel === "rs") {
        let rMin = Infinity, rMax = -Infinity;
        for (let i = startIdx; i <= endIdx; i++) {
          const v = tech.rsLine[i];
          if (v !== null) { rMin = Math.min(rMin, v); rMax = Math.max(rMax, v); }
        }
        if (!Number.isFinite(rMin)) { rMin = 90; rMax = 110; }
        const rPad = (rMax - rMin) * 0.1 || 5;
        rMin -= rPad; rMax += rPad;
        const yRs = v => subTop + subH - ((v - rMin) / (rMax - rMin || 1)) * subH;
        const y100 = yRs(100);
        if (y100 >= subTop && y100 <= subTop + subH) {
          ctx.strokeStyle = "rgba(229, 184, 105, 0.35)";
          ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(padL, y100); ctx.lineTo(w - padR, y100); ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.beginPath();
        let s = false;
        for (let k = 0; k < len; k++) {
          const val = tech.rsLine[startIdx + k];
          if (val === null) continue;
          const x = xFor(k), y = yRs(val);
          if (!s) { ctx.moveTo(x, y); s = true; } else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = PALETTE.gold;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.fillStyle = PALETTE.axisText;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(rMax.toFixed(0), w - padR + 7, subTop + 8);
        ctx.fillText(rMin.toFixed(0), w - padR + 7, subTop + subH - 4);
      } else if (subPanel === "drawdown") {
        let dMin = 0;
        for (let i = startIdx; i <= endIdx; i++) {
          dMin = Math.min(dMin, tech.ddSeries[i]);
        }
        dMin = Math.min(-5, dMin * 1.12);
        const yDd = v => subTop + ((0 - v) / (0 - dMin || 1)) * subH;
        ctx.strokeStyle = "rgba(148,163,184,0.22)";
        ctx.beginPath(); ctx.moveTo(padL, subTop); ctx.lineTo(w - padR, subTop); ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(xFor(0), subTop);
        for (let k = 0; k < len; k++) {
          ctx.lineTo(xFor(k), yDd(tech.ddSeries[startIdx + k]));
        }
        ctx.lineTo(xFor(len - 1), subTop);
        ctx.closePath();
        ctx.fillStyle = "rgba(244, 63, 94, 0.22)";
        ctx.fill();

        ctx.beginPath();
        for (let k = 0; k < len; k++) {
          const x = xFor(k), y = yDd(tech.ddSeries[startIdx + k]);
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = PALETTE.rose;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = PALETTE.axisText;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText("0%", w - padR + 7, subTop + 6);
        ctx.fillText(dMin.toFixed(0) + "%", w - padR + 7, subTop + subH - 4);
      }

      // X-axis date labels (5 evenly spaced dates)
      ctx.fillStyle = PALETTE.axisText;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      const labelCount = Math.min(6, len);
      for (let m = 0; m < labelCount; m++) {
        const lk = Math.round((m / Math.max(1, labelCount - 1)) * (len - 1));
        const dStr = tech.dates[startIdx + lk].slice(0, 7);
        ctx.fillText(dStr, xFor(lk), h - 10);
      }

      // Interactive Crosshair
      if (hoverLocalIdx !== null && hoverLocalIdx >= 0 && hoverLocalIdx < len) {
        const gi = startIdx + hoverLocalIdx;
        const hx = xFor(hoverLocalIdx);
        const hy = yPrice(tech.closes[gi]);

        ctx.save();
        ctx.strokeStyle = "rgba(226, 232, 240, 0.32)";
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, padT);
        ctx.lineTo(hx, subTop + subH);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(padL, hy);
        ctx.lineTo(w - padR, hy);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = PALETTE.cyan;
        ctx.lineWidth = 2;
        ctx.stroke();

        if (tooltipEl) {
          const s10 = tech.sma10W[gi];
          const s40 = tech.sma40W[gi];
          const rVal = tech.rsi[gi];
          const ddVal = tech.ddSeries[gi];
          const macdVal = tech.macd.macdLine[gi];
          tooltipEl.innerHTML = `
            <span class="tt-date">${tech.dates[gi]}</span>
            <span>Close: <strong>${formatCompactVal(tech.closes[gi], currency)}</strong></span>
            <span>50D SMA: <strong class="text-cyan">${s10 ? formatCompactVal(s10, currency) : "—"}</strong></span>
            <span>200D SMA: <strong class="text-gold">${s40 ? formatCompactVal(s40, currency) : "—"}</strong></span>
            <span>RSI(14): <strong>${rVal ? rVal.toFixed(1) : "—"}</strong></span>
            <span>MACD: <strong>${macdVal !== null ? macdVal.toFixed(2) : "—"}</strong></span>
            <span>DD: <strong class="text-rose">${ddVal.toFixed(1)}%</strong></span>
          `;
        }
      }
    }

    drawFrame(len - 1);

    canvas.addEventListener("mousemove", e => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const clamped = Math.max(padL, Math.min(w - padR, mx));
      const localIdx = Math.round(((clamped - padL) / plotW) * (len - 1));
      drawFrame(localIdx);
    }, { signal });

    canvas.addEventListener("mouseleave", () => {
      drawFrame(len - 1);
    }, { signal });
  }

  // Interactive Bubble Scatter Plot (Stocks Quality vs Valuation, or Mutual Funds Risk vs Return)
  function renderBubbleScatter(canvas, items, config, onSelect) {
    const setup = setupCanvas(canvas);
    if (!setup || !items || !items.length) return;
    const { ctx, w, h, signal } = setup;

    const padL = 56, padR = 32, padT = 38, padB = 42;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const xVals = items.map(it => it.x);
    const yVals = items.map(it => it.y);
    const xPad = (Math.max(...xVals) - Math.min(...xVals)) * 0.18 || 5;
    const yPad = (Math.max(...yVals) - Math.min(...yVals)) * 0.22 || 5;

    const xMin = Math.max(0, Math.min(...xVals) - xPad);
    const xMax = Math.max(...xVals) + xPad;
    const yMin = Math.min(...yVals) - yPad * 0.85;
    const yMax = Math.max(...yVals) + yPad * 1.15;

    const xPos = v => padL + ((v - xMin) / (xMax - xMin || 1)) * plotW;
    const yPos = v => padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;

    let hovered = null;

    function draw() {
      ctx.clearRect(0, 0, w, h);

      // Sweet-spot quadrant shading (Low X + High Y)
      const midX = padL + plotW * 0.48;
      const midY = padT + plotH * 0.46;
      ctx.fillStyle = "rgba(16, 185, 129, 0.05)";
      ctx.fillRect(padL, padT, midX - padL, midY - padT);
      ctx.fillStyle = "rgba(16, 185, 129, 0.72)";
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = "left";
      ctx.fillText(config.sweetSpotLabel || "SWEET SPOT", padL + 8, padT - 10);

      // Grid lines
      const xTicks = niceTicks(xMin, xMax, 5).ticks;
      const yTicks = niceTicks(yMin, yMax, 5).ticks;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillStyle = PALETTE.axisText;

      for (const xv of xTicks) {
        const x = xPos(xv);
        if (x < padL || x > w - padR) continue;
        ctx.strokeStyle = PALETTE.grid;
        ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH); ctx.stroke();
        ctx.textAlign = "center";
        ctx.fillText(xv.toFixed(0) + (config.xUnit || ""), x, padT + plotH + 16);
      }
      for (const yv of yTicks) {
        const y = yPos(yv);
        if (y < padT || y > padT + plotH) continue;
        ctx.strokeStyle = PALETTE.grid;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
        ctx.textAlign = "right";
        ctx.fillText(yv.toFixed(0) + (config.yUnit || ""), padL - 8, y + 3);
      }

      // Axis titles
      ctx.fillStyle = "#94A3B8";
      ctx.font = '11px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.fillText(config.xLabel, padL + plotW / 2, h - 6);
      ctx.save();
      ctx.translate(14, padT + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(config.yLabel, 0, 0);
      ctx.restore();

      // Draw all bubble circles first
      const bubbleGeom = items.map(it => {
        const cx = xPos(it.x);
        const cy = yPos(it.y);
        const isHov = hovered && hovered.id === it.id;
        const r = it.r + (isHov ? 4 : 0);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = it.color + (isHov ? "CC" : "77");
        ctx.fill();
        ctx.strokeStyle = isHov ? "#FFFFFF" : it.color;
        ctx.lineWidth = isHov ? 2.5 : 1.5;
        ctx.stroke();
        return { it, cx, cy, r, isHov };
      });

      // Place labels avoiding both other labels and other bubbles
      const placedLabels = [];
      for (const bg of bubbleGeom) {
        const { it, cx, cy, r, isHov } = bg;
        ctx.font = `${isHov ? "700" : "600"} 10.5px "JetBrains Mono", monospace`;
        const lblW = ctx.measureText(it.label).width;
        const candidates = [
          { x: cx, y: cy - r - 7 },
          { x: cx, y: cy + r + 13 },
          { x: cx + r + lblW / 2 + 7, y: cy + 3 },
          { x: cx - r - lblW / 2 - 7, y: cy + 3 }
        ];
        let best = candidates[0];
        for (const cand of candidates) {
          if (cand.x - lblW / 2 < padL || cand.x + lblW / 2 > w - 6) continue;
          if (cand.y < padT + 4 || cand.y > padT + plotH - 4) continue;
          const overlapsLabel = placedLabels.some(pl =>
            Math.abs(cand.x - pl.x) < (lblW + pl.w) * 0.55 && Math.abs(cand.y - pl.y) < 14
          );
          const overlapsBubble = bubbleGeom.some(other => {
            if (other.it.id === it.id) return false;
            return Math.abs(cand.x - other.cx) < (lblW * 0.5 + other.r + 3) && Math.abs((cand.y - 4) - other.cy) < (other.r + 7);
          });
          if (!overlapsLabel && !overlapsBubble) {
            best = cand;
            break;
          }
        }
        placedLabels.push({ x: best.x, y: best.y, w: lblW });
        ctx.fillStyle = "#F8FAFC";
        ctx.textAlign = "center";
        ctx.fillText(it.label, best.x, best.y);
      }

      if (hovered) {
        const bx = Math.min(w - 205, Math.max(padL + 8, xPos(hovered.x) + 14));
        const by = Math.max(padT + 8, Math.min(h - 72, yPos(hovered.y) - 24));
        ctx.fillStyle = "rgba(12, 17, 26, 0.94)";
        ctx.strokeStyle = "rgba(229, 184, 105, 0.45)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, 192, 58, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#F8FAFC";
        ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = "left";
        ctx.fillText(hovered.title.slice(0, 26), bx + 10, by + 18);
        ctx.fillStyle = "#CBD5E1";
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(hovered.sub1, bx + 10, by + 34);
        ctx.fillText(hovered.sub2, bx + 10, by + 48);
      }
    }

    draw();

    canvas.addEventListener("mousemove", e => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      let hit = null;
      let bestDist = Infinity;
      for (const it of items) {
        const dx = mx - xPos(it.x);
        const dy = my - yPos(it.y);
        const dist = Math.hypot(dx, dy);
        if (dist <= it.r + 10 && dist < bestDist) {
          bestDist = dist;
          hit = it;
        }
      }
      canvas.style.cursor = hit ? "pointer" : "default";
      if (hovered?.id !== hit?.id) {
        hovered = hit;
        draw();
      }
    }, { signal });

    canvas.addEventListener("click", () => {
      if (hovered && onSelect) onSelect(hovered.id);
    }, { signal });

    canvas.addEventListener("mouseleave", () => {
      hovered = null;
      draw();
    }, { signal });
  }

  // Rolling Returns Area Chart
  function renderRollingChart(canvas, rollingData, tooltipEl) {
    const setup = setupCanvas(canvas);
    if (!setup || !rollingData || !rollingData.points.length) return;
    const { ctx, w, h, signal } = setup;
    const pts = rollingData.points;
    const padL = 44, padR = 18, padT = 18, padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const vals = pts.map(p => p.cagr);
    const minV = Math.min(-5, Math.min(...vals) - 3);
    const maxV = Math.max(18, Math.max(...vals) + 3);
    const scale = niceTicks(minV, maxV, 5);
    const xFor = i => padL + (i / Math.max(1, pts.length - 1)) * plotW;
    const yFor = v => padT + plotH - ((v - scale.min) / (scale.max - scale.min || 1)) * plotH;

    function draw(hoverIdx = null) {
      ctx.clearRect(0, 0, w, h);
      ctx.font = '10px "JetBrains Mono", monospace';
      for (const tv of scale.ticks) {
        const y = yFor(tv);
        if (y < padT || y > padT + plotH) continue;
        ctx.strokeStyle = tv === 0 ? "rgba(244,63,94,0.4)" : tv === 12 ? "rgba(229,184,105,0.35)" : PALETTE.grid;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
        ctx.fillStyle = PALETTE.axisText;
        ctx.textAlign = "right";
        ctx.fillText(tv.toFixed(0) + "%", padL - 6, y + 3);
      }

      const yZero = yFor(0);
      const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      grad.addColorStop(0, "rgba(16, 185, 129, 0.28)");
      grad.addColorStop(1, "rgba(16, 185, 129, 0.01)");

      ctx.beginPath();
      ctx.moveTo(xFor(0), Math.min(padT + plotH, yZero));
      for (let i = 0; i < pts.length; i++) ctx.lineTo(xFor(i), yFor(pts[i].cagr));
      ctx.lineTo(xFor(pts.length - 1), Math.min(padT + plotH, yZero));
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const x = xFor(i), y = yFor(pts[i].cagr);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = PALETTE.emerald;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Date labels
      ctx.fillStyle = PALETTE.axisText;
      ctx.textAlign = "center";
      for (let m = 0; m < 5; m++) {
        const idx = Math.round((m / 4) * (pts.length - 1));
        ctx.fillText(pts[idx].d.slice(0, 7), xFor(idx), h - 8);
      }

      if (hoverIdx !== null && pts[hoverIdx]) {
        const hx = xFor(hoverIdx), hy = yFor(pts[hoverIdx].cagr);
        ctx.strokeStyle = "rgba(255,255,255,0.28)";
        ctx.beginPath(); ctx.moveTo(hx, padT); ctx.lineTo(hx, padT + plotH); ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.arc(hx, hy, 4, 0, Math.PI * 2); ctx.fill();
        if (tooltipEl) {
          tooltipEl.innerHTML = `Ending <strong>${pts[hoverIdx].d}</strong> · ${rollingData.windowYears}Y Rolling CAGR: <strong class="${pts[hoverIdx].cagr >= 0 ? "text-emerald" : "text-rose"}">${pts[hoverIdx].cagr.toFixed(1)}%</strong>`;
        }
      }
    }

    draw(pts.length - 1);
    canvas.addEventListener("mousemove", e => {
      const rect = canvas.getBoundingClientRect();
      const idx = Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - rect.left - padL) / plotW) * (pts.length - 1))));
      draw(idx);
    }, { signal });
  }

  // Normalized Base-100 Comparison Line Chart (up to 3 series)
  function renderComparisonChart(canvas, seriesList, tooltipEl) {
    const setup = setupCanvas(canvas);
    if (!setup || !seriesList.length) return;
    const { ctx, w, h, signal } = setup;

    const padL = 46, padR = 20, padT = 18, padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const maxLen = Math.max(...seriesList.map(s => s.points.length));
    let minV = 100, maxV = 100;
    for (const s of seriesList) {
      for (const pt of s.points) {
        if (pt.v < minV) minV = pt.v;
        if (pt.v > maxV) maxV = pt.v;
      }
    }
    const scale = niceTicks(minV * 0.96, maxV * 1.04, 5);
    const xFor = (idx, len) => padL + (idx / Math.max(1, len - 1)) * plotW;
    const yFor = v => padT + plotH - ((v - scale.min) / (scale.max - scale.min || 1)) * plotH;

    function draw(hoverFrac = 1) {
      ctx.clearRect(0, 0, w, h);
      ctx.font = '10px "JetBrains Mono", monospace';
      for (const tv of scale.ticks) {
        const y = yFor(tv);
        if (y < padT || y > padT + plotH) continue;
        ctx.strokeStyle = tv === 100 ? "rgba(229,184,105,0.28)" : PALETTE.grid;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
        ctx.fillStyle = PALETTE.axisText;
        ctx.textAlign = "right";
        ctx.fillText(tv.toFixed(0), padL - 6, y + 3);
      }

      for (const s of seriesList) {
        ctx.beginPath();
        s.points.forEach((pt, idx) => {
          const x = xFor(idx, s.points.length);
          const y = yFor(pt.v);
          if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.dashed ? 1.5 : 2.1;
        if (s.dashed) ctx.setLineDash([4, 3]); else ctx.setLineDash([]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const refPts = seriesList[0].points;
      ctx.fillStyle = PALETTE.axisText;
      ctx.textAlign = "center";
      for (let m = 0; m < 5; m++) {
        const idx = Math.round((m / 4) * (refPts.length - 1));
        if (refPts[idx]) ctx.fillText(refPts[idx].d.slice(0, 7), xFor(idx, refPts.length), h - 8);
      }

      const hx = padL + hoverFrac * plotW;
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.beginPath(); ctx.moveTo(hx, padT); ctx.lineTo(hx, padT + plotH); ctx.stroke();

      if (tooltipEl) {
        const html = seriesList.map(s => {
          const idx = Math.min(s.points.length - 1, Math.max(0, Math.round(hoverFrac * (s.points.length - 1))));
          const pt = s.points[idx];
          const ret = pt.v - 100;
          return `<span style="color:${s.color}">● ${s.label}: <strong>${pt.v.toFixed(1)}</strong> (${ret >= 0 ? "+" : ""}${ret.toFixed(1)}%)</span>`;
        }).join(" · ");
        const refIdx = Math.min(refPts.length - 1, Math.max(0, Math.round(hoverFrac * (refPts.length - 1))));
        tooltipEl.innerHTML = `<span class="tt-date">${refPts[refIdx]?.d || ""}</span> ${html}`;
      }
    }

    draw(1);
    canvas.addEventListener("mousemove", e => {
      const rect = canvas.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / plotW));
      draw(frac);
    }, { signal });
  }

  // Dual Trajectory Wealth Chart (used for SIP vs Dip-Booster AND Bogle Fee-Drag)
  function renderWealthTrajectory(canvas, rows, config) {
    const setup = setupCanvas(canvas);
    if (!setup || !rows || !rows.length) return;
    const { ctx, w, h } = setup;

    const padL = 62, padR = 18, padT = 18, padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const maxV = Math.max(...rows.flatMap(r => [r.a, r.b, r.base || 0])) * 1.06 || 100;
    const scale = niceTicks(0, maxV, 5);
    const xFor = i => padL + (i / Math.max(1, rows.length - 1)) * plotW;
    const yFor = v => padT + plotH - ((v - scale.min) / (scale.max - scale.min || 1)) * plotH;

    ctx.clearRect(0, 0, w, h);
    ctx.font = '10px "JetBrains Mono", monospace';
    for (const tv of scale.ticks) {
      const y = yFor(tv);
      if (y < padT || y > padT + plotH) continue;
      ctx.strokeStyle = PALETTE.grid;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      ctx.fillStyle = PALETTE.axisText;
      ctx.textAlign = "right";
      const sym = config.currencySym || "$";
      const lbl = tv >= 1e6 ? sym + (tv / 1e6).toFixed(1) + "M" : tv >= 1e3 ? sym + (tv / 1e3).toFixed(0) + "k" : sym + tv.toFixed(0);
      ctx.fillText(lbl, padL - 6, y + 3);
    }

    // Shaded difference between A and B
    ctx.beginPath();
    rows.forEach((r, i) => {
      const x = xFor(i), y = yFor(r.a);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    for (let i = rows.length - 1; i >= 0; i--) {
      ctx.lineTo(xFor(i), yFor(rows[i].b));
    }
    ctx.closePath();
    ctx.fillStyle = config.diffFill || "rgba(229, 184, 105, 0.14)";
    ctx.fill();

    function strokeKey(key, color, dash = []) {
      ctx.save();
      ctx.setLineDash(dash);
      ctx.beginPath();
      rows.forEach((r, i) => {
        const x = xFor(i), y = yFor(r[key]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = dash.length ? 1.4 : 2.1;
      ctx.stroke();
      ctx.restore();
    }

    if (rows[0].base !== undefined) strokeKey("base", "#64748B", [4, 3]);
    strokeKey("b", config.colorB || PALETTE.cyan);
    strokeKey("a", config.colorA || PALETTE.emerald);

    ctx.fillStyle = PALETTE.axisText;
    ctx.textAlign = "center";
    for (let m = 0; m < 5; m++) {
      const idx = Math.round((m / 4) * (rows.length - 1));
      ctx.fillText(rows[idx].label, xFor(idx), h - 8);
    }
  }

  // Crisp 6-Axis Conviction Radar SVG
  function renderRadarSVG(axes) {
    const cx = 140, cy = 128, R = 82;
    const n = axes.length;
    const pt = (idx, frac) => {
      const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
      return [cx + R * frac * Math.cos(angle), cy + R * frac * Math.sin(angle)];
    };

    const rings = [0.25, 0.5, 0.75, 1.0].map(f => {
      const pts = axes.map((_, i) => pt(i, f).join(",")).join(" ");
      return `<polygon points="${pts}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="1"/>`;
    }).join("");

    const spokes = axes.map((_, i) => {
      const [x, y] = pt(i, 1);
      return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="rgba(148,163,184,0.15)" stroke-width="1"/>`;
    }).join("");

    const dataPts = axes.map((a, i) => pt(i, a.val / 100).join(",")).join(" ");
    const dots = axes.map((a, i) => {
      const [x, y] = pt(i, a.val / 100);
      return `<circle cx="${x}" cy="${y}" r="3.6" fill="#E5B869" stroke="#080B10" stroke-width="1.5"/>`;
    }).join("");

    const labels = axes.map((a, i) => {
      const [x, y] = pt(i, 1.24);
      return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" fill="#CBD5E1" font-size="10" font-family="Plus Jakarta Sans, sans-serif">${a.label} (${a.val})</text>`;
    }).join("");

    return `
      <svg viewBox="0 0 280 256" class="radar-svg">
        ${rings}
        ${spokes}
        <polygon points="${dataPts}" fill="rgba(229, 184, 105, 0.22)" stroke="#E5B869" stroke-width="2"/>
        ${dots}
        ${labels}
      </svg>
    `;
  }

  return {
    renderTechnicalChart,
    renderBubbleScatter,
    renderRollingChart,
    renderComparisonChart,
    renderWealthTrajectory,
    renderRadarSVG
  };
})();
