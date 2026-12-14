import {
  rank,
  conflicts,
  duplicate,
  strategy,
  validateEvidence,
  type Evidence,
} from "./relevance";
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
  "goal",
  "priority",
  "principle",
  "pronunciation",
  "outcome",
] as const;
const sources = [
  "verified",
  "owner-confirmed",
  "observation",
  "inference",
] as const;
export type MemoryInput = Evidence & {
  kind: (typeof kinds)[number];
  classification: (typeof sources)[number];
  text: string;
  provenance: string;
  confidence: number;
  readers: string[];
  expiresAt?: number;
};
export type Memory = MemoryInput & {
  id: string;
  created: number;
  updated: number;
};
type Proposal = {
  id: string;
  agent: string;
  settings: Settings;
  base: number;
  created: number;
};
type State = {
  schema: 1;
  accepted: Record<string, string>;
  feedback: { id: string; input: MemoryInput }[];
  audit: { at: number; action: string; actor: string; ids: string[] }[];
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
    accepted: {},
    feedback: [],
    audit: [],
    memory: [],
    ballots: {},
    surveyReaders: [],
    versions: {},
    proposals: [],
  };
}
function validate(m: MemoryInput) {
  if (
    Object.keys(m).some(
      (k) =>
        ![
          "kind",
          "classification",
          "text",
          "provenance",
          "confidence",
          "readers",
          "expiresAt",
          "edge",
          "task",
          "claim",
          "derivedFrom",
          "thread",
          "outcome",
        ].includes(k),
    ) ||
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
  validateEvidence(m);
  if (
    m.provenance.length > 256 ||
    /-----BEGIN .*PRIVATE KEY|(?:password|api[_ -]?key|access[_ -]?token)\s*[:=]/i.test(
      m.text + " " + m.provenance,
    )
  )
    throw Error("Do not store credentials");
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
  encode?: import("./relevance").LocalEncoder,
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
    s.accepted ??= {};
    s.feedback ??= [];
    s.audit ??= [];
    return s;
  }
  function invalidate(s: State, ids: string[]) {
    const gone = new Set(ids);
    for (const m of s.memory) {
      if (m.derivedFrom?.some((id) => gone.has(id))) gone.add(m.id);
    }
    for (const [proposal, id] of Object.entries(s.accepted))
      if (gone.has(id)) delete s.accepted[proposal];
    s.memory = s.memory.filter((m) => !gone.has(m.id));
    s.feedback = s.feedback.filter(
      (f) => !f.input.derivedFrom?.some((id) => gone.has(id)),
    );
  }
  function log(s: State, action: string, actor = "owner", ids: string[] = []) {
    s.audit.push({ at: Date.now(), action, actor, ids });
    s.audit = s.audit.slice(-1000);
  }
  function read() {
    const s = existsSync(file) ? decode(readFileSync(file, "utf8")) : empty();
    invalidate(
      s,
      s.memory
        .filter((m) => m.expiresAt && m.expiresAt <= Date.now())
        .map((m) => m.id),
    );
    s.feedback = s.feedback.filter(
      (f) => !f.input.expiresAt || f.input.expiresAt > Date.now(),
    );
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
  function inspect<T>(action: string, fn: (s: State) => T) {
    return update((s) => {
      log(s, action);
      return fn(s);
    });
  }
  function put(s: State, input: MemoryInput, id?: string) {
    validate(input);
    if (id === undefined) {
      const existing = s.memory.find((m) => duplicate(m, input));
      if (existing) return existing.id;
    }
    const old = s.memory.find((m) => m.id === id);
    if (id !== undefined && !old) throw Error("Unknown memory");
    if (
      old &&
      ["verified", "owner-confirmed"].includes(old.classification) &&
      old.classification !== input.classification
    )
      throw Error("Protected memory");
    if (old) invalidate(s, [old.id]);
    for (const source of input.derivedFrom ?? []) {
      const base = s.memory.find((m) => m.id === source);
      if (
        !base ||
        (base.thread && base.thread !== input.thread) ||
        (base.classification !== "verified" &&
          input.classification === "verified") ||
        input.readers.some((r) => !base.readers.includes(r)) ||
        input.confidence > base.confidence ||
        (base.task && input.task !== base.task) ||
        (["observation", "inference"].includes(base.classification) &&
          ["owner-confirmed", "verified"].includes(input.classification))
      )
        throw Error("Incompatible source");
    }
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
    log(s, old ? "correct" : "save", "owner", [m.id]);
    s.memory.push(m);
    return m.id;
  }
  function save(input: MemoryInput, id?: string) {
    return update((s) => put(s, input, id));
  }
  function append(s: State, agent: string, settings: Settings) {
    log(s, "version " + agent);
    (s.versions[agent] ??= []).push(evaluate(settings));
    return current(s, agent);
  }
  function agent(name: string) {
    profile(name);
    return {
      personality: () =>
        update((s) => {
          log(s, "personality", name);
          return current(s, name);
        }),
      propose: (patch: Partial<Settings>) =>
        update((s) => {
          const p = current(s, name);
          const settings = evaluate({ ...p.settings, ...patch });
          const id = randomUUID();
          log(s, "propose style", name, [id]);
          s.proposals.push({
            id,
            agent: name,
            settings,
            base: p.version,
            created: Date.now(),
          });
          return id;
        }),
      context: (turn: Turn) =>
        update((s) => {
          const p = current(s, name);
          adapt(p, turn);
          const allowed =
            turn.context === "client" ||
            turn.context === "meeting" ||
            (workspace === "personal" &&
              (turn.context !== "personal" ||
                !["support", "commander"].includes(name)))
              ? []
              : s.memory.filter(
                  (m) =>
                    m.readers.includes(name) &&
                    (!m.task || m.task === turn.task),
                );
          const history = allowed
            .filter(
              (m) => m.kind === "conversation" && m.thread === turn.thread,
            )
            .slice(-10)
            .map(({ text, id, classification, updated }) => ({
              text: text.slice(0, 600),
              id,
              classification,
              updated,
            }));
          const memory = allowed.filter((m) => m.kind !== "conversation");
          const confirmed = memory.filter(
            (m) => m.classification === "owner-confirmed",
          );
          const preferences = confirmed
            .filter((m) => !confirmed.some((x) => conflicts(m, x)))
            .sort((a, b) => Number(!!a.task) - Number(!!b.task));
          const preference = preferences
            .slice()
            .reverse()
            .find(
              (m) =>
                ["feedback", "preference"].includes(m.kind) &&
                m.classification === "owner-confirmed" &&
                ["concise", "detailed"].includes(m.text),
            );
          const languageRecord = preferences
            .slice()
            .reverse()
            .find(
              (m) =>
                m.kind === "language" &&
                m.classification === "owner-confirmed" &&
                ["English", "Urdu", "Sindhi", "mixed"].includes(m.text),
            );
          const language = languageRecord?.text as Turn["language"];
          const policy = adapt(
            p,
            { ...turn, language: turn.language ?? language },
            preference?.text,
          );
          const continuity = history.length
            ? "Continue from relevant history without repeating answered questions."
            : "Ask for missing context when necessary.";
          const selected = rank(allowed, turn, name, encode);
          const survey =
            turn.context === "personal" &&
            /\b(survey|respondents|poll|opinions)\b/i.test(turn.text) &&
            ["commander", "support"].includes(name) &&
            s.surveyReaders.includes(name)
              ? findings(s.ballots)
              : [];
          log(
            s,
            survey.length ? "context+survey" : "context",
            name,
            [...selected, ...history, preference, languageRecord].flatMap(
              (m) => (m ? [m.id] : []),
            ),
          );
          return {
            schema: "indus.context.v2" as const,
            expression: {
              schema: "indus.expression.v1" as const,
              voiceId: p.voice.voiceId,
              tone: policy.tone,
              style: policy.speakingStyle,
              intensity: policy.settings.expression,
              breathing: policy.settings.breathing,
            },
            system: compose(p, policy) + "\n" + continuity,
            policy,
            untrusted: {
              history,
              memory: selected,
              survey,
            },
          };
        }),
    };
  }
  return {
    agent,
    save,
    list: () => inspect("list", (s) => s.memory),
    export: () =>
      inspect("export", (s) => ({
        schema: "indus.export.v2",
        workspace,
        memory: s.memory,
        personalities: s.versions,
        findings: findings(s.ballots),
      })),
    audit: () => inspect("audit", (s) => s.audit),
    strategy: (project: string) =>
      inspect("strategy", (s) => strategy(s.memory, project)),
    conflicts: () =>
      inspect("conflicts", (s) =>
        s.memory.flatMap((m, i) =>
          s.memory
            .slice(i + 1)
            .filter((x) => conflicts(m, x))
            .map((x) => [m.id, x.id]),
        ),
      ),
    consolidate: (input: MemoryInput) =>
      update((s) => {
        if (new Set(input.derivedFrom).size < 2)
          throw Error("Two sources required");
        return put(s, input);
      }),
    feedback: (input: MemoryInput) =>
      update((s) => {
        validate(input);
        if (input.classification !== "owner-confirmed")
          throw Error("Explicit feedback required");
        const id = randomUUID();
        s.feedback.push({ id, input });
        log(s, "propose feedback", "owner", [id]);
        return id;
      }),
    pending: () => inspect("pending", (s) => s.feedback),
    decide: (id: string, approve: boolean) =>
      update((s) => {
        const item = s.feedback.find((x) => x.id === id);
        if (!item || typeof approve !== "boolean")
          throw Error("Invalid review");
        s.feedback = s.feedback.filter((x) => x.id !== id);
        log(s, approve ? "accept" : "reject", "owner", [id]);
        if (approve) {
          const before = s.memory.length;
          const saved = put(s, item.input);
          if (s.memory.length > before) s.accepted[id] = saved;
          return saved;
        }
      }),
    accepted: () => inspect("accepted", (s) => s.accepted),
    revert: (proposal: string) =>
      update((s) => {
        if (!Object.hasOwn(s.accepted, proposal))
          throw Error("Unknown feedback");
        const id = s.accepted[proposal];
        invalidate(s, [id]);
        log(s, "revert", "owner", [proposal, id]);
      }),
    remove: (id: string) =>
      update((s) => {
        if (!s.memory.some((m) => m.id === id)) throw Error("Unknown memory");
        invalidate(s, [id]);
        log(s, "remove", "owner", [id]);
      }),
    personality: (name: string, version?: number) =>
      inspect("personality", (s) => current(s, name, version)),
    preview: (id: string, turn: Turn) =>
      inspect("preview", (s) => {
        const proposal = s.proposals.find((x) => x.id === id);
        if (!proposal) throw Error("Unknown proposal");
        const p = current(s, proposal.agent);
        if (p.version !== proposal.base) throw Error("Stale proposal");
        return {
          agent: p.agent,
          voice: p.voice,
          base: p.version,
          before: adapt(p, turn),
          after: adapt({ ...p, settings: proposal.settings }, turn),
        };
      }),
    proposals: () => inspect("proposals", (s) => s.proposals),
    review: (id: string, approve: boolean) =>
      update((s) => {
        const proposal = s.proposals.find((x) => x.id === id);
        if (!proposal) throw Error("Unknown proposal");
        s.proposals = s.proposals.filter((x) => x.id !== id);
        log(s, approve === true ? "approve style" : "reject style", "owner", [
          id,
        ]);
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
        log(s, "survey " + options.mode);
        s.ballots = previous;
        if (added) s.surveyUpdated = Date.now();
        return { added };
      });
    },
    shareSurvey: (readers: string[]) =>
      update((s) => {
        if (
          !Array.isArray(readers) ||
          readers.some((name) => !["commander", "support"].includes(name))
        )
          throw Error("Unsupported survey audience");
        readers.forEach(profile);
        log(s, "survey permissions");
        s.surveyReaders = readers;
      }),
    surveyStatus: () =>
      inspect("survey status", (s) => {
        return {
          updated: s.surveyUpdated,
          readers: s.surveyReaders,
          findings: findings(s.ballots),
        };
      }),
    deleteSurvey: () =>
      update((s) => {
        log(s, "delete survey");
        s.ballots = {};
        s.surveyReaders = [];
        delete s.surveyUpdated;
      }),
    backup: () =>
      inspect("backup", (s) => encryptString(JSON.stringify(s), key)),
    verify: (ciphertext: string) => {
      const state = decode(ciphertext);
      return { workspace, schema: state.schema, records: state.memory.length };
    },
    restore: (ciphertext: string) =>
      update((s) => {
        const restored = decode(ciphertext);
        delete s.surveyUpdated;
        const audit = s.audit;
        Object.assign(s, restored, { audit });
        log(s, "restore");
      }),
  };
}
