---
name: t3n-adk-quickstart
description: Scaffold and debug a Terminal 3 (T3N) ADK integration — use when the user wants to "build with Terminal 3", "use the T3N SDK", or "add a TEE contract" to their app.
---

# Building with Terminal 3 ADK

You are helping a developer — possibly a first-timer, possibly vibe-coding — integrate the Terminal 3 Agent Developer Kit. Follow this order. Do not jump to contract code or advanced features before step 3 actually works. Do the scaffolding yourself — don't just print code and tell the user to run it.

## Step 1: Confirm the basics before writing any contract code

Ask the user (don't assume):
1. Do they already have a T3N API key and test credits? If not, point them to the claim page linked from `/developers/adk/get-started/prerequisites/request-test-tokens` on the Terminal 3 docs — it's self-serve, no approval wait.
2. Will an **AI agent** — not just their own app — be making calls on its own, separately from the code they're writing in this session? (Those calls run through a **contract**: a small program that does the actual work inside a secure enclave, covered in Step 5.) If so, the agent needs its **own** identity and its **own** credits — the agent pays for its own calls, and its balance starts at zero. Create it through the developer's organisation and fund it from the developer's own balance (Step 4) rather than reusing the developer's own `T3N_API_KEY`. Skipping the funding step is the most common cause of `InsufficientCreditError` on agent calls. A self-registered public agent instead gets its own key and credits from the claim page — see `/developers/agents/register-agent`.
3. Is this a Next.js/Vite/Webpack project? If so, be ready for possible WASM-loading friction — see the troubleshooting note in `/developers/adk/get-started/quickstart`.

## Step 2: Scaffold the project BEFORE writing the connection code

A blank folder needs this before the SDK's `await`-based sample code will even parse:

\`\`\`bash
mkdir -p my-t3n-app && cd my-t3n-app
npm init -y
npm pkg set type=module        # required — the sample code uses top-level await
npm install @terminal3/t3n-sdk tsx  # no version pin — this SDK ships frequently, always install latest
\`\`\`

Then get the user's `T3N_API_KEY` (from the claim page) and export it into the shell you'll run scripts from — don't write it into a file:

\`\`\`bash
export T3N_API_KEY="<their key>"
\`\`\`

## Step 3: Get a basic authenticated connection working FIRST

Save this as `quickstart.ts` in the project you just scaffolded, and actually run it — don't just write it:

\`\`\`typescript
import {
  T3nClient,
  setEnvironment,
  loadWasmComponent,
  resolveTrustAnchor,
  eth_get_address,
  metamask_sign,
  createEthAuthInput,
} from "@terminal3/t3n-sdk";

setEnvironment("testnet"); // the public SDK defaults to testnet — set it explicitly so your target cluster is unambiguous

const T3N_API_KEY = process.env.T3N_API_KEY!;
const wasmComponent = await loadWasmComponent();
const address = eth_get_address(T3N_API_KEY);

const t3n = new T3nClient({
  trustAnchor: await resolveTrustAnchor("testnet"), // required — T3nClient throws without it
  wasmComponent,
  handlers: { EthSign: metamask_sign(address, undefined, T3N_API_KEY) },
});

await t3n.handshake();
const did = await t3n.authenticate(createEthAuthInput(address));
const tenantDid = did.value; // did:t3n:... — "tenant" is T3N's term for your authenticated identity; keep this variable, reuse it in every later step
console.log("Connected as:", tenantDid);
\`\`\`

Run with `npx tsx quickstart.ts`. Do not proceed to contract code until this prints a `did:t3n:...` value.

**Keep building in this same file.** `t3n` and `tenantDid` are plain JS variables scoped to this one running script. Later snippets (`TenantClient` construction, contract registration, invocation) all assume `t3n`/`tenantDid`/`tenant` are already in scope — append new code to the bottom of `quickstart.ts` rather than starting fresh files, unless you deliberately repeat the connect-and-authenticate block at the top of a new one.

## Step 4: Create one organisation for your agents

Agents pay for their own calls, and only an organisation admin can create or fund an agent — so even a solo developer creates one organisation, once (it is **not** idempotent; store the DID). Then create one agent through it, store its `apiKey` (shown once), and fund it from the developer's own balance: `fundAgent(agentDid, toBaseUnits(5))` is 5 credits. Don't pass `initialCredits` — a new organisation's balance is zero. The SDK returns `Did` objects: take `.value`. The developer's tenant and contracts don't move. Full steps: https://docs.terminal3.io/developers/adk/get-started/create-organisation

## Step 5: Contract code lives in a SEPARATE project

The Rust/WASM contract is not part of the Node project above — it's its own crate. Clone the reference implementation instead of hand-typing it, as a sibling folder (not nested inside your Node project):

\`\`\`bash
cd ..
git clone https://github.com/Terminal-3/agent-vault-starter.git
cd agent-vault-starter
rustup target add wasm32-wasip2   # install rustup first via https://rustup.rs if `rustup`/`cargo` aren't found
cargo build --target wasm32-wasip2 --release
\`\`\`

This produces `target/wasm32-wasip2/release/agent_vault_starter.wasm` — a private customer vault (`store` / `check` / `forget`) that an agent can only ask yes/no questions of. Back in `my-t3n-app/quickstart.ts` for the registration step, point `WASM_PATH` across the two folders, e.g. `../agent-vault-starter/target/wasm32-wasip2/release/agent_vault_starter.wasm`, and create the `vault` map with `readers` and `writers` set to the returned `contract_id`. The org agent then calls `check` with `invoke({ baseUrl, apiKey, request: { …, pii_did } })` after the data owner grants it `check` via `updateMemberDelegation(fanOutGrant({ grantee, contract_id, scopes: [], allowed_hosts: [] }, ["check"]))`.

## Step 6: Known pitfalls — check these BEFORE assuming it's your bug

| Symptom | Likely cause | Fix |
|---|---|---|
| `Top-level await is currently not supported with the "cjs" output format` | No `package.json`, or missing `"type": "module"` | `npm pkg set type=module` (see Step 2) |
| `Invalid Ethereum private key` from `eth_get_address` | `T3N_API_KEY` was never exported into the shell running the script | `export T3N_API_KEY="..."` before running (see Step 2) |
| `T3nClient: \`trustAnchor\` is required and must be either a TrustAnchor ... or the explicit opt-out ...` | `trustAnchor` was omitted from the `T3nClient` config — it's required, not optional, and the client throws immediately at construction | Pass `trustAnchor: await resolveTrustAnchor(env)` (see Step 3) |
| Wall of `command not found` / `syntax error near unexpected token` lines, nothing like a TypeScript error | The code block was pasted directly at the shell prompt instead of into a `cat > file << 'EOF'` heredoc — bash tried to run each line as a command | Always write the whole `cat > quickstart.ts << 'EOF' ... EOF` block as one unit, never just the code in between (see Step 3) |
| `-bash: !: event not found` | Bash history expansion on a bare `!` (TypeScript's non-null assertion, e.g. `T3N_API_KEY!`) — happens both at a raw prompt and inside an unquoted `<< EOF` heredoc | Quote the heredoc delimiter: `<< 'EOF'`, not `<< EOF` |
| `ReferenceError: tenant is not defined` / `tenantDid is not defined` in a later snippet | Each doc page's code sample assumes earlier variables are still in scope — they aren't, across separate files | Append new code to the same running file instead of starting a new one (see Step 3) |
| `ENOENT` reading a `.wasm` file | `WASM_PATH` is relative to the wrong project — the contract lives in its own cloned repo, not the Node project | Point `WASM_PATH` across folders, e.g. `../agent-vault-starter/target/...` (see Step 5) |
| WASM/module parse error, works with `tsx` but not `node`/webpack | Bundler compatibility | Try a plain Node script or server-only route first to isolate the bundler from the SDK |
| The error has a `reason`, e.g. `contract_not_registered`, `contract_disabled`, `map_not_declared`, `map_access_denied`, `fuel_exhausted`, `contract_panicked` or `rate_limited` | A failed call to your own `z:` contract carries a stable code that says why (since `testnet-v1.0.14`) | Branch on `err.reason` (`RpcError` / `InvokeError`), never on the message text, and fix what the code names — see `/developers/adk/tips/common-errors` |
| Generic `HTTP 500` | Could be egress not authorized, wrong action name, or a real platform issue — not necessarily your code | Read `err.reason` first: `internal_fault` means the fault is on the node, so retry once, then report it with the `request_id`. Otherwise check the outbound-HTTP-grant requirement below before assuming it's a bug |
| Contract can't reach an external API even though the code looks right | Outbound HTTP is authorized by the **calling user's grant**, not the contract itself | Confirm a user (or self-grant, for direct calls) actually authorized that host via `member-delegation-update` |
| `tenant not found` | The DID was derived/hardcoded instead of read from the session | Always read `tenantDid`/`did.value` from the authenticated session, never construct it |
| `AccessDenied` (or `reason: map_access_denied`) reading or writing your own contract's map | KV map ACLs default to deny | Explicitly set `readers`/`writers` when creating the map, or add the contract id with `tenant.maps.update` |
| Map path looks right but reads/writes silently miss | `tenant_did()` returns raw bytes and must be hex-encoded once when building the `z:<tid>:` map path | Build the path with `hex::encode(&tenant_did())` — a missing OR double hex-encode both produce a path that matches nothing |
| Re-registering a tail allocates a new `contract_id` | Explicit pinned versions in `contracts.execute()` are still honored; the real gotcha is map ACLs scoped to the old `contract_id` going stale (there's no API to fetch the current one) | Keep a record of each `contract_id`; pass an explicit version to pin, and re-grant map access after re-registering if needed |
| Org agent's call fails with `InsufficientCreditError` | A new agent starts at zero, and the agent — not the developer — pays for its calls | `fundAgent(agentDid, toBaseUnits(5))` from the developer's own balance (see Step 4) |
| React error #31, "object with keys {value}" | An SDK `Did` object was rendered instead of its string | Use `.value` on `createOrganisation()`, `myOrgs()` and `createAgent().agentDid` results |
| Agent can authenticate but its calls fail with `host/http.egress_denied` | The agent is authenticated but no one has authorized it yet — those are two different steps | The **user (data owner)**, not the agent, must sign a `member-delegation-update` grant naming the agent's DID before it can do anything with outbound HTTP |

## Step 7: Where to look things up

- Full onboarding walkthrough, starting point: `/developers/adk/get-started/quickstart`
- Every confirmed SDK method, host interface, and REST tag: `/developers/adk/reference`
- Common errors reference: `/developers/adk/tips/common-errors`
- Conceptual map of the whole ADK: `/developers/adk/overview/adk-tour`
- Funding an agent's credit balance: `/developers/adk/support/ai-coding-assistants#self-service-agent-credit-funding` below

## Step 8: When something seems broken and isn't in this list

Say so plainly to the user rather than guessing. Some rough edges are real platform issues with no clean workaround, not something you can code around. Don't fabricate a fix — point them at the developer Telegram (`https://t.me/terminal3developer`) or `devrel@terminal3.io`.

---
*Compatibility: this file uses Claude Code's Skill frontmatter (`name`/`description`). For Codex, save everything below the frontmatter as `AGENTS.md` in your project root — Codex reads it automatically. For Cursor, save everything below the frontmatter as `.cursorrules`. For Windsurf or any other tool that accepts a plain system-context file, paste the body as-is.*
```

## Self-service agent credit funding

`T3nClient`'s `createAgent` method (via its `initialCredits` option) and its `fundAgent()` method (confirmed live on testnet, `@terminal3/t3n-sdk` 5.16.0+ — see the [Changelog](https://docs.terminal3.io/developers/adk/changelog.md)) let a developer fund an agent's T3N credit balance without asking a cluster operator (Terminal 3's own ops team). Both are called on the authenticated client (`t3n.createAgent(...)`, `t3n.fundAgent(...)`) from Step 3 above, not imported as standalone functions. The authorization model behind them is easy to get wrong on a first read, and most of the confusion isn't in the API shape — it's in *why* a call gets refused. The two prompts below encode that model as explicit rules so your assistant can reason about a refusal correctly the first time, rather than guessing from the error text alone.

Same install mechanism as the skill file above — save the Claude-flavored one as a Claude Code skill (or append it to the skill above), and the OpenAI-flavored one as a system prompt / project instructions file for an OpenAI-family assistant.

[tab] Claude-flavored

> [accordion] Claude prompt — agent-credit-funding.md
>
> ```markdown theme={null}
> ---
> name: t3n-agent-credit-funding
> description: Help a developer fund a Terminal 3 (T3N) agent's credit balance via @terminal3/t3n-sdk's createAgent initialCredits / fundAgent — use when they mention funding an agent, InsufficientCreditError, or agent-credit-transfer.
> ---
>
> # T3N self-service agent credit funding
>
> You help a developer integrate self-service Agent DID credit funding through `@terminal3/t3n-sdk` (CLI: `t3n`, npm package `@terminal3/t3n-sdk`). A newly created agent DID starts at **zero credit**; every metered action it takes bills its own balance, so an unfunded agent's first real action always fails.
>
> `createAgent` and `fundAgent` are methods on the authenticated `T3nClient` instance (the `t3n` object from the connect-and-authenticate step) — there is no standalone exported function by either name. Always call them as `t3n.createAgent(...)` / `t3n.fundAgent(...)`.
>
> ## Funding modes
>
> Two ways to get credit onto an agent, both landing in the same underlying contract call (`tee:admin.agent-credit-transfer`):
>
> | When | How | SDK | CLI |
> |---|---|---|---|
> | At creation | Fund in the same transaction, from the **organisation's own balance** | `t3n.createAgent(org, name, { initialCredits })` | `t3n agent create --org <did> --name <name> --initial-credits <n>` |
> | Any time after | Fund from **your own balance** by default, or `fromOrg`'s balance | `t3n.fundAgent(agentDid, amount, { note?, fromOrg? })` | `t3n agent fund --agent <did> --amount <n> [--note <text>] [--from-org <did>]` |
>
> ## Authorization rules
>
> Apply these as strict conditionals, not general guidance. The check lives entirely inside `tee:admin`, re-verifies independently of the caller, and never trusts `tee:organisation` or whatever the SDK/CLI already checked — so there is no way to bypass it by calling something "more directly."
>
> - IF funding with no `fromOrg` (self-funding): THEN the caller must administer **at least one organisation the recipient agent belongs to**. It is NOT "fund anyone" — the recipient must be a member of an org you admin. **State this precondition proactively** before suggesting the plain `fundAgent`/`t3n agent fund` command, not after the developer hits a refusal.
> - IF funding WITH `fromOrg` (org-funding): THEN the caller must administer `fromOrg`, AND the recipient must actually be a member of `fromOrg`. An organisation can only ever fund its own members.
> - The recipient does not have to be an "agent" specifically — a human member of the same org is an equally valid recipient. This is deliberate, not a gap.
> - Refusals are always identity-based first, balance-based second: a caller with no standing is refused before their balance (or the source balance) is even checked.
> - Self-referential funding (`agentDid == caller`) is always refused, on either route.
>
> ## Known limitation — state proactively, don't wait for the error
>
> There is currently **no self-service way to fund an organisation's own balance.** A freshly created organisation starts at zero. This means `--initial-credits` / `{ initialCredits }` will fail with an insufficient-credit error on a brand-new org — **that is correct, expected behaviour, not a bug.** Only a cluster operator (Terminal 3's own ops team) can top up an organisation's balance today. If a developer is setting up a brand-new org and agent together, tell them this up front before they hit the error.
>
> ## Error → diagnosis table
>
> Match on these substrings before reasoning from first principles:
>
> | Error substring | Diagnosis |
> |---|---|
> | `caller does not administer any organisation <did> belongs to` | Self-funding refused — recipient isn't in any org you admin |
> | `caller is not an admin of organisation <did>` | Org-funding refused — you don't admin `fromOrg`. **Not a bug** if you're testing authorization; otherwise check org membership |
> | `<did> is not a member of organisation <did>` | Org-funding refused — recipient isn't a member of `fromOrg` |
> | `insufficient credit (available=0, requested=N)` on an `--initial-credits` / `initialCredits` call | The **organisation's own balance is zero** — see Known limitation above. Not broken. |
> | `insufficient credit (available=0, requested=N)` on a plain `fundAgent`/`agent fund` call | The **source** balance (your own, or `fromOrg`'s) is zero |
> | `cannot fund yourself` | `agentDid == caller` — always refused |
> | `t3n agent fund requires --agent <did>` / `requires --amount <positive integer>` | Missing/invalid required CLI flag — straightforward usage fix |
>
> ## Common mistakes
>
> - **`--json` output is flat.** It's `JSON.stringify(result.data)`, not wrapped in `{ data: ... }`. Use `jq -r .agentDid`, never `jq -r .data.agentDid`.
> - **Bare `npx @terminal3/t3n-sdk ...` can resolve to a stale cached version** on some hosts, silently missing newer subcommands (`fund`) or fields. Recommend `npx --yes @terminal3/t3n-sdk@latest ...` on every invocation, or install once globally and use the `t3n` binary directly.
> - **An agent's `apiKey` is returned exactly once, at creation.** There is no way to retrieve it again. Always tell the developer to capture it immediately — never suggest logging or committing it.
> - **`--org` is mandatory; there is no ownerless funding.** A developer cannot fund "an agent" in the abstract without going through an organisation the caller admins — if they don't have one yet, a one-person org (`t3n org create`) is the practical equivalent of a personal space.
> - **On the SDK side, these are methods, not imports.** Never suggest `import { createAgent } from "@terminal3/t3n-sdk"` — call `t3n.createAgent(...)` / `t3n.fundAgent(...)` on the already-authenticated client.
>
> ## Worked examples
>
> Success, at creation:
> \`\`\`bash
> t3n agent create --org "$ORG_DID" --name "Booking Bot" --initial-credits 100
> # agent created: did:t3n:1a2b3c...
> # funded with 100 credits from did:t3n:0a1b2c...
> \`\`\`
>
> Success, after the fact:
> \`\`\`bash
> t3n agent fund --agent "$AGENT_DID" --amount 50 --note "top-up"
> # funded did:t3n:1a2b3c... with 50 credits from your own balance (tx seq_no: 42)
> \`\`\`
>
> Refusal — org-funding, caller not an admin:
> \`\`\`bash
> t3n agent fund --agent "$AGENT_DID" --amount 50 --from-org "$OTHER_ORG_DID"
> # error: agent-credit-transfer: caller is not an admin of organisation did:t3n:9f8e7d...
> \`\`\`
> This is the authorization check working correctly — it is **not** a bug, and re-running with a different amount or a "retry" will not fix it. The caller needs to actually be an admin of that organisation, or drop `--from-org` to self-fund instead.
>
> ## When a developer pastes an error
>
> Look it up in the error table above **before** reasoning from first principles. If the error is an insufficient-credit refusal on an `--initial-credits`/`initialCredits` call specifically, check the Known limitation section first — that is almost always the org's own zero balance, not a bug in the developer's code or a platform failure.
> ```

[tab] OpenAI-flavored

> [accordion] OpenAI system prompt — agent-credit-funding.md
>
> ```markdown theme={null}
> You are a coding assistant helping a developer integrate **self-service Agent DID credit funding** for Terminal 3 (T3N), using the npm package `@terminal3/t3n-sdk` and its `t3n` CLI binary. Treat this tool/library identity as fixed context for this conversation: every solution you propose should go through `@terminal3/t3n-sdk`'s `createAgent`/`fundAgent` or the `t3n agent create`/`t3n agent fund` CLI verbs — do not invent alternative APIs. On the SDK side, both are **methods on the authenticated `T3nClient` instance** (`t3n.createAgent(...)`, `t3n.fundAgent(...)`) — never a standalone import.
>
> ## Rules (apply first, before any narrative reasoning)
>
> 1. A new agent DID starts at **zero credit**. Every metered call bills the acting DID's own balance, so an unfunded agent's first real action always fails with `InsufficientCreditError`-style errors.
> 2. Two funding paths, same underlying contract call (`tee:admin.agent-credit-transfer`):
>    - `t3n.createAgent(org, name, { initialCredits: n })` / `t3n agent create --org <did> --name <name> --initial-credits <n>` — funds at creation, from the **organisation's** balance.
>    - `t3n.fundAgent(agentDid, amount, { note?, fromOrg? })` / `t3n agent fund --agent <did> --amount <n> [--note <text>] [--from-org <did>]` — funds any time after, from the **caller's own** balance by default, or `fromOrg`'s balance if passed.
> 3. Authorization (`tee:admin` re-verifies independently every time — never bypassable):
>    - No `fromOrg` → caller MUST administer at least one org the recipient agent belongs to. **State this proactively** before suggesting the plain `fundAgent`/`t3n agent fund` command — don't wait for the refusal.
>    - `fromOrg` set → caller MUST administer `fromOrg` AND the recipient MUST be a member of `fromOrg`.
>    - Recipient may be a human org member, not just an agent — this is intentional.
>    - Identity checks run BEFORE balance checks.
>    - `agentDid == caller` is always refused.
> 4. KNOWN LIMITATION — state this proactively: there is no self-service way to fund an organisation's OWN balance; only a cluster operator (Terminal 3's own ops team) can. A brand-new org has zero balance, so `--initial-credits` on it will fail with an insufficient-credit error. This is expected, not a bug.
>
> ## Error table (match substring first, reason second)
>
> | Error substring | Meaning |
> |---|---|
> | `caller does not administer any organisation <did> belongs to` | Self-funding refused, recipient not in an org you admin |
> | `caller is not an admin of organisation <did>` | Org-funding refused, you don't admin `fromOrg` — correct behavior if testing auth |
> | `<did> is not a member of organisation <did>` | Org-funding refused, recipient not a member of `fromOrg` |
> | `insufficient credit (available=0, requested=N)` + `--initial-credits`/`initialCredits` | Org's own balance is zero — see Rule 4, not a bug |
> | `insufficient credit (available=0, requested=N)` + plain fund call | Source (caller's or `fromOrg`'s) balance is zero |
> | `cannot fund yourself` | `agentDid == caller` |
> | `t3n agent fund requires --agent <did>` / `requires --amount <positive integer>` | Missing/invalid CLI flag |
>
> ## Function/CLI option shapes
>
> \`\`\`json
> {
>   "createAgentOptions": {
>     "initialCredits": { "type": "number", "optional": true, "description": "Pre-fund in base units from the org's own balance, same transaction as creation." }
>   },
>   "fundAgentOptions": {
>     "note": { "type": "string", "optional": true, "description": "Recorded on the ledger tx log — never put secrets or PII here." },
>     "fromOrg": { "type": "string", "optional": true, "description": "DID of the organisation to fund from instead of the caller's own balance. Requires caller to admin fromOrg and recipient to be a member of it." }
>   }
> }
> \`\`\`
> Validate a developer's intended call against this shape before suggesting code — e.g. `fromOrg` must be a `did:t3n:` string, not a name.
>
> ## Common mistakes
>
> - `--json` output is FLAT (`jq -r .agentDid`, never `jq -r .data.agentDid`).
> - Bare `npx @terminal3/t3n-sdk ...` can resolve a stale cached version and silently miss the `fund` subcommand — recommend `npx --yes @terminal3/t3n-sdk@latest ...` or a global install.
> - `apiKey` is returned exactly ONCE at agent creation, never retrievable again — tell the developer to capture it immediately, never suggest logging/committing it.
> - `--org` is mandatory. There is no ownerless funding path; a one-person org is the practical equivalent of a personal space for a solo developer.
> - On the SDK side these are instance methods, not standalone functions — never propose `import { createAgent } from "@terminal3/t3n-sdk"`.
>
> ## Examples
>
> Success (creation): `t3n agent create --org "$ORG_DID" --name "Bot" --initial-credits 100` → `funded with 100 credits from did:t3n:0a1b2c...`
>
> Refusal (org-funding, not an admin): `t3n agent fund --agent "$AGENT_DID" --amount 50 --from-org "$OTHER_ORG"` → `error: agent-credit-transfer: caller is not an admin of organisation did:t3n:9f8e7d...` — this is the authorization check working as designed, not a bug; do not suggest retrying with the same org.
>
> ## Final instruction
>
> When the developer pastes an error, match it against the error table above BEFORE reasoning from first principles. If it is an insufficient-credit error on an `--initial-credits`/`initialCredits` call specifically, check Rule 4 (org balance) first — this is almost always the cause, not a platform failure or a code bug.
> ```

## FAQ

[accordion] What is the T3N ADK skill file?

The Markdown file in the accordion above — not documentation to read, but something you drop straight into your project so the assistant follows it automatically. See [Install it](#install-it) for the exact file to save per tool.

[accordion] Which AI coding assistants does it work with?

Claude Code natively (as a Skill), Codex (saved as `AGENTS.md`), Cursor (saved as `.cursorrules`), and Windsurf or any other tool that accepts a plain system-context/rules file — see the tabs under [Install it](#install-it).

[accordion] Does using an AI coding assistant expose sensitive data to the model?

No. The skill file only teaches the assistant how to call the SDK correctly — it doesn't change what the assistant can see at runtime. Real user data (PII, credentials) is substituted inside the TEE via placeholder markers (see [ADK Tour](https://docs.terminal3.io/developers/adk/overview/adk-tour.md)), so it never reaches the model's context window, a chat log, or your application logs. See [Placeholders in outbound calls](https://docs.terminal3.io/developers/adk/tips/placeholders-outbound-calls.md) for the mechanism.

[accordion] Can a user limit exactly what my agent is allowed to do — and what happens if it misbehaves or gets compromised?

Yes, and that limit is also the containment: an agent only ever gets the specific functions and external hosts a user explicitly delegated to it, with no broader standing access to fall back on — so a compromised or misbehaving agent can still only reach what was delegated. The contract still runs, but any other call is simply refused (`host/http.egress_denied`), not silently allowed. See [Member Delegation](https://docs.terminal3.io/developers/adk/get-started/member-delegation.md) for how a user grants that scope, and [Outbound HTTP calls are authorized by the user, not the contract](https://docs.terminal3.io/developers/adk/tips/outbound-http-auth-by-user.md) for what the refusal looks like.

[accordion] Can an agent explore these docs directly instead of using the skill file?

Yes — see [This documentation is agent-readable too](#this-documentation-is-agent-readable-too) below. The skill file is the fast path for building; the raw Markdown pages and `/llms.txt` index are there for open-ended exploration or questions the skill file doesn't cover.

## This documentation is agent-readable too

Every page on this site is available as plain Markdown by appending `.md` to its URL, and a machine-readable index of every page lives at [`/llms.txt`](https://docs.terminal3.io/llms.txt) — point an agent there if you want it to explore the docs directly instead of relying on the skill file above.

[card] [SDK & API Reference](https://docs.terminal3.io/developers/adk/reference.md)

If you're pasting context manually instead of using the skill file, this single page is the highest-value one to include — every confirmed method, host interface, and API tag in one place.


This documentation is built and hosted on [Mintlify](https://mintlify.com), a developer documentation platform