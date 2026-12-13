import { parse } from "csv-parse/sync";
import { fromBufferPromise } from "yauzl";
import { crc32 } from "node:zlib";
import { createHmac } from "node:crypto";

const limit = 2 ** 20;
const choices = [
  "direct communication",
  "detailed explanations",
  "collaborative decisions",
  "structured routines",
  "informal humour",
  "calm leadership",
];
type Vote = { topic: string; stance: "agree" | "disagree" | "unsure" };
export type Ballots = Record<string, Vote[]>;

async function unzip(bytes: Buffer) {
  const zip = await fromBufferPromise(bytes, { lazyEntries: true });
  try {
    if (zip.entryCount !== 1) throw Error();
    for await (const entry of zip.eachEntry()) {
      if (
        !/^[^/\\]+\.csv$/i.test(entry.fileName) ||
        entry.uncompressedSize > limit ||
        entry.isEncrypted()
      )
        throw Error();
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of await zip.openReadStreamPromise(entry)) {
        size += chunk.length;
        if (size > limit) throw Error();
        chunks.push(chunk);
      }
      const data = Buffer.concat(chunks);
      if (size !== entry.uncompressedSize || crc32(data) !== entry.crc32)
        throw Error();
      return data;
    }
    throw Error();
  } finally {
    zip.close();
  }
}

// Only anonymous, independently issued random single-use ballot codes are accepted.
export async function decodeSurvey(
  input: Buffer,
  key: Buffer,
): Promise<Ballots> {
  try {
    if (!input.length || input.length > limit) throw Error();
    const data = input.readUInt16LE() === 0x4b50 ? await unzip(input) : input;
    const [header, ...rows]: string[][] = parse(
      new TextDecoder("utf8", { fatal: true }).decode(data),
      { bom: true, skip_empty_lines: true, max_record_size: 16384 },
    );
    const fields = [
      "ballot",
      "Timestamp",
      "Name",
      "Email Address",
      "Comments",
      ...choices,
    ];
    if (
      new Set(header).size !== header.length ||
      header.some((h) => !fields.includes(h)) ||
      !header.includes("ballot") ||
      !header.some((h) => choices.includes(h)) ||
      !rows.length
    )
      throw Error();
    const result: Ballots = {};
    for (const row of rows) {
      const code = row[header.indexOf("ballot")].trim().toLowerCase();
      if (!/^[a-f0-9]{32}$/.test(code)) throw Error();
      const hash = createHmac("sha256", key)
        .update("ballot:" + code)
        .digest("hex");
      const votes: Vote[] = [];
      for (const topic of choices) {
        const stance = row[header.indexOf(topic)];
        if (!stance) continue;
        if (stance !== "agree" && stance !== "disagree" && stance !== "unsure")
          throw Error();
        votes.push({ topic, stance });
      }
      if (
        !votes.length ||
        (result[hash] && JSON.stringify(result[hash]) !== JSON.stringify(votes))
      )
        throw Error();
      result[hash] = votes;
    }
    return result;
  } catch {
    throw Error("Invalid anonymous survey");
  }
}
export function findings(ballots: Ballots) {
  const votes = Object.values(ballots).flat();
  return choices.flatMap((topic) => {
    const count = (stance: string) =>
      votes.filter((v) => v.topic === topic && v.stance === stance).length;
    const agree = count("agree") >= 5,
      disagree = count("disagree") >= 5;
    return agree || disagree
      ? [
          {
            topic,
            source: "anonymous survey",
            classification: "observation",
            confidence: "uncertain",
            stance: agree && disagree ? "mixed" : agree ? "agree" : "disagree",
          },
        ]
      : [];
  });
}
