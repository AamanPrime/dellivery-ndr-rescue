# Dellivery NDR Rescue

A failed-delivery desk for COD shipments. A multilingual agent asks the customer to correct the problem in a WhatsApp-style web chat. It reads back the proposed action and waits for confirmation before writing to the TMS. Operators can inspect the shipment, take over a chat or review the full timeline.

[Discovery and rollout](docs/discovery.md) · [Demo script and incident walkthrough](docs/walkthrough.md) · [Sandbox API](https://d2fx6o52qv8n2b.cloudfront.net/)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/AamanPrime/dellivery-ndr-rescue)

![Rescue overview showing a simulated operations queue](docs/overview.png)

## Run locally

Requires **Node 22.19+** with built-in SQLite. The local path works without model credentials.

```sh
npm ci
cp .env.example .env
npm run dev
```

Open **http://127.0.0.1:3000**. `npm run dev` type-checks and builds the UI, then starts the server. Use `npm start` to run a previous build.

- **Test a real write:** Select **New conversation → Live sandbox**. The app provisions a sandbox tenant on first use, creates a fresh NDR and opens its customer chat. Use a test address only. Confirm a correction and inspect **Timeline**. The sandbox chooses the brand.
- **Test without a network:** Select **Local simulation**. Try a language, brand rule or takeover. The public overview starts with synthetic history. Edits are private to a signed browser session. History is generated at process start; live test chats persist in SQLite.
- **Chat from a phone:** Open a thread → **Customer view → Copy chat link**. The URL fragment contains a signed capability for this conversation. Anyone with the link can act as that customer; treat it as private. Serve over HTTPS for remote use.
- **Connect the desk:** Create a separate tenant with `POST /v1/sandbox/tenants` and JSON `{"name":"NDR pilot"}`. Put its `api_key` into `TMS_API_KEY` and set a random `OPS_TOKEN` of at least 16 characters. Restart, open the profile menu → **Open private workspace** and enter the token. The background worker scans `next_page` until the feed ends, then repeats. Public sessions cannot list these conversations.

## Evaluator

Set **`ENABLE_EVAL=true`** in the server environment and restart. These hooks require JSON and are absent by default. The evaluator supplies its own sandbox key. It does not need operator credentials.

```http
POST /api/eval/conversations
Content-Type: application/json

{"awb":"<sandbox-awb>","tms_api_key":"<tenant-key>"}
```

```json
{"conversation_id":"<uuid>","messages":[{"text":"…"}]}
```

```http
POST /api/eval/conversations/<uuid>/messages
Content-Type: application/json

{"text":"Tomorrow afternoon works for me"}
```

```json
{"messages":[{"text":"…"}]}
```

Send the customer's confirmation as a separate turn. Requests await the agent and synchronous TMS attempts. A continuing outage produces a pending reply and durable retry, never a false success. Repeated terminal messages return an empty list. STOP is acknowledged once. The same tenant and NDR reuse the same conversation. Each evaluator key has its own namespace; the public UI cannot access evaluator data.

## Verification

| Check | Command | Coverage |
| --- | --- | --- |
| Offline tests | `npm test` | API contracts, simultaneous confirmations, response loss after commit, rate limits, pagination, reminders, encrypted persistence, language and policy, and mocked model routing |
| Production build | `npm run build` | Strict TypeScript + Vite |
| Browser | `npm run browser` | Running app, Chrome (set `CHROME_BIN` if needed), five viewport widths, chat, takeover, timeline, filters, analytics, rules |
| Hosted sandbox | `APP_URL=http://127.0.0.1:3000 npm run sandbox` | Requires enabled hooks; creates a fresh tenant, exercises five mutations, then reads the actual TMS timelines |
| Pilot replay | `npm run eval -- /path/to/sample_conversations.jsonl` | Offline replay of customer turns, structured fields, invalid PIN rejection, timing and prohibited writes |

The client pack is intentionally excluded from source control. Download [pilot pack v1.1](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip), extract `sample_conversations.jsonl` into the repo root and run `npm run eval`. The live desk reads from the hosted TMS; the static sample AWBs do not work with new tenants.

**Measured pilot replay:** 300/300 on the supplied examples: 94 English, 88 Hinglish, 69 Hindi, 49 Tamil. The harness uses a synthetic Monday clock so +1 and +2 are valid and an offline PIN fixture. Sunday, expired dates and lost responses have separate tests. These examples informed development; performance on unseen customers is unknown.

**Cost model:** 820 outbound messages × assumed ₹0.35 / 183 confirmed rescue actions = **₹1.57 per provisional rescue**. This includes messages on unsuccessful cases and excludes infrastructure, human time, payment fees and any remote model charges. The replay runs offline. `COST_PER_MESSAGE_INR` sets the dashboard assumption; pass it in the shell for replay. Verify savings against final scans and a holdout before claiming RTO reduction.

## How it works

```mermaid
flowchart LR
  T[TMS NDR feed] --> P[Paginated poller]
  P --> A[Agent and brand policy]
  E[Evaluation hooks] --> A
  A <--> C[Customer web chat]
  A <--> D[(Encrypted SQLite records)]
  D --> W[Durable write queue]
  W --> T
  A <--> O[Operations console]
```

- **Understanding:** `server/nlu.ts` parses common replies locally. For eligible ambiguous turns, `server/model-router.ts` sends a fixed set of non-identifying cues to **OpenRouter / Gemini 2.5 Flash-Lite** for classification, then **AgentRouter / DeepSeek V4 Flash** to choose the next question or handoff from an allowlist. The model can neither write to the TMS nor generate customer-facing prose. Approved Hindi, English, Hinglish and Tamil copy lives in `server/copy.ts`. Timeouts, quota exhaustion and invalid responses fall back to the classifier's allowed clarification or local handling.
- **State and consent:** `server/agent.ts` separates proposed changes from acknowledged changes. Today through +3 days in IST, excluding Sundays, is checked again on confirmation. Address writes require a house number, landmark and serviceable six-digit PIN. The carrier sends the prepaid link. A return requires confirmation. Abuse closes politely. An unreplied opener receives one reminder, then a silent handoff. Operators can pause, reply, resume or close.
- **Transport reliability:** `server/tms.ts` shares a sliding limit of 30 calls/minute per key across polling, lookups, writes and retries. Transients receive five attempts with exponential backoff and jitter. 429s defer all calls for that key according to `Retry-After`. A write key is derived from NDR, AWB and the confirmed operation. The pending operation is committed locally before sending it. After repeated ambiguous failures, verify the exact shipment state and retry with the same key. Some TMS mutations keep the NDR open; a durable unique reference prevents re-contact on subsequent scans.
- **Privacy:** Original phone and street fields are discarded on ingestion. Private-feed suppression uses a keyed contact identifier; fresh sandbox scenarios are scoped to the shipment because the sandbox reuses a placeholder phone. Messages, summaries and evaluator credentials are sealed with AES-256-GCM at rest. The two gateways receive category labels, a language code and an NDR reason; they receive no customer text, names, phone numbers, addresses, transcript or AWB. The app does not log request bodies or customer text. Exports omit customer names, chat content and addresses.
- **Metrics:** “Contacted” means at least one outbound message. “Resolved” means a confirmed TMS outcome, including RTO. Rescue rate is confirmed re-attempts, address changes and prepaid switches divided by contacted shipments in the cohort. Median resolution measures first contact to confirmed outcome. The sandbox does not provide final delivery scans. The dashboard refreshes every five seconds and filters by conversation start time.

## Deployment

**Render:** Use the deploy button above. The Blueprint provisions a paid single Docker instance in Singapore, an attached 1 GB disk at `/data`, the health check and generated storage/access keys. Supply a fresh sandbox `TMS_API_KEY` and both AI gateway keys in the Render dashboard. No keys belong in Git or chat. The evaluator routes are enabled for judging through the Blueprint; to disable them for a customer rollout, set `ENABLE_EVAL` to `false` in the Blueprint before syncing it again. After deployment, verify health and run `APP_URL=https://<your-service>.onrender.com npm run sandbox` to check the exact evaluation hooks. Read the dashboard-generated `OPS_TOKEN` in Render to open the private queue.

**Docker on your own host:**

```sh
docker compose up --build -d
curl -fsS http://127.0.0.1:3000/api/health
```

Use one always-on replica. Compose binds to loopback and persists the database and generated key in the `rescue-data` volume. Put a TLS reverse proxy in front of it. For a container host, use the included `Dockerfile`, set `HOST=0.0.0.0`, mount a writable persistent disk at `/data`, and use `/api/health` for readiness. Enable the test hooks for judging only. Keep the proxy timeout above 90 seconds to allow a rate-limit window. Restrict inbound traffic and body logging at the proxy.

| Setting | Default | Purpose |
| --- | --- | --- |
| `ENABLE_EVAL` | `false` | Enable the two exact evaluator routes |
| `TMS_API_KEY`, `OPS_TOKEN` | unset | Optional private polling workspace and desk access |
| `ALLOW_SANDBOX` | `true` | Permit creation of live demo NDRs |
| `DATA_DIR`, `DATA_KEY` | `.data`, auto-generated | Persistent data and optional base64-encoded 32-byte key. Back up both; use a secret manager in production. |
| `REMINDER_MINUTES`, `HANDOFF_MINUTES` | `30`, `90` | Delays from opening to reminder and from reminder to ops |
| `COST_PER_MESSAGE_INR` | `0.35` | Estimated outbound cost |
| `OPENROUTER_API_KEY`, `OPENROUTER_CLASSIFIER_MODEL` | unset, `google/gemini-2.5-flash-lite` | Optional structured intent classifier for ambiguous replies |
| `AGENTROUTER_API_KEY`, `AGENTROUTER_LLM_MODEL` | unset, `deepseek-v4-flash` | Optional DeepSeek clarification planner |

**Pilot limits:** chat delivery is through this web channel. No real WhatsApp or outbound voice provider is connected. The private workspace uses a shared access token and chat links remain valid until key rotation. Before real traffic, add operator SSO, expiring channel access, consent and retention controls, a shared limiter and job leases for multiple replicas, and upstream suppression synchronization when importing a pre-existing tenant.
