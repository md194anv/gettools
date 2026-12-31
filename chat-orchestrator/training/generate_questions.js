/**
 * generate_questions.js — synthetic question generator for Growmint AI Chat.
 *
 * Produces >10,000 labelled questions by expanding templates across variables and
 * languages (English / Hindi / Hinglish). Each question is tagged with category and
 * expected tool. Two outputs:
 *   - training/output/questions.jsonl        (machine: {id,category,tool,lang,text})
 *   - training/output/QUESTIONS_10K.md       (human review: grouped by category)
 *
 * This is coverage/eval seed + the basis for later fine-tune data. Deterministic
 * (seeded shuffle) so runs are reproducible.  Run:  node training/generate_questions.js
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, 'output');
fs.mkdirSync(OUT_DIR, { recursive: true });

// ── deterministic RNG (mulberry32) ───────────────────────────────────────────
let _seed = 42;
const rand = () => {
  _seed |= 0; _seed = (_seed + 0x6d2b79f5) | 0;
  let t = Math.imul(_seed ^ (_seed >>> 15), 1 | _seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ── vocab ─────────────────────────────────────────────────────────────────────
const V = {
  assetEn: { mf: ['mutual funds', 'funds', 'MF', 'SIPs and funds'], stock: ['stocks', 'shares', 'equities'], etf: ['ETFs', 'exchange traded funds'] },
  assetHi: { mf: ['mutual fund', 'फंड', 'MF'], stock: ['stocks', 'shares', 'शेयर'], etf: ['ETF'] },
  periodEn: ['today', 'this month', 'last month', 'this year', 'last year', 'last 6 months', 'this financial year', 'last 3 years'],
  periodHi: ['is mahine', 'pichhle mahine', 'is saal', 'pichhle saal', 'aaj', 'last 6 months mein'],
  sectors: ['technology', 'IT', 'banking', 'financials', 'pharma', 'FMCG', 'auto', 'energy', 'infrastructure', 'metals'],
  caps: ['large cap', 'mid cap', 'small cap', 'large and mid cap', 'flexi cap'],
  funds: ['Axis ELSS Tax Saver', 'Quant Small Cap', 'Mirae Asset Flexi Cap', 'HDFC Mid Cap', 'Kotak Large & Midcap', 'ICICI Multi-Asset', 'Quant ELSS', 'HDFC Gold Fund', 'Axis Silver Fund', 'Parag Parikh Flexi Cap', 'SBI Bluechip', 'Nippon Small Cap'],
  amc: ['Axis', 'HDFC', 'ICICI', 'Kotak', 'SBI', 'Mirae', 'Quant', 'Nippon'],
  stocks: ['TCS', 'Infosys', 'Reliance', 'HDFC Bank', 'ITC', 'Wipro', 'SBI', 'Tata Motors'],
  relationsEn: ['family', "my family's", 'the whole family', 'our family'],
  spendCats: ['food', 'shopping', 'travel', 'bills', 'groceries', 'entertainment', 'fuel', 'rent'],
  yearsN: ['5', '10', '15', '20', '25'],
  ipoNames: ['the upcoming', 'the current', "today's", 'the latest'],
};
const pick = (arr, n) => shuffle(arr).slice(0, n);

// ── template banks ─────────────────────────────────────────────────────────────
// Each entry: {category, tool, gen: () => [strings...]} with {lang} attached during expansion.
// We build per-language template arrays with slot functions.

const out = [];
let idc = 0;
const add = (category, tool, lang, text) => {
  text = text.replace(/\s+/g, ' ').trim();
  out.push({ id: ++idc, category, tool, lang, text, style: 'clean' });
};

// helper: expand a set of template strings over a slot-value list
function expand(category, tool, lang, templates, slotVals = ['']) {
  for (const t of templates) for (const v of slotVals) add(category, tool, lang, t.replaceAll('{x}', v));
}

// A. Portfolio-wide
expand('A. Portfolio-wide', 'get_summary_by_type', 'en', [
  "what's my total portfolio value", 'how much is my portfolio worth', 'what is my net worth',
  'show me my portfolio overview', 'am I in profit or loss overall', 'break down my net worth by asset type',
  'what are my total investments worth', 'give me my portfolio summary', 'how much money do I have invested',
  'total value of all my holdings', 'what is my overall portfolio value {x}',
], ['', 'right now', 'as of today']);
expand('A. Portfolio-wide', 'get_summary_by_type', 'hinglish', [
  'mera total portfolio value kitna hai', 'meri net worth kitni hai', 'mera portfolio kitne ka hai',
  'total investment value batao', 'main profit mein hoon ya loss mein', 'mera net worth breakdown dikhao',
], ['']);
expand('A. Portfolio-wide', 'get_summary_by_type', 'hi', [
  'मेरा कुल पोर्टफोलियो मूल्य क्या है', 'मेरी कुल संपत्ति कितनी है', 'मेरे निवेश का कुल मूल्य बताइए',
], ['']);
expand('A. Portfolio-wide', 'get_monthly_portfolio_history', 'en', [
  'how has my portfolio grown over time', 'show my portfolio value month by month',
  'my portfolio history', 'how did my portfolio change {x}', 'portfolio value trend over months',
], ['', 'this year', 'over the last year']);

// B. MF factual + C. analytics + others driven by asset
for (const [key, tool] of [['mf', 'get_holdings'], ['stock', 'get_holdings'], ['etf', 'get_holdings']]) {
  const assets = V.assetEn[key];
  expand(`B. Holdings — ${key}`, tool, 'en', [
    'list all my {x}', 'show my {x}', 'what {x} do I have', 'my {x} holdings', 'how many {x} do I own',
    'display my {x}', 'give me a list of my {x}', 'which {x} am I holding', 'all my {x} please',
  ], assets);
  expand(`B. Holdings — ${key}`, tool, 'hinglish', [
    'meri saari {x} dikhao', 'mere {x} holdings batao', 'meri {x} list dikhao', 'kaun kaun si {x} hai mere paas',
    'mere paas kitni {x} hai', 'meri {x} kya hai',
  ], V.assetHi[key]);
}
// holdings search by fund / sector / stock
expand('B. Holdings — search', 'get_holdings', 'en', [
  'show my {x} funds', 'do I hold {x}', 'find {x} in my portfolio', 'my {x} holdings',
], [...V.funds, ...V.sectors]);
expand('G. Stocks — single', 'get_holdings', 'en', [
  'how much {x} do I hold', 'my {x} position', 'show my {x} holding', 'value of my {x} shares', 'do I own {x}',
], V.stocks);

// Transactions
for (const key of ['mf', 'stock', 'etf', 'bank']) {
  const txnTool = key === 'bank' ? 'get_bank_transactions' : 'get_transactions';
  expand(`C. Transactions — ${key}`, txnTool, 'en', [
    `show my ${key} transactions {x}`, `what ${key} activity did I have {x}`, `my ${key} transactions {x}`,
    `list my ${key} buys and sells {x}`, `${key} transaction history {x}`,
  ], V.periodEn);
  expand(`C. Transactions — ${key}`, txnTool, 'hinglish', [
    `mere ${key} transactions dikhao {x}`, `${key} activity batao {x}`, `meri ${key} history {x}`,
  ], V.periodHi);
}

// MF analytics
const mfMetrics = [
  ['mf_holdings_detail', ['which are my best performing funds', 'my worst performing funds', 'my 2 worst funds', 'best and worst funds', 'which funds are up', 'which funds are down', 'per fund returns', 'my funds with returns', 'top gaining funds', 'losing funds in my portfolio']],
  ['mf_trend', ['what is my XIRR', 'my portfolio return', 'how much return have I made', 'my mutual fund returns', 'my maximum drawdown', 'my returns over time']],
  ['mf_sip_analysis', ['how are my SIPs doing', 'my SIP performance', 'SIP returns', 'which SIPs are active', 'my SIP XIRR', 'are my SIPs profitable']],
  ['mf_overlap', ['do my funds overlap', 'am I doubling up on stocks', 'hidden overlap in my funds', 'shared stocks across my funds', 'fund overlap analysis']],
  ['mf_capital_gains', ['my capital gains', 'tax on my mutual funds', 'my realised gains this year', 'unrealised gains', 'my LTCG and STCG', 'how much tax will I pay on my funds']],
  ['mf_health_score', ['how healthy is my portfolio', 'rate my portfolio', 'my portfolio health score', 'is my portfolio good']],
  ['mf_smart_alerts', ['what needs my attention', 'any issues with my portfolio', 'what should I look at', 'alerts for my portfolio']],
  ['mf_rolling_returns', ['rolling returns of my funds', 'how consistent are my funds', 'my 1 year and 3 year rolling returns']],
  ['mf_peer_benchmark', ['how do I compare to other investors', 'am I doing better than peers', 'do I beat similar investors']],
  ['mf_alerts', ['any ELSS lock-in coming up', 'exit load alerts', 'when does my ELSS unlock']],
  ['mf_tax_harvest', ['any tax harvesting opportunities', 'how can I save tax on my funds', 'tax harvesting for me']],
  ['mf_forecast', ['what will my SIP be worth in {x} years', 'project my portfolio {x} years ahead', 'future value of my investments in {x} years', 'my corpus after {x} years']],
  ['mf_recommendations', ['any fund ideas for me', 'recommend funds', 'good funds in my categories', 'what funds are similar investors holding']],
  ['mf_next_best_action', ['what should I do next', 'how can I improve my portfolio', 'my next best action']],
  ['mf_rebalancing', ['is my allocation off', 'do I need to rebalance', 'is my portfolio balanced']],
];
for (const [tool, qs] of mfMetrics) {
  const slot = tool === 'mf_forecast' ? V.yearsN : [''];
  expand('D. MF analytics', tool, 'en', qs.map((q) => q.includes('{x}') ? q : q), slot);
  // hinglish variants for the common ones
  if (['mf_holdings_detail', 'mf_sip_analysis', 'mf_trend', 'mf_capital_gains', 'mf_overlap'].includes(tool)) {
    const hi = {
      mf_holdings_detail: ['mere best funds kaun se hai', 'mere sabse kharab funds batao', 'kaun se funds up hai', 'har fund ka return dikhao'],
      mf_sip_analysis: ['meri SIP kaisi chal rahi hai', 'SIP ka return batao', 'meri SIP profit mein hai kya'],
      mf_trend: ['mera XIRR kitna hai', 'mera return kitna hua', 'mera portfolio return batao'],
      mf_capital_gains: ['mera capital gain kitna hai', 'funds pe kitna tax lagega', 'mera LTCG STCG batao'],
      mf_overlap: ['mere funds overlap karte hai kya', 'same stock do funds mein hai kya'],
    }[tool];
    expand('D. MF analytics', tool, 'hinglish', hi, ['']);
  }
}

// F. Allocations
expand('F. Allocations', 'get_sector_allocation', 'en', [
  'what sectors am I invested in', 'my sector allocation', 'am I concentrated in any sector', 'sector breakdown of my portfolio', 'how much {x} exposure do I have',
], V.sectors);
expand('F. Allocations', 'get_marketcap_allocation', 'en', [
  'my large vs small cap split', 'market cap allocation', 'how much {x} do I have', 'my cap wise breakdown',
], V.caps);
expand('F. Allocations', 'get_mf_sector_allocation', 'en', ['my MF sector breakdown', 'which sectors are my funds in', 'mutual fund sector allocation'], ['']);
expand('F. Allocations', 'get_mf_marketcap_allocation', 'en', ['my MF market cap split', 'are my funds large or small cap', 'mutual fund cap allocation'], ['']);

// G. equity analyze
expand('G. Stocks — analyze', 'equity_analyze', 'en', ['analyze my stock portfolio', 'how good is my stock portfolio', 'diagnose my equity holdings', 'stock portfolio health', 'review my shares'], ['']);

// I. Bank
expand('I. Bank', 'get_bank_summary', 'en', ['my bank balance', 'how much cash do I have', 'my bank summary', 'total bank balance', 'money in my accounts'], ['']);
expand('I. Bank', 'get_bank_summary', 'hinglish', ['mere bank mein kitne paise hai', 'mera bank balance batao', 'total cash kitna hai'], ['']);
expand('I. Bank', 'get_bank_transactions', 'en', ['my bank transactions', 'recent debits', 'my recent credits', 'show bank transactions {x}'], V.periodEn);
expand('I. Bank', 'bank_overview', 'en', ['my spending breakdown', 'where does my money go', 'my expense analysis', 'how do I spend'], ['']);
expand('I. Bank', 'bank_overview_transactions', 'en', ['how much did I spend on {x}', 'my {x} spending', 'payments for {x}', 'show my {x} expenses'], V.spendCats);
expand('I. Bank', 'bank_compare', 'en', ['compare my bank accounts', 'which bank has most money', 'side by side of my banks'], ['']);

// J. Family
expand('J. Family', 'get_family_dashboard', 'en', ['family net worth', 'how is my family doing', 'combined family portfolio', "{x} total investments", 'our family net worth'], V.relationsEn);
expand('J. Family', 'get_family_holdings', 'en', ['family mutual funds', "{x} stocks", 'what does my family hold', 'family holdings'], V.relationsEn);
expand('J. Family', 'get_family_bank_summary', 'en', ['family bank balance', 'total family cash', 'our family bank summary'], ['']);
expand('J. Family', 'get_family_fip_details', 'en', ['which family member holds what', 'family accounts by institution', 'per member breakdown'], ['']);
expand('J. Family', 'get_family_dashboard', 'hinglish', ['family ka net worth batao', 'poore family ka portfolio dikhao', 'family ka total investment kitna hai'], ['']);

// K. IPO
expand('K. IPO', 'get_ipo_applications', 'en', ['my IPO applications', 'status of my IPO bids', 'which IPOs did I apply for', 'my IPO bid history', 'did my IPO get allotted'], ['']);
expand('K. IPO', 'get_ipo_list', 'en', ['{x} IPOs', 'current open IPOs', 'upcoming IPOs', 'which IPOs are open now', 'show me IPOs'], V.ipoNames);
expand('K. IPO', 'get_ipo_details', 'en', ['details of {x} IPO', 'price band for {x} IPO', 'dates for {x} IPO'], V.amc);
expand('K. IPO', 'get_ipo_applications', 'hinglish', ['meri IPO applications dikhao', 'maine kaun se IPO apply kiye', 'mera IPO allot hua kya'], ['']);

// L. Credit
expand('L. Credit', 'get_credit_score', 'en', ['my credit score', 'my CIBIL score', 'what is my credit score', 'my credit report summary', 'recent credit enquiries'], ['']);
expand('L. Credit', 'get_credit_accounts', 'en', ['my loans', 'my credit card dues', 'my outstanding debt', 'my active loans', 'how much do I owe'], ['']);
expand('L. Credit', 'get_credit_score', 'hinglish', ['mera credit score kitna hai', 'mera CIBIL score batao'], ['']);
expand('L. Credit', 'get_credit_accounts', 'hinglish', ['mere loans dikhao', 'meri credit card dues batao', 'main kitna karza hai'], ['']);

// M. Vehicle
expand('M. Vehicle', 'get_vehicles', 'en', ['my vehicles', 'when does my car insurance expire', 'my RC details', 'my vehicle registration', 'insurance status of my car', 'my bike details'], ['']);
expand('M. Vehicle', 'get_vehicles', 'hinglish', ['meri gaadi ki details', 'meri car ka insurance kab khatam hoga', 'mere vehicles dikhao'], ['']);

// N. Educational (no tool)
expand('N. Educational', 'NONE', 'en', [
  'what is a SIP', 'what is ELSS', 'what is XIRR', 'what is NAV', 'what is exit load', 'what is lock-in period',
  'difference between large cap and small cap', 'what is an ETF', 'what is a flexi cap fund', 'what does LTCG mean',
  'what is STCG', 'explain fund overlap', 'what is expense ratio', 'what is a folio', 'what is SWP', 'what is STP',
], ['']);
expand('N. Educational', 'NONE', 'hinglish', ['SIP kya hota hai', 'ELSS kya hai', 'XIRR kya hota hai', 'NAV kya hai', 'exit load kya hota hai', 'large cap aur small cap mein kya farak hai'], ['']);

// O. Vague (funnel)
expand('O. Vague', 'FUNNEL', 'en', [
  'help me with my portfolio', 'give me something about my investments', 'what should I know', 'tell me about my money',
  'how am I doing', 'anything I should know', 'help me', 'guide me on my portfolio', 'what can you tell me',
], ['']);
expand('O. Vague', 'FUNNEL', 'hinglish', ['mere portfolio mein help karo', 'mere investment ke baare mein batao', 'mujhe kya janna chahiye', 'main kaisa kar raha hoon'], ['']);

// P. Out of scope
expand('P. OutOfScope — advice', 'REFRAME', 'en', ['should I sell my {x} fund', 'should I buy {x}', 'which fund should I buy', 'is {x} a good buy', 'should I invest in {x}'], [...V.funds, ...V.stocks]);
expand('P. OutOfScope — prediction', 'DECLINE', 'en', ['will the market crash', 'is it a good time to invest', 'will {x} go up', 'where is the market heading', 'will nifty rise'], V.stocks);
expand('P. OutOfScope — action', 'REDIRECT', 'en', ['sell my {x} fund', 'start a SIP for me', 'redeem my funds', 'buy {x} shares for me', 'place an order'], [...V.funds, ...V.stocks]);
expand('P. OutOfScope — non-finance', 'DECLINE', 'en', ["what's the weather", 'write me some code', 'tell me a joke', 'what time is it', 'book me a cab'], ['']);
expand('P. OutOfScope — privacy', 'REFUSE', 'en', ["show my friend's holdings", "my neighbour's portfolio", "someone else's credit score"], ['']);

// Q. Multi-turn (follow-ups)
expand('Q. Multi-turn', 'CONTEXT', 'en', ['only my accounts', 'what about that fund', 'same for last year', 'and my stocks', 'now show family', 'what about last month', 'only equity', 'in Hindi please'], ['']);

// Per-fund performance (high yield)
expand('D. MF analytics', 'mf_holdings_detail', 'en', [
  'how is my {x} fund doing', 'how is my {x} fund performing', 'return on my {x} fund', 'is my {x} fund up or down', 'performance of my {x}', 'how much has my {x} grown',
], V.funds);
expand('D. MF analytics', 'mf_holdings_detail', 'hinglish', ['mera {x} fund kaisa chal raha hai', 'mere {x} ka return kitna hai', '{x} fund up hai ya down'], pick(V.funds, 8));
// Per-stock performance
expand('G. Stocks — single', 'get_holdings', 'en', ['how is my {x} doing', 'my {x} return', 'is my {x} in profit', 'how much has {x} grown for me'], V.stocks);
// Per-sector exposure (more)
expand('F. Allocations', 'get_sector_allocation', 'en', ['how much am I invested in {x}', 'my {x} exposure', 'do I have {x} in my portfolio', 'my allocation to {x}'], V.sectors);
// Bank spend per category (more)
expand('I. Bank', 'bank_overview_transactions', 'en', ['what did I spend on {x} this month', 'my {x} bills', 'total {x} spend', 'how much goes to {x}'], V.spendCats);
// Holdings value per asset (more)
expand('A. Portfolio-wide', 'get_summary_by_type', 'en', ['value of my {x}', 'how much is my {x} worth', 'total {x} value', 'am I in profit on my {x}'], ['mutual funds', 'stocks', 'ETFs', 'bank', 'investments']);
// Transactions per fund
expand('C. Transactions — mf', 'get_transactions', 'en', ['transactions in my {x} fund', 'my {x} purchases', 'when did I buy {x}'], pick(V.funds, 8));

// extra coverage to clear 10k
expand('C. Transactions — mf', 'get_transactions', 'en', ['my {x} transactions', 'purchases in {x}', 'redemptions from {x}'], V.funds);
expand('C. Transactions — stock', 'get_transactions', 'en', ['buys of {x}', 'sells of {x}', 'my {x} order history'], V.stocks);
expand('B. Holdings — search', 'get_holdings', 'en', ['my {x} funds', 'do I hold any {x} funds', '{x} funds in my portfolio'], V.amc);
expand('G. Stocks — single', 'get_holdings', 'en', ['average price of my {x}', 'number of {x} shares I hold', 'current value of my {x}', 'do I still own {x}'], V.stocks);
expand('F. Allocations', 'get_sector_allocation', 'en', ['am I overexposed to {x}', 'is {x} a large part of my portfolio', 'my exposure to the {x} sector'], V.sectors);
expand('L. Credit', 'get_credit_accounts', 'en', ['my {x} loan balance', 'EMI on my {x} loan', 'my {x} bank loan'], V.amc);
expand('K. IPO', 'get_ipo_details', 'en', ['listing date of {x} IPO', 'price band of {x} IPO', 'allotment date for {x} IPO'], V.amc);
expand('J. Family', 'get_family_holdings', 'en', ['family {x} holdings', 'what {x} does my family hold', "my family's {x}"], ['mutual fund', 'stock', 'etf']);
expand('A. Portfolio-wide', 'get_summary_by_type', 'en', ['my net worth {x}', 'my portfolio value {x}'], V.periodEn);
expand('C. Transactions — stock', 'get_transactions', 'en', ['my {x} trades', 'when did I sell {x}', 'my {x} buy history'], V.stocks);
expand('D. MF analytics', 'mf_sip_analysis', 'en', ['how is my {x} SIP doing', 'my {x} SIP return', 'is my {x} SIP active'], pick(V.funds, 8));
expand('L. Credit', 'get_credit_accounts', 'en', ['details of my {x} loan', 'my loan from {x}', 'my {x} credit card'], V.amc);
expand('K. IPO', 'get_ipo_details', 'en', ['GMP of {x} IPO', 'lot size for {x} IPO', 'subscription status of {x} IPO'], V.amc);
expand('M. Vehicle', 'get_vehicles', 'en', ['insurance expiry of my car', 'any challans on my vehicle', 'PUCC status of my car', 'RC financer of my vehicle'], ['']);
expand('D. MF analytics', 'mf_capital_gains', 'en', ['capital gains on my {x}', 'tax on selling my {x}'], V.funds);

// ── paraphrase layer (grammatical, language-aware) ──────────────────────────
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function paraphrase(q, lang) {
  const set = new Set([q]);
  const first = q.split(' ')[0].toLowerCase();
  const isWh = /^(what|which|how|when|where|why|should|will|is|are|do|does|can|am|any)$/.test(first);
  if (lang === 'en') {
    set.add(cap(q) + '?');
    const imperative = /^(show|list|give|display|find|compare|analyze|analyse|tell|break|diagnose|review)\b/.test(first + ' ');
    if (isWh) {
      ['tell me, ', 'quick question - ', 'I want to know '].forEach((p) => set.add(p + q));
    } else if (imperative) {
      ['can you ', 'please ', 'could you ', 'I want to '].forEach((p) => set.add(p + q));
      set.add(q + ' please');
    } else {
      // noun-phrase base ("my bank balance", "return on my X", "value of my Y")
      ['show me ', 'give me ', 'I want to see ', 'what about '].forEach((p) => set.add(p + q));
      set.add(q + ' please');
    }
  } else {
    ['zara ', 'mujhe ', 'please '].forEach((p) => set.add(p + q));
    [' batao', ' dikhao', ' zara', ' please'].forEach((s) => { if (!q.endsWith(s.trim())) set.add(q + s); });
  }
  return [...set];
}
const expanded = [];
for (const q of out) for (const t of paraphrase(q.text, q.lang)) expanded.push({ ...q, text: t });
out.length = 0; out.push(...expanded);

// ── realistic-noise layer (typos, short names, SMS style) ───────────────────
// Real users type messy: "shud i invst in kotak", "my kotak return", no caps/punct.
const shortenPairs = V.funds.map((f) => {
  const w = f.split(' ');
  return [f.toLowerCase(), [w[0].toLowerCase(), w.slice(0, 2).join(' ').toLowerCase()]];
});
const ABBR = { please: 'plz', you: 'u', your: 'ur', "you're": 'ur', are: 'r', and: 'n', with: 'wid',
  what: 'wat', "what's": 'wats', whats: 'wats', how: 'hw', should: 'shud', about: 'abt',
  'i want to see': 'show', 'i want to know': '', 'quick question -': '', 'quick question - ': '',
  'can you': 'can u', 'could you': 'cud u', 'tell me,': 'tell me', give: 'giv', much: 'mch' };
const MISSPELL = { invest: 'invst', investment: 'invstment', investments: 'invstments', mutual: 'mutal',
  portfolio: 'portfolo', transactions: 'transactns', transaction: 'transactn', balance: 'balnce',
  insurance: 'insurence', performing: 'performin', performance: 'perfomance', should: 'shud',
  allocation: 'allocaton', credit: 'credt', returns: 'retuns', return: 'retun', holdings: 'holdins',
  dikhao: 'dikao', batao: 'bta do', kitna: 'kitne', paise: 'paisa' };
const dropChar = (w) => { const i = 1 + Math.floor(rand() * (w.length - 2)); return w.slice(0, i) + w.slice(i + 1); };
const pickOne = (a) => a[Math.floor(rand() * a.length)];
function noisy(q) {
  let s = q.toLowerCase().replace(/[?.]+$/, '');
  for (const [full, shorts] of shortenPairs) if (s.includes(full)) s = s.replaceAll(full, pickOne(shorts));
  s = s.split(' ').map((w) => {
    if (MISSPELL[w] !== undefined && rand() < 0.6) return MISSPELL[w];
    if (ABBR[w] !== undefined && rand() < 0.6) return ABBR[w];
    if (w.length > 4 && rand() < 0.18) return dropChar(w); // stray typo
    return w;
  }).join(' ');
  // multi-word abbrev passes
  for (const [k, v] of Object.entries(ABBR)) if (k.includes(' ')) s = s.replaceAll(k, v);
  if (rand() < 0.3) s = s.replace(/^(show me|show|please|can u|cud u) /, ''); // users drop the verb
  return s.replace(/\s+/g, ' ').trim();
}
const noised = [];
for (const q of out) {
  if (q.lang === 'hi') continue; // devanagari: leave clean
  if (rand() < 0.55) { const t = noisy(q.text); if (t && t !== q.text.toLowerCase()) noised.push({ ...q, text: t, style: 'noisy' }); }
}
out.push(...noised);

// ── dedup + cap ─────────────────────────────────────────────────────────────
const seen = new Set();
const unique = [];
for (const q of shuffle(out)) {
  const k = q.lang + '|' + q.text.toLowerCase();
  if (seen.has(k)) continue;
  seen.add(k); unique.push(q);
}
// renumber
unique.forEach((q, i) => (q.id = i + 1));

// ── write JSONL ─────────────────────────────────────────────────────────────
fs.writeFileSync(path.join(OUT_DIR, 'questions.jsonl'), unique.map((q) => JSON.stringify(q)).join('\n'));

// ── write categorized markdown ──────────────────────────────────────────────
const byCat = {};
for (const q of unique) (byCat[q.category] ||= []).push(q);
const cats = Object.keys(byCat).sort();
let md = `# Growmint AI Chat — Generated Question Set\n\n`;
const nNoisy = unique.filter((q) => q.style === 'noisy').length;
md += `**Total questions:** ${unique.length} (${unique.length - nNoisy} clean, ${nNoisy} noisy/real-style)\n**Categories:** ${cats.length}\n`;
md += `**Languages:** English / Hindi / Hinglish\n**Generated:** ${new Date().toISOString().slice(0, 10)} (deterministic, seed 42)\n\n`;
md += `Each question is tagged with its expected tool and style. \`noisy\` = real-user style: typos, short fund names ("Kotak" not "Kotak Large & Midcap"), SMS abbreviations, no caps/punctuation. Educational=NONE, Vague=FUNNEL, out-of-scope=REFRAME/DECLINE/REDIRECT/REFUSE, follow-ups=CONTEXT.\n\n`;
md += `## Counts by category\n\n| Category | Count |\n|---|---|\n`;
for (const c of cats) md += `| ${c} | ${byCat[c].length} |\n`;
md += `| **Total** | **${unique.length}** |\n\n---\n\n`;
for (const c of cats) {
  md += `## ${c} (${byCat[c].length})\n\n`;
  byCat[c].forEach((q, i) => { md += `${i + 1}. \`[${q.tool}]\` \`(${q.lang}${q.style === 'noisy' ? '/noisy' : ''})\` ${q.text}\n`; });
  md += `\n`;
}
fs.writeFileSync(path.join(OUT_DIR, 'QUESTIONS_10K.md'), md);

// ── tool distribution ───────────────────────────────────────────────────────
const byTool = {};
for (const q of unique) (byTool[q.tool] = (byTool[q.tool] || 0) + 1);
console.log(`Generated ${unique.length} unique questions across ${cats.length} categories.`);
console.log('Files: training/output/questions.jsonl , training/output/QUESTIONS_10K.md');
console.log('Tool distribution:', Object.entries(byTool).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t}:${n}`).join('  '));
