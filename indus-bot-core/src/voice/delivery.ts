import { detectLanguage, speechSpans, type SpeechLanguage } from './language';
import { silenceWav } from './wav';

export type Mood = 'calm' | 'professional' | 'humorous' | 'empathetic' | 'urgent';

export type DeliverySettings = {
  speed: number;
  pauseMs: number;
  breathEvery: number;
};

export type EngineCaps = {
  breathTokens: boolean;
  emotionIntensity: boolean;
};

const MOOD: Record<Mood, { pause: number; speed: number; thinkMs: number }> = {
  calm: { pause: 1.25, speed: 0.95, thinkMs: 320 },
  professional: { pause: 1, speed: 1, thinkMs: 220 },
  humorous: { pause: 0.9, speed: 1.05, thinkMs: 180 },
  empathetic: { pause: 1.35, speed: 0.92, thinkMs: 360 },
  urgent: { pause: 0.55, speed: 1.12, thinkMs: 60 },
};

const MARKUP = /\[(?:breath|pause|laugh|sigh|emotion)[^\]]*\]|<\/?[a-z][^>]*>/gi;

export type DeliveryPiece = {
  kind: 'speech' | 'silence';
  text: string;
  language: SpeechLanguage | 'none';
  speakable: boolean;
  pauseMs: number;
  speed: number;
};

export function planDelivery(text: string, settings: DeliverySettings, mood: Mood, caps: EngineCaps, forced?: SpeechLanguage | 'auto', maxPiece?: number): { pieces: DeliveryPiece[]; stripped: string[]; withheld: SpeechLanguage[] } {
  const stripped: string[] = [];
  const cleaned = text.replace(MARKUP, (token) => {
    stripped.push(token);
    return ' ';
  }).replace(/\s+/g, ' ').trim();
  const moodTune = MOOD[mood] || MOOD.professional;
  const pauseMs = Math.round(clamp(settings.pauseMs, 80, 800) * moodTune.pause);
  const speed = round2(clamp(settings.speed * moodTune.speed, 0.8, 1.3));
  const pieces: DeliveryPiece[] = [{ kind: 'silence', text: '', language: 'none', speakable: false, pauseMs: moodTune.thinkMs, speed }];
  const sentences = cleaned.split(/(?<=[.!?۔])\s+/).filter(Boolean);
  const withheld = new Set<SpeechLanguage>();
  let spokenSentences = 0;
  for (const sentence of sentences) {
    const sentenceLanguage = detectLanguage(sentence);
    const spans = sentenceLanguage === 'ur-roman'
      ? [{ text: sentence, language: 'ur-roman' as const, speakableOnEnglish: false }]
      : speechSpans(sentence);
    const willSpeak = spans.some((span) => span.speakableOnEnglish && !(forced === 'en' && span.language !== 'en'));
    if (willSpeak && settings.breathEvery > 0 && spokenSentences > 0 && spokenSentences % settings.breathEvery === 0) {
      pieces.push({ kind: 'silence', text: '', language: 'none', speakable: false, pauseMs: caps.breathTokens ? 0 : pauseMs, speed });
    }
    let spokeThisSentence = false;
    for (const span of spans) {
      if (!span.speakableOnEnglish || (forced === 'en' && span.language !== 'en')) {
        withheld.add(span.language);
        pieces.push({ kind: 'speech', text: span.text.trim(), language: span.language, speakable: false, pauseMs: 0, speed });
        continue;
      }
      spokeThisSentence = true;
      let remaining = span.text.trim();
      while (maxPiece && remaining.length > maxPiece) {
        const word = remaining.lastIndexOf(' ', maxPiece);
        const end = word > 0 ? word : maxPiece;
        pieces.push({ kind: 'speech', text: remaining.slice(0, end), language: 'en', speakable: true, pauseMs: 0, speed });
        remaining = remaining.slice(end).trimStart();
      }
      if (remaining) pieces.push({ kind: 'speech', text: remaining, language: 'en', speakable: true, pauseMs: 0, speed });
    }
    if (spokeThisSentence) spokenSentences += 1;
    pieces.push({ kind: 'silence', text: '', language: 'none', speakable: false, pauseMs, speed });
  }
  return { pieces, stripped, withheld: [...withheld] };
}

export function silenceFor(ms: number): Buffer {
  return silenceWav(ms);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
