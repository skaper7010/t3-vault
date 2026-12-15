import { getOwnerSession } from "./t3n.js";
export async function executeAndDecode(req: any) {
  const s = await getOwnerSession();
  return s.t3n.executeAndDecode({ ...req, contract_id: s.contractName, contract_version: s.contractVersion });
}
