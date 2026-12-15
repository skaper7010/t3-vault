import {
  T3nClient, setEnvironment, loadWasmComponent, resolveTrustAnchor,
  eth_get_address, metamask_sign, createEthAuthInput,
  createUsageReportClientFromSession, getNodeUrl,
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
await t3n.authenticate(createEthAuthInput(address));
const usage = createUsageReportClientFromSession(t3n, getNodeUrl());
const orgDid = "did:t3n:425bd71e6e43d1c15497146d4fdfdea25d0c8b6f";
const report = await usage.getOrgUsageReport({ orgDid, fromMs: 0, toMs: Date.now() });
console.log(JSON.stringify(report, null, 1).slice(0, 2000));
