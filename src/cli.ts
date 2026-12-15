#!/usr/bin/env node
// t3-vault CLI — setup helpers. Usage: t3-vault <command>
import {
  getOwnerSession,
  registerVaultContract,
  DEFAULT_TAIL,
  DEFAULT_VERSION,
} from "./t3n.js";

const [cmd, ...args] = process.argv.slice(2);

function arg(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

try {
  if (cmd === "whoami" || cmd === "init" || !cmd) {
    const s = await getOwnerSession();
    console.log(JSON.stringify({
      tenantDid: s.tenantDid,
      contract: s.contractName,
      version: s.contractVersion,
    }, null, 2));
    console.log("\nNext steps:");
    console.log("  1. Store a record:     use the vault_store MCP tool (or the demo below)");
    console.log("  2. Create an agent:    npx -p @terminal3/t3n-sdk t3n agent create --org <orgDid> --name agent --env testnet --json");
    console.log("  3. Fund the agent:     npx -p @terminal3/t3n-sdk t3n agent fund --agent <agentDid> --amount 20000000 --env testnet");
    console.log("  4. Grant + ask:        vault_grant tool, then vault_ask with AGENT_API_KEY + T3N_TENANT_DID set");
    process.exit(0);
  }

  if (cmd === "register-contract") {
    const wasmPath = arg("wasm") ?? "../agent-vault-starter/target/wasm32-wasip2/release/agent_vault_starter.wasm";
    const tail = arg("tail") ?? DEFAULT_TAIL;
    const version = arg("version") ?? DEFAULT_VERSION;
    const s = await getOwnerSession();
    const { contractId, contractName } = await registerVaultContract(s.tenant, s.tenantDid, tail, version, wasmPath);
    console.log(JSON.stringify({ contractId, contractName, version }, null, 2));
    console.log("\nGet the reference contract: git clone https://github.com/Terminal-3/agent-vault-starter && cd agent-vault-starter && cargo build --target wasm32-wasip2 --release");
    process.exit(0);
  }

  console.log(`Unknown command: ${cmd ?? "(none)"}`);
  console.log("Usage: t3-vault [whoami|register-contract --wasm <path> --version <x.y.z>]");
  process.exit(1);
} catch (err) {
  console.error("error:", (err as Error).message);
  process.exit(1);
}
