# Dellivery NDR Rescue

A failed-delivery desk for COD shipments. A multilingual agent works over web chat or the [Meta WhatsApp Cloud API](#whatsapp-cloud-api). It reads back the proposed action and waits for confirmation before writing to the TMS. Operators can inspect the shipment, take over a chat or review the full timeline.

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

## WhatsApp Cloud API

The private desk supports **Meta's test sender and up to five verified testers**. Each test creates a fresh sandbox shipment. Feed imports, public demos and evaluator conversations cannot initiate WhatsApp messages. Leave the WhatsApp credentials empty for web-only operation.

1. Set up the private desk above with `TMS_API_KEY`, `OPS_TOKEN` and `ALLOW_SANDBOX=true`. In [Meta App Dashboard](https://developers.facebook.com/apps), follow [Get started](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started). Choose the WhatsApp use case, open **API Setup**, select the test sender and verify each **To** number. Send the sample message from Meta to establish the test chat.
2. Set these five variables together in your private `.env` or **Render → Environment**. Restart the server or recreate the container to load them. Partial configuration fails startup. Never commit these values.

   | Variable | Value |
   | --- | --- |
   | `WHATSAPP_PHONE_NUMBER_ID` | Numeric **Phone number ID** under the test sender. The business account ID and display number are different values. |
   | `WHATSAPP_ACCESS_TOKEN` | Meta access token with `whatsapp_business_messaging`. Replace the temporary token before it expires. |
   | `WHATSAPP_APP_SECRET` | App settings → Basic → App secret. Used for POST signatures. |
   | `WHATSAPP_VERIFY_TOKEN` | Create a separate secret with `openssl rand -hex 32` (minimum 16 characters). Use the same value in Meta's webhook configuration. |
   | `WHATSAPP_TEST_RECIPIENTS` | One to five verified phone numbers in international digits, comma-separated, e.g. `15551230001,15551230002`. Use the sender IDs WhatsApp reports. |

3. In **WhatsApp → Configuration** (or **Use cases → Customize → Configuration**), set **Callback URL** to `https://<your-host>/api/whatsapp/webhook`. Supply the verify token, choose **Verify and save**, then subscribe to **messages** for the test account. Use a stable public HTTPS host. Disable request body and query-string logging at the proxy. [Meta webhook setup](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint).
4. Open **Private workspace → WhatsApp test**, choose the tester, failure reason and language, then **Create test**. Send `START` from that phone to Meta’s test sender. Wait for the NDR opener, respond with the requested correction and confirm it in a separate message. Check **Timeline** for delivery receipts and the TMS result. **Take over** switches to operator replies. Use **Filters → Source → WhatsApp** to find the test again. Only one conversation per tester can be open; use **Take over → Close chat** to end an unfinished test.

**Optional invitation:** `WHATSAPP_TEMPLATE_NAME=hello_world` and `WHATSAPP_TEMPLATE_LANGUAGE=en_US` enable an explicit consent checkbox for Meta's sample template if available on your test account. The operator must select it for each invitation. Only approved templates with no variables are supported. The tester still sends `START` to begin the shipment conversation. Free-form messages and the one reminder are restricted to the 24 hours following the latest customer message. Check [Meta pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) before using a paid sender. The Graph API version defaults to `v25.0` and can be set via `WHATSAPP_GRAPH_VERSION`.

**Delivery and privacy:** Only text and button/list replies from configured phone numbers are processed. The server verifies the raw `X-Hub-Signature-256` signature, stores the selected event in an encrypted SQLite inbox and returns HTTP 200 before running the agent. The four-second worker deduplicates message IDs and sends queued replies. Recipient mappings use keyed identifiers. Meta receives the recipient and outgoing message text. The operator UI displays masked tester numbers and per-message states. **Accepted** means Graph accepted the request; **delivered** and **read** come from webhooks. Check ambiguous sends in Meta before contacting again: the worker avoids automatically repeating a send that may have succeeded. `STOP` suppresses further tests for the sender/recipient pair and allows one acknowledgement within the window. Use a different tester after opting out.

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
| Offline tests | `npm test` | API contracts, simultaneous confirmations, response loss after commit, rate limits, pagination, reminders, encrypted persistence, language and policy, mocked model routing, signed WhatsApp webhooks and mocked Graph sends |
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
  A <--> M[WhatsApp Cloud API test sender]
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

**Render Free:** Use the deploy button above to provision one free Docker web service in Singapore. The web demo and evaluator endpoints are available without putting any provider keys in Render. The evaluator still supplies its own sandbox key per conversation. Verify `/api/health` on the deployed URL, or run `APP_URL=https://<your-service>.onrender.com npm run sandbox` to check the evaluator against the live sandbox.

- **Optional integrations:** Add a fresh sandbox `TMS_API_KEY` under **Environment** for the private feed and use the generated `OPS_TOKEN` to open the private workspace. Set `OPENROUTER_API_KEY`, `AGENTROUTER_API_KEY` and the [WhatsApp settings](#whatsapp-cloud-api) only if using those integrations. Set `ENABLE_EVAL` to `false` in the Blueprint if you don't need the evaluator.
- **Free-tier limits:** [Render spins down](https://render.com/docs/free#free-web-services) after 15 minutes without inbound traffic, and a cold start can take about a minute. There is no persistent disk. SQLite chats, queued work, opt-outs and WhatsApp test bindings reset on spin-down, restart or redeploy. Confirmed writes in the external TMS remain. Use Free for demos and sandbox tests; use an always-on deployment with persistent storage for real outreach.
- **Existing paid service:** If you already attached a persistent disk, back up its data before downgrading. Render Free requires a service without an attached disk.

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

**Pilot limits:** WhatsApp supports explicit sandbox tests only. There is no voice provider. The private workspace uses a shared access token and web chat links remain valid until key rotation. Before real traffic, add operator SSO, expiring channel access, consent and retention controls, a shared limiter and job leases for multiple replicas, and upstream suppression synchronization when importing a pre-existing tenant.
