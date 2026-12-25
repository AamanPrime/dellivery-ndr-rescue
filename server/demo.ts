import {
  brands,
  day,
  istDate,
  reasons,
  validDays,
  type Language,
  type Ndr,
  type Reason,
  type Slot,
  type Summary,
} from "../shared/types.ts";
import { customer, operator, start, summary, type Thread } from "./agent.ts";
import { demoTms } from "./tms.ts";

const people = [
  "Aarav Sharma",
  "Priya Patel",
  "Karthik Rajan",
  "Sneha Gupta",
  "Rohan Mehta",
  "Ananya Iyer",
  "Vikram Singh",
  "Meera Nair",
  "Arjun Kapoor",
  "Diya Verma",
  "Ishaan Mishra",
  "Nisha Shah",
  "Aisha Khan",
  "Ravi Rao",
  "Tanvi Jain",
  "Aditya Desai",
  "Kabir Sinha",
  "Kavya Reddy",
  "Dev Malhotra",
  "Reena Das",
  "Sanjay Kumar",
  "Pooja Joshi",
  "Varun Bose",
  "Aditi Menon",
];
const cities = ["Mumbai", "Delhi", "Chennai", "Pune", "Bengaluru", "Hyderabad", "Lucknow"];
const remarks: Record<Reason, string> = {
  CUSTOMER_NOT_REACHABLE: "No answer at the door",
  ADDRESS_ISSUE: "Could not locate building",
  COD_NOT_READY: "Cash unavailable",
  CUSTOMER_REFUSED: "Refused at door",
  FUTURE_DELIVERY_REQUESTED: "Customer requested a later date",
};
export function synthetic(
  reason: Reason,
  lang: Language,
  name: string,
  brand: string,
  now: number,
  index = 0,
): Ndr {
  const id = index
    ? String(724181962 + ((index * 94753) % 1000000))
    : crypto.randomUUID().slice(0, 8).toUpperCase();
  return {
    awb: `DLV${id}`,
    ndr_id: `NDR${id}`,
    reason_code: reason,
    customer: { name, preferred_language: lang },
    brand,
    attempt_no: index % 3 === 2 ? 2 : 1,
    courier_remark: remarks[reason],
    attempted_at: new Date(now - 5 * 60_000).toISOString(),
    address: { city: lang === "ta" ? "Chennai" : cities[index % cities.length] },
    cod_amount: 499 + ((index * 750) % 1500),
    payment_mode: "COD",
  };
}
const order: [number, Language, number, string][] = [
  [1, "en", 0, "active"],
  [0, "hinglish", 1, "waiting"],
  [2, "ta", 3, "resolved"],
  [3, "hi", 2, "active"],
  [4, "en", 4, "resolved"],
  [5, "en", 1, "human"],
  [6, "hinglish", 0, "active"],
  [7, "ta", 0, "waiting"],
  [8, "en", 2, "resolved"],
  [9, "hi", 3, "closed"],
  [0, "en", 0, "active"],
  [1, "hi", 1, "resolved"],
];
const turns = {
  en: [
    "Yes, confirm",
    "I’d like to talk to someone",
    "Please return this order",
    "Can I pay online?",
    "Flat 3, Lake Road, near City Mall, 400021",
    "This is my new address: Flat 3, Lake Road",
    "Thanks, I can help. Could you share a nearby landmark?",
  ],
  hi: [
    "हाँ, सही है",
    "किसी से बात कराओ",
    "अब नहीं चाहिए, वापस भेज दो",
    "ऑनलाइन भुगतान करूँ?",
    "मकान 12, गुलाब गली, स्कूल के पास, पिनकोड 110016",
    "मकान 12, गुलाब गली",
    "कृपया पास की कोई निशानी बताइए।",
  ],
  hinglish: [
    "Haan sahi hai",
    "Kisi insaan se baat karni hai",
    "Wapas le jao",
    "Online pay kar sakta hoon kya?",
    "Flat 12, MG Road, SBI ke paas, pin 560038",
    "Ghar ka address: Flat 12, MG Road",
    "Koi paas ka landmark bata sakte hain?",
  ],
  ta: [
    "ஆம், சரி",
    "உதவியாளருடன் பேச வேண்டும்",
    "திருப்பி அனுப்புங்கள்",
    "ஆன்லைனில் செலுத்தலாமா?",
    "வீடு 12, அண்ணா தெரு, வங்கி அருகில், 600020",
    "வீடு 12, அண்ணா தெரு",
    "அருகில் உள்ள அடையாளம் சொல்லுங்கள்.",
  ],
};

// Immutable synthetic history shared by demo sessions. Interactions fork a
// thread into the session's own encrypted workspace. No customer file is bundled.
export async function seed(now: number) {
  const cards = new Map<string, Summary>(),
    data = new Map<string, Thread>();
  let state = 316;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const pick = <T>(arr: T[]) => arr[Math.floor(random() * arr.length)];
  // Half-day volumes create a reproducible, uneven pilot week for the charts.
  const mix = [113, 98, 104, 87, 95, 85, 82, 94, 75, 82, 65, 71, 57, 62];
  const periods = mix.flatMap((n, i) => Array(n).fill(i));
  for (let i = 0; i < periods.length + 990; i++) {
    const row = order[i];
    const age = row
      ? [1, 3, 5, 8, 11, 14, 18, 21, 25, 28, 31, 34][i] * 60_000
      : (i < periods.length ? (periods[i] + random() * 0.87) / 2 : 7 + random() * 6.9) * day + 36 * 60_000;
    const recent = age < day * 7;
    const stage =
      row?.[3] ??
      (random() < (recent ? 0.78 : 0.73)
        ? "resolved"
        : age < day && random() < 0.52
          ? "active"
          : random() < 0.45
            ? "closed"
            : age < day
              ? "waiting"
              : "manual");
    const lang: Language = row?.[1] ?? pick(["en", "hi", "hinglish", "ta"] as const);
    let reason = (Object.keys(reasons) as Reason[])[row?.[2] ?? pick([0, 0, 0, 1, 1, 2, 3, 4])];
    if (!row && reason === "CUSTOMER_REFUSED" && random() < 0.35) reason = "CUSTOMER_NOT_REACHABLE";
    const duration =
      Math.round((row && stage === "active" ? 2 : 2 + random() ** 1.5 * (recent ? 26 : 31)) * 60) * 1000;
    const t = Math.round(now - age - duration),
      end = t + duration;
    const brand = row ? brands[row[0]] : pick(brands);
    const n = synthetic(reason, lang, row ? people[i] : pick(people), brand, t, i + 1);
    const c = start(n, "demo", "demo", t);
    c.id = `example-${i + 1}`;
    const text = turns[lang];
    const reply = async (s: string, time: number) => customer(c, s, { now: time, gateway: demoTms });
    if (stage === "closed") await reply("STOP", end);
    else if (stage === "manual") {
      operator(c, "take", "", end - 60_000);
      operator(c, "close", "", end);
    } else if (stage === "waiting" || stage === "human") {
      await reply(text[1], stage === "human" ? end - 60_000 : end);
      if (stage === "human") {
        operator(c, "take", "", end - 20_000);
        operator(c, "send", text[6], end);
      }
    } else {
      const slot: Slot = pick(["morning", "afternoon", "evening"] as const);
      const date = validDays(t)[1];
      const slots = {
        en: ["morning", "afternoon", "evening"],
        hi: ["सुबह", "दोपहर", "शाम"],
        ta: ["காலை", "மதியம்", "மாலை"],
        hinglish: ["subah", "dopahar", "shaam"],
      };
      const when =
        date === istDate(t + day) ? { en: "Tomorrow", hi: "कल", hinglish: "Kal", ta: "நாளை" }[lang] : date;
      const delivery = `${when} ${slots[lang][["morning", "afternoon", "evening"].indexOf(slot)]}${lang === "en" ? " works for me." : ""}`;
      const turn =
        reason === "CUSTOMER_REFUSED"
          ? text[2]
          : reason === "COD_NOT_READY"
            ? text[3]
            : reason === "ADDRESS_ISSUE"
              ? text[stage === "active" ? 5 : 4]
              : delivery;
      await reply(turn, stage === "active" ? end : end - 60_000);
      if (stage === "resolved") await reply(text[0], end);
    }
    c.due = undefined;
    cards.set(c.id, summary(c));
    data.set(c.id, c);
  }
  return { cards, data };
}
