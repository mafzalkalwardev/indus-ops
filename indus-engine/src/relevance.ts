import type { Memory, MemoryInput } from "./intelligence";
import type { Turn } from "./personality";

const types = [
  "person",
  "business",
  "project",
  "agent",
  "task",
  "goal",
  "decision",
  "event",
  "tool",
  "preference",
  "lesson",
] as const;
type Entity = { type: (typeof types)[number]; name: string };
export type Evidence = {
  // A claim is single-valued within the workspace and task.
  claim?: string;
  thread?: string;
  task?: Turn["task"];
  derivedFrom?: string[];
  edge?: { from: Entity; relation: string; to: Entity };
  outcome?: {
    project: string;
    planned: number;
    actual: number;
    metric: string;
    strategy: string;
    problem?: string;
    direction: "higher" | "lower";
  };
};
function label(value: unknown) {
  return typeof value === "string" && !!value.trim() && value.length <= 160;
}
function exact(obj: object, allowed: string[]) {
  return Object.keys(obj).every((key) => allowed.includes(key));
}
function entity(e: Entity) {
  return (
    e && exact(e, ["type", "name"]) && types.includes(e.type) && label(e.name)
  );
}
export function validateEvidence(m: MemoryInput) {
  if (m.thread !== undefined && (!label(m.thread) || m.kind !== "conversation"))
    throw Error("Invalid thread");
  const { edge, outcome, derivedFrom, claim, task } = m;
  if (
    (edge !== undefined &&
      (!edge ||
        !exact(edge, ["from", "to", "relation"]) ||
        !entity(edge.from) ||
        !entity(edge.to) ||
        !label(edge.relation))) ||
    (claim !== undefined && !label(claim)) ||
    (task !== undefined &&
      !["technical", "decision", "report", "chat"].includes(task)) ||
    (derivedFrom !== undefined &&
      (!Array.isArray(derivedFrom) ||
        !derivedFrom.length ||
        !derivedFrom.every(label))) ||
    (outcome !== undefined &&
      (!outcome ||
        !exact(outcome, [
          "project",
          "planned",
          "actual",
          "metric",
          "strategy",
          "problem",
          "direction",
        ]) ||
        !label(outcome.project) ||
        !label(outcome.metric) ||
        !label(outcome.strategy) ||
        !Number.isFinite(outcome.planned) ||
        !Number.isFinite(outcome.actual) ||
        !["higher", "lower"].includes(outcome.direction) ||
        (outcome.problem !== undefined && !label(outcome.problem))))
  )
    throw Error("Invalid evidence");
}

const normalize = (s: string) =>
  s.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");
// Local concept expansion, deterministic and independent of the inference provider.
const concepts = [
  ["concise", "shorter", "short", "brief", "succinct", "brevity"],
  ["report", "reports", "summary", "summaries", "briefing", "update"],
  ["objective", "goal", "goals", "target", "ambition"],
  ["priority", "priorities", "focus"],
  ["deadline", "due", "milestone"],
  ["revenue", "sales", "income"],
  ["cost", "spend", "expense", "budget"],
  ["problem", "incident", "failure", "issue"],
  ["decision", "choice", "decisions"],
  ["pronunciation", "pronounce", "phonetic"],
  ["customer", "client", "customers"],
  ["detailed", "depth", "detail", "thorough"],
  ["humor", "humour", "joke"],
];
const stop = new Set(
  "the and a an is are was it how about please what do i we to in of my for me you can tell this that".split(
    " ",
  ),
);
function terms(s: string) {
  return new Set(
    (normalize(s).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !stop.has(w)),
  );
}
function claim(m: MemoryInput) {
  return (
    m.claim ||
    (["preference", "feedback"].includes(m.kind) &&
    ["concise", "detailed"].includes(m.text)
      ? "response length"
      : m.kind === "language"
        ? "language"
        : "")
  );
}
export function conflicts(a: MemoryInput, b: MemoryInput) {
  return (
    !!claim(a) &&
    normalize(claim(a)) === normalize(claim(b)) &&
    a.task === b.task &&
    normalize(a.text) !== normalize(b.text)
  );
}
export function duplicate(a: MemoryInput, b: MemoryInput) {
  const key = (m: MemoryInput) =>
    JSON.stringify([
      m.kind,
      normalize(m.text),
      m.classification,
      m.claim,
      m.task,
      m.edge,
      m.outcome,
      m.thread,
      m.derivedFrom,
      [...m.readers].sort(),
      m.expiresAt,
      m.provenance,
      m.confidence,
    ]);
  return key(a) === key(b);
}
function nodes(m: Memory) {
  return m.edge
    ? [m.edge.from, m.edge.to].map((e) => e.type + ":" + normalize(e.name))
    : [];
}
// Trusted local adapter only. Never persist vectors or embed records before authorization.
export type LocalEncoder = (text: string) => readonly number[];
function unit(values: readonly number[]) {
  const length = Math.sqrt(values.reduce((n, v) => n + v * v, 0));
  if (!Number.isFinite(length) || !length) return [];
  return values.map((v) => v / length);
}
export function rank(
  allowed: Memory[],
  turn: Turn,
  agent: string,
  encode?: LocalEncoder,
) {
  const candidates = allowed.filter(
    (m) => m.kind !== "conversation" && (!m.task || m.task === turn.task),
  );
  const query = terms(turn.text + " " + (turn.task ?? ""));
  const related = new Set(
    concepts.filter((group) => group.some((w) => query.has(w))).flat(),
  );
  const vector = encode && candidates.length ? unit(encode(turn.text)) : [];
  const scores = candidates.map((m) => {
    const fields = [
      m.text,
      m.kind,
      m.claim ?? "",
      m.edge?.from.name ?? "",
      m.edge?.relation ?? "",
      m.edge?.to.name ?? "",
      m.outcome?.project ?? "",
      m.outcome?.metric ?? "",
      m.outcome?.problem ?? "",
    ];
    let match = 0;
    if (encode && vector.length) {
      const other = unit(encode(m.text));
      if (other.length === vector.length) {
        const similarity = vector.reduce((n, v, i) => n + v * other[i], 0);
        if (similarity >= 0.78) match += similarity * 4;
      }
    }
    for (const word of terms(fields.join(" ")))
      match += query.has(word) ? 4 : related.has(word) ? 2 : 0;
    if (m.task && ["preference", "feedback", "instruction"].includes(m.kind))
      match += 2;
    const recency =
      1 / (1 + Math.max(0, Date.now() - m.updated) / 86400000 / 30);
    const bonus =
      recency +
      m.confidence * 2 +
      (m.readers.length === 1 && m.readers[0] === agent ? 1 : 0);
    return { m, match, bonus };
  });
  const neighbors = new Set(
    scores.filter((x) => x.match).flatMap((x) => nodes(x.m)),
  );
  const ranked = scores
    .map((x) => ({
      ...x,
      score: x.match
        ? x.match + x.bonus
        : nodes(x.m).some((n) => neighbors.has(n))
          ? 0.5 + x.bonus
          : 0,
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const memory = [];
  let budget = 6000;
  for (const { m } of ranked) {
    const { readers, derivedFrom, ...record } = m;
    const item = {
      ...record,
      disputed: candidates.some((other) => conflicts(m, other)),
    };
    const size = JSON.stringify(item).length;
    if (size > budget) continue;
    memory.push(item);
    budget -= size;
    if (memory.length === 6) break;
  }
  return memory;
}

export function strategy(memory: Memory[], project: string) {
  if (!label(project)) throw Error("Specify a project");
  const timeline = memory.filter(
    (m) =>
      m.outcome?.project === project ||
      [m.edge?.from, m.edge?.to].some(
        (e) => e?.type === "project" && e.name === project,
      ),
  );
  const problems = new Map<string, string[]>();
  const comparisons = timeline.flatMap((m) => {
    const o = m.outcome;
    if (
      !o ||
      !["verified", "owner-confirmed"].includes(m.classification) ||
      timeline.some((x) => conflicts(m, x))
    )
      return [];
    if (o.problem)
      problems.set(o.problem, [...(problems.get(o.problem) ?? []), m.id]);
    const delta = o.actual - o.planned;
    return [
      {
        ...o,
        id: m.id,
        delta,
        met: o.direction === "higher" ? delta >= 0 : delta <= 0,
      },
    ];
  });
  return {
    timeline,
    comparisons,
    recommendations: [
      ...[...problems]
        .filter(([, ids]) => ids.length >= 2)
        .map(([problem, evidence]) => ({ review: problem, evidence })),
      ...comparisons
        .filter((c) => c.met)
        .map((c) => ({ consider: c.strategy, evidence: [c.id] })),
    ],
  };
}
