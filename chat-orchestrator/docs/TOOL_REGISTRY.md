# Growmint AI Chat — Tool Registry

**What this is:** the "menu" the LLM chooses from. For every kind of user question, this maps to the exact existing SP or API endpoint to call, with its parameters. The orchestrator turns each row into a function-calling tool.

**Rule:** the model never queries the DB. It picks a tool from this list, the orchestrator runs the SP/endpoint, and only the small JSON result goes back to the model to phrase.

**Last updated:** 2026-07-02
**Sources:** DB `GROWMINT_MOBILE_V2` (@<your-db-host>) · growmint-aiml (MF, :8002) · stock-portfolio-doctor (equity) · bank_analyzer (bank) · aa-backend (rails)

---

## 0. Identity & Consent (called first, every session)

| Tool | Intent | Source | Params |
|---|---|---|---|
| `resolve_client` | Turn user login / PAN / mobile into internal `user_id` | SP `sp_aa_resolve_client` | `@id` (UCC/PAN/mobile) |
| `search_clients` | Find a client by name/PAN/mobile (advisor use) | SP `sp_aa_search_clients` | `@term` |
| `get_consent_status` | Check what data the user consented to + FI status | SP `usp_GetUserConsentAndFIStatus` | `@UserId` |
| `get_profile` | Basic profile (name, PAN, dob…) | SP `usp_GetProfile` | `@UserID`, `@Type` |

**Flow:** resolve identity → check consent → only then call data tools. Family tools require each member's consent.

---

## 1. Holdings (what the user owns)

| Tool | Intent | Source | Params |
|---|---|---|---|
| `get_holdings` | "What do I hold?" — unified, any asset class, searchable, paged | SP `usp_GetHoldings` | `@UserID`, `@Type` (MF/EQUITY/ETF), `@Search`, `@PageNumber`, `@PageSize` |
| `get_mf_holdings` | MF-only holdings detail | SP `sp_GetMFHoldingsV2` | `@user_id` |
| `get_equity_holdings` | Stocks-only holdings detail | SP `sp_GetEquityHoldingsV2` | `@user_id` |
| `get_etf_holdings` | ETF-only holdings detail | SP `sp_GetEtfHoldingsV2` | `@user_id` |
| `get_stock_wise_holding` | Drill into one stock/ISIN | SP `usp_GetStockWiseHolding` | `@UserId`, `@Isin` |
| `get_category_wise_holding` | Holdings grouped by category | SP `usp_GetCategoryWiseHolding` | `@UserId`, `@Isin` |
| `get_holding_and_bank` | Combined holdings + bank snapshot | SP `sp_GetUserHoldingAndBankDetails` | `@user_id` |
| `get_summary_by_type` | Totals per asset type (value, invested, PnL) | SP `usp_GetSummaryByType` | `@UserId`, `@Type`, `@IsFamilyView`, `@FamilyId` |

---

## 2. Transactions (activity / ledger)

| Tool | Intent | Source | Params |
|---|---|---|---|
| `get_transactions` | "Show my transactions" — any type, date range, searchable, paged | SP `usp_GetTransactions` | `@UserID`, `@Type`, `@FromDate`, `@ToDate`, `@Search`, `@PageNumber`, `@PageSize`, `@IsFamilyView` |
| `get_transaction_summary` | Aggregated txn summary | SP `usp_GetUserTransactionSummary` | `@UserId` |
| `get_monthly_portfolio_history` | Portfolio value month-by-month | SP `sp_GetMonthlyPortfolioHistory` | `@user_id` |

---

## 3. Allocations (how the portfolio is split)

| Tool | Intent | Source | Params |
|---|---|---|---|
| `get_sector_allocation` | "What sectors am I in?" | SP `usp_GetSectorAllocationByUser` | `@UserId` |
| `get_marketcap_allocation` | Large/mid/small-cap split | SP `usp_GetMarketCapAllocationByUser` | `@UserId` |
| `get_mf_sector_allocation` | MF sector split | SP `usp_GetMfSectorAllocationByUser` | `@UserId` |
| `get_mf_marketcap_allocation` | MF cap split | SP `usp_GetMfMarketCapAllocationByUser` | `@UserId` |

---

## 4. Bank (accounts, cashflow, spending)

| Tool | Intent | Source | Params |
|---|---|---|---|
| `get_bank_summary` | Balances / bank overview | SP `usp_GetUserBankSummary` | `@UserId` |
| `get_bank_transactions` | Bank txns (credit/debit, mode) | SP `usp_GetUserBankTransactions` | `@UserId`, `@Type`, `@Mode`, `@PageNumber`, `@PageSize` |
| `bank_overview` | Rich spend analysis by category/payee | HTTP `GET bank_analyzer /overview?mobile=` | `mobile` |
| `bank_overview_txns` | Filtered spend transactions | HTTP `GET bank_analyzer /overview/transactions` | `mobile`, `category`, `payee` |
| `bank_compare` | Side-by-side per bank | HTTP `GET bank_analyzer /compare?mobile=` | `mobile` |
| `bank_account_report` | Full report for one account | HTTP `GET bank_analyzer /accounts/{accountId}/report` | `accountId` |

---

## 5. Family (self + linked members)

| Tool | Intent | Source | Params |
|---|---|---|---|
| `get_family_dashboard` | Whole-family overview | SP `usp_GetFamilyDashboard` | `@FamilyId`, `@IsFamilyView` |
| `get_family_holdings` | Family holdings by type | SP `usp_GetFamilyHoldings` | `@FamilyId`, `@Type` |
| `get_family_bank_summary` | Family bank totals | SP `usp_GetFamilyUserBankSummary` | (family id) |
| `get_family_fip_details` | Per-member FIP breakdown | SP `sp_GetFIPWiseFamilyDetails` | (family id) |

Note: family tools fan out per member; enforce each member's consent before including them.

---

## 6. MF Analytics & Insights (growmint-aiml — already built, keyed by client_code/PAN)

| Tool | Intent | Endpoint |
|---|---|---|
| `mf_health_score` | "How healthy is my portfolio?" (5-component score) | `GET /api/health-score/{id}` |
| `mf_holdings_detail` | Per-fund current vs invested, SIP/lumpsum split | `GET /api/portfolio/holdings/{id}` |
| `mf_trend` | Value over time, XIRR, max drawdown | `GET /api/portfolio/trend/{id}` |
| `mf_sip_analysis` | Per-SIP performance + XIRR | `GET /api/portfolio/sip-analysis/{id}` |
| `mf_capital_gains` | Realised/unrealised gains + tax estimate (FIFO) | `GET /api/portfolio/capital-gains/{id}` |
| `mf_alerts` | ELSS lock-in & exit-load alerts | `GET /api/portfolio/alerts/{id}` |
| `mf_overlap` | Fund overlap / shared-stock analysis | `GET /api/portfolio/overlap/{id}` |
| `mf_tax_harvest` | Tax-harvesting actions | `GET /api/portfolio/tax-harvest/{id}` |
| `mf_smart_alerts` | Prioritised "what needs attention" | `GET /api/portfolio/smart-alerts/{id}` |
| `mf_rolling_returns` | 1Y/3Y rolling return consistency | `GET /api/portfolio/rolling-returns/{id}` |
| `mf_forecast` | Monte-Carlo value projection (optional SIP) | `GET /api/portfolio/forecast/{id}?years=&monthly_sip=` |
| `mf_next_best_action` | Ranked "do this next" with ₹ benefit | `GET /api/portfolio/next-best-action/{id}` |
| `mf_recommendations` | Fund recs (content + collaborative) | `GET /api/portfolio/recommendations/{id}` |
| `mf_churn_risk` | Disengagement / churn score | `GET /api/portfolio/churn-risk/{id}` |
| `mf_peer_benchmark` | "Beats X% of similar investors" | `GET /api/portfolio/peer-benchmark/{id}` |
| `mf_rebalancing` | Rebalance plan | `GET /api/portfolio/rebalancing/{id}` |
| `mf_digest` | Monthly digest content | `GET /api/portfolio/digest/{id}` |
| `mf_scheme_alternatives` | Alternatives for one scheme | `GET /api/scheme/alternatives/{isin}` |

All accept `risk_profile` where relevant (conservative/moderate/aggressive). **SEBI note:** recommendations/rebalancing/next-best-action must be framed as educational in chat output.

---

## 7. Equity Analytics (stock-portfolio-doctor)

| Tool | Intent | Endpoint |
|---|---|---|
| `equity_analyze` | Full stock-portfolio diagnostic | `GET/POST stock-doctor /analyze` |
| `equity_pdf` | Equity report PDF | `GET/POST stock-doctor /pdf` |

---

## 8. IPO

| Tool | Intent | Source |
|---|---|---|
| `get_ipo_master` | List/lookup IPOs | SP `usp_GetIpoMaster` |
| `get_ipo_by_symbol` | IPO detail by symbol | SP `Proc_IPO_GetIPO_DetailsBySymbol_v3` |

---

## Parameter conventions (learned from the DB)

- **`@Type`** on unified SPs = asset class: `MF` / `EQUITY` / `ETF`.
- **Family view** = pass `@IsFamilyView = 1` + `@FamilyId` (on SPs that support it: `usp_GetSummaryByType`, `usp_GetTransactions`, `usp_GetFamilyDashboard`).
- **Paging** = `@PageNumber` + `@PageSize` on list SPs (holdings, transactions, bank txns).
- **Date range** = `@FromDate` / `@ToDate` (date type) on `usp_GetTransactions`.
- **ID keys differ by service** — resolve once, then use the right key:
  - MF analytics + equity → `client_code` / `PAN`
  - Bank analyzer → `mobile`
  - DB SPs → `user_id`
  - `sp_aa_resolve_client` maps between them.

---

## Coverage summary

| Domain | Data tools | Analytics tools | Status |
|---|---|---|---|
| Mutual funds | ✅ SPs | ✅ 18 endpoints | Fully covered |
| Equity/stocks | ✅ SPs | ✅ /analyze | Covered |
| ETF | ✅ SPs | — | Data only |
| Bank | ✅ SPs + API | ✅ overview/compare | Covered |
| Family | ✅ SPs | (fan-out of above) | Covered |
| IPO | ✅ SPs | — | Data only |
| Credit | tables exist | — | Not yet exposed |

**Takeaway:** the tool menu is ~90% already built. The orchestrator's job is to expose these as function-calling tools and pick the right one per question.
