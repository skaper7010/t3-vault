// t3-vault — session management for the Terminal 3 Network
// One authenticated owner session + one org-agent session, created lazily and cached.

import {
  T3nClient,
  TenantClient,
  setEnvironment,
  loadWasmComponent,
  resolveTrustAnchor,
  eth_get_address,
  metamask_sign,
  createEthAuthInput,
  getNodeUrl,
  getContractVersion,
  invoke,
} from "@terminal3/t3n-sdk";
import { readFile } from "fs/promises";

setEnvironment("testnet");

// Defaults for our own demo deployment; every value can be overridden by env.
export const DEFAULT_TAIL = process.env.T3N_TAIL ?? "vault";
export const DEFAULT_VERSION = process.env.T3N_CONTRACT_VERSION ?? "0.2.0";

export interface Session {
  t3n: T3nClient;
  tenant: TenantClient;
  tenantDid: string;
  contractName: string;
  contractVersion: string;
}

let sessionPromise: Promise<Session> | null = null;

async function buildSession(apiKey: string): Promise<Session> {
  const wasmComponent = await loadWasmComponent();
  const address = eth_get_address(apiKey);
  const t3n = new T3nClient({
    trustAnchor: await resolveTrustAnchor("testnet"),
    wasmComponent,
    handlers: { EthSign: metamask_sign(address, undefined, apiKey) },
  });
  await t3n.handshake();
  const did = await t3n.authenticate(createEthAuthInput(address));
  const tenantDid = did.value;
  const tenant = new TenantClient({ t3n, baseUrl: getNodeUrl(), tenantDid });

  const tail = DEFAULT_TAIL;
  const contractName = `z:${tenantDid.slice("did:t3n:".length)}:${tail}`;
  let contractVersion = DEFAULT_VERSION;
  try {
    contractVersion = await getContractVersion(getNodeUrl(), contractName);
  } catch {
    // contract not registered yet — register() tool will create it
  }
  return { t3n, tenant, tenantDid, contractName, contractVersion };
}

/** Owner session from T3N_API_KEY (the tenant/developer key). */
export function getOwnerSession(): Promise<Session> {
  if (!sessionPromise) {
    const key = process.env.T3N_API_KEY;
    if (!key) throw new Error("T3N_API_KEY is not set. Claim one at https://www.terminal3.io/claim-page");
    sessionPromise = buildSession(key);
  }
  return sessionPromise;
}

/**
 * Run `fn` with the owner session. If the cached session has gone stale
 * (auth/session errors after long idle — the server may run for days),
 * rebuild it once and retry, then keep the new session cached.
 */
export async function withOwnerSession<T>(fn: (s: Session) => Promise<T>): Promise<T> {
  try {
    return await fn(await getOwnerSession());
  } catch (err) {
    const msg = String((err as Error).message ?? err);
    if (/handshake|authenticat|session expired|unauthorized|HTTP 401/i.test(msg)) {
      sessionPromise = null;
      return fn(await getOwnerSession());
    }
    throw err;
  }
}

/** Fresh agent session from an agent key (AGT ApiKey like t3n_key_...). */
export async function getAgentSession(apiKey: string): Promise<Session> {
  return buildSession(apiKey);
}

/** Register the vault contract (idempotent per version) + create its private map. */
export async function registerVaultContract(
  tenant: TenantClient,
  tenantDid: string,
  tail: string,
  version: string,
  wasmPath: string,
): Promise<{ contractId?: number; contractName: string }> {
  const wasm = await readFile(wasmPath);
  const contractName = `z:${tenantDid.replace(/^did:t3n:/, "")}:${tail}`;
  let contractId: number | undefined;
  try {
    const result = await tenant.contracts.register({ tail, version, wasm });
    contractId = result.contract_id;
  } catch (err) {
    // Safe to re-run: this version is already registered — nothing to do.
    if (!/not higher than current version/i.test(String((err as Error).message))) throw err;
    return { contractId: undefined, contractName };
  }
  const acl = { writers: { only: [contractId] }, readers: { only: [contractId] } };
  try {
    await tenant.maps.create({ tail, visibility: "private", ...acl });
  } catch (err) {
    if (!/already.?exists/i.test(String((err as Error).message))) throw err;
    await tenant.maps.update(tail, acl);
  }
  return { contractId, contractName };
}

/** Agent-side one-shot invoke (agent never opens a session). */
export async function agentInvoke(opts: {
  apiKey: string;
  contractId: string;
  contractVersion: string;
  functionName: string;
  piiDid: string;
  input: unknown;
}) {
  return invoke({
    baseUrl: getNodeUrl(),
    apiKey: opts.apiKey,
    request: {
      contract_id: opts.contractId,
      contract_version: opts.contractVersion,
      function_name: opts.functionName,
      pii_did: opts.piiDid,
      input: opts.input as Record<string, unknown>,
    },
  });
}

export { getNodeUrl };
