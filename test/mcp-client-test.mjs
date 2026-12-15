// Minimal MCP stdio client: spawns the server, lists tools, calls them.
import { spawn } from "node:child_process";
import * as readline from "node:readline";

const child = spawn("node", ["dist/index.js"], {
  env: { ...process.env },
  stdio: ["pipe", "pipe", "inherit"],
});
let id = 0;
const pending = new Map();
const rl = readline.createInterface({ input: child.stdout });
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
function send(method, params) {
  return new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: mid, method, params }) + "\n");
  });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

await sleep(500);
const init = await send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "0" } });
console.log("server:", init.result?.serverInfo?.name, init.result?.serverInfo?.version);
await send("notifications/initialized", {});

const tools = await send("tools/list", {});
console.log("tools:", tools.result.tools.map(t => t.name).join(", "));

const who = await send("tools/call", { name: "vault_whoami", arguments: {} });
console.log("whoami:", who.result?.content?.[0]?.text);

const ask = await send("tools/call", { name: "vault_ask", arguments: { rules: { min_age: 21, kyc_verified: true, min_monthly_income_cents: 100000 } } });
console.log("ask(21+,kyc,1k+):", ask.result?.content?.[0]?.text ?? JSON.stringify(ask.error));

const store = await send("tools/call", { name: "vault_store", arguments: { record: { full_name: "MCP Test", date_of_birth: "1995-06-01", nationality: "GB",
  residential_address: { line1: "2 Test Lane", city: "London", postcode: "N1 1AA", country: "GB" },
  email: "mcp@test.io", phone: "+44 7700 900999",
  national_id: { type: "passport", number: "111111111", issuing_country: "GB", expires_on: "2032-06-01" },
  kyc: { status: "verified", verified_on: "2026-01-01" },
  account: { iban: "GB82WEST12345698765432", sort_code: "12-34-56", account_number: "12345678", type: "current", currency: "GBP", opened_on: "2020-01-01", balance_cents: 250000 },
  employment: { status: "employed", employer: "Test Ltd", monthly_net_income_cents: 350000 },
  tax_residency: "GB" } } });
console.log("store:", (store.result?.content?.[0]?.text ?? JSON.stringify(store.error)).slice(0, 120));

const grant = await send("tools/call", { name: "vault_grant", arguments: { agentDid: "did:t3n:5f4444ebfd778921236fa445bcbaebb5cfded7e7", functionName: "check" } });
console.log("grant:", (grant.result?.content?.[0]?.text ?? JSON.stringify(grant.error)).slice(0, 80));

const ask2 = await send("tools/call", { name: "vault_ask", arguments: { rules: { min_age: 25, kyc_verified: true, min_monthly_income_cents: 100000 } } });
console.log("ask(25+,kyc,1k+):", (ask2.result?.content?.[0]?.text ?? JSON.stringify(ask2.error)).slice(0, 160));

const audit = await send("tools/call", { name: "vault_audit", arguments: { limit: 5 } });
console.log("audit[0..1]:", JSON.stringify(JSON.parse(audit.result?.content?.[0]?.text ?? "[]").slice(0, 1)));

child.kill();
process.exit(0);
