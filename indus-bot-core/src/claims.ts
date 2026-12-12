const SENTENCE = /[^.!?\n]+[.!?]?/g;

function sentences(text: string): string[] {
  return (text.match(SENTENCE) || []).map((part) => part.trim()).filter(Boolean);
}

const NEGATION = /\b(not|no|none|never|without|wasn.t|weren.t|didn.t|cannot|can.t)\b/i;

function clauses(sentence: string): string[] {
  return sentence.split(/\s*(?:,|;|\band\b|\bbut\b|\bwhile\b|\balthough\b)\s*/i).map((part) => part.trim()).filter(Boolean);
}

function deniedBefore(clause: string, verb: RegExp): boolean {
  const match = clause.match(verb);
  if (!match || match.index === undefined) return false;
  return NEGATION.test(clause.slice(0, match.index));
}

export function unsupportedClaims(text: string): string[] {
  const found: string[] = [];
  const emailVerb = /\b(sent|delivered|replied)\b/i;
  const logVerb = /\b(review(?:ing|ed)?|checked|reading)\b/i;
  const shipVerb = /\b(deployed|restored|published|posted)\b/i;
  for (const sentence of sentences(text)) {
    for (const clause of clauses(sentence)) {
      const email = /\b(e-?mails?|inbox)\b/i.test(clause) && emailVerb.test(clause) && !deniedBefore(clause, emailVerb);
      const logs = /\blogs?\b/i.test(clause) && logVerb.test(clause) && !deniedBefore(clause, logVerb);
      const shipped = shipVerb.test(clause) && !deniedBefore(clause, shipVerb);
      if (email || logs || shipped) found.push(clause);
    }
  }
  return found;
}

export function scrubClaims(text: string): { text: string; rejected: string[] } {
  const rejected = unsupportedClaims(text);
  if (!rejected.length) return { text, rejected };
  let cleaned = text;
  for (const claim of rejected) cleaned = cleaned.replace(claim, ' ');
  return { text: `${cleaned.replace(/\s+/g, ' ').trim()} Proposed only. Execution claims were rejected.`.trim(), rejected };
}

export function verifyEvidence(evidence: string | undefined): { ok: true; text: string } | { ok: false; reason: string } {
  const text = String(evidence || '').replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, reason: 'No tool result was recorded, so this task is not verified.' };
  const claims = unsupportedClaims(text);
  if (claims.length) return { ok: false, reason: `Rejected an execution claim that no tool confirmed: ${claims[0]}` };
  return { ok: true, text: text.slice(0, 500) };
}
