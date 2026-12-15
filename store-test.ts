import {
  T3nClient, TenantClient, setEnvironment, loadWasmComponent, resolveTrustAnchor,
  eth_get_address, metamask_sign, createEthAuthInput, getNodeUrl, getContractVersion,
} from "@terminal3/t3n-sdk";

setEnvironment("testnet");
const T3N_API_KEY = process.env.T3N_API_KEY!;
const wasmComponent = await loadWasmComponent();
const address = eth_get_address(T3N_API_KEY);
const t3n = new T3nClient({
  trustAnchor: await resolveTrustAnchor("testnet"),
  wasmComponent,
  handlers: { EthSign: metamask_sign(address, undefined, T3N_API_KEY) },
});
await t3n.handshake();
const did = await t3n.authenticate(createEthAuthInput(address));
const tenantDid = did.value;
const tenant = new TenantClient({ t3n, baseUrl: getNodeUrl(), tenantDid });

const contractName = `z:${tenantDid.slice("did:t3n:".length)}:vault`;
const contractVersion = await getContractVersion(getNodeUrl(), contractName);

const record = {
  full_name: "MCP Test", date_of_birth: "1995-06-01", nationality: "GB",
  residential_address: { line1: "2 Test Lane", city: "London", postcode: "N1 1AA", country: "GB" },
  email: "mcp@test.io", phone: "+44 7700 900999",
  national_id: { type: "passport", number: "111111111", issuing_country: "GB", expires_on: "2032-06-01" },
  kyc: { status: "verified", verified_on: "2026-01-01" },
  account: { iban: "GB82WEST12345698765432", sort_code: "12-34-56", account_number: "12345678", type: "current", currency: "GBP", opened_on: "2020-01-01", balance_cents: 250000 },
  employment: { status: "employed", employer: "Test Ltd", monthly_net_income_cents: 350000 },
  tax_residency: "GB",
};
console.log("record json length:", JSON.stringify(record).length);
try {
  const stored = await t3n.executeAndDecode({
    contract_id: contractName, contract_version: contractVersion,
    function_name: "store", input: record,
  });
  console.log("store OK:", JSON.stringify(stored));
} catch (e: any) {
  console.log("store FAILED:", e.message?.slice(0, 140));
}
