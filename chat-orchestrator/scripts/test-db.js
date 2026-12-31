/**
 * test-db.js — prove the DB + tool layer works WITHOUT any LLM.
 * Resolves a sample client, then runs a couple of tools directly.
 *   node scripts/test-db.js <identifier?>
 */
import { callSp, T, ping } from '../src/db/mssql.js';
import { resolveClient } from '../src/identity/resolve.js';
import { executeTool } from '../src/tools/executors.js';

const idArg = process.argv[2];

async function pickSampleId() {
  // grab any client who actually holds MF units
  const { recordset } = await callSp('sp_aa_search_clients', [{ name: 'term', type: T.nvarchar(255), value: '' }]);
  return recordset?.[0]?.client_code;
}

(async () => {
  console.log('DB ping:', await ping());

  const id = idArg || (await pickSampleId());
  console.log('Using identifier:', id);

  const ctx = await resolveClient(id);
  console.log('Resolved:', ctx ? { userId: ctx.userId, name: ctx.name, pan: ctx.pan } : null);
  if (!ctx) return process.exit(1);

  for (const [tool, args] of [
    ['get_summary_by_type', {}],
    ['get_holdings', { type: 'MF', pageSize: 5 }],
    ['get_sector_allocation', {}],
  ]) {
    const r = await executeTool(tool, args, ctx);
    const preview = r.ok ? JSON.stringify(r.data).slice(0, 300) : `ERROR: ${r.error}`;
    console.log(`\n[${tool}] ok=${r.ok}\n${preview}`);
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
