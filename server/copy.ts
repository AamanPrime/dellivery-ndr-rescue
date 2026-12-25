import type { Change, Language, Ndr, Policy, Slot } from "../shared/types.ts";

// Only approved copy reaches the channel. The classifier never generates text.
const copy = {
  CUSTOMER_NOT_REACHABLE: [
    "We couldn’t reach you for your {brand} delivery. What day and time would work for another attempt?",
    "आपके {brand} ऑर्डर की डिलीवरी के समय आपसे संपर्क नहीं हो पाया। किस दिन और किस समय दोबारा आएँ?",
    "Aapki {brand} delivery ke liye contact nahi ho paya. Dobara kis din aur kis time aayein?",
    "உங்கள் {brand} பார்சலை வழங்கும்போது உங்களைத் தொடர்பு கொள்ள முடியவில்லை. மீண்டும் எந்த நாள், எந்த நேரத்தில் வரலாம்?",
  ],
  FUTURE_DELIVERY_REQUESTED: [
    "You asked us to bring your {brand} order later. Which day and time suit you?",
    "आपने {brand} का ऑर्डर बाद में माँगा था। किस दिन और किस समय आएँ?",
    "Aapne {brand} ka order baad mein maanga tha. Kis din aur kis time aayein?",
    "உங்கள் {brand} ஆர்டரைப் பிறகு வழங்கச் சொன்னீர்கள். எந்த நாள், எந்த நேரத்தில் வரலாம்?",
  ],
  ADDRESS_ISSUE: [
    "We couldn’t locate your {brand} delivery address. Please send your house or flat number, street, nearby landmark and 6-digit PIN code.",
    "आपके {brand} ऑर्डर का पता नहीं मिल पाया। कृपया मकान या फ़्लैट नंबर, गली, पास की निशानी और 6 अंकों का पिनकोड भेजें।",
    "Aapki {brand} delivery ka address nahi mila. House ya flat number, street, paas ka landmark aur 6-digit pincode bhej dein.",
    "உங்கள் {brand} பார்சலுக்கான முகவரியைக் கண்டுபிடிக்க முடியவில்லை. வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்க பின்கோடை அனுப்புங்கள்.",
  ],
  COD_NOT_READY: [
    "We couldn’t collect cash for your {brand} order. Would you like an online payment link or another delivery slot?",
    "आपके {brand} ऑर्डर का नकद भुगतान नहीं हो पाया। ऑनलाइन भुगतान का लिंक चाहिए या दोबारा डिलीवरी का समय चुनेंगे?",
    "Aapke {brand} order ki cash payment nahi ho paayi. Online payment link chahiye ya doosre time par delivery karein?",
    "உங்கள் {brand} ஆர்டருக்குப் பணம் பெற முடியவில்லை. ஆன்லைனில் செலுத்த இணைப்பு வேண்டுமா, அல்லது வேறு நேரத்தில் வரலாமா?",
  ],
  CUSTOMER_REFUSED: [
    "Our courier marked your {brand} order as refused. Do you still want the delivery, or should we return it to the sender?",
    "कूरियर के अनुसार आपने {brand} का ऑर्डर लेने से मना किया था। क्या आपको अभी भी ऑर्डर चाहिए या हम इसे वापस भेजें?",
    "Courier ne aapka {brand} order refused mark kiya hai. Aapko abhi bhi delivery chahiye ya wapas bhej dein?",
    "உங்கள் {brand} ஆர்டர் மறுக்கப்பட்டதாகப் பதிவாகியுள்ளது. இன்னும் பார்சல் வேண்டுமா அல்லது திருப்பி அனுப்பலாமா?",
  ],
  greeting: [
    "Hi! This is Dellivery.",
    "नमस्ते! हम Dellivery से हैं।",
    "Namaste! Hum Dellivery se hain.",
    "வணக்கம்! இது Dellivery.",
  ],
  formal: [
    "Greetings from Dellivery.",
    "Dellivery की ओर से नमस्कार।",
    "Dellivery ki taraf se namaskar.",
    "Dellivery சார்பாக வணக்கம்.",
  ],
  stopHint: [
    "Reply STOP to opt out.",
    "संदेश बंद करने के लिए STOP लिखें।",
    "Messages band karne ke liye STOP likhein.",
    "செய்திகளை நிறுத்த STOP என அனுப்புங்கள்.",
  ],
  stopped: [
    "You’ve opted out. We won’t send you any more messages.",
    "संदेश बंद कर दिए गए हैं। अब हम आपको और संदेश नहीं भेजेंगे।",
    "Messages band kar diye hain. Ab hum aapko aur message nahi bhejenge.",
    "செய்திகள் நிறுத்தப்பட்டன. இனி உங்களுக்குச் செய்திகள் அனுப்ப மாட்டோம்.",
  ],
  reminder: [
    "A quick reminder about your delivery. Reply here if you’d like help.",
    "आपकी डिलीवरी के बारे में एक अनुस्मारक। मदद के लिए यहाँ जवाब दें।",
    "Aapki delivery ka reminder hai. Help chahiye toh yahin reply karein.",
    "உங்கள் பார்சல் குறித்த நினைவூட்டல். உதவி தேவைப்பட்டால் இங்கே பதிலளிக்கவும்.",
  ],
  abuse: [
    "I’m sorry this has been frustrating. I’ll close this chat now. You can contact Dellivery support if you need help.",
    "परेशानी के लिए माफ़ कीजिए। हम यह चैट बंद कर रहे हैं। मदद के लिए Dellivery सहायता टीम से संपर्क करें।",
    "Pareshani ke liye sorry. Chat yahin band kar rahe hain. Help ke liye Dellivery support se contact karein.",
    "சிரமத்திற்கு மன்னிக்கவும். இந்த உரையாடலை இத்துடன் முடிக்கிறோம். உதவிக்கு Dellivery ஆதரவுக் குழுவைத் தொடர்பு கொள்ளலாம்.",
  ],
  guard: [
    "I can’t promise refunds, discounts or free delivery. I can help with this delivery.",
    "मैं रिफ़ंड, छूट या मुफ़्त डिलीवरी का वादा नहीं कर सकता। मैं डिलीवरी में मदद कर सकता हूँ।",
    "Refund, discount ya free delivery ka promise nahi kar sakte. Delivery mein help kar sakte hain.",
    "பணம் திரும்பக் கிடைக்கும் என்றோ, தள்ளுபடி அல்லது இலவச டெலிவரி என்றோ உறுதி அளிக்க முடியாது. உங்கள் பார்சலுக்கு உதவ முடியும்.",
  ],
  redirect: [
    "I can only help with this delivery.",
    "मैं सिर्फ़ इस डिलीवरी में मदद कर सकता हूँ।",
    "Main sirf is delivery mein help kar sakta hoon.",
    "இந்தப் பார்சல் தொடர்பாக மட்டுமே என்னால் உதவ முடியும்.",
  ],
  handoff: [
    "I’ve sent this to our delivery team for review. They can help here in this chat.",
    "मैंने यह मामला डिलीवरी टीम को भेज दिया है। टीम इस चैट पर आपकी मदद कर सकती है।",
    "Maine delivery team ko bata diya hai. Team isi chat par help kar sakti hai.",
    "உங்கள் கோரிக்கையை டெலிவரி குழுவிற்கு அனுப்பியுள்ளேன். அவர்கள் இந்த உரையாடலில் உதவலாம்.",
  ],
  invalid: [
    "Please choose a date from today through the next 3 days, excluding Sundays:",
    "आज से अगले 3 दिनों के बीच की तारीख चुनें, रविवार छोड़कर:",
    "Aaj se agle 3 din tak ki date chunein, Sunday ko chhod kar:",
    "இன்று முதல் அடுத்த 3 நாட்களுக்குள், ஞாயிறு தவிர ஒரு தேதியைத் தேர்வு செய்யுங்கள்:",
  ],
  askDay: ["Which day works for you?", "किस दिन आएँ?", "Kis din aayein?", "எந்த நாள் வரலாம்?"],
  askSlot: [
    "Which slot: morning, afternoon or evening?",
    "कौन सा समय: सुबह, दोपहर या शाम?",
    "Kaunsa time: subah, dopahar ya shaam?",
    "காலை, மதியம் அல்லது மாலை எது வசதி?",
  ],
  pin: [
    "Please send a valid 6-digit PIN code.",
    "कृपया 6 अंकों का सही पिनकोड भेजें।",
    "Sahi 6-digit pincode bhej dein.",
    "சரியான 6 இலக்க பின்கோடை அனுப்புங்கள்.",
  ],
  unserved: [
    "We don’t serve that PIN code. Please check it or send another delivery address.",
    "इस पिनकोड पर डिलीवरी उपलब्ध नहीं है। कृपया पिनकोड जाँचें या दूसरा पता भेजें।",
    "Is pincode par delivery available nahi hai. Pincode check karein ya doosra address bhejein.",
    "இந்த பின்கோடுக்கு சேவை இல்லை. சரிபார்க்கவும் அல்லது வேறு முகவரியை அனுப்பவும்.",
  ],
  house: [
    "Please send your house or flat number and street.",
    "कृपया मकान या फ़्लैट नंबर और गली भेजें।",
    "House ya flat number aur street bhej dein.",
    "வீட்டு எண் மற்றும் தெருவை அனுப்புங்கள்.",
  ],
  landmark: [
    "What’s a nearby landmark?",
    "पास की कोई निशानी बताइए।",
    "Paas ka landmark bata dein.",
    "அருகிலுள்ள அடையாளம் என்ன?",
  ],
  verify: [
    "Reply YES to confirm, or tell me what to change.",
    "पुष्टि के लिए हाँ लिखें या सुधार बताएँ।",
    "Confirm karne ke liye haan likhein, ya correction bata dein.",
    "உறுதிப்படுத்த ஆம் என அனுப்புங்கள் அல்லது மாற்றத்தைச் சொல்லுங்கள்.",
  ],
  reattempt: [
    "Reschedule delivery for",
    "दोबारा डिलीवरी का समय:",
    "Delivery dobara karein:",
    "மீண்டும் வழங்கும் நேரம்:",
  ],
  address_update: [
    "Update the delivery address to",
    "नया डिलीवरी पता:",
    "Naya delivery address:",
    "புதிய முகவரி:",
  ],
  prepaid: [
    "Switch from cash to prepaid and request a secure payment link from Dellivery?",
    "नकद की जगह ऑनलाइन भुगतान के लिए Dellivery से सुरक्षित लिंक मँगवाएँ?",
    "Cash ki jagah prepaid karein aur Dellivery se secure payment link mangwayein?",
    "பணத்திற்கு பதில் ஆன்லைனில் செலுத்த Dellivery பாதுகாப்பான இணைப்பை அனுப்பட்டுமா?",
  ],
  rto: [
    "Return this order to the sender and cancel further delivery?",
    "यह ऑर्डर वापस भेज दें और डिलीवरी रद्द कर दें?",
    "Order wapas bhej dein aur delivery cancel kar dein?",
    "இந்த ஆர்டரைத் திருப்பி அனுப்பி டெலிவரியை ரத்து செய்யலாமா?",
  ],
  scheduled: [
    "Confirmed. Your new delivery slot is",
    "पुष्टि हो गई। डिलीवरी का नया समय:",
    "Confirm ho gaya. Naya delivery slot:",
    "உறுதிசெய்யப்பட்டது. புதிய டெலிவரி நேரம்:",
  ],
  saved: [
    "Thanks! Your delivery address has been updated.",
    "धन्यवाद! डिलीवरी का पता बदल दिया गया है।",
    "Shukriya! Delivery address update ho gaya hai.",
    "நன்றி! உங்கள் முகவரி புதுப்பிக்கப்பட்டது.",
  ],
  payment: [
    "Dellivery has been asked to send you a secure payment link. Please don’t share your PIN or OTP here.",
    "Dellivery से भुगतान का सुरक्षित लिंक भेजने का अनुरोध किया गया है। यहाँ PIN या OTP न बताएँ।",
    "Dellivery se secure payment link bhejne ko kaha hai. Yahan PIN ya OTP share na karein.",
    "பாதுகாப்பான கட்டண இணைப்பை அனுப்ப Dellivery-யிடம் கோரியுள்ளோம். இங்கே PIN அல்லது OTP பகிர வேண்டாம்.",
  ],
  returned: [
    "Understood. Your return is confirmed. Thank you for letting us know.",
    "ठीक है। ऑर्डर वापस भेजने की पुष्टि हो गई है। बताने के लिए धन्यवाद।",
    "Theek hai. Return confirm ho gaya hai. Batane ke liye shukriya.",
    "சரி. ஆர்டரைத் திருப்பி அனுப்புவது உறுதியானது. தெரிவித்ததற்கு நன்றி.",
  ],
  pending: [
    "We’re still checking this with the delivery system. No need to confirm again.",
    "डिलीवरी सिस्टम से पुष्टि का इंतज़ार है। दोबारा जवाब की ज़रूरत नहीं है।",
    "Delivery system ka response baaki hai. Dobara confirm karne ki zaroorat nahi hai.",
    "டெலிவரி அமைப்பின் பதிலுக்காகக் காத்திருக்கிறோம். மீண்டும் உறுதிப்படுத்த வேண்டாம்.",
  ],
  askPayment: [
    "Would you like to pay online or keep cash on delivery? Please choose one.",
    "ऑनलाइन भुगतान करेंगे या डिलीवरी पर नकद देंगे? कृपया एक विकल्प चुनें।",
    "Online pay karna hai ya delivery par cash dena hai? Ek option bata dein.",
    "ஆன்லைனில் செலுத்த விரும்புகிறீர்களா அல்லது பார்சல் பெறும்போது பணம் செலுத்துவீர்களா? ஒன்றைத் தேர்ந்தெடுக்கவும்.",
  ],
  askReturn: [
    "Do you still want this delivery, or would you like to return it to the sender? Reply ‘deliver’ or ‘return it’.",
    "क्या डिलीवरी अभी भी चाहिए या ऑर्डर वापस भेजें? ‘डिलीवरी चाहिए’ या ‘वापस भेजें’ लिखें।",
    "Delivery abhi bhi chahiye ya order wapas bhej dein? ‘Delivery chahiye’ ya ‘wapas bhej do’ likhein.",
    "இன்னும் பார்சல் வேண்டுமா அல்லது திருப்பி அனுப்பலாமா? ‘பார்சல் வேண்டும்’ அல்லது ‘திருப்பி அனுப்புங்கள்’ எனப் பதிலளிக்கவும்.",
  ],
  morning: ["morning", "सुबह", "subah", "காலை"],
  afternoon: ["afternoon", "दोपहर", "dopahar", "மதியம்"],
  evening: ["evening", "शाम", "shaam", "மாலை"],
};
export type Phrase = keyof typeof copy;
export function say(lang: Language, phrase: Phrase, brand = "") {
  return copy[phrase][{ en: 0, hi: 1, hinglish: 2, ta: 3 }[lang]].replace("{brand}", brand);
}
export function opener(lang: Language, n: Ndr, policy: Policy) {
  const greeting =
    policy.tone === "Concise" ? "Dellivery:" : say(lang, policy.tone === "Formal" ? "formal" : "greeting");
  const restricted =
    (n.reason_code === "COD_NOT_READY" && !policy.actions.includes("prepaid")) ||
    (n.reason_code === "CUSTOMER_REFUSED" && !policy.actions.includes("rto")) ||
    (n.reason_code === "ADDRESS_ISSUE" && !policy.actions.includes("address_update")) ||
    (!policy.actions.includes("reattempt") && n.reason_code !== "ADDRESS_ISSUE");
  return {
    restricted,
    text: `${greeting} ${say(lang, restricted ? "handoff" : n.reason_code, n.brand)}\n\n${say(lang, "stopHint")}`,
  };
}
export function formatted(lang: Language, date: string, slot?: Slot) {
  const locale = lang === "hinglish" ? "en-IN" : lang + "-IN";
  const day = new Date(date).toLocaleDateString(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return slot ? `${day}, ${say(lang, slot)}` : day;
}
export function confirm(lang: Language, c: Change) {
  if (c.kind === "opt_out") return say(lang, "stopped");
  let text = say(lang, c.kind);
  if (c.kind === "reattempt") text += ` ${formatted(lang, c.date, c.slot)}?`;
  if (c.kind === "address_update") text += ` ${c.line1}, ${c.landmark}, ${c.city} – ${c.pincode}?`;
  return text + " " + say(lang, "verify");
}
export function success(lang: Language, c: Change) {
  if (c.kind === "reattempt") return `${say(lang, "scheduled")} ${formatted(lang, c.date, c.slot)}.`;
  return say(
    lang,
    ({ address_update: "saved", opt_out: "stopped", prepaid: "payment", rto: "returned" } as const)[c.kind],
  );
}
