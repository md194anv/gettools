/**
 * retrieval.js — hybrid tool retrieval (zero runtime dependencies).
 *
 * The old selector was a substring keyword match over tool name+description,
 * which (a) missed paraphrases / noisy Hinglish and (b) still sent ~13 of 41
 * large JSON schemas to the LLM, inflating prefill latency.
 *
 * This module fuses three lexical signals with Reciprocal Rank Fusion (RRF):
 *
 *   1. Tool-document BM25  — name (weighted) + description.
 *   2. Labeled-example vote — BM25 over the ~14k real/generated example
 *      questions in training/output/questions.jsonl; the K nearest examples
 *      vote for their labeled tool (closer BM25 score = more weight). Examples
 *      labeled NONE/REFRAME/REDIRECT/DECLINE/FUNNEL/CONTEXT/REFUSE vote for a
 *      special "__none__" intent bucket.
 *   3. Curated alias/phrase rules — high-precision English + Hinglish intent
 *      phrases (also act as deterministic guardrails).
 *
 * It is deliberately pure (no node: imports, no registry import) so it can run
 * in Node and be smoke-tested in a browser. The registry builds the tool docs
 * and loads the example rows, then calls createRetriever().
 *
 * A Python reference harness (hybrid_eval.py) tuned these defaults on a
 * held-out 20% split: hit@5 0.994 vs 0.852 for the old selector, with 5 vs 12.8
 * tools and ~2.6x fewer schema characters.
 */

export const INTENT_LABELS = new Set([
  'NONE', 'REFRAME', 'REDIRECT', 'DECLINE', 'FUNNEL', 'CONTEXT', 'REFUSE',
]);

export const STOP_WORDS = new Set((
  'the my me is are do does what how show give tell can you please want see about and for all any have has get list much many this that with from plz kitna kitne batao dikhao mera meri mere hai ka ki ko ke kiya kya kyun kyu hun hoon our your their it its of to in on at as be been was were i we they he she a an'
).split(' '));

/** Lowercase alphanumeric tokens; drops stop words and 1-char tokens. */
export function tokenize(text) {
  const out = [];
  for (const raw of String(text ?? '').toLowerCase().match(/[a-z0-9]+/g) || []) {
    // split digit runs off (e.g. "123abc" -> "123","abc"); snake_case already split by "_"
    for (const p of raw.match(/[a-z]+|[0-9]+/g) || [raw]) {
      if (p.length >= 2 && !STOP_WORDS.has(p)) out.push(p);
    }
  }
  return out;
}

/**
 * BM25 over an inverted index. `scores(query)` returns a Map<docIndex, score>
 * containing only documents that matched at least one query term.
 */
export class BM25 {
  constructor(docs, { k1 = 1.5, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.postings = new Map(); // term -> [[docIndex, tf], ...]
    this.docLen = [];
    const df = new Map();
    docs.forEach((doc, di) => {
      const tf = new Map();
      for (const t of tokenize(doc)) tf.set(t, (tf.get(t) || 0) + 1);
      this.docLen.push([...tf.values()].reduce((a, f) => a + f, 0));
      for (const [term, f] of tf) {
        if (!this.postings.has(term)) this.postings.set(term, []);
        this.postings.get(term).push([di, f]);
        df.set(term, (df.get(term) || 0) + 1);
      }
    });
    this.N = docs.length;
    this.avgdl = this.docLen.reduce((a, n) => a + n, 0) / (this.N || 1) || 1;
    this.idf = new Map();
    for (const [term, n] of df) {
      this.idf.set(term, Math.log(1 + (this.N - n + 0.5) / (n + 0.5)));
    }
  }

  scores(query) {
    const acc = new Map();
    for (const term of tokenize(query)) {
      const post = this.postings.get(term);
      if (!post) continue;
      const idf = this.idf.get(term) || 0;
      for (const [di, f] of post) {
        const dl = this.docLen[di] || 0;
        const norm = f + this.k1 * (1 - this.b + (this.b * dl) / this.avgdl);
        const add = (idf * f * (this.k1 + 1)) / norm;
        acc.set(di, (acc.get(di) || 0) + add);
      }
    }
    return acc;
  }
}

/**
 * High-precision phrase/alias rules. Keys are registry tool names; values are
 * lowercase substrings (matched with surrounding spaces). These cover the
 * deterministic intents and the known tool-confusion pairs from eval_result.
 */
export const TOOL_ALIASES = {
  get_credit_score: ['credit score', 'cibil', 'credit rating', 'cibil score'],
  get_credit_accounts: ['credit card', 'credit account', 'loan account', 'credit report', 'credit history', 'outstanding loan', 'credit card bill'],
  get_vehicles: ['vehicle', ' car', ' bike', ' rc ', 'registration', 'insurance expiry', 'gaadi', 'gadi', 'two wheeler', 'car insurance'],
  get_ipo_list: ['ipo list', 'all ipo', 'upcoming ipo', ' ipo '],
  get_ipo_details: ['ipo detail', 'ipo price', 'ipo gmp', 'ipo subscription', 'ipo allotment', 'ipo about'],
  get_ipo_applications: ['ipo application', 'applied ipo', 'my ipo', 'ipo bid', 'allotment status', 'ipo applied'],
  get_sector_allocation: ['sector allocation', 'sector exposure', 'sectors am i', 'sector split', 'fmcg exposure', 'it exposure', 'pharma exposure', 'sector wise', 'which sector'],
  get_mf_sector_allocation: ['mutual fund sector', 'mf sector', 'fund sector allocation'],
  get_marketcap_allocation: ['market cap', 'large cap', 'mid cap', 'small cap', 'marketcap', 'cap allocation'],
  get_mf_marketcap_allocation: ['mf market cap', 'mutual fund market cap', 'fund cap allocation'],
  get_bank_summary: ['bank summary', 'bank balance', 'bank worth', 'account balance', 'total bank', 'bank overview summary', 'bank ka paisa', 'bank value', 'bank net worth'],
  bank_overview: ['bank overview', 'all bank accounts', 'accounts overview'],
  get_bank_transactions: ['bank transaction', 'bank statement', 'bank activity', 'bank history', 'bank transfer', 'bank ka', 'passbook', 'bank account transaction'],
  bank_compare: ['compare bank', 'bank comparison', 'compare accounts'],
  get_holdings: ['holding', 'holdings', 'own', 'shares', 'stocks', 'portfolio holdings', 'mera stock', 'mere shares', 'equity holding', 'which stock', 'do i own', 'stock list', 'pharma holdings', 'fmcg holdings', 'it holdings'],
  get_stock_wise_holding: ['stock wise', 'stockwise', 'company wise holding', 'per stock', 'individual stock'],
  get_summary_by_type: ['portfolio worth', 'total value', 'net worth', 'portfolio value', 'how much am i invested', 'total investment', 'overall profit', 'portfolio summary', 'total portfolio', 'am i in profit', 'portfolio performance', 'total worth', 'all my mutual funds', 'all my funds'],
  get_transactions: ['transaction', 'transactions', 'bought', 'sold', 'buy sell', 'investment history', 'mf activity', 'mutual fund transaction', 'stock transaction', 'trade history', 'order history'],
  get_transaction_summary: ['transaction summary', 'summary of transactions'],
  get_monthly_portfolio_history: ['monthly portfolio', 'portfolio history', 'month wise', 'portfolio trend', 'historical portfolio', 'net worth history'],
  mf_holdings_detail: ['mutual fund', 'mf ', 'fund holdings', 'fund performance', 'fund returns', 'sip', 'mirae', 'fund detail', 'mutual fund holding', 'mf holding', 'fund name', 'nav', 'xirr', 'fund profit', 'my fund', 'funds please'],
  mf_capital_gains: ['capital gain', 'capital gains', 'tax on selling', 'ltcg', 'stcg', 'tax gain', 'redemption tax'],
  mf_sip_analysis: ['sip analysis', 'sip performance', 'sip return', 'sip status', 'my sip', 'sip amount', 'sip report'],
  mf_forecast: ['forecast', 'projection', 'future value', 'goal corpus', 'retirement', 'predict return', 'estimate future'],
  mf_trend: ['fund trend', 'performance trend', 'trending fund', 'momentum fund'],
  mf_overlap: ['overlap', 'overlapping', 'common holdings', 'duplicate fund', 'fund overlap'],
  mf_recommendations: ['recommend', 'suggest fund', 'best fund', 'good fund', 'fund suggestion', 'which fund to buy', 'top fund'],
  mf_health_score: ['health score', 'fund health', 'portfolio health'],
  mf_rolling_returns: ['rolling return', 'rolling returns'],
  mf_tax_harvest: ['tax harvest', 'tax harvesting', 'harvest loss'],
  mf_peer_benchmark: ['peer', 'benchmark', 'category average', 'compare fund', 'fund comparison', 'fund rank'],
  mf_rebalancing: ['rebalance', 'rebalancing'],
  mf_next_best_action: ['next best action', 'what should i do', 'next action', 'kya karna chahiye'],
  mf_smart_alerts: ['smart alert', 'alerts', 'notification'],
  mf_alerts: ['mf alert', 'fund alert'],
  mf_scheme_alternatives: ['alternative', 'switch fund', 'replace fund', 'scheme alternative'],
  equity_analyze: ['analyze stock', 'stock analysis', 'equity analysis', 'fundamental', 'valuation of stock', 'target price', 'stock report'],
  get_family_dashboard: ['family dashboard', 'family overview', 'family portfolio', 'family total'],
  get_family_holdings: ['family holdings', 'family stocks', 'family mutual fund'],
  get_family_bank_summary: ['family bank', 'family account balance'],
  get_family_fip_details: ['fip', 'family fip', 'fip details'],
};

function aliasScores(query) {
  const q = ` ${String(query ?? '').toLowerCase()} `;
  const scores = new Map();
  for (const [tool, phrases] of Object.entries(TOOL_ALIASES)) {
    let s = 0;
    for (const ph of phrases) if (q.includes(ph)) s += 1 + 0.15 * (ph.split(' ').length - 1);
    if (s > 0) scores.set(tool, s);
  }
  return scores;
}

/**
 * Build a retriever.
 * @param {object} p
 * @param {{name:string, description:string}[]} p.tools  registry tools
 * @param {{text:string, tool:string}[]} [p.examples]   labeled questions
 */
export function createRetriever({
  tools,
  examples = [],
  rrfK = 60,
  exampleNeighbours = 25,
  exampleWeight = 1.2,
  aliasBase = 0.02,
  aliasWord = 0.01,
} = {}) {
  const names = tools.map((t) => t.name);
  const nameSet = new Set(names);

  // Name is repeated to weight it ~3x, matching the tuned reference.
  const toolDocs = tools.map((t) => `${t.name} ${t.name} ${t.name} ${t.description || ''}`);
  const bmTool = new BM25(toolDocs);

  const exRows = examples.filter((e) => e && e.text && e.tool);
  const bmEx = exRows.length ? new BM25(exRows.map((e) => e.text)) : null;

  /**
   * Rank tools for a message.
   * @returns {{ranked:string[], scores:Map, top:Array, vote:Map,
   *            noneScore:number, topVoteTool:string|null, topVoteScore:number,
   *            aliases:Map, noTool:boolean}}
   */
  function rank(message) {
    // 1) tool-doc BM25 ordering
    const docScores = bmTool.scores(message);
    const docOrder = [...docScores.keys()].sort((a, b) => docScores.get(b) - docScores.get(a));

    // 2) labeled-example weighted vote
    const vote = new Map();
    let noneScore = 0;
    let topVoteTool = null;
    let topVoteScore = 0;
    if (bmEx) {
      const exScores = bmEx.scores(message);
      const neighbours = [...exScores.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, exampleNeighbours);
      for (const [i, sc] of neighbours) {
        const label = exRows[i].tool;
        if (INTENT_LABELS.has(label)) {
          noneScore += sc;
        } else if (nameSet.has(label)) {
          vote.set(label, (vote.get(label) || 0) + sc);
        }
      }
      for (const [t, sc] of vote) if (sc > topVoteScore) { topVoteScore = sc; topVoteTool = t; }
    }

    // 3) aliases
    const aliases = aliasScores(message);

    // RRF fusion
    const rrf = new Map();
    const add = (tool, v) => { if (nameSet.has(tool)) rrf.set(tool, (rrf.get(tool) || 0) + v); };
    docOrder.forEach((di, rank) => add(names[di], 1 / (rrfK + rank + 1)));
    [...vote.entries()].sort((a, b) => b[1] - a[1]).forEach(([t], rank) =>
      add(t, exampleWeight / (rrfK + rank + 1)));
    for (const [t, a] of aliases) add(t, aliasBase + aliasWord * a);

    const ranked = [...rrf.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([t]) => t);

    // A confident "no tool" intent: the no-tool example bucket outweighs the
    // strongest tool vote AND no deterministic alias fired.
    const noTool = bmEx != null && aliases.size === 0 && noneScore > 0 && noneScore >= topVoteScore;

    return {
      ranked,
      scores: rrf,
      top: ranked.slice(0, 5).map((name) => ({ name, score: rrf.get(name) })),
      vote,
      noneScore,
      topVoteTool,
      topVoteScore,
      aliases,
      noTool,
    };
  }

  /** Convenience: top-k names (empty message -> []). */
  function select(message, k = 5) {
    if (!String(message ?? '').trim()) return [];
    return rank(message).ranked.slice(0, k);
  }

  return { rank, select, bmTool, bmEx, toolCount: names.length, exampleCount: exRows.length };
}
