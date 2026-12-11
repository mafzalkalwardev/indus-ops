import type { FieldSpec } from './protocol';

export function renderBotPage(input: {
  id: string;
  name: string;
  description: string;
  accent: string;
  fields: FieldSpec[];
  settings: Record<string, unknown>;
  secretsSet: Record<string, boolean>;
  extraHtml?: string;
}): string {
  const boot = JSON.stringify({
    id: input.id,
    fields: input.fields,
    settings: input.settings,
    secretsSet: input.secretsSet,
  }).replaceAll('<', '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${escapeHtml(input.name)} · INDUS</title>
  <style>
    :root { color-scheme: dark; --bg:#10140f; --card:#1a211c; --ink:#e7eee4; --muted:#c5d0c4; --line:#2e382f; --accent:${input.accent}; --brass:#e0b15c; --bad:#ffb4a8; --ok:#b7e0c2; --cyan:#b8f3ff; --offline:#c8c2b8; }
    * { box-sizing: border-box; }
    body { margin:0; overflow-x:hidden; font: 15px/1.5 "Avenir Next", "Segoe UI", sans-serif; background:
      radial-gradient(900px 280px at 0 -10%, color-mix(in srgb, var(--accent) 22%, transparent), transparent 50%),
      var(--bg); color: var(--ink); }
    header { display:flex; gap:16px; align-items:flex-end; justify-content:space-between; padding:28px 22px 18px; border-bottom:1px solid var(--line); }
    .mark { font-family: Georgia, serif; letter-spacing:.14em; font-size:12px; color: var(--accent); }
    h1 { font-family: Georgia, serif; font-weight:500; font-size:34px; margin:0; letter-spacing:-.03em; }
    h2 { font-family: Georgia, serif; font-weight:500; font-size:20px; margin:0 0 12px; display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
    p { margin:4px 0 0; color: var(--muted); max-width: 68ch; }
    main { padding:18px 22px 48px; display:grid; gap:14px; min-width:0; }
    .metrics, .grid, .extra-metrics { display:grid; gap:14px; }
    .metrics, .extra-metrics { grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr)); }
    .grid { grid-template-columns: minmax(0, 1.1fr) minmax(0, .9fr); }
    article, .metric { background: color-mix(in srgb, var(--card) 92%, black); border:1px solid var(--line); border-radius:16px; padding:16px; min-width:0; }
    .metric span, .sub { color: var(--muted); font-size:12px; }
    .metric b { display:block; font-family: Georgia, serif; font-size:22px; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .metric.hot { border-color: var(--bad); }
    .metric.hot b { color: var(--bad); }
    button, input, textarea, select { font: inherit; color: inherit; }
    button { background: var(--accent); color:#1a1408; border:0; border-radius:999px; padding:8px 14px; cursor:pointer; }
    button.ghost { background:transparent; color:var(--ink); border:1px solid var(--line); }
    button.danger { background: transparent; color: var(--bad); border:1px solid var(--bad); }
    button:disabled { opacity:.6; cursor:wait; }
    button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
    textarea, input[type=text], input[type=number], input[type=password] { width:100%; max-width:100%; background:#0e120f; border:1px solid var(--line); border-radius:10px; padding:8px 10px; }
    textarea { min-height: 88px; resize: vertical; }
    fieldset { border:0; margin:0; padding:0; display:grid; gap:10px; }
    legend { font-family: Georgia, serif; color: var(--ink); margin-bottom:4px; }
    label { display:grid; gap:4px; margin:0; font-size:13px; color: var(--muted); }
    .row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
    .job, .approval { border-top:1px solid var(--line); padding:12px 0; display:grid; gap:6px; }
    .status, .pill { border-radius:999px; padding:2px 8px; border:1px solid var(--line); font-size:12px; }
    .status { display:inline-flex; align-items:center; gap:8px; padding:6px 12px; }
    .dot { width:8px; height:8px; border-radius:50%; background: var(--ok); flex:none; }
    .status.running { color: var(--cyan); }
    .status.running .dot { background: var(--cyan); }
    .status.error { color: var(--bad); }
    .status.error .dot { background: var(--bad); }
    .status.ok { color: var(--ok); }
    .status.offline { color: var(--offline); }
    .status.offline .dot { background: var(--offline); }
    .pill.run { color:#1a1408; background: var(--accent); border-color: transparent; }
    .pill.bad { color: var(--bad); }
    .pill.ok { color: var(--ok); }
    .badge { background:#0e120f; border:1px solid var(--line); border-radius:999px; padding:1px 8px; font-family: "Avenir Next", "Segoe UI", sans-serif; font-size:12px; }
    #logs { white-space: pre-wrap; word-break: break-word; margin:0; color:#d5e0d4; font: 12px/1.45 ui-monospace, monospace; max-height: 280px; overflow:auto; }
    .log.error { color: var(--bad); }
    .log.warn { color: var(--brass); }
    .banner { border:1px solid var(--bad); color: var(--bad); border-radius:12px; padding:10px 12px; }
    .check { display:flex; gap:8px; align-items:center; color: var(--ink); }
    .note { min-height: 1.2em; }
    #signals:empty, #extras:empty { display:none; }
    @media (max-width: 860px) {
      .metrics, .grid, .extra-metrics { grid-template-columns: 1fr; }
      header { flex-direction: column; align-items: flex-start; }
      header, main { padding-left: 14px; padding-right: 14px; }
      h1 { font-size: 28px; }
    }
  </style>
</head>
<body>
  <header>
    <div>
      <div class="mark">INDUS · ${escapeHtml(input.id)}</div>
      <h1>${escapeHtml(input.name)}</h1>
      <p>${escapeHtml(input.description)}</p>
    </div>
    <div class="status" id="pill" role="status" aria-live="polite"><span class="dot"></span><span id="pill-text">…</span></div>
  </header>
  <main>
    <section class="metrics" id="metrics"></section>
    <section id="signals" aria-live="polite"></section>
    <section class="grid">
      <article>
        <h2>Queue</h2>
        <div class="row">
          <button id="run" type="button">Run now</button>
          <label class="check"><input id="dry" type="checkbox" checked> Dry run</label>
        </div>
        <p id="run-note" class="sub note" role="status" aria-live="polite"></p>
        <div id="jobs"></div>
      </article>
      <article>
        <h2>Approvals <span class="badge" id="approval-count">0</span></h2>
        <p class="sub">Nothing here is sent, posted, or deployed until you approve it.</p>
        <p id="approval-note" class="sub note" role="status" aria-live="polite"></p>
        <div id="approvals"></div>
      </article>
    </section>
    <article id="extras-wrap" hidden>
      <h2>Today</h2>
      <div id="extras"></div>
    </article>
    <article>
      <h2>Logs</h2>
      <pre id="logs">Waiting for the first line.</pre>
    </article>
    <article>
      <h2>Settings</h2>
      <form id="settings"></form>
    </article>
    ${input.extraHtml || ''}
  </main>
  <script>
    const boot = ${boot};
    const $ = (id) => document.getElementById(id);
    function csrfHeaders(extra) {
      const headers = Object.assign({ 'content-type': 'application/json' }, extra || {});
      if (window.__INDUS_CSRF__) headers['x-csrf-token'] = window.__INDUS_CSRF__;
      return headers;
    }
    async function api(path, opts) {
      const res = await fetch(path, Object.assign({ headers: csrfHeaders() }, opts || {}));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || res.statusText);
      return data;
    }
    function escapeText(value) {
      return String(value ?? '').replace(/[&<>]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
    }
    function escapeAttr(value) {
      return escapeText(value).replace(/"/g, '&quot;');
    }
    const drawn = {};
    function setHtml(el, html) {
      if (!el) return false;
      const key = el.id || '';
      if (drawn[key] === html) return false;
      drawn[key] = html;
      el.innerHTML = html;
      return true;
    }
    function pill(kind, label) {
      const el = $('pill');
      el.className = 'status ' + kind;
      $('pill-text').textContent = label;
    }
    function statusKind(state) {
      if (!state) return ['offline', 'Offline'];
      if (state.status === 'running') return ['running', 'Running'];
      if (state.status === 'error') return ['error', 'Error'];
      return ['ok', 'Idle'];
    }
    function metric(label, value, hot) {
      return '<div class="metric'+(hot?' hot':'')+'"><span>'+escapeText(label)+'</span><b title="'+escapeAttr(value)+'">'+escapeText(value)+'</b></div>';
    }
    function jobHtml(job) {
      const when = job.finishedAt || job.createdAt;
      const time = when ? new Date(when).toLocaleString() : '';
      const kind = job.status === 'error' ? 'bad' : job.status === 'done' ? 'ok' : job.status === 'running' ? 'run' : '';
      return '<div class="job"><b>'+escapeText(job.task)+'</b><div class="row"><span class="pill '+kind+'">'+escapeText(job.status)+'</span>'+(job.dryRun?'<span class="pill">Dry run</span>':'')+'<span class="sub">'+escapeText(time)+'</span></div><div class="sub">'+escapeText(job.summary || job.error || 'No result yet.')+'</div></div>';
    }
    function approvalsBusy() {
      const active = document.activeElement;
      if (active && active.closest && active.closest('#approvals')) return true;
      return !!document.querySelector('#approvals textarea[data-dirty="1"]');
    }
    function autosize(root) {
      root.querySelectorAll('textarea').forEach((box) => {
        box.style.height = 'auto';
        box.style.height = Math.min(box.scrollHeight, 320) + 'px';
      });
    }
    function signals(state) {
      const notes = [];
      const summary = String(state.lastSummary || '');
      const disk = /Disk\\s+(\\d+(?:\\.\\d+)?)%/.exec(summary);
      const sites = /(\\d+)\\/(\\d+)\\s+sites up/.exec(summary);
      if (sites && sites[1] !== sites[2]) notes.push(sites[1]+' of '+sites[2]+' sites are up. Open the last run for the ones that failed.');
      if (disk && Number(disk[1]) >= 80) notes.push('Disk is at '+disk[1]+'%. Free space before the next backup or install.');
      if ((state.pendingApprovals || 0) > 0) notes.push(state.pendingApprovals+' draft'+(state.pendingApprovals===1?'':'s')+' waiting. Nothing goes out until you approve it.');
      return notes.map((note) => '<p class="banner">'+escapeText(note)+'</p>').join('');
    }
    function extrasHtml(extras) {
      if (!extras || typeof extras !== 'object') return '';
      const cards = [];
      if (extras.today && typeof extras.today.n === 'number') cards.push(metric('Hits today', String(extras.today.n), false));
      let rest = '';
      if (extras.latest && extras.latest.title) {
        rest += '<article class="job"><b>'+escapeText(extras.latest.title)+'</b><div class="sub">'+escapeText(extras.latest.created_at || '')+'</div><div class="sub">'+escapeText(extras.latest.body || '')+'</div></article>';
      }
      if (Array.isArray(extras.clients)) {
        rest += extras.clients.map((client) => '<div class="job"><b>'+escapeText(client.name || 'Unnamed')+'</b><div class="sub">'+escapeText(client.stage || '')+' · '+escapeText(client.touched_at || '')+'</div></div>').join('') || '<p class="sub">No clients yet. Inquiries and leads will add them.</p>';
      }
      return (cards.length ? '<div class="extra-metrics">'+cards.join('')+'</div>' : '') + rest;
    }
    function mediaHtml(state) {
      const files = (state.jobs || []).filter((job) => job.task === 'render' && (job.summary || job.finishedAt));
      if (!files.length) return '<p class="sub">No reels yet. Queue a render. Posting a file still needs an approval.</p>';
      return files.map((job) => '<div class="job"><b>'+escapeText(job.summary || 'Rendered reel')+'</b><div class="sub">'+escapeText(job.finishedAt ? new Date(job.finishedAt).toLocaleString() : 'In progress')+'</div><div class="sub">Size stays on disk. Posting still needs approval.</div></div>').join('');
    }
    function render(state) {
      const kind = statusKind(state);
      pill(kind[0], kind[1]);
      const model = state.llm && state.llm.model ? state.llm.model + (state.llm.reachable === false ? ' (offline)' : '') : 'Not set';
      const last = state.lastRunAt ? new Date(state.lastRunAt).toLocaleString() : 'Not yet';
      const pending = String(state.pendingApprovals || 0);
      const queued = String((state.queue && state.queue.queued) || 0);
      setHtml($('metrics'), [
        metric('Last run', last, false),
        metric('Pending', pending, Number(pending) > 0),
        metric('Queue', queued, false),
        metric('Model', model, state.llm && state.llm.reachable === false),
      ].join(''));
      setHtml($('signals'), signals(state));
      const jobs = (state.jobs || []).map(jobHtml).join('') || '<p class="sub">Nothing is queued. Choose Run now to check this bot, or wait for the scheduler.</p>';
      setHtml($('jobs'), jobs);
      const count = (state.approvals || []).length;
      $('approval-count').textContent = String(count);
      if (!approvalsBusy()) {
        const approvals = (state.approvals || []).map((item) => '<div class="approval" data-id="'+item.id+'"><div class="row"><span class="pill">'+escapeText(item.type)+'</span></div><b>'+escapeText(item.title)+'</b><div class="sub">'+escapeText(item.summary || '')+'</div><label>Draft<textarea>'+escapeText(item.body)+'</textarea></label><div class="row"><button type="button" data-act="approve">Approve</button><button type="button" class="ghost danger" data-act="reject">Reject</button></div></div>').join('') || '<p class="sub">No drafts waiting. Mail, posts, and fixes will land here for approval.</p>';
        if (setHtml($('approvals'), approvals)) autosize($('approvals'));
      }
      const box = $('logs');
      const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
      const logs = (state.logs || []).map((line) => {
        const level = String(line.level || 'info');
        const cls = level === 'error' || level === 'warn' ? level : 'info';
        return '<span class="log '+cls+'">'+escapeText(String(line.createdAt || '').slice(11, 19))+'  '+escapeText(level)+'  '+escapeText(line.message)+'</span>';
      }).join('\\n') || 'No log lines yet. A run will write them here.';
      if (drawn.logs !== logs) {
        drawn.logs = logs;
        box.innerHTML = logs;
        if (atBottom) box.scrollTop = box.scrollHeight;
      }
      const extra = extrasHtml(state.extras);
      $('extras-wrap').hidden = !extra;
      setHtml($('extras'), extra);
      const media = $('media');
      if (media) setHtml(media, mediaHtml(state));
    }
    function settingsForm(data) {
      const form = $('settings');
      const fields = boot.fields.map((field) => {
        const value = data.settings[field.key];
        if (field.type === 'bool') return '<label class="check"><input type="checkbox" name="'+field.key+'" '+(value?'checked':'')+'> '+escapeText(field.label)+'</label>';
        if (field.type === 'lines') return '<label>'+escapeText(field.label)+'<textarea name="'+field.key+'">'+escapeText(Array.isArray(value)?value.join('\\n'):value||'')+'</textarea></label>';
        const type = field.secret ? 'password' : field.type === 'number' ? 'number' : 'text';
        const placeholder = field.secret && data.secretsSet[field.key] ? 'Saved. Leave blank to keep it.' : '';
        return '<label>'+escapeText(field.label)+'<input type="'+type+'" name="'+field.key+'" value="'+escapeAttr(field.secret?'':value??'')+'" placeholder="'+escapeAttr(placeholder)+'"></label>';
      }).join('');
      form.innerHTML = '<fieldset><legend>Configuration</legend>'+fields+'</fieldset><div class="row"><button id="save" type="submit">Save settings</button><span class="sub" id="saved" role="status" aria-live="polite"></span></div>';
    }
    async function refresh() {
      if (document.hidden) return;
      const state = await api('api/status');
      render(state);
    }
    $('run').onclick = async () => {
      const button = $('run');
      button.disabled = true;
      button.textContent = 'Queuing...';
      $('run-note').textContent = '';
      try {
        await api('api/jobs/run', { method:'POST', body: JSON.stringify({ task: 'auto', dryRun: $('dry').checked }) });
        await refresh();
        $('run-note').textContent = 'Queued.';
      } catch (error) {
        $('run-note').textContent = error.message;
      }
      button.disabled = false;
      button.textContent = 'Run now';
    };
    $('approvals').addEventListener('input', (event) => {
      if (event.target && event.target.tagName === 'TEXTAREA') event.target.dataset.dirty = '1';
    });
    $('approvals').onclick = async (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const card = button.closest('.approval');
      const buttons = card.querySelectorAll('button');
      buttons.forEach((item) => { item.disabled = true; });
      $('approval-note').textContent = '';
      try {
        await api('api/approvals/'+card.dataset.id+'/'+button.dataset.act, { method:'POST', body: JSON.stringify({ body: card.querySelector('textarea').value }) });
        card.querySelector('textarea').dataset.dirty = '';
        await refresh();
      } catch (error) {
        $('approval-note').textContent = error.message;
        buttons.forEach((item) => { item.disabled = false; });
      }
    };
    $('settings').onsubmit = async (event) => {
      event.preventDefault();
      const save = $('save');
      save.disabled = true;
      $('saved').textContent = '';
      const data = {};
      try {
        for (const field of boot.fields) {
          const el = event.target.elements[field.key];
          if (!el) continue;
          if (field.type === 'bool') data[field.key] = el.checked;
          else if (field.type === 'number') data[field.key] = Number(el.value);
          else if (field.type === 'lines') data[field.key] = el.value.split(/\\n/).map((line) => line.trim()).filter(Boolean);
          else data[field.key] = el.value;
        }
        await api('api/settings', { method:'PUT', body: JSON.stringify(data) });
        $('saved').textContent = 'Saved.';
      } catch (error) {
        $('saved').textContent = error.message;
      }
      save.disabled = false;
    };
    settingsForm(boot);
    refresh().catch((error) => { pill('offline', 'Offline'); $('logs').textContent = error.message; });
    setInterval(() => refresh().catch(() => pill('offline', 'Offline')), 4000);
  </script>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
}
