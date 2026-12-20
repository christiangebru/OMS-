import core from "./am/core";
import pages from "./am/pages";
import more from "./am/more";
import rest from "./am/rest";
import server from "./am/server";

/**
 * Amharic for the whole app. Screens are written in English; i18n-jsx/ looks
 * each phrase up here as it is drawn (the wording lives in ./am/). Anything
 * missing stays in English.
 */
const AM: Record<string, string> = {
  "Overview": "አጠቃላይ እይታ",
  "Orders": "ትዕዛዞች",
  "Customers": "ደንበኞች",
  "Floor": "የሥራ ቦታ",
  "Scanner": "ስካነር",
  "Off-site": "ከሱቅ ውጭ",
  "Staff": "ሠራተኞች",
  "Log out": "ውጣ",
  "Received": "ተቀብለናል",
  "Sewing & cutting": "ቅድ እና ስፌት",
  "Design": "ዲዛይን",
  "Embroidery": "ጥልፍ",
  "Final sewing": "የመጨረሻ ስፌት",
  "Finishing": "ማጠናቀቂያ",
  "Fringe twisting (kuchet)": "ቁጭት",
  "Showroom": "ማሳያ ክፍል",
  "Packing": "ማሸግ",
  "Pickup / delivery": "ርክክብ",
  "Emb. dress": "ጥልፍ ቀሚስ",
  "Plain dress": "ሜዳ ቀሚስ",
  "Emb. netela": "ጥልፍ ነጠላ",
  "Tilet netela": "ጥለት ነጠላ",
  "Emb. tilet netela": "ጥልፍ ጥለት ነጠላ",
  "shirt": "ሸሚዝ",
  "Shirt": "ሸሚዝ",
  "pants": "ሱሪ",
  "Pants": "ሱሪ",
  "trouser": "ሱሪ",
  "Trouser": "ሱሪ",
  "belt": "ቀበቶ",
  "Belt": "ቀበቶ",
  "netela": "ነጠላ",
  "Netela": "ነጠላ",
  "dress": "ቀሚስ",
  "Dress": "ቀሚስ",
  "{n}d overdue": "{n} ቀን አልፎታል",
  "Due today": "ዛሬ ይደርሳል",
  "{n}d left": "{n} ቀን ቀርቷል",
  "Delivered": "ተረክቧል",
  "Not arrived": "አልደረሰም",
  "In storage": "መጋዘን",
  "Waiting for the next step": "ቀጣይ ሥራ የሚጠብቅ",
  "Finished": "ተጠናቋል",
  "Type a code: 1001-1": "ኮድ ይጻፉ፦ 1001-1",
  "Find": "ፈልግ",
  "Scan a label to see what to do with it.": "ምን እንደሚደረግ ለማየት መለያውን ስካን ያድርጉ።",
  "Ready-made": "ተዘጋጅቶ የሚሸጥ",
  "Now:": "አሁን፦",
  "Change": "ቀይር",
  "Choose…": "ይምረጡ…",
  "{step} worker": "የ{step} ሠራተኛ",
  "Working…": "በመሥራት ላይ…",
  "Scan it out to the manager instead": "ለኃላፊው ይመልሱ",
  "Or give it straight to {step}": "ወይም በቀጥታ ወደ {step} ይላኩ",
  "{name} starts this one now": "{name} ይህን አሁን ይጀምር",
  "Details": "ዝርዝር",
  "Hide details": "ዝርዝሩን ደብቅ",
  "Print label": "መለያ አትም",
  "Garment page": "የልብሱ ገጽ",
  "Came back?": "ተመልሷል?",
  "Finished at {step}?": "{step} አልቋል?",
  "Scan it out — back with the manager": "ስካን አድርገው ለኃላፊው ይመልሱ",
  "Then it shows on the Floor under “With the manager”. Next: {to}.": "ቀጣዩ፦ {to}።",
  "First scan": "የመጀመሪያ ስካን",
  "It arrived at the manager": "ለኃላፊው ደርሷል",
  "Back to the manager — waits for the other parts": "ወደ ኃላፊው ይመለሳል፤ ሌሎቹን ክፍሎች ይጠብቃል",
  "Next: {to}": "ቀጣይ፦ {to}",
  "For {steps}": "ለ{steps}",
  "Nothing to do": "ምንም የሚሠራ የለም",
  "Next step": "ቀጣይ ሥራ",
  "Complete": "ተጠናቋል",
  "Finished — scan the order label to pack it": "አልቋል፤ ለማሸግ የትዕዛዙን መለያ ስካን ያድርጉ",
  "Finished — scan the order label to send it to the shop": "አልቋል፤ ወደ ሱቅ ለመላክ የትዕዛዙን መለያ ስካን ያድርጉ",
  "Done → back to the manager": "ጨርሻለሁ → ለኃላፊው",
  "Back → to the manager": "ተመልሷል → ለኃላፊው",
  "Received at the shop": "ሱቅ ደርሷል",
  "Send off-site →": "ወደ ውጭ ላክ →",
  "Done → {to}": "ጨርሻለሁ → {to}",
  "Back → {to}": "ተመልሷል → {to}",
  "Give to {to}": "ለ{to} ስጥ",
  "Back → with the manager": "ተመልሷል → ከኃላፊው ጋር",
  "Scan out — {step} done": "አውጣ፦ {step} አልቋል",
  "Received — put it in storage": "ተቀብለናል፤ መጋዘን ያስገቡ",
  "Now at {step}": "አሁን {step} ላይ ነው",
  "With the manager": "ከኃላፊው ጋር",
  "Not arrived yet": "ገና አልደረሰም",
  "{name} working on it": "{name} እየሠራው ነው",
  "Needs alteration": "ማስተካከያ ይፈልጋል",
  "Waiting for material": "ዕቃ እየጠበቀ",
  "Waiting for": "የሚጠብቀው፦",
  "It arrived": "ደርሷል",
  "Redo which step?": "የትኛው ሥራ ይደገም?",
  "Who will do it?": "ማን ይሥራው?",
  "What needs changing?": "ምን ይስተካከል?",
  "Send back": "መልሰህ ላክ",
  "Waiting for what?": "ምን እየጠበቀ ነው?",
  "Save": "አስቀምጥ",
  "Scan": "ስካን",
  "Where every garment is. Tap one to see its whole order.": "እያንዳንዱ ልብስ የት እንዳለ። ትዕዛዙን ለማየት ይንኩ።",
  "By place": "በቦታ",
  "By worker": "በሠራተኛ",
  "{n} late": "{n} የዘገየ",
  "Showing late only · show all": "የዘገዩት ብቻ · ሁሉንም አሳይ",
  "Empty": "ባዶ",
  "Nothing in production": "በሥራ ላይ ምንም የለም",
  "Just received — nothing done yet.": "አሁን የደረሰ፤ ገና አልተሠራም።",
  "Working on": "እየሠራ ያለው",
  "Nothing right now": "አሁን ምንም የለም",
  "Working": "ሥራ ላይ",
  "Free": "ነፃ",
  "{step} done": "{step} አልቋል",
  "Show the whole order ({n})": "ሙሉ ትዕዛዙን አሳይ ({n})",
  "✕ Stop showing the order": "✕ ማሳየቱን አቁም",
  "Scanned out of a step, with the manager, waiting for its next station.": "ከአንድ ሥራ ወጥቶ ከኃላፊው ጋር ቀጣዩን ይጠብቃል።",
  "Owed": "ያልተከፈለ",
  "Assign": "ሥራ መስጫ",
  "Labels": "መለያዎች",
  "Payroll": "ደመወዝ",
  "Pricing": "ዋጋ",
  "Logins": "መግቢያዎች",
  "Production": "ምርት",
  "People": "ሰዎች",
  "Home": "መነሻ",
  "More": "ተጨማሪ",
  "Reports": "ሪፖርቶች",
  "Settings": "ቅንብሮች"
};

export const lang: "en" | "am" = typeof localStorage !== "undefined" && localStorage.getItem("loomLang") === "am" ? "am" : "en";

export function t(text: string, vars?: Record<string, string | number | undefined>) {
  let out = lang === "am" ? AM[text] ?? text : text;
  for (const [k, v] of Object.entries(vars || {})) out = out.replace(`{${k}}`, String(v ?? ""));
  return out;
}

/** Reload so every screen picks the new language up. */
export function toggleLang() {
  localStorage.setItem("loomLang", lang === "am" ? "en" : "am");
  window.location.reload();
}

/** Month and day names follow the language; the calendar stays the one on the orders. */
export const dateLocale = lang === "am" ? "am-ET-u-ca-gregory-nu-latn" : undefined;

const exact = new Map<string, string>(Object.entries(AM));
const patterns: Array<{ en: string; joined: boolean; re: RegExp; order: number[]; out: string; weight: number }> = [];
for (const line of [core, pages, more, rest, server].join("\n").split("\n")) {
  const at = line.indexOf(" => ");
  if (at < 0) continue;
  // The joining dot is handled by itself, so wordings are kept without it.
  const en = line.slice(0, at).trim().replace(/^· /, "");
  const am = line.slice(at + 4).trim().replace(/^· /, "");
  const parts = en.split(/\{(\d)\}/);
  if (parts.length === 1) {
    exact.set(en, am);
    continue;
  }
  const source = parts.map((p, i) => (i % 2 ? "(.*?)" : p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("");
  patterns.push({
    en,
    joined: /[·—]/.test(en),
    re: new RegExp(`^${source}$`),
    order: parts.filter((_, i) => i % 2).map(Number),
    out: am,
    weight: parts.filter((_, i) => !(i % 2)).join("").length
  });
}
// The most specific wording wins.
patterns.sort((a, b) => b.weight - a.weight);

const seen = new Map<string, string>();

/** Short wordings that would swallow ordinary sentences: only for numbers. */
const NUMBERS_ONLY = new Set(["{0} to {1}", "to {0} {1}", "of {0}", "{0} ETB"]);

function fill(p: (typeof patterns)[number], text: string, depth: number) {
  const m = p.re.exec(text);
  if (!m) return undefined;
  if (NUMBERS_ONLY.has(p.en) && !m.slice(1).every((v) => /\d/.test(v))) return undefined;
  const values: string[] = [];
  p.order.forEach((n, i) => {
    const got = m[i + 1];
    const bare = got.trim();
    const said = bare && depth < 4 ? find(bare, depth + 1) : undefined;
    values[n] = said === undefined ? got : got.replace(bare, () => said);
  });
  return p.out.replace(/\{(\d)\}/g, (_, n) => values[Number(n)] ?? "");
}

/** Sentences joined on screen by " · " or " — " are translated one by one. */
function pieces(text: string, depth: number) {
  if (depth >= 4) return undefined;
  for (const mark of [" · ", " — "]) {
    if (!text.includes(mark)) continue;
    const bits = text.split(mark);
    const out = bits.map((b) => find(b.trim(), depth + 1) ?? b);
    if (out.some((b, i) => b !== bits[i])) return out.join(mark);
  }
  return undefined;
}

function find(text: string, depth: number): string | undefined {
  const known = exact.get(text);
  if (known !== undefined) return known;
  // Wordings that contain the joining dot themselves come first, then the pieces.
  for (const p of patterns) {
    if (!p.joined) continue;
    const out = fill(p, text, depth);
    if (out !== undefined) return out;
  }
  const split = pieces(text, depth);
  if (split !== undefined) return split;
  const lead = /^([·✓✕←→+] )(.+)$/.exec(text);
  if (lead) {
    const tail = find(lead[2], depth + 1);
    if (tail !== undefined) return lead[1] + tail;
  }
  for (const p of patterns) {
    const out = fill(p, text, depth);
    if (out !== undefined) return out;
  }
  // "rush", "final sewing", "TAILOR": the same word in another case.
  const cased = text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
  return cased === text ? undefined : exact.get(cased);
}

/** Translate a phrase as it appears on screen. Returns it unchanged in English. */
export function tr(text: string): string {
  if (lang !== "am" || !/[A-Za-z]{2}/.test(text)) return text;
  const cached = seen.get(text);
  if (cached !== undefined) return cached;
  const key = text.replace(/\s+/g, " ").trim();
  const found = find(key, 0);
  const out = found === undefined ? text : `${/^\s/.test(text) ? " " : ""}${found}${/\s$/.test(text) ? " " : ""}`;
  if (seen.size > 3000) seen.clear();
  seen.set(text, out);
  return out;
}

if (lang === "am" && typeof window !== "undefined") {
  document.documentElement.lang = "am";
  const ask = window.confirm.bind(window);
  const tell = window.alert.bind(window);
  window.confirm = (message?: string) => ask(tr(String(message ?? "")));
  window.alert = (message?: string) => tell(tr(String(message ?? "")));
}
