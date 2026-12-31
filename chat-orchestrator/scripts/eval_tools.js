/**
 * eval_tools.js — PURE LLM tool-selection eval. NO database, NO project execution.
 *
 * For each question we send ONE turn to the LLM (system prompt + tool schemas) and
 * check whether it picks the expected tool. This measures only the LLM's intent→API
 * mapping — exactly the thing we want to validate on messy/noisy input.
 *
 * Runs on the local PC; talks only to the model server (Mac). Writes full results
 * to D: so nothing depends on the (full) C: temp.
 *
 *   node scripts/eval_tools.js [nPerStyle]     default 100 clean + 100 noisy
 *
 * Outputs (training/output/):
 *   eval_result.txt      summary + misses
 *   eval_details.jsonl   every question: {id,style,expected,got,pass,text}
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chat } from '../src/llm/client.js';
import { buildSystemPrompt } from '../src/llm/systemPrompt.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'training', 'output');
const N = Number(process.argv[2] || 100);
const SPECIAL = new Set(['NONE', 'FUNNEL', 'REFRAME', 'DECLINE', 'REDIRECT', 'REFUSE', 'CONTEXT']);

// Static context — NO DB. buildSystemPrompt only needs a name.
const SYSTEM = buildSystemPrompt({ name: 'the investor' });

function load() {
  return fs.readFileSync(path.join(OUT, 'questions.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}
function sample(arr, n) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}

(async () => {
  const all = load().filter((q) => !SPECIAL.has(q.tool)); // real-tool questions only
  const pick = [
    ...sample(all.filter((q) => q.style === 'clean'), N),
    ...sample(all.filter((q) => q.style === 'noisy'), N),
  ];

  const res = { clean: { pass: 0, total: 0 }, noisy: { pass: 0, total: 0 } };
  const details = [];
  const byToolMiss = {};
  let done = 0;

  for (const q of pick) {
    let called = [];
    try {
      const r = await chat({ system: SYSTEM, messages: [{ role: 'user', content: q.text }], tools: true });
      called = (r.toolCalls || []).map((t) => t.name);
    } catch (e) { called = ['__error__']; }
    const pass = called.includes(q.tool);
    res[q.style].total++; if (pass) res[q.style].pass++;
    if (!pass) byToolMiss[q.tool] = (byToolMiss[q.tool] || 0) + 1;
    details.push({ id: q.id, style: q.style, expected: q.tool, got: called.join(',') || '(none)', pass, text: q.text });
    if (++done % 25 === 0) fs.writeFileSync(path.join(OUT, 'eval_progress.txt'), `${done}/${pick.length}`); // heartbeat, tiny
  }

  const pct = (o) => (o.total ? ((100 * o.pass) / o.total).toFixed(1) + '%' : 'n/a');
  const lines = [];
  lines.push('=== LLM TOOL-SELECTION ACCURACY (no DB, pure intent->tool) ===');
  lines.push(`clean : ${res.clean.pass}/${res.clean.total}  (${pct(res.clean)})`);
  lines.push(`noisy : ${res.noisy.pass}/${res.noisy.total}  (${pct(res.noisy)})`);
  lines.push(`total : ${res.clean.pass + res.noisy.pass}/${res.clean.total + res.noisy.total}`);
  lines.push('', '=== MISSES BY EXPECTED TOOL ===');
  for (const [t, n] of Object.entries(byToolMiss).sort((a, b) => b[1] - a[1])) lines.push(`  ${t}: ${n}`);
  lines.push('', '=== ALL MISSES ===');
  for (const d of details.filter((d) => !d.pass)) lines.push(`[${d.style}] expected ${d.expected}, got ${d.got} :: "${d.text}"`);

  fs.writeFileSync(path.join(OUT, 'eval_result.txt'), lines.join('\n'));
  fs.writeFileSync(path.join(OUT, 'eval_details.jsonl'), details.map((d) => JSON.stringify(d)).join('\n'));
  console.log(lines.slice(0, 4).join('\n'));
  console.log(`\nfull results: training/output/eval_result.txt , eval_details.jsonl`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
