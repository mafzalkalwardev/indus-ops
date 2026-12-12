const SENTENCE = /[^.!?\n]+[.!?]?/g;

function sentences(text: string): string[] {
  return (text.match(SENTENCE) || []).map((part) => part.trim()).filter(Boolean);
}

function negated(sentence: string): boolean {
  return /\b(not|no|none|never|without|wasn.t|weren.t|didn.t|cannot|can.t)\b/i.test(sentence);
}

export function unsupportedClaims(text: string): string[] {
  const found: string[] = [];
  for (const sentence of sentences(text)) {
    if (negated(sentence)) continue;
    const email = /\b(e-?mails?|inbox)\b/i.test(sentence) && /\b(sent|delivered|replied)\b/i.test(sentence);
    const logs = /\blogs?\b/i.test(sentence) && /\b(review(?:ing|ed)?|checked|reading)\b/i.test(sentence);
    const shipped = /\b(deployed|restored|published|posted)\b/i.test(sentence);
    if (email || logs || shipped) found.push(sentence);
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
