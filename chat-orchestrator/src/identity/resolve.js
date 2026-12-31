/**
 * resolve.js — turn a session identifier (user_id / PAN / mobile) into the
 * context the tools need, and check consent. Runs once per session, in the
 * orchestrator — NOT exposed to the LLM. This is the security boundary: the
 * model can only ever act on the identity resolved here.
 */
import { callSp, callQuery, T } from '../db/mssql.js';

/**
 * @param {string} identifier user_id (UCC), PAN, or mobile
 * @returns {Promise<{userId:string,clientId:string,pan:string,mobile:string,name:string}|null>}
 */
export async function resolveClient(identifier) {
  const { recordset } = await callSp('sp_aa_resolve_client', [
    { name: 'id', type: T.nvarchar(255), value: identifier },
  ]);
  const r = recordset?.[0];
  if (!r) return null;

  // Resolve the user's family (if they belong to one) so family-view tools work.
  let familyId = null;
  try {
    const fam = await callQuery(
      'SELECT TOP 1 family_id FROM tbl_family_member_details WHERE user_id = @uid AND is_active = 1',
      [{ name: 'uid', type: T.nvarchar(200), value: r.user_id }],
    );
    familyId = fam?.[0]?.family_id ?? null;
  } catch { /* family is optional */ }

  return {
    userId: r.user_id,
    clientId: r.user_id, // MF analytics + equity are keyed by user_id (== client_code)
    pan: r.pan,
    mobile: r.mobile,
    name: r.name,
    familyId,
  };
}

/**
 * Consent + FI status for the resolved user. Returned to the orchestrator so it
 * can refuse / caveat when data is missing or not consented.
 */
export async function getConsentStatus(userId) {
  const { recordset } = await callSp('usp_GetUserConsentAndFIStatus', [
    { name: 'UserId', type: T.nvarchar(200), value: userId },
  ]);
  return recordset ?? [];
}
