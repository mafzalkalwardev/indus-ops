const SINDHI = /[ٻڀٺٽٿڃڄڇڌڍڏڊڙڳڱڻ]/u;
const ARABIC = /[\u0600-\u06FF]/u;
const ROMAN_URDU = /\b(hai|hain|nahin|nahi|kya|kyun|theek|shukriya|mein|mujhe|aap|kaise|kyunke)\b/i;

export type SpeechLanguage = 'en' | 'ur' | 'sd' | 'ur-roman';

export type SpeechSpan = {
  text: string;
  language: SpeechLanguage;
  speakableOnEnglish: boolean;
};

export function detectLanguage(text: string): SpeechLanguage {
  if (SINDHI.test(text)) return 'sd';
  if (ARABIC.test(text)) return 'ur';
  if (ROMAN_URDU.test(text)) return 'ur-roman';
  return 'en';
}

export function speechSpans(text: string): SpeechSpan[] {
  const parts = text.split(/(\s+)/).filter((part) => part.length > 0);
  const spans: SpeechSpan[] = [];
  for (const part of parts) {
    if (/^\s+$/.test(part)) {
      if (spans.length) spans[spans.length - 1].text += part;
      continue;
    }
    const language = detectLanguage(part);
    const speakableOnEnglish = language === 'en';
    const previous = spans[spans.length - 1];
    if (previous && previous.language === language) previous.text += part;
    else spans.push({ text: part, language, speakableOnEnglish });
  }
  return spans.filter((span) => span.text.trim().length > 0);
}
