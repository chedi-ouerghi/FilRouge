// Smart capture parser: pure, synchronous, no network. Runs on every keystroke (debounced by the caller).
import type { CategoryKey } from "@/lib/categories";
import { addDays, addMonths, formatDayMonth, formatLong, isoDate, maxDate, nextYearly, startOfDay } from "@/lib/dates";
import type { Effectiveness, HealthArea, KeyDate, NoteInputDraft, NoteMeta } from "@/lib/schemas";

export type ParsedFields = {
  reference?: string;
  purchaseDate?: string;
  warrantyMonths?: number;
  area?: HealthArea;
  effectiveness?: Effectiveness;
  since?: string;
  context?: string;
  person?: string;
  allergies?: string;
  sizes?: string;
  giftIdeas?: string;
  keyDate?: KeyDate;
};

export type ParseResult = {
  category: CategoryKey;
  confidence: number;
  title: string;
  dueAt?: string;
  remindAt?: string;
  /** Every field detected, whatever the category (so switching category keeps them). */
  fields: ParsedFields;
  tags: string[];
};

export type ParseOptions = { now?: Date; leadDays?: number; category?: CategoryKey };

// ── Category keywords (English + French), weighted ──────────────────────────
const KEYWORDS: Record<CategoryKey, Record<string, number>> = {
  THINGS: {
    warranty: 3, garantie: 3, guarantee: 2, contract: 3, contrat: 3, ref: 2, réf: 2, reference: 2, référence: 2,
    model: 2, modèle: 2, modele: 2, serial: 2, filter: 2, filtre: 2, insurance: 3, assurance: 3, subscription: 2,
    abonnement: 2, invoice: 2, facture: 2, receipt: 2, ticket: 1, bought: 2, purchased: 2, acheté: 2, achete: 2,
    boiler: 2, chaudière: 2, chaudiere: 2, dishwasher: 2, "lave-vaisselle": 2, fridge: 2, frigo: 2, washing: 1,
    car: 1, voiture: 1, tyre: 2, tire: 2, pneu: 2, router: 2, box: 1, membership: 2, renewed: 1, replaced: 1,
    cartridge: 2, cartouche: 2, battery: 1, batterie: 1, plumber: 1, plombier: 1, bill: 1, lease: 2, bail: 2,
    appliance: 2, électroménager: 2, laptop: 2, macbook: 2, phone: 1, vacuum: 2, aspirateur: 2, gym: 1, notice: 1,
    préavis: 2, serviced: 2, service: 1, repair: 2, réparation: 2, tap: 1, robinet: 1, fuse: 2,
  },
  HEALTH: {
    sleep: 3, sommeil: 3, slept: 2, dormir: 2, insomnia: 3, insomnie: 3, bed: 1, "allergy-free": 3, works: 1,
    worked: 1, avoid: 2, éviter: 2, supplement: 3, complément: 3, magnesium: 3, magnésium: 3, vitamin: 3,
    vitamine: 3, ibuprofen: 3, ibuprofène: 3, paracetamol: 3, paracétamol: 3, doliprane: 3, medication: 3,
    médicament: 3, treatment: 2, traitement: 2, routine: 2, headache: 3, migraine: 3, energy: 2, énergie: 2,
    tired: 2, fatigue: 2, fatigué: 2, stomach: 2, estomac: 2, digestion: 2, exercise: 2, yoga: 2, stretching: 2,
    diet: 2, régime: 2, coffee: 1, café: 1, doctor: 2, médecin: 2, pill: 2, dose: 2, helps: 1, efficace: 2,
    gluten: 2, lactose: 2, meditation: 2, méditation: 2, upsets: 2, symptoms: 2, symptômes: 2,
  },
  DECISIONS: {
    decided: 3, decide: 2, décidé: 3, chose: 3, choisi: 3, choose: 2, because: 2, review: 2,
    revoir: 1, decision: 3, décision: 3, lesson: 3, leçon: 3, learned: 2, appris: 2, switched: 2, opted: 2,
    mortgage: 2, quit: 2, accepted: 1, declined: 1, why: 1, pourquoi: 1, pros: 1, cons: 1, bet: 1,
  },
  PEOPLE: {
    mum: 3, mom: 3, mother: 3, maman: 3, mère: 3, dad: 3, father: 3, papa: 3, père: 3, sister: 3, sœur: 3,
    soeur: 3, brother: 3, frère: 3, frere: 3, wife: 3, husband: 3, mari: 3, partner: 2, grandma: 3, grandpa: 3,
    granny: 3, mamie: 3, papi: 3, papy: 3, daughter: 3, fils: 2, uncle: 3, aunt: 3, oncle: 3, tante: 3, cousin: 2,
    cousine: 2, friend: 2, ami: 2, amie: 2, neighbour: 3, neighbor: 3, voisin: 3, voisine: 3, colleague: 2,
    collègue: 2, birthday: 3, anniversaire: 3, anniversary: 3, bday: 3, size: 2, taille: 2, pointure: 2, gift: 3,
    cadeau: 3, allergic: 3, allergique: 3, loves: 2, adore: 2, likes: 1, aime: 1, mr: 2, mrs: 2, mme: 2,
  },
};

const PHRASES: Record<CategoryKey, [string, number][]> = {
  THINGS: [["notice period", 2], ["spare part", 3], ["pièce détachée", 3]],
  HEALTH: [["ça marche", 2], ["ca marche", 2], ["no effect", 2], ["sans effet", 2], ["helps me", 2], ["à éviter", 2]],
  DECISIONS: [["parce que", 2], ["parce qu'", 2], ["went with", 2], ["decided to", 3], ["opted for", 2], ["why i", 2]],
  PEOPLE: [["gift idea", 3], ["idée cadeau", 3], ["allergic to", 3], ["allergique à", 3], ["allergique aux", 3]],
};

const ORDER: CategoryKey[] = ["THINGS", "HEALTH", "DECISIONS", "PEOPLE"];

// ── Dates ────────────────────────────────────────────────────────────────────
const MONTHS: Record<string, number> = {
  jan: 1, january: 1, janv: 1, janvier: 1, feb: 2, february: 2, fév: 2, fev: 2, févr: 2, fevr: 2, février: 2,
  fevrier: 2, mar: 3, march: 3, mars: 3, apr: 4, april: 4, avr: 4, avril: 4, may: 5, mai: 5, jun: 6, june: 6,
  juin: 6, jul: 7, july: 7, juil: 7, juillet: 7, aug: 8, august: 8, août: 8, aout: 8, sep: 9, sept: 9,
  september: 9, septembre: 9, oct: 10, october: 10, octobre: 10, nov: 11, november: 11, novembre: 11, dec: 12,
  december: 12, déc: 12, décembre: 12, decembre: 12,
};
const MONTH_ALT = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .join("|");
const RE_NUMERIC_DATE = /(?<![\d/.])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])|(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{4})(?![\d.])/g;
const RE_DAY_MONTH = new RegExp(`(?<![\\p{L}\\d])(\\d{1,2})(?:st|nd|rd|th|er)?\\s+(${MONTH_ALT})\\.?(?:\\s+(\\d{4}))?(?![\\p{L}])`, "giu");
const RE_MONTH_DAY = new RegExp(`(?<![\\p{L}])(${MONTH_ALT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?![\\p{L}\\d])`, "giu");
const RE_RELATIVE_DAY = /(?<![\p{L}])(today|aujourd'hui|tomorrow|demain|yesterday|hier)(?![\p{L}])/giu;

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, un: 1, une: 1, two: 2, deux: 2, three: 3, trois: 3, four: 4, quatre: 4, five: 5, cinq: 5,
  six: 6, twelve: 12, douze: 12, eighteen: 18, "dix-huit": 18,
};
const RE_DURATION =
  /(?<![\p{L}\d])(\d{1,3}|a|an|one|un|une|two|deux|three|trois|four|quatre|five|cinq|six|twelve|douze|eighteen|dix-huit)[\s-]+(days?|jours?|weeks?|semaines?|months?|mois|years?|ans?|années?|annees?)(?![\p{L}])/giu;

// A duration only counts after a temporal preposition ("in 6 months"), so "a 4-day week" or "once a day" don't schedule anything.
const RE_TEMPORAL_PREP = /(?:^|\s)(?:in|within|after|dans|sous|d'ici|de|d')\s*$/;
const CUE_WARRANTY = /warrant|garantie|guarantee/;
const CUE_REMIND = /remind|rappel|check|v[ée]rif|review|revoir|r[ée][ée]valuer|again|next|prochain|due|service|rdv|appointment/;
const CUE_END = /\bends?\b|ending|expir|valid|termine|\bfin\b|until|jusqu|renew|renouvel|lasts?|commitment|engagement|before|avant|deadline|[ée]ch[ée]ance|\bby\b/;
const CUE_PAST = /bought|purchased|achet|achat|since|depuis|serviced|replaced|remplac|installed|install[ée]|got it|re[çc]u/;
const CUE_BIRTHDAY = /birthday|bday|anniversaire|anniversary|born|n[ée]e? le|f[êe]te/;

type DateHit = { date: Date; md: string; index: number; end: number; hasYear: boolean };

function validDate(y: number, m: number, d: number): Date | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 ? date : null;
}

const md = (m: number, d: number) => `${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

function findDates(text: string, now: Date): DateHit[] {
  const year = now.getUTCFullYear();
  const hits: DateHit[] = [];
  const push = (y: number | null, m: number, d: number, index: number, len: number) => {
    const date = validDate(y ?? year, m, d);
    if (date) hits.push({ date, md: md(m, d), index, end: index + len, hasYear: y !== null });
  };
  const fullYear = (s: string | undefined) => (s ? (s.length === 2 ? 2000 + Number(s) : Number(s)) : null);

  for (const m of text.matchAll(RE_NUMERIC_DATE)) {
    if (m[1]) push(fullYear(m[3]), Number(m[2]), Number(m[1]), m.index, m[0].length);
    else push(Number(m[6]), Number(m[5]), Number(m[4]), m.index, m[0].length);
  }
  for (const m of text.matchAll(RE_DAY_MONTH)) {
    push(fullYear(m[3]), MONTHS[m[2]!.toLowerCase()]!, Number(m[1]), m.index, m[0].length);
  }
  for (const m of text.matchAll(RE_MONTH_DAY)) {
    push(fullYear(m[3]), MONTHS[m[1]!.toLowerCase()]!, Number(m[2]), m.index, m[0].length);
  }
  for (const m of text.matchAll(RE_RELATIVE_DAY)) {
    const w = m[1]!.toLowerCase();
    const offset = w === "tomorrow" || w === "demain" ? 1 : w === "yesterday" || w === "hier" ? -1 : 0;
    const d = addDays(now, offset);
    hits.push({ date: d, md: md(d.getUTCMonth() + 1, d.getUTCDate()), index: m.index, end: m.index + m[0].length, hasYear: true });
  }
  // Keep the first, longest match for any overlapping region.
  hits.sort((a, b) => a.index - b.index || b.end - a.end);
  return hits.filter((h, i) => i === 0 || h.index >= hits[i - 1]!.end);
}

/** Text of the current clause before `index` (clauses split on , ; — .). */
function clauseBefore(lower: string, index: number): string {
  const head = lower.slice(0, index);
  const cut = Math.max(head.lastIndexOf(","), head.lastIndexOf(";"), head.lastIndexOf("—"), head.lastIndexOf(". "));
  return head.slice(cut + 1);
}
function clauseAfter(lower: string, index: number): string {
  const tail = lower.slice(index);
  const m = tail.search(/[,;—]|\.\s/);
  return m === -1 ? tail : tail.slice(0, m);
}

// ── Field extractors ─────────────────────────────────────────────────────────
const RE_REF_PREFIX =
  /(?<![\p{L}])(?:ref(?:erence)?|réf(?:érence)?|model|modèle|modele|serial|s\/n|part|policy|police|contract|contrat|n°)\s*[.:#°]?\s*([A-Za-z0-9][A-Za-z0-9\-/.]*[A-Za-z0-9])/iu;
const RE_REF_TOKEN = /^(?=.*[A-Z])(?=.*\d)[A-Z0-9][A-Z0-9\-/]{3,24}$/;

function findReference(text: string): string | undefined {
  const m = text.match(RE_REF_PREFIX);
  if (m?.[1] && /\d/.test(m[1])) return m[1];
  for (const raw of text.split(/\s+/)) {
    const t = raw.replace(/^[("']+|[)"',.;:!?]+$/g, "");
    if (RE_REF_TOKEN.test(t) && !/^\d{1,2}\/\d{1,2}/.test(t)) return t;
  }
  return undefined;
}

function findEffectiveness(lower: string, tokens: Set<string>): Effectiveness | undefined {
  if (/avoid|à éviter|a eviter|éviter|évite|doesn'?t work|does not work|didn'?t work|ne marche pas|ne fonctionne pas|upsets|made it worse|bad for/.test(lower)) return "AVOID";
  if (/neutral|neutre|no effect|no difference|sans effet|pas d'effet|not sure|bof/.test(lower)) return "NEUTRAL";
  if (["works", "worked", "helps", "helped", "effective", "efficace", "fonctionne", "marche"].some((w) => tokens.has(w)) || /ça marche|ca marche/.test(lower)) return "WORKS";
  return undefined;
}

function findArea(lower: string): HealthArea | undefined {
  if (/sleep|slept|bed(time)?\b|insomni|sommeil|dormir|nap\b|sieste/.test(lower)) return "sleep";
  if (/\bfood\b|\beat|meal|diet|gluten|lactose|dairy|repas|manger|aliment|coffee|café|sugar|sucre/.test(lower)) return "food";
  if (/\d\s?mg\b|pill|medic|ibuprof|parac[ée]tamol|doliprane|supplement|compl[ée]ment|magn[ée]sium|vitamin|traitement|treatment|dose|cream|crème/.test(lower)) return "treatment";
  if (/routine|morning|evening|stretch|yoga|exercise|workout|walk|sport|meditat|méditat/.test(lower)) return "routine";
  return undefined;
}

const RELATIONS: Record<string, string> = {
  mum: "Mum", mummy: "Mum", mom: "Mom", mother: "Mother", maman: "Maman", mère: "Mère", dad: "Dad", daddy: "Dad",
  father: "Father", papa: "Papa", père: "Père", sister: "Sister", sœur: "Sœur", soeur: "Sœur", brother: "Brother",
  frère: "Frère", frere: "Frère", wife: "Wife", husband: "Husband", mari: "Mari", partner: "Partner",
  grandma: "Grandma", granny: "Grandma", grandpa: "Grandpa", mamie: "Mamie", papi: "Papi", papy: "Papi",
  daughter: "Daughter", son: "Son", fils: "Fils", uncle: "Uncle", aunt: "Aunt", oncle: "Oncle", tante: "Tante",
  neighbour: "Neighbour", neighbor: "Neighbor", voisin: "Voisin", voisine: "Voisine", boss: "Boss",
};
const RE_HONORIFIC = /(?<![\p{L}])((?:Mr|Mrs|Ms|Dr|Mme|M)\.?\s+[A-Z][\p{L}'-]+)/u;
const RE_POSSESSIVE = /(?<![\p{L}])([A-Z][\p{L}-]+)'s(?![\p{L}])/u;
const RE_SUBJECT = /^([A-Z][\p{L}-]+)\s+(?:is|loves|likes|hates|wears|prefers|has|adore|aime|est|déteste|porte|a)\b/u;
const RE_FOR = /(?<![\p{L}])(?:for|pour)\s+([A-Z][\p{L}-]+)/u;

function findPerson(text: string, lower: string, tokens: string[]): string | undefined {
  const mine = lower.match(/(?<![\p{L}])(?:my|mon|ma)\s+(\p{L}+)/u);
  if (mine?.[1] && RELATIONS[mine[1]]) return RELATIONS[mine[1]];
  const rel = tokens.find((t) => RELATIONS[t] && t !== "son");
  if (rel) return RELATIONS[rel];
  const normalized = text.replace(/[’`]/g, "'");
  for (const re of [RE_HONORIFIC, RE_POSSESSIVE, RE_SUBJECT, RE_FOR]) {
    const m = normalized.match(re);
    if (m?.[1]) return m[1];
  }
  return undefined;
}

const untilBreak = "([^,.;—–]+)";
const RE_ALLERGY = new RegExp(`allerg(?:ic|ique|y|ie)s?\\s*(?:to|à|au|aux|:)?\\s+${untilBreak}`, "iu");
const RE_SIZE = /(shoe\s+size|pointure|size|taille)\s*:?\s*([A-Z0-9]{1,4}(?:\/[A-Z0-9]{1,4})?)(?![\p{L}\d])/iu;
const RE_GIFT = new RegExp(`(?:gift ideas?|idées? cadeaux?|idee cadeau|gift)\\s*:?\\s*${untilBreak}`, "iu");
const RE_LOVES = new RegExp(`(?:would love|loves|adores|adore|wants|rêve d'|aimerait)\\s+${untilBreak}`, "iu");
const RE_BECAUSE = new RegExp(`(?:because|parce que|parce qu'|reason:|why:|pourquoi\\s*:)\\s*${untilBreak}`, "iu");

// ── Title ────────────────────────────────────────────────────────────────────
const RE_INSTRUCTION_CLAUSE = /^(remind|rappel|review|revoir|check|vérifier|ends?|expires?|works?|neutral|avoid|à éviter|in \d|dans \d)\b/i;

function makeTitle(text: string, category: CategoryKey, fields: ParsedFields): string {
  if (category === "PEOPLE" && fields.person) return fields.person;
  const clauses = text
    .split(/\s*(?:[,;]|\s[—–-]\s|—|–|\.\s)\s*/)
    .map((c) => c.trim())
    .filter(Boolean);
  let title = clauses.find((c) => !RE_INSTRUCTION_CLAUSE.test(c)) ?? clauses[0] ?? "";
  if (category === "DECISIONS") title = title.replace(/\s+(because|parce que|parce qu').*$/i, "");
  title = title.replace(/[.!]+$/, "").trim();
  if (title.length > 80) title = `${title.slice(0, 80).replace(/\s+\S*$/, "")}…`;
  return title.charAt(0).toUpperCase() + title.slice(1);
}

// ── Main ─────────────────────────────────────────────────────────────────────
export function parseCapture(input: string, options: ParseOptions = {}): ParseResult {
  const now = options.now ?? new Date();
  const lead = options.leadDays ?? 30;
  const today = startOfDay(now);
  const text = input.trim();
  const lower = text.toLowerCase().replace(/[’`]/g, "'");
  const tokens = lower
    .split(/[^\p{L}\p{N}'-]+/u)
    .map((t) => t.replace(/'s$/, "").replace(/^['-]+|['-]+$/g, ""))
    .filter(Boolean);
  const tokenSet = new Set(tokens);

  // Category
  const scores: Record<CategoryKey, number> = { THINGS: 0, HEALTH: 0, DECISIONS: 0, PEOPLE: 0 };
  for (const cat of ORDER) {
    for (const t of tokens) scores[cat] += KEYWORDS[cat][t] ?? 0;
    for (const [phrase, w] of PHRASES[cat]) if (lower.includes(phrase)) scores[cat] += w;
  }
  if (/\d\s?mg\b/.test(lower)) scores.HEALTH += 3;
  const ranked = [...ORDER].sort((a, b) => scores[b] - scores[a]);
  const top = ranked[0]!;
  const total = ORDER.reduce((s, c) => s + scores[c], 0);
  const category = options.category ?? (scores[top] > 0 ? top : "THINGS");
  const confidence = options.category
    ? 1
    : total === 0
      ? 0
      : Math.round((scores[top] / total) * Math.min(1, scores[top] / 4) * 100) / 100;

  // Fields
  const fields: ParsedFields = {};
  const tags = new Set<string>();
  for (const m of text.matchAll(/(?<![\p{L}\d])#([\p{L}\p{N}][\p{L}\p{N}_-]{0,31})/gu)) tags.add(m[1]!.toLowerCase());

  const reference = findReference(text);
  if (reference) fields.reference = reference;
  const effectiveness = findEffectiveness(lower, tokenSet);
  if (effectiveness) fields.effectiveness = effectiveness;
  const area = findArea(lower);
  if (area) fields.area = area;
  const person = findPerson(text, lower, tokens);
  if (person) fields.person = person;
  const allergy = text.match(RE_ALLERGY)?.[1]?.trim();
  if (allergy) {
    fields.allergies = allergy;
    tags.add("allergy");
  }
  const size = text.match(RE_SIZE);
  if (size?.[2]) fields.sizes = /shoe|pointure/i.test(size[1]!) ? `shoes ${size[2]}` : size[2];
  const gift = (text.match(RE_GIFT) ?? text.match(RE_LOVES))?.[1]?.trim();
  if (gift) {
    fields.giftIdeas = gift;
    tags.add("gift-idea");
  }
  const because = text.match(RE_BECAUSE)?.[1]?.trim();
  if (because) fields.context = because;

  // Durations
  let dueAt: Date | undefined;
  let remindAt: Date | undefined;
  for (const m of text.matchAll(RE_DURATION)) {
    const word = m[1]!.toLowerCase();
    const n = NUMBER_WORDS[word] ?? Number(word);
    const unit = m[2]!.toLowerCase();
    const months = /^(month|mois)/.test(unit) ? n : /^(year|an|ann)/.test(unit) ? 12 * n : null;
    const days = /^(day|jour)/.test(unit) ? n : /^(week|semaine)/.test(unit) ? 7 * n : null;
    const before = clauseBefore(lower, m.index);
    const around = `${before} ${clauseAfter(lower, m.index)}`;

    if (months !== null && CUE_WARRANTY.test(around) && fields.warrantyMonths === undefined) {
      fields.warrantyMonths = months;
      continue;
    }
    if (dueAt || !RE_TEMPORAL_PREP.test(before)) continue;
    const at = months !== null ? addMonths(today, months) : addDays(today, days ?? 0);
    dueAt = at;
    remindAt = !CUE_REMIND.test(before) && CUE_END.test(before) ? maxDate(addDays(at, -lead), today) : at;
  }

  // Explicit dates
  let explicitDue: { due: Date; remind: Date } | undefined;
  for (const hit of findDates(text, now)) {
    const before = clauseBefore(lower, hit.index);
    if (CUE_BIRTHDAY.test(before) || CUE_BIRTHDAY.test(clauseAfter(lower, hit.end))) {
      const label = /anniversary|mariage|wedding/.test(before) ? "Anniversary" : "Birthday";
      fields.keyDate ??= { label, date: hit.md };
      continue;
    }
    const past = hit.date.getTime() <= today.getTime();
    if (CUE_PAST.test(before) || (past && !CUE_REMIND.test(before) && !CUE_END.test(before))) {
      fields.purchaseDate ??= isoDate(hit.date);
      fields.since ??= isoDate(hit.date);
      continue;
    }
    let due = hit.date;
    if (!hit.hasYear && due.getTime() < today.getTime()) due = new Date(Date.UTC(due.getUTCFullYear() + 1, due.getUTCMonth(), due.getUTCDate()));
    explicitDue ??= { due, remind: CUE_END.test(before) && !CUE_REMIND.test(before) ? maxDate(addDays(due, -lead), today) : due };
  }
  if (explicitDue) {
    dueAt = explicitDue.due;
    remindAt = explicitDue.remind;
  }

  // Category-specific scheduling
  if (category === "THINGS" && fields.warrantyMonths !== undefined) {
    fields.purchaseDate ??= isoDate(today);
    dueAt = addMonths(fields.purchaseDate, fields.warrantyMonths);
    remindAt = maxDate(addDays(dueAt, -lead), today);
  }
  if (category === "PEOPLE" && fields.keyDate) {
    dueAt = nextYearly(fields.keyDate.date, today);
    remindAt = maxDate(addDays(dueAt, -lead), today);
  }
  if (category === "DECISIONS" && !dueAt) {
    dueAt = addMonths(today, 6);
    remindAt = dueAt;
  }

  return {
    category,
    confidence,
    title: makeTitle(text, category, fields),
    dueAt: dueAt ? isoDate(dueAt) : undefined,
    remindAt: remindAt ? isoDate(remindAt) : undefined,
    fields,
    tags: [...tags],
  };
}

/** The fields that make sense for a category, in display order. */
export function fieldsFor(category: CategoryKey, f: ParsedFields): ParsedFields {
  switch (category) {
    case "THINGS":
      return { reference: f.reference, purchaseDate: f.warrantyMonths !== undefined ? f.purchaseDate : undefined, warrantyMonths: f.warrantyMonths };
    case "HEALTH":
      return { effectiveness: f.effectiveness, area: f.area };
    case "DECISIONS":
      return { context: f.context };
    case "PEOPLE":
      return { person: f.person, allergies: f.allergies, giftIdeas: f.giftIdeas, sizes: f.sizes, keyDate: f.keyDate };
  }
}

export function metaFromParse(category: CategoryKey, f: ParsedFields, title: string): NoteMeta {
  switch (category) {
    case "THINGS":
      return {
        category,
        reference: f.reference,
        purchaseDate: f.warrantyMonths !== undefined ? f.purchaseDate : undefined,
        warrantyMonths: f.warrantyMonths,
      };
    case "HEALTH":
      return { category, area: f.area ?? "other", effectiveness: f.effectiveness };
    case "DECISIONS":
      return { category, context: f.context };
    case "PEOPLE":
      return {
        category,
        person: f.person ?? title,
        allergies: f.allergies,
        sizes: f.sizes,
        giftIdeas: f.giftIdeas,
        keyDates: f.keyDate ? [f.keyDate] : [],
      };
  }
}

const EFFECT_TEXT: Record<Effectiveness, string> = { WORKS: "Works", NEUTRAL: "Neutral", AVOID: "Avoid" };

/** Read-only chips for a parse ("Reminder 27 Nov 2027", "Ref X42"), as shown on the landing demo. */
export function summarize(r: ParseResult): { label: string; value: string }[] {
  const f = fieldsFor(r.category, r.fields);
  const out: { label: string; value: string }[] = [];
  if (r.category === "DECISIONS" && r.dueAt) out.push({ label: "Review", value: formatLong(r.dueAt) });
  else if (r.category === "THINGS" && f.warrantyMonths !== undefined && r.dueAt) out.push({ label: "Expires", value: formatLong(r.dueAt) });
  else if (r.dueAt && r.remindAt && r.remindAt !== r.dueAt) {
    out.push({ label: "Ends", value: formatLong(r.dueAt) }, { label: "Remind", value: formatLong(r.remindAt) });
  } else if (r.remindAt ?? r.dueAt) out.push({ label: "Reminder", value: formatLong((r.remindAt ?? r.dueAt)!) });
  if (f.reference) out.push({ label: "Ref", value: f.reference });
  if (f.effectiveness) out.push({ label: "Effect", value: EFFECT_TEXT[f.effectiveness] });
  if (f.area) out.push({ label: "Area", value: f.area });
  if (f.context) out.push({ label: "Why", value: f.context });
  if (f.person) out.push({ label: "Person", value: f.person });
  if (f.allergies) out.push({ label: "Allergic to", value: f.allergies });
  if (f.giftIdeas) out.push({ label: "Gift idea", value: f.giftIdeas });
  if (f.keyDate) out.push({ label: f.keyDate.label, value: formatDayMonth(f.keyDate.date) });
  return out;
}

/** Turns a (possibly user-edited) parse into the payload the server validates. */
export function buildNoteInput(result: ParseResult, text: string): NoteInputDraft {
  const title = result.title || text.trim().slice(0, 80);
  return {
    title,
    body: text.trim(),
    tags: result.tags,
    pinned: false,
    dueAt: result.dueAt ?? null,
    remindAt: result.remindAt ?? null,
    meta: metaFromParse(result.category, result.fields, title),
  };
}
