// Huggable or Punchable — standalone client (Supabase backend)
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const S = {
  sb: null, uid: null, admin: false, ready: false,
  items: {},          // id -> {id,t,by,hidden}
  srv: {},            // id -> {h,p} from server (includes my votes as of fetch)
  srvMine: {},        // my votes as of the same fetch
  mine: {},           // my votes now
  players: 0, queue: [], hist: [], rk: 'hug', touched: {}
};
const note = t => { const n = $('note'); n.textContent = t || ''; n.hidden = !t; };

/* ---------- views ---------- */
const views = ['play','add','ranks'];
function route(){
  const v = views.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'play';
  for (const k of views) $(k).hidden = k !== v;
  for (const a of document.querySelectorAll('.nav a')) a.setAttribute('aria-current', a.dataset.v === v ? 'page' : 'false');
  if (v === 'ranks') renderRanks();
}
addEventListener('hashchange', route);

/* ---------- tallies ---------- */
function tally(id){
  const b = S.srv[id] || {h:0,p:0};
  let h = b.h, p = b.p;
  const was = S.srvMine[id], now = S.mine[id];
  if (was === 'h') h--; if (was === 'p') p--;
  if (now === 'h') h++; if (now === 'p') p++;
  h = Math.max(0,h); p = Math.max(0,p);
  return {h, p, n: h + p};
}
const visible = () => Object.values(S.items).filter(i => !i.hidden);

/* ---------- queue ---------- */
function refill(){
  const ok = new Set(visible().map(i => i.id));
  S.queue = S.queue.filter(id => ok.has(id) && !S.mine[id]);
  const fresh = [...ok].filter(id => !S.mine[id] && !S.queue.includes(id));
  for (let i = fresh.length - 1; i > 0; i--){ const j = Math.floor(Math.random()*(i+1)); [fresh[i],fresh[j]] = [fresh[j],fresh[i]]; }
  S.queue.push(...fresh);
}

/* ---------- deck ---------- */
function renderDeck(){
  const d = $('deck'); const [a, b] = S.queue;
  $('bp').disabled = $('bh').disabled = $('bs').disabled = !a;
  $('bu').disabled = !S.hist.length;
  if (!S.ready){ d.innerHTML = '<div class="empty"><h2>Loading the lineup…</h2></div>'; return; }
  if (!a){
    const any = visible().length;
    d.innerHTML = '<div class="empty"><h2>' + (any ? 'You judged them all.' : 'Nothing to judge yet.') + '</h2><p class="sub">' +
      (any ? 'Check the rankings, or add something new for everyone else.' : 'Add the first contender.') +
      '</p><div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn" href="#add" style="text-decoration:none;color:inherit">Add one</a>' +
      (any ? '<a class="btn" href="#ranks" style="text-decoration:none;color:inherit">Rankings</a>' : '') + '</div></div>';
    return;
  }
  d.innerHTML = (b ? '<div class="card back"><div class="q">' + esc(S.items[b].t) + '</div></div>' : '') +
    '<div class="card" id="top" tabindex="0" aria-label="' + esc(S.items[a].t) + '. Swipe right to hug, left to punch, up to skip."><span class="stamp h">HUG</span><span class="stamp p">PUNCH</span><span class="stamp s">SKIP</span><div class="q">' +
    esc(S.items[a].t) + '</div><div class="meta">' + S.queue.length + ' left to judge</div></div>';
  bindSwipe($('top'));
}
function bindSwipe(c){
  let x0 = null, y0 = 0, dx = 0, dy = 0;
  const sh = c.querySelector('.stamp.h'), sp = c.querySelector('.stamp.p'), ss = c.querySelector('.stamp.s');
  c.addEventListener('pointerdown', e => { x0 = e.clientX; y0 = e.clientY; dx = dy = 0; c.setPointerCapture(e.pointerId); c.classList.remove('snap'); });
  c.addEventListener('pointermove', e => {
    if (x0 === null) return; dx = e.clientX - x0; dy = Math.min(0, e.clientY - y0);
    const up = -dy > Math.abs(dx);
    c.style.transform = 'translate(' + dx + 'px,' + dy + 'px) rotate(' + (dx/18) + 'deg)';
    sh.style.opacity = up ? 0 : Math.max(0, Math.min(1, dx/90));
    sp.style.opacity = up ? 0 : Math.max(0, Math.min(1, -dx/90));
    ss.style.opacity = up ? Math.max(0, Math.min(1, -dy/90)) : 0;
  });
  const end = () => {
    if (x0 === null) return; x0 = null;
    if (-dy > 90 && -dy > Math.abs(dx)) skip();
    else if (Math.abs(dx) > 90) vote(dx > 0 ? 'h' : 'p');
    else { c.classList.add('snap'); c.style.transform = ''; sh.style.opacity = sp.style.opacity = ss.style.opacity = 0; }
  };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
}

/* ---------- writes (serialized) ---------- */
let wq = Promise.resolve();
const enqueue = fn => (wq = wq.then(fn).catch(fail));
function fail(e){
  console.error(e);
  const m = (e && (e.message || '')) + '';
  if (m.includes('prompt_limit')) note('You’ve hit the 50-prompt limit. Delete one first.');
  else note('Couldn’t save just now. Check your connection and try again.');
}
async function chk(res){ if (res && res.error) throw res.error; return res; }

let busy = false;
function vote(v){
  const id = S.queue[0]; if (!id || busy) return;
  if (!S.uid){ note('Still connecting. Try again in a second.'); return; }
  busy = true;
  const c = $('top');
  if (c){
    c.classList.add('fly');
    c.style.transform = 'translateX(' + (v === 'h' ? 1 : -1) * innerWidth + 'px) rotate(' + (v === 'h' ? 24 : -24) + 'deg)';
    c.style.opacity = 0; c.querySelector('.stamp.' + v).style.opacity = 1;
  }
  S.mine[id] = v; S.touched[id] = v; S.hist.push(id); S.queue.shift(); showRes(id, v);
  enqueue(() => S.sb.from('votes').upsert({prompt_id: id, user_id: S.uid, vote: v, updated_at: new Date().toISOString()}, {onConflict: 'prompt_id,user_id'}).then(chk));
  setTimeout(() => { busy = false; renderDeck(); }, c ? 260 : 0);
}
function undo(){
  const id = S.hist.pop(); if (!id) return;
  delete S.mine[id]; S.touched[id] = null; S.queue.unshift(id);
  enqueue(() => S.sb.from('votes').delete().eq('prompt_id', id).eq('user_id', S.uid).then(chk));
  $('res').textContent = 'Vote taken back.'; renderDeck();
}
function showRes(id, v){
  const t = tally(id), agree = v === 'h' ? t.h : t.p, pc = Math.round(agree / t.n * 100), hp = Math.round(t.h / t.n * 100);
  $('res').innerHTML = 'You ' + (v === 'h' ? '<b style="color:var(--hug)">hugged</b>' : '<b style="color:var(--punch)">punched</b>') + ' it. ' +
    (t.n < 2 ? 'You’re the first to judge this one.' : pc + '% of ' + t.n + ' voters agree.') +
    '<div class="split" aria-hidden="true"><i style="width:' + hp + '%;background:var(--hug)"></i><i style="width:' + (100-hp) + '%;background:var(--punch)"></i></div>';
}
function skip(){
  const id = S.queue[0]; if (!id || busy) return;
  const c = $('top');
  if (S.queue.length === 1){
    $('res').textContent = 'That’s the last one left. Hug it or punch it.';
    if (c){ c.classList.add('snap'); c.style.transform = ''; for (const st of c.querySelectorAll('.stamp')) st.style.opacity = 0; }
    return;
  }
  busy = true;
  if (c){ c.classList.add('fly'); c.style.transform = 'translateY(' + (-innerHeight) + 'px)'; c.style.opacity = 0; c.querySelector('.stamp.s').style.opacity = 1; }
  S.queue.push(S.queue.shift());
  $('res').textContent = 'Skipped. It’ll come back around later.';
  setTimeout(() => { busy = false; renderDeck(); }, c ? 260 : 0);
}
$('bh').onclick = () => vote('h'); $('bp').onclick = () => vote('p'); $('bu').onclick = undo; $('bs').onclick = skip;
addEventListener('keydown', e => {
  if ($('play').hidden || e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowRight') vote('h'); else if (e.key === 'ArrowLeft') vote('p');
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown'){ e.preventDefault(); skip(); }
  else if ((e.metaKey || e.ctrlKey) && e.key === 'z') undo();
});

/* ---------- add ---------- */
$('addf').addEventListener('submit', async e => {
  e.preventDefault();
  const t = $('addi').value.replace(/\s+/g, ' ').trim();
  if (t.length < 3){ $('addc').textContent = 'Give it at least 3 characters.'; return; }
  if (!S.uid){ note('Still connecting. Try again in a second.'); return; }
  if (Object.values(S.items).some(i => i.t.toLowerCase() === t.toLowerCase())){ $('addc').textContent = 'That one’s already in the lineup.'; return; }
  if (Object.values(S.items).filter(i => i.by === S.uid).length >= 50){ $('addc').textContent = 'You’ve hit the 50-prompt limit. Delete one first.'; return; }
  $('addc').textContent = 'Adding…';
  const { data, error } = await S.sb.from('prompts').insert({ text: t }).select('id,text,created_by,hidden').single();
  if (error){
    $('addc').textContent = error.code === '23505' ? 'That one’s already in the lineup.'
      : (error.message || '').includes('prompt_limit') ? 'You’ve hit the 50-prompt limit. Delete one first.'
      : 'Couldn’t add that. Try again.';
    return;
  }
  S.items[data.id] = { id: data.id, t: data.text, by: data.created_by, hidden: data.hidden };
  $('addi').value = ''; $('addc').textContent = 'Added. It’s in everyone’s deck now.';
  refill(); renderDeck(); renderMine();
});
$('addi').addEventListener('input', () => { $('addc').textContent = $('addi').value.length + '/80'; });
function renderMine(){
  const mine = Object.values(S.items).filter(i => i.by && i.by === S.uid);
  const l = $('mine');
  l.innerHTML = !mine.length ? '<li><span class="sub" style="margin:0">Your prompts will show up here.</span></li>' :
    mine.map(i => { const t = tally(i.id);
      return '<li><span>' + esc(i.t) + (i.hidden ? ' <small>(hidden)</small>' : '') + '</span><small>' + (t.n ? Math.round(t.h / t.n * 100) + '% hug · ' + t.n : 'no votes') +
        '</small><button class="x" data-del="' + esc(i.id) + '" aria-label="Delete">✕</button></li>'; }).join('');
  $('allo').hidden = !S.admin;
  if (S.admin){
    const all = Object.values(S.items).sort((a,b) => a.t.localeCompare(b.t));
    $('alll').innerHTML = !all.length ? '<li><span class="sub" style="margin:0">No options yet.</span></li>' :
      all.map(i => { const t = tally(i.id);
        return '<li><span>' + esc(i.t) + (i.hidden ? ' <small>(hidden)</small>' : '') + '</span><small>' + (t.n ? t.n + (t.n === 1 ? ' vote' : ' votes') : 'no votes') + '</small><span class="acts2">' +
          (i.hidden ? '<button class="hide" data-unhide="' + esc(i.id) + '">Unhide</button>' : '<button class="hide" data-hide="' + esc(i.id) + '">Hide</button>') +
          '<button class="hide" data-remove="' + esc(i.id) + '">Remove</button></span></li>'; }).join('');
  }
  $('pid').textContent = S.uid ? 'Your player ID: ' + S.uid + (S.admin ? ' · admin' : '') : '';
}
$('mine').addEventListener('click', e => {
  const id = e.target.closest('[data-del]')?.dataset.del; if (!id) return;
  delete S.items[id]; refill(); renderDeck(); renderMine();
  enqueue(() => S.sb.from('prompts').delete().eq('id', id).then(chk));
});

/* ---------- rankings ---------- */
const RK = {hug:['Most huggable','Highest share of hugs.'], punch:['Most punchable','Highest share of punches.'],
  split:['Split decisions','Closest to 50/50, with 3+ votes.'], busy:['Most voted','Where everyone has an opinion.']};
function renderRanks(){
  $('adm').hidden = !S.admin;
  const k = S.rk; $('rkh').textContent = RK[k][0];
  $('rks').textContent = RK[k][1] + ' ' + S.players + ' ' + (S.players === 1 ? 'player' : 'players') + ' so far.';
  let rows = visible().map(i => ({...i, ...tally(i.id)})).filter(r => r.n > 0);
  if (k === 'hug') rows.sort((a,b) => b.h/b.n - a.h/a.n || b.n - a.n);
  if (k === 'punch') rows.sort((a,b) => b.p/b.n - a.p/a.n || b.n - a.n);
  if (k === 'split') rows = rows.filter(r => r.n >= 3).sort((a,b) => Math.abs(a.h/a.n - .5) - Math.abs(b.h/b.n - .5) || b.n - a.n);
  if (k === 'busy') rows.sort((a,b) => b.n - a.n);
  rows = rows.slice(0, 15);
  if (!rows.length){ $('rkl').innerHTML = '<li style="display:block"><span class="sub">Not enough votes yet. Go play a round.</span></li>'; return; }
  $('rkl').innerHTML = rows.map((r, i) => {
    const hp = Math.round(r.h / r.n * 100);
    return '<li><span class="n">' + (i+1) + '</span><span class="t">' + esc(r.t) + '</span><span class="pc" style="color:' + (k === 'punch' ? 'var(--punch)' : 'var(--hug)') + '">' +
      (k === 'punch' ? (100-hp) + '% punch' : hp + '% hug') + '</span>' +
      '<span class="bar"><i style="width:' + hp + '%;background:var(--hug)"></i><i style="width:' + (100-hp) + '%;background:var(--punch)"></i></span>' +
      '<span class="v"><span>' + r.h + ' hug · ' + r.p + ' punch</span>' + (S.admin ? '<span class="acts2"><button class="hide" data-clear="' + esc(r.id) + '">Clear votes</button><button class="hide" data-hide="' + esc(r.id) + '">Hide</button><button class="hide" data-remove="' + esc(r.id) + '">Remove</button></span>' : '') + '</span></li>';
  }).join('');
}
$('rkt').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; S.rk = b.dataset.k;
  for (const x of $('rkt').children) x.setAttribute('aria-pressed', x === b); renderRanks();
});
/* two-tap confirm for destructive admin actions */
function armed(btn, label){
  if (btn.classList.contains('armed')) return true;
  const orig = btn.textContent; btn.classList.add('armed'); btn.textContent = label;
  setTimeout(() => { btn.classList.remove('armed'); btn.textContent = orig; }, 4000);
  return false;
}
$('rkl').addEventListener('click', async e => {
  const cb = e.target.closest('[data-clear]');
  if (cb && S.admin){
    if (!armed(cb, 'Tap to confirm')) return;
    const { error } = await S.sb.rpc('admin_clear_votes', { p_prompt: cb.dataset.clear });
    if (error){ fail(error); return; }
    S.hist = S.hist.filter(x => x !== cb.dataset.clear);
    await load(); return;
  }
  adminAct(e);
});

function setHidden(id, h){
  if (S.items[id]) S.items[id].hidden = h;
  renderAll(); if (!$('ranks').hidden) renderRanks();
  enqueue(() => S.sb.from('prompts').update({ hidden: h }).eq('id', id).then(chk));
}
function removeOption(id){
  delete S.items[id]; delete S.mine[id]; delete S.srv[id]; delete S.srvMine[id];
  S.hist = S.hist.filter(x => x !== id);
  renderAll(); if (!$('ranks').hidden) renderRanks();
  enqueue(() => S.sb.from('prompts').delete().eq('id', id).then(chk));
}
function adminAct(e){
  if (!S.admin) return;
  const rm = e.target.closest('[data-remove]');
  if (rm){ if (armed(rm, 'Tap to remove')) removeOption(rm.dataset.remove); return; }
  const h = e.target.closest('[data-hide]'); if (h){ setHidden(h.dataset.hide, true); return; }
  const u = e.target.closest('[data-unhide]'); if (u){ setHidden(u.dataset.unhide, false); return; }
}
$('alll').addEventListener('click', adminAct);
$('resetall').addEventListener('click', async e => {
  if (!S.admin) return;
  if (!armed(e.currentTarget, 'Tap again to erase every vote')) return;
  const { data, error } = await S.sb.rpc('admin_clear_all_votes');
  if (error){ fail(error); return; }
  S.hist = []; $('admmsg').textContent = (data || 0) + ' votes removed.';
  await load();
});

function renderAll(){ refill(); renderDeck(); renderMine(); if (!$('ranks').hidden) renderRanks(); }

/* ---------- data ---------- */
let loading = false;
async function load(){
  if (loading || !S.uid) return; loading = true;
  try {
    await wq; // let pending writes land first
    S.touched = {};
    const [p, m, t, c] = await Promise.all([
      S.sb.from('prompts').select('id,text,created_by,hidden').order('created_at', {ascending: false}).limit(1000),
      S.sb.from('votes').select('prompt_id,vote').eq('user_id', S.uid).limit(5000),
      S.sb.rpc('get_tallies'),
      S.sb.rpc('player_count')
    ]);
    for (const r of [p, m, t, c]) if (r.error) throw r.error;
    const items = {};
    for (const r of p.data) if (r && typeof r.text === 'string') items[r.id] = { id: String(r.id), t: r.text.slice(0, 80), by: r.created_by, hidden: !!r.hidden };
    const mine = {}; for (const r of m.data) if (r.vote === 'h' || r.vote === 'p') mine[r.prompt_id] = r.vote;
    const srv = {}; for (const r of t.data) srv[r.prompt_id] = { h: +r.hugs || 0, p: +r.punches || 0 };
    S.items = items; S.srv = srv; S.srvMine = mine;
    S.mine = { ...mine }; // server is the source of truth; re-apply anything changed mid-fetch
    for (const [k, v] of Object.entries(S.touched)) { if (v) S.mine[k] = v; else delete S.mine[k]; }
    S.players = +c.data || 0; S.ready = true; note('');
    renderAll();
  } catch (e) {
    console.error(e); S.ready = true;
    note('Can’t reach the game right now. It’ll retry automatically.'); renderDeck();
  } finally { loading = false; }
}

(async () => {
  route(); renderDeck(); renderMine();
  const cfg = window.HOP_CONFIG || {};
  if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY){
    S.ready = true; note('Setup needed: add your Supabase URL and anon key to config.js.'); renderDeck(); return;
  }
  S.sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  let { data: { session } } = await S.sb.auth.getSession();
  if (!session){
    const { data, error } = await S.sb.auth.signInAnonymously();
    if (error){ S.ready = true; note('Couldn’t start a session. Anonymous sign-ins may be turned off in Supabase.'); renderDeck(); return; }
    session = data.session;
  }
  S.uid = session.user.id;
  const a = await S.sb.rpc('is_admin'); S.admin = !a.error && a.data === true;
  $('me').textContent = S.admin ? 'Admin' : '';
  await load();
  setInterval(() => { if (document.visibilityState === 'visible') load(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });
})();
})();
