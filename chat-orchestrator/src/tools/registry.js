/**
 * registry.js — the "menu" the LLM chooses from.
 *
 * Each tool has:
 *   - name / description / input  → what the LLM sees (function-calling schema)
 *   - exec                        → how the orchestrator runs it (SP or HTTP)
 *
 * The LLM only ever sees name/description/input. It never sees SQL, SP names,
 * or user IDs. Identity (userId / clientId / mobile / familyId) is injected by
 * the orchestrator from the authenticated session via `ctx`, NOT by the model.
 *
 * Mirrors TOOL_REGISTRY.md. Add tools by adding entries here.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import nodePath from 'node:path';
import { T } from '../db/mssql.js';
import { createRetriever } from './retrieval.js';

// Canonical type tokens the DB SPs expect (lowercase). Different SPs accept
// different subsets — see per-tool enums below.
const HOLDING_TYPES = ['mf', 'stock', 'etf']; // usp_GetHoldings (null = all)
const SUMMARY_TYPES = ['mf', 'stock', 'etf', 'bank', 'all']; // usp_GetSummaryByType (required)
const TXN_TYPES = ['mf', 'stock', 'etf']; // usp_GetTransactions — bank goes to get_bank_transactions

export const TOOLS = [
  // ── Holdings ──────────────────────────────────────────────────────────────
  {
    name: 'get_holdings',
    description: 'List what the user currently holds (funds/stocks/ETFs), including checking if they own a specific named security ("do I own ITC", "my TCS holding"). Returns the LIST only — no profit/loss or returns. For fund performance/returns use mf_holdings_detail instead. Supports asset type filter and text search.',
    input: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: HOLDING_TYPES, description: 'Asset class: mf, stock, or etf. Omit for all.' },
        search: { type: 'string', description: 'Optional name/keyword search.' },
        page: { type: 'integer', default: 1 },
        pageSize: { type: 'integer', default: 50 },
      },
    },
    exec: {
      kind: 'sp', sp: 'usp_GetHoldings',
      map: (a, ctx) => [
        { name: 'UserID', type: T.nvarchar(200), value: ctx.userId },
        { name: 'Type', type: T.nvarchar(20), value: a.type ?? null },
        { name: 'Search', type: T.nvarchar(400), value: a.search ?? null },
        { name: 'PageNumber', type: T.int(), value: a.page ?? 1 },
        { name: 'PageSize', type: T.int(), value: a.pageSize ?? 50 },
      ],
    },
  },
  {
    name: 'get_summary_by_type',
    description: 'Totals per asset type: current value, invested, profit/loss. Use for "how much is my portfolio worth", "total value", "am I in profit". Defaults to all assets.',
    input: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: SUMMARY_TYPES, default: 'all', description: 'Asset class: mf, stock, etf, bank, or all.' },
        familyView: { type: 'boolean', default: false, description: 'Include whole family.' },
      },
    },
    exec: {
      kind: 'sp', sp: 'usp_GetSummaryByType',
      map: (a, ctx) => [
        { name: 'UserId', type: T.nvarchar(200), value: ctx.userId },
        { name: 'Type', type: T.nvarchar(40), value: a.type ?? 'all' },
        { name: 'IsFamilyView', type: T.bit(), value: a.familyView ? 1 : 0 },
        { name: 'FamilyId', type: T.nvarchar(200), value: a.familyView ? ctx.familyId ?? null : null },
      ],
    },
  },

  // ── Transactions ──────────────────────────────────────────────────────────
  {
    name: 'get_transactions',
    description: 'Investment transaction history for mutual funds, stocks or ETFs — "show my transactions", "what did I buy/sell", "my MF activity last month". For BANK account transactions use get_bank_transactions instead. Supports date range and search.',
    input: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: TXN_TYPES, default: 'mf', description: 'Asset class: mf, stock, etf, or bank.' },
        fromDate: { type: 'string', description: 'YYYY-MM-DD inclusive start.' },
        toDate: { type: 'string', description: 'YYYY-MM-DD inclusive end.' },
        search: { type: 'string' },
        page: { type: 'integer', default: 1 },
        pageSize: { type: 'integer', default: 50 },
        familyView: { type: 'boolean', default: false },
      },
    },
    exec: {
      kind: 'sp', sp: 'usp_GetTransactions',
      map: (a, ctx) => [
        { name: 'UserID', type: T.nvarchar(200), value: ctx.userId },
        { name: 'Type', type: T.nvarchar(20), value: a.type ?? 'mf' },
        { name: 'FromDate', type: T.date(), value: a.fromDate ?? null },
        { name: 'ToDate', type: T.date(), value: a.toDate ?? null },
        { name: 'Search', type: T.nvarchar(400), value: a.search ?? null },
        { name: 'PageNumber', type: T.int(), value: a.page ?? 1 },
        { name: 'PageSize', type: T.int(), value: a.pageSize ?? 50 },
        { name: 'IsFamilyView', type: T.bit(), value: a.familyView ? 1 : 0 },
      ],
    },
  },

  // ── Allocations ───────────────────────────────────────────────────────────
  {
    name: 'get_sector_allocation',
    description: 'Overall portfolio split by sector across ALL holdings. Use for any general sector question — "what sectors am I in", "my FMCG/IT/pharma exposure", "how much am I invested in <sector>", "am I concentrated". This is the DEFAULT for sector questions unless the user explicitly says "mutual fund".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'sp', sp: 'usp_GetSectorAllocationByUser',
      map: (a, ctx) => [{ name: 'UserId', type: T.nvarchar(200), value: ctx.userId }],
    },
  },
  {
    name: 'get_marketcap_allocation',
    description: 'Split by market cap (large/mid/small). Use for "large cap vs small cap", "market cap breakdown".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'sp', sp: 'usp_GetMarketCapAllocationByUser',
      map: (a, ctx) => [{ name: 'UserId', type: T.nvarchar(200), value: ctx.userId }],
    },
  },

  // ── Bank ──────────────────────────────────────────────────────────────────
  {
    name: 'get_bank_summary',
    description: 'Bank account balances / summary. Use for "my bank balance", "how much cash", "bank overview".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'sp', sp: 'usp_GetUserBankSummary',
      map: (a, ctx) => [{ name: 'UserId', type: T.nvarchar(200), value: ctx.userId }],
    },
  },
  {
    name: 'get_bank_transactions',
    description: 'BANK ACCOUNT transactions — debits, credits, passbook/statement entries from bank accounts. Use whenever the user mentions "bank" with transactions/activity/history, in any language (e.g. "bank transactions", "bank transactns dikhao", "recent debits", "money in/out of my account"). NOT for mutual fund / stock trades (use get_transactions for those).',
    input: {
      type: 'object',
      properties: {
        type: { type: 'string', description: 'CREDIT or DEBIT (optional).' },
        mode: { type: 'string', description: 'Payment mode filter (optional).' },
        page: { type: 'integer', default: 1 },
        pageSize: { type: 'integer', default: 50 },
      },
    },
    exec: {
      kind: 'sp', sp: 'usp_GetUserBankTransactions',
      map: (a, ctx) => [
        { name: 'UserId', type: T.nvarchar(100), value: ctx.userId },
        { name: 'Type', type: T.nvarchar(40), value: a.type ?? null },
        { name: 'Mode', type: T.nvarchar(40), value: a.mode ?? null },
        { name: 'PageNumber', type: T.int(), value: a.page ?? 1 },
        { name: 'PageSize', type: T.int(), value: a.pageSize ?? 50 },
      ],
    },
  },

  // ── MF Analytics (existing growmint-aiml service, keyed by client_code) ─────
  {
    name: 'mf_health_score',
    description: 'Mutual-fund portfolio health score (5 components) with top actions. Use for "how healthy is my portfolio", "rate my MF portfolio".',
    input: {
      type: 'object',
      properties: {
        risk_profile: { type: 'string', enum: ['conservative', 'moderate', 'aggressive'], default: 'moderate' },
      },
    },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/health-score/${encodeURIComponent(ctx.clientId)}`,
      query: (a) => ({ risk_profile: a.risk_profile ?? 'moderate' }),
    },
  },
  {
    name: 'mf_overlap',
    description: 'Fund overlap — shared-stock analysis across equity funds (hidden concentration). Use for "do my funds overlap", "am I doubling up".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/overlap/${encodeURIComponent(ctx.clientId)}`,
    },
  },
  {
    name: 'mf_capital_gains',
    description: 'Capital gains (FIFO): realised by financial year + unrealised STCG/LTCG + tax estimate. Use for "capital gains", "tax on my funds".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/capital-gains/${encodeURIComponent(ctx.clientId)}`,
    },
  },
  {
    name: 'mf_sip_analysis',
    description: 'Per-SIP performance: invested, value, gain, SIP XIRR. Use for "how are my SIPs doing", "SIP returns".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/sip-analysis/${encodeURIComponent(ctx.clientId)}`,
    },
  },
  {
    name: 'mf_trend',
    description: 'MF portfolio value over time, true XIRR, and max drawdown. Use for "how has my portfolio grown", "my returns", "XIRR".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/trend/${encodeURIComponent(ctx.clientId)}`,
    },
  },
  {
    name: 'mf_forecast',
    description: 'Monte-Carlo projection of MF value (data-driven). Use for "what will my portfolio be worth", "project my SIP", "future value".',
    input: {
      type: 'object',
      properties: {
        years: { type: 'integer', default: 10 },
        monthly_sip: { type: 'integer', default: 0, description: 'Assumed ongoing monthly SIP in rupees.' },
      },
    },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/forecast/${encodeURIComponent(ctx.clientId)}`,
      query: (a) => ({ years: a.years ?? 10, monthly_sip: a.monthly_sip ?? 0 }),
    },
  },
  {
    name: 'mf_smart_alerts',
    description: 'Prioritised "what needs attention" for MF portfolio (underperformance, drift, concentration, stopped SIPs, exit-load, ELSS). Use for "what should I look at", "any issues".',
    input: {
      type: 'object',
      properties: {
        risk_profile: { type: 'string', enum: ['conservative', 'moderate', 'aggressive'], default: 'moderate' },
      },
    },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/smart-alerts/${encodeURIComponent(ctx.clientId)}`,
      query: (a) => ({ risk_profile: a.risk_profile ?? 'moderate' }),
    },
  },
  {
    name: 'mf_holdings_detail',
    description: 'Per-fund PERFORMANCE: current value vs invested, profit/loss, returns. Use for ANY question about how a fund is doing — "which funds are up/down", "best/worst performing fund", "least performing MF", "how is my Quant fund performing", "return on my Axis fund", "is my HDFC fund in profit". Prefer this over get_holdings whenever performance/returns are implied.',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/holdings/${encodeURIComponent(ctx.clientId)}`,
    },
  },
  {
    name: 'mf_rolling_returns',
    description: 'Rolling 1Y/3Y return consistency per equity fund. Use for "how consistent are my funds", "rolling returns".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/rolling-returns/${encodeURIComponent(ctx.clientId)}`,
    },
  },
  {
    name: 'mf_tax_harvest',
    description: 'Tax-harvesting opportunities: tax-free LTCG booking + loss harvesting with estimated tax saved. Use for "how to save tax", "tax harvesting".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/tax-harvest/${encodeURIComponent(ctx.clientId)}`,
    },
  },
  {
    name: 'mf_next_best_action',
    description: 'Ranked "do this next" actions with estimated rupee benefit. Educational, not directive. Use for "what should I do", "how to improve my portfolio".',
    input: {
      type: 'object',
      properties: {
        risk_profile: { type: 'string', enum: ['conservative', 'moderate', 'aggressive'], default: 'moderate' },
      },
    },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/next-best-action/${encodeURIComponent(ctx.clientId)}`,
      query: (a) => ({ risk_profile: a.risk_profile ?? 'moderate' }),
    },
  },
  {
    name: 'mf_recommendations',
    description: 'Educational fund ideas: best-in-class in categories you hold + funds similar investors hold. Informational only, NOT buy/sell advice. Use for "fund ideas", "what funds are good", "recommend funds".',
    input: {
      type: 'object',
      properties: {
        risk_profile: { type: 'string', enum: ['conservative', 'moderate', 'aggressive'], default: 'moderate' },
      },
    },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/recommendations/${encodeURIComponent(ctx.clientId)}`,
      query: (a) => ({ risk_profile: a.risk_profile ?? 'moderate' }),
    },
  },
  {
    name: 'mf_peer_benchmark',
    description: 'How the user compares vs similar investors ("beats X% of peers"). Use for "how do I compare", "am I doing better than others".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/peer-benchmark/${encodeURIComponent(ctx.clientId)}`,
    },
  },
  {
    name: 'mf_rebalancing',
    description: 'Rebalancing view vs a target allocation. Educational framing only. Use for "should I rebalance", "is my allocation off".',
    input: {
      type: 'object',
      properties: {
        risk_profile: { type: 'string', enum: ['conservative', 'moderate', 'aggressive'], default: 'moderate' },
      },
    },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a, ctx) => `/api/portfolio/rebalancing/${encodeURIComponent(ctx.clientId)}`,
      query: (a) => ({ risk_profile: a.risk_profile ?? 'moderate' }),
    },
  },
  {
    name: 'mf_scheme_alternatives',
    description: 'Alternatives to a specific fund (by ISIN). Educational. Use for "alternatives to this fund", "similar but better funds".',
    input: {
      type: 'object',
      properties: { isin: { type: 'string', description: 'ISIN of the fund to find alternatives for.' } },
      required: ['isin'],
    },
    exec: {
      kind: 'http', base: 'mfAiml', method: 'GET',
      path: (a) => `/api/scheme/alternatives/${encodeURIComponent(a.isin)}`,
    },
  },

  // ── More SP data tools ──────────────────────────────────────────────────────
  {
    name: 'get_stock_wise_holding',
    description: 'Detail for one stock/fund by ISIN (how much held, value). Use for "how much of X do I have", "my TCS position".',
    input: {
      type: 'object',
      properties: { isin: { type: 'string', description: 'ISIN of the security.' } },
      required: ['isin'],
    },
    exec: {
      kind: 'sp', sp: 'usp_GetStockWiseHolding',
      map: (a, ctx) => [
        { name: 'UserId', type: T.nvarchar(200), value: ctx.userId },
        { name: 'Isin', type: T.nvarchar(100), value: a.isin },
      ],
    },
  },
  {
    name: 'get_transaction_summary',
    description: 'Aggregated transaction summary across the portfolio. Use for "summary of my activity", "how much have I invested overall".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'sp', sp: 'usp_GetUserTransactionSummary',
      map: (a, ctx) => [{ name: 'UserId', type: T.nvarchar(100), value: ctx.userId }],
    },
  },
  {
    name: 'get_monthly_portfolio_history',
    description: 'Portfolio value month-by-month over time. Use for "how has my value changed", "portfolio growth history".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'sp', sp: 'sp_GetMonthlyPortfolioHistory',
      map: (a, ctx) => [{ name: 'user_id', type: T.nvarchar(510), value: ctx.userId }],
    },
  },
  {
    name: 'get_mf_sector_allocation',
    description: 'Mutual-fund-ONLY sector split. Use ONLY when the user explicitly limits to mutual funds — "my MF sector breakdown", "what sectors are my funds in". For general sector exposure use get_sector_allocation.',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'sp', sp: 'usp_GetMfSectorAllocationByUser',
      map: (a, ctx) => [{ name: 'UserId', type: T.nvarchar(200), value: ctx.userId }],
    },
  },
  {
    name: 'get_mf_marketcap_allocation',
    description: 'Mutual-fund-only market-cap split (large/mid/small). Use for "MF large vs small cap".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'sp', sp: 'usp_GetMfMarketCapAllocationByUser',
      map: (a, ctx) => [{ name: 'UserId', type: T.nvarchar(200), value: ctx.userId }],
    },
  },

  // ── Bank analyzer (HTTP, keyed by mobile) ───────────────────────────────────
  {
    name: 'bank_overview',
    description: 'Rich bank spending analysis by category and payee. Use for "my spending", "where does my money go", "expense breakdown".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'http', base: 'bankAnalyzer', method: 'GET',
      path: () => `/overview`,
      query: (a, ctx) => ({ mobile: ctx.mobile }),
    },
  },
  {
    name: 'bank_overview_transactions',
    description: 'Bank spending transactions filtered by category or payee. Use for "how much did I spend on X", "payments to Y".',
    input: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Spend category filter.' },
        payee: { type: 'string', description: 'Payee filter.' },
      },
    },
    exec: {
      kind: 'http', base: 'bankAnalyzer', method: 'GET',
      path: () => `/overview/transactions`,
      query: (a, ctx) => ({ mobile: ctx.mobile, category: a.category ?? '', payee: a.payee ?? '' }),
    },
  },
  {
    name: 'bank_compare',
    description: 'Side-by-side comparison across the user\'s banks. Use for "compare my bank accounts", "which bank has most".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'http', base: 'bankAnalyzer', method: 'GET',
      path: () => `/compare`,
      query: (a, ctx) => ({ mobile: ctx.mobile }),
    },
  },

  // ── Equity (stock-portfolio-doctor) ─────────────────────────────────────────
  {
    name: 'equity_analyze',
    description: 'Full stock-portfolio diagnostic (risk, concentration, quality) for equity holdings. Use for "analyze my stocks", "how good is my stock portfolio".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'http', base: 'stockDoctor', method: 'GET',
      path: () => `/analyze`,
      query: (a, ctx) => ({ id: ctx.clientId }),
    },
  },

  // ── Family (SP; needs the user's family_id, resolved at session start) ───────
  {
    name: 'get_family_dashboard',
    description: 'Whole-family overview across all linked members. Use for "family net worth", "how is my family doing", "combined portfolio".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'sp', sp: 'usp_GetFamilyDashboard', need: 'familyId',
      map: (a, ctx) => [
        { name: 'FamilyId', type: T.nvarchar(200), value: ctx.familyId },
        { name: 'IsFamilyView', type: T.bit(), value: 1 },
      ],
    },
  },
  {
    name: 'get_family_holdings',
    description: 'Family holdings by asset type across members. Use for "family mutual funds", "what does my family hold".',
    input: {
      type: 'object',
      properties: { type: { type: 'string', enum: HOLDING_TYPES, description: 'mf, stock, or etf.' } },
    },
    exec: {
      kind: 'sp', sp: 'usp_GetFamilyHoldings', need: 'familyId',
      map: (a, ctx) => [
        { name: 'FamilyId', type: T.nvarchar(200), value: ctx.familyId },
        { name: 'Type', type: T.nvarchar(40), value: a.type ?? null },
      ],
    },
  },
  {
    name: 'get_family_bank_summary',
    description: 'Family bank balances summary. Use for "family bank balance", "total family cash".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'sp', sp: 'usp_GetFamilyUserBankSummary', need: 'userId',
      map: (a, ctx) => [{ name: 'UserId', type: T.nvarchar(200), value: ctx.userId }],
    },
  },
  {
    name: 'get_family_fip_details',
    description: 'Per-member, per-FIP (institution) breakdown for the family. Use for "which member has what", "family accounts by bank/AMC".',
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'sp', sp: 'sp_GetFIPWiseFamilyDetails', need: 'familyId',
      map: (a, ctx) => [
        { name: 'family_id', type: T.nvarchar(200), value: ctx.familyId },
        { name: 'IsFamilyView', type: T.bit(), value: 1 },
      ],
    },
  },

  // ── IPO ─────────────────────────────────────────────────────────────────────
  {
    name: 'get_ipo_applications',
    description: "The user's own IPO activity — bids/applications they placed, with status. Use for \"my IPO applications\", \"which IPOs did I bid\", \"IPO bid status\".",
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'query', need: 'userId',
      sql: (a, ctx) => ({
        text: `SELECT TOP 50 activity_type, entity_type, symbol, application_number,
                      bid_reference_number, status, reason, source, createdAt
               FROM tbl_ipo_activity_logs
               WHERE user_id = @uid
               ORDER BY createdAt DESC`,
        params: [{ name: 'uid', type: T.nvarchar(200), value: ctx.userId }],
      }),
    },
  },
  {
    name: 'get_ipo_list',
    description: 'Browse or search the LIST of available IPOs (open, upcoming, listed). Use ONLY for general browsing — "current IPOs", "upcoming IPOs", "any IPOs open". Do NOT use when the user names a specific IPO and wants its details — use get_ipo_details for that.',
    input: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Name/keyword search.' },
        type: { type: 'string', description: 'IPO type filter (e.g. open/upcoming/listed), if known.' },
        page: { type: 'integer', default: 1 },
        limit: { type: 'integer', default: 20 },
      },
    },
    exec: {
      kind: 'sp', sp: 'usp_GetIpoMaster', need: 'userId',
      map: (a) => [
        { name: 'symbol', type: T.nvarchar(50), value: null },
        { name: 'search', type: T.nvarchar(200), value: a.search ?? null },
        { name: 'type', type: T.nvarchar(50), value: a.type ?? null },
        { name: 'page', type: T.int(), value: a.page ?? 1 },
        { name: 'limit', type: T.int(), value: a.limit ?? 20 },
      ],
    },
  },
  {
    name: 'get_ipo_details',
    description: 'Details of ONE specific IPO named by the user — price band, open/close dates, lot size, GMP, listing date, allotment date, subscription status. Use whenever the user names an IPO ("details of X IPO", "price band for X IPO", "listing date of X IPO").',
    input: {
      type: 'object',
      properties: { symbol: { type: 'string', description: 'IPO symbol.' } },
      required: ['symbol'],
    },
    exec: {
      kind: 'sp', sp: 'Proc_IPO_GetIPO_DetailsBySymbol_v3', need: 'userId',
      map: (a) => [{ name: 'symbol', type: T.nvarchar(50), value: a.symbol }],
    },
  },

  // ── Credit (no SP — direct parameterised query) ─────────────────────────────
  {
    name: 'get_credit_score',
    description: "The user's credit score and recent credit-enquiry (CAPS) activity. Use for \"my credit score\", \"CIBIL score\", \"credit report summary\".",
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'query', need: 'userId',
      sql: (a, ctx) => ({
        text: `SELECT TOP 1 report_number, report_date, fci_rex_score, fci_rex_score_confid_level,
                      total_caps_last_30_days, caps_last_30_days, total_caps_last_90_days
               FROM tbl_credit_report
               WHERE user_id = @uid
               ORDER BY createdAt DESC`,
        params: [{ name: 'uid', type: T.nvarchar(200), value: ctx.userId }],
      }),
    },
  },
  {
    name: 'get_credit_accounts',
    description: "The user's credit accounts (loans, cards) with balances and status. Use for \"my loans\", \"credit card dues\", \"outstanding debt\".",
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'query', need: 'userId',
      sql: (a, ctx) => ({
        text: `SELECT TOP 50 a.subscriber_name, a.account_type_description, a.portfolio_type_description,
                      a.current_balance, a.credit_limit_amount, a.amount_past_due,
                      a.account_status_description, a.open_date, a.date_reported
               FROM tbl_credit_report r
               JOIN tbl_credit_account a ON a.credit_report_id = r.uuid
               WHERE r.user_id = @uid
               ORDER BY a.current_balance DESC`,
        params: [{ name: 'uid', type: T.nvarchar(200), value: ctx.userId }],
      }),
    },
  },

  // ── Vehicle (no SP — direct parameterised query) ────────────────────────────
  {
    name: 'get_vehicles',
    description: "The user's linked vehicles with registration, insurance and RC details. Use for \"my vehicles\", \"car insurance expiry\", \"RC details\".",
    input: { type: 'object', properties: {} },
    exec: {
      kind: 'query', need: 'userId',
      sql: (a, ctx) => ({
        text: `SELECT v.vehicle_number, v.vehicle_manufacturer_name, v.model, v.fuel_type,
                      v.reg_no, v.reg_date, v.rc_expiry_date, v.vehicle_insurance_company_name,
                      v.vehicle_insurance_upto, v.owner
               FROM tbl_user_vehicle_details u
               JOIN tbl_vehicle_details v ON v.vehicle_number = u.vehicle_number
               WHERE u.user_id = @uid AND u.is_deleted = 0
               ORDER BY u.last_used_date DESC`,
        params: [{ name: 'uid', type: T.nvarchar(200), value: ctx.userId }],
      }),
    },
  },
];

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));
export const getTool = (name) => BY_NAME.get(name);

// ── Tool retrieval — hybrid shortlist before the LLM call ────────────────────
// Sending all 41 tool schemas every request is the main latency cost (prefill).
// The hybrid retriever narrows to ~5 likely tools (BM25 tool docs + a weighted
// vote over the labeled example questions + phrase aliases), shrinking the tool
// schema payload ~2.6x while raising held-out recall vs the old keyword filter.
const CORE = ['get_summary_by_type', 'get_holdings', 'get_transactions', 'mf_holdings_detail',
  'get_sector_allocation', 'get_bank_summary', 'get_credit_score'];

// The hybrid retriever (./retrieval.js) fuses BM25 over tool descriptions,
// BM25 over the ~14k labeled example questions (weighted vote) and curated
// phrase aliases. It is built lazily so merely importing the registry for
// schema conversion does not read/index the JSONL.
let _retriever = null;
function getRetriever() {
  if (_retriever) return _retriever;
  let examples = [];
  try {
    const here = nodePath.dirname(fileURLToPath(import.meta.url)); // .../src/tools
    const file = nodePath.join(here, '..', '..', 'training', 'output', 'questions.jsonl');
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line);
        if (r && r.text && r.tool) examples.push({ text: r.text, tool: r.tool });
      } catch { /* skip malformed line */ }
    }
  } catch { /* examples are optional: tool-doc BM25 + aliases still work */ }
  _retriever = createRetriever({
    tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
    examples,
  });
  return _retriever;
}

/** Full hybrid ranking for a message: { ranked, scores, noTool, vote, ... }. */
export function rankTools(message) {
  return getRetriever().rank(message);
}

/**
 * Return up to k tool names relevant to a message. Backwards-compatible with
 * the old keyword selector; the orchestrator calls this once per turn.
 * The tuned default shortlist is 5 tools (held-out hit@5 ≈ 0.99).
 */
export function selectToolNames(message, k = 5) {
  // Ops knob: TOOL_SHORTLIST_K overrides the shortlist size without a code change.
  const envK = Number(process.env.TOOL_SHORTLIST_K);
  const limit = Number.isFinite(envK) && envK > 0 ? Math.min(Math.floor(envK), TOOLS.length) : k;
  if (!String(message ?? '').trim()) {
    return CORE.filter((n) => BY_NAME.has(n)).slice(0, limit);
  }
  const { ranked } = getRetriever().rank(message);
  const names = ranked.slice(0, limit);
  if (names.length === 0) return CORE.filter((n) => BY_NAME.has(n)).slice(0, limit);
  return names;
}

/** Convert registry to Anthropic tool-use schema (optionally a named subset). */
export function toAnthropicTools(names) {
  const list = names ? TOOLS.filter((t) => names.includes(t.name)) : TOOLS;
  return list.map((t) => ({ name: t.name, description: t.description, input_schema: t.input }));
}

/** Convert registry to OpenAI / vLLM function-calling schema (optionally a named subset). */
export function toOpenAITools(names) {
  const list = names ? TOOLS.filter((t) => names.includes(t.name)) : TOOLS;
  return list.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.input },
  }));
}
