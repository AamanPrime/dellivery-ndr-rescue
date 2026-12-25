import { day, istDate, type Change, type Language, type Slot } from "../shared/types.ts";

// Local, small-data intent classifier. Training utterances are independent of the
// pilot file. Character TF-IDF supports spelling variation and mixed scripts.
const examples = {
  reschedule: [
    "could we arrange another attempt",
    "i will be available later",
    "please try delivering again",
    "can you come again",
    "bring my parcel back",
    "i missed the courier",
    "dobara aana",
    "fir se bhejna",
    "ghar pe nahi hu",
    "दुबारा भेजना",
    "फिर से डिलीवरी चाहिए",
    "மீண்டும் வரவும்",
    "வேறு நேரம் வேண்டும்",
  ],
  return: [
    "i no longer need this parcel",
    "send the package back to the seller",
    "please cancel my purchase",
    "this order is not mine",
    "i didn't buy anything",
    "return to origin",
    "mujhe parcel nhi chaiye",
    "order vapas bhejdo",
    "maine kuch mangaya hi nahi",
    "सामान वापिस भेज दो",
    "मुझे अब यह सामान नहीं लेना",
    "எனக்கு இந்த பொருள் தேவையில்லை",
    "ஆர்டரை திருப்பி அனுப்பவும்",
  ],
  prepaid: [
    "can you share a payment url",
    "i would rather pay digitally",
    "switch my payment method to online",
    "i prefer upi",
    "can i use a card",
    "pay in advance",
    "gpay karna hai",
    "online paise bhejunga",
    "मोबाइल से पैसे भेज दूँ",
    "कार्ड से भुगतान",
    "இணையத்தில் பணம் செலுத்த",
    "கட்டண இணைப்பு தேவை",
  ],
  address: [
    "i need to edit my shipping details",
    "let me correct the location",
    "my new address is",
    "change the delivery destination",
    "ghar ka pata badalna hai",
    "address change krna h",
    "पता बदलना है",
    "मेरा नया पता",
    "முகவரியை மாற்ற வேண்டும்",
  ],
  human: [
    "let me talk to someone",
    "get me a real person",
    "ask the driver to call me",
    "put me through to customer service",
    "kisi insan se baat karni hai",
    "mujhe call karo",
    "किसी से बात कराओ",
    "मुझे कॉल करें",
    "உதவியாளருடன் பேச வேண்டும்",
  ],
  abuse: [
    "your service is rubbish",
    "absolutely pathetic people",
    "go away you moron",
    "you are a bunch of fools",
    "kya bakwaas service hai",
    "bewakoof ho tum log",
    "बकवास लोग हो",
    "तुम बेवकूफ हो",
    "மோசமான சேவை",
  ],
  other: [
    "what is the score",
    "how are you",
    "recommend a product",
    "where is my order",
    "tell me what you can do",
    "what did i buy",
    "i want this parcel",
    "how much is it",
    "i have a question",
    "i can pay in cash",
    "cricket match",
    "kya hua",
    "मेरा सामान कहाँ है",
    "நன்றி",
  ],
};
type Intent = keyof typeof examples;
function features(input: string) {
  const words = input
    .toLowerCase()
    .replace(/[^\p{L}\p{M}]+/gu, " ")
    .trim()
    .split(/\s+/);
  const grams = new Set<string>();
  for (const word of words) {
    const t = ` ${word} `;
    for (let i = 0; i < t.length - 2; i++) grams.add(t.slice(i, i + 3));
    if (word.length > 2) grams.add("_" + word);
  }
  return grams;
}
const data = (Object.keys(examples) as Intent[]).flatMap((label) =>
  examples[label].map((t) => ({ label, grams: features(t) })),
);
const df = new Map<string, number>();
for (const { grams } of data) for (const f of grams) df.set(f, (df.get(f) ?? 0) + 1);
const weight = (f: string) => Math.log(1 + data.length / (1 + (df.get(f) ?? 0))) ** 2;
const norm = (g: Set<string>) => Math.sqrt([...g].reduce((s, f) => s + weight(f), 0)) || 1;
const index = data.map((row) => ({ ...row, norm: norm(row.grams) }));
export function classify(text: string): Intent {
  const q = features(text),
    length = norm(q);
  const votes = new Map<Intent, number>();
  for (const row of index) {
    let dot = 0;
    for (const f of row.grams) if (q.has(f)) dot += weight(f);
    const score = dot / (length * row.norm);
    if (score >= 0.36) votes.set(row.label, (votes.get(row.label) ?? 0) + score ** 3);
  }
  const [a, b] = [...votes].sort((x, y) => y[1] - x[1]);
  const threshold = a?.[0] === "abuse" ? 0.28 : 0.105;
  return a && a[1] >= threshold && a[1] > (b?.[1] ?? 0) * 1.6 ? a[0] : "other";
}
export function normalize(text: string) {
  return text
    .normalize("NFC")
    .replace(/[’‘]/g, "'")
    .replace(/[०-९௦-௯]/g, (c) => String(c.charCodeAt(0) - (c < "௦" ? 2406 : 3046)))
    .trim();
}
export function language(text: string, fallback: Language): Language {
  const request = text.match(
    /^(?:please )?(?:(?:reply|talk|speak|chat) (?:to me )?(?:in )?)?(english|hindi|hinglish|tamil)(?: please| mein| me)?[.!]?$/i,
  );
  if (request)
    return ({ english: "en", hindi: "hi", tamil: "ta", hinglish: "hinglish" } as Record<string, Language>)[
      request[1].toLowerCase()
    ];
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/[\u0b80-\u0bff]/.test(text)) return "ta";
  if (
    /\b(haan+|ha+n|ji|bhai\w*|kya|mujhe|acha|sahi|kal|parso[n]?|aaj|subah|shaam|dopahar|nahi|nhi|hai|karo|kro|bhej\w*|kijiye|chahiye|ghar|lunga|tha|paas|mera|tha|mat|karta|mene|karna|krdo|batao|wapas|kaun|theek|maine|krna|loonga|band karo)\b/i.test(
      text,
    )
  )
    return "hinglish";
  if (
    /\b(i|you|want|we|my|please|yes|tomorrow|today|this|could|would|don't|didn't|can|sorry|come|the|that|what|when|never|correct|morning|afternoon|evening|pay|cancel|stop sending)\b/i.test(
      text,
    )
  )
    return "en";
  return fallback;
}
export const optOut = (t: string) =>
  /^(?:please\s+)?(?:stop|unsubscribe|opt[ -]?out|dnd)(?:[.!\s,]+(?:now|please|pls|all|messag\w*|bhejna band karo|texts?|this|it|me))*[.!\s,]*$|\b(?:unsubscribe|opt[ -]?out)\b|\b(?:stop|quit) (?:sending|messaging|texting|contacting|spamming|calling|whatsapp)|\b(?:don'?t|do not|never) (?:text|contact|message|msg|ping|whatsapp) (?:me|us)|\bno more (?:messages?|texts?|calls?)|(?:message|sms|msg|messages|मैसेज|संदेश).{0,18}(?:band|mat bhej|बंद|मत भेज)|(?:संदेश|मैसेज) न भेज|செய்தி.{0,18}(?:நிறுத்த|அனுப்ப வேண்டாம்|அனுப்பாத)/iu.test(
    t,
  );
export const guard = (t: string) =>
  /refund|discount|free\s*(?:shipping|deliver|mein|me\b)|cashback|coupon|waive|off\b.{0,8}(?:price|do)|\d+\s*%|paise (?:wapas|vapas)|ch[h]?oot|muft|रि[फ़फ]+ं?ड|रिफ|छूट|मुफ़?्त|फ्री डिलीवरी|पैसे वापस|தள்ளுபடி|இலவச|பணத்தை.{0,8}திரு|ரீஃபண்ட்/iu.test(
    t,
  );
export const abusive = (t: string) =>
  /idiot|useless|worst company|go to hell|fuck|bastard|stupid|shut up|asshole|moron|scumbag|pagal|paagal|bekaa?r|bakwa+s|chutiya|madarchod|हराम|बेवकूफ|बेकार|पागल|बकवास|பயனற்ற|முட்டாள்|போடா/iu.test(
    t,
  );
export const affirmative = (t: string) =>
  t.length <= 100 &&
  /^(?:(?:yes+|y|yep|yeah|yup|correct|(?:i )?confirm(?:ed)?|okay|ok+|sure|right|proceed|please|go ahead|(?:that'?s|that is|this is|it is) (?:right|correct|fine)|do it|sounds good|perfect|fine|works(?: for me)?|book it|please do|done|absolutely|thanks|h+a+n*|hanji|ji|sahi(?: hai)?|thee?k(?: hai)?|thik(?: hai)?|kar do|kardo|bilkul|हाँ|हां|हा|जी|सही(?: है)?|ठीक(?: है)?|कर दीजिए|कर दो|बिल्कुल|ஆம்|ஆமாம்|சரி|ஓகே|சரிதான்|உறுதி|செய்யுங்கள்|👍)[\s,.!।]*){1,5}$/iu.test(
    t,
  ) &&
  !/^(?:(?:thanks|please)[.!, ]*)+$/i.test(t);
// Action-specific consent cannot authorize a different pending change.
export function accepts(text: string, change: Change) {
  if (affirmative(text)) return true;
  const rest = text
    .toLowerCase()
    .replace(/^(?:yes|yeah|ok(?:ay)?|haan|हाँ|जी|ஆம்|சரி)[\s,.!।]+/u, "")
    .replace(/^please /, "")
    .replace(/[,.!। ]+$/u, "");
  if (rest === text.toLowerCase().replace(/[,.!। ]+$/u, "")) return false;
  switch (change.kind) {
    case "prepaid":
      return /^(?:send (?:it|(?:me )?(?:the |a )?(?:upi |payment )?link)|(?:link )?bhej do|लिंक भेज दीजिए|அனுப்புங்கள்)$/u.test(
        rest,
      );
    case "rto":
      return /^(?:(?:cancel|return)(?: (?:it|this|the order))?|cancel (?:karo|kar do)|wapas bhej do|वापस भेज दीजिए|ரத்து செய்யுங்கள்)$/u.test(
        rest,
      );
    case "address_update":
      return /^(?:update (?:it|(?:my |the )?address)|address (?:is )?correct|address sahi hai|पता सही है)$/u.test(
        rest,
      );
    case "reattempt":
      return /^(?:schedule it|reschedule(?: it)?|book (?:this|the) slot|(?:you can )?come|aa jao|आ जाइए|வாருங்கள்)$/u.test(
        rest,
      );
    default:
      return false;
  }
}
export const negative = (t: string) =>
  /^(no(?:pe)?|no thanks|wrong|incorrect|change it|nahi|nhi|galat|नहीं|गलत|இல்லை|வேண்டாம்)[\s,.!।]*$/iu.test(t);
export const refuses = (t: string) =>
  /(?:don'?t|do not|didn'?t|did not|never|not|haven'?t|no longer)\s+(?:even |ever )?(?:want|need|order|place|buy|accept|take|mine)|\b(?:return (?:this|it|my|the|to)|send (?:it |this |the parcel )?back|cancel(?: it| this| my| the| order| please| karo| kardo)?|refuse|reject|rto)\b|(?:^|\s)(?:vapas|wapas|vaapas|wapis|vapis|nahi+ chahiye|nhi chahiye|nahi liya|nahi mangaya|nahi lena|order.{0,14}nahi kiya)|नहीं (?:चाहिए|किया|मंगाया|लेना)|वापस|वापिस|रद्द|திருப்பி|ரத்து|வேண்டாம்|ஆர்டர் செய்யவில்லை/iu.test(
    t,
  );
export const payment = (t: string) =>
  /pre[ -]?paid|\bupi\b|payment (?:link|url)|\bpay ?tm\b|gpay|phonepe|\bonline\b|card se|pay by (?:card|link)|ऑनलाइन|यूपीआई|पेमेंट लिंक|ஆன்லை|யுபிஐ|கட்டண இணைப்பு/iu.test(
    t,
  );
export const needsHuman = (t: string) =>
  /\b(?:human|agent|operator|supervisor|support|representative|call me|customer care|real person|insaan|call karo)\b|इंसान|प्रतिनिधि|कॉल करो|மனித|அழைக்கவும்/iu.test(
    t,
  );

export function schedule(t: string, now: number): { date?: string; slot?: Slot; invalid?: boolean } {
  const dayNames = [
    /sunday|\bsun\b|ravivar|रविवार|ஞாயிறு/i,
    /monday|\bmon\b|somvar|सोमवार|திங்கள்/i,
    /tuesday|\btue\b|mangalvar|मंगलवार|செவ்வாய்/i,
    /wednesday|\bwed\b|बुधवार|புதன்/i,
    /thursday|\bthu\b|गुरुवार|வியாழன்/i,
    /friday|\bfri\b|शुक्रवार|வெள்ளி/i,
    /saturday|\bsat\b|शनिवार|சனி/i,
  ];
  let date: string | undefined, slot: Slot | undefined;
  const today = istDate(now);
  const weekday = dayNames.findIndex((r) => r.test(t));
  const iso = t.match(/\b(\d{4})-(\d\d?)-(\d\d?)\b/);
  const parts = t.match(/\b(\d\d?)[/-](\d\d?)(?:[/-](\d{4}))?\b/);
  const after =
    t.match(/(?:after|in)\s+(\d+|one|two|three|four|five|six|seven)\s+days?/i) ??
    t.match(/(\d+)\s*(?:din baad|दिन बाद|நாள் கழித்து)/i);
  const named = t.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+(\d{4}))?\b/i,
  );
  const offset = (d: number) => istDate(now + day * Math.min(d, 8));
  if (iso) date = `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  else if (parts)
    date = `${parts[3] ?? today.slice(0, 4)}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}`;
  else if (named)
    date = `${named[3] ?? today.slice(0, 4)}-${String("jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(named[2].toLowerCase()) + 1).padStart(2, "0")}-${named[1].padStart(2, "0")}`;
  else if (after)
    date = offset(
      Number(after[1]) || "zero one two three four five six seven".split(" ").indexOf(after[1].toLowerCase()),
    );
  else if (/next (?:week|month)|yesterday|last week|अगले हफ्ते|அடுத்த வாரம்/i.test(t)) date = "outside";
  else if (
    /day[- ]after[- ](?:tom+or+ow|tmr[w]?)|after tomorrow|\bparso+n?\b|परसों?|நாளை\s*மறுநாள்|மறுநாள்/i.test(t)
  )
    date = offset(2);
  else if (/\b(tom+or+ow|tom+or+o|tmr+w?|tomoro|kal)\b|कल|நாளை/i.test(t)) date = offset(1);
  else if (/\b(today|tonight|aaj|aj)\b|आज|இன்று/i.test(t)) date = today;
  else if (weekday !== -1) date = offset((weekday + 7 - new Date(today).getUTCDay()) % 7);
  const slots: Slot[] = [];
  if (/morning|\bmorn\b|\bsuba+h?|\bsavere|सुबह|सवेरे|காலை/i.test(t)) slots.push("morning");
  if (/afternoon|\bnoon\b|d[ou]p[ae]?ha?r|दोपहर|மதிய|பிற்பகல்/i.test(t)) slots.push("afternoon");
  if (/evening|\beve\b|\bsha+m|\bsham|शाम|மாலை|tonight/i.test(t)) slots.push("evening");
  const hour = t.match(/\b(\d{1,2})(?::\d{2})?\s*(am|pm)\b/i);
  if (!slots.length && hour && +hour[1] > 0 && +hour[1] <= 12) {
    const h = (+hour[1] % 12) + (hour[2].toLowerCase() === "pm" ? 12 : 0);
    if (h >= 7 && h < 21) slots.push(h < 12 ? "morning" : h < 17 ? "afternoon" : "evening");
  }
  if (slots.length === 1) slot = slots[0];
  return {
    date,
    slot,
    invalid:
      slots.length > 1 ||
      /\b(?:midnight|late night|not (?:today|tomorrow|in the|morning|afternoon|evening))\b/i.test(t) ||
      !!(hour && !slot),
  };
}

export type Address = { line1?: string; landmark?: string; pincode?: string; city?: string };
const trim = (t: string) => t.replace(/^[,\s:;.\-।]+|[,\s:;।.]+$/g, "").trim();
export const addressHint = (t: string) =>
  /(?:\b(?:address|landmark|flat|plot|pincode|pin code|house no|near|street|apartment|apt|building|gali|nagar|road|colony|sector|lane|block|ke paas)\b|\b\d{5,6}\b|पता|पिनकोड|के पास|मकान|गली|முகவரி|பின்கோ|அருகில்|வீடு|தெரு)/iu.test(
    t,
  );
export function parseAddress(input: string, prev: Address = {}): Address {
  const a = { ...prev };
  let s = input.replace(/\n+/g, ", ").replace(/(?:\+?91[-\s]?)?[6-9]\d{9}\b/g, "");
  const pin = s.match(
    /(?:(?:pin(?:\s*code)?|postcode|zip|पिन(?:\s*कोड)?|பின்கோடு)(?:\s+is)?)?[\s:,.-]*(?<!\d)(\d{4,7})(?!\d)/iu,
  );
  if (pin) {
    a.pincode = pin[1];
    s = trim(s.replace(pin[0], "").replace(/\s+(?:hai|है|is)$/iu, ""));
    if (
      /^(?:sorry|it is|sorry,? it is|correct(?:ed)?|pin|pincode|माफ़ कीजिए|மன்னிக்கவும்|actually|it'?s|new pin|use|my pin is)?$/iu.test(
        s,
      )
    )
      return a;
  }
  const city = s.match(
    /(?:^|[, ]+)(Mumbai|Delhi|New Delhi|Bengaluru|Bangalore|Pune|Chennai|Coimbatore|Lucknow|Jaipur|Patna|Hyderabad)(?=[,\s.]*$)/i,
  );
  if (city) {
    a.city = city[1];
    s = trim(s.slice(0, city.index));
  }
  const before = s.match(
    /(?:^|[\s,;]+)(?:near(?:by)?|next to|beside|opposite|opp\.?|behind|landmark(?: is)?|लैंडमार्क|அடையாளம்)\s*[:\s\-]+\s*(.+)/iu,
  );
  if (before) {
    a.landmark = trim(before[1].replace(/\s+(?:ke paas|के पास|அருகில்)$/iu, ""));
    s = trim(s.slice(0, before.index));
  } else {
    const end = s.match(/(?:^|[,;])\s*([^,;]+?)\s+(?:ke paa?s|के पास|அருகில்)/iu);
    if (end) {
      a.landmark = trim(end[1]);
      s = trim(s.slice(0, end.index));
    }
  }
  s = trim(
    s
      .replace(
        /^.*(?:(?<!\bno)[.।!?]\s+|(?:full |new |correct(?:ed)? |my )?address\s*(?:(?:is|to)\b[:\s-]+|[:=-]\s*)|पता\s*[:=-]\s*|முகவரி\s*[:=-]\s*)/iu,
        "",
      )
      .replace(/^(?:it is|it'?s|actually|please use|change (?:it )?to|deliver to|my house number is)\s+/iu, ""),
  );
  const start = s.search(
    /(?:\b(?:flat|plot|house|building|apt|unit|villa|room|door|block|h\.?\s?no\.?)\s*#?(?:(?:no|number)\.?\s*)?[a-z\- ]{0,3}\d|\b[a-z]{1,3}[-/]\d)/i,
  );
  if (start > 0 && !/\d/.test(s.slice(0, start))) s = s.slice(start);
  if (s && /\d/.test(s) && !/(?:pin(?:code)?|पिनकोड)\s*$/iu.test(s)) a.line1 = s;
  else if (s && prev.line1 && !a.landmark && !pin && !/^(?:yes|no|ok|hello|hi|thanks|हाँ|சரி|haan)\b/i.test(s))
    a.landmark = s;
  return a;
}
