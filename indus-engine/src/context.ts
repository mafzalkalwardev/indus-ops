import type { openIntelligence } from "./intelligence";
import type { Turn } from "./personality";

type Worker = ReturnType<ReturnType<typeof openIntelligence>["agent"]>;
export type AdaptiveContext = ReturnType<Worker["context"]>;

// The host binds the trusted workspace, agent and audience. No tools, grants,
// file handles or model credentials are included in the inference request.
export function composeLocalRequest(worker: Worker, turn: Turn) {
  const { schema, system, untrusted, expression } = worker.context(turn);
  return {
    schema,
    expression,
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: JSON.stringify({
          untrustedEvidence: untrusted,
          request: turn.text,
        }),
      },
    ] as const,
  };
}
