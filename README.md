# Dellivery NDR Rescue

**Give a missed delivery a second chance before the parcel heads back.**

[**Try the live demo →**](https://dellivery-ndr-rescue-3erv.onrender.com/) · [Walkthrough](docs/walkthrough.md) · [Architecture](ARCHITECTURE.md) · [Setup](#setup) · [Pilot plan](docs/discovery.md)

A customer missed the courier’s call. Another needs a day to get cash. A third left a landmark out of the address. Each order could still reach its buyer if the delivery team gets the right information in time.

Dellivery NDR Rescue helps customers fix a failed delivery in **English, Hindi, Hinglish or Tamil**. It checks the details, asks for confirmation and updates the carrier’s transport management system (TMS). The operations team can step in at any point with the full conversation in front of them.

![Rescue overview with a simulated shipment queue, recovery metrics and cases waiting for an operator](docs/overview.png)

## One missing digit, one quick fix

Try this in the [live demo](https://dellivery-ndr-rescue-3erv.onrender.com/). Choose **New conversation → Local simulation → Address issue → Hinglish**, then start the conversation.

> **Customer:** Flat 302, Lake Road, SBI ATM ke paas, pin 40002
>
> **Rescue:** Sahi 6-digit pincode bhej dein.
>
> **Customer:** 400021 hai
>
> **Rescue:** Naya delivery address: Flat 302, Lake Road, SBI ATM, Mumbai – 400021? Confirm karne ke liye haan likhein, ya correction bata dein.
>
> **Customer:** Haan sahi hai
>
> **Rescue:** Shukriya! Delivery address update ho gaya hai.

The customer only had to correct the PIN. Rescue kept the flat number, street and landmark. Close the customer view and open **Timeline** to see the PIN check, customer consent and simulated address update.

## What the delivery team can resolve

| What happened | What Rescue does |
| --- | --- |
| The customer missed the courier | Finds a valid day and time slot, reads it back and books the confirmed reattempt. |
| The courier couldn’t find the address | Collects missing details and checks whether the carrier serves the corrected PIN. |
| The customer has no cash on hand | Offers prepaid delivery and asks the carrier to send a secure payment link after consent. |
| The customer refused the parcel | Checks whether they still want it before recording a return to sender. |
| The customer needs help or goes silent | Routes requests for a person to the desk immediately. An unanswered opener gets one reminder before handoff. |

## One desk for every brand

- **Give operators the full story.** See the courier’s reason, customer replies and shipment updates together. Take over a conversation, reply directly or hand it back to the agent.
- **Respect each brand’s rules.** Choose the languages, tone and delivery changes each brand allows. Customers can stop further contact with `STOP`.
- **Avoid duplicate bookings.** If the carrier’s response goes missing, Rescue checks the shipment and reuses the original booking key on retries. Operators can see when confirmation is still pending.
- **Track what changed.** See which failure reasons lead to the most rescues, how quickly cases are resolved and what messaging costs per rescue. The dashboard counts confirmed returns separately.

## What the pilot showed

The [pilot brief](docs/discovery.md) puts the cost of a returned parcel at **₹150–₹200**. The first question for a recovery team is how much it costs to give that order another chance.

| Offline replay | Result |
| --- | ---: |
| Supplied conversations that passed their expected checks | **300 / 300** |
| Confirmed reattempts, address corrections or prepaid requests | **183** |
| Estimated messaging cost per confirmed rescue action | **₹1.57** |

The estimate includes all 820 outbound messages at an assumed ₹0.35 each. It excludes operator time, infrastructure, model calls and payment fees. These examples informed development. Measuring actual returns avoided requires final delivery scans and a comparison group.

## WhatsApp Cloud API

The public demo runs in a browser. The private desk also supports [Meta’s WhatsApp test sender](docs/technical.md#whatsapp-cloud-api) for up to five verified testers, with delivery receipts and operator takeover. Each test starts with a fresh sandbox shipment. Imported shipments never trigger WhatsApp outreach.

**[Open the live rescue desk →](https://dellivery-ndr-rescue-3erv.onrender.com/)**

The demo may take about a minute to wake up after inactivity. Use sample customer details.

## Setup

From a fresh checkout with **Node.js 22.19+** and npm:

```sh
npm ci
cp .env.example .env
npm run dev
```

Open [localhost:3000](http://127.0.0.1:3000). The defaults in [`.env.example`](.env.example) run the local simulation without credentials. Keep `.env` private. Run `npm test` for the offline suite and `npm run build` for TypeScript and the production UI. To reproduce the replay, run `npm run eval -- /path/to/sample_conversations.jsonl` with the original pilot pack. Customer datasets are excluded from Git.

### Test logins

| Experience | How to access it |
| --- | --- |
| Public desk and customer chat | **No login.** Choose **New conversation → Local simulation**. Use **Customer view** to reply. A fresh browser session gets an isolated demo. |
| Private desk | No shared test password. Set your sandbox `TMS_API_KEY` and a private `OPS_TOKEN` of at least 16 characters, restart, then choose **Open private workspace** in the profile menu. |
| Evaluator | Set `ENABLE_EVAL=true` locally. The [first request](docs/technical.md#evaluator) supplies the evaluator's own sandbox key. Keep the returned conversation ID private. |

### Feature status

| Feature | Evidence and limits |
| --- | --- |
| Multilingual chat, timeline, takeover, brand rules and analytics | Available in the web demo with synthetic history. Local simulation makes no carrier writes. |
| Carrier integration | Verified all five operations against the TMS sandbox. A successful booking does not establish final delivery. |
| OpenRouter | Optional. A live `openrouter/free` test selected a valid clarification. Capacity varies; the local flow works without a key. |
| WhatsApp | Signed webhook and reply flows tested with mocked Graph sends. Live phone delivery still needs verification with a configured Meta test sender. |
| Production rollout | Pending. The free host can lose local state on restart. Automated outreach to imported shipments is disabled. |

## AI usage log

| Stage | AI contribution | How the work was checked |
| --- | --- | --- |
| Design and implementation | OpenCode assisted with interpreting the brief, drafting TypeScript and React code, TMS retries, WhatsApp, deployment configuration and documentation. | Type checks, browser walkthroughs and sandbox writes. |
| Testing and iteration | AI helped write tests and investigate replay failures and provider errors. AgentRouter rejected the server client; the implementation switched to OpenRouter. | Offline tests, pilot replay and a synthetic live model request. The replay is a regression check, not a blind evaluation. |
| Runtime | Local rules and a character-based classifier handle common messages. Optional OpenRouter inference selects an approved next step from fixed signals. | [Routing tests](tests/model-router.test.ts) check prompt privacy, fallback and consent. The model cannot call carrier tools or write customer-facing text. |

[Configuration, deployment and evaluator examples](docs/technical.md) · [Data model and trade-offs](ARCHITECTURE.md#data-model)
