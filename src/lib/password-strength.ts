export const MIN_PASSWORD = 12;

/** UI hint only. The server enforces length and checks Have I Been Pwned. */
export function passwordStrength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!pw) return { score: 0, label: "12+ characters, checked against known breaches" };
  if (pw.length < MIN_PASSWORD) return { score: 1, label: `Too short · ${MIN_PASSWORD - pw.length} more characters` };
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  let score: 2 | 3 | 4 = 2;
  if (pw.length >= 16 || classes >= 3) score = 3;
  if (pw.length >= 20 || (pw.length >= 14 && classes >= 3)) score = 4;
  if (/^(.)\1+$/.test(pw) || /^(?:0123|1234|abcd|qwer|azer|pass|motdepasse)/i.test(pw)) return { score: 1, label: "Too predictable" };
  const word = score === 4 ? "Strong" : score === 3 ? "Good" : "Fair";
  return { score, label: `${word} · 12+ characters, checked against known breaches` };
}
