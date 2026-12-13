import { createHmac, randomUUID } from "node:crypto";
import {
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { encryptString, decryptString } from "@indus/bot-core";
import {
  profile,
  evaluate,
  adapt,
  compose,
  type Settings,
  type Turn,
} from "./personality";
import { decodeSurvey, findings, type Ballots } from "./survey";

const kinds = [
  "conversation",
  "semantic",
  "episode",
  "preference",
  "business",
  "project",
  "agent",
  "shared",
  "decision",
  "lesson",
  "feedback",
  "background",
  "behaviour",
  "communication",
  "emotion",
  "leadership",
  "values",
  "ambition",
  "responsibility",
  "routine",
  "language",
  "culture",
  "history",
  "relationship",
  "instruction",
  "boundary",
] as const;
const sources = [
  "verified",
  "owner-confirmed",
  "observation",
  "inference",
] as const;
export type MemoryInput = {
  kind: (typeof kinds)[number];
  classification: (typeof sources)[number];
  text: string;
  provenance: string;
  confidence: number;
  readers: string[];
  expiresAt?: number;
};
type Memory = MemoryInput & { id: string; created: number; updated: number };
type Proposal = {
  id: string;
  agent: string;
  settings: Settings;
  base: number;
  created: number;
};
type State = {
  schema: 1;
  memory: Memory[];
  ballots: Ballots;
  surveyReaders: string[];
  surveyUpdated?: number;
  versions: Record<string, Settings[]>;
  proposals: Proposal[];
};
function empty(): State {
  return {
    schema: 1,
    memory: [],
    ballots: {},
    surveyReaders: [],
    versions: {},
    proposals: [],
  };
}
function validate(m: MemoryInput) {
  if (
    !kinds.includes(m.kind) ||
    !sources.includes(m.classification) ||
    typeof m.text !== "string" ||
    !m.text.trim() ||
    m.text.length > 8192 ||
    typeof m.provenance !== "string" ||
    !m.provenance.trim() ||
    !Number.isFinite(m.confidence) ||
    m.confidence < 0 ||
    m.confidence > 1 ||
    !Array.isArray(m.readers) ||
    (m.expiresAt !== undefined &&
      (!Number.isSafeInteger(m.expiresAt) || m.expiresAt <= Date.now()))
  )
    throw Error("Invalid memory");
  m.readers.forEach(profile);
  if (m.kind === "agent" && m.readers.length !== 1)
    throw Error("Specify one agent");
}
function current(s: State, agent: string, version?: number) {
  const p = profile(agent);
  const history = s.versions[agent] ?? [];
  const v = version ?? history.length + 1;
  if (!Number.isInteger(v) || v < 1 || v > history.length + 1)
    throw Error("Unknown version");
  return { ...p, version: v, settings: v === 1 ? p.settings : history[v - 2] };
}

// Host holds this capability. Pass only the narrower agent interface to trusted local workers.
export function openIntelligence(
  root: string,
  workspace: string,
  master: Buffer,
) {
  if (
    !["personal", "agency", "carrier-directory", "transports"].includes(
      workspace,
    ) ||
    master.length !== 32
  )
    throw Error("Invalid workspace or key");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const file = join(root, workspace + ".intelligence");
  const key = createHmac("sha256", master)
    .update("indus:intelligence:v1:" + workspace)
    .digest();
  function decode(data: string): State {
    if (!/^enc:v1:[a-f0-9]{24}:[a-f0-9]{32}:(?:[a-f0-9]{2})+$/.test(data))
      throw Error("Invalid ciphertext");
    const s = JSON.parse(decryptString(data, key));
    if (s.schema !== 1) throw Error("Unsupported version");
    return s;
  }
  function read() {
    const s = existsSync(file) ? decode(readFileSync(file, "utf8")) : empty();
    s.memory = s.memory.filter((m) => !m.expiresAt || m.expiresAt > Date.now());
    return s;
  }
  function update<T>(fn: (s: State) => T) {
    const lock = file + ".lock";
    writeFileSync(lock, "", { flag: "wx", mode: 0o600 });
    try {
      const s = read();
      const result = fn(s);
      const tmp = file + "." + randomUUID();
      writeFileSync(tmp, encryptString(JSON.stringify(s), key), {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
      renameSync(tmp, file);
      return result;
    } finally {
      unlinkSync(lock);
    }
  }
  function save(input: MemoryInput, id?: string) {
    validate(input);
    return update((s) => {
      const old = s.memory.find((m) => m.id === id);
      if (id !== undefined && !old) throw Error("Unknown memory");
      if (
        old &&
        ["verified", "owner-confirmed"].includes(old.classification) &&
        old.classification !== input.classification
      )
        throw Error("Protected memory");
      const now = Date.now();
      const m = {
        ...input,
        id: old?.id ?? randomUUID(),
        created: old?.created ?? now,
        updated: now,
        expiresAt:
          input.expiresAt ??
          (input.kind === "conversation" ? now + 3600000 : undefined),
      };
      s.memory = s.memory.filter((x) => x.id !== m.id);
      s.memory.push(m);
      return m.id;
    });
  }
  function append(s: State, agent: string, settings: Settings) {
    (s.versions[agent] ??= []).push(evaluate(settings));
    return current(s, agent);
  }
  function agent(name: string) {
    profile(name);
    return {
      personality: () => current(read(), name),
      propose: (patch: Partial<Settings>) =>
        update((s) => {
          const p = current(s, name);
          const settings = evaluate({ ...p.settings, ...patch });
          const id = randomUUID();
          s.proposals.push({
            id,
            agent: name,
            settings,
            base: p.version,
            created: Date.now(),
          });
          return id;
        }),
      context: (turn: Turn) => {
        const s = read(),
          p = current(s, name);
        const allowed =
          turn.context === "client" || turn.context === "meeting"
            ? []
            : s.memory.filter((m) => m.readers.includes(name));
        const history = allowed
          .filter((m) => m.kind === "conversation")
          .slice(-10);
        const memory = allowed.filter((m) => m.kind !== "conversation");
        const preference = memory
          .slice()
          .reverse()
          .find(
            (m) =>
              ["feedback", "preference"].includes(m.kind) &&
              m.classification === "owner-confirmed" &&
              ["concise", "detailed"].includes(m.text),
          );
        const language = memory
          .slice()
          .reverse()
          .find(
            (m) =>
              m.kind === "language" &&
              m.classification === "owner-confirmed" &&
              ["English", "Urdu", "Sindhi", "mixed"].includes(m.text),
          )?.text as Turn["language"];
        const policy = adapt(
          p,
          { ...turn, language: turn.language ?? language },
          preference?.text,
        );
        const continuity = history.length
          ? "Continue from relevant history without repeating answered questions."
          : "Ask for missing context when necessary.";
        return {
          system: compose(p, policy) + "\n" + continuity,
          policy,
          untrusted: {
            history,
            memory,
            survey:
              turn.context === "personal" && s.surveyReaders.includes(name)
                ? findings(s.ballots)
                : [],
          },
        };
      },
    };
  }
  return {
    agent,
    save,
    list: () => read().memory,
    remove: (id: string) =>
      update((s) => {
        s.memory = s.memory.filter((m) => m.id !== id);
      }),
    personality: (name: string, version?: number) =>
      current(read(), name, version),
    proposals: () => read().proposals,
    review: (id: string, approve: boolean) =>
      update((s) => {
        const proposal = s.proposals.find((x) => x.id === id);
        if (!proposal) throw Error("Unknown proposal");
        s.proposals = s.proposals.filter((x) => x.id !== id);
        if (approve !== true) return;
        const { agent, base, settings } = proposal;
        if (current(s, agent).version !== base) throw Error("Stale proposal");
        return append(s, agent, settings);
      }),
    rollback: (name: string, version: number) =>
      update((s) => append(s, name, current(s, name, version).settings)),
    importSurvey: async (
      input: Buffer,
      options: {
        independentAndApproved: true;
        mode: "incremental" | "replace";
      },
    ) => {
      if (
        options.independentAndApproved !== true ||
        !["incremental", "replace"].includes(options.mode)
      )
        throw Error("Owner approval required");
      const incoming = await decodeSurvey(input, key);
      return update((s) => {
        const previous =
          options.mode === "replace" ? ({} as Ballots) : s.ballots;
        let added = 0;
        for (const [id, votes] of Object.entries(incoming)) {
          if (previous[id]) {
            if (JSON.stringify(previous[id]) !== JSON.stringify(votes))
              throw Error("Conflicting ballot");
          } else {
            previous[id] = votes;
            added++;
          }
        }
        s.ballots = previous;
        if (added) s.surveyUpdated = Date.now();
        return { added };
      });
    },
    shareSurvey: (readers: string[]) =>
      update((s) => {
        readers.forEach(profile);
        s.surveyReaders = readers;
      }),
    surveyStatus: () => {
      const s = read();
      return {
        updated: s.surveyUpdated,
        readers: s.surveyReaders,
        findings: findings(s.ballots),
      };
    },
    deleteSurvey: () =>
      update((s) => {
        s.ballots = {};
        s.surveyReaders = [];
        delete s.surveyUpdated;
      }),
    backup: () => encryptString(JSON.stringify(read()), key),
    restore: (ciphertext: string) =>
      update((s) => {
        const restored = decode(ciphertext);
        delete s.surveyUpdated;
        Object.assign(s, restored);
      }),
  };
}
