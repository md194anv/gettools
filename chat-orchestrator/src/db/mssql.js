/**
 * mssql.js — connection pool to the Account-Aggregator DB (GROWMINT_MOBILE_V2 @ .120)
 * and a single helper to execute stored procedures safely (parameterised, no string SQL).
 *
 * The LLM never reaches this file. The orchestrator calls callSp() only for tools
 * defined in the registry, with typed/validated params. This is the trust boundary.
 */
import sql from 'mssql';
import { config } from '../config.js';

let poolPromise = null;

export function getPool() {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(config.aaDb)
      .connect()
      .then((pool) => {
        pool.on('error', (e) => console.error('[mssql] pool error', e));
        return pool;
      })
      .catch((e) => {
        poolPromise = null; // allow retry on next call
        throw e;
      });
  }
  return poolPromise;
}

/** SQL Server type helpers, referenced by the tool registry param specs. */
export const T = {
  nvarchar: (len = sql.MAX) => sql.NVarChar(len),
  int: () => sql.Int,
  bit: () => sql.Bit,
  date: () => sql.Date,
};

/**
 * Execute a stored procedure.
 * @param {string} spName
 * @param {Array<{name:string,type:any,value:any}>} params
 * @returns {Promise<{recordsets: any[][], recordset: any[]}>}
 */
export async function callSp(spName, params = []) {
  const pool = await getPool();
  const req = pool.request();
  for (const p of params) {
    if (p.value === undefined || p.value === null) req.input(p.name, p.type, null);
    else req.input(p.name, p.type, p.value);
  }
  const result = await req.execute(spName);
  return { recordsets: result.recordsets, recordset: result.recordset };
}

/**
 * Run a parameterised SELECT (for domains with no stored procedure — credit,
 * vehicle, ipo activity). ALWAYS parameterised; never string-concat user input.
 * @param {string} text  SQL with @named params
 * @param {Array<{name:string,type:any,value:any}>} params
 */
export async function callQuery(text, params = []) {
  const pool = await getPool();
  const req = pool.request();
  for (const p of params) req.input(p.name, p.type, p.value ?? null);
  const result = await req.query(text);
  return result.recordset ?? [];
}

export async function ping() {
  const pool = await getPool();
  const r = await pool.request().query('SELECT 1 AS ok');
  return r.recordset?.[0]?.ok === 1;
}
