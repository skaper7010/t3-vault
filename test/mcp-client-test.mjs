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

const audit = await send("tools/call", { name: "vault_audit", arguments: { limit: 5 } });
console.log("audit[0..1]:", JSON.stringify(JSON.parse(audit.result?.content?.[0]?.text ?? "[]").slice(0, 1)));

child.kill();
process.exit(0);
