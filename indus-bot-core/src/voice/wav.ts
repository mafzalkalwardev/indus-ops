export function silenceWav(durationMs: number, sampleRate = 24000): Buffer {
  const samples = Math.max(0, Math.round((sampleRate * durationMs) / 1000));
  const data = Buffer.alloc(samples * 2);
  return pcmToWav(data, sampleRate);
}

export function pcmToWav(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function wavDurationMs(wav: Buffer): number {
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF') return 0;
  const rate = wav.readUInt32LE(24);
  const data = wav.readUInt32LE(40);
  if (!rate) return 0;
  return Math.round((data / 2 / rate) * 1000);
}
