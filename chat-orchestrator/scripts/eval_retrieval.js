/**
 * eval_retrieval.js — measure tool-retrieval recall on the labeled question set.
 *
 * Runs WITHOUT the DB / LLM / node_modules: it reads registry.js as text to get
 * the 41 tool name+description pairs, reads training/output/questions.jsonl,
 * builds the same hybrid retriever the registry uses, and compares it with the
 * old keyword selector on a deterministic held-out 20% split (id % 5 === 0).
 *
 *   node scripts/eval_retrieval.js
 *
 * Writes training/output/retrieval_eval.json and prints a table.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRetriever } from '../src/tools/retrieval.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');

const registrySrc = readFileSync(path.join(ROOT, 'src', 'tools', 'registry.js'), 'utf8');
// Descriptions may be single- OR double-quoted (the four with apostrophes use ").
const toolRe = /name:\s*'([a-z0-9_]+)',\s*description:\s*(['"])((?:\\.|(?!\2)[^\\])*)\2/g;
const tools = [];
let m;
while ((m = toolRe.exec(registrySrc))) {
  const desc = m[3].replace(/\\(.)/g, '$1');
  tools.push({ name: m[1], description: desc });
}
const TOOL_NAMES = new Set(tools.map((t) => t.name));

const questions = readFileSync(path.join(ROOT, 'training', 'output', 'questions.jsonl'), 'utf8')
  .split(/\r?\n/).filter(Boolean)
  .map((l) => { try { return JSON.parse(l); } catch { return null; } })
  .filter(Boolean);

const train = questions.filter((r) => r.id % 5 !== 0 && r.text && r.tool);
const test = questions.filter((r) => r.id % 5 === 0 && r.text && r.tool);

// ── faithful port of the OLD keyword selector ────────────────────────────────
const STOP = new Set(('the my me is are do does what how show give tell can you please want see about and for all any have has get list much many this that with from plz kitna kitne batao dikhao mera meri mere hai ka ki').split(' '));
const CORE = ['get_summary_by_type', 'get_holdings', 'get_transactions', 'mf_holdings_detail',
  'get_sector_allocation', 'get_bank_summary', 'get_credit_score'];
function baseline(message, k = 14) {
  const words = (message.toLowerCase().match(/[a-z]+/g) || []).filter((w) => w.length > 2 && !STOP.has(w));
  const scored = tools.map((t) => {
    const hay = (t.name + ' ' + t.description).toLowerCase();
    let s = 0;
    for (const w of words) if (hay.includes(w)) s += 1;
    return { name: t.name, s };
  }).sort((a, b) => b.s - a.s);
  const top = scored.filter((t) => t.s > 0).slice(0, k).map((t) => t.name);
  return [...new Set([...top, ...CORE])];
}
const chars = (names) => names.reduce((a, n) => {
  const t = tools.find((x) => x.name === n);
  return a + n.length + (t ? t.description.length : 0);
}, 0);

// ── hybrid retriever (train examples only — no leakage into test) ────────────
const retriever = createRetriever({
  tools,
  examples: train.map((r) => ({ text: r.text, tool: r.tool })),
});

const toolTest = test.filter((r) => TOOL_NAMES.has(r.tool));
const intentTest = test.filter((r) => !TOOL_NAMES.has(r.tool));

let bHit = 0, bN = 0, bChars = 0;
let h1 = 0, h3 = 0, h5 = 0, h8 = 0, mrr = 0, hChars = 0;
const misses = {};
for (const r of toolTest) {
  const b = baseline(r.text);
  bN += b.length; bChars += chars(b);
  if (b.includes(r.tool)) bHit += 1;

  const { ranked } = retriever.rank(r.text);
  const top5 = ranked.slice(0, 5);
  hChars += chars(top5);
  const rank = ranked.indexOf(r.tool) + 1; // 0 -> not found
  if (rank > 0) {
    mrr += 1 / rank;
    if (rank === 1) h1 += 1;
    if (rank <= 3) h3 += 1;
    if (rank <= 5) h5 += 1;
    if (rank <= 8) h8 += 1;
  } else {
    misses[r.tool] = (misses[r.tool] || 0) + 1;
  }
}
const n = toolTest.length;
const noToolFlagged = intentTest.filter((r) => retriever.rank(r.text).noTool).length;

const pct = (x) => `${(100 * x).toFixed(1)}%`;
const report = {
  generated: new Date().toISOString(),
  tools: tools.length,
  questions: questions.length,
  train: train.length,
  test: test.length,
  toolTest: n,
  intentTest: intentTest.length,
  baseline_keyword_core: {
    hit_any_in_list: +(bHit / n).toFixed(4),
    avg_tools: +(bN / n).toFixed(2),
    avg_schema_chars: Math.round(bChars / n),
  },
  hybrid_rrf_top5: {
    hit_at_1: +(h1 / n).toFixed(4),
    hit_at_3: +(h3 / n).toFixed(4),
    hit_at_5: +(h5 / n).toFixed(4),
    hit_at_8: +(h8 / n).toFixed(4),
    mrr: +(mrr / n).toFixed(4),
    avg_tools: 5,
    avg_schema_chars: Math.round(hChars / n),
  },
  no_tool_intent: { rows: intentTest.length, flagged: noToolFlagged, rate: +(noToolFlagged / Math.max(intentTest.length, 1)).toFixed(4) },
  top_misses: Object.entries(misses).sort((a, b) => b[1] - a[1]).slice(0, 15),
};

console.log('\n=== Tool retrieval eval (held-out 20%) ===');
console.log(`tools=${tools.length}  questions=${questions.length}  train=${train.length}  test=${test.length} (tool rows ${n}, intent rows ${intentTest.length})`);
console.log('\nselector                 hit@1  hit@3  hit@5  hit@8   MRR   avgTools  avgChars');
console.log(`keyword+core (actual)     -      -      ${pct(bHit / n)}   -       -     ${(bN / n).toFixed(1)}      ${Math.round(bChars / n)}`);
console.log(`hybrid RRF               ${pct(h1 / n)}  ${pct(h3 / n)}  ${pct(h5 / n)}  ${pct(h8 / n)}  ${(mrr / n).toFixed(3)}   5.0       ${Math.round(hChars / n)}`);
console.log(`\nno-tool intent flagged: ${noToolFlagged}/${intentTest.length} (${pct(noToolFlagged / Math.max(intentTest.length, 1))})`);
console.log('top misses:', report.top_misses.map(([t, c]) => `${t}:${c}`).join('  '));

writeFileSync(path.join(ROOT, 'training', 'output', 'retrieval_eval.json'), JSON.stringify(report, null, 2));
console.log('\nwrote training/output/retrieval_eval.json');
