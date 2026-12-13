import { symbols, palette } from '../../indus-bot-core/src/identity';
export function hubPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>INDUS Ops</title>
  <style>
    :root { color-scheme: dark; --bg:#10140f; --card:#1a211c; --ink:#e7eee4; --muted:#b7c4b6; --line:#2e382f; --brass:#e0b15c; --bad:#d36b5c; --ok:#8fbf98; --live:#7ee0ff; }
    * { box-sizing: border-box; }
    body { margin:0; min-height:100vh; color:var(--ink); background:
      radial-gradient(1000px 420px at 10% -10%, rgba(224,177,92,.16), transparent 55%),
      var(--bg); font: 15px/1.5 "Avenir Next", "Segoe UI", sans-serif; }
    a { color: inherit; }
    header { padding:24px 22px 18px; border-bottom:1px solid var(--line); }
    h1, h2 { font-family: Georgia, serif; font-weight: 500; letter-spacing:-.03em; margin:0; }
    h1 { font-size: 40px; line-height:1.1; }
    h2 { font-size: 22px; }
    header p { margin:6px 0 0; max-width:62ch; }
    .mark { color: var(--brass); letter-spacing:.16em; font-size:12px; margin-bottom:4px; }
    nav { display:flex; gap:8px; flex-wrap:wrap; padding:14px 22px; }
    button, .btn { font:inherit; cursor:pointer; border-radius:999px; padding:8px 16px; text-decoration:none; display:inline-flex; align-items:center; gap:8px; }
    form button, .primary { background:var(--brass); color:#221a0c; border:0; font-weight:600; }
    nav button, .ghost { background:transparent; color:var(--ink); border:1px solid var(--line); }
    nav button:hover, .ghost:hover { border-color:var(--brass); }
    nav button[aria-current="page"] { border-color:var(--brass); color:var(--brass); }
    button:disabled { opacity:.55; cursor:progress; }
    button:focus-visible, a:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible { outline:2px solid var(--brass); outline-offset:2px; }
    .count { background:var(--brass); color:#221a0c; border-radius:999px; padding:0 8px; font-size:12px; font-weight:700; line-height:20px; }
    main { padding: 8px 22px 48px; display:grid; gap:16px; }
    .bar { display:flex; flex-wrap:wrap; align-items:center; gap:10px 16px; }
    .bar .stat { color:var(--muted); font-size:14px; }
    .banner { border:1px solid var(--brass); background:rgba(224,177,92,.1); border-radius:12px; padding:8px 14px; }
    .grid { display:grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap:16px; }
    article, .auth { background: rgba(26,33,28,.92); border:1px solid var(--line); border-radius:18px; padding:18px; }
    article.bot { display:flex; flex-direction:column; gap:10px; min-height:230px; }
    article.bot h2 { margin:0; }
    article.bot p { margin:0; }
    article.bot.attn { border-color:rgba(224,177,92,.55); }
    .bot-head { display:flex; justify-content:space-between; align-items:center; gap:8px; }
    .desc { color:var(--muted); font-size:14px; }
    .result { font-size:15px; }
    .result.idle { color:var(--muted); }
    .bot-foot { margin-top:auto; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; padding-top:6px; }
    .auth { max-width: 420px; margin: 8vh auto; }
    label { display:grid; gap:4px; margin:0 0 10px; color:var(--muted); font-size:13px; }
    input, textarea, select { width:100%; background:#0e120f; color:var(--ink); border:1px solid var(--line); border-radius:10px; padding:8px 10px; font:inherit; }
    textarea { min-height: 110px; }
    .sub { color:var(--muted); font-size:13px; }
    .pill { display:inline-flex; align-items:center; gap:6px; border:1px solid var(--line); border-radius:999px; padding:2px 10px; font-size:12px; }
    .pill::before { content:""; width:7px; height:7px; border-radius:50%; background:var(--ok); }
    .pill.running { color:var(--live); border-color:rgba(126,224,255,.5); }
    .pill.running::before { background:var(--live); }
    .pill.quiet { color:var(--muted); }
    .pill.quiet::before { background:var(--muted); }
    .pill.offline { color:var(--bad); border-color:rgba(211,107,92,.5); }
    .pill.offline::before { background:var(--bad); }
    .pill.plain::before { display:none; }
    .pend { color:var(--brass); text-decoration:none; font-size:13px; font-weight:600; }
    .pend:hover { text-decoration:underline; }
    .bad { color: var(--bad); }
    .speaking { border-color: var(--live); box-shadow: 0 0 calc(8px + var(--amp, 0) * 28px) var(--live); }
    audio { width: 100%; margin-top: 8px; }
    @media (max-width: 900px) { h1 { font-size: 32px; } }
    @media (max-width: 560px) { header, main, nav { padding-left:14px; padding-right:14px; } .grid { grid-template-columns:1fr; } article.bot { min-height:0; } }
    :root { --bg:#0b111b; --card:#141e2c; --ink:#edf3fa; --muted:#a4b3c6; --line:#29394d; --brass:#8bd9cc; --ok:#8bd9cc; }
    body { font-family:"Segoe UI",system-ui,sans-serif; background:var(--bg); }
    h1,h2 { font-family:inherit; font-weight:650; letter-spacing:-.025em; }
    h1 { font-size:32px; }
    article,.auth { background:var(--card); border-radius:12px; min-width:0; overflow-wrap:anywhere; }
    button,.btn { border-radius:8px; }
    input,textarea,select { background:var(--bg); }
    #app:has(>nav) { display:grid; grid-template-columns:220px minmax(0,1fr); grid-template-rows:auto 1fr; min-height:100vh; }
    #app>header { grid-column:2; padding:28px; }
    #app>nav { grid-column:1; grid-row:1 / 3; position:sticky; top:0; height:100vh; align-content:start; flex-direction:column; flex-wrap:nowrap; padding:24px 14px; border-right:1px solid var(--line); background:#101925; }
    #app>nav::before { content:"INDUS / OPS"; color:var(--brass); font-weight:700; letter-spacing:.12em; padding:8px 12px 24px; }
    #app>nav button { width:100%; text-align:left; }
    #app>nav button[aria-current="page"] { background:#203b40; }
    #app>main { grid-column:2; padding:24px 28px 48px; min-width:0; align-content:start; }
    .grid { grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr)); }
    .auth { width:calc(100% - 28px); }
    @media(max-width:760px) {
      #app:has(>nav) { display:block; }
      #app>header { padding:20px 14px; }
      #app>nav { height:auto; flex-direction:row; flex-wrap:wrap; padding:10px 14px; z-index:5; border-right:0; border-bottom:1px solid var(--line); }
      #app>nav::before { display:none; }
      #app>nav button { width:auto; padding:7px 10px; }
      #app>main { padding:16px 14px 40px; }
    }
    /* Command center hierarchy and live fleet summary. */
    #app>header { background:linear-gradient(110deg,#152936,#101925 70%); }
    .fleet-intro { display:flex; align-items:end; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-top:8px; }
    .fleet-intro h2 { font-size:23px; }
    .fleet-kpis { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; }
    .fleet-kpi { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:18px; }
    .fleet-kpi strong { display:block; font-size:30px; line-height:1.3; font-weight:650; font-variant-numeric:tabular-nums; }
    .fleet-kpi span { color:var(--muted); font-size:12px; }
    .fleet-kpi .positive { color:var(--ok); }
    article.bot { min-height:245px; position:relative; border-top:2px solid #385164; }
    article.bot:hover { border-color:#6aaea8; }
    article.bot .result { border-left:2px solid var(--line); padding-left:12px; overflow-wrap:anywhere; }
    .bot-head { justify-content:space-between; }
    .agent-monogram { display:grid; place-items:center; width:36px; height:36px; border-radius:10px; background:#203b40; color:var(--brass); font-weight:700; font-size:14px; }
    .fleet-search { width:min(100%,260px); }
    .fleet-empty { grid-column:1/-1; color:var(--muted); }
    @media(max-width:1050px){ .fleet-kpis { grid-template-columns:repeat(2,minmax(0,1fr)); } }
    @media(max-width:400px){ .fleet-kpi { padding:12px; } .fleet-kpi strong { font-size:24px; } }
    .agent-stage { position:relative; display:grid; place-items:center; height:150px; overflow:hidden; border-radius:10px; background:radial-gradient(ellipse at 50% 55%,#244252 0%,#101925 65%); }
    .agent-stage::before { content:""; position:absolute; inset:0; background:linear-gradient(#8bd9cc0b 1px,transparent 1px),linear-gradient(90deg,#8bd9cc0b 1px,transparent 1px); background-size:24px 24px; }
    .agent-avatar { width:108px; height:108px; position:relative; color:#8bd9cc; }
    .agent-avatar svg { width:100%; height:100%; overflow:visible; }
    .agent-stage.offline .agent-avatar,.agent-stage.quiet .agent-avatar { color:#687789; opacity:.65; }
    .agent-stage.running .agent-avatar { animation:agent-float 2s ease-in-out infinite; color:#7ee0ff; }
    .agent-stage.running .orbit-ring { transform-origin:60px 60px; animation:agent-orbit 3s linear infinite; }
    .agent-stage.running .agent-eye { animation:agent-eye 1.4s ease-in-out infinite alternate; }
    .agent-stage.online .agent-eye { animation:agent-blink 6s infinite; }
    .agent-stage.running::after { content:""; position:absolute; left:0; right:0; height:1px; background:#7ee0ff80; animation:agent-scan 2.4s linear infinite; }
    .agent-stage-label { position:absolute; bottom:8px; left:10px; font:10px/1.4 ui-monospace,monospace; letter-spacing:.1em; color:var(--muted); }
    .agent-stage.running .agent-stage-label { color:#7ee0ff; }
    .agent-stage.offline { background:#101925; }
    @keyframes agent-float { 50% { transform:translateY(-5px); } }
    @keyframes agent-orbit { to { transform:rotate(360deg); } }
    @keyframes agent-eye { to { opacity:.35; } }
    @keyframes agent-blink { 0%,46%,50%,100% { opacity:1; } 48% { opacity:.15; } }
    @keyframes agent-scan { from { top:0; } to { top:100%; } }
    @media(prefers-reduced-motion:reduce){ .agent-stage *, .agent-stage::after { animation:none!important; } }
    .neural-room { position:relative; border:1px solid var(--line); border-radius:18px; overflow:hidden; background:radial-gradient(ellipse at center,#163743,#0b111b 70%); }
    .neural-room svg { display:block; width:100%; height:auto; max-height:620px; }
    .neural-room .wire { stroke:#385b6b; stroke-width:1; fill:none; opacity:.6; }
    .neural-room .wire.running { stroke:#7ee0ff; stroke-dasharray:5 12; animation:neural-flow 1.4s linear infinite; opacity:1; }
    .neural-room .node { color:#8bd9cc; cursor:pointer; }
    .neural-room .node.offline,.neural-room .node.quiet { color:#657486; }
    .neural-room .node.running { color:#7ee0ff; }
    .neural-room .node .halo { transform-box:fill-box; transform-origin:center; }
    .neural-room .node.running .halo { animation:neural-spin 5s linear infinite; }
    .neural-room .node:hover .core,.neural-room a:focus-visible .core { stroke-width:4; }
    .neural-room text { fill:var(--ink); font:11px system-ui,sans-serif; text-anchor:middle; }
    .neural-room .core-label { font-weight:700; font-size:13px; }
    .neural-caption { padding:10px 16px; color:var(--muted); font-size:12px; border-top:1px solid var(--line); }
    @keyframes neural-flow { to { stroke-dashoffset:-34; } }
    @keyframes neural-spin { to { transform:rotate(360deg); } }
    @media(prefers-reduced-motion:reduce){ .neural-room * { animation:none!important; } }
    @media(max-width:600px){ .neural-room { overflow-x:auto; } .neural-room svg { min-width:640px; } }
    .neural-room { background:radial-gradient(ellipse at center,#153e50,#060e19 75%); }
    .neural-room .core-orbit { transform-origin:450px 300px; animation:neural-spin 24s linear infinite; }
    .neural-room .core-orbit.reverse { animation-direction:reverse; animation-duration:16s; }
    .neural-room .core-pulse { animation:core-pulse 2.5s ease-in-out infinite; }
    .neural-room .node .halo { opacity:.75; }
    .neural-room .node.running .core { filter:url(#neural-glow); }
    @keyframes core-pulse { 50% { opacity:.4; } }
    @media(prefers-reduced-motion:reduce){ .neural-room * { animation:none!important; } }
    :root { --gold:#d4af37; --champagne:#f4d58d; }
    #app>nav::before,.mark { color:var(--champagne); }
    .neural-room { border-color:#665334; }
    .neural-room .core-orbit { stroke:var(--gold); }
    .neural-room .core-orbit.reverse { stroke:var(--champagne); }
    .neural-room .core-label { fill:var(--champagne); }
    .fleet-kpi { border-top:1px solid #806638; }
    .agent-monogram { color:var(--champagne); background:#302b23; }
    #app>nav button[aria-current="page"] { border-color:var(--gold); color:var(--champagne); background:#302b23; }
    .agent-stage .agent-avatar,.agent-stage.running .agent-avatar { color:var(--agent-color,#8bd9cc); }
    .neural-room .node,.neural-room .node.running { color:var(--agent-color,#8bd9cc); }
    .neural-room .node.offline,.neural-room .node.quiet { color:#657486; }
    #app>header .sub {max-width:none}
    .neural-room svg {max-height: min(58vh,580px)}
    .bot .agent-monogram {width:auto;padding:0 10px;border-radius:8px;letter-spacing:.1em;font-size:11px}
    article,main,.bar>* {min-width:0;overflow-wrap:anywhere}
    nav {overflow:auto}
    #app>main {width:100%}
    #memories p {white-space:pre-wrap;padding:16px;border-top:1px solid var(--line)}
    #ws {font-size:16px}
    :focus-visible {outline:2px solid var(--champagne);outline-offset:3px}
    @media(max-width:760px){#app>nav {position:static} .grid{grid-template-columns:minmax(0,1fr)} .neural-room{display:none}}
    label.check {display:flex;align-items:center;gap:10px;color:var(--ink)}
    label.check input {width:auto;margin:0}
    @media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
  </style>
</head>
<body>
  <div id="app"></div>
  <script>
    let csrf = '';
    let pendingCount = 0;
    let timer = 0;
    const app = document.getElementById('app');
    function esc(v){return String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
    async function api(path, opts){
      const headers = Object.assign({'content-type':'application/json'}, (opts&&opts.headers)||{});
      if (csrf && opts && opts.method && opts.method !== 'GET') headers['x-csrf-token'] = csrf;
      const res = await fetch(path, Object.assign({}, opts, { headers }));
      const data = await res.json().catch(()=>{ throw new Error("Service unavailable"); });
      if (!res.ok) { const err = new Error(data.error || res.statusText); err.status = res.status; throw err; }
      return data;
    }
    function report(error){
      const alert = document.getElementById('failure');
      if (alert) alert.textContent = 'Update unavailable. '+error.message;
    }
    window.addEventListener('unhandledrejection', event => report(event.reason));
    function badge(){ return pendingCount ? '<span class="count">'+pendingCount+'</span>' : ''; }
    let leave = () => {};
    function shell(title, body, active){
      leave(); leave = () => {};
      clearInterval(timer);
      const tab = (id, label, extra) => '<button type="button" data-go="'+id+'"'+(active===id?' aria-current="page"':'')+'>'+label+(extra||'')+'</button>';
      app.innerHTML = '<header><div class="mark">INDUS WEB AGENCY</div><h1>'+title+'</h1><p class="sub">One login. Bots stay on this machine. Nothing public leaves without an approval.</p></header><nav>'+tab('overview','Agent fleet')+tab('missions','Missions')+tab('inbox','Approvals',badge())+tab('instruct','Instructions')+tab('voice','Voice')+tab('memory','Memory')+tab('intelligence','Personality')+'<button type="button" id="out">Sign out</button></nav><main><div role="alert" id="failure" class="bad"></div>'+body+'</main>';
      app.querySelectorAll('[data-go]').forEach(btn => btn.onclick = () => navigate(btn.dataset.go));
      const out = document.getElementById('out');
      if (out) out.onclick = async () => { await api('/api/logout', {method:'POST', body:'{}'}).catch(()=>{}); boot(); };
    }
    function stateOf(bot){
      if (bot.status === 'offline' || (!bot.online && bot.status !== 'running')) return { cls:'offline', label:'offline' };
      if (bot.status === 'error') return {cls:'bad',label:'error'};
      if (bot.status === 'running') return { cls:'running', label:'running' };
      return bot.online ? { cls:'', label:'online' } : { cls:'quiet', label:'quiet' };
    }
    function resultOf(bot){
      if (bot.status === 'offline') return { text:'Status unavailable', idle:true };
      if (bot.lastSummary) return { text: bot.lastSummary, idle:false };
      if (bot.status === 'running') return { text:'Running now…', idle:false };
      return { text:'No run yet.', idle:true };
    }
    const agentPalette = ${JSON.stringify(palette)};
    const glyphs = ${JSON.stringify(symbols)};
    function agentColor(bot){ return agentPalette[String(bot.id).toLowerCase().replace(/^indus-/, '').replace(/-bot$/, '')] || '#8bd9cc'; }
    function avatar(bot,s){
      const mode = s.cls || 'online';
      const glyph = glyphs[String(bot.id).toLowerCase().replace(/^indus-/, '').replace(/-bot$/, '')];
      return '<div class="agent-stage '+mode+'" style="--agent-color:'+agentColor(bot)+'" aria-hidden="true"><div class="agent-avatar"><svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="52" stroke="currentColor" opacity=".16"/><circle class="orbit-ring" cx="60" cy="60" r="48" stroke="currentColor" stroke-dasharray="22 12 4 12" opacity=".55"/><path transform="translate(60 60)" d="'+esc(glyph)+'" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg></div><span class="agent-stage-label">'+esc(s.label.toUpperCase())+'</span></div>';
    }
    function card(bot){
      const s = stateOf(bot), r = resultOf(bot), pend = Number(bot.pendingApprovals || 0);
      return '<article class="bot'+(pend?' attn':'')+'"><div class="bot-head"><span class="agent-monogram" aria-hidden="true">'+esc(bot.id.toUpperCase())+'</span><span class="pill '+s.cls+'">'+s.label+'</span></div>'
        + avatar(bot,s) + '<h2>'+esc(bot.name)+'</h2><p class="desc">'+esc(bot.description)+'</p>'
        + '<p class="result'+(r.idle?' idle':'')+'">'+esc(r.text)+'</p>'
        + '<div class="bot-foot">'+(s.cls==='offline' ? '<span>Approvals unknown</span>' : pend ? '<a class="pend" href="#inbox" data-go="inbox">'+pend+' pending · review</a>' : '<span class="sub">Pending 0</span>')
        + '<a class="btn ghost" href="/bots/'+esc(bot.id)+'/">Open '+esc(bot.name)+' →</a></div></article>';
    }
    function neuralMap(bots){
      const commander = bots.find(b=>String(b.id).toLowerCase().includes('commander'));
      const peers = bots.filter(b=>b!==commander);
      const nodes = peers.map((b,i)=>{
        const angle = -Math.PI/2 + i*2*Math.PI/Math.max(1,peers.length);
        return {b,x:450+350*Math.cos(angle),y:300+225*Math.sin(angle)};
      });
      const wires = nodes.map(({b,x,y})=>{
        const d='M450 300 Q'+((450+x)/2)+' '+((300+y)/2-25)+' '+x+' '+y;
        return '<path class="wire" d="'+d+'"/>'+(stateOf(b).cls==='running'?'<path class="wire running" d="'+d+'"/>':'');
      }).join('');
      function node(b,x,y,central){
        const s=stateOf(b), radius=central?46:21;
        return '<a href="/bots/'+encodeURIComponent(b.id)+'/" aria-label="'+esc(b.name)+' — '+s.label+'"><g class="node '+s.cls+'" style="--agent-color:'+agentColor(b)+'" transform="translate('+x+' '+y+')"><circle r="'+(radius+8)+'" fill="none" stroke="currentColor" opacity=".18"/><circle class="halo" r="'+(radius+4)+'" stroke="currentColor" stroke-dasharray="9 6 2 6" fill="none"/><circle class="core" r="'+radius+'" fill="#102330" stroke="currentColor" stroke-width="1.5"/><circle r="'+(radius*.48)+'" fill="currentColor" opacity=".17"/><circle r="'+(radius*.16)+'" fill="currentColor"/><text class="'+(central?'core-label':'')+'" y="'+(radius+20)+'">'+esc(b.name)+'</text></g></a>';
      }
      return '<svg viewBox="0 0 900 600" role="group" aria-label="Agent status network"><defs><radialGradient id="neural-core"><stop stop-color="#dcffff"/><stop offset=".25" stop-color="#62e6ec"/><stop offset=".6" stop-color="#17677f"/><stop offset="1" stop-color="#0a2038"/></radialGradient><filter id="neural-glow"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter><pattern id="neural-grid" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" fill="none" stroke="#8bd9cc" stroke-opacity=".07"/></pattern></defs><rect width="900" height="600" fill="url(#neural-grid)"/><ellipse cx="450" cy="300" rx="350" ry="225" fill="none" stroke="#385b6b" stroke-dasharray="3 8"/>'+wires+nodes.map(({b,x,y})=>node(b,x,y,false)).join('')+(commander?'<a href="/bots/'+encodeURIComponent(commander.id)+'/" aria-label="'+esc(commander.name)+' — '+stateOf(commander).label+'"><g class="node '+stateOf(commander).cls+'"><circle cx="450" cy="300" r="132" fill="none" stroke="currentColor" opacity=".12"/><circle class="core-orbit" cx="450" cy="300" r="116" fill="none" stroke="currentColor" stroke-dasharray="40 20 3 30" opacity=".5"/><circle class="core-orbit reverse" cx="450" cy="300" r="94" fill="none" stroke="currentColor" stroke-dasharray="85 35 2 10" opacity=".7"/><circle class="core" cx="450" cy="300" r="73" fill="#0b2437" stroke="currentColor"/><circle cx="450" cy="300" r="54" fill="url(#neural-core)" opacity=".8"/><path d="M450 253L491 277V323L450 347L409 323V277Z M450 253V347 M409 277L491 323 M491 277L409 323" fill="none" stroke="currentColor"/><circle class="'+(stateOf(commander).cls==='running'?'core-pulse':'')+'" cx="450" cy="300" r="14" fill="currentColor"/><rect x="378" y="379" width="144" height="35" rx="6" fill="#07121f" stroke="#32788b"/><text x="450" y="393" class="core-label">INDUS COMMANDER</text><text x="450" y="406">'+stateOf(commander).label.toUpperCase()+'</text></g></a>':'<text x="450" y="300">Commander not registered</text>')+'</svg><div class="neural-caption">Agent topology · animated links indicate running agents, not verified message transfers. Select a node to open its dashboard.</div>';
    }
    function paintOverview(data){
      pendingCount = Number(data.pending || 0);
      const bots = data.bots || [];
      const online = bots.filter(b => stateOf(b).cls !== 'offline' && stateOf(b).cls !== 'quiet').length;
      const summary = document.getElementById('summary');
      const grid = document.getElementById('fleet');
      if (!summary || !grid) return;
      summary.innerHTML = (data.paused ? '<span class="banner">Scheduler is paused.</span>' : '')
        + (pendingCount ? '<a class="btn primary" href="#inbox" data-go="inbox">'+pendingCount+' approval'+(pendingCount===1?'':'s')+' waiting · Open inbox</a>' : '<span class="stat">No approvals reported.</span>')
        + '<span class="stat">'+online+' of '+bots.length+' bots online</span>';
      const room = document.getElementById('neural-room');
      if(room){
        const map = neuralMap(bots);
        if(room.dataset.html!==map){room.innerHTML=map;room.dataset.html=map;}
      }
      const kpis = document.getElementById('fleet-kpis');
      if (kpis) {
        const running = bots.filter(b => stateOf(b).cls === 'running').length;
        kpis.innerHTML = [['Registered agents',bots.length],['Online agents',online],['Running now',running],['Reported approvals',pendingCount]].map(([label,value])=>'<div class="fleet-kpi"><span>'+label+'</span><strong>'+value+'</strong></div>').join('');
      }
      const query = (document.getElementById('fleet-search')?.value || '').trim().toLowerCase();
      const visible = bots.filter(b=>[b.name,b.id,b.description].some(v=>String(v||'').toLowerCase().includes(query)));
      const html = visible.map(card).join('') || (bots.length ? '<p class="fleet-empty">No agents match your search.</p>' : '') || '<article><h2>Waiting for bots</h2><p>Start the bot processes. They register themselves within a few seconds.</p></article>';
      if (grid.dataset.html !== html) { grid.innerHTML = html; grid.dataset.html = html; }
      const nav = app.querySelector('[data-go="inbox"]');
      if (nav) nav.innerHTML = 'Approvals'+badge();
      app.querySelectorAll('#app a[data-go]').forEach(a => a.onclick = (e) => { e.preventDefault(); navigate(a.dataset.go); });
    }
    function navigate(name){
      if (location.hash === '#'+name) show(name);
      else location.hash = name;
    }
    window.addEventListener('hashchange', () => {
      if (app.querySelector('nav')) show(location.hash.slice(1));
    });
    async function show(name){
      window.scrollTo(0,0);
      if (name === 'memory') return memory();
      if (name === 'intelligence') return intelligence();
      try {
        if (name === 'inbox') return await inbox();
        if (name === 'missions') return await missions();
        if (name === 'instruct') return await instruct();
        if (name === 'voice') return await voice();
        const data = await api('/api/overview');
        pendingCount = Number(data.pending || 0);
        shell('Command center', '<section class="fleet-kpis" id="fleet-kpis" aria-label="Fleet metrics"></section><div class="bar" id="summary"></div><section class="neural-room" id="neural-room" aria-label="Intelligence network"></section><div class="fleet-intro"><div><h2>Agent workforce</h2><p class="sub">Monitor specialists and open their workspaces.</p></div><input class="fleet-search" id="fleet-search" type="search" aria-label="Search agents" placeholder="Search agents…"></div><section class="grid" id="fleet"></section>', 'overview');
        let latestOverview = data;
        document.getElementById('fleet-search').oninput = () => paintOverview(latestOverview);
        paintOverview(data);
        timer = setInterval(async () => { if (document.hidden) return; try { latestOverview = await api('/api/overview'); document.getElementById("failure").textContent = ""; paintOverview(latestOverview); } catch (e) { if (e.status === 401) boot(); else report(e); } }, 5000);
      } catch (error) { if (error.status === 401) return boot(); app.innerHTML = '<main><article><h2>Could not load</h2><p class="bad">'+esc(error.message)+'</p><p><button type="button" class="ghost" onclick="boot()">Try again</button></p></article></main>'; }
    }
    async function inbox(){
      const data = await api('/api/inbox');
      pendingCount = (data.approvals||[]).length;
      const rows = (data.approvals||[]).map(item => '<article data-bot="'+esc(item.botId)+'" data-id="'+item.id+'"><div class="pill plain">'+esc(item.botId)+' · '+esc(item.type)+'</div><h2>'+esc(item.title)+'</h2><p class="sub">'+esc(item.summary)+'</p><textarea>'+esc(item.body)+'</textarea><p><button type="button" class="primary" data-act="approve">Approve</button> <button type="button" class="ghost" data-act="reject">Reject</button></p></article>').join('') || '<article><h2>Inbox zero</h2><p>Drafts from the bots land here. Approving is the only way mail, posts, deploys, or fixes go out.</p></article>';
      shell('Inbox', '<section class="grid">'+rows+'</section>', 'inbox');
      app.querySelectorAll('article[data-id] button').forEach(btn => btn.onclick = async () => {
        const card = btn.closest('article');
        card.querySelectorAll('button').forEach(b => b.disabled = true);
        try {
          await api('/api/inbox/'+card.dataset.bot+'/'+card.dataset.id+'/'+btn.dataset.act, { method:'POST', body: JSON.stringify({ body: card.querySelector('textarea').value }) });
          inbox();
        } catch (error) { card.querySelectorAll('button').forEach(b => b.disabled = false); alert(error.message); }
      });
    }
    async function missions(){
      const [data, fleet] = await Promise.all([api('/api/missions'),api('/api/overview')]);
      const scheduler = fleet.bots.find(b => b.id === 'scheduler');
      const available = scheduler && stateOf(scheduler).cls !== 'offline';
      const host = data.host || {};
      const mem = host.memory ? host.memory.availableMb+' MB free of '+host.memory.totalMb+' MB' : 'memory unread';
      const disk = host.disk ? host.disk.usedPercent+'% disk used, '+host.disk.freeGb+' GB free' : 'disk unread';
      const rows = (data.workflows || []).map(item => {
        const steps = (data.dispatches || []).filter(step => step.workflow_id === item.id);
        const line = steps.map(step => esc(step.bot_id)+' '+esc(step.task)+' · '+esc(step.status)+(step.depends_json && step.depends_json !== '[]' ? ' after '+esc(step.depends_json) : '')).join('<br>');
        return '<article><div class="pill plain">'+esc(item.status)+'</div><h2>'+esc(item.name)+'</h2><p class="sub">'+esc(item.event_name)+'</p><p>'+ (line || 'No steps.') +'</p>'+(item.status === 'done' || item.status === 'cancelled' ? '' : '<button type="button" class="ghost" data-cancel="'+item.id+'">Cancel</button>')+'</article>';
      }).join('') || '<article><h2>No missions yet</h2><p>Events and Commander plans show up here with the real step status. Nothing on this screen is simulated.</p></article>';
      const logs = (data.audit || []).map(item => '<li>'+esc(item.at)+' · '+esc(item.actor)+' '+esc(item.action)+' '+esc(item.ref)+'</li>').join('');
      const models = (data.inference || []).map(item => '<li>'+esc(item.model)+' · '+item.duration_ms+' ms · '+(item.ok ? 'ok' : 'failed')+'</li>').join('');
      const manager = data.inferenceManager || {};
      const experimental = (manager.experimental || []).map(item => '<li>'+esc(item.id)+' · '+(item.allowed ? 'allowed' : 'off')+' · '+esc(item.reason)+'</li>').join('');
      const engines = manager.engines || {};
      shell('Missions', '<div class="bar"><span class="stat">Scheduler · '+(!available?'unavailable':fleet.paused?'paused':'pause not reported')+'</span><span class="stat">'+(data.emergency ? 'Emergency stop is on.' : 'Emergency stop is off.')+'</span><span class="stat">'+esc(host.cpuCount || '?')+' CPUs · '+esc(mem)+' · '+esc(disk)+'</span><button type="button" id="pause" class="ghost">Pause</button><button type="button" id="resume" class="ghost">Resume</button><button type="button" id="stop" class="ghost">Emergency stop</button><button type="button" id="clear" class="ghost">Clear stop</button></div><section class="grid">'+rows+'</section><article><h2>Inference</h2><p class="sub">'+esc(manager.backend || 'ollama')+' · '+esc(manager.threads || '?')+' threads · '+esc(manager.pressure || 'unknown')+' memory · KV '+esc(manager.kvCache || 'unsupported')+'</p><p class="sub">'+esc((manager.benchmarkNote) || 'Speed figures appear only after a recorded benchmark.')+'</p><ul>'+(experimental || '<li>No experimental model is active.</li>')+'</ul><p class="sub">NInfer: '+esc(engines.ninfer && engines.ninfer.reason)+'</p><p class="sub">Basalt: '+esc(engines.basalt && engines.basalt.reason)+'</p><h2>Audit</h2><ul>'+(logs || '<li>No audit rows yet.</li>')+'</ul><h2>Model calls</h2><ul>'+(models || '<li>No model calls recorded yet.</li>')+'</ul></article>', 'missions');
      document.getElementById('pause').disabled = !available || fleet.paused;
      document.getElementById('resume').disabled = !available;
      document.getElementById('clear').disabled = !data.emergency;
      document.getElementById('stop').disabled = data.emergency;
      async function control(action){ if (action === 'clear' && !confirm('Clear emergency stop?')) return; await api('/api/control', { method:'POST', body: JSON.stringify({ action }) }); missions(); }
      document.getElementById('pause').onclick = () => control('pause');
      document.getElementById('resume').onclick = () => control('resume');
      document.getElementById('stop').onclick = () => control('stop');
      document.getElementById('clear').onclick = () => control('clear');
      app.querySelectorAll('[data-cancel]').forEach(btn => btn.onclick = async () => { await api('/api/missions/'+btn.dataset.cancel+'/cancel', { method:'POST', body:'{}' }); missions(); });
    }
    async function instruct(){
      const data = await api('/api/overview');
      pendingCount = Number(data.pending || 0);
      const options = (data.bots||[]).map(bot => '<option value="'+esc(bot.id)+'">'+esc(bot.name)+'</option>').join('');
      shell('Instruct', '<article style="max-width:640px"><p class="sub">This queues a private instruction. The bot answers with the local model. It still cannot send or publish.</p><label>Bot<select id="bot">'+options+'</select></label><label>Instruction<textarea id="msg"></textarea></label><button id="send" type="button" class="primary">Queue it</button><p id="note" class="sub"></p></article>', 'instruct');
      document.getElementById('send').onclick = async () => {
        const send = document.getElementById('send'), note = document.getElementById('note');
        send.disabled = true; note.className = 'sub'; note.textContent = '';
        try {
          const result = await api('/api/instruct', { method:'POST', body: JSON.stringify({ botId: document.getElementById('bot').value, message: document.getElementById('msg').value }) });
          note.textContent = 'Queued as job '+result.id+'. The scheduler will run it when the CPU lock is free.';
        } catch (error) { note.className = 'bad'; note.textContent = error.message; }
        send.disabled = false;
      };
    }
    function intelligence(){
      const traits = ['confidence','humour','sarcasm','expression','playfulness','professionalism','independentOpinions','breathing','formality'];
      shell('Personality and survey', '<article><h2>Agent personalities</h2><p class="sub">Presentation settings per workspace. A change is a proposal until you approve it. Personality never changes access, facts or approvals.</p><label>Workspace<select id="iws"><option value="personal">Personal and professional</option><option value="agency">INDUS Web Agency</option><option value="carrier-directory">Carrier Directory</option><option value="transports">INDUS Transports LLC</option></select></label><label>Agent<select id="iagent"></select></label><div id="itraits" class="grid" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px"></div><p><button type="button" class="primary" id="ipropose">Propose change</button> <button type="button" class="ghost" id="irollback">Restore version 1</button></p><p role="alert" class="bad" id="ierr"></p><div id="iprops"></div></article>'
        + '<article><h2>Anonymous survey</h2><p class="sub">Coded CSV or one CSV in a ZIP, up to 1 MB. Only ballot codes and coded answers are kept. Names, emails and comments are discarded. A direction is released only with five distinct ballots. Use synthetic or privacy-reviewed data only.</p><label>File<input id="sfile" type="file" accept=".csv,.zip,text/csv,application/zip"></label><label>Mode<select id="smode"><option value="incremental">Add new ballots</option><option value="replace">Replace with a complete corrected export</option></select></label><label class="check"><input id="sconsent" type="checkbox"> Participants answered independently and I approve this import.</label><p><button type="button" class="primary" id="simport">Import</button> <button type="button" class="ghost" id="sshare">Share with Commander</button> <button type="button" class="ghost" id="sdelete">Delete survey data</button></p><p role="alert" class="bad" id="serr"></p><div id="sfind"></div></article>', 'intelligence');
      const ws = document.getElementById('iws'), agentPick = document.getElementById('iagent');
      let data = null;
      const base = () => '/api/v1/workspaces/'+encodeURIComponent(ws.value);
      function paint(){
        const chosen = agentPick.value || 'commander';
        agentPick.innerHTML = data.personalities.map(p => '<option value="'+esc(p.agent)+'">'+esc(p.name)+' · '+esc(p.role)+' · v'+p.version+'</option>').join('');
        agentPick.value = data.personalities.some(p => p.agent === chosen) ? chosen : 'commander';
        const current = data.personalities.find(p => p.agent === agentPick.value);
        document.getElementById('itraits').innerHTML = traits.map(t => '<label>'+esc(t)+'<input type="number" min="0" max="100" step="1" data-trait="'+t+'" value="'+current.settings[t]+'"></label>').join('');
        document.getElementById('iprops').innerHTML = data.proposals.length ? '<h2>Waiting for review</h2>' + data.proposals.map(x => '<p>'+esc(x.agent)+' · from v'+x.base+' · '+traits.filter(t => x.settings[t] !== (data.personalities.find(p => p.agent === x.agent)||{settings:{}}).settings[t]).map(t => esc(t)+' '+x.settings[t]).join(', ')+' <button type="button" class="primary" data-review="'+esc(x.id)+'" data-ok="1">Approve</button> <button type="button" class="ghost" data-review="'+esc(x.id)+'" data-ok="0">Discard</button></p>').join('') : '<p class="sub">No proposals waiting.</p>';
        const survey = data.survey || {};
        document.getElementById('sfind').innerHTML = '<p class="sub">Shared with: '+(survey.readers && survey.readers.length ? esc(survey.readers.join(', ')) : 'no agents')+' · Updated: '+(survey.updated ? esc(new Date(survey.updated).toLocaleString()) : 'never')+'</p>' + ((survey.findings||[]).map(f => '<p><b>'+esc(f.topic)+'</b> · '+esc(f.stance)+' · '+esc(f.classification)+', '+esc(f.confidence)+'</p>').join('') || '<p class="sub">No direction has five ballots yet.</p>');
      }
      async function load(path, options, errId){
        document.getElementById('ierr').textContent = document.getElementById('serr').textContent = '';
        const controls = app.querySelectorAll('main button, main select, main input');
        controls.forEach(el => { el.disabled = true; });
        try {
          if (path) await api(base()+path, options);
          data = await api(base()+'/intelligence');
          paint();
          return true;
        } catch (e) { document.getElementById(errId || 'ierr').textContent = e.message; return false; }
        finally { app.querySelectorAll('main button, main select, main input').forEach(el => { el.disabled = false; }); }
      }
      ws.onchange = () => load();
      agentPick.onchange = () => paint();
      document.getElementById('ipropose').onclick = () => {
        const settings = {};
        document.querySelectorAll('[data-trait]').forEach(input => { settings[input.dataset.trait] = Number(input.value); });
        load('/personality/'+encodeURIComponent(agentPick.value)+'/proposals', { method:'POST', body: JSON.stringify({ settings }) });
      };
      document.getElementById('irollback').onclick = () => { if (confirm('Restore version 1 settings as a new version?')) load('/personality/'+encodeURIComponent(agentPick.value)+'/rollback', { method:'POST', body: JSON.stringify({ version: 1 }) }); };
      document.getElementById('iprops').onclick = e => { const id = e.target.dataset.review; if (id) load('/proposals/'+encodeURIComponent(id), { method:'POST', body: JSON.stringify({ approve: e.target.dataset.ok === '1' }) }); };
      document.getElementById('simport').onclick = async () => {
        const file = document.getElementById('sfile').files[0];
        if (!file) return document.getElementById('serr').textContent = 'Choose a CSV or ZIP file.';
        if (!document.getElementById('sconsent').checked) return document.getElementById('serr').textContent = 'Confirm independent participation and approval first.';
        const zip = /\.zip$/i.test(file.name);
        const ok = await load('/survey?mode='+document.getElementById('smode').value, { method:'POST', body: file, headers: { 'content-type': zip ? 'application/zip' : 'text/csv', 'x-indus-survey-consent': 'independent-and-approved' } }, 'serr');
        if (ok) { document.getElementById('sfile').value = ''; document.getElementById('sconsent').checked = false; }
      };
      document.getElementById('sshare').onclick = () => load('/survey/readers', { method:'PUT', body: JSON.stringify({ readers: ['commander'] }) }, 'serr');
      document.getElementById('sdelete').onclick = () => { if (confirm('Delete all survey ballots in this workspace?')) load('/survey', { method:'DELETE' }, 'serr'); };
      load();
    }
    function memory(){
      shell('Workspace memory', '<article><h2>Owner memory</h2><p class="sub">Private notes stay in this login. They are not given to customer agents.</p><label>Workspace<select id="ws"><option value="personal">Personal and professional</option><option value="agency">INDUS Web Agency</option><option value="carrier-directory">Carrier Directory</option><option value="transports">INDUS Transports LLC</option></select></label><label>Title<input id="mem-title"></label><label>Note<textarea id="mem-body"></textarea></label><button type="button" class="primary" id="mem-save">Save note</button><p role="alert" class="bad" id="memory-error"></p><div id="memories"></div></article>', 'memory');
      const ws = document.getElementById('ws');
      const list = document.getElementById('memories');
      const error = document.getElementById('memory-error');
      const title = document.getElementById('mem-title');
      const body = document.getElementById('mem-body');
      const save = document.getElementById('mem-save');
      let records = [];
      async function update(path, options){
        ws.disabled = save.disabled = title.disabled = body.disabled = true;
        error.textContent = '';
        list.textContent = 'Loading…';
        try {
          if (path) {
            await api(path, options);
            if (path === '/api/owner/memory') title.value = body.value = '';
          }
          const mem = await api('/api/owner/memory?workspace='+encodeURIComponent(ws.value));
          records = mem.records;
          list.innerHTML = records.map(row => '<p><b>'+esc(row.title)+'</b> · '+esc(row.kind)+' · '+esc(row.provenance)+'<br>'+esc(row.body)+'<br><button class="ghost" data-edit="'+esc(row.id)+'">Correct</button> <button class="ghost" data-del="'+esc(row.id)+'">Delete</button></p>').join('') || 'No notes in this workspace.';
        } catch (e) { list.textContent = ''; error.textContent = e.message; }
        finally { ws.disabled = save.disabled = title.disabled = body.disabled = false; }
      }
      list.onclick = e => {
        if (e.target.dataset.edit) {
          const row = records.find(record => String(record.id) === e.target.dataset.edit);
          const corrected = prompt('Correct this note', row.body);
          if (corrected && corrected !== row.body) update('/api/owner/memory/'+row.id+'/correct', {
            method:'POST', body:JSON.stringify({workspace:ws.value,title:row.title,body:corrected,provenance:'owner-panel',confidence:1})
          });
        }
        if (e.target.dataset.del && confirm('Delete this note?')) update('/api/owner/memory/'+encodeURIComponent(e.target.dataset.del)+'?workspace='+encodeURIComponent(ws.value), {method:'DELETE'});
      };
      ws.onchange = () => { title.value = body.value = ''; update(); };
      save.onclick = () => update('/api/owner/memory', {method:'POST',body:JSON.stringify({workspace:ws.value,kind:'note',title:title.value,body:body.value,provenance:'owner-panel',confidence:1})});
      update();
    }
    async function voice(){
      const data = await api('/api/voice');
      const settings = data.settings || {};
      const agents = data.agents || [];
      const health = data.health || {};
      const speaking = new Set(health.speaking || []);
      const cards = agents.map(agent => '<article class="'+(speaking.has(agent.agent)?'speaking':'')+'" data-agent="'+esc(agent.agent)+'"><h2>'+esc(agent.name)+'</h2><p class="sub">'+esc(agent.voiceId)+' · '+esc(agent.engine)+'</p><p>'+esc(agent.personality)+'</p><p class="sub">'+esc(agent.duty)+'</p></article>').join('');
      const assets = (data.assets || []).map(item => '<li>'+esc(item.id)+': '+(item.present ? 'present' : 'not on this machine')+'</li>').join('');
      const history = (data.history || []).map(item => '<li>'+esc(item.agent)+' · '+(item.spoken ? 'spoke' : 'did not speak')+' · '+esc(item.reason)+'</li>').join('');
      shell('Voice', '<div class="bar"><span class="stat">'+(health.commanderReferenceReady ? 'AFZAL V2 reference is present.' : 'AFZAL V2 reference is not on this machine.')+'</span><span class="stat">'+(health.kokoroReady ? 'Kokoro is present.' : 'Kokoro is not on this machine.')+'</span><span class="stat">Speaking: '+(health.speaking && health.speaking.length ? esc(health.speaking.join(', ')) : 'nobody')+'</span></div><article><h2>Delivery</h2><p class="sub">Pauses are silence. Breath and emotion markup are never spoken. Urdu and Sindhi are not sent to an English voice.</p><label>Language<select id="lang"><option value="auto">Automatic</option><option value="en">English</option><option value="ur">Urdu</option><option value="sd">Sindhi</option></select></label><label>Speed<input id="speed" type="number" min="0.8" max="1.3" step="0.05" value="'+esc(settings.speed)+'"></label><label>Pause milliseconds<input id="pause" type="number" min="80" max="800" step="10" value="'+esc(settings.pauseMs)+'"></label><label>Breath every N sentences (0 is off)<input id="breath" type="number" min="0" max="6" step="1" value="'+esc(settings.breathEvery)+'"></label><label class="check"><input id="hands" type="checkbox"'+(settings.handsFree?' checked':'')+'> Save a hands-free preference. Listening stays off until a recognizer is accepted.</label><label>Specialist voice<select id="voice-pick"><option value="">Approved voice</option>'+(data.kokoroVoices||[]).map(id => '<option value="'+esc(id)+'">'+esc(id)+'</option>').join('')+'</select></label><label>Say instead of<input id="say-term" placeholder="INDUS"></label><label>Pronounce as<input id="say-as" placeholder="Indus"></label><p><button type="button" class="primary" id="save-voice">Save</button> <button type="button" class="ghost" disabled id="mic">Allow microphone</button> <button type="button" class="ghost" disabled id="talk">Hold to talk</button> <span class="sub">Speech recognition unavailable. Use typed instructions.</span> <button type="button" class="ghost" id="stop-voice">Stop speaking</button></p><p id="voice-note" class="sub"></p><audio id="player" controls></audio></article><article><h2>Say this</h2><label>Agent<select id="who">'+agents.map(agent => '<option value="'+esc(agent.agent)+'">'+esc(agent.name)+'</option>').join('')+'</select></label><label>Text<textarea id="line">This is a voice check for the owner.</textarea></label><label>Mood<select id="mood"><option>professional</option><option>calm</option><option>humorous</option><option>empathetic</option><option>urgent</option></select></label><button type="button" class="primary" id="audition">Audition</button></article><section class="grid">'+cards+'</section><article><h2>Engines</h2><ul>'+assets+'</ul><p class="sub">'+esc(health.expressiveTokens && health.expressiveTokens.reason)+'</p><h2>Recent speech</h2><ul>'+(history || '<li>No speech yet.</li>')+'</ul></article><article><h2>Conversation</h2><ul id="turns">'+((data.conversation||[]).map(turn => '<li>'+esc(turn.role)+' · '+esc(turn.agent)+' · '+esc(turn.text)+'</li>').join('') || '<li>No turns yet.</li>')+'</ul><p class="sub">Turns are text only. Microphone audio is not stored.</p></article><article><h2>Anonymized survey findings</h2><p class="sub">Responses are still being collected. Import a consolidated line only after you approve it. An opinion is not a verified fact. Names, emails, and respondent ids are refused.</p><label>Standing<select id="survey-standing"><option value="opinion">Opinion</option><option value="fact">Fact</option></select></label><label>Finding<textarea id="survey-text"></textarea></label><label class="check"><input id="survey-ok" type="checkbox"> I approve importing this anonymized finding</label><button type="button" class="primary" id="survey-save">Import finding</button><div id="surveys"></div></article>', 'voice');
      document.getElementById('lang').value = settings.language || 'auto';
      let lastId = '';
      document.getElementById('save-voice').onclick = async () => {
        const who = document.getElementById('who').value;
        const pick = document.getElementById('voice-pick').value;
        const term = document.getElementById('say-term').value.trim();
        const say = document.getElementById('say-as').value.trim();
        const dictionary = Array.isArray(settings.dictionary) ? settings.dictionary.slice() : [];
        if (term && say) {
          const at = dictionary.findIndex(item => String(item.term).toLowerCase() === term.toLowerCase());
          if (at >= 0) dictionary[at] = { term, say };
          else dictionary.push({ term, say });
        }
        document.getElementById('say-term').value = '';
        document.getElementById('say-as').value = '';
        const voices = {};
        if (who && who !== 'commander' && pick) voices[who] = pick;
        const saved = await api('/api/voice/settings', { method:'POST', body: JSON.stringify({ language: document.getElementById('lang').value, speed: Number(document.getElementById('speed').value), pauseMs: Number(document.getElementById('pause').value), breathEvery: Number(document.getElementById('breath').value), handsFree: document.getElementById('hands').checked, commanderVoice: 'afzal-v2', voices, dictionary }) });
        settings.dictionary = saved.dictionary || dictionary;
        document.getElementById('voice-note').textContent = document.getElementById('hands').checked
          ? 'Saved. AFZAL V2 remains the Commander reference. Hands-free is remembered, and the microphone stays off until recognition is accepted.'
          : 'Saved. AFZAL V2 remains the Commander reference.';
      };
      let audioCtx = null, meterSource = null;
      let speakReader = null;
      let stopPlayback = false;
      const player = document.getElementById('player');
      leave = () => {
        stopPlayback = true;
        speakReader?.cancel().catch(()=>{});
        player.pause();
        player.onended?.();
        audioCtx?.close();
      };
      document.getElementById('stop-voice').onclick = async () => {
        stopPlayback = true;
        if (speakReader) { try { await speakReader.cancel(); } catch (error) {} speakReader = null; }
        await api('/api/voice/cancel', { method:'POST', body: JSON.stringify({ id: lastId }) });
        const player = document.getElementById('player');
        if (player) { player.pause(); player.removeAttribute('src'); }
      };
      function playClip(b64, agent){
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
        const player = document.getElementById('player');
        player._agent = agent;
        return new Promise((resolve, reject) => {
          if (stopPlayback) { URL.revokeObjectURL(url); resolve(); return; }
          player.onended = () => { URL.revokeObjectURL(url); resolve(); };
          player.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Audio playback unavailable.')); };
          player.src = url;
          if (!audioCtx) audioCtx = new AudioContext();
          if (!meterSource) {
            meterSource = audioCtx.createMediaElementSource(player);
            const analyser = audioCtx.createAnalyser();
            meterSource.connect(analyser);
            analyser.connect(audioCtx.destination);
            const data = new Uint8Array(analyser.fftSize);
            const tick = () => {
              analyser.getByteTimeDomainData(data);
              let peak = 0;
              for (let i = 0; i < data.length; i += 1) peak = Math.max(peak, Math.abs(data[i] - 128));
              const card = document.querySelector('[data-agent="'+player._agent+'"]');
              if (card) card.style.setProperty('--amp', String(peak / 128));
              if (!player.paused && !player.ended && !stopPlayback) requestAnimationFrame(tick);
            };
            player._tick = tick;
          }
          const started = player.play();
          if (player._tick) player._tick();
          if (started && started.catch) started.catch(player.onerror);
        });
      }
      document.getElementById('audition').onclick = async () => {
        const note = document.getElementById('voice-note');
        note.className = 'sub'; note.textContent = '';
        stopPlayback = false;
        const agent = document.getElementById('who').value;
        try {
          const headers = { 'content-type': 'application/json' };
          if (csrf) headers['x-csrf-token'] = csrf;
          const response = await fetch('/api/voice/speak/stream', { method:'POST', headers, body: JSON.stringify({ agent, text: document.getElementById('line').value, mood: document.getElementById('mood').value, priority: 'owner' }) });
          if (!response.ok) {
            const failed = await response.text();
            let message = 'Speech failed.';
            try { const event = JSON.parse(failed.trim().split('\\n').pop()); if (event.error) message = event.error; } catch (error) {}
            throw new Error(message);
          }
          if (!response.body) throw new Error('Speech failed.');
          const reader = response.body.getReader();
          speakReader = reader;
          const decoder = new TextDecoder();
          let pending = '';
          let reason = '';
          while (!stopPlayback) {
            const step = await reader.read();
            pending += decoder.decode(step.value || new Uint8Array(), { stream: !step.done });
            const lines = pending.split('\\n');
            pending = lines.pop() || '';
            for (const line of lines) {
              if (!line.trim() || stopPlayback) continue;
              const event = JSON.parse(line);
              if (event.type === 'error') throw new Error(event.error);
              if (event.type === 'start' || event.type === 'done') { lastId = event.id || lastId; if (event.reason) reason = event.reason; }
              if (event.type === 'chunk' && event.chunk && event.chunk.wavBase64) await playClip(event.chunk.wavBase64, agent);
            }
            if (step.done) break;
          }
          speakReader = null;
          note.textContent = reason || 'No audio was produced.';
        } catch (error) { note.className = 'bad'; note.textContent = error.message; }
      };
      async function loadSurvey(){
        const survey = await api('/api/owner/survey');
        document.getElementById('surveys').innerHTML = (survey.findings || []).map(row => '<p><b>'+esc(row.label)+'</b><br>'+esc(row.statement)+'</p>').join('') || '<p class="sub">No approved findings yet.</p>';
      }
      document.getElementById('survey-save').onclick = async () => {
        const note = document.getElementById('voice-note');
        try {
          await api('/api/owner/survey', { method:'POST', body: JSON.stringify({ ownerApproved: document.getElementById('survey-ok').checked === true, findings: [{ statement: document.getElementById('survey-text').value, standing: document.getElementById('survey-standing').value, confidence: document.getElementById('survey-standing').value === 'fact' ? 0.9 : 0.5 }] }) });
          document.getElementById('survey-text').value = '';
          document.getElementById('survey-ok').checked = false;
          note.className = 'sub';
          note.textContent = 'Imported. Opinions stay labeled as opinions.';
          loadSurvey();
        } catch (error) { note.className = 'bad'; note.textContent = error.message; }
      };
      loadSurvey();
      timer = setInterval(async () => { if (document.hidden || !document.getElementById('who')) return; try { const live = await api('/api/voice'); const now = new Set((live.health && live.health.speaking) || []); document.querySelectorAll('[data-agent]').forEach(card => card.classList.toggle('speaking', now.has(card.dataset.agent))); } catch (e) { if (e.status === 401) boot(); else report(e); } }, 2000);
    }
    function auth(setup){
      app.innerHTML = '<form class="auth"><div class="mark">INDUS OPS</div><h1>'+(setup?'Create the owner':'Owner sign in')+'</h1><p class="sub">The first account owns the board. Bots do not get their own passwords.</p>'+(setup?'<label>Setup token<input id="token" type="password" autocomplete="off"></label>':'')+'<label>Username<input id="user" autocomplete="username"></label><label>Password<input id="pass" type="password" autocomplete="'+(setup?'new-password':'current-password')+'"></label><button type="submit">'+(setup?'Create account':'Sign in')+'</button><p id="err" class="bad"></p></form>';
      app.querySelector('form').onsubmit = async (event) => {
        event.preventDefault();
        try {
          const body = { username: document.getElementById('user').value, password: document.getElementById('pass').value };
          if (setup) body.token = document.getElementById('token').value;
          const data = await api(setup?'/api/setup':'/api/login', { method:'POST', body: JSON.stringify(body) });
          csrf = data.csrf;
          show(location.hash.slice(1) || 'overview');
        } catch (error) { document.getElementById('err').textContent = error.message; }
      };
    }
    async function boot(){
      leave(); leave = () => {};
      clearInterval(timer);
      const session = await api('/api/session');
      csrf = session.csrf || '';
      if (session.setupRequired) return auth(true);
      if (!session.user) return auth(false);
      show(location.hash.slice(1) || 'overview');
    }
    boot();
  </script>
</body>
</html>`;
}
