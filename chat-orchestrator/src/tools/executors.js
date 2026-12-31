/**
 * executors.js — runs a tool the LLM chose, against the real backend.
 * SP tools → callSp on the AA DB. HTTP tools → fetch the existing analytics service.
 *
 * Results are trimmed before returning to the LLM (row caps) so we never push a
 * huge payload into the model context — the model gets just enough to answer.
 */
import { callSp, callQuery } from '../db/mssql.js';
import { getTool } from './registry.js';
import { config } from '../config.js';

const MAX_ROWS = 25; // hard cap on rows handed back to the model per tool call

// Columns that bloat prefill without helping the model answer — dropped before
// results go back into the context.
const DROP_COLS = new Set([
  'req_updated_at', 'is_deleted', 'fatch_req_uuid', 'amc_logo_url', 'fatca_status',
  'req_uuid', 'uuid', 'session_id', 'linked_acc_ref', 'consent_handle_id', 'ucc',
  'registrar', 'scheme_code', 'last_traded_price', 'kyc_compliance', 'total_count',
  'createdAt', 'updatedAt', 'credit_report_id', 'nominee', 'landline',
]);
function slimRow(r) {
  if (!r || typeof r !== 'object') return r;
  const o = {};
  for (const k of Object.keys(r)) if (!DROP_COLS.has(k) && r[k] !== null && r[k] !== '') o[k] = r[k];
  return o;
}
function trimRows(rows) {
  if (!Array.isArray(rows)) return rows;
  const slim = rows.slice(0, MAX_ROWS).map(slimRow);
  return rows.length <= MAX_ROWS ? slim : { truncated: true, shown: MAX_ROWS, total: rows.length, rows: slim };
}

async function runHttp(tool, args, ctx) {
  const base = config.backends[tool.exec.base];
  if (!base) throw new Error(`no backend base configured for ${tool.exec.base}`);
  const path = tool.exec.path(args, ctx);
  const qs = tool.exec.query ? '?' + new URLSearchParams(tool.exec.query(args, ctx)).toString() : '';
  const url = base + path + qs;
  const res = await fetch(url, { method: tool.exec.method, headers: { accept: 'application/json' } });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`backend ${res.status} ${res.statusText} for ${path} :: ${body.slice(0, 200)}`);
  }
  return res.json();
}

async function runSp(tool, args, ctx) {
  const params = tool.exec.map(args, ctx);
  const { recordsets } = await callSp(tool.exec.sp, params);
  // Most SPs return one recordset; some return several. Trim each.
  if (recordsets.length === 1) return trimRows(recordsets[0]);
  return recordsets.map(trimRows);
}

async function runQuery(tool, args, ctx) {
  const { text, params } = tool.exec.sql(args, ctx);
  const rows = await callQuery(text, params);
  return trimRows(rows);
}

/**
 * Execute a tool by name.
 * @returns {Promise<{ok:true,data:any}|{ok:false,error:string}>}
 */
export async function executeTool(name, args = {}, ctx = {}) {
  const tool = getTool(name);
  if (!tool) return { ok: false, error: `unknown tool: ${name}` };

  // Identity guard: each backend keys differently. SP/query → userId (or an explicit
  // exec.need like familyId); MF/equity → clientId; bank_analyzer → mobile.
  if (tool.exec.kind === 'sp' || tool.exec.kind === 'query') {
    const need = tool.exec.need || 'userId';
    if (!ctx[need]) return { ok: false, error: `no ${need} in session` };
  }
  if (tool.exec.kind === 'http') {
    const need = { mfAiml: 'clientId', stockDoctor: 'clientId', bankAnalyzer: 'mobile' }[tool.exec.base];
    if (need && !ctx[need]) return { ok: false, error: `no ${need} in session for ${tool.exec.base}` };
  }

  try {
    const data =
      tool.exec.kind === 'http' ? await runHttp(tool, args, ctx)
      : tool.exec.kind === 'query' ? await runQuery(tool, args, ctx)
      : await runSp(tool, args, ctx);
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}
