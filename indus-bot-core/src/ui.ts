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
  const symbols: Record<string, string> = {"commander":"M0 -28L25 -14V14L0 28L-25 14V-14Z M0 -28V28 M-25 -14L25 14 M25 -14L-25 14","monitor":"M-30 0H-18L-9 -22L4 22L14 -10L21 0H30","seo":"M-8 -24A16 16 0 1 0 -8 8A16 16 0 1 0 -8 -24 M4 4L25 25","mailforge":"M-27 -18H27V18H-27Z M-27 -18L0 3L27 -18","inquiries":"M-27 -20H27V15H0L-15 27V15H-27Z M-15 -7H15 M-15 3H8","leads":"M-25 24V10Q0 -8 25 10V24 M0 -27A11 11 0 1 0 0 -5A11 11 0 1 0 0 -27","reports":"M-22 -28H12L24 -16V28H-22Z M12 -28V-16H24 M-12 -5H14 M-12 5H14 M-12 15H6","marketing":"M-26 -8H-10L24 -25V20L-10 5H-26Z M-18 5L-10 26H0L-7 6","scheduler":"M0 -28A28 28 0 1 0 0 28A28 28 0 1 0 0 -28 M0 -18V0L14 10","security":"M0 -28L25 -17V5Q20 22 0 30Q-20 22 -25 5V-17Z M-12 0L-3 10L15 -10","backup":"M-24 -18Q0 -35 24 -18V18Q0 35 -24 18Z M-24 -18Q0 -1 24 -18 M-24 0Q0 17 24 0","devops":"M-12 -16L-28 0L-12 16 M12 -16L28 0L12 16 M7 -24L-7 24","content":"M-23 23L-17 5L15 -27L27 -15L-5 17Z M-17 5L-5 17 M8 -20L20 -8","translator":"M-28 -20H0 M-14 -27V-20 M-24 -15Q-17 8 0 12 M-4 -15Q-12 5 -28 12 M5 26L17 -7L29 26 M10 14H24","crm":"M-26 -23H26V23H-26Z M-12 -12A7 7 0 1 0 -12 2A7 7 0 1 0 -12 -12 M-22 15Q-12 1 -2 15 M5 -10H19 M5 0H19 M5 10H19","invoice":"M-20 -28H20V28L10 22L0 28L-10 22L-20 28Z M-10 -12H10 M-10 0H10 M-10 12H5","support":"M-25 3V-5A25 25 0 0 1 25 -5V15Q25 27 7 27 M-25 0H-15V18H-25Z M15 0H25V18H15Z","competitor":"M0 -28A28 28 0 1 0 0 28A28 28 0 1 0 0 -28 M0 -17A17 17 0 1 0 0 17A17 17 0 1 0 0 -17 M0 0L20 -20","analytics":"M-28 24H28 M-22 24V0H-12V24 M-5 24V-15H5V24 M12 24V-26H22V24"};
  const identity = input.id.toLowerCase().replace(/^indus-/, '').replace(/-bot$/, '');
  const palette: Record<string,string> = {"commander":"#F4D58D","monitor":"#39E6B0","seo":"#84CC16","mailforge":"#60A5FA","inquiries":"#22D3EE","leads":"#FB923C","reports":"#C4B5FD","marketing":"#F472B6","scheduler":"#818CF8","security":"#F87171","backup":"#2DD4BF","devops":"#A78BFA","content":"#E879F9","translator":"#38BDF8","crm":"#FB7185","invoice":"#34D399","support":"#93C5FD","competitor":"#FBBF24","analytics":"#67E8F9"};
  const agentColor = palette[identity] || '#8bd9cc';
  const glyph = symbols[identity] || symbols.commander;
  const boot = JSON.stringify({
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
    :root { color-scheme: dark; --bg:#0f1311; --card:#1b221d; --ink:#e8eee4; --muted:#b7c4b6; --line:#313b33; --accent:${input.accent}; --danger:#e07a6a; --ok:#8fbf98; --warn:#e0b15c; }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body { margin:0; font: 15px/1.5 "Avenir Next", "Segoe UI", sans-serif; background:
      radial-gradient(900px 320px at 0 -10%, color-mix(in srgb, var(--accent) 24%, transparent), transparent 55%),
      var(--bg); color: var(--ink); min-height:100vh; }
    #fx { position:fixed; inset:0; width:100%; height:100%; z-index:0; pointer-events:none; opacity:.55; }
    .wrap { position:relative; z-index:1; }
    header { position:relative; display:flex; gap:16px; align-items:flex-end; justify-content:space-between; padding:30px 22px 20px; border-bottom:1px solid var(--line); overflow:hidden; }
    header .sweep { position:absolute; left:0; bottom:0; height:2px; width:100%; background:linear-gradient(90deg, transparent, var(--accent), transparent); background-size:40% 100%; background-repeat:no-repeat; opacity:.0; transition:opacity .4s; }
    body.is-running header .sweep { opacity:1; animation:sweep 1.6s linear infinite; }
    @keyframes sweep { from { background-position:-40% 0; } to { background-position:140% 0; } }
    .mark { font-family: Georgia, serif; letter-spacing:.16em; font-size:12px; color: var(--accent); animation:fade .8s both; }
    h1 { font-family: Georgia, serif; font-weight:500; font-size:36px; line-height:1.1; margin:2px 0 0; letter-spacing:-.03em; animation:rise .7s .05s both; }
    h2 { font-family: Georgia, serif; font-weight:500; font-size:20px; margin:0 0 12px; display:flex; align-items:center; gap:10px; }
    header p { margin:6px 0 0; color: var(--muted); max-width: 62ch; animation:fade .9s .15s both; }
    main { padding:18px 22px 48px; display:grid; gap:16px; }
    .metrics, .grid { display:grid; gap:14px; }
    .metrics { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
    .grid { grid-template-columns: 1.1fr .9fr; }
    article, .metric { background: color-mix(in srgb, var(--card) 90%, black); border:1px solid var(--line); border-radius:16px; padding:16px; min-width:0; backdrop-filter: blur(6px); transition:border-color .25s, transform .25s, box-shadow .25s; }
    article:hover, .metric:hover { border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); box-shadow:0 10px 30px -18px var(--accent); transform:translateY(-2px); }
    [data-reveal] { animation:rise .65s cubic-bezier(.2,.7,.2,1) both; animation-delay:calc(var(--i, 0) * 80ms); }
    @keyframes rise { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:none; } }
    @keyframes fade { from { opacity:0; } to { opacity:1; } }
    .metric b { display:block; font-family: Georgia, serif; font-size:22px; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .metric span, .sub { color: var(--muted); font-size:12px; }
    .metric.flash { animation:flash 1s; }
    @keyframes flash { 0% { box-shadow:0 0 0 0 color-mix(in srgb, var(--accent) 70%, transparent); } 100% { box-shadow:0 0 0 14px transparent; } }
    button, input, textarea, select { font: inherit; color: inherit; }
    button { position:relative; overflow:hidden; background: var(--accent); color:#10140f; font-weight:600; border:0; border-radius:999px; padding:9px 16px; cursor:pointer; transition:transform .15s, filter .15s, box-shadow .2s; }
    button:hover:not(:disabled) { filter:brightness(1.1); box-shadow:0 8px 22px -10px var(--accent); transform:translateY(-1px); }
    button:active:not(:disabled) { transform:scale(.97); }
    button:disabled { opacity:.6; cursor:progress; }
    button.ghost { background:transparent; color:var(--ink); border:1px solid var(--line); font-weight:500; }
    button.danger { background: transparent; color: var(--danger); border:1px solid var(--danger); font-weight:500; }
    button.busy::after { content:""; display:inline-block; width:12px; height:12px; margin-left:8px; vertical-align:-2px; border:2px solid currentColor; border-right-color:transparent; border-radius:50%; animation:spin .7s linear infinite; }
    @keyframes spin { to { transform:rotate(360deg); } }
    button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
    textarea, input[type=text], input[type=number], input[type=password] { width:100%; background:#0d110e; border:1px solid var(--line); border-radius:10px; padding:8px 10px; transition:border-color .2s, box-shadow .2s; }
    textarea:focus, input:focus { border-color:var(--accent); box-shadow:0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent); }
    textarea { min-height: 88px; resize:vertical; }
    label { display:grid; gap:4px; margin:0 0 10px; font-size:13px; color: var(--muted); }
    .row { display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
    .check { display:flex; gap:8px; align-items:center; color: var(--ink); }
    .pill { display:inline-flex; align-items:center; gap:7px; border-radius:999px; padding:3px 11px; border:1px solid var(--line); font-size:12px; transition:all .3s; }
    .pill::before { content:""; width:8px; height:8px; border-radius:50%; background:var(--ok); }
    .pill.run { color:var(--accent); border-color:var(--accent); }
    .pill.run::before { background:var(--accent); animation:beat 1.2s infinite; }
    .pill.bad { color: var(--danger); border-color:var(--danger); }
    .pill.bad::before { background:var(--danger); }
    .pill.ok { color: var(--ok); }
    .pill.plain::before { display:none; }
    .pill.queued { color:var(--warn); }
    .pill.queued::before { background:var(--warn); }
    @keyframes beat { 0% { box-shadow:0 0 0 0 color-mix(in srgb, var(--accent) 80%, transparent); } 100% { box-shadow:0 0 0 9px transparent; } }
    .count { background:var(--warn); color:#221a0c; border-radius:999px; padding:0 9px; font:700 12px/20px "Avenir Next", sans-serif; }
    .count:empty { display:none; }
    .count.pop { animation:pop .5s; }
    @keyframes pop { 40% { transform:scale(1.35); } }

    .job { display:grid; grid-template-columns:1fr auto; gap:2px 10px; border-top:1px solid var(--line); padding:10px 0; }
    .job:first-child { border-top:0; }
    .job.new, .approval.new, .ln.new { animation:slide .55s cubic-bezier(.2,.7,.2,1) both; }
    @keyframes slide { from { opacity:0; transform:translateX(-14px); } to { opacity:1; transform:none; } }
    .job .meta { grid-column:1 / -1; color:var(--muted); font-size:13px; word-break:break-word; }
    .job .meta.err { color:var(--danger); }
    .job.running { position:relative; }
    .job.running::after { content:""; position:absolute; left:0; right:0; bottom:-1px; height:2px; background:linear-gradient(90deg, transparent, var(--accent), transparent); background-size:35% 100%; background-repeat:no-repeat; animation:sweep 1.4s linear infinite; }
    .approval { border-top:1px solid var(--line); padding:12px 0; }
    .approval.new { animation:slide .55s both, glow 2.4s .5s; }
    @keyframes glow { 0%,100% { background:transparent; } 30% { background:color-mix(in srgb, var(--warn) 12%, transparent); } }
    .approval textarea { margin:8px 0; min-height:110px; }
    .approval .err { color:var(--danger); font-size:13px; margin:6px 0 0; }
    .logs { max-height:300px; overflow:auto; font:12px/1.55 ui-monospace, SFMono-Regular, monospace; color:#d5e0d4; }
    .ln { display:grid; grid-template-columns:auto auto 1fr; gap:10px; padding:1px 0; word-break:break-word; }
    .ln time { color:#7f8d80; }
    .ln b { font-weight:600; color:var(--muted); text-transform:uppercase; font-size:11px; }
    .ln.error b, .ln.error span { color:var(--danger); }
    .ln.warn b, .ln.warn span { color:var(--warn); }
    .caret::after { content:"▍"; color:var(--accent); animation:blink 1s steps(2) infinite; margin-left:2px; }
    @keyframes blink { 50% { opacity:0; } }
    .empty { color:var(--muted); font-size:14px; margin:4px 0 0; }
    #toast { position:fixed; right:18px; bottom:18px; max-width:min(420px, calc(100vw - 36px)); background:#151b17; border:1px solid var(--line); border-left:3px solid var(--accent); border-radius:12px; padding:10px 14px; z-index:10; opacity:0; transform:translateY(10px); pointer-events:none; transition:all .3s; }
    #toast.show { opacity:1; transform:none; }
    #toast.err { border-left-color:var(--danger); }
    .saved { color:var(--ok); font-size:13px; opacity:0; transition:opacity .3s; }
    .saved.show { opacity:1; }
    @media (max-width: 860px) {
      .grid { grid-template-columns: 1fr; }
      header { flex-direction: column; align-items: flex-start; }
      h1 { font-size: 30px; }
    }
    @media (max-width: 560px) { header, main { padding-left:14px; padding-right:14px; } }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation:none !important; transition:none !important; }
      #fx { display:none; }
    }
    /* Unified command-center navigation; no external assets. */
    :root { --bg:#0b111b; --card:#141e2c; --ink:#edf3fa; --muted:#a4b3c6; --line:#29394d; }
    body { font-family:"Segoe UI",system-ui,sans-serif; }
    h1,h2,.metric b,.mark { font-family:inherit; }
    h1 { font-weight:650; } h2 { font-weight:600; }
    #fx { opacity:.15; }
    .wrap { max-width:1600px; margin:auto; }
    .ops-nav { position:sticky; top:0; z-index:5; display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:12px 22px; background:#0b111b; border-bottom:1px solid var(--line); }
    .ops-nav a { color:var(--ink); text-decoration:none; padding:8px 12px; border-radius:8px; font-size:13px; }
    .ops-nav a:hover,.ops-nav a:focus-visible { background:var(--card); outline:2px solid var(--accent); outline-offset:2px; }
    .ops-nav .home { color:#a9e8df; font-weight:650; border:1px solid #32665f; margin-right:auto; }
    article,.metric { background:var(--card); border-radius:12px; }
    article:hover,.metric:hover { transform:none; }
    button { border-radius:8px; }
    textarea,input[type=text],input[type=number],input[type=password] { background:var(--bg); }
    section[id],article[id] { scroll-margin-top:120px; }
    @media(max-width:560px){ .ops-nav { padding:8px 14px; } .ops-nav .home { flex-basis:100%; } .ops-nav a { padding:6px 8px; } }
    :root { --gold:#d4af37; --champagne:#f4d58d; }
    .ops-nav .home { color:var(--champagne); border-color:#806638; }
    .mark { color:var(--champagne); }
    .metric { border-top:1px solid #806638; }
    header { background:linear-gradient(110deg,#29251e66,transparent 65%); }
    article h2 { color:var(--champagne); }
    .agent-core { display:grid; grid-template-columns:minmax(180px,320px) minmax(0,1fr); align-items:center; gap:24px; border:1px solid #665334; border-radius:18px; background:radial-gradient(ellipse at 18% 50%,#302d24,#101925 65%); padding:18px; }
    .agent-core svg { width:100%; max-height:260px; display:block; }
    .agent-core .orbit { transform-origin:160px 130px; animation:core-spin 24s linear infinite; }
    .agent-core .reverse { animation-direction:reverse; animation-duration:16s; }
    .agent-core .energy-path { stroke-dasharray:4 14; opacity:.18; }
    body.is-running .agent-core .energy-path { opacity:1; animation:core-flow 1.4s linear infinite; }
    body.is-running .agent-core .center-light { animation:core-pulse 1.6s ease-in-out infinite; }
    .agent-core h2 { color:var(--champagne); font-size:24px; }
    .agent-core p { color:var(--muted); max-width:55ch; }
    @keyframes core-spin { to { transform:rotate(360deg); } }
    @keyframes core-flow { to { stroke-dashoffset:-36; } }
    @keyframes core-pulse { 50% { opacity:.4; } }
    @media(max-width:650px){ .agent-core { grid-template-columns:1fr; text-align:center; gap:8px; } }
    @media(prefers-reduced-motion:reduce){ .agent-core * { animation:none!important; } }
    .agent-core { border-color:var(--agent-color); background:radial-gradient(ellipse at 18% 50%,color-mix(in srgb,var(--agent-color) 16%,#101925),#101925 65%); }
    .agent-core h2,.agent-core .mark { color:var(--agent-color); }
    .ops-nav .home, article h2, .mark { color:${agentColor}; }
    .ops-nav .home,.metric { border-color:${agentColor}; }
  </style>
</head>
<body>
  <canvas id="fx" aria-hidden="true"></canvas>
  <div class="wrap">
  <nav class="ops-nav" aria-label="Agent navigation">\n    <a class="home" href="/">← Back to INDUS Ops</a>\n    <a href="#metrics">Overview</a><a href="#agent-queue">Queue</a><a href="#agent-approvals">Approvals</a><a href="#agent-logs">Logs</a><a href="#agent-settings">Settings</a>\n  </nav>\n  <header>
    <div>
      <div class="mark">INDUS · ${escapeHtml(input.id)}</div>
      <h1>${escapeHtml(input.name)}</h1>
      <p>${escapeHtml(input.description)}</p>
    </div>
    <div class="pill plain" id="pill" aria-live="polite">…</div>
    <div class="sweep"></div>
  </header>
  <main>
    <section class="agent-core" style="--agent-color:${agentColor}" aria-label="Agent intelligence core">
      <svg viewBox="0 0 320 260" aria-hidden="true"><defs><radialGradient id="agent-gold"><stop stop-color="#fff8d9"/><stop offset=".3" stop-color="${agentColor}"/><stop offset=".7" stop-color="${agentColor}"/><stop offset="1" stop-color="#17272c"/></radialGradient></defs>
      <g fill="none" stroke="${agentColor}"><circle cx="160" cy="130" r="112" opacity=".15"/><circle class="orbit" cx="160" cy="130" r="98" stroke-dasharray="45 12 3 15"/><circle class="orbit reverse" cx="160" cy="130" r="82" stroke="${agentColor}" stroke-width="2" stroke-dasharray="65 20 2 12"/><circle cx="160" cy="130" r="68" stroke-dasharray="2 5" opacity=".7"/></g>
      <g fill="none" stroke="#64e7df"><path d="M0 50H40L95 100 M320 50H280L225 100 M0 210H40L95 160 M320 210H280L225 160" opacity=".2"/><path class="energy-path" d="M0 50H40L95 100 M320 50H280L225 100 M0 210H40L95 160 M320 210H280L225 160"/></g>
      <circle cx="160" cy="130" r="55" fill="url(#agent-gold)"/><circle class="center-light" cx="160" cy="130" r="43" fill="#101925" opacity=".85"/><g transform="translate(160 130)" fill="none" stroke="${agentColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${glyph}"/></g></svg>
      <div><div class="mark">NEURAL INTELLIGENCE / SPECIALIST</div><h2>${escapeHtml(input.name)}</h2><p>${escapeHtml(input.description)}</p><p class="sub">Energy pathways illuminate while this agent is running. Use the queue, approvals, logs and settings below to manage its operations.</p></div>
    </section>
    <section class="metrics" id="metrics"></section>
    <section class="grid">
      <article id="agent-queue" data-reveal style="--i:4">
        <h2>Queue</h2>
        <div class="row">
          <button id="run" type="button">Run now</button>
          <label class="check"><input id="dry" type="checkbox" checked> Dry run</label>
        </div>
        <div id="jobs"></div>
      </article>
      <article id="agent-approvals" data-reveal style="--i:5">
        <h2>Approvals <span class="count" id="acount"></span></h2>
        <p class="sub">Nothing here is sent, posted, or deployed until you approve it on this screen or in the hub.</p>
        <div id="approvals"></div>
      </article>
    </section>
    <article id="agent-logs" data-reveal style="--i:6">
      <h2>Logs</h2>
      <div class="logs" id="logs" aria-live="off"><p class="empty">Waiting for the first line.</p></div>
    </article>
    <article id="agent-settings" data-reveal style="--i:7">
      <h2>Settings</h2>
      <form id="settings"></form>
    </article>
    ${input.extraHtml || ''}
  </main>
  </div>
  <div id="toast" role="status" aria-live="polite"></div>
  <script>
    const boot = ${boot};
    const $ = (id) => document.getElementById(id);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function escapeText(value) {
      return String(value ?? '').replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
    }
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
    let toastTimer = 0;
    function toast(message, isError) {
      const el = $('toast');
      el.textContent = message;
      el.className = isError ? 'err' : '';
      el.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.classList.remove('show'), 4500);
    }
    const hhmm = (iso) => iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

    // Drifting network behind the page. Faster and brighter while a job is running.
    let fxSpeed = 1;
    (function () {
      const c = $('fx'), ctx = c.getContext('2d');
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#7ee0ff';
      const pts = Array.from({ length: 38 }, () => ({ x: Math.random(), y: Math.random(), vx: (Math.random() - .5) * .00018, vy: (Math.random() - .5) * .00018, r: 1 + Math.random() * 1.6 }));
      let w = 0, h = 0;
      function size() { w = c.width = Math.round(innerWidth * dpr); h = c.height = Math.round(innerHeight * dpr); }
      size(); addEventListener('resize', size);
      function paint(step) {
        ctx.clearRect(0, 0, w, h);
        ctx.strokeStyle = accent; ctx.fillStyle = accent;
        for (const p of pts) {
          if (step) { p.x += p.vx * fxSpeed * 16; p.y += p.vy * fxSpeed * 16; if (p.x < 0 || p.x > 1) p.vx *= -1; if (p.y < 0 || p.y > 1) p.vy *= -1; }
          ctx.globalAlpha = .7; ctx.beginPath(); ctx.arc(p.x * w, p.y * h, p.r * dpr, 0, 7); ctx.fill();
        }
        const reach = Math.min(w, h) * .2;
        for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
          const dx = (pts[i].x - pts[j].x) * w, dy = (pts[i].y - pts[j].y) * h, d = Math.hypot(dx, dy);
          if (d < reach) { ctx.globalAlpha = (1 - d / reach) * (fxSpeed > 1 ? .5 : .3); ctx.lineWidth = dpr; ctx.beginPath(); ctx.moveTo(pts[i].x * w, pts[i].y * h); ctx.lineTo(pts[j].x * w, pts[j].y * h); ctx.stroke(); }
        }
        if (step) requestAnimationFrame(() => paint(true));
      }
      if (reduce) paint(false); else paint(true);
    })();

    // Metrics: built once, then updated in place so numbers can count and flash.
    const metricDefs = [['last', 'Last run'], ['pending', 'Pending approvals'], ['queue', 'Queued'], ['model', 'Model']];
    $('metrics').innerHTML = metricDefs.map(([k, label], i) => '<div class="metric" data-reveal style="--i:' + i + '"><span>' + label + '</span><b id="m-' + k + '"></b></div>').join('');
    function countTo(el, from, to) {
      const t0 = performance.now(), dur = 600;
      (function step(t) { const p = Math.min(1, (t - t0) / dur); el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); })(t0);
    }
    function setMetric(key, value, numeric) {
      const el = $('m-' + key), text = String(value);
      if (el.dataset.v === text) return;
      const first = el.dataset.v === undefined;
      el.dataset.v = text; el.title = text;
      if (numeric && !reduce && !first) countTo(el, Number(el.textContent) || 0, Number(value)); else el.textContent = text;
      if (!first) { const card = el.parentElement; card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash'); }
    }

    function pill(status) {
      const el = $('pill');
      el.textContent = status;
      el.className = 'pill ' + (status === 'running' ? 'run' : status === 'error' ? 'bad' : 'ok');
      document.body.classList.toggle('is-running', status === 'running');
      fxSpeed = status === 'running' ? 2.6 : 1;
    }

    const seen = { jobs: new Set(), logs: new Set(), approvals: new Set() };
    let firstPaint = true;
    function put(el, html) { if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; return true; } return false; }

    function renderJobs(jobs) {
      const html = jobs.map((job) => {
        const fresh = !firstPaint && !seen.jobs.has(job.id);
        const tone = job.status === 'error' ? 'bad' : job.status === 'done' ? 'ok' : job.status === 'running' ? 'run' : 'queued';
        const text = job.error || job.summary || '';
        return '<div class="job' + (fresh ? ' new' : '') + (job.status === 'running' ? ' running' : '') + '"><b>' + escapeText(job.task) + '</b>'
          + '<span class="pill ' + tone + '">' + escapeText(job.status) + (job.dryRun ? ' · dry' : '') + '</span>'
          + (text ? '<div class="meta' + (job.error ? ' err' : '') + '">' + escapeText(text) + '</div>' : '')
          + '<div class="meta">' + escapeText(hhmm(job.finishedAt || job.createdAt)) + '</div></div>';
      }).join('') || '<p class="empty">The queue is empty. Press Run now to start a dry run.</p>';
      put($('jobs'), html);
      jobs.forEach((job) => seen.jobs.add(job.id));
    }

    function renderLogs(lines) {
      const box = $('logs');
      const pinned = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
      const keyOf = (line) => line.createdAt + line.message;
      const html = lines.map((line, i) => {
        const fresh = !firstPaint && !seen.logs.has(keyOf(line));
        const level = String(line.level || 'info').toLowerCase();
        return '<div class="ln ' + escapeText(level) + (fresh ? ' new' : '') + (i === lines.length - 1 ? ' caret' : '') + '"><time>' + escapeText(String(line.createdAt).slice(11, 19)) + '</time><b>' + escapeText(level) + '</b><span>' + escapeText(line.message) + '</span></div>';
      }).join('') || '<p class="empty">No log lines yet.</p>';
      if (put(box, html) && pinned) box.scrollTop = box.scrollHeight;
      lines.forEach((line) => seen.logs.add(keyOf(line)));
    }

    // Approvals rebuild only when the set of pending ids changes, so edits in a draft are never wiped.
    let approvalKey = null;
    function renderApprovals(items) {
      const key = items.map((item) => item.id).join(',');
      const badge = $('acount');
      if (badge.textContent !== String(items.length || '')) { badge.textContent = items.length || ''; badge.classList.remove('pop'); void badge.offsetWidth; badge.classList.add('pop'); }
      if (key === approvalKey) return;
      approvalKey = key;
      $('approvals').innerHTML = items.map((item) => {
        const fresh = !firstPaint && !seen.approvals.has(item.id);
        return '<div class="approval' + (fresh ? ' new' : '') + '" data-id="' + item.id + '"><b>' + escapeText(item.title) + '</b> <span class="pill plain">' + escapeText(item.type) + '</span>'
          + (item.summary ? '<div class="sub">' + escapeText(item.summary) + '</div>' : '')
          + '<textarea>' + escapeText(item.body) + '</textarea><div class="row"><button type="button" data-act="approve">Approve</button><button type="button" class="danger" data-act="reject">Reject</button></div><p class="err" hidden></p></div>';
      }).join('') || '<p class="empty">No drafts waiting. When this bot writes something public, it lands here first.</p>';
      items.forEach((item) => seen.approvals.add(item.id));
    }

    function render(state) {
      pill(state.status || 'idle');
      setMetric('last', state.lastRunAt ? new Date(state.lastRunAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Not yet', false);
      setMetric('pending', state.pendingApprovals || 0, true);
      setMetric('queue', (state.queue && state.queue.queued) || 0, true);
      setMetric('model', (state.llm && state.llm.model) || '—', false);
      renderJobs(state.jobs || []);
      renderLogs(state.logs || []);
      renderApprovals(state.approvals || []);
      firstPaint = false;
    }

    function settingsForm(data) {
      const form = $('settings');
      form.innerHTML = boot.fields.map((field) => {
        const value = data.settings[field.key];
        if (field.type === 'bool') return '<label class="check"><input type="checkbox" name="' + field.key + '" ' + (value ? 'checked' : '') + '> ' + escapeText(field.label) + '</label>';
        if (field.type === 'lines') return '<label>' + escapeText(field.label) + '<textarea name="' + field.key + '">' + escapeText(Array.isArray(value) ? value.join('\\n') : value || '') + '</textarea></label>';
        const type = field.secret ? 'password' : field.type === 'number' ? 'number' : 'text';
        const placeholder = field.secret && data.secretsSet[field.key] ? 'Saved. Leave blank to keep it.' : '';
        return '<label>' + escapeText(field.label) + '<input type="' + type + '" name="' + field.key + '" value="' + escapeText(field.secret ? '' : value ?? '') + '" placeholder="' + escapeText(placeholder) + '"></label>';
      }).join('') + '<div class="row"><button type="submit">Save settings</button><span class="saved" id="saved" aria-live="polite"></span></div>';
    }

    async function refresh() {
      if (document.hidden) return;
      render(await api('api/status'));
    }
    $('run').onclick = async () => {
      const button = $('run');
      button.disabled = true; button.classList.add('busy');
      try { await api('api/jobs/run', { method: 'POST', body: JSON.stringify({ task: 'auto', dryRun: $('dry').checked }) }); await refresh(); toast('Queued.'); }
      catch (error) { toast(error.message, true); }
      button.disabled = false; button.classList.remove('busy');
    };
    $('approvals').onclick = async (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const card = button.closest('.approval');
      const buttons = card.querySelectorAll('button');
      const err = card.querySelector('.err');
      buttons.forEach((b) => { b.disabled = true; }); button.classList.add('busy'); err.hidden = true;
      try {
        await api('api/approvals/' + card.dataset.id + '/' + button.dataset.act, { method: 'POST', body: JSON.stringify({ body: card.querySelector('textarea').value }) });
        card.style.transition = 'opacity .35s, transform .35s'; card.style.opacity = '0'; card.style.transform = 'translateX(18px)';
        await new Promise((resolve) => setTimeout(resolve, reduce ? 0 : 320));
        approvalKey = null;
        await refresh();
      } catch (error) {
        buttons.forEach((b) => { b.disabled = false; }); button.classList.remove('busy');
        err.textContent = error.message; err.hidden = false;
      }
    };
    $('settings').onsubmit = async (event) => {
      event.preventDefault();
      const data = {};
      for (const field of boot.fields) {
        const el = event.target.elements[field.key];
        if (!el) continue;
        if (field.type === 'bool') data[field.key] = el.checked;
        else if (field.type === 'number') data[field.key] = Number(el.value);
        else if (field.type === 'lines') data[field.key] = el.value.split(/\\n/).map((x) => x.trim()).filter(Boolean);
        else data[field.key] = el.value;
      }
      const note = $('saved');
      try { await api('api/settings', { method: 'PUT', body: JSON.stringify(data) }); note.textContent = 'Saved.'; note.style.color = ''; }
      catch (error) { note.textContent = error.message; note.style.color = 'var(--danger)'; }
      note.classList.add('show'); setTimeout(() => note.classList.remove('show'), 3000);
    };
    settingsForm(boot);
    refresh().catch((error) => { $('logs').innerHTML = '<p class="empty">' + escapeText(error.message) + '</p>'; });
    setInterval(() => refresh().catch(() => {}), 4000);
  </script>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
}
