/**
 * test-chat.js — full end-to-end: identity → LLM → tools → answer.
 * Needs the LLM server reachable (MLX on the Mac, or Anthropic key).
 *   node scripts/test-chat.js <identifier> "<question>"
 */
import { callSp, T } from '../src/db/mssql.js';
import { resolveClient } from '../src/identity/resolve.js';
import { runChat } from '../src/orchestrator.js';

const id = process.argv[2];
const q = process.argv[3] || 'What is my total portfolio value and how are my SIPs doing?';

async function pickSampleId() {
  const { recordset } = await callSp('sp_aa_search_clients', [{ name: 'term', type: T.nvarchar(255), value: '' }]);
  return recordset?.[0]?.client_code;
}

(async () => {
  const identifier = id || (await pickSampleId());
  const ctx = await resolveClient(identifier);
  if (!ctx) { console.error('could not resolve', identifier); process.exit(1); }
  console.log(`User: ${ctx.name} (${ctx.userId})\nQ: ${q}\n`);

  const out = await runChat({ ctx, message: q });
  console.log('--- ANSWER ---\n' + out.answer);
  console.log('\n--- TOOLS USED ---');
  for (const t of out.toolTrace) console.log(`  ${t.ok ? 'OK ' : 'ERR'} ${t.tool} ${JSON.stringify(t.args)}${t.error ? ' :: ' + t.error : ''}`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
