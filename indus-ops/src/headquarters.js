const el = (id) => document.getElementById(id);
const ids = Object.keys(agentPalette);
const rooms = {
  agency: "INDUS Web Agency",
  "carrier-directory": "Carrier Directory",
  transports: "INDUS Transports LLC",
  personal: "Personal",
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
let fleetSelection;
function fleetView() {
  const room = el("neural-room");
  room.innerHTML = `<div class="bar"><h2>Neural fleet</h2>${btn("minus", "−")}${btn("fit", "Center")}${btn("plus", "+")}${btn("fleetFullscreen", "Fullscreen")}<select aria-label="Select agent" id="pickAgent">${choices(ids)}</select></div><div id="mapbox" tabindex="0" aria-label="Scrollable agent network"></div><div id="agentInfo"></div><p>Gold links show outstanding assignments. Dashed links show dependencies. A cyan pulse marks a received message or hub event.</p>`;
  const box = el("mapbox");
  const full = el("fleetFullscreen");
  el("minus").setAttribute("aria-label", "Zoom out");
  el("plus").setAttribute("aria-label", "Zoom in");
  full.onclick = async () => {
    if (document.fullscreenElement === room) await document.exitFullscreen();
    else if (room.classList.toggle("fleet-expanded")) {
      try { await room.requestFullscreen?.(); } catch { /* CSS fullscreen fallback. */ }
      full.textContent = "Return to dashboard";
    } else full.textContent = "Fullscreen";
  };
  const collapse = () => {
    room.classList.remove("fleet-expanded");
    full.textContent = "Fullscreen";
  };
  const fullscreenChanged = () => { if (!document.fullscreenElement) collapse(); };
  const keyboard = (event) => {
    if (event.key === "Escape" && !document.fullscreenElement) collapse();
  };
  document.addEventListener("fullscreenchange", fullscreenChanged);
  room.addEventListener("keydown", keyboard);
  let stats,
    zoom = 1,
    drag,
    events,
    trace,
    latest = [];
  let compact = box.clientWidth < 710;
  let width = compact ? 474 : 1020,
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
  el("fit").onclick = () => { selected = "commander"; scale(-3); render(); };
  box.onkeydown = event => {
    if (event.target.closest("button")) return;
    const deltas = { ArrowLeft: [-45, 0], ArrowRight: [45, 0], ArrowUp: [0, -45], ArrowDown: [0, 45] };
    if (deltas[event.key]) { event.preventDefault(); box.scrollBy(...deltas[event.key]); }
  };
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
    const status = (id) => {
      const live = bot(id);
      if (!live || !live.online || live.status === "offline") return "disconnected";
      if (live.status === "running") return "running";
      if (live.status === "error") return "warning";
      return live.status === "idle" ? "idle" : "online";
    };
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
          `data-link="${id}"`,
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
    const markup = `<svg viewBox="0 0 ${width} ${height}"><defs><pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#416075" opacity=".37"/></pattern></defs><rect width="100%" height="100%" fill="url(#dots)"/><g transform="${compact ? "translate(-273 141)" : ""}" stroke="#416477" fill="none"><circle cx="510" cy="345" r="176"/><circle cx="510" cy="345" r="143" stroke-dasharray="3 8"/><circle cx="510" cy="345" r="111" stroke="#ae945a"/></g>${wires}<g id="fleet-dependencies"></g><g id="fleet-event-links"></g>${ids
      .map((id) => {
        const [x, y] = place(id);
        return `<foreignObject x="${x - 71}" y="${y - 48}" width="142" height="96"><button xmlns="http://www.w3.org/1999/xhtml" data-id="${id}" aria-pressed="false" style="--accent:${agentPalette[id]}"><svg viewBox="-36 -36 72 72"><path d="${glyphs[id]}" fill="none" stroke="currentColor" stroke-width="4"/></svg>${id.toUpperCase()}<small></small></button></foreignObject>`;
      })
      .join("")}</svg>`;
    if (!box.firstChild || box.dataset.layout !== String(compact)) {
      const focus = document.activeElement?.dataset.id;
      box.innerHTML = markup;
      box.dataset.layout = String(compact);
      scale(0);
      if (focus) box.querySelector('[data-id="' + focus + '"]')?.focus();
    }
    const dependencies = box.querySelector("#fleet-dependencies");
    if (dependencies.innerHTML !== deps && dependencies.dataset.markup !== deps) {
      dependencies.innerHTML = deps;
      dependencies.dataset.markup = deps;
    }
    const assigned = new Set(active.map(t => t.bot_id));
    for (const node of box.querySelectorAll("button[data-id]")) {
      const id = node.dataset.id;
      node.setAttribute("aria-pressed", String(id === selected));
      const state = status(id);
      node.dataset.state = state;
      const label = node.querySelector("small");
      if (label.textContent !== state) label.textContent = state;
      node.setAttribute("aria-label", id + " · " + state);
    }
    for (const wire of box.querySelectorAll("[data-link]")) wire.classList.toggle("active", assigned.has(wire.dataset.link));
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
  render();
  const refreshConversations = fleetConversation(room, box);
  const closeConversations = leave;
  const resize = new ResizeObserver(() => {
    const next = !room.classList.contains("fleet-expanded") && box.clientWidth < 710;
    if (next === compact) return;
    compact = next;
    width = compact ? 474 : 1020;
    height = compact ? 972 : 690;
    render();
  });
  resize.observe(box);
  leave = () => {
    closeConversations();
    resize.disconnect();
    document.removeEventListener("fullscreenchange", fullscreenChanged);
    if (document.fullscreenElement === room) void document.exitFullscreen().catch(() => {});
  };
  let busy = false;
  return async (bots) => {
    void refreshConversations();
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
async function* voiceFrames(response, onReader = () => {}) {
  if (!response.ok) {
    const body = await response.text();
    let message = "Speech unavailable (" + response.status + ").";
    try { message = JSON.parse(body.split("\n").filter(Boolean).at(-1)).error || message; } catch {}
    throw Error(message);
  }
  if (!response.body) throw Error("Speech stream unavailable.");
  const reader = response.body.getReader();
  onReader(reader);
  const decoder = new TextDecoder();
  let pending = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = lines.pop();
      for (const line of lines) if (line.trim()) yield JSON.parse(line);
      if (done) {
        if (pending.trim()) yield JSON.parse(pending);
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
    onReader(null);
  }
}
function playVoiceWav(player, b64, onPlaying) {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      URL.revokeObjectURL(url);
      player.onplaying = player.onended = player.onerror = null;
    };
    const fail = error => { cleanup(); reject(error instanceof Error ? error : Error("Audio playback unavailable.")); };
    player.onplaying = onPlaying;
    player.onended = () => { cleanup(); resolve(); };
    player.onerror = fail;
    player.src = url;
    player.play().catch(fail);
  });
}
function fleetConversation(room, box) {
  room.insertAdjacentHTML("afterend", `<section class="hq fleet-conversation" aria-labelledby="fleet-conversation-title">
    <div class="bar"><h2 id="fleet-conversation-title">Fleet conversations</h2><span id="fleetNew" class="count" hidden></span></div>
    <div class="fleet-fields">
      <label>Workspace<select id="fleetWorkspace">${roomOptions}</select></label>
      <label>Thread<select id="fleetThread"><option value="">All conversations</option></select></label>
      <label>Search messages<input id="fleetFind" type="search" maxlength="100"></label>
      <label>Voice mode<select id="fleetVoice"><option value="ask">Ask First</option><option value="open">Always Allow While Open</option><option value="commander">Commander Only</option><option value="silent">Silent</option></select></label>
    </div>
    <div class="bar">${btn("fleetAudio", "Enable audio")}${btn("fleetMute", "Mute fleet")}${btn("fleetStop", "Stop Speaking")}
      ${btn("fleetBrief", "Prepare Commander briefing")}${btn("fleetUnmuteCategories", "Reset category mutes")}<a id="fleetExport">Export transcript</a>
      <label class="fleet-retention">History retention<select id="fleetRetention">${[7, 30, 90].map(days => opt(days, days + " days")).join("")}</select></label></div>
    <p id="fleetNotice" role="status"></p><div id="fleetInvites" aria-label="Speech requests"></div>
    <audio id="fleetPlayer"></audio><canvas id="fleetWave" width="360" height="44" aria-label="Playback waveform" hidden></canvas>
    <p id="fleetPlayback" role="status"></p><div id="fleetMessages" aria-label="Conversation messages" tabindex="0"></div><button class="ghost" id="fleetOlder" hidden>Load older messages</button>
    <form id="fleetCompose">
      <div class="bar"><label>Mention agent<select id="fleetTarget">${choices(["commander", ...ids.filter(id => id !== "commander")])}</select></label>
      ${btn("fleetAgentMute", "Mute agent")}<button class="ghost" type="button" id="fleetNewThread">New conversation</button></div>
      <label>Message<textarea id="fleetText" maxlength="1600" required></textarea></label>
      <button class="primary" type="submit">Send message</button>
    </form>
    <details><summary>Operational goals and routines</summary><div id="fleetGoals"></div>
      <form id="fleetGoalForm" class="fleet-fields"><label>Goal<input id="fleetGoal" maxlength="220" required></label>
      <label>Responsible agent<select id="fleetGoalAgent">${choices(ids)}</select></label>
      <label>Priority<select id="fleetGoalPriority">${choices([3, 5, 4, 2, 1])}</select></label>
      <button class="ghost">Save goal</button></form><div id="fleetRoutines"></div></details></section>`);
  const section = el("fleetMessages").closest("section");
  const workspace = el("fleetWorkspace"), thread = el("fleetThread"), target = el("fleetTarget");
  const messages = el("fleetMessages"), invites = el("fleetInvites"), notice = el("fleetNotice");
  const player = el("fleetPlayer"), playback = el("fleetPlayback"), canvas = el("fleetWave");
  const bus = typeof BroadcastChannel === "function" ? new BroadcastChannel("indus-fleet-voice") : null;
  const initial = fleetSelection;
  fleetSelection = undefined;
  if (initial) workspace.value = initial.workspace;
  let pendingThread = initial?.thread;
  let scope = workspace.value, cursor = 0, store = new Map(), generation = 0, refreshing = false;
  let settings, lastRetention, active, voiceEpoch = 0, audioContext, analyser, audible = false;
  let unseen = 0, newest = false, currentSpeaker = null, errorState = false;
  const endpoint = (path, w = scope) => "/api/fleet/" + encodeURIComponent(w) + "/" + path;
  const controls = (action) => async (e) => {
    e?.preventDefault();
    const button = e?.currentTarget instanceof HTMLButtonElement ? e.currentTarget : null;
    if (button) button.disabled = true;
    try { await action(e); }
    catch (error) { if (section.isConnected) notice.textContent = error.message; }
    finally { if (button) button.disabled = false; }
  };
  function setSpeaker(agent) {
    currentSpeaker = agent;
    for (const node of box.querySelectorAll("button[data-id]")) {
      const speaking = node.dataset.id === agent;
      const muted = settings?.muted || settings?.mode === "silent" || settings?.agents[node.dataset.id] === "mute" ||
        (settings?.mode === "commander" && node.dataset.id !== "commander");
      node.classList.toggle("speaking", speaking);
      node.classList.toggle("fleet-node-muted", !!muted);
      node.querySelector("small").textContent = speaking ? "speaking" : muted ? "muted" : node.dataset.state;
      node.setAttribute("aria-label", node.dataset.id + " · " + node.querySelector("small").textContent);
    }
  }
  function flash(origin, destination) {
    if (!ids.includes(origin) || !ids.includes(destination) || origin === destination) return;
    const from = box.querySelector('[data-id="' + origin + '"]').parentElement;
    const to = box.querySelector('[data-id="' + destination + '"]').parentElement;
    const link = document.createElementNS("http://www.w3.org/2000/svg", "line");
    for (const [name, value] of Object.entries({ x1: +from.getAttribute("x") + 71, y1: +from.getAttribute("y") + 48,
      x2: +to.getAttribute("x") + 71, y2: +to.getAttribute("y") + 48, class: "fleet-message-link" })) link.setAttribute(name, value);
    box.querySelector("#fleet-event-links").append(link);
    setTimeout(() => link.remove(), 1800);
  }
  function paint() {
    const selected = pendingThread || thread.value, query = el("fleetFind").value.trim().toLowerCase();
    const all = [...store.values()].sort((a, b) => b.seq - a.seq);
    const threads = new Map();
    for (const m of all) threads.set(m.thread, m);
    const options = opt("", "All conversations") + [...threads].map(([id, m]) =>
      opt(id, (m.origin === "owner" ? m.target : m.origin) + " · " + m.text.slice(0, 55))).join("");
    if (thread.dataset.options !== options) {
      thread.innerHTML = options;
      thread.dataset.options = options;
      thread.value = threads.has(selected) ? selected : "";
      if (thread.value) pendingThread = undefined;
    }
    const markup = all.filter(m => (!thread.value || m.thread === thread.value) &&
      (!query || [m.origin, m.target, m.text, m.kind].join(" ").toLowerCase().includes(query))).map(m => {
      const evidence = m.evidence.map(e => `<li>${esc(e.classification === "synthetic" ? "Synthetic fixture" : "Recorded observation")}
        · ${esc(e.source)} · ${esc(new Date(e.at).toLocaleString())} · ${esc(e.id)} · confidence ${Math.round(e.confidence * 100)}%
        ${e.mission ? `<a href="/api/v1/missions/${Number(e.mission)}">Originating mission #${Number(e.mission)}</a>` : ""}</li>`).join("");
      const label = { observation: "Recorded observation", suggestion: "Suggestion", draft: "Draft",
        unavailable: "Unavailable", instruction: "Owner instruction", decision: "Owner record", briefing: "Briefing" }[m.kind];
      return `<article class="fleet-message">
        <div class="bar"><b>${esc(m.origin)} → ${esc(m.target)}</b><span>${esc(label)} · P${m.priority} · ${esc(m.delivery === "dead" ? "Undelivered" : m.delivery)}</span>
        <time datetime="${esc(m.at)}">${esc(new Date(m.at).toLocaleString())}</time></div><p>${esc(m.text)}</p>
        ${evidence ? `<details><summary>Evidence (${m.evidence.length})</summary><ul>${evidence}</ul></details>` : ""}
        <button class="ghost" type="button" data-fleet-reply="${esc(m.id)}">Reply</button>
        ${ids.includes(m.origin) && Date.parse(m.expiresAt) > Date.now() && !["pending","preparing"].includes(m.speech)
          ? `<button class="ghost" type="button" data-fleet-audio="${esc(m.id)}">Request playback</button>` : ""}</article>`;
    }).join("") || "<p>No messages in this view.</p>";
    if (messages.dataset.markup !== markup && !messages.contains(document.activeElement)) {
      messages.innerHTML = markup;
      messages.dataset.markup = markup;
    }
    el("fleetNew").textContent = unseen + " new";
    el("fleetNew").hidden = unseen === 0;
  }
  messages.onfocusout = () => setTimeout(() => { if (section.isConnected) paint(); }, 0);
  messages.onclick = controls(async e => {
    const play = e.target.closest("[data-fleet-audio]");
    if (play) {
      await post(endpoint("speech/" + play.dataset.fleetAudio), { action: "request" });
      workspace.focus();
      await refresh();
      return;
    }
    const button = e.target.closest("[data-fleet-reply]");
    if (!button) return;
    const m = store.get(button.dataset.fleetReply);
    if (!m) return;
    thread.value = m.thread;
    target.value = ids.includes(m.origin) ? m.origin : ids.includes(m.target) ? m.target : "commander";
    paint();
    paintMute();
    el("fleetText").focus();
  });
  el("fleetOlder").onclick = controls(async () => {
    const w = scope, before = Math.min(...[...store.values()].map(m => m.seq));
    if (!Number.isFinite(before)) return;
    const result = await api(endpoint("messages?before=" + before, w));
    if (w !== scope || !section.isConnected) return;
    for (const m of result.messages) store.set(m.id, m);
    el("fleetOlder").hidden = result.messages.length < 100;
    paint();
  });
  thread.onchange = () => { unseen = 0; paint(); };
  el("fleetFind").oninput = paint;
  function paintMute() {
    el("fleetAgentMute").textContent = settings?.agents[target.value] === "mute" ? "Unmute agent" : "Mute agent";
  }
  target.onchange = paintMute;

  function permits(m) {
    return !settings.muted && settings.mode !== "silent" && settings.agents[m.origin] !== "mute" &&
      (settings.mode !== "commander" || m.origin === "commander") && !settings.categories.includes(m.category);
  }
  function paintInvites(rows) {
    const markup = rows.map(m => `<article class="fleet-invite">
      <strong>${m.kind === "briefing" ? "Boss, I have a briefing ready. May I speak?" : esc(m.origin) + " requests to speak"}</strong>
      <p class="sub">${esc(m.category)} · P${m.priority} · ${esc(new Date(m.at).toLocaleString())}</p><p>${esc(m.text.length > 280 ? m.text.slice(0, 278).replace(/\s+\S*$/, "") + "…" : m.text)}</p>
      <div class="bar" data-speech-message="${esc(m.id)}">
        <button type="button" class="primary" data-speech="allow" ${permits(m) ? "" : "disabled"}>${m.kind === "briefing" ? "Listen" : "Allow"}</button>
        <button type="button" class="ghost" data-speech="read">Read instead</button>
        <button type="button" class="ghost" data-speech="later">${m.kind === "briefing" ? "Postpone" : "Later"}</button>
        <button type="button" class="ghost" data-speech="dismiss">Dismiss</button>
        <button type="button" class="ghost" data-speech="always" ${permits(m) ? "" : "disabled"}>Always Allow This Agent</button>
        <button type="button" class="ghost" data-speech="category">Mute this category</button></div></article>`).join("");
    if (invites.dataset.markup !== markup && !invites.contains(document.activeElement)) {
      invites.innerHTML = markup;
      invites.dataset.markup = markup;
    }
  }
  let latestInvites = [];
  invites.onfocusout = () => setTimeout(() => { if (section.isConnected && settings) paintInvites(latestInvites); }, 0);
  invites.onclick = controls(async (e) => {
    const action = e.target.closest("[data-speech]")?.dataset.speech;
    if (!action) return;
    const m = latestInvites.find(m => m.id === e.target.closest("[data-speech-message]").dataset.speechMessage);
    if (!m) return;
    if (action === "allow" || action === "always") return speak(m, action, false);
    if (action === "category") await changeSettings({ category: m.category });
    else await post(endpoint("speech/" + m.id), { action });
    if (action === "read") { thread.value = m.thread; paint(); messages.focus(); }
    else if (document.activeElement?.closest("[data-speech-message]")) workspace.focus();
    await refresh();
  });

  function unlock() {
    audible = true;
    if (typeof AudioContext === "function") {
      audioContext ||= new AudioContext();
      if (!analyser) {
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 512;
        audioContext.createMediaElementSource(player).connect(analyser);
        analyser.connect(audioContext.destination);
      }
      return audioContext.resume().catch(() => { audible = false; });
    }
    return Promise.resolve();
  }
  function waveform(epoch) {
    if (!analyser || player.paused || epoch !== voiceEpoch) { canvas.hidden = true; return; }
    const samples = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(samples);
    canvas.hidden = false;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#a4f1db";
    ctx.beginPath();
    samples.forEach((v, i) => ctx.lineTo(i * canvas.width / (samples.length - 1), v * canvas.height / 255));
    ctx.stroke();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) requestAnimationFrame(() => waveform(epoch));
  }
  function clearPlayer() {
    player.pause();
    player.onended?.();
    player.removeAttribute("src");
    player.load();
    canvas.hidden = true;
    setSpeaker(null);
  }
  function halt(send = true) {
    voiceEpoch++;
    const turn = active;
    active = null;
    turn?.abort.abort();
    clearPlayer();
    if (turn) {
      clearInterval(turn.heartbeat);
      if (send && turn.turnId) void fetch(endpoint("speech/" + turn.message.id, turn.message.workspace), {
        method: "POST", keepalive: true, headers: { "content-type": "application/json", "x-csrf-token": csrf },
        body: JSON.stringify({ action: "interrupt", turnId: turn.turnId }),
      }).catch(() => {});
    }
    playback.textContent = "";
  }
  async function speak(message, action, auto) {
    if (active || document.hidden || !permits(message)) return;
    const unlockAudio = auto ? Promise.resolve() : unlock();
    const epoch = ++voiceEpoch, abort = new AbortController();
    const turn = { message, abort };
    active = turn;
    playback.textContent = "Preparing " + message.origin + " audio…";
    const path = endpoint("speech/" + message.id, message.workspace);
    const lifecycle = action => post(path, { action, turnId: turn.turnId });
    let completed = false, failed = false;
    try {
      const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json",
        "x-csrf-token": csrf }, body: JSON.stringify({ action, auto, stream: true }), signal: abort.signal });
      let started = false, rendered = 0, done;
      for await (const frame of voiceFrames(response)) {
        if (epoch !== voiceEpoch) return;
        if (frame.type === "lease") {
          turn.turnId = frame.turnId;
          turn.heartbeat = setInterval(() => lifecycle("heartbeat").catch(() => halt(false)), 3000);
        }
        if (frame.type === "chunk" && frame.chunk.wavBase64) {
          await unlockAudio;
          if (epoch !== voiceEpoch) return;
          const chunk = frame.chunk;
          await playVoiceWav(player, chunk.wavBase64, () => {
            if (epoch !== voiceEpoch || chunk.kind !== "speech") return;
            rendered++;
            if (!started) { started = true; void lifecycle("started").catch(() => halt(false)); }
            setSpeaker(message.origin);
            playback.textContent = `${message.origin} · segment ${rendered} · ${chunk.text}`;
            waveform(epoch);
          });
        }
        if (frame.type === "done") done = frame;
      }
      if (epoch !== voiceEpoch) return;
      if (!done) throw Error("Speech stream was interrupted.");
      if (!done.spoken) {
        failed = true;
        playback.textContent = "Text only · " + done.reason;
        return;
      }
      await lifecycle("ended");
      completed = true;
      playback.textContent = "Playback ended";
    } catch (error) {
      if (epoch === voiceEpoch) {
        failed = true;
        if (turn.turnId) await lifecycle("interrupt").catch(() => {});
        playback.textContent = "Text only · " + error.message;
      }
    } finally {
      clearInterval(turn.heartbeat);
      if (epoch === voiceEpoch) {
        if (turn.turnId && !completed && !failed) void lifecycle("interrupt").catch(() => {});
        clearPlayer();
        active = null;
        void refresh();
      }
    }
  }
  function hidden() { if (document.hidden) { halt(); audible = false; } else void refresh(); }
  function pagehide() { halt(); }
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", pagehide);
  if (bus) bus.onmessage = () => { halt(false); void refresh(); };
  leave = () => {
    halt();
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", pagehide);
    bus?.close();
    audioContext?.close().catch(() => {});
  };

  async function changeSettings(value) {
    halt();
    settings = await post("/api/fleet/settings", value, "PUT");
    bus?.postMessage("preferences");
    await refresh();
  }
  el("fleetVoice").onchange = controls(() => changeSettings({ mode: el("fleetVoice").value }));
  el("fleetMute").onclick = controls(() => changeSettings({ muted: !settings?.muted }));
  el("fleetUnmuteCategories").onclick = controls(() => changeSettings({ clearCategories: true }));
  el("fleetAgentMute").onclick = controls(() => changeSettings({
    agent: target.value, permission: settings?.agents[target.value] === "mute" ? "default" : "mute",
  }));
  el("fleetAudio").onclick = controls(async () => {
    await unlock();
    notice.textContent = audible ? "Audio enabled while this Fleet tab is visible." : "Audio could not be enabled.";
    await refresh();
  });
  el("fleetStop").onclick = controls(async () => {
    halt(); audible = false;
    bus?.postMessage("stop");
    await post("/api/fleet/speech/stop", {});
    notice.textContent = "Fleet playback stopped.";
    await refresh();
  });
  el("fleetRetention").onchange = controls(async () => {
    const days = Number(el("fleetRetention").value);
    if (days < lastRetention && !confirm("Remove conversation history older than " + days + " days?")) {
      el("fleetRetention").value = lastRetention;
      return;
    }
    await post(endpoint("retention"), { days, confirm: true }, "PUT");
    cursor = 0; store.clear(); newest = false;
    await refresh();
  });
  el("fleetBrief").onclick = controls(async () => {
    await post(endpoint("briefing"), { requestId: crypto.randomUUID() });
    await refresh();
  });
  let sendId;
  el("fleetText").oninput = () => { sendId = undefined; };
  el("fleetNewThread").onclick = () => { thread.value = ""; paint(); el("fleetText").focus(); };
  el("fleetCompose").onsubmit = controls(async () => {
    const text = el("fleetText").value;
    const workspaceAtSend = scope;
    sendId ||= crypto.randomUUID();
    const m = await post(endpoint("messages"), { requestId: sendId, target: target.value, text, thread: thread.value || undefined });
    if (scope !== workspaceAtSend) return;
    el("fleetText").value = ""; sendId = undefined;
    await refresh();
    thread.value = m.thread;
    paint();
  });

  async function plans() {
    const w = scope;
    const [data, schedules] = await Promise.all([api(endpoint("goals", w)), api(endpoint("routines", w))]);
    if (!section.isConnected || scope !== w) return;
    el("fleetGoals").innerHTML = data.goals.map(g => `<div class="rowline"><span>${esc(g.title)} · P${g.priority} · ${esc(g.agent)}</span>
      <button type="button" class="ghost" data-goal-id="${esc(g.id)}">${g.state === "done" ? "Reopen" : "Mark done"}</button></div>`).join("") || "<p>No operational goals.</p>";
    el("fleetGoals").onclick = controls(async e => {
      const goal = data.goals.find(g => g.id === e.target.dataset.goalId);
      if (!goal) return;
      await post(endpoint("goals", w), { ...goal, state: goal.state === "done" ? "open" : "done" });
      await plans();
    });
    el("fleetRoutines").innerHTML = `<p class="sub">Asia/Karachi · ${schedules.enabled ? "Read-only briefings" : "Routine worker disabled on this host"}</p>` +
      schedules.routines.map(r => `<form class="bar" data-routine="${esc(r.name)}"><b>${esc(r.name)}</b>
        <label>Time <input type="time" required value="${esc(r.time)}"></label><label><input type="checkbox" ${r.active ? "checked" : ""}>Active</label>
        <button class="ghost">Save routine</button></form>`).join("");
    for (const form of el("fleetRoutines").querySelectorAll("form")) form.onsubmit = controls(async () => {
      await post(endpoint("routines/" + form.dataset.routine, w), {
        time: form.querySelector("[type=time]").value, active: form.querySelector("[type=checkbox]").checked,
      }, "PUT");
      notice.textContent = "Routine saved.";
    });
  }
  el("fleetGoalForm").onsubmit = controls(async () => {
    await post(endpoint("goals"), {
      title: el("fleetGoal").value, agent: el("fleetGoalAgent").value, priority: Number(el("fleetGoalPriority").value),
    });
    el("fleetGoal").value = "";
    await plans();
  });
  el("fleetGoals").parentElement.ontoggle = controls(async () => {
    if (el("fleetGoals").parentElement.open) await plans();
  });
  workspace.onchange = controls(async () => {
    halt();
    scope = workspace.value; pendingThread = undefined; generation++; cursor = 0; store.clear(); newest = false; unseen = 0; sendId = undefined;
    thread.value = ""; el("fleetOlder").hidden = true; el("fleetText").value = ""; latestInvites = []; invites.replaceChildren(); invites.dataset.markup = "";
    el("fleetExport").href = endpoint("export");
    paint();
    await refresh();
    if (el("fleetGoals").parentElement.open) await plans();
  });
  el("fleetExport").href = endpoint("export");
  async function refresh() {
    if (!section.isConnected || refreshing || document.hidden) return;
    refreshing = true;
    const ticket = generation;
    try {
      const result = await api(endpoint("messages" + (cursor ? "?after=" + cursor : "")));
      if (!section.isConnected || ticket !== generation) return;
      settings = result.settings;
      if (!cursor) el("fleetOlder").hidden = result.messages.length < 100;
      if (pendingThread && !result.messages.some(m => m.thread === pendingThread)) {
        const earlier = await api(endpoint("messages?thread=" + encodeURIComponent(pendingThread)));
        if (ticket !== generation || !section.isConnected) return;
        for (const m of earlier.messages) store.set(m.id, m);
      }
      if (active && (!permits(active.message) ||
          result.updates.some(m => m.id === active.message.id && ["interrupted", "dismissed", "expired"].includes(m.speech)))) halt();
      el("fleetVoice").value = settings.mode;
      el("fleetMute").textContent = settings.muted ? "Unmute fleet" : "Mute fleet";
      el("fleetUnmuteCategories").hidden = !settings.categories.length;
      el("fleetRetention").value = result.retention;
      lastRetention = result.retention;
      paintMute();
      for (const m of result.messages) {
        store.set(m.id, m);
        if (newest) { unseen++; flash(m.origin, m.target); }
        cursor = Math.max(cursor, m.seq);
      }
      for (const update of result.updates) {
        const m = store.get(update.id);
        if (m) Object.assign(m, update);
      }
      if (store.size > 1000) {
        const oldest = [...store.values()].sort((a, b) => a.seq - b.seq).slice(0, store.size - 1000);
        for (const m of oldest) store.delete(m.id);
      }
      newest = true;
      latestInvites = result.notices;
      for (const m of latestInvites) store.set(m.id, m);
      paint();
      paintInvites(latestInvites);
      setSpeaker(active ? currentSpeaker : result.speaking);
      if (errorState) notice.textContent = "Fleet conversation connection restored.";
      errorState = false;
      if (audible && !active && !result.speaking) {
        const next = latestInvites.find(m => permits(m) && (settings.mode === "open" ||
          settings.mode === "commander" || settings.agents[m.origin] === "allow"));
        if (next) void speak(next, "allow", true);
      }
    } catch (error) {
      if (section.isConnected) { errorState = true; notice.textContent = error.message; }
    } finally {
      refreshing = false;
      if (ticket !== generation) void refresh();
    }
  }
  void refresh();
  return refresh;
}
function livePage(name) {
  shell(
    pages[name],
    '<div id="snapshot" role="status">Reading hub…</div>',
    name,
  );
  const target = el("snapshot");
  if (name === "executive") {
    target.insertAdjacentHTML("afterend", pane("Workspace priorities", `<label>Workspace<select id="executiveScope">${roomOptions}</select></label>
      <div id="executiveWorkspace" role="status"></div>`));
    const scope = el("executiveScope"), content = el("executiveWorkspace");
    scope.onchange = async () => {
      const workspace = scope.value;
      const data = await api("/api/fleet/" + workspace + "/summary");
      if (!content.isConnected || scope.value !== workspace) return;
      content.innerHTML = data.priorities.map(goal => row(goal.title, "P" + goal.priority + " · " + goal.agent)).join("") ||
        "<p>No open goals in this workspace.</p>";
      content.insertAdjacentHTML("beforeend", data.activity.map(t => row("Messages · " + t.delivery, t.count)).join(""));
      if (data.latest) {
        content.insertAdjacentHTML("beforeend", `<h3>Latest Commander briefing</h3><time>${esc(new Date(data.latest.at).toLocaleString())}</time>
          <p>${esc(data.latest.text)}</p><a href="#overview" id="executiveBriefLink">Open briefing and evidence</a>`);
        el("executiveBriefLink").onclick = () => { fleetSelection = { workspace, thread: data.latest.thread }; };
      } else content.insertAdjacentHTML("beforeend", "<p>No Commander briefing recorded.</p>");
    };
    void scope.onchange().catch(report);
  }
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
    ...{
      agency: ["Website health", "SEO", "Development issue", "Inquiry", "Sales opportunity", "Campaign draft", "Campaign performance"],
      "carrier-directory": ["FMCSA ingestion", "Validation quality", "Last refresh", "Rejected or stale entries", "Search readiness", "Subscription opportunity"],
      transports: ["Carrier", "Dispatch", "Sales pipeline", "Customer service", "Invoice", "Quote", "Revenue evidence", "Team activity"],
      personal: ["Goal", "University task", "Career task", "Calendar", "Executive planning"],
    }[w],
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
function fleetRuns(data, host, workspace, refresh) {
  const markup = data.runs.map(run => `<article class="fleet-message"><h3>${esc(run.name)}</h3>
    <p>${esc(run.state)} · ${esc(new Date(run.updatedAt).toLocaleString())}</p>
    <ol>${run.steps.map(step => `<li>Step ${step.position + 1} · ${esc(step.agent || "Owner approval")} · ${esc(step.state)} · ${step.attempts} attempts
      ${run.state === "running" && step.state === "approval" ? `<button class="ghost" data-run="${esc(run.id)}" data-position="${step.position}" data-run-action="approve">Approve review step</button>
        <button class="ghost" data-run="${esc(run.id)}" data-position="${step.position}" data-run-action="reject">Reject</button>` : ""}</li>`).join("")}</ol>
    <a href="#overview" data-fleet-thread="${esc(run.thread)}">Open run conversation</a>
    ${run.state === "running" ? `<button class="ghost" data-run="${esc(run.id)}" data-run-action="cancel">Cancel run</button>` : ""}
    <details><summary>Recorded timeline</summary><ol>${run.timeline.map(entry =>
      `<li>${esc(new Date(entry.at).toLocaleString())} · Step ${entry.position + 1} · ${esc(entry.state)}</li>`).join("")}</ol></details>
    </article>`).join("") || "<p>No recorded runs.</p>";
  if (host.dataset.markup === markup) return;
  host.dataset.markup = markup;
  host.innerHTML = markup;
  host.onclick = async event => {
    const link = event.target.closest("[data-fleet-thread]");
    if (link) fleetSelection = { workspace, thread: link.dataset.fleetThread };
    const clicked = event.target.closest("[data-run-action]");
    if (!clicked) return;
    clicked.disabled = true;
    try {
      await post("/api/fleet/" + workspace + "/workflow-runs/" + clicked.dataset.run, {
        action: clicked.dataset.runAction, position: Number(clicked.dataset.position),
      });
      await refresh();
    } catch (error) { report(error); }
    finally { clicked.disabled = false; }
  };
}
async function workflow(w, desk) {
  const endpoint = "/api/fleet/" + w + "/workflows";
  const [daily, initial] = await Promise.all([optional(base(w) + "/daily"), api(endpoint)]);
  if (!desk.isConnected) return;
  const tasks = daily?.plan || [];
  const triggers = [["manual", "Manual"], ["daily", "Daily"], ["observation", "Operational event"]];
  const conditions = [["always", "Always"], ["success", "Previous step succeeded"], ["failure", "Previous step failed"]];
  desk.innerHTML = `<h2>Workflow builder</h2><label>Name<input id="workflowName" maxlength="120" value="Fleet review"></label>
    <div class="split"><label>Trigger<select id="trigger">${triggers.map(([id, label]) => opt(id, label)).join("")}</select></label>
    <label>Schedule time (Asia/Karachi)<input type="time" id="clock" value="09:00"></label>
    <label>Operational event<select id="workflowEvent">${choices(initial.events)}</select></label>
    <label>Specialist review<select id="template">${choices(ids)}</select></label>
    <label>Condition<select id="condition">${conditions.map(([id, label]) => opt(id, label)).join("")}</select></label>
    <label>Depends on<select id="dependency">${opt(0, "Trigger")}</select></label>
    <label>Retries<input id="retries" type="number" min="0" max="2" value="0"></label></div>
    <div class="bar">${btn("append", "Add review task")}${btn("gate", "Add approval")}${btn("undo", "Undo")}</div>
    <div id="graph" class="bar"></div><p id="dry" role="status"></p>${btn("validate", "Validate & preview")}${btn("draft", "Save draft")}
    <h2>Saved workflows</h2><p id="workflowStatus" role="status"></p>
    <label>Observation for manual runs<select id="workflowEvidence"><option value="">No observation selected</option></select></label>
    <div id="versions"></div><h2>Recent runs</h2><div id="workflowRuns"></div>
    <details><summary>Assessment schedule previews</summary><label>Catalog task<select id="dailyTemplate">${tasks.map((t, i) => opt(i, t.agent + " · " + t.task)).join("")}</select></label>
    <label>Assessment preview time<input type="time" id="dailyClock"></label>${btn("schedule", "Save daily preview")}<p id="scheduled" role="status"></p></details>`;
  // The existing preview is also available without opening the rest of the draft.
  el("scheduled").parentElement.open = true;
  const steps = [];
  let model = initial;
  function draw() {
    el("graph").innerHTML = steps.map((step, i) => `<div class="step"><b>${i + 1} · ${step.kind === "approval" ? "Owner approval" : esc(step.agent) + " review"}</b>
      <p>${step.dependsOn === null ? "Trigger" : "Step " + (step.dependsOn + 1)} · ${esc(conditions.find(c => c[0] === step.condition)[1])} · ${step.retries} retries</p></div>`).join("");
    el("dependency").innerHTML = opt(0, "Trigger") + steps.map((_, i) => opt(i + 1, "Step " + (i + 1))).join("");
    el("dependency").value = steps.length;
    el("dry").textContent = "";
  }
  function add(kind) {
    const parent = Number(el("dependency").value);
    const retries = kind === "approval" ? 0 : Number(el("retries").value);
    const condition = el("condition").value;
    if (!Number.isInteger(retries) || retries < 0 || retries > 2 || (!parent && condition !== "always") || steps.length >= 8)
      throw Error("Use 0–2 retries, at most eight steps and an earlier dependency for conditions.");
    steps.push({ kind, agent: kind === "review" ? el("template").value : undefined,
      dependsOn: parent ? parent - 1 : null, condition, retries });
    draw();
  }
  el("append").onclick = async () => add("review");
  el("gate").onclick = async () => add("approval");
  el("undo").onclick = () => { steps.pop(); draw(); };
  const definition = () => ({ name: el("workflowName").value, trigger: el("trigger").value,
    time: el("clock").value, event: el("workflowEvent").value, steps });
  el("validate").onclick = async () => {
    const status = el("dry");
    status.textContent = "Validating workflow…";
    try {
      const p = await post(endpoint, { definition: definition(), dryRun: true });
      status.textContent = "Dry run only · " + p.definition.steps.length + " validated steps.";
    } catch (error) {
      status.textContent = error.message;
    }
  };
  el("draft").onclick = async () => {
    await post(endpoint, { definition: definition() });
    el("dry").textContent = "Draft saved.";
    await reload();
  };
  async function reload() {
    model = await api(endpoint);
    if (desk.isConnected) paint();
  }
  function paint() {
    const saved = el("versions");
    const markup = model.workflows.map(v => `<div class="rowline"><span>${esc(v.name)} · ${esc(v.trigger)} · ${v.active ? "Active" : "Inactive"}</span>
      <button class="ghost" type="button" data-workflow="${esc(v.id)}" data-action="${v.trigger === "manual" ? "run" : v.active ? "deactivate" : "activate"}"
        ${!v.active && (!model.enabled || (w === "personal" && v.trigger !== "manual")) ? "disabled" : ""}>${v.trigger === "manual" ? "Run now" : v.active ? "Deactivate" : "Activate"}</button></div>`).join("") || "<p>No saved workflows.</p>";
    if (saved.dataset.markup !== markup) { saved.dataset.markup = markup; saved.innerHTML = markup; }
    fleetRuns(model, el("workflowRuns"), w, reload);
  }
  el("workflowStatus").textContent = model.enabled ? "Read-only Fleet review workflow worker is available." : "Workflow execution is disabled on this host.";
  el("versions").onclick = async event => {
    const button = event.target.closest("[data-workflow]");
    if (!button) return;
    button.disabled = true;
    try {
      const action = button.dataset.action;
      await post(endpoint + "/" + button.dataset.workflow, { action, requestId: crypto.randomUUID(),
        evidenceId: el("workflowEvidence").value || undefined });
      await reload();
    } catch (error) { report(error); }
    finally { button.disabled = false; }
  };
  const overview = await api("/api/fleet/" + w + "/messages");
  if (!desk.isConnected) return;
  el("workflowEvidence").insertAdjacentHTML("beforeend", overview.messages.filter(m => m.kind === "observation")
    .map(m => opt(m.id, m.text.slice(0, 100))).join(""));
  paint();
  timer = setInterval(() => { if (!document.hidden && desk.isConnected) void reload().catch(report); }, 5000);
  function showTiming() {
    const t = tasks[el("dailyTemplate").value];
    if (!t) return;
    el("dailyClock").value = t.time;
    el("scheduled").textContent = t.timeZone + " · " + t.permission + " · priority " + t.priority;
  }
  el("dailyTemplate").onchange = showTiming;
  showTiming();
  el("schedule").disabled = !tasks.length;
  el("schedule").onclick = async () => {
    const t = tasks[el("dailyTemplate").value], time = el("dailyClock").value;
    if (!time) throw Error("Choose a valid time.");
    if (!confirm("Save the assessment preview at " + time + " " + t.timeZone + "?")) return;
    await post(base(w) + "/daily/" + encodeURIComponent(t.id), { time, timeZone: t.timeZone, priority: t.priority,
      notifyAfterFailures: t.notifyAfterFailures, permission: "preview" }, "PUT");
    el("scheduled").textContent = "Preview saved · " + t.timeZone;
  };
}
function missionTools() {
  const section = document.createElement("section");
  section.className = "hq";
  app.querySelector("main").prepend(section);
  section.innerHTML = `<h2>Mission control</h2><p>Owner planning · Commander opens missions. Pause and resume below affect the entire scheduler.</p><label>Objective<textarea maxlength="3000" id="objective"></textarea></label><div class="split"><label>Proposed lead<select id="lead">${choices(ids)}</select></label><label>Priority<select id="priority">${choices(["Normal", "High", "Urgent", "Low"])}</select></label></div><div class="bar">${btn("savePlan", "Save personal plan")}${btn("requestPlan", "Request Commander review")}<a href="#inbox">Approval checkpoints →</a></div><p id="planStatus" role="status"></p><div id="reports">Reading mission reports…</div><h2>Workspace workflow missions</h2><label>Workspace<select id="missionWorkspace">${roomOptions}</select></label><div id="missionRuns"></div>`;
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
  const runBox = el("missionRuns"), runScope = el("missionWorkspace");
  async function refreshRuns() {
    const w = runScope.value;
    const data = await api("/api/fleet/" + w + "/workflows");
    if (runBox.isConnected && runScope.value === w) fleetRuns(data, runBox, w, refreshRuns);
  }
  runScope.onchange = () => void refreshRuns().catch(report);
  void refreshRuns().catch(report);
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
      void refreshRuns().catch(report);
    }
  }, 5000);
}
function boardroom() {
  shell(pages.board, pane("Commander · chair", `
    <div class="split"><label>Workspace<select id="boardWorkspace">${roomOptions}</select></label>
    <label>Observation for review<select id="boardEvidence"><option value="">No observation selected</option></select></label></div>
    <label>Agenda<textarea maxlength="1600" id="agenda"></textarea></label>
    <fieldset><legend>Participants</legend><div class="bar">${ids.map(id => `<label>
      <input type="checkbox" data-member="${id}" ${id === "commander" ? "checked disabled" : ""}> ${id}</label>`).join("")}</div></fieldset>
    <div class="bar">${btn("begin", "Open meeting")}${btn("nextSpeaker", "Invite next")}${btn("interrupt", "Interrupt")}
      <a href="#overview" id="boardPlayback">Fleet playback</a></div>
    <p id="speaker" role="status">Choose an agenda and participants.</p><div id="minutes" class="fleet-conversation"></div>
    <label>Record<select id="entry">${choices(["Owner", "Decision", "Action item", "Summary"])}</select></label>
    <label>Text<textarea id="message" maxlength="1000"></textarea></label>
    ${btn("record", "Add to transcript")}${btn("saveMeeting", "Save workspace minutes")}
  `), "board");
  const minutes = el("minutes"), speaker = el("speaker"), next = el("nextSpeaker");
  const workspace = el("boardWorkspace"), evidence = el("boardEvidence");
  let thread, agenda, pinnedEvidence, queue = [], paused = false, busy = false, last = [];
  let fleetSpeech;
  const fleetPanel = document.createElement("article");
  fleetPanel.hidden = true;
  fleetPanel.className = "hq";
  fleetPanel.innerHTML = '<h2>Fleet speech</h2><label>Mission ID <input id="speechMission" type="number" min="1"></label>' +
    btn("loadSpeech", "Find briefings") + '<div id="pendingSpeech"></div>' +
    btn("allowSpeech", "Allow selected briefings") + '<p id="speechStatus" role="status"></p>' +
    '<meter id="speechLevel" aria-label="Audio level" max="0.25" value="0"></meter><div id="speechTranscript"></div>';
  minutes.closest("article").after(fleetPanel);
  let selectedMission, speechBusy = false;
  optional("/api/voice").then(async voice => {
    if (!voice?.live || !fleetPanel.isConnected) return;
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
      if (paused || speechBusy || !selectedMission || participants.length < 1 || participants.length > 5) return;
      allow.disabled = true;
      speechBusy = true;
      transcript.replaceChildren();
      state.textContent = "Preparing briefing";
      try {
        await fleetSpeech.turn({participants,mission:selectedMission});
      } finally {
        speechBusy = false;
        allow.disabled = !selectedMission || !pending.querySelector("input");
      }
    };
  }).catch(report);
  leave = () => fleetSpeech?.dispose();
  const endpoint = () => "/api/fleet/" + workspace.value + "/messages";
  const requestIds = new Map();
  const write = (target, text, kind, requestId = crypto.randomUUID()) => post(endpoint(), {
    requestId, target, text, kind, thread, evidenceId: pinnedEvidence || evidence.value || undefined,
  });
  function updateNext() {
    const waiting = last.some(m => m.kind === "instruction" && ["queued", "leased"].includes(m.delivery));
    next.disabled = busy || paused || waiting || queue.length === 0;
    if (thread && !paused && !busy) speaker.textContent = waiting ? "Waiting for the correlated specialist reply." :
      queue.length ? "Next review · " + queue[0] : "All invited reviews resolved.";
  }
  async function refresh() {
    const w = workspace.value, current = thread;
    const data = await api(endpoint() + (current ? "?thread=" + encodeURIComponent(current) : ""));
    if (!minutes.isConnected || w !== workspace.value || thread !== current) return;
    const selected = evidence.value;
    if (!current) evidence.innerHTML = opt("", "No observation selected") + data.messages.filter(m => m.kind === "observation")
      .map(m => opt(m.id, m.origin + " · " + m.text.slice(0, 92))).join("");
    if ([...evidence.options].some(o => o.value === selected)) evidence.value = selected;
    if (!thread) return;
    last = data.messages.filter(m => m.thread === thread);
    const markup = last.map(m => `<article class="fleet-message">
      ${row(m.origin + " · " + m.kind + " · " + m.delivery, m.text)}
      ${m.evidence.map(e => `<p class="sub">${esc(e.classification)} · ${esc(e.source)} · ${esc(e.at)} · ${esc(e.id)}</p>`).join("")}</article>`).join("");
    if (minutes.dataset.markup !== markup) { minutes.innerHTML = markup; minutes.dataset.markup = markup; }
    updateNext();
  }
  el("boardPlayback").onclick = () => { if (thread) fleetSelection = { workspace: workspace.value, thread }; };
  workspace.onchange = () => void refresh().catch(report);
  next.disabled = true;
  el("begin").onclick = async () => {
    agenda = el("agenda").value.trim();
    if (!agenda) { speaker.textContent = "Enter an agenda."; return; }
    pinnedEvidence = evidence.value;
    el("begin").disabled = true;
    try {
      const first = await write("commander", "Agenda · " + agenda, "decision");
      thread = first.thread;
      queue = [...app.querySelectorAll("[data-member]:checked")].map(b => b.dataset.member);
      app.querySelectorAll("[data-member],#agenda,#boardWorkspace,#boardEvidence").forEach(b => { b.disabled = true; });
      await refresh();
    } catch (error) { pinnedEvidence = undefined; el("begin").disabled = false; report(error); }
  };
  next.onclick = async () => {
    if (!queue.length || next.disabled) return;
    busy = true; updateNext();
    const agent = queue[0];
    if (!requestIds.has(agent)) requestIds.set(agent, crypto.randomUUID());
    try {
      const invitation = await write(agent, ("Review the cited evidence for this agenda · " + agenda).slice(0, 1600), undefined, requestIds.get(agent));
      queue.shift();
      last.push(invitation);
    } catch (error) { report(error); }
    finally { busy = false; updateNext(); await refresh().catch(report); }
  };
  el("interrupt").onclick = e => {
    paused = !paused;
    if (paused) fleetSpeech?.interrupt();
    e.target.textContent = paused ? "Resume" : "Interrupt";
    speaker.textContent = paused ? "Owner has the floor. Existing read-only reviews may finish." : "Invitations resumed.";
    updateNext();
  };
  el("record").onclick = async () => {
    if (!thread || !el("message").value.trim()) return;
    await write("commander", el("entry").value + " · " + el("message").value.trim(), "decision");
    el("message").value = "";
    await refresh();
  };
  el("saveMeeting").onclick = async () => {
    if (!thread) return;
    await saveRecord(workspace.value, "Boardroom minutes", last.map(m => m.origin + " · " + m.kind + " · " + m.text).join("\n").slice(0, 3900));
    speaker.textContent = "Minutes saved in the meeting workspace.";
  };
  void refresh().catch(report);
  timer = setInterval(() => { if (!document.hidden) void refresh().catch(report); }, 2500);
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
