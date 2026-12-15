# t3-vault — a private sealed vault for AI agents

**Give your AI agent a memory of your most sensitive data that the agent itself can never read.**

`t3-vault` is an MCP server on the [Terminal 3 Network (T3N)](https://docs.terminal3.io) that stores
private records (KYC profiles, identity documents, financials) inside hardware-sealed TEE enclaves.
Your agent asks **yes/no questions** about the record and gets answers computed inside the enclave —
the record itself never leaves the vault, and the agent has no way to request it.

Built for the [Terminal 3 Build+Scale Agent Micro Grant](https://dorahacks.io/hackathon/t3-build-scale-grant).

## The one-sentence pitch

Your agent can answer *"is this customer over 18, KYC-verified, and earning enough?"*
without ever being able to learn their name, passport number or balance.

## How it works

```
 your agent ── "min_age: 18? kyc: verified?" ──▶  T3N node ──▶ sealed TEE enclave
      ▲                                              │              │
      │                                        permission check     vault
      └──────────── answers only: true/false ─────────┘        (encrypted record)
```

- The record is stored once via `vault_store` and becomes unreadable to everyone — including you.
- Questions are evaluated by a WASM contract *inside* the enclave (`agent-vault-starter`, Apache-2.0 reference from Terminal 3).
- The asking agent authenticates with its **own DID and its own credits** — the audit trail shows exactly who asked what, on whose behalf, with what outcome, in a tamper-evident log.

## Install

```bash
# needs Node 18+, and a free T3N developer key (self-serve, instant):
#   https://www.terminal3.io/claim-page  →  export T3N_API_KEY="t3n_key_..."
npx -y github:skaper7010/t3-vault whoami          # CLI: check your identity
```

Or add it to Claude Code / Cursor / any MCP client (note the `t3-vault-server` bin — that's the MCP server; the plain `t3-vault` bin is the CLI):

```json
{
  "mcpServers": {
    "t3-vault": {
      "command": "npx",
      "args": ["-y", "github:skaper7010/t3-vault", "t3-vault-server"],
      "env": {
        "T3N_API_KEY": "<your developer key>",
        "AGENT_API_KEY": "<your agent key>",
        "T3N_TENANT_DID": "<your did:t3n:...>"
      }
    }
  }
}
```

## Tools

| Tool | What it does |
|---|---|
| `vault_whoami` | Show the authenticated tenant DID and the vault contract. |
| `vault_store` | Seal a private record into the vault. Irreversible read: nobody can read it back. Storing again **replaces** the owner's record — the old one is gone. |
| `vault_grant` | Delegate the `check` function to another agent's DID — scoped, revocable, 90-day expiry. The contract reserves `store`/`forget` for the data owner acting for themselves. |
| `vault_ask` | Ask rules questions as the agent; get yes/no answers, billed to the agent's credits. |
| `vault_audit` | Read the tamper-evident activity log of every vault operation. |

## The demo (real transcript from this repo's development)

```text
> vault_store {full_name: "Alex Example", date_of_birth: "1990-04-12",
               national_id: {type: "passport", ...}, account: {iban: "GB82...", balance_cents: 452300}}
  {"stored": true}

> vault_ask {rules: {min_age: 21, kyc_verified: true, min_monthly_income_cents: 100000}}
  {"answers": {"min_age": true, "kyc_verified": true, "min_monthly_income_cents": true},
   "pii_exposed": false}

> vault_audit
  [{"actor": "did:t3n:5f44...", "on_behalf_of": "did:t3n:e90c...", 
    "function": "check", "outcome": "success", "custom": {"all_passed": "true"}}]
```

The agent decided eligibility from a record holding a passport number, an IBAN and a salary —
and the protocol makes it structurally impossible for the agent to see any of it.

## Setup in 5 commands

```bash
# 1. claim a key at https://www.terminal3.io/claim-page (instant, free test credits)
export T3N_API_KEY="t3n_key_..."

# 2. register the reference vault contract (Rust→WASM, built once)
git clone https://github.com/Terminal-3/agent-vault-starter
(cd agent-vault-starter && cargo build --target wasm32-wasip2 --release)
npx -y github:skaper7010/t3-vault register-contract --wasm ./agent-vault-starter/target/wasm32-wasip2/release/agent_vault_starter.wasm

# 3. create + fund an agent (its own DID, its own credits, its own audit trail)
npx -p @terminal3/t3n-sdk t3n org create --name "my-agents" --env testnet --json
npx -p @terminal3/t3n-sdk t3n agent create --org <orgDid> --name checker --env testnet --json   # save apiKey (shown once!)
npx -p @terminal3/t3n-sdk t3n agent fund --agent <agentDid> --amount 20000000 --env testnet

# 4. point your MCP client at t3-vault (env above) and go
```

## Multi-agent

One vault serves many agents: the owner grants `check` per agent DID (`vault_grant`), grants merge
(the SDK read-merges the delegation document, so existing agents keep access), each agent pays for its
own calls, and the audit trail shows exactly which agent asked what, on whose behalf. Verified with two
org agents against the same sealed record.

## Architecture notes

- **Local-first**: the server runs on your machine with your key. Your private records go from
  your process into T3N's sealed enclaves — this server has no analytics, no telemetry, no cloud.
- **Least authority by default**: agents get `check` only. `store` and `forget` stay with the owner.
  Grants are per-contract, per-function, revocable, and expire in 90 days.
- **Separate billing identities**: the asking agent pays with its own credits, so usage is auditable
  per agent — the property that makes delegated agent work compliance-friendly.
- **Trust anchor verified**: every session verifies it is talking to a genuine T3N enclave
  (`resolveTrustAnchor`), not an impostor endpoint.

## Status & roadmap

- [x] MCP server: store / grant / ask / audit
- [x] End-to-end test against T3N testnet (this repo's `test/mcp-client-test.mjs`)
- [ ] Hosted provisioning endpoint (one-click agent DIDs)
- [ ] Multi-record vaults with per-record grants
- [ ] `forget` tool (right-to-erasure)

## Disclosure

This project is being developed as an entry to the Terminal 3 Build+Scale Agent Micro Grant on
DoraHacks; the author may receive a grant if it is accepted. The code stands on its own either way.

## License

MIT
