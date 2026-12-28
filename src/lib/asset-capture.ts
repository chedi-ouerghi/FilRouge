// Turns one pasted sentence (an invoice line, a warranty card) into an equipment draft. Pure: the same
// parser as personal capture, plus equipment fields. Its output is only ever a proposal (R3): coverage
// dates stay "to confirm" until a manager puts the equipment in service.
import type { CoverageKind } from "@prisma/client";
import { addMonths, isoDate, startOfDay } from "@/lib/dates";
import { parseCapture } from "@/lib/parser";

export type AssetProposal = {
  name: string;
  reference?: string;
  serialNumber?: string;
  supplier?: string;
  purchaseDate?: string;
  coverage?: { kind: CoverageKind; startsOn: string; endsOn: string; noticeDays: number; provider?: string };
};

const KIND_WORDS: [CoverageKind, RegExp][] = [
  ["INSURANCE", /\b(insurance|insured|assurance|assuré)\b/i],
  ["INSPECTION", /\b(inspection|contr[ôo]le|visite (?:annuelle|périodique|technique)|certification)\b/i],
  ["MAINTENANCE", /\b(maintenance|entretien|service contract|contrat de service|contrat d'entretien)\b/i],
  ["WARRANTY", /\b(warranty|garantie|guarantee)\b/i],
];

const SERIAL = /(?:\bs\/n\b|\bserial(?: number| no\.?)?|\bn°\s*de\s*série|\bnuméro de série|\bsn)\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{3,39})/i;
const SUPPLIER = /\b(?:from|bought at|chez|fournisseur|supplier|vendor)\s*:?\s+([A-Z][\p{L}0-9&.' -]{1,40}?)(?=[,.;]|\s+(?:on|le|for|pour|with|avec|warranty|garantie|ref|réf)\b|$)/u;
const DURATION = /(\d{1,3}|un|une|one|a|deux|two|trois|three|cinq|five)\s*(mois|months?|ans?|années?|years?)\b/i;
const WORD_NUM: Record<string, number> = { un: 1, une: 1, one: 1, a: 1, deux: 2, two: 2, trois: 3, three: 3, cinq: 5, five: 5 };
const annual = /\b(annuel(?:le)?|annual|yearly)\b/i;

function durationMonths(text: string): number | undefined {
  const m = DURATION.exec(text);
  if (m) {
    const n = Number(m[1]) || WORD_NUM[m[1]!.toLowerCase()] || 0;
    if (n > 0) return /^m/i.test(m[2]!) ? n : n * 12;
  }
  return annual.test(text) ? 12 : undefined;
}

const NOTICE = /(\d{1,3})\s*(?:days?|jours?)\s*(?:notice|de préavis|préavis)|(?:notice|préavis)\s*(?:of|de)?\s*(\d{1,3})\s*(?:days?|jours?)/i;

export function proposeAsset(text: string, now = new Date()): AssetProposal {
  const parsed = parseCapture(text, { now, category: "THINGS" });
  const f = parsed.fields;
  const proposal: AssetProposal = { name: parsed.title || text.trim().slice(0, 200) };
  const serialEarly = SERIAL.exec(text)?.[1]?.toUpperCase();
  if (f.reference && f.reference.toUpperCase() !== serialEarly) proposal.reference = f.reference;
  if (f.purchaseDate) proposal.purchaseDate = f.purchaseDate;
  const serial = SERIAL.exec(text)?.[1];
  if (serial) proposal.serialNumber = serial.toUpperCase();
  const supplier = SUPPLIER.exec(text)?.[1]?.trim();
  if (supplier) proposal.supplier = supplier;

  const kindHit = KIND_WORDS.find(([, re]) => re.test(text))?.[0];
  const months = f.warrantyMonths ?? (kindHit ? durationMonths(text) : undefined);
  if (months !== undefined) {
    const kind = kindHit ?? "WARRANTY";
    const starts = f.purchaseDate ?? isoDate(startOfDay(now));
    const n = NOTICE.exec(text);
    proposal.coverage = {
      kind,
      startsOn: starts,
      endsOn: isoDate(addMonths(starts, months)),
      noticeDays: n ? Math.min(365, Number(n[1] ?? n[2])) : 0,
      ...(kind !== "WARRANTY" && (supplier ?? brandAfterKind(text)) ? { provider: supplier ?? brandAfterKind(text) } : {}),
    };
  }
  return proposal;
}

/** "Contrat d'entretien ascenseur Schindler" → "Schindler": the first capitalised word after the kind words. */
function brandAfterKind(text: string): string | undefined {
  const m = /\b(?:contrat|contract|assurance|insurance|maintenance|entretien)\b[^A-Z]*?\b([A-Z][\p{L}]{2,30})\b/u.exec(text);
  return m?.[1];
}
