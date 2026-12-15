"""Pure turn planning. No model, filesystem or network dependencies."""
import re
import unicodedata

# Distinctive letters only. Urdu also uses ٹ, ڈ and ڑ.
SD = re.compile('[ٻڀٺٿڃڄڇڌڍڏڊڳڱڻڪ۾]|\\b(?:آهي|آهن|سنڌي|مهرباني)\\b')
AR = re.compile('[\u0620-\u06ff]')
ROMAN = re.compile(r'\b(?:aap|kya|mujhe|hain|hai|nahin|shukriya|kaise|kyun|theek)\b', re.I)
TERMS = {
    'en': {'API':'A P I', 'SQL':'S Q L', 'VPS':'V P S', 'ROI':'R O I',
           'SLA':'S L A', 'CPU':'C P U', 'GPU':'G P U', 'B2B':'business to business'},
    'ur': {'API':'اے پی آئی', 'VPS':'وی پی ایس'},
    'sd': {'API':'اي پي آءِ', 'VPS':'وي پي ايس'},
}
# Pauses are timing cues, never model tags.
STYLES = {'confident':150, 'calm':290, 'excited':110, 'humour':210,
          'sarcasm':260, 'caring':310, 'disappointed':340, 'sad':400,
          'crying':420, 'urgent':100, 'reassuring':250, 'warning':160, 'professional':200}


def clean(text):
    text = unicodedata.normalize('NFC', text)
    return ' '.join(re.sub(r'<[^>]*(?:>|$)|\[[^\]]*(?:\]|$)|\{[^}]*(?:\}|$)|[*_#`]', ' ', text).split())


def spans(text, language='auto'):
    """Group adjacent words, retaining short technical terms in native context."""
    text = clean(text)
    native = language if language in ('ur','sd') else 'sd' if SD.search(text) else 'ur'
    roman = bool(ROMAN.search(text))
    mixed = bool(AR.search(text))
    groups = []
    for word in text.split():
        term = word.strip('.,،!?۔؟')
        if re.search(r'[^\x00-\x7f]', word) and any(c.isalpha() and not c.isascii() and not AR.search(c) for c in word):
            lang = 'unsupported'
        elif AR.search(word):
            lang = native
            if SD.search(word):
                lang = 'sd'
            elif re.search('[ٹڈڑےں]|^(ہے|ہیں|اور|میں)$', term):
                lang = 'ur'
        elif term in TERMS[native] and (mixed or language in ('ur','sd')):
            lang = native
        elif re.search('[a-z]', word, re.I):
            if roman:
                lang = 'ur-Latn'
            elif not mixed and language in ('ur','sd'):
                lang = 'unsupported'
            else:
                lang = 'en'
        else:
            lang = groups[-1][0] if groups else native if mixed else 'en'
        if groups and groups[-1][0] == lang:
            groups[-1][1] += ' ' + word
        else:
            groups.append([lang, word])
    for lang, part in groups:
        for key, value in TERMS.get(lang, {}).items():
            part = re.sub(r'\b'+key+r'\b', value, part)
        yield lang, part


def sentences(tokens):
    """Wait for lookahead across streamed token boundaries; limit long clauses."""
    buf = ''
    for token in tokens:
        buf += token
        while buf:
            cut = None
            for m in re.finditer(r'[.!?۔؟…]+(?=\s)', buf):
                if re.search(r'\b(?:Dr|Mr|Mrs|Ms|Prof|e\.g|i\.e|[A-Z])\.$', buf[:m.end()]):
                    continue
                cut = m.end()
                break
            if len(buf) > 155 and (not cut or cut > 155):
                cut = max(buf.rfind(c, 65, 155) for c in ',،;:')
                cut = cut+1 if cut >= 0 else buf.rfind(' ', 65, 155)
                if cut < 0:
                    cut = 155
            if not cut:
                break
            line, buf = buf[:cut].strip(), buf[cut:].lstrip()
            if line:
                yield line
    if buf.strip():
        yield buf.strip()


def pause(line, style, index, breath_every, base=120):
    adjustment = (STYLES.get(style, 200) - 200) // 2
    punctuation = 80 if line.endswith(('…','...')) else 30 if line.endswith(('?', '؟')) else 0
    extra = 120 if breath_every and index % breath_every == 0 else 0
    return max(60, min(800, base + adjustment + punctuation + extra))


def meeting(participants, reports, notes):
    """Reports originate at the hub. Never infer a decision or grant authority."""
    turns = []
    for name in dict.fromkeys(['commander', *participants]):
        result = clean(reports.get(name,'')[:500])
        if result:
            turns.append({'agent':name, 'text':result})
    return {'turns':turns, 'summary':[t['agent']+': '+t['text'] for t in turns],
            'missing':[a for a in dict.fromkeys(['commander', *participants]) if not reports.get(a)],
            'decisions':notes.get('decisions',[]), 'actions':notes.get('actions',[])}
