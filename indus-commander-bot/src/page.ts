import { commandNav, commandStyles } from '../../indus-bot-core/src/identity';
export function commanderPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
  <title>Commander · INDUS</title>
  <style>
    :root { color-scheme: dark; --ink:#d7e6f2; --muted:#8fa9ba; --cyan:#7ee0ff; --brass:#e7b15a; --bad:#e07a6a; --ok:#8fd3a4; --line:rgba(126,224,255,.18); --panel:rgba(8,14,24,.72); }
    * { box-sizing: border-box; }
    html, body { margin:0; min-height:100%; background:#070b12; color:var(--ink); font: 14px/1.5 "Avenir Next", "Segoe UI", sans-serif; }
    canvas { position:fixed; inset:0; width:100%; height:100%; z-index:0; pointer-events:none; }
    .ui { position:relative; z-index:1; min-height:100vh; display:flex; flex-direction:column; gap:14px; padding:18px 22px 24px; }
    header { display:flex; justify-content:space-between; gap:16px; align-items:flex-end; flex-wrap:wrap; }
    h1 { font-family: Georgia, serif; font-weight:500; margin:0; font-size:30px; letter-spacing:-.03em; }
    .mark { color:var(--cyan); letter-spacing:.18em; font-size:11px; }
    .controls { display:flex; align-items:center; gap:14px; }
    .live { display:inline-flex; align-items:center; gap:8px; padding:6px 12px; border:1px solid var(--line); border-radius:999px; font-size:12px; letter-spacing:.06em; color:var(--muted); background:var(--panel); }
    .live i { width:8px; height:8px; border-radius:50%; background:var(--ok); box-shadow:0 0 0 0 rgba(143,211,164,.6); animation:beat 2s infinite; }
    .live.paused i { background:var(--brass); animation:none; }
    @keyframes beat { 70% { box-shadow:0 0 0 8px rgba(143,211,164,0); } 100% { box-shadow:0 0 0 0 rgba(143,211,164,0); } }
    button { background:var(--cyan); color:#041018; border:0; border-radius:999px; padding:9px 18px; font:inherit; font-weight:600; cursor:pointer; }
    button:disabled { opacity:.55; cursor:progress; }
    button:focus-visible, textarea:focus-visible, summary:focus-visible { outline:2px solid var(--brass); outline-offset:2px; }
    .layout { display:grid; grid-template-columns: minmax(280px,340px) minmax(0,1fr) minmax(240px,300px); gap:14px; flex:1; min-height:440px; }
    section, .panel { background:var(--panel); border:1px solid var(--line); border-radius:18px; padding:14px; backdrop-filter: blur(8px); min-width:0; }
    .layout > section { display:flex; flex-direction:column; max-height:calc(100vh - 230px); min-height:440px; }
    h2 { margin:0 0 10px; font-size:12px; letter-spacing:.16em; color:#9fd8ea; font-weight:600; }
    .scroll { overflow:auto; flex:1; min-height:0; padding-right:4px; }

    .thought { border-top:1px solid var(--line); padding:9px 0; }
    .thought:first-child { border-top:0; padding-top:0; }
    .thought time { display:block; color:var(--brass); font:600 11px/1.4 ui-monospace, monospace; margin-bottom:2px; }
    .thought p { margin:0; word-break:break-word; }
    .snap-head { font-weight:600; margin:0 0 6px; }
    .snap-head small { color:var(--muted); font-weight:400; }
    .snap-row { display:grid; grid-template-columns:1fr auto; gap:2px 10px; padding:6px 8px; margin:0 0 4px; border-radius:10px; border:1px solid var(--line); border-left-width:3px; }
    .snap-row b { font-weight:600; }
    .snap-row span { color:var(--muted); grid-column:1 / -1; font-size:13px; }
    .snap-row em { font-style:normal; font-size:11px; color:var(--muted); justify-self:end; grid-row:1; grid-column:2; }
    .snap-row.warn { border-left-color:var(--brass); background:rgba(231,177,90,.08); }
    .snap-row.bad { border-left-color:var(--bad); background:rgba(224,122,106,.1); }
    .snap-row.live { border-left-color:var(--cyan); background:rgba(126,224,255,.07); }
    .snap-row.warn span, .snap-row.bad span { color:#f0d9b0; }
    details.quiet { margin-top:6px; color:var(--muted); font-size:13px; }
    details.quiet summary { cursor:pointer; }
    details.quiet p { margin:6px 0 0; }

    .fleet svg { width:100%; height:auto; min-height:300px; flex:1; min-height:0; }
    .fleet .scroll { display:flex; flex-direction:column; overflow:hidden; }
    .node { fill:#102033; stroke:var(--cyan); stroke-width:1.4; }
    .node.warn { stroke:var(--brass); fill:#2a2113; }
    .node.bad { stroke:var(--bad); fill:#2c1713; }
    .node.live { fill:var(--cyan); }
    .spoke { stroke:rgba(126,224,255,.22); }
    .label { fill:var(--ink); font-size:12px; }
    .legend { display:flex; gap:16px; flex-wrap:wrap; color:var(--muted); font-size:12px; margin:6px 0 0; }
    .legend span::before { content:""; display:inline-block; width:9px; height:9px; border-radius:50%; border:1.5px solid var(--cyan); margin-right:6px; vertical-align:-1px; }
    .legend .l-live::before { background:var(--cyan); }
    .legend .l-warn::before { border-color:var(--brass); background:#2a2113; }
    .legend .l-bad::before { border-color:var(--bad); background:#2c1713; }
    #why { margin:10px 0 0; padding:10px 12px; border-left:3px solid var(--brass); background:rgba(231,177,90,.07); border-radius:0 10px 10px 0; color:var(--ink); }

    textarea { width:100%; min-height:200px; resize:vertical; background:#0b121c; color:inherit; border:1px solid rgba(126,224,255,.25); border-radius:10px; padding:10px; font:inherit; }
    .row { display:flex; gap:10px; align-items:center; margin-top:10px; }
    .note { color:var(--muted); font-size:12px; }
    .note.err { color:var(--bad); }

    .bottom { display:grid; grid-template-columns: minmax(0,1.4fr) minmax(0,.8fr); gap:14px; }
    .cards { display:flex; gap:10px; overflow:auto; padding-bottom:4px; }
    .card { flex:0 0 220px; background:rgba(231,177,90,.06); border:1px solid rgba(231,177,90,.3); border-radius:14px; padding:10px 12px; }
    .card b { color:var(--brass); }
    .card div { color:var(--muted); font-size:13px; }
    .card div:nth-of-type(1) { color:var(--ink); }
    .empty { color:var(--muted); margin:0; }
    .rej { padding:6px 0; border-top:1px solid var(--line); font-size:13px; }
    .rej:first-child { border-top:0; padding-top:0; }
    .rej b { color:var(--bad); font-weight:600; }

    @media (max-width: 1100px) { .layout { grid-template-columns: minmax(260px,320px) minmax(0,1fr); } .layout > section:last-child { grid-column:1 / -1; min-height:0; } textarea { min-height:110px; } }
    @media (max-width: 760px) {
      .ui { padding:14px 14px 20px; }
      .layout, .bottom { grid-template-columns:1fr; }
      .layout > section { max-height:none; min-height:0; }
      .controls { width:100%; justify-content:space-between; }
    }
    @media (prefers-reduced-motion: reduce) { .live i { animation:none; } }
  ${commandStyles}
</style>
</head>
<body>
<canvas id="orb" aria-hidden="true"></canvas>
<div class="ui">
  ${commandNav('commander')}
  <header>
    <div><div class="mark">INDUS COMMANDER</div><h1 id="title">Morning watch</h1></div>
    <div class="controls">
      <span class="live" id="live"><i></i><span id="pause">Connecting</span></span>

      <button id="plan" type="button">Run the day</button>
    </div>
  </header>
  <div class="layout">
    <section><h2>THOUGHTS</h2><div class="scroll" id="thoughts"></div></section>
    <section class="fleet"><h2>FLEET</h2><div class="scroll"><svg id="graph" viewBox="0 0 720 470" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Fleet graph"></svg>
      <div class="legend"><span class="l-idle">Online, idle</span><span class="l-live">Running</span><span class="l-warn">Needs a look</span><span class="l-bad">Unreachable</span></div>
      <p id="why">Decisions show their reasoning here.</p></div></section>
    <section><h2>GOALS</h2><textarea id="goals" aria-label="Goals" placeholder="Grow organic traffic for MailForge. Keep every public reply in the inbox."></textarea>
      <div class="row"><button id="save" type="button">Save goals</button><span class="note" id="saved"></span></div></section>
  </div>
  <div class="bottom">
    <div class="panel"><h2>TODAY</h2><div class="cards" id="cards"></div></div>
    <div class="panel"><h2>REJECTED</h2><div id="rejected"></div></div>
  </div>
</div>
<script>
  const $ = (id) => document.getElementById(id);
  const canvas = $('orb');
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const dots = Array.from({length: 48}, (_, i) => ({ a: i / 48 * Math.PI * 2, r: 70 + (i % 5) * 18, s: 0.004 + (i % 3) * 0.002 }));
  let pulse = 0.4;
  function frame() {
    const w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.clearRect(0, 0, w, h);
    const x = w * 0.52, y = h * 0.46;
    const g = ctx.createRadialGradient(x, y, 20, x, y, 220 * dpr);
    g.addColorStop(0, 'rgba(126,224,255,' + (0.25 + pulse * 0.35) * 0.6 + ')');
    g.addColorStop(1, 'rgba(7,11,18,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 240 * dpr, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(126,224,255,.3)'; ctx.lineWidth = 1.2 * dpr;
    for (const dot of dots) {
      dot.a += dot.s * (0.6 + pulse);
      ctx.beginPath();
      ctx.arc(x + Math.cos(dot.a) * dot.r * dpr, y + Math.sin(dot.a * 1.3) * dot.r * 0.62 * dpr, 2.2 * dpr, 0, 7);
      ctx.stroke();
    }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  function headers(){ const h = {'content-type':'application/json'}; if (window.__INDUS_CSRF__) h['x-csrf-token'] = window.__INDUS_CSRF__; return h; }
  async function api(path, opts){
    const res = await fetch(path, Object.assign({headers: headers()}, opts || {}));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  }
  function esc(v){ return String(v ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

  // The plan task logs the fleet as one long "bot: status, pending N, result | bot: ..." line.
  // Split it into one row per bot and surface the ones that need a look.
  function parseSnap(part){
    const text = part.trim();
    let m = /^([\\w-]+): unreachable$/.exec(text);
    if (m) return { id:m[1], status:'unreachable', pending:0, rest:'Did not answer.', level:'bad' };
    m = /^([\\w-]+): ([^,]+), pending (\\d+),? ?(.*)$/.exec(text);
    if (!m) return null;
    const pending = Number(m[3]), rest = m[4] || '';
    const disk = /disk\\s+(\\d+)%/i.exec(rest);
    const level = /unreachable|offline|error|down/i.test(rest) ? 'bad'
      : (pending > 0 || (disk && Number(disk[1]) >= 80)) ? 'warn'
      : m[2] === 'running' ? 'live' : 'ok';
    return { id:m[1], status:m[2], pending, rest, level };
  }
  function snapshotOf(text){
    const parts = String(text).split(' | ');
    if (parts.length < 3) return null;
    const rows = parts.map(parseSnap).filter(Boolean);
    return rows.length >= Math.ceil(parts.length * 0.6) ? rows : null;
  }
  function renderThought(t){
    const time = new Date(t.at).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit', second:'2-digit' });
    const rows = snapshotOf(t.text);
    if (!rows) return '<div class="thought"><time>'+time+'</time><p>'+esc(t.text)+'</p></div>';
    const attention = rows.filter(r => r.level !== 'ok');
    const quiet = rows.filter(r => r.level === 'ok');
    const detail = (r) => r.rest || (r.status === 'idle' ? 'Idle' : r.status);
    return '<div class="thought"><time>'+time+'</time><p class="snap-head">Fleet check <small>· '+rows.length+' bots, '+attention.length+' to look at</small></p>'
      + attention.map(r => '<div class="snap-row '+r.level+'"><b>'+esc(r.id)+'</b><em>'+esc(r.status)+(r.pending ? ' · '+r.pending+' pending' : '')+'</em><span>'+esc(detail(r))+'</span></div>').join('')
      + (quiet.length ? '<details class="quiet"><summary>'+quiet.length+' idle, nothing to report</summary><p>'+quiet.map(r => esc(r.id)).join(', ')+'</p></details>' : '')
      + '</div>';
  }
  function levelsFrom(thoughts){
    for (let i = thoughts.length - 1; i >= 0; i--) {
      const rows = snapshotOf(thoughts[i].text);
      if (rows) return Object.fromEntries(rows.map(r => [r.id, r.level]));
    }
    return {};
  }

  function drawGraph(fleet, levels){
    const W = 720, H = 470, cx = W / 2, cy = H / 2, rx = 250, ry = 165, n = fleet.length;
    if (!n) { $('graph').innerHTML = '<text class="label" x="'+cx+'" y="'+cy+'" text-anchor="middle">Fleet data unavailable.</text>'; return; }
    const nodes = fleet.map((bot, i) => {
      const a = -Math.PI / 2 + i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const side = c > 0.3 ? 1 : c < -0.3 ? -1 : 0;
      return { id: bot.id, level: levels[bot.id] || 'unknown', x: cx + c * rx, y: cy + s * ry,
        lx: cx + c * rx + side * 16, ly: cy + s * ry + (side ? 4 : (s < 0 ? -16 : 24)), anchor: side > 0 ? 'start' : side < 0 ? 'end' : 'middle' };
    });
    $('graph').innerHTML = nodes.map(p => '<line class="spoke" x1="'+cx+'" y1="'+cy+'" x2="'+p.x.toFixed(1)+'" y2="'+p.y.toFixed(1)+'"/>').join('')
      + '<circle cx="'+cx+'" cy="'+cy+'" r="24" fill="#123" stroke="#e7b15a" stroke-width="1.5"/><text class="label" x="'+cx+'" y="'+(cy+4)+'" text-anchor="middle" style="font-size:10px;letter-spacing:.1em">HUB</text>'
      + nodes.map(p => '<g><circle class="node '+p.level+'" cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" r="9"/><text class="label" x="'+p.lx.toFixed(1)+'" y="'+p.ly.toFixed(1)+'" text-anchor="'+p.anchor+'">'+esc(p.id)+'</text></g>').join('');
  }

  function draw(data){
    const thoughts = data.thoughts || [];
    pulse = data.paused ? 0.15 : Math.min(1, 0.35 + thoughts.length / 20);
    $('pause').textContent = data.paused ? 'Paused' : 'Feed connected';
    $('live').className = 'live' + (data.paused ? ' paused' : '');
    $('title').textContent = data.paused ? 'Holding' : 'Morning watch';

    const box = $('thoughts');
    const pinned = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    const html = thoughts.slice(-12).map(renderThought).join('') || '<p class="empty">The morning pass has not run.</p>';
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; if (pinned) box.scrollTop = box.scrollHeight; }

    drawGraph(data.fleet || [], levelsFrom(thoughts));
    const last = (data.decisions || []).at(-1);
    $('why').textContent = last ? last.reasoning : 'Decisions show their reasoning here.';
    $('cards').innerHTML = (last && last.actions || []).map(a => '<div class="card"><b>'+esc(a.botId)+'</b><div>'+esc(a.task)+'</div><div>'+esc(a.reason)+'</div></div>').join('') || '<p class="empty">No plan yet.</p>';
    $('rejected').innerHTML = (last && last.rejected || []).map(a => '<div class="rej"><b>'+esc(a.action.botId)+' / '+esc(a.action.task)+'</b> — '+esc(a.reason)+'</div>').join('') || '<p class="empty">Nothing blocked on the last pass.</p>';
    if (data.goals && document.activeElement !== $('goals')) $('goals').value = data.goals;
  }

  async function refresh(){ try { draw(await api('api/feed')); } catch (error) { $('pause').textContent = 'Unavailable'; $('live').className = 'live paused'; $('why').textContent = error.message; } }
  $('plan').onclick = async () => {
    const btn = $('plan'); btn.disabled = true; btn.textContent = 'Queuing…';
    try { await api('api/jobs/run', { method:'POST', body: JSON.stringify({ task:'plan', dryRun:false }) }); btn.textContent = 'Queued'; }
    catch (error) { btn.textContent = 'Run the day'; $('why').textContent = error.message; }
    setTimeout(() => { btn.disabled = false; btn.textContent = 'Run the day'; refresh(); }, 2500);
  };
  $('save').onclick = async () => {
    const note = $('saved'); note.className = 'note'; note.textContent = 'Saving…';
    try { await api('api/goals', { method:'PUT', body: JSON.stringify({ goals: $('goals').value }) }); note.textContent = 'Saved.'; }
    catch (error) { note.className = 'note err'; note.textContent = error.message; }
    setTimeout(() => { note.textContent = ''; }, 3000);
  };
  refresh(); setInterval(() => { if (!document.hidden) refresh(); }, 2000);
</script>
</body></html>`;
}
