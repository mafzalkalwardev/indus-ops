import type { Express, RequestHandler } from "express";
import { openIntelligence } from "@indus/engine";

export function registerAdaptive(
  app: Express,
  requireOwner: RequestHandler,
  root: string,
  key: Buffer,
  invalidateWorkspace?: (workspace: string) => void,
) {
  const open = (workspace: string) => openIntelligence(root, workspace, key);
  app.use(["/api/owner/adaptive", "/api/owner/survey"], (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/api/owner/survey", requireOwner, (_req, res) => {
    const findings = open("personal")
      .surveyStatus()
      .findings.map((f) => ({
        ...f,
        label: "Anonymous observation · uncertain",
        statement: f.topic + " — " + f.stance,
      }));
    res.json({ findings });
  });
  app.post("/api/owner/survey", requireOwner, (_req, res) => {
    res
      .status(410)
      .json({
        error:
          "Use the protected local ballot importer. Free-text findings cannot establish independent support.",
      });
  });

  // Select actions explicitly. Never make the host capability itself dispatchable.
  app.post("/api/owner/adaptive", requireOwner, (req, res) => {
    try {
      const {
        workspace,
        action,
        agent,
        input,
        id,
        approve,
        version,
        turn,
        project,
      } = req.body;
      const v = open(workspace);
      function execute() {
        switch (action) {
          case "list":
            return v.list();
          case "save":
            return v.save(input, id);
          case "remove":
            return v.remove(id);
          case "consolidate":
            return v.consolidate(input);
          case "conflicts":
            return v.conflicts();
          case "strategy":
            return v.strategy(project);
          case "context":
            return v.agent(agent).context(turn);
          case "feedback":
            return v.feedback(input);
          case "pending":
            return v.pending();
          case "decide":
            return v.decide(id, approve);
          case "accepted":
            return v.accepted();
          case "revert":
            return v.revert(id);
          case "personality":
            return v.personality(agent, version);
          case "propose":
            return v.agent(agent).propose(input);
          case "preview":
            return v.preview(id, turn);
          case "proposals":
            return v.proposals();
          case "review":
            if (typeof approve !== "boolean") throw Error();
            return v.review(id, approve);
          case "rollback":
            return v.rollback(agent, version);
          case "audit":
            return v.audit();
          case "export":
            return v.export();
          case "surveyStatus":
            return v.surveyStatus();
          case "shareSurvey":
            return v.shareSurvey(input);
          case "deleteSurvey":
            if (approve !== true) throw Error();
            return v.deleteSurvey();
          default:
            throw Error();
        }
      }
      const result = execute();
      if (["save","remove","consolidate","feedback","decide","revert","review","rollback","shareSurvey","deleteSurvey"].includes(action))
        invalidateWorkspace?.(workspace);
      res.json({ result: result ?? null });
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "EEXIST") {
        res
          .status(409)
          .json({
            error: "Workspace busy. Retry after the current operation.",
          });
        return;
      }
      res
        .status(400)
        .json({
          error:
            "Adaptive request rejected. Check workspace, evidence and review state.",
        });
    }
  });
}
