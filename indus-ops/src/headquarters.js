const el=id=>document.getElementById(id)
const ids=Object.keys(agentPalette)
const rooms={agency:'INDUS Web Agency','carrier-directory':'Carrier Directory',transports:'INDUS Transports LLC',personal:'Muhammad Afzal'}
const pages={overview:'Agent fleet',executive:'Executive briefing',missions:'Mission control',board:'Boardroom',business:'Workspaces',workflows:'Workflow builder',models:'Models & hardware',services:'Integrations',alerts:'Notifications',memory:'Memory',voice:'Voice studio',inbox:'Approvals',instruct:'Instructions'}
const opt=(v,label=v)=>`<option value="${esc(v)}">${esc(label)}</option>`
const choices=arr=>arr.map(v=>opt(v)).join('')
const roomOptions=Object.entries(rooms).map(([id,name])=>opt(id,name)).join('')
const btn=(id,label)=>`<button class="ghost" id="${id}">${label}</button>`
const pane=(title,body)=>`<article class="hq"><h2>${title}</h2>${body}</article>`
const row=(a,b)=>`<div class="rowline"><span>${esc(a)}</span><b>${esc(b??'Unavailable')}</b></div>`
const post=(path,data,method='POST')=>api(path,{method,body:JSON.stringify(data)})
const optional=async path=>{try{return await api(path)}catch(e){if(e.status===401||e.status===403)throw e;return null}}
function paletteDialog(){
 if(!el('out')||el('commands'))return
 const d=document.createElement('dialog');d.id='commands';d.setAttribute('aria-label','Search headquarters')
 d.innerHTML='<input aria-label="Search pages and agents" placeholder="Search pages and agents"><div></div><form method="dialog"><button>Close</button></form>'
 app.append(d)
 const input=d.querySelector('input'),results=d.querySelector('div')
 input.oninput=()=>{
 results.replaceChildren()
 for(const [key,label] of [...Object.entries(pages),...ids.map(id=>['@'+id,'Fleet · '+id])]){
 if(!label.toLowerCase().includes(input.value.toLowerCase()))continue
 const b=document.createElement('button');b.className='ghost';b.textContent=label
 b.onclick=()=>{d.close();if(key.startsWith('@')){selected=key.slice(1);navigate('overview')}else navigate(key)}
 results.append(b)
 }}
 input.onkeydown=e=>{if(e.key==='Enter')results.querySelector('button')?.click()}
 d.onclose=()=>d.remove();input.oninput();d.showModal()
}
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();paletteDialog()}})
let selected='commander'
function fleetView(){
 const room=el('neural-room')
 room.innerHTML=`<div class="bar"><h2>Neural fleet</h2>${btn('minus','−')}${btn('fit','Center')}${btn('plus','+')}<select aria-label="Select agent" id="pickAgent">${choices(ids)}</select></div><div id="mapbox" tabindex="0" aria-label="Scrollable agent network"></div><div id="agentInfo"></div><p>Gold links show outstanding assignments. Dashed links show dependencies. A brief pulse marks a newly received hub event.</p>`
 const box=el('mapbox')
 let zoom=1,drag,events,previous='',trace,latest=[]
 const place=id=>{
 if(id==='commander')return [510,345]
 const i=ids.filter(x=>x!=='commander').indexOf(id)
 if(i<6)return [95+i*166,64]
 if(i<9)return [925,203+(i-6)*142]
 if(i<15)return [925-(i-9)*166,626]
 return [95,487-(i-15)*142]
 }
 function center(){
 const [x,y]=place(selected)
 box.scrollLeft=x*box.firstChild.clientWidth/1020-box.clientWidth/2
 box.scrollTop=y*box.firstChild.clientHeight/690-box.clientHeight/2
 }
 function scale(delta){zoom=Math.max(1,Math.min(3,zoom+delta));box.firstChild.style.width=zoom*100+'%';box.firstChild.style.minWidth=zoom*740+'px';center()}
 el('minus').onclick=()=>scale(-.25);el('plus').onclick=()=>scale(.25);el('fit').onclick=()=>scale(-3)
 box.onpointerdown=e=>{if(e.pointerType==='mouse'&&!e.target.closest('button')){drag=[e.clientX+box.scrollLeft,e.clientY+box.scrollTop];box.setPointerCapture(e.pointerId)}}
 box.onpointermove=e=>{if(drag){box.scrollLeft=drag[0]-e.clientX;box.scrollTop=drag[1]-e.clientY}}
 box.onlostpointercapture=()=>drag=null
 function choose(id){selected=id;render();center()}
 el('pickAgent').onchange=e=>choose(e.target.value)
 box.onclick=e=>{const b=e.target.closest('button');if(b)choose(b.dataset.id)}
 function render(){
 if(!room.isConnected)return
 const steps=trace?.dispatches||[],active=steps.filter(t=>['waiting','queued','dispatching','pending','held'].includes(t.status))
 const bot=id=>latest.find(b=>b.id===id)
 const status=id=>bot(id)?stateOf(bot(id)).label:'unavailable'
 const line=(a,b,style)=>{const [x,y]=place(a),[u,v]=place(b);return `<line x1="${x}" y1="${y}" x2="${u}" y2="${v}" stroke="#345366" ${style}/>`}
 const wires=ids.map(id=>line(id,'commander',`data-link="${id}" class="${active.some(t=>t.bot_id===id)?'active':''}"`)).join('')
 const deps=steps.map(t=>{let arr;try{arr=JSON.parse(t.depends_json)}catch{return ''}return Array.isArray(arr)?arr.map(i=>{const parent=steps.find(s=>s.workflow_id===t.workflow_id&&s.step_index===i);return parent&&ids.includes(parent.bot_id)&&ids.includes(t.bot_id)?line(parent.bot_id,t.bot_id,'style="stroke:#90dfed" stroke-dasharray="4 5"'):''}).join(''):''}).join('')
 const markup=`<svg viewBox="0 0 1020 690"><defs><pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#416075" opacity=".37"/></pattern></defs><rect width="100%" height="100%" fill="url(#dots)"/><g stroke="#416477" fill="none"><circle cx="510" cy="345" r="176"/><circle cx="510" cy="345" r="143" stroke-dasharray="3 8"/><circle cx="510" cy="345" r="111" stroke="#ae945a"/></g>${wires+deps}${ids.map(id=>{const [x,y]=place(id);return `<foreignObject x="${x-71}" y="${y-48}" width="142" height="96"><button xmlns="http://www.w3.org/1999/xhtml" data-id="${id}" aria-pressed="${selected===id}" style="--accent:${agentPalette[id]}"><svg viewBox="-36 -36 72 72"><path d="${glyphs[id]}" fill="none" stroke="currentColor" stroke-width="4"/></svg>${id.toUpperCase()}<small>${status(id)}</small></button></foreignObject>`}).join('')}</svg>`
 if(previous!==markup){const focus=document.activeElement?.dataset.id;box.innerHTML=markup;scale(0);previous=markup;if(focus)box.querySelector('[data-id="'+focus+'"]')?.focus()}
 el('pickAgent').value=selected
 const b=bot(selected)
 el('agentInfo').innerHTML=row(selected.toUpperCase(),status(selected))+`<p>${esc(b?.lastSummary||b?.description||'No activity reported')} · Per-agent resources unavailable</p>`+steps.filter(t=>t.bot_id===selected).map(t=>row(t.task,t.status)).join('')+(b?`<a href="/bots/${selected}/">Open agent dashboard →</a>`:'')
 }
 let busy=false
 return async bots=>{
 latest=bots;render()
 if(busy)return;busy=true
 try{
 trace=await optional('/api/missions');render()
 const rows=trace?.events||[]
 if(events)for(const e of rows)if(!events.has(e.event_id)&&ids.includes(e.bot_id)){
 const wire=box.querySelector('[data-link="'+e.bot_id+'"]')
 wire?.classList.add('flash');setTimeout(()=>wire?.classList.remove('flash'),1800)
 }
 if(trace)events=new Set(rows.map(e=>e.event_id))
 }finally{busy=false}
 }
}
function livePage(name){
 shell(pages[name],'<div id="snapshot" role="status">Reading hub…</div>',name)
 const target=el('snapshot')
 async function refresh(){
 const [fleet,m,v,ops]=await Promise.all(['/api/overview','/api/missions','/api/voice','/api/v1/operations?after=0'].map(optional))
 if(!target.isConnected)return
 const running=fleet?.bots.filter(b=>b.status==='running')||[]
 const security=fleet?.bots.find(b=>b.id==='security')
 const items=m?.audit||[]
 const notices=items.map(a=>row(a.at,a.actor+' · '+a.action)).join('')
 const alerts=pane('Notification center',row('Pending approvals',fleet?.pending)+row('Security agent',security?stateOf(security).label:null)+row('Emergency stop',m?(m.emergency?'ON':'Off'):null)+'<a href="#inbox">Review approvals →</a>'+notices)
 const active=ops?.missions.filter(t=>['planned','dispatching','queued'].includes(t.state))
 const host=m?.host
 const system=pane('Host health',row('CPU cores',host?.cpuCount)+row('Load average',host?.load?.join(' / '))+row('RAM available',host?.memory&&host.memory.availableMb+' MB / '+host.memory.totalMb+' MB')+row('Disk free',host?.disk&&host.disk.freeGb+' GB')+row('Scheduler',fleet?.paused?'Paused':fleet?.bots.find(b=>b.id==='scheduler'&&b.online)?'Online':'Unavailable'))
 const health=pane('Service availability',row('Operations v1',ops?'Connected':'Unavailable')+row('English voice assets',v?.health?(v.health.kokoroReady||v.health.commanderReferenceReady?'Detected · inference unverified':'Missing'):null)+row('External integrations',null))
 target.innerHTML=`<p class="sub">Fleet-wide · ${new Date().toLocaleString()} · ${[fleet,m,v,ops].filter(Boolean).length}/4 sources connected</p>`+(name==='alerts'?alerts:pane('Daily executive briefing',`<div class="split">${[['Open missions · latest 20',active?.length],['Running agents',fleet?running.length:null],['Pending decisions',fleet?.pending]].map(([k,n])=>`<div class="step">${k}<span class="metric">${n??'—'}</span></div>`).join('')}</div><p>${esc(running.map(b=>b.name).join(' · ')||'No active agents reported.')} Business performance and deadline feeds unavailable.</p><a href="#missions">Review missions →</a>`+(active||[]).map(t=>row('#'+t.id+' · '+t.state,t.verified+' / '+t.total+' verified')).join(''))+`<div class="grid">${system+health}</div>`+alerts)
 }
 refresh();timer=setInterval(()=>{if(!document.hidden)refresh()},15000)
}
