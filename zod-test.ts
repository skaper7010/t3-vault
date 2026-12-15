import { z } from "zod";
import { executeAndDecode } from "./src/store-harness.js";

const schema = { record: z.record(z.string(), z.unknown()) };
const rawArgs = { record: {
  full_name: "MCP Test", date_of_birth: "1995-06-01", nationality: "GB",
  residential_address: { line1: "2 Test Lane", city: "London", postcode: "N1 1AA", country: "GB" },
  email: "mcp@test.io", phone: "+44 7700 900999",
  national_id: { type: "passport", number: "111111111", issuing_country: "GB", expires_on: "2032-06-01" },
  kyc: { status: "verified", verified_on: "2026-01-01" },
  account: { iban: "GB82WEST12345698765432", sort_code: "12-34-56", account_number: "12345678", type: "current", currency: "GBP", opened_on: "2020-01-01", balance_cents: 250000 },
  employment: { status: "employed", employer: "Test Ltd", monthly_net_income_cents: 350000 },
  tax_residency: "GB",
}};
// emulate the MCP SDK: JSON round-trip then zod parse
const round = JSON.parse(JSON.stringify(rawArgs));
const parsed = z.object(schema).parse(round);
console.log("zod-parsed record:", JSON.stringify(parsed.record).slice(0, 160), "…");
console.log("length:", JSON.stringify(parsed.record).length);

import { getOwnerSession } from "./src/t3n.js";
const s = await getOwnerSession();
try {
  const stored = await s.t3n.executeAndDecode({
    contract_id: s.contractName,
    contract_version: s.contractVersion,
    function_name: "store",
    input: parsed.record,
  });
  console.log("store via MCP path: OK", JSON.stringify(stored));
} catch (e: any) {
  console.log("store via MCP path FAILED:", e.message?.slice(0, 140));
}
