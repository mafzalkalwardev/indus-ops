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
      const data = await res.json().catch(()=>({}));
      if (!res.ok) { const err = new Error(data.error || res.statusText); err.status = res.status; throw err; }
      return data;
    }
    function badge(){ return pendingCount ? '<span class="count">'+pendingCount+'</span>' : ''; }
    function shell(title, body, active){
      clearInterval(timer);
      const tab = (id, label, extra) => '<button type="button" data-go="'+id+'"'+(active===id?' aria-current="page"':'')+'>'+label+(extra||'')+'</button>';
      app.innerHTML = '<header><div class="mark">INDUS WEB AGENCY</div><h1>'+title+'</h1><p class="sub">One login. Bots stay on this machine. Nothing public leaves without an approval.</p></header><nav>'+tab('overview','Overview')+tab('missions','Missions')+tab('inbox','Inbox',badge())+tab('instruct','Instruct')+tab('voice','Voice')+'<button type="button" id="out">Sign out</button></nav><main>'+body+'</main>';
      app.querySelectorAll('[data-go]').forEach(btn => btn.onclick = () => show(btn.dataset.go));
      const out = document.getElementById('out');
      if (out) out.onclick = async () => { await api('/api/logout', {method:'POST', body:'{}'}).catch(()=>{}); boot(); };
    }
    function stateOf(bot){
      if (bot.status === 'offline' || (!bot.online && bot.status !== 'running')) return { cls:'offline', label:'offline' };
      if (bot.status === 'running') return { cls:'running', label:'running' };
      return bot.online ? { cls:'', label:'online' } : { cls:'quiet', label:'quiet' };
    }
    function resultOf(bot){
      if (bot.lastSummary) return { text: bot.lastSummary, idle:false };
      if (bot.status === 'running') return { text:'Running now…', idle:false };
      return { text:'No run yet.', idle:true };
    }
    function card(bot){
      const s = stateOf(bot), r = resultOf(bot), pend = Number(bot.pendingApprovals || 0);
      return '<article class="bot'+(pend?' attn':'')+'"><div class="bot-head"><span class="pill '+s.cls+'">'+s.label+'</span></div>'
        + '<h2>'+esc(bot.name)+'</h2><p class="desc">'+esc(bot.description)+'</p>'
        + '<p class="result'+(r.idle?' idle':'')+'">'+esc(r.text)+'</p>'
        + '<div class="bot-foot">'+(pend ? '<a class="pend" href="#inbox" data-go="inbox">'+pend+' pending · review</a>' : '<span class="sub">Pending 0</span>')
        + '<a class="btn ghost" href="/bots/'+esc(bot.id)+'/">Open '+esc(bot.name)+' →</a></div></article>';
    }
    function paintOverview(data){
      pendingCount = Number(data.pending || 0);
      const bots = data.bots || [];
      const online = bots.filter(b => stateOf(b).cls !== 'offline' && stateOf(b).cls !== 'quiet').length;
      const summary = document.getElementById('summary');
      const grid = document.getElementById('fleet');
      if (!summary || !grid) return;
      summary.innerHTML = (data.paused ? '<span class="banner">Scheduler is paused.</span>' : '')
        + (pendingCount ? '<a class="btn primary" href="#inbox" data-go="inbox">'+pendingCount+' approval'+(pendingCount===1?'':'s')+' waiting · Open inbox</a>' : '<span class="stat">No approvals waiting.</span>')
        + '<span class="stat">'+online+' of '+bots.length+' bots online</span>';
      const html = bots.map(card).join('') || '<article><h2>Waiting for bots</h2><p>Start the bot processes. They register themselves within a few seconds.</p></article>';
      if (grid.dataset.html !== html) { grid.innerHTML = html; grid.dataset.html = html; }
      const nav = app.querySelector('[data-go="inbox"]');
      if (nav) nav.innerHTML = 'Inbox'+badge();
      app.querySelectorAll('#app a[data-go]').forEach(a => a.onclick = (e) => { e.preventDefault(); show(a.dataset.go); });
    }
    async function show(name){
      try {
        if (name === 'inbox') return await inbox();
        if (name === 'missions') return await missions();
        if (name === 'instruct') return await instruct();
        if (name === 'voice') return await voice();
        const data = await api('/api/overview');
        pendingCount = Number(data.pending || 0);
        shell('Ops', '<div class="bar" id="summary"></div><section class="grid" id="fleet"></section>', 'overview');
        paintOverview(data);
        timer = setInterval(async () => { if (document.hidden) return; try { paintOverview(await api('/api/overview')); } catch (e) { if (e.status === 401) boot(); } }, 5000);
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
      const data = await api('/api/missions');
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
      shell('Missions', '<div class="bar"><span class="stat">'+(data.emergency ? 'Emergency stop is on.' : 'Emergency stop is off.')+'</span><span class="stat">'+esc(host.cpuCount || '?')+' CPUs · '+esc(mem)+' · '+esc(disk)+'</span><button type="button" id="pause" class="ghost">Pause</button><button type="button" id="resume" class="ghost">Resume</button><button type="button" id="stop" class="ghost">Emergency stop</button><button type="button" id="clear" class="ghost">Clear stop</button></div><section class="grid">'+rows+'</section><article><h2>Inference</h2><p class="sub">'+esc(manager.backend || 'ollama')+' · '+esc(manager.threads || '?')+' threads · '+esc(manager.pressure || 'unknown')+' memory · KV '+esc(manager.kvCache || 'unsupported')+'</p><p class="sub">'+esc((manager.benchmarkNote) || 'Speed figures appear only after a recorded benchmark.')+'</p><ul>'+(experimental || '<li>No experimental model is active.</li>')+'</ul><p class="sub">NInfer: '+esc(engines.ninfer && engines.ninfer.reason)+'</p><p class="sub">Basalt: '+esc(engines.basalt && engines.basalt.reason)+'</p><h2>Audit</h2><ul>'+(logs || '<li>No audit rows yet.</li>')+'</ul><h2>Model calls</h2><ul>'+(models || '<li>No model calls recorded yet.</li>')+'</ul></article>', 'missions');
      async function control(action){ await api('/api/control', { method:'POST', body: JSON.stringify({ action }) }); missions(); }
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
    async function voice(){
      const data = await api('/api/voice');
      const settings = data.settings || {};
      const agents = data.agents || [];
      const health = data.health || {};
      const speaking = new Set(health.speaking || []);
      const cards = agents.map(agent => '<article class="'+(speaking.has(agent.agent)?'speaking':'')+'" data-agent="'+esc(agent.agent)+'"><h2>'+esc(agent.name)+'</h2><p class="sub">'+esc(agent.voiceId)+' · '+esc(agent.engine)+'</p><p>'+esc(agent.personality)+'</p><p class="sub">'+esc(agent.duty)+'</p></article>').join('');
      const assets = (data.assets || []).map(item => '<li>'+esc(item.id)+': '+(item.present ? 'present' : 'not on this machine')+'</li>').join('');
      const history = (data.history || []).map(item => '<li>'+esc(item.agent)+' · '+(item.spoken ? 'spoke' : 'did not speak')+' · '+esc(item.reason)+'</li>').join('');
      shell('Voice', '<div class="bar"><span class="stat">'+(health.commanderReferenceReady ? 'AFZAL V2 reference is present.' : 'AFZAL V2 reference is not on this machine.')+'</span><span class="stat">'+(health.kokoroReady ? 'Kokoro is present.' : 'Kokoro is not on this machine.')+'</span><span class="stat">Speaking: '+(health.speaking && health.speaking.length ? esc(health.speaking.join(', ')) : 'nobody')+'</span></div><article><h2>Delivery</h2><p class="sub">Pauses are silence. Breath and emotion markup are never spoken. Urdu and Sindhi are not sent to an English voice.</p><label>Language<select id="lang"><option value="auto">Automatic</option><option value="en">English</option><option value="ur">Urdu</option><option value="sd">Sindhi</option></select></label><label>Speed<input id="speed" type="number" min="0.8" max="1.3" step="0.05" value="'+esc(settings.speed)+'"></label><label>Pause milliseconds<input id="pause" type="number" min="80" max="800" step="10" value="'+esc(settings.pauseMs)+'"></label><label>Breath every N sentences (0 is off)<input id="breath" type="number" min="0" max="6" step="1" value="'+esc(settings.breathEvery)+'"></label><label class="check"><input id="hands" type="checkbox"'+(settings.handsFree?' checked':'')+'> Save a hands-free preference. Listening stays off until a recognizer is accepted.</label><label>Specialist voice<select id="voice-pick"><option value="">Approved voice</option>'+(data.kokoroVoices||[]).map(id => '<option value="'+esc(id)+'">'+esc(id)+'</option>').join('')+'</select></label><label>Say instead of<input id="say-term" placeholder="INDUS"></label><label>Pronounce as<input id="say-as" placeholder="Indus"></label><p><button type="button" class="primary" id="save-voice">Save</button> <button type="button" class="ghost" id="mic">Allow microphone</button> <button type="button" class="ghost" id="talk">Hold to talk</button> <button type="button" class="ghost" id="stop-voice">Stop speaking</button></p><p id="voice-note" class="sub"></p><audio id="player" controls></audio></article><article><h2>Say this</h2><label>Agent<select id="who">'+agents.map(agent => '<option value="'+esc(agent.agent)+'">'+esc(agent.name)+'</option>').join('')+'</select></label><label>Text<textarea id="line">This is a voice check for the owner.</textarea></label><label>Mood<select id="mood"><option>professional</option><option>calm</option><option>humorous</option><option>empathetic</option><option>urgent</option></select></label><button type="button" class="primary" id="audition">Audition</button></article><section class="grid">'+cards+'</section><article><h2>Engines</h2><ul>'+assets+'</ul><p class="sub">'+esc(health.expressiveTokens && health.expressiveTokens.reason)+'</p><h2>Recent speech</h2><ul>'+(history || '<li>No speech yet.</li>')+'</ul></article><article><h2>Conversation</h2><ul id="turns">'+((data.conversation||[]).map(turn => '<li>'+esc(turn.role)+' · '+esc(turn.agent)+' · '+esc(turn.text)+'</li>').join('') || '<li>No turns yet.</li>')+'</ul><p class="sub">Turns are text only. Microphone audio is not stored.</p></article><article><h2>Anonymized survey findings</h2><p class="sub">Responses are still being collected. Import a consolidated line only after you approve it. An opinion is not a verified fact. Names, emails, and respondent ids are refused.</p><label>Standing<select id="survey-standing"><option value="opinion">Opinion</option><option value="fact">Fact</option></select></label><label>Finding<textarea id="survey-text"></textarea></label><label class="check"><input id="survey-ok" type="checkbox"> I approve importing this anonymized finding</label><button type="button" class="primary" id="survey-save">Import finding</button><div id="surveys"></div></article><article><h2>Owner memory</h2><p class="sub">Private notes stay in this login. They are not given to customer agents.</p><label>Workspace<select id="ws"><option value="personal">Personal and professional</option><option value="agency">INDUS Web Agency</option><option value="carrier-directory">Carrier Directory</option><option value="transports">INDUS Transports LLC</option></select></label><label>Title<input id="mem-title"></label><label>Note<textarea id="mem-body"></textarea></label><button type="button" class="primary" id="mem-save">Save note</button><div id="memories"></div></article>', 'voice');
      document.getElementById('lang').value = settings.language || 'auto';
      let lastId = '';
      async function loadMemory(){
        const mem = await api('/api/owner/memory?workspace='+encodeURIComponent(document.getElementById('ws').value));
        document.getElementById('memories').innerHTML = (mem.records || []).map(row => '<p data-id="'+row.id+'"><b>'+esc(row.title)+'</b> · '+esc(row.kind)+' · '+esc(row.provenance)+'<br>'+esc(row.body)+'<br><button type="button" class="ghost" data-del="'+row.id+'">Delete</button></p>').join('') || '<p class="sub">No notes in this workspace.</p>';
        document.querySelectorAll('[data-del]').forEach(btn => btn.onclick = async () => { await api('/api/owner/memory/'+btn.dataset.del+'?workspace='+encodeURIComponent(document.getElementById('ws').value), { method:'DELETE' }); loadMemory(); });
      }
      document.getElementById('ws').onchange = loadMemory;
      let micStream = null;
      let audioCtx = null;
      let meterSource = null;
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
      document.getElementById('mic').onclick = async () => {
        const note = document.getElementById('voice-note');
        note.className = 'sub';
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { note.className = 'bad'; note.textContent = 'This browser has no microphone API.'; return; }
        try {
          micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          note.textContent = 'Microphone permission granted for this page. Recognition is not installed, so speech will not be transcribed.';
        } catch (error) { note.className = 'bad'; note.textContent = 'Microphone permission was refused.'; }
      };
      document.getElementById('talk').onpointerdown = async () => {
        const note = document.getElementById('voice-note');
        if (!micStream) { note.className = 'bad'; note.textContent = 'Allow the microphone before holding to talk.'; return; }
        const recorder = new MediaRecorder(micStream);
        const parts = [];
        recorder.ondataavailable = (event) => { if (event.data && event.data.size) parts.push(event.data); };
        recorder.onstop = async () => {
          const blob = new Blob(parts);
          parts.length = 0;
          try { await api('/api/voice/hear', { method:'POST', body: JSON.stringify({ bytes: blob.size }) }); }
          catch (error) { note.className = 'bad'; note.textContent = error.message; }
        };
        recorder.start();
        const stop = () => { if (recorder.state === 'recording') recorder.stop(); document.getElementById('talk').onpointerup = null; document.getElementById('talk').onpointerleave = null; };
        document.getElementById('talk').onpointerup = stop;
        document.getElementById('talk').onpointerleave = stop;
      };
      let speakReader = null;
      let stopPlayback = false;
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
        return new Promise((resolve) => {
          if (stopPlayback) { URL.revokeObjectURL(url); resolve(); return; }
          player.onended = () => { URL.revokeObjectURL(url); resolve(); };
          player.onerror = () => { URL.revokeObjectURL(url); resolve(); };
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
          if (started && started.catch) started.catch(() => resolve());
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
      document.getElementById('mem-save').onclick = async () => {
        await api('/api/owner/memory', { method:'POST', body: JSON.stringify({ workspace: document.getElementById('ws').value, kind: 'note', title: document.getElementById('mem-title').value, body: document.getElementById('mem-body').value, provenance: 'owner-panel', confidence: 1 }) });
        document.getElementById('mem-title').value = '';
        document.getElementById('mem-body').value = '';
        loadMemory();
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
      loadMemory();
      loadSurvey();
      timer = setInterval(async () => { if (document.hidden || !document.getElementById('who')) return; try { const live = await api('/api/voice'); const now = new Set((live.health && live.health.speaking) || []); document.querySelectorAll('[data-agent]').forEach(card => card.classList.toggle('speaking', now.has(card.dataset.agent))); } catch (e) { if (e.status === 401) boot(); } }, 2000);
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
          show('overview');
        } catch (error) { document.getElementById('err').textContent = error.message; }
      };
    }
    async function boot(){
      clearInterval(timer);
      const session = await api('/api/session');
      csrf = session.csrf || '';
      if (session.setupRequired) return auth(true);
      if (!session.user) return auth(false);
      show('overview');
    }
    boot();
  </script>
</body>
</html>`;
}
