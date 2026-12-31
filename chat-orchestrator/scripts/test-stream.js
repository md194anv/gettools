/**
 * test-stream.js — see the answer stream in live (with tool-status events).
 *   node scripts/test-stream.js <identifier> "<question>"
 */
import { callSp, T } from '../src/db/mssql.js';
import { resolveClient } from '../src/identity/resolve.js';
import { runChatStream } from '../src/orchestrator.js';

const id = process.argv[2];
const q = process.argv[3] || 'what is my total portfolio value and how are my SIPs doing?';

async function pickSampleId() {
  const { recordset } = await callSp('sp_aa_search_clients', [{ name: 'term', type: T.nvarchar(255), value: '' }]);
  return recordset?.[0]?.client_code;
}

(async () => {
  const identifier = id || (await pickSampleId());
  const ctx = await resolveClient(identifier);
  if (!ctx) { console.error('could not resolve', identifier); process.exit(1); }
  console.log(`User: ${ctx.name}\nQ: ${q}\n`);

  const t0 = Date.now();
  let firstToken = null;
  await runChatStream({
    ctx, message: q,
    onEvent: (ev) => {
      if (ev.type === 'status') process.stdout.write(`\n[calling ${ev.tool}…]\n`);
      else if (ev.type === 'token') { if (firstToken === null) firstToken = Date.now() - t0; process.stdout.write(ev.text); }
      else if (ev.type === 'done') process.stdout.write('\n');
    },
  });
  console.log(`\n\n(first token: ${firstToken}ms, total: ${Date.now() - t0}ms)`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
