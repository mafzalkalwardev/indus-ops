const el = (id) => document.getElementById(id);
const ids = Object.keys(agentPalette);
const rooms = {
  agency: "INDUS Web Agency",
  "carrier-directory": "Carrier Directory",
  transports: "INDUS Transports LLC",
  personal: "Muhammad Afzal",
};
const pages = {
  intelligence: "Personality",
  overview: "Agent fleet",
  executive: "Executive briefing",
  missions: "Mission control",
  board: "Boardroom",
  business: "Workspaces",
  workflows: "Workflow builder",
  models: "Models & hardware",
  services: "Integrations",
  alerts: "Notifications",
  memory: "Memory",
  voice: "Voice studio",
  inbox: "Approvals",
  instruct: "Instructions",
};
const opt = (v, label = v) =>
  `<option value="${esc(v)}">${esc(label)}</option>`;
const choices = (arr) => arr.map((v) => opt(v)).join("");
const roomOptions = Object.entries(rooms)
  .map(([id, name]) => opt(id, name))
  .join("");
const btn = (id, label) => `<button class="ghost" id="${id}">${label}</button>`;
const pane = (title, body) =>
  `<article class="hq"><h2>${title}</h2>${body}</article>`;
const row = (a, b) =>
  `<div class="rowline"><span>${esc(a)}</span><b>${esc(b ?? "Unavailable")}</b></div>`;
const post = (path, data, method = "POST") =>
  api(path, { method, body: JSON.stringify(data) });
const optional = async (path) => {
  try {
    return await api(path);
  } catch (e) {
    if (e.status === 401 || e.status === 403) throw e;
    return null;
  }
};
function paletteDialog() {
  if (!el("out") || el("commands")) return;
  const d = document.createElement("dialog");
  d.id = "commands";
  d.setAttribute("aria-label", "Search headquarters");
  d.innerHTML =
    '<input aria-label="Search pages and agents" placeholder="Search pages and agents"><div></div><form method="dialog"><button>Close</button></form>';
  app.append(d);
  const input = d.querySelector("input"),
    results = d.querySelector("div");
  const local = [
    ...app.querySelectorAll("main h2,main .rowline,main #memories p"),
  ].filter((n) => !n.hidden);
  input.oninput = () => {
    results.replaceChildren();
    for (const [key, label] of [
      ...Object.entries(pages),
      ...ids.map((id) => ["@" + id, "Fleet · " + id]),
    ]) {
      if (!label.toLowerCase().includes(input.value.toLowerCase())) continue;
      const b = document.createElement("button");
      b.className = "ghost";
      b.textContent = label;
      b.onclick = () => {
        d.close();
        if (key.startsWith("@")) {
          selected = key.slice(1);
          navigate("overview");
        } else navigate(key);
      };
      results.append(b);
    }
    if (input.value.trim())
      for (const n of local
        .filter((n) =>
          n.textContent.toLowerCase().includes(input.value.toLowerCase()),
        )
        .slice(0, 8)) {
        const b = document.createElement("button");
        b.className = "ghost";
        b.textContent = "On this page · " + n.textContent.slice(0, 90);
        b.onclick = () => {
          d.close();
          n.scrollIntoView({ block: "center" });
          n.tabIndex = -1;
          n.focus();
        };
        results.append(b);
      }
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter") results.querySelector("button")?.click();
  };
  d.onclose = () => d.remove();
  input.oninput();
  d.showModal();
}
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    paletteDialog();
  }
});
let selected = "commander";
function fleetView() {
  const room = el("neural-room");
  room.innerHTML = `<div class="bar"><h2>Neural fleet</h2>${btn("minus", "−")}${btn("fit", "Center")}${btn("plus", "+")}<select aria-label="Select agent" id="pickAgent">${choices(ids)}</select></div><div id="mapbox" tabindex="0" aria-label="Scrollable agent network"></div><div id="agentInfo"></div><p>Gold links show outstanding assignments. Dashed links show dependencies. A brief pulse marks a newly received hub event.</p>`;
  const box = el("mapbox");
  let stats,
    zoom = 1,
    drag,
    events,
    previous = "",
    trace,
    latest = [];
  const compact = box.clientWidth < 710;
  const width = compact ? 474 : 1020,
    height = compact ? 972 : 690;
  const place = (id) => {
    if (compact) {
      if (id === "commander") return [237, 486];
      const i = ids.filter((x) => x !== "commander").indexOf(id);
      if (i < 3) return [79 + i * 158, 54];
      if (i < 9) return [395, 162 + (i - 3) * 129.6];
      if (i < 12) return [395 - (i - 9) * 158, 918];
      return [79, 810 - (i - 12) * 129.6];
    }
    if (id === "commander") return [510, 345];
    const i = ids.filter((x) => x !== "commander").indexOf(id);
    if (i < 6) return [95 + i * 166, 64];
    if (i < 9) return [925, 203 + (i - 6) * 142];
    if (i < 15) return [925 - (i - 9) * 166, 626];
    return [95, 487 - (i - 15) * 142];
  };
  function center() {
    const [x, y] = place(selected);
    box.scrollLeft =
      (x * box.firstChild.clientWidth) / width - box.clientWidth / 2;
    box.scrollTop =
      (y * box.firstChild.clientHeight) / height - box.clientHeight / 2;
  }
  function scale(delta) {
    zoom = Math.max(1, Math.min(3, zoom + delta));
    box.firstChild.style.width = zoom * 100 + "%";
    box.style.maxHeight = zoom === 1 ? "none" : "70vh";
    center();
  }
  el("minus").onclick = () => scale(-0.25);
  el("plus").onclick = () => scale(0.25);
  el("fit").onclick = () => scale(-3);
  box.onpointerdown = (e) => {
    if (e.pointerType === "mouse" && !e.target.closest("button")) {
      drag = [e.clientX + box.scrollLeft, e.clientY + box.scrollTop];
      box.setPointerCapture(e.pointerId);
    }
  };
  box.onpointermove = (e) => {
    if (drag) {
      box.scrollLeft = drag[0] - e.clientX;
      box.scrollTop = drag[1] - e.clientY;
    }
  };
  box.onlostpointercapture = () => (drag = null);
  function choose(id) {
    selected = id;
    render();
    center();
  }
  el("pickAgent").onchange = (e) => choose(e.target.value);
  box.onclick = (e) => {
    const b = e.target.closest("button");
    if (b) choose(b.dataset.id);
  };
  function render() {
    if (!room.isConnected) return;
    const steps = trace?.dispatches || [],
      active = steps.filter((t) =>
        ["waiting", "queued", "dispatching", "pending", "held"].includes(
          t.status,
        ),
      );
    const bot = (id) => latest.find((b) => b.id === id);
    const status = (id) => (bot(id) ? stateOf(bot(id)).label : "unavailable");
    const line = (a, b, style) => {
      const [x, y] = place(a),
        [u, v] = place(b);
      return `<line x1="${x}" y1="${y}" x2="${u}" y2="${v}" stroke="#345366" ${style}/>`;
    };
    const wires = ids
      .map((id) =>
        line(
          id,
          "commander",
          `data-link="${id}" class="${active.some((t) => t.bot_id === id) ? "active" : ""}"`,
        ),
      )
      .join("");
    const deps = steps
      .map((t) => {
        let arr;
        try {
          arr = JSON.parse(t.depends_json);
        } catch {
          return "";
        }
        return Array.isArray(arr)
          ? arr
              .map((i) => {
                const parent = steps.find(
                  (s) => s.workflow_id === t.workflow_id && s.step_index === i,
                );
                return parent &&
                  ids.includes(parent.bot_id) &&
                  ids.includes(t.bot_id)
                  ? line(
                      parent.bot_id,
                      t.bot_id,
                      'style="stroke:#90dfed" stroke-dasharray="4 5"',
                    )
                  : "";
              })
              .join("")
          : "";
      })
      .join("");
    const markup = `<svg viewBox="0 0 ${width} ${height}"><defs><pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#416075" opacity=".37"/></pattern></defs><rect width="100%" height="100%" fill="url(#dots)"/><g transform="${compact ? "translate(-273 141)" : ""}" stroke="#416477" fill="none"><circle cx="510" cy="345" r="176"/><circle cx="510" cy="345" r="143" stroke-dasharray="3 8"/><circle cx="510" cy="345" r="111" stroke="#ae945a"/></g>${wires + deps}${ids
      .map((id) => {
        const [x, y] = place(id);
        return `<foreignObject x="${x - 71}" y="${y - 48}" width="142" height="96"><button xmlns="http://www.w3.org/1999/xhtml" data-id="${id}" aria-pressed="${selected === id}" style="--accent:${agentPalette[id]}"><svg viewBox="-36 -36 72 72"><path d="${glyphs[id]}" fill="none" stroke="currentColor" stroke-width="4"/></svg>${id.toUpperCase()}<small>${status(id)}</small></button></foreignObject>`;
      })
      .join("")}</svg>`;
    if (previous !== markup) {
      const focus = document.activeElement?.dataset.id;
      box.innerHTML = markup;
      scale(0);
      previous = markup;
      if (focus) box.querySelector('[data-id="' + focus + '"]')?.focus();
    }
    el("pickAgent").value = selected;
    const b = bot(selected),
      usage = stats?.agents.find((a) => a.agent === selected);
    el("agentInfo").innerHTML =
      row(selected.toUpperCase(), status(selected)) +
      `<p>${esc(b?.lastSummary || b?.description || "No activity reported")} · ${usage?.workerMs != null ? usage.workerMs + " worker ms · " + usage.attempts + " attempts" : "Per-agent resources unavailable"}</p>` +
      steps
        .filter((t) => t.bot_id === selected)
        .map((t) => row(t.task, t.status))
        .join("") +
      (b ? `<a href="/bots/${selected}/">Open agent dashboard →</a>` : "");
  }
  let busy = false;
  return async (bots) => {
    latest = bots;
    render();
    if (busy) return;
    busy = true;
    try {
      [trace, stats] = await Promise.all([
        optional("/api/missions"),
        optional("/api/v2/workforce"),
      ]);
      render();
      const rows = trace?.events || [];
      if (events)
        for (const e of rows)
          if (!events.has(e.event_id) && ids.includes(e.bot_id)) {
            const wire = box.querySelector('[data-link="' + e.bot_id + '"]');
            if (wire) wire.style.stroke = "#90dfed";
            wire?.classList.add("flash");
            setTimeout(() => {
              if (wire) {
                wire.classList.remove("flash");
                wire.style.stroke = "";
              }
            }, 1800);
          }
      if (trace) events = new Set(rows.map((e) => e.event_id));
    } finally {
      busy = false;
    }
  };
}
function livePage(name) {
  shell(
    pages[name],
    '<div id="snapshot" role="status">Reading hub…</div>',
    name,
  );
  const target = el("snapshot");
  async function refresh() {
    const [fleet, m, v, ops] = await Promise.all(
      [
        "/api/overview",
        "/api/missions",
        "/api/voice",
        "/api/v1/operations?after=0",
      ].map(optional),
    );
    if (!target.isConnected) return;
    const assessments =
      name === "executive" ? await optional(assessmentURL) : null;
    const latest = assessments?.missions[0];
    const report = latest
      ? await optional(assessmentURL + "/" + encodeURIComponent(latest.id))
      : null;
    if (!target.isConnected) return;
    const board = fleet?.bots.some((b) => b.id === "scheduler" && b.online)
      ? await optional("/bots/scheduler/api/board")
      : null;
    const deadlines = board?.jobs
      .filter((j) => j.nextRun && j.status === "scheduled")
      .sort((a, b) => a.nextRun.localeCompare(b.nextRun))
      .slice(0, 6);
    if (!target.isConnected) return;
    const running = fleet?.bots.filter((b) => b.status === "running") || [];
    const security = fleet?.bots.find((b) => b.id === "security");
    const items = m?.audit || [];
    const notices = items
      .map((a) => row(a.at, a.actor + " · " + a.action))
      .join("");
    const alerts = pane(
      "Notification center",
      row("Pending approvals", fleet?.pending) +
        row("Security agent", security ? stateOf(security).label : null) +
        row("Emergency stop", m ? (m.emergency ? "ON" : "Off") : null) +
        '<a href="#inbox">Review approvals →</a>' +
        notices,
    );
    const active = ops?.missions.filter((t) =>
      ["planned", "dispatching", "queued"].includes(t.state),
    );
    const host = m?.host;
    const system = pane(
      "Host health",
      row("CPU cores", host?.cpuCount) +
        row("Load average", host?.load?.join(" / ")) +
        row(
          "RAM available",
          host?.memory &&
            host.memory.availableMb + " MB / " + host.memory.totalMb + " MB",
        ) +
        row("Disk free", host?.disk && host.disk.freeGb + " GB") +
        row(
          "Scheduler",
          fleet?.paused
            ? "Paused"
            : fleet?.bots.find((b) => b.id === "scheduler" && b.online)
              ? "Online"
              : "Unavailable",
        ),
    );
    const health = pane(
      "Service availability",
      row("Operations v1", ops ? "Connected" : "Unavailable") +
        row(
          "English voice assets",
          v?.health
            ? v.health.kokoroReady || v.health.commanderReferenceReady
              ? "Detected · inference unverified"
              : "Missing"
            : null,
        ) +
        row("External integrations", null),
    );
    target.innerHTML =
      `<p class="sub">Fleet-wide · ${new Date().toLocaleString()} · ${[fleet, m, v, ops].filter(Boolean).length}/4 sources connected</p>` +
      (name === "alerts"
        ? alerts
        : pane(
            "Daily executive briefing",
            `<div class="split">${[
              ["Open missions · latest 20", active?.length],
              ["Running agents", fleet ? running.length : null],
              ["Pending decisions", fleet?.pending],
            ]
              .map(
                ([k, n]) =>
                  `<div class="step">${k}<span class="metric">${n ?? "—"}</span></div>`,
              )
              .join(
                "",
              )}</div><p>${esc(running.map((b) => b.name).join(" · ") || "No active agents reported.")} </p><a href="#missions">Review missions →</a>` +
              (active || [])
                .map((t) =>
                  row(
                    "#" + t.id + " · " + t.state,
                    t.verified + " / " + t.total + " verified",
                  ),
                )
                .join(""),
          ) +
          `<div class="grid">${system + health}</div>` +
          pane(
            "Upcoming scheduler deadlines",
            deadlines
              ?.map((j) => row(j.botId + " · " + j.task, j.nextRun))
              .join("") ||
              (board ? "No upcoming jobs" : "Scheduler unavailable"),
          ) +
          pane(
            "Latest owner-wide assessment",
            report ? evidence(report) : "No business assessment available",
          ) +
          alerts);
  }
  refresh();
  timer = setInterval(() => {
    if (!document.hidden) refresh();
  }, 15000);
}
const base = (w) => "/api/v1/workspaces/" + encodeURIComponent(w);
async function records(w) {
  const data = await api(
    "/api/owner/memory?workspace=" + encodeURIComponent(w),
  );
  if (data.workspace !== w || data.records.some((r) => r.workspace !== w))
    throw Error("Workspace mismatch");
  return data.records;
}
function saveRecord(workspace, title, body, kind = "work") {
  if (!body.trim() || body.length > 4000)
    throw Error("Enter 1–4000 characters.");
  return post("/api/owner/memory", {
    workspace,
    title,
    body,
    kind,
    confidence: 1,
    provenance: "owner-panel",
  });
}
function workspacePage(name, paint) {
  shell(
    pages[name],
    `<label>Workspace<select id="room">${roomOptions}</select></label><section class="hq" id="desk"></section>`,
    name,
  );
  const picker = el("room");
  function load() {
    const w = picker.value,
      desk = el("desk").cloneNode(false);
    el("desk").replaceWith(desk);
    desk.innerHTML = '<p role="status">Loading workspace…</p>';
    paint(w, desk, load).catch((e) => {
      desk.textContent = "Unavailable. " + e.message;
    });
  }
  picker.onchange = load;
  load();
}
async function business(w, desk, reload) {
  const [notes, daily, tools] = await Promise.all([
    records(w),
    optional(base(w) + "/daily"),
    optional("/api/v2/workspaces/" + w + "/tools"),
  ]);
  if (!desk.isConnected) return;
  const categories = [
    "Project",
    "Task",
    "Metric",
    "Agent",
    "Integration",
    "Report",
    "Approval request",
    "Deadline",
  ];
  desk.innerHTML = `<div class="eyebrow">Private owner records</div><h2>${rooms[w]}</h2><p>Owner-entered records only. Fleet-wide missions and approval queues are excluded.</p><div class="split">${categories
    .map((k) => {
      const list = notes.filter((r) => r.title === k);
      return `<div class="step"><b>${k} · ${list.length}</b>${list.map((r) => `<p>${esc(r.body)}</p>`).join("")}</div>`;
    })
    .join(
      "",
    )}</div><label>Record type<select id="category">${choices(categories)}</select></label><label>Details<textarea maxlength="4000" id="details"></textarea></label>${btn("addRecord", "Save private record")}<h2>Daily plan · preview only</h2>${daily?.plan.map((r) => row(r.agent + " · " + r.task, r.time + " " + r.timeZone + " · " + r.permission)).join("") || "Schedule API unavailable"}`;
  desk.insertAdjacentHTML(
    "beforeend",
    "<h2>Read-only integrations</h2>" +
      (tools?.tools
        .filter((t) => t.input.workspace === w)
        .map((t) =>
          row(
            t.agent + " · " + t.name,
            (t.configured && t.registered ? "Configured" : "Disconnected") +
              " · " +
              t.permission +
              " · " +
              t.lastResult,
          ),
        )
        .join("") || "Tool catalog unavailable"),
  );
  el("addRecord").onclick = async () => {
    await saveRecord(w, el("category").value, el("details").value);
    if (desk.isConnected) reload();
  };
}
async function workflow(w, desk) {
  const [daily, notes] = await Promise.all([
    optional(base(w) + "/daily"),
    records(w),
  ]);
  if (!desk.isConnected) return;
  const tasks = daily?.plan || [];
  desk.innerHTML = `<h2>Workflow builder</h2><p>Design only. Saving a preview changes the time used by any previously armed lab schedule.</p><div class="split"><label>Trigger<select id="trigger">${choices(["Manual", "Daily"])}</select></label><label>Schedule time<input type="time" id="clock" value="09:00"></label><label>Agent task<select id="template">${tasks.map((t, i) => opt(i, t.agent + " · " + t.task)).join("") || choices(ids.map((a) => a + " · instruct"))}</select></label><label>Condition<select id="condition">${choices(["Always", "Previous step succeeded", "Previous step failed"])}</select></label><label>Depends on<select id="dependency">${opt(0, "Trigger")}</select></label><label>Retries<input id="retries" type="number" min="0" max="3" value="0"></label><label>On failure<select id="fault">${choices(["Stop", "Request owner review"])}</select></label></div><div class="bar">${btn("append", "Add task")}${btn("gate", "Add approval")}${btn("undo", "Undo")}</div><div id="graph" class="bar"></div><p id="dry" role="status"></p>${btn("validate", "Validate & preview")}${btn("draft", "Save draft")}<h2>Schedule preferences</h2><p>Only the selected catalog task and time can be saved as a backend preview.</p>${btn("schedule", "Save daily preview")}<p id="scheduled"></p><h2>Draft history</h2><div id="versions">${
    notes
      .filter((r) => r.title === "Workflow draft")
      .map((r) => row(r.createdAt, r.body))
      .join("") || "No saved drafts."
  }</div>`;
  const steps = [];
  function draw() {
    el("graph").innerHTML = steps
      .map(
        (s, i) =>
          `<div class="step"><b>${i + 1} · ${esc(s.task)}</b><p>${esc(s.from || "Trigger")} → ${esc(s.condition)} · ${s.retries} retries · ${esc(s.fault)}</p></div>`,
      )
      .join("");
    el("dependency").innerHTML =
      opt(0, "Trigger") +
      steps.map((s, i) => opt(i + 1, "Step " + (i + 1))).join("");
    el("dependency").value = steps.length;
    el("dry").textContent = "";
  }
  function add(gate) {
    const from = +el("dependency").value,
      retries = +el("retries").value,
      condition = el("condition").value;
    if (
      !Number.isInteger(retries) ||
      retries < 0 ||
      retries > 3 ||
      (!from && condition !== "Always") ||
      steps.length >= 15
    )
      throw Error(
        "Use 0–3 retries, at most 15 nodes and a preceding step for conditions.",
      );
    steps.push({
      task: gate ? "Owner approval" : el("template").selectedOptions[0].text,
      condition,
      from,
      retries: gate ? 0 : retries,
      fault: el("fault").value,
    });
    draw();
  }
  el("append").onclick = async () => add(false);
  el("gate").onclick = async () => add(true);
  el("undo").onclick = () => {
    steps.pop();
    draw();
  };
  function preview() {
    if (
      !steps.length ||
      !el("clock").value ||
      !steps.some((s) => s.task !== "Owner approval")
    )
      throw Error("Choose a time and add an agent task.");
    const text =
      el("trigger").value +
      (el("trigger").value === "Daily" ? " " + el("clock").value : "") +
      " → " +
      steps
        .map(
          (s, i) =>
            i +
            1 +
            ". " +
            s.task +
            " after " +
            (s.from || "trigger") +
            " · " +
            s.condition +
            " · retries " +
            s.retries +
            " · " +
            s.fault,
        )
        .join(" → ");
    el("dry").textContent = "Dry run only · " + text;
    return text;
  }
  el("validate").onclick = async () => preview();
  el("draft").onclick = async () => {
    const text = preview();
    await saveRecord(w, "Workflow draft", text);
    if (desk.isConnected)
      el("versions").insertAdjacentHTML("afterbegin", row("Saved draft", text));
  };
  function showTiming() {
    const t = tasks[el("template").value];
    if (!t) return;
    el("clock").value = t.time;
    el("scheduled").textContent =
      t.timeZone + " · " + t.permission + " · priority " + t.priority;
  }
  el("template").onchange = showTiming;
  showTiming();
  el("schedule").disabled = !tasks.length;
  el("schedule").onclick = async () => {
    const t = tasks[el("template").value];
    const time = el("clock").value;
    if (!time) throw Error("Choose a valid time.");
    if (
      !confirm(
        "Save " +
          t.task +
          " at " +
          time +
          " " +
          t.timeZone +
          " for " +
          rooms[w] +
          "? Any armed lab schedule may use this time.",
      )
    )
      return;
    const result = await post(
      base(w) + "/daily/" + encodeURIComponent(t.id),
      {
        time: el("clock").value,
        timeZone: t.timeZone,
        priority: t.priority,
        notifyAfterFailures: t.notifyAfterFailures,
        permission: "preview",
      },
      "PUT",
    );
    if (result.ok) {
      t.time = time;
      t.permission = "preview";
    }
    if (desk.isConnected && tasks[el("template").value] === t)
      el("scheduled").textContent =
        result.ok && result.active === false
          ? "Preview saved · " + t.timeZone + " · lab activation unknown"
          : "Unverified";
  };
}
function missionTools() {
  const section = document.createElement("section");
  section.className = "hq";
  app.querySelector("main").prepend(section);
  section.innerHTML = `<h2>Mission control</h2><p>Owner planning · Commander opens missions. Pause and resume below affect the entire scheduler.</p><label>Objective<textarea maxlength="3000" id="objective"></textarea></label><div class="split"><label>Proposed lead<select id="lead">${choices(ids)}</select></label><label>Priority<select id="priority">${choices(["Normal", "High", "Urgent", "Low"])}</select></label></div><div class="bar">${btn("savePlan", "Save personal plan")}${btn("requestPlan", "Request Commander review")}<a href="#inbox">Approval checkpoints →</a></div><p id="planStatus" role="status"></p><div id="reports">Reading mission reports…</div>`;
  function plan() {
    const text = el("objective").value.trim();
    if (!text) throw Error("Enter an objective.");
    return (
      el("priority").value +
      " · Proposed lead " +
      el("lead").value +
      " · " +
      text
    );
  }
  el("savePlan").onclick = async () => {
    const status = el("planStatus");
    await saveRecord("personal", "Mission plan", plan());
    status.textContent = "Saved to personal memory. No job queued.";
  };
  el("requestPlan").onclick = async () => {
    const status = el("planStatus"),
      message = plan();
    if (!confirm("Send this objective as an instruction to Commander?")) return;
    const r = await post("/api/instruct", {
      botId: "commander",
      message:
        "Review this mission proposal. Return a plan for owner approval. " +
        message,
    });
    status.textContent = r.id
      ? "Instruction job " + r.id + " queued. Mission creation unverified."
      : "No acknowledgment";
  };
  const reports = el("reports"),
    refreshAssessment = assessmentPanel(section);
  async function update() {
    const ops = await optional("/api/v1/operations?after=0");
    if (!reports.isConnected) return;
    if (!ops) {
      reports.textContent =
        "Live report API unavailable. See recorded workflows below.";
      return;
    }
    const html =
      ops.missions
        .map(
          (m) =>
            `<h2>#${m.id} · ${esc(m.state)}</h2><progress aria-label="Verified steps" max="${m.total || 1}" value="${m.verified}"></progress><p>${m.verified}/${m.total} verified · ${m.failures} failures · ${esc(m.updated_at)}</p><div class="bar">${m.steps.map((t) => `<div class="step"><b>${esc(t.agent)} · ${esc(t.task)}</b><p>${esc(t.status)} · ${t.verified ? "Evidence recorded" : "Unverified"} · ${t.attempts} attempts</p></div>`).join("")}</div><button class="ghost" data-replay="${m.id}">Replay recorded steps</button><div role="status"></div>`,
        )
        .join("") || "No persisted mission reports.";
    if (reports.dataset.snapshot === html) return;
    reports.dataset.snapshot = html;
    reports.innerHTML = html;
    reports.querySelectorAll("[data-replay]").forEach(
      (b) =>
        (b.onclick = async () => {
          const r = await api("/api/v1/missions/" + b.dataset.replay),
            out = b.nextElementSibling;
          out.textContent = "Recorded updates only";
          b.disabled = true;
          for (const s of [...r.steps].sort((a, b) =>
            a.updatedAt.localeCompare(b.updatedAt),
          )) {
            if (!out.isConnected) return;
            out.insertAdjacentHTML(
              "beforeend",
              row(s.updatedAt, s.agent + " · " + s.status),
            );
            await new Promise((resolve) => setTimeout(resolve, 450));
          }
          b.disabled = false;
        }),
    );
  }
  update();
  refreshAssessment();
  timer = setInterval(() => {
    if (!document.hidden) {
      update();
      refreshAssessment();
    }
  }, 5000);
}
function boardroom() {
  shell(
    pages.board,
    pane(
      "Commander · chair",
      `<p>Text-only meeting. Invite agents to review the agenda one at a time. Queued instructions cannot be recalled here. Replies stay on agent dashboards.</p><label>Agenda<textarea maxlength="1800" id="agenda"></textarea></label><div class="bar">${ids.map((id) => `<label><input type="checkbox" data-member="${id}" ${id === "commander" ? "checked disabled" : ""}><svg width="24" height="24" viewBox="-38 -38 76 76" stroke="${agentPalette[id]}" stroke-width="4" fill="none"><path d="${glyphs[id]}"/></svg>${id}</label>`).join("")}</div><div class="bar">${btn("begin", "Open meeting")}${btn("nextSpeaker", "Invite next")}${btn("interrupt", "Interrupt")}</div><p id="speaker" role="status"></p><div id="minutes"></div><label>Record<select id="entry">${choices(["Owner", "Decision", "Action item", "Summary"])}</select></label><label>Text<textarea id="message" maxlength="1000"></textarea></label>${btn("record", "Add to transcript")}${btn("saveMeeting", "Save personal minutes")}`,
    ),
    "board",
  );
  const invitations = new Map();
  el("minutes").insertAdjacentHTML(
    "beforebegin",
    '<div id="invites"></div><p id="boardAudio" role="status">Checking voice…</p>' +
      btn("readAgenda", "Read agenda as Commander") +
      '<audio id="boardPlayer"></audio>',
  );
  const player = el("boardPlayer"),
    read = el("readAgenda"),
    notice = el("boardAudio");
  let audioGeneration = 0,
    busy = false;
  let fleetSpeech;
  const fleetPanel = document.createElement("article");
  fleetPanel.hidden = true;
  fleetPanel.className = "hq";
  fleetPanel.innerHTML = '<h2>Fleet speech</h2><label>Mission ID <input id="speechMission" type="number" min="1"></label>' +
    btn("loadSpeech", "Find briefings") + '<div id="pendingSpeech"></div>' +
    btn("allowSpeech", "Allow selected briefings") + '<p id="speechStatus" role="status"></p>' +
    '<meter id="speechLevel" aria-label="Audio level" max="0.25" value="0"></meter><div id="speechTranscript"></div>';
  notice.closest("article").after(fleetPanel);
  let selectedMission;
  optional("/api/voice/live/status").then(async status => {
    if (!status || !fleetPanel.isConnected) return;
    const { LiveSession } = await import("/api/voice/live/client.mjs");
    if (!fleetPanel.isConnected) return;
    const state = el("speechStatus"), level = el("speechLevel");
    const allow = el("allowSpeech"), pending = el("pendingSpeech"), transcript = el("speechTranscript");
    fleetSpeech = new LiveSession(csrf, event => {
      if (event.type === "playing") {
        level.value = event.amplitude || 0;
        if (event.active) state.textContent = "Playing · " + event.agent;
      } else if (event.type === "sentence") {
        transcript.insertAdjacentHTML("beforeend", row(event.agent,event.text));
      } else if (event.type === "unavailable") {
        transcript.insertAdjacentHTML("beforeend", row("Text only", event.model + " unavailable"));
      } else if (event.type === "error") {
        state.textContent = event.reason;
      } else if (event.type === "playback") {
        state.textContent = "Briefing outcome · " + event.outcome;
      }
    }, () => ({agent:"commander", professional:true}));
    fleetPanel.hidden = false;
    allow.disabled = true;
    el("speechMission").oninput = () => { selectedMission = undefined; allow.disabled = true; pending.replaceChildren(); };
    el("loadSpeech").onclick = async () => {
      const mission = Number(el("speechMission").value);
      if (!Number.isSafeInteger(mission) || mission < 1) return;
      allow.disabled = true;
      pending.replaceChildren();
      const result = await optional("/api/voice/live/fleet/" + mission);
      if (!fleetPanel.isConnected || Number(el("speechMission").value) !== mission) return;
      selectedMission = mission;
      for (const speaker of result?.speakers || []) {
        const label = document.createElement("label");
        const select = document.createElement("input");
        select.type = "checkbox";
        select.value = speaker.agent;
        label.append(select, speaker.name + " · " + speaker.verified + " verified steps");
        pending.append(label);
      }
      allow.disabled = !result?.speakers.length;
      state.textContent = result?.speakers.length ? "Select up to five speakers. Commander opens the round."
        : "No verified specialist briefings.";
      if (result?.recent.length) state.textContent += " Last round · " + result.recent[0].state;
    };
    allow.onclick = async () => {
      const participants = [...pending.querySelectorAll("input:checked")].map(input => input.value);
      if (paused || busy || !selectedMission || participants.length < 1 || participants.length > 5) return;
      allow.disabled = true;
      busy = true;
      transcript.replaceChildren();
      state.textContent = "Preparing briefing";
      try {
        await fleetSpeech.turn({participants,mission:selectedMission});
      } finally {
        busy = false;
        allow.disabled = !selectedMission || !pending.querySelector("input");
      }
    };
  }).catch(report);
  read.disabled = true;
  function silence() {
    audioGeneration++;
    player.pause();
    fleetSpeech?.interrupt();
    player.onended?.();
    player.removeAttribute("src");
    notice.textContent = "Playback stopped";
  }
  leave = () => { silence(); fleetSpeech?.dispose(); };
  read.onclick = async () => {
    if (!agenda || paused || busy) return;
    const ticket = ++audioGeneration;
    busy = true;
    read.disabled = true;
    notice.textContent = "Preparing Commander audio…";
    try {
      const result = await post("/api/voice/speak", {
        agent: "commander",
        text: agenda,
        mood: "professional",
      });
      if (ticket !== audioGeneration) return;
      if (!result.spoken) {
        notice.textContent = result.reason || "No speech available";
        return;
      }
      for (const chunk of result.chunks) {
        if (!chunk.wavBase64 || ticket !== audioGeneration) continue;
        player.src = "data:audio/wav;base64," + chunk.wavBase64;
        await new Promise((done, fail) => {
          player.onplaying = () => {
            notice.textContent =
              chunk.kind === "speech"
                ? "Speaking · Commander · agenda playback"
                : "Pause";
          };
          player.onerror = () => fail(Error("Playback unavailable"));
          player.onended = done;
          player.play().catch(fail);
        });
      }
      if (ticket === audioGeneration)
        notice.textContent = "Agenda playback ended";
    } finally {
      busy = false;
      read.disabled = paused;
    }
  };
  const minutes = el("minutes"),
    speaker = el("speaker"),
    next = el("nextSpeaker");
  let queue = [],
    agenda = "",
    log = [],
    paused = false,
    inviting = false;
  const add = (who, text) => {
    log.push(who + ": " + text);
    minutes.insertAdjacentHTML("beforeend", row(who, text));
  };
  next.disabled = true;
  el("begin").onclick = () => {
    agenda = el("agenda").value.trim();
    if (!agenda) {
      speaker.textContent = "Enter an agenda.";
      return;
    }
    queue = [...app.querySelectorAll("[data-member]:checked")].map(
      (b) => b.dataset.member,
    );
    add("Agenda", agenda);
    speaker.textContent = "Chair · Commander";
    next.disabled = false;
    el("begin").disabled = true;
    app
      .querySelectorAll("[data-member],#agenda")
      .forEach((b) => (b.disabled = true));
  };
  next.onclick = async () => {
    if (!queue.length) return;
    const botId = queue[0];
    if (!confirm("Queue agenda review for " + botId + "?")) return;
    next.disabled = true;
    inviting = true;
    try {
      const r = await post("/api/instruct", {
        botId,
        message:
          (botId === "commander"
            ? "Chair this discussion and propose decisions: "
            : "Offer your specialist assessment: ") + agenda,
      });
      if (!r.id) throw Error("No job acknowledgment.");
      invitations.set(r.id, botId);
      add("Invitation · " + botId, "Job " + r.id + " queued");
      queue.shift();
      if (!paused)
        speaker.textContent = queue.length
          ? "Next · " + queue[0]
          : "All invitations queued";
    } finally {
      inviting = false;
      next.disabled = paused || !queue.length;
    }
  };
  el("interrupt").onclick = (e) => {
    paused = !paused;
    if (paused) silence();
    next.disabled = inviting || paused || !queue.length;
    e.target.textContent = paused ? "Resume" : "Interrupt";
    speaker.textContent = paused ? "Floor · Owner" : "Invitations resumed";
    add("Owner", paused ? "Interrupted" : "Resumed");
  };
  el("record").onclick = () => {
    if (el("message").value.trim()) add(el("entry").value, el("message").value);
    el("message").value = "";
  };
  el("saveMeeting").onclick = async () => {
    await saveRecord("personal", "Boardroom minutes", log.join("\n"));
    speaker.textContent = "Saved in personal memory";
  };
  async function activity() {
    const v = await optional("/api/voice");
    if (!minutes.isConnected) return;
    const ready = !!v?.health?.commanderReferenceReady;
    read.disabled = !ready || busy || paused || !agenda;
    if (!busy && !paused)
      notice.textContent = ready
        ? "Commander reference detected · playback on request"
        : "Text-only · Commander voice unavailable";
    if (invitations.size) {
      const board = await optional("/bots/scheduler/api/board");
      if (!minutes.isConnected) return;
      el("invites").innerHTML = [...invitations]
        .map(([id, agent]) =>
          row(
            agent + " · job " + id,
            board?.jobs.find((j) => j.id === id && j.botId === agent)?.status,
          ),
        )
        .join("");
    }
    for (const b of app.querySelectorAll("[data-member]"))
      b.parentElement.style.borderBottom = v?.health?.speaking?.includes(
        b.dataset.member,
      )
        ? "2px solid #8bd9cc"
        : "";
  }
  activity();
  timer = setInterval(activity, 4000);
}
async function personalities(w, desk, reload) {
  const data = await api(base(w) + "/intelligence");
  if (!desk.isConnected || data.workspace !== w) return;
  desk.innerHTML = `<h2>Presentation settings</h2><label>Agent<select id="persona">${data.personalities.map((p) => opt(p.agent, p.name)).join("")}</select></label><div id="traits"></div><h2>Proposals</h2><div id="proposals"></div><h2>Anonymized survey findings</h2><p>Thresholded observations only · uncertain</p>${data.survey.findings.map((f) => row(f.topic, f.stance)).join("") || "No released findings."}`;
  async function action(path, body) {
    await post(base(w) + path, body);
    if (desk.isConnected) reload();
  }
  function paint() {
    const p = data.personalities.find((p) => p.agent === el("persona").value);
    const prefix = "/personality/" + encodeURIComponent(p.agent);
    el("traits").innerHTML =
      `<p>Version ${p.version} · ${esc(p.voice.voiceId)}</p><div class="split">${Object.entries(
        p.settings,
      )
        .map(
          ([k, v]) =>
            `<label>${esc(k)}<input data-setting="${esc(k)}" type="number" min="0" max="100" value="${v}"></label>`,
        )
        .join("")}</div>${btn("propose", "Propose changes")}` +
      (p.version > 1
        ? `<label>Version history<select id="prior">${Array.from({ length: p.version - 1 }, (_, i) => opt(i + 1, "Version " + (i + 1))).join("")}</select></label>${btn("rollback", "Restore version")}`
        : "");
    el("propose").onclick = () =>
      action(prefix + "/proposals", {
        settings: Object.fromEntries(
          [...desk.querySelectorAll("[data-setting]")].map((i) => [
            i.dataset.setting,
            i.valueAsNumber,
          ]),
        ),
      });
    if (el("rollback"))
      el("rollback").onclick = () => {
        if (confirm("Restore these settings?"))
          return action(prefix + "/rollback", { version: +el("prior").value });
      };
  }
  el("persona").onchange = paint;
  paint();
  el("proposals").innerHTML =
    data.proposals
      .map(
        (p, i) =>
          row(
            p.agent,
            Object.entries(p.settings)
              .map(([k, v]) => k + " " + v)
              .join(" · "),
          ) +
          btn("accept" + i, "Approve") +
          btn("reject" + i, "Reject"),
      )
      .join("") || "No proposals.";
  data.proposals.forEach((p, i) => {
    for (const approve of [true, false])
      el((approve ? "accept" : "reject") + i).onclick = () =>
        action("/proposals/" + encodeURIComponent(p.id), { approve });
  });
}
async function infrastructure(name) {
  shell(
    pages[name],
    '<section id="infra" role="status">Reading local services…</section>',
    name,
  );
  const target = el("infra");
  const [m, v, ops] = await Promise.all(
    ["/api/missions", "/api/voice", "/api/v1/operations?after=0"].map(optional),
  );
  if (!target.isConnected) return;
  if (name === "models") {
    const h = m?.host,
      manager = m?.inferenceManager;
    target.innerHTML =
      pane(
        "Hardware",
        row("CPU cores", h?.cpuCount) +
          row("Available RAM", h?.memory && h.memory.availableMb + " MB") +
          row("Storage free", h?.disk && h.disk.freeGb + " GB") +
          row("GPU / VRAM", null) +
          row("Configured backend", manager?.backend) +
          row("Thread limit", manager?.threads) +
          row("Memory pressure", manager?.pressure) +
          row("Residency budget (MB)", manager?.residencyBudgetMb) +
          row("Concurrency", manager?.concurrency) +
          row("Context tokens", manager?.contextTokens) +
          row("Configured light model", manager?.models?.light) +
          row("Configured planner", manager?.models?.plan),
      ) +
      pane(
        "Model inventory",
        (v?.assets || [])
          .map((t) => row(t.id, t.present ? "File detected" : "Absent"))
          .join("") +
          row(
            "Voice workers speaking",
            v?.health?.speaking?.join(", ") || "None reported",
          ) +
          '<p>File presence does not verify offline inference. Model loading, active model sessions and model switching are unavailable.</p><a href="#voice">Configure approved voice selection →</a>',
      ) +
      pane(
        "Recorded inference",
        (m?.inference || [])
          .map((t) =>
            row(t.model, t.duration_ms + " ms · " + (t.ok ? "OK" : "Failed")),
          )
          .join("") || "No latency samples.",
      );
    return;
  }
  const services = [
    [
      "Assessment history",
      assessmentURL,
      await optional(assessmentURL),
      "Read · owner-approved assessments in Missions",
    ],
    ["Operations", "/api/v1/operations?after=0", ops, "Read dispatch reports"],
    [
      "Mission history",
      "/api/missions",
      m,
      "Read · scheduler control through Missions",
    ],
    ["Voice", "/api/voice", v, "Read · audition and configure in Voice"],
  ];
  target.innerHTML =
    pane(
      "Local services",
      "<p>Authenticated owner session · tests are read-only. External account grants, mode changes and revocation have no connected provider.</p>" +
        services
          .map(
            ([title, path, data, cap], i) =>
              row(title, data ? "Connected" : "Unavailable") +
              `<p>${cap}</p>${btn("probe" + i, "Test " + title)} <span id="connection${i}" role="status"></span>`,
          )
          .join(""),
    ) +
    pane(
      "Hub audit · fleet-wide",
      (m?.audit || []).map((a) => row(a.at, a.action)).join("") ||
        "No audit entries.",
    );
  services.forEach(
    ([, path], i) =>
      (el("probe" + i).onclick = async () => {
        const out = el("connection" + i);
        out.textContent = "Checking…";
        out.textContent = (await optional(path)) ? "Connected" : "Unavailable";
      }),
  );
}
function studio(player) {
  player.insertAdjacentHTML(
    "afterend",
    `<section class="hq"><h2>Local audio monitor</h2><p>Microphone check only. No recording, upload or transcription. Hands-free recognition and live conversation unavailable.</p><label>Microphone<select id="inputDevice"></select></label><label>Speaker<select id="outputDevice"></select></label><canvas width="700" height="100" id="wave" aria-label="Measured audio waveform"></canvas><p role="status" id="sound">Idle</p><p id="spoken" aria-live="polite"></p></section>`,
  );
  const mic = el("mic"),
    talk = el("talk"),
    output = el("outputDevice"),
    input = el("inputDevice"),
    sound = el("sound"),
    canvas = el("wave"),
    ctx = canvas.getContext("2d");
  let stream,
    audio,
    frame,
    holding = false,
    closed = false;
  function draw(bytes) {
    if (closed) return;
    ctx.clearRect(0, 0, 700, 100);
    ctx.beginPath();
    ctx.strokeStyle = "#8bd9cc";
    ctx.lineWidth = 2;
    for (let i = 0; i < bytes.length; i += 3)
      ctx.lineTo((700 * i) / bytes.length, (bytes[i] * 100) / 256);
    ctx.stroke();
  }
  async function devices() {
    const list = await navigator.mediaDevices.enumerateDevices();
    for (const [select, kind] of [
      [input, "audioinput"],
      [output, "audiooutput"],
    ]) {
      const old = select.value;
      select.innerHTML =
        opt("", "System default") +
        list
          .filter((d) => d.kind === kind && d.deviceId)
          .map((d, i) => opt(d.deviceId, d.label || "Device " + (i + 1)))
          .join("");
      if ([...select.options].some((o) => o.value === old)) select.value = old;
    }
  }
  const stop = () => {
    holding = false;
    cancelAnimationFrame(frame);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    audio?.close();
    audio = null;
    sound.textContent = "Idle";
    ctx.clearRect(0, 0, 700, 100);
  };
  if (navigator.mediaDevices) {
    devices().catch(() => {
      sound.textContent = "Device list unavailable";
    });
    mic.disabled = false;
    mic.onclick = async () => {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      await devices();
      talk.disabled = false;
      sound.textContent = "Ready · hold to monitor";
    };
    const start = async () => {
      if (holding || closed) return;
      holding = true;
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: input.value ? { deviceId: { exact: input.value } } : true,
        });
        if (!holding || closed) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        audio = new AudioContext();
        const analyser = audio.createAnalyser();
        audio.createMediaStreamSource(s).connect(analyser);
        sound.textContent = "Listening · local only";
        const bytes = new Uint8Array(analyser.fftSize);
        function tick() {
          analyser.getByteTimeDomainData(bytes);
          draw(bytes);
          frame = requestAnimationFrame(tick);
        }
        tick();
      } catch (e) {
        stop();
        sound.textContent = "Microphone unavailable";
      }
    };
    talk.onpointerdown = (e) => {
      talk.setPointerCapture(e.pointerId);
      start();
    };
    talk.onlostpointercapture = talk.onblur = talk.onkeyup = stop;
    window.addEventListener("blur", stop);
    talk.onkeydown = (e) => {
      if (e.key === " " || e.key === "Enter") start();
    };
  }
  output.disabled = !player.setSinkId;
  output.onchange = () => player.setSinkId(output.value);
  player.onplaying = () => (sound.textContent = "Playing · " + player._agent);
  player.onpause = () => {
    sound.textContent = "Idle";
    ctx.clearRect(0, 0, 700, 100);
  };
  return {
    transcript: el("spoken"),
    draw,
    close() {
      closed = true;
      window.removeEventListener("blur", stop);
      stop();
    },
  };
}

// The only direct mission-creation contract is the bounded read-only assessment.
const assessmentURL = "/api/v2/assessments";
function evidence(report) {
  const { summary, tasks, plan } = report;
  return (
    row(
      "Coverage · " + summary.coverage,
      summary.observed +
        "/" +
        summary.total +
        " observations · " +
        summary.synthetic +
        " synthetic",
    ) +
    "<p>Observations do not verify business outcomes.</p>" +
    tasks
      .map((t) =>
        row(
          rooms[t.workspace] + " · " + t.agent + " / " + t.tool,
          t.status === "observed"
            ? t.value +
                " · " +
                t.source +
                " · " +
                new Date(t.observed).toLocaleString()
            : t.status + " · attempts " + t.attempts,
        ),
      )
      .join("") +
    plan
      .map((t) =>
        row(
          "P" + t.priority + " · " + t.source,
          t.action + " · evidence #" + t.evidence,
        ),
      )
      .join("")
  );
}
function assessmentPanel(section) {
  section.insertAdjacentHTML(
    "afterbegin",
    `<h2>Business assessment</h2><p id="goal">Checking assessment service…</p><div class="split"><label>Assessment scope<select id="scope">${roomOptions}${opt("all", "All four workspaces")}</select></label><label>Assessment priority · 5 highest<select id="rank">${choices([3, 5, 4, 2, 1])}</select></label></div><button class="primary" disabled id="assess">Start read-only assessment</button><label>Assessment history · owner-wide<select id="history"></select></label><div id="outcome" role="status"></div>`,
  );
  const history = el("history"),
    out = el("outcome"),
    start = el("assess"),
    goal = el("goal");
  let generation = 0;
  async function change(path, body) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": csrf },
      body: JSON.stringify(body),
    });
    if (res.status === 401) return boot();
    if (!res.ok) throw Error("Request refused · " + res.status);
    await refresh();
  }
  async function refresh(prefer) {
    const ticket = ++generation;
    const data = await optional(assessmentURL);
    if (!section.isConnected || ticket !== generation) return;
    start.disabled = !data;
    goal.textContent = data?.objective || "Assessment API unavailable";
    if (!data) {
      out.textContent = "";
      history.replaceChildren();
      return;
    }
    const id = prefer || history.value || data.missions[0]?.id;
    history.innerHTML = data.missions
      .map((m) =>
        opt(
          m.id,
          new Date(m.created).toLocaleString() +
            " · " +
            m.state +
            " · P" +
            m.priority,
        ),
      )
      .join("");
    if (!id) {
      out.textContent = "No assessment history.";
      return;
    }
    history.value = id;
    const path = assessmentURL + "/" + encodeURIComponent(id);
    const r = await optional(path);
    if (!section.isConnected || ticket !== generation) return;
    if (!r) {
      out.textContent = "Report unavailable";
      return;
    }
    const events = r.events
      .map((e) =>
        row(
          new Date(e.at).toLocaleString(),
          e.workspace + " · #" + e.task + " · " + e.kind,
        ),
      )
      .join("");
    const html =
      `<h2>Report · ${esc(r.state)}</h2>${evidence(r)}<details><summary>Task dependencies & timeline</summary>${r.tasks.map((t) => row("#" + t.id + " · " + t.tool, t.parent ? "After #" + t.parent : "Root task")).join("")}${events}</details>` +
      (r.state === "open" ? btn("cancelAssessment", "Cancel assessment") : "") +
      r.tasks
        .filter(
          (t) =>
            r.state === "reported" && t.status === "dead" && t.generation < 2,
        )
        .map((t) => btn("retry" + t.id, "Retry failed task #" + t.id))
        .join("");
    if (out.dataset.html === html && out.children.length) return;
    out.dataset.html = html;
    out.innerHTML = html;
    if (el("cancelAssessment"))
      el("cancelAssessment").onclick = () => {
        if (confirm("Cancel this assessment?"))
          return change(path + "/cancel", {});
      };
    for (const t of r.tasks) {
      const retry = el("retry" + t.id);
      if (retry)
        retry.onclick = () => {
          if (confirm("Approve a new read attempt for task " + t.id + "?"))
            return change(path + "/replay", { approve: true, task: t.id });
        };
    }
  }
  history.onchange = () => refresh(history.value);
  start.onclick = async () => {
    const scope = el("scope").value,
      priority = +el("rank").value;
    if (
      !confirm(
        "Request a read-only assessment for " +
          (rooms[scope] || "all workspaces") +
          "?",
      )
    )
      return;
    start.disabled = true;
    try {
      const result = await post(assessmentURL, {
        requestId: crypto.randomUUID(),
        workspaces: scope === "all" ? Object.keys(rooms) : [scope],
        priority,
        goal: goal.textContent,
      });
      await refresh(result.id);
    } finally {
      start.disabled = false;
    }
  };
  return refresh;
}
