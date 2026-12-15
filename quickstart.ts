import {
  T3nClient,
  setEnvironment,
  loadWasmComponent,
  resolveTrustAnchor,
  eth_get_address,
  metamask_sign,
  createEthAuthInput,
} from "@terminal3/t3n-sdk";

setEnvironment("testnet");

const T3N_API_KEY = process.env.T3N_API_KEY!;
const wasmComponent = await loadWasmComponent();
const address = eth_get_address(T3N_API_KEY);
console.log("Signing address:", address);

const t3n = new T3nClient({
  trustAnchor: await resolveTrustAnchor("testnet"),
  wasmComponent,
  handlers: {
    EthSign: metamask_sign(address, undefined, T3N_API_KEY),
  },
});

await t3n.handshake();
const did = await t3n.authenticate(createEthAuthInput(address));
const tenantDid = did.value;
console.log("Connected as:", tenantDid);

import { TenantClient, getNodeUrl } from "@terminal3/t3n-sdk";

const tenant = new TenantClient({
  t3n,
  baseUrl: getNodeUrl(),
  tenantDid,
});

await tenant.tenant.me();
console.log("TenantClient ready.");

import { readFile } from "fs/promises";

const WASM_PATH = "../agent-vault-starter/target/wasm32-wasip2/release/agent_vault_starter.wasm";
const CONTRACT_TAIL = "vault";
const CONTRACT_VERSION = "0.2.0";

const tenantId = tenantDid.slice("did:t3n:".length);
const contractName = `z:${tenantId}:${CONTRACT_TAIL}`;

if (process.argv.includes("--register")) {
  let contractId: number | undefined;
  try {
    const result = await tenant.contracts.register({
      tail: CONTRACT_TAIL,
      version: CONTRACT_VERSION,
      wasm: await readFile(WASM_PATH),
    });
    contractId = result.contract_id;
    console.log(`registered ${contractName} as contract id ${contractId} — save it: CONTRACT_ID=${contractId}`);
  } catch (err) {
    if (!/not higher than current version/i.test(String((err as Error).message))) throw err;
    console.log(`${contractName} ${CONTRACT_VERSION} is already registered. To register a new build, raise CONTRACT_VERSION.`);
  }

  if (contractId !== undefined) {
    const acl = { writers: { only: [contractId] }, readers: { only: [contractId] } };
    try {
      await tenant.maps.create({ tail: "vault", visibility: "private", ...acl });
      console.log(`created map z:${tenantId}:vault for contract id ${contractId}`);
    } catch (err) {
      if (!/already.?exists/i.test(String((err as Error).message))) throw err;
      await tenant.maps.update("vault", acl);
      console.log(`map z:${tenantId}:vault already existed — now granted to contract id ${contractId}`);
    }
  }
}

import { getContractVersion } from "@terminal3/t3n-sdk";

const contractVersionLatest = await getContractVersion(getNodeUrl(), contractName);

if (process.argv.includes("--store")) {
  const customer = JSON.parse(await readFile("customer.json", "utf8"));
  const stored = await t3n.executeAndDecode({
    contract_id: contractName,
    contract_version: contractVersionLatest,
    function_name: "store",
    input: customer,
  });
  console.log("store:", stored);
}

import { fanOutGrant, invoke, type BoundGrant } from "@terminal3/t3n-sdk";

const AGENT_DID = "did:t3n:5f4444ebfd778921236fa445bcbaebb5cfded7e7";

if (process.argv.includes("--grant")) {
  await t3n.updateMemberDelegation(
    fanOutGrant<BoundGrant>(
      {
        grantee: AGENT_DID,
        contract_id: contractName,
        version_req: contractVersionLatest,
        scopes: [],
        allowed_hosts: [],
      },
      ["check"],
    ),
  );
  console.log(`granted ${AGENT_DID} -> check on ${contractName} @${contractVersionLatest}`);
}

if (process.argv.includes("--check")) {
  const result = await invoke({
    baseUrl: getNodeUrl(),
    apiKey: process.env.AGENT_API_KEY!,
    request: {
      contract_id: contractName,
      contract_version: contractVersionLatest,
      function_name: "check",
      pii_did: tenantDid,
      input: {
        rules: {
          min_age: 18,
          residency_in: ["GB", "IE"],
          kyc_verified: true,
          id_not_expired: true,
          min_monthly_income_cents: 300000,
          account_open_min_months: 12,
        },
      },
    },
  });
  console.log("check:", JSON.stringify(result));
}

if (process.argv.includes("--check2")) {
  const r2 = await invoke({
    baseUrl: getNodeUrl(),
    apiKey: process.env.AGENT_API_KEY!,
    request: {
      contract_id: contractName,
      contract_version: contractVersionLatest,
      function_name: "check",
      pii_did: tenantDid,
      input: { rules: { min_age: 25, kyc_verified: true, min_monthly_income_cents: 100000 } },
    },
  });
  console.log("check2:", JSON.stringify(r2));
}
