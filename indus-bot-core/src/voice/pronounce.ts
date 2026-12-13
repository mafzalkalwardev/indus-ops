export type Pronunciation = { term: string; say: string };

export const DEFAULT_PRONUNCIATIONS: Pronunciation[] = [
  { term: 'INDUS', say: 'Indus' },
  { term: 'FMCSA', say: 'F M C S A' },
  { term: 'PTCL', say: 'P T C L' },
  { term: 'Afzal', say: 'Afzal' },
];

export function applyPronunciation(text: string, dictionary: Pronunciation[], language: string): string {
  if (language !== 'en') return text;
  let next = text;
  for (const entry of dictionary) {
    if (!/^[A-Za-z][A-Za-z0-9 .-]{0,40}$/.test(entry.term) || !entry.say || entry.say.length > 80) continue;
    const pattern = new RegExp(`\\b${entry.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
    next = next.replace(pattern, entry.say);
  }
  return next;
}
