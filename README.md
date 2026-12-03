# CompoundIQ — Long-Term Investing, Fundamental & Technical Intelligence

An interactive long-term investing platform synthesizing core principles from twelve foundational investing books (*The Intelligent Investor*, *Common Stocks and Uncommon Profits*, *One Up On Wall Street*, *The Little Book of Common Sense Investing*, *The Little Book That Still Beats the Market*, *Secrets for Profiting in Bull and Bear Markets*, *Coffee Can Investing*, *Quality Investing*, *The Most Important Thing*, *The Psychology of Money*, *Margin of Safety*, and *100 Baggers*).

## Capabilities

- **Command Deck & Multi-Lens Screener**: Screen curated US & Indian compounders and Mutual Funds/ETFs through Benjamin Graham, Peter Lynch, Coffee Can/AKO Quality, Joel Greenblatt Magic Formula, John Bogle low-cost, and Stan Weinstein Stage 2 filters with interactive Quality vs. Valuation and Risk-Return bubble charts.
- **Stock Analyzer (Fundamental + Long-Term Technical)**:
  - **Multi-Framework Scoring**: Benjamin Graham Defensive 7 Criteria & Graham Number, Joseph Piotroski 9-Point F-Score, Peter Lynch PEG & Story Category, Greenblatt Magic Formula, and Coffee Can / AKO ROIC durability.
  - **Long-Term Technical & Stage Analysis**: Computed on 5-year weekly history — 50D (10W) & 200D (40W) SMAs, Golden/Death Crosses, Stan Weinstein 4-Stage classification, Weekly MACD (12,26,9), Wilder RSI(14), Relative Strength vs. S&P 500 / Nifty 50, and Underwater Drawdowns.
  - **Intrinsic Value & Reverse-DCF Simulator**: Two-stage 10-year DCF with Seth Klarman Margin of Safety and a Reverse-DCF solver revealing what 5-year growth rate the current market price implies.
  - **Philip Fisher 15-Point Scuttlebutt Checklist**: Persisted locally in browser `localStorage`.
- **Mutual Fund Lab**:
  - Live AMFI Mutual Fund search & NAV retrieval via `https://api.mfapi.in` (40,000+ Indian Mutual Fund schemes) alongside curated Indian & US core index/active funds (`VOO`, `FXAIX`, `FCNTX`, `SCHD`, `Parag Parikh Flexi Cap`, `HDFC Mid Cap`, `UTI Nifty 50 Index`, `Nippon Small Cap`, `SBI Contra`, `ICICI Pru Large Cap`).
  - Rolling Returns distribution (1Y/3Y/5Y), Sharpe/Sortino/Alpha/Beta/Up-Down Capture Ratios, Historical SIP + Technical Dip-Booster XIRR Simulator, Peer Comparison, and John Bogle Expense Ratio Fee-Drag Lab.
- **Portfolio Architect & Behavioral Stress-Tester**: Blend stocks and mutual funds, inspect blended Beta/CAGR/Expense Ratio, and simulate historical & -30% bear-market drawdowns.
- **Masters' Library & Conviction Journal**: 12 distilled book playbooks with one-click live filters and a persistent personal thesis journal.

## Running Locally with Live Global Stock Proxy

Open `index.html` directly or run `start.bat` (Windows PowerShell zero-dependency proxy at `http://localhost:8765/`) to enable live Yahoo Finance stock lookups in addition to live AMFI mutual fund data.
