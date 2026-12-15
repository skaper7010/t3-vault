// t3-vault MCP server — private sealed vault tools for AI agents on T3N.
// Run: T3N_API_KEY=... npx t3-vault   (stdio MCP)

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  withOwnerSession,
  agentInvoke,
  DEFAULT_TAIL,
} from "./t3n.js";

const server = new McpServer(
  { name: "t3-vault", version: "0.1.0" },
  {
    instructions:
      "Private sealed vault on the Terminal 3 Network. Store a person's sensitive record with vault_store, " +
      "then answer compliance questions with vault_ask — the calling agent never sees the underlying data, " +
      "only yes/no answers computed inside a hardware-sealed enclave.",
  },
);

server.tool(
  "vault_whoami",
  "Show the tenant DID this server is authenticated as, the vault contract name and version.",
  {},
  async () => {
    const s = await withOwnerSession((x) => Promise.resolve(x));
    return {
      content: [{
        type: "text" as const,
        text: JSON.stringify({
          tenantDid: s.tenantDid,
          contract: s.contractName,
          version: s.contractVersion,
          tail: DEFAULT_TAIL,
        }, null, 2),
      }],
    };
  },
);

server.tool(
  "vault_store",
  "Store a person's private record (KYC profile, identity document fields, financials) into the sealed vault. " +
  "The record becomes unreadable to everyone afterwards — including the caller. Only yes/no questions are possible.",
  { record: z.record(z.string(), z.unknown()).describe("The private record as a structured JSON object, e.g. {full_name, date_of_birth, national_id:{...}, account:{...}}") },
  async ({ record }) => {
    return withOwnerSession(async (s) => {
    let stored;
    try {
      stored = await s.t3n.executeAndDecode({
        contract_id: s.contractName,
        contract_version: s.contractVersion,
        function_name: "store",
        input: record,
      });
    } catch (err) {
      const msg = String((err as Error).message ?? err);
      if (/not a customer record|invalid record/i.test(msg)) {
        throw new Error(
          "The vault contract rejected this record: it must match the CustomerRecord schema " +
          "(full_name, date_of_birth, nationality, residential_address{line1,city,postcode,country}, " +
          "email, phone, national_id{type:'passport'|'national_id_card'|'driving_licence', number, issuing_country, expires_on}, " +
          "kyc{status:'verified'|'pending'|'rejected', verified_on?}, account{iban, sort_code, account_number, " +
          "type:'current'|'savings', currency, opened_on, balance_cents}, employment{status:'employed'|'self_employed'|'unemployed'|'retired', employer?, monthly_net_income_cents}, " +
          "tax_residency). No extra fields. See README for a full example. Original error: " + msg.slice(0, 200),
        );
      }
      throw err;
    }
    return {
      content: [{
        type: "text" as const,
        text: JSON.stringify({
          stored: true,
          sealed_for: s.tenantDid,
          note: "The record is now sealed inside the enclave. Nobody — including this server — can read it back. Use vault_ask for yes/no questions and vault_grant to let another agent ask them.",
        }, null, 2),
      }],
    };
    });
  },
);

server.tool(
  "vault_grant",
  "Delegate a single vault function (usually 'check') to another agent DID, scoped to this contract. " +
  "The grant is the whole authorization: without it the node refuses the agent's call.",
  {
    agentDid: z.string().describe("The grantee agent's DID, e.g. did:t3n:..."),
    functionName: z.enum(["check", "store", "forget"]).default("check").describe("Exactly one function per grant row."),
  },
  async ({ agentDid, functionName }) => {
    return withOwnerSession(async (s) => {
    const { fanOutGrant } = await import("@terminal3/t3n-sdk");
    await s.t3n.updateMemberDelegation(
      fanOutGrant(
        { grantee: agentDid, contract_id: s.contractName, version_req: s.contractVersion, scopes: [], allowed_hosts: [] },
        [functionName],
      ),
    );
    return {
      content: [{
        type: "text" as const,
        text: JSON.stringify({
          granted: true,
          grantee: agentDid,
          function: functionName,
          contract: s.contractName,
          version: s.contractVersion,
          note: "Grants expire after 90 days by default; renew with the same call.",
        }, null, 2),
      }],
    };
    });
  },
);

server.tool(
  "vault_ask",
  "Ask the sealed vault a rules question about a stored record and get yes/no answers only. " +
  "Runs as the configured agent (AGENT_API_KEY) on behalf of the record owner (T3N_TENANT_DID), billing the agent's own credits. " +
  "The agent cannot see or retrieve the underlying record.",
  {
    rules: z.record(z.string(), z.unknown()).describe("Rules to evaluate, e.g. {min_age:18, residency_in:['GB'], kyc_verified:true, min_monthly_income_cents:300000}"),
    agentApiKey: z.string().optional().describe("Agent key (t3n_key_...). Defaults to AGENT_API_KEY env."),
    piiDid: z.string().optional().describe("Record owner's DID. Defaults to T3N_TENANT_DID env."),
  },
  async ({ rules, agentApiKey, piiDid }) => {
    const apiKey = agentApiKey ?? process.env.AGENT_API_KEY;
    if (!apiKey) throw new Error("AGENT_API_KEY is not set and no agentApiKey was passed.");
    const ownerDid = piiDid ?? process.env.T3N_TENANT_DID;
    if (!ownerDid) throw new Error("T3N_TENANT_DID is not set and no piiDid was passed.");
    const s = await withOwnerSession((x) => Promise.resolve(x)); // for contract name/version consistency
    let result;
    try {
      result = await agentInvoke({
        apiKey,
        contractId: s.contractName,
        contractVersion: s.contractVersion,
        functionName: "check",
        piiDid: ownerDid,
        input: { rules },
      });
    } catch (err) {
      const msg = String((err as Error).message ?? err);
      if (/HTTP 401/.test(msg)) {
        throw new Error(
          "The node rejected the agent's credentials (HTTP 401). vault_ask needs an ORG AGENT key " +
          "(created via: npx -p @terminal3/t3n-sdk t3n agent create --org <orgDid> --name <name> --env testnet --json, key shown once) " +
          "in AGENT_API_KEY — not the tenant developer key. Original error: " + msg.slice(0, 160),
        );
      }
      if (/HTTP 403/.test(msg)) {
        throw new Error(
          "The node refused the agent's call (HTTP 403; the SDK hides the reason). The three known causes:\n" +
          "1) The agent is out of credits — fund it: npx -p @terminal3/t3n-sdk t3n agent fund --agent <agentDid> --amount 500000000 --env testnet (a check costs roughly 25 credits).\n" +
          "2) No delegation grant for this agent — call the vault_grant tool with the agent's DID.\n" +
          "3) No record stored for the pii_did yet — call vault_store first.\n" +
          "Check vault_audit to see the recorded outcome. Original error: " + msg.slice(0, 160),
        );
      }
      throw err;
    }
    return {
      content: [{
        type: "text" as const,
        text: JSON.stringify({ answers: (result as { answers?: unknown }).answers ?? result, pii_exposed: false }, null, 2),
      }],
    };
  },
);

server.tool(
  "vault_audit",
  "Read the tamper-evident activity log: who called what, on whose behalf, with what outcome.",
  { limit: z.number().int().min(1).max(100).default(20) },
  async ({ limit }) => {
    return withOwnerSession(async (s) => {
    const page = await s.t3n.getActivityLog({ limit });
    const rows = (page.entries ?? []).map((e) => ({
      actor: e.actor, on_behalf_of: e.on_behalf_of, function: e.function,
      outcome: e.outcome, caller_type: e.caller_type, custom: e.custom,
    }));
    return { content: [{ type: "text" as const, text: JSON.stringify(rows, null, 2) }] };
    });
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
