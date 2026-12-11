export function schedulerPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Scheduler · INDUS</title>
  <style>
    :root { color-scheme: dark; --bg:#10140f; --card:#1a211c; --ink:#e7eee4; --muted:#c5d0c4; --line:#2e382f; --accent:#e0b15c; --bad:#ffb4a8; --ok:#b7e0c2; }
    * { box-sizing: border-box; }
    body { margin:0; overflow-x:hidden; background:
      radial-gradient(900px 280px at 0 -10%, rgba(224,177,92,.18), transparent 50%),
      var(--bg); color: var(--ink); font: 15px/1.5 "Avenir Next", "Segoe UI", sans-serif; }
    header, main { padding: 22px; }
    header { display:flex; justify-content:space-between; gap:16px; align-items:flex-end; border-bottom:1px solid var(--line); }
    h1 { font-family: Georgia, serif; font-weight: 500; margin: 0; letter-spacing:-.03em; font-size:34px; }
    .mark { letter-spacing:.14em; color: var(--accent); font-size:12px; }
    .row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
    button { background: var(--accent); color:#221a0c; border:0; border-radius:999px; padding:8px 14px; font:inherit; cursor:pointer; }
    button:disabled { opacity:.6; cursor:wait; }
    button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
    .banner { margin-top:14px; border:1px solid var(--line); border-radius:16px; padding:14px 16px; background: var(--card); }
    .banner.paused { border-color: var(--bad); color: var(--bad); }
    .lock { color: var(--muted); font-size:13px; }
    .lane { display:grid; gap:8px; margin-top:16px; }
    .job { display:grid; grid-template-columns: minmax(0, 11rem) minmax(0, 1fr) auto; gap:10px; padding:12px; border:1px solid var(--line); border-radius:12px; background: var(--card); }
    .when, .sub { color: var(--muted); font-size:13px; }
    .pill { border:1px solid var(--line); border-radius:999px; padding:2px 8px; font-size:12px; }
    #state { margin:0; }
    @media (max-width: 860px) {
      header, main { padding: 14px; }
      header { flex-direction: column; align-items: flex-start; }
      h1 { font-size: 28px; }
      .job { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
<header>
  <div>
    <div class="mark">INDUS · TIME</div>
    <h1>Scheduler</h1>
    <p class="sub">Nothing here is sent, posted, or deployed until you approve it.</p>
  </div>
  <div class="row">
    <button id="pause" type="button">Pause all</button>
  </div>
</header>
<main>
  <div class="banner" id="state" role="status" aria-live="polite">Loading the queue.</div>
  <p class="lock" id="lock">CPU lock: …</p>
  <p class="sub" id="note" role="status" aria-live="polite"></p>
  <div class="lane" id="lane"></div>
</main>
<script>
  function headers(){const h={'content-type':'application/json'}; if(window.__INDUS_CSRF__) h['x-csrf-token']=window.__INDUS_CSRF__; return h;}
  function esc(value){return String(value ?? '').replace(/[&<>]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));}
  const drawn = { lane: '' };
  async function load(){
    const note = document.getElementById('note');
    let res;
    try {
      res = await fetch('api/board', {headers: headers()});
    } catch (error) {
      note.textContent = error.message || 'The queue could not be loaded.';
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { note.textContent = data.error || 'The queue could not be loaded.'; return; }
    note.textContent = '';
    const state = document.getElementById('state');
    state.textContent = data.paused ? 'Paused. Nothing will start.' : 'Running. Due jobs start on their own.';
    state.className = 'banner' + (data.paused ? ' paused' : '');
    document.getElementById('lock').textContent = 'CPU lock: ' + (data.running || 0) + ' running. One model job at a time.';
    const pause = document.getElementById('pause');
    pause.textContent = data.paused ? 'Resume' : 'Pause all';
    pause.dataset.paused = data.paused ? '1' : '0';
    const jobs = (data.jobs||[]).filter(j=>j.status!=='disabled').sort((a,b)=>String(a.nextRun||'').localeCompare(String(b.nextRun||'')));
    const html = jobs.map(j => '<div class="job"><div class="when">'+(j.nextRun?esc(new Date(j.nextRun).toLocaleString()):'Not scheduled')+'</div><div><b>'+esc(j.botId)+'</b> · '+esc(j.task)+'<div class="sub">'+esc(j.groupName)+' · '+esc(j.kind)+(j.cron?' · '+esc(j.cron):'')+'</div></div><div class="pill">'+esc(j.status)+'</div></div>').join('') || '<p>No jobs registered yet. Bots check in every few seconds. Leave this page open and they will appear here.</p>';
    if (drawn.lane !== html) { drawn.lane = html; document.getElementById('lane').innerHTML = html; }
  }
  document.getElementById('pause').onclick = async (event) => {
    const button = event.target;
    const paused = button.dataset.paused === '1';
    button.disabled = true;
    document.getElementById('note').textContent = '';
    try {
      const res = await fetch(paused ? 'api/resume' : 'api/pause', { method:'POST', headers: headers() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Pause could not be saved.');
      await load();
    } catch (error) {
      document.getElementById('note').textContent = error.message;
    }
    button.disabled = false;
  };
  load(); setInterval(load, 4000);
</script>
</body></html>`;
}
