{
const C = Core;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 0 });
const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'], MON = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fmtD = s => { if (!s) return 'Sin fecha'; const d = C.parse(s); return DOW[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; };
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const PH = { R: 'Jornada', QF: 'Cuartos de final', SF: 'Semifinal', F: 'Final' };
const RED = ['Juego brusco grave', 'Conducta violenta o agresión', 'Lenguaje ofensivo', 'Doble amarilla', 'Otra'];
const EVN = { gol: 'Gol', am: 'Amarilla', roja: 'Roja', falta: 'Falta' };
const okColor = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#5b6b62';

const S = { cfg: null, div: null, allTeams: [], teams: [], allMatches: [], matches: [], payments: [], refs: [], sanctions: [], claims: [], favs: [], got: {}, loaded: false, stale: false, demo: false, owner: false, admin: false, write: false, uid: null, view: 'tabla', atab: 'equipos', round: null, ref: null, sheet: null, confirm: null };
let db = null;

/* ---------- helpers on state ---------- */
const team = id => S.allTeams.find(t => t.id === id);
const tname = id => (team(id) || {}).name || 'Por definir';
const players = id => ((team(id) || {}).players || []);
const player = (tid, pid) => players(tid).find(p => p.id === pid);
const pname = (tid, pid) => { const p = player(tid, pid); return p ? p.name : 'Jugador no registrado'; };
const initials = n => String(n || '?').split(/\s+/).filter(w => w.length > 2 || /^[A-ZÁÉÍÓÚ]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
const crest = (id, cls) => { const t = team(id); return `<span class="crest ${cls || ''}" style="background:${okColor(t && t.color)}" aria-hidden="true">${esc(initials(t && t.name))}</span>`; };
/* divisiones: cada una con sus equipos, calendario, tabla y reglas; lo que no tenga división cae en la primera */
const RULES = ['startDate', 'slots', 'fields', 'vueltas', 'fee', 'refFee', 'yellowLimit', 'redGames', 'playoffTeams', 'duracion', 'modo', 'jornadas', 'publica', 'cierreJ', 'minLiguilla', 'maxJug', 'minJug', 'maxProrroga'];
const divList = () => (S.cfg && Array.isArray(S.cfg.divs) && S.cfg.divs.length) ? S.cfg.divs : [{ id: 'd1', name: 'General' }];
const multi = () => divList().length > 1;
const divOf = x => (x && x.div) || divList()[0].id;
const divName = id => (divList().find(d => d.id === id) || divList()[0]).name;
const cfg = did => {
  const base = C.cfgOf(S.cfg), d = divList().find(x => x.id === (did || S.div)) || divList()[0];
  RULES.forEach(k => { if (d[k] !== undefined && d[k] !== '') base[k] = d[k]; });
  delete base.divs; return base;
};
const teamsOf = did => S.allTeams.filter(t => okT(t) && divOf(t) === did);
const matchesOf = did => S.allMatches.filter(m => divOf(m) === did);
const mById = id => S.allMatches.find(x => x.id === id);
const sorted = () => S.matches.slice().sort(C.byWhen);
const derive = did => { did = did || S.div; const T = teamsOf(did), M = matchesOf(did), c = cfg(did); return { st: C.standings(T, M, c), sx: C.sanctions(T, M, c, S.sanctions), ps: C.playerStats(M), risk: C.atRisk(T, M, c), aw: C.awards(T, M, c) }; };
const LSD = 'liga7-div';
function scope() {
  const L = divList();
  if (S.view === 'arbitro' && S.ref) { const m = mById(S.ref); if (m) S.div = divOf(m); }
  if (!L.some(d => d.id === S.div)) {
    let saved = null; try { saved = localStorage.getItem(LSD); } catch (e) {}
    const mine = typeof myTeams === 'function' && S.loaded ? myTeams()[0] : null, fav = team(S.favs[0]);
    S.div = [saved, mine && divOf(mine), fav && divOf(fav)].find(x => x && L.some(d => d.id === x)) || L[0].id;
  }
  S.teams = teamsOf(S.div); S.matches = matchesOf(S.div);
}
function setDiv(id) { if (!divList().some(d => d.id === id) || id === S.div) return; S.div = id; S.round = null; try { localStorage.setItem(LSD, id); } catch (e) {} }
const busyFor = (keepOwn) => new Set(S.allMatches.filter(m => divOf(m) !== S.div || (keepOwn && keepOwn(m))).map(m => m.date + '|' + m.time + '|' + m.field));
const openMode = did => cfg(did).modo === 'abierto';
const ostate = did => C.openState(matchesOf(did || S.div), cfg(did));
const dayName = c => ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][C.parse(c.startDate).getUTCDay()];
const notify = (ev, data) => { try { if (typeof pubNotify === 'function') pubNotify(ev, data); } catch (e) {} };
const divBar = () => multi() ? `<div class="divbar" role="tablist" aria-label="División">${divList().map(d => `<button class="chip" data-act="div" data-id="${esc(d.id)}" aria-pressed="${d.id === S.div}">${esc(d.name)}</button>`).join('')}</div>` : '';

/* ---------- data layer ---------- */
const chains = {};
function onErr(e) {
  const code = e && e.code;
  if (code === 'invalid_argument') { S.write = false; toast('No tienes permiso para guardar cambios en esta liga'); }
  else if (code === 'quota_exceeded') toast('La base de datos de la liga está llena: borra partidos o pagos viejos');
  else if (code === 'resource_exhausted') toast('Demasiados cambios seguidos, espera unos segundos');
  else toast('No se pudo guardar. Revisa tu conexión');
  render();
}
const COLS = { teams: 1, matches: 1, payments: 1, refs: 1, sanctions: 1, claims: 1 };
function local(col, id, body) {
  if (col === 'config') { S.cfg = body; return; }
  if (col === 'teams') { const a = S.allTeams, i = a.findIndex(x => x.id === id); if (body === null) S.allTeams = a.filter(x => x.id !== id); else if (i < 0) a.push(Object.assign({}, body, { id })); else a[i] = Object.assign({}, body, { id }); S.teams = S.allTeams.filter(okT); return; }
  const K = col === 'matches' ? 'allMatches' : col;
  const a = S[K], i = a.findIndex(x => x.id === id), rec = Object.assign({}, body, { id });
  if (body === null) { S[K] = a.filter(x => x.id !== id); return; }
  if (i < 0) a.push(rec); else a[i] = rec;
}
function put(col, id, data) {
  const body = JSON.parse(JSON.stringify(data)); delete body.id;
  local(col, id, body); render();
  if (S.demo) return Promise.resolve();
  const p = col + '/' + id;
  chains[p] = (chains[p] || Promise.resolve()).then(() => db.doc(p).set(body)).catch(onErr);
  return chains[p];
}
function del(col, id) {
  local(col, id, null); render();
  if (S.demo) return Promise.resolve();
  const p = col + '/' + id;
  chains[p] = (chains[p] || Promise.resolve()).then(() => db.doc(p).delete()).catch(onErr);
  return chains[p];
}
async function putMany(col, list) { for (const x of list) await put(col, x.id, x); }
async function delMany(col, ids) { for (const id of ids) await del(col, id); }

function subscribe() {
  const timer = setTimeout(() => { if (!S.loaded) { S.stale = true; render(); } }, 10000);
  const mark = k => { S.got[k] = 1; if (['cfg', 'teams', 'matches', 'payments'].every(x => S.got[x])) { if (!S.loaded) clearTimeout(timer); S.loaded = true; S.stale = false; } render(); };
  const fail = e => { clearTimeout(timer); S.loaded = true; S.stale = true; render(); if (e && e.code !== 'revoked') toast('No se pudieron leer los datos de la liga'); };
  db.doc('config/league').onSnapshot(s => { S.cfg = s.exists ? s.data() : null; mark('cfg'); }, fail);
  Object.keys(COLS).forEach(k => db.collection(k).onSnapshot(s => { const rows = s.docs.map(d => Object.assign({}, d.data(), { id: d.id })); if (k === 'teams') S.allTeams = rows; else S[k === 'matches' ? 'allMatches' : k] = rows; mark(k); }, fail));
}
const LS = 'liga7-favs';
function loadFavs() {
  try { S.favs = JSON.parse(localStorage.getItem(LS) || '[]'); } catch (e) { S.favs = []; }
  if (db && S.uid && S.write) db.doc('data/users/' + S.uid + '/prefs').onSnapshot(s => { if (s.exists && Array.isArray(s.data().favs)) { S.favs = s.data().favs.slice(); render(); } }, () => {});
}
function saveFavs() {
  try { localStorage.setItem(LS, JSON.stringify(S.favs)); } catch (e) {}
  if (db && S.uid && S.write && !S.demo) db.doc('data/users/' + S.uid + '/prefs').set({ favs: S.favs }).catch(() => {});
  render();
}

/* ---------- alerts (in-app notifications) ---------- */
function alerts() {
  const out = [], t = today(), DC = {};
  S.favs.forEach(fid => {
    const tm = team(fid); if (!tm) return;
    const dv = divOf(tm), D = DC[dv] || (DC[dv] = derive(dv));
    const ms = matchesOf(dv).sort(C.byWhen).filter(m => (m.home === fid || m.away === fid) && m.status !== 'fin');
    const live = ms.find(m => m.status === 'vivo');
    const riv = m => m.home === fid ? m.away : m.home;
    if (live) { const [h, a] = C.score(live); out.push({ k: 'live', m: live.id, title: `${tm.name} está jugando ahora`, sub: `${tname(live.home)} ${h} - ${a} ${tname(live.away)}` }); }
    const nx = ms.find(m => m.status === 'prog');
    if (nx) {
      const dd = C.diffDays(t, nx.date);
      if (dd >= 0 && dd <= 3) out.push({ k: 'next', m: nx.id, title: `${tm.name} juega ${dd === 0 ? 'hoy' : dd === 1 ? 'mañana' : 'en ' + dd + ' días'}`, sub: `${fmtD(nx.date)} · ${nx.time} · ${nx.field} · vs ${tname(riv(nx))}` });
    }
    D.risk.filter(r => r.team === fid).forEach(r => out.push({ k: 'risk', title: `${pname(fid, r.player)} está a una amarilla de ser suspendido`, sub: `Lleva ${r.yellows} amarillas en el torneo` }));
    D.sx.filter(s => s.team === fid && s.active).forEach(s => {
      const nm = s.out.map(id => mById(id)).filter(m => m && m.status !== 'fin');
      out.push({ k: 'susp', title: `${pname(fid, s.player)} está suspendido`, sub: `${s.reason} · ${nm.length ? 'no juega ' + (nm[0].phase === 'R' ? 'la jornada ' + nm[0].round : PH[nm[0].phase]) + ' vs ' + tname(riv(nm[0])) : 'cumple en su próximo partido'}` });
    });
  });
  myTeams().forEach(t => {
    const X = Number(cfg(divOf(t)).cierreJ) || 0; if (!X || rosterClosed(t)) return;
    const lt = lateTeam(t), pr = t.prorroga && lt.mine.length < Number(t.prorroga.upto);
    if (pr) out.push({ k: 'risk', title: 'Tienes prórroga para registrar jugadores', sub: 'Regístralos en Mi equipo antes de tu siguiente partido. Después ya no podrás.' });
    else if (lt.late && lt.mine.length === 1) out.push({ k: 'risk', title: 'Te quedan 2 partidos para registrar a tus jugadores', sub: `${t.name} tiene ${okCount(t)} aprobados. El registro cierra al empezar tu tercer partido.` });
    else if (lt.late && lt.mine.length === 2) out.push({ k: 'risk', title: 'Último aviso: registra a tus jugadores', sub: `El registro de ${t.name} cierra al empezar tu siguiente partido.` });
  });
  return out.concat(claimAlerts());
}

/* ---------- views ---------- */
const ICON = {
  tabla: '<path d="M4 5h16v14H4z"/><path d="M4 10h16M4 14.5h16M9 5v14"/>',
  partidos: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5l4 2.9-1.5 4.7h-5L8 10.4z"/><path d="M12 3.5v4M20.1 9.6l-4.1.8M16.9 19.2l-2.4-4.1M7.1 19.2l2.4-4.1M3.9 9.6l4.1.8"/>',
  equipo: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  arbitro: '<rect x="6" y="3.5" width="8" height="12" rx="1.5"/><rect x="11" y="8.5" width="8" height="12" rx="1.5"/>',
  admin: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/>'
};
const LABEL = { tabla: 'Tabla', partidos: 'Partidos', equipo: 'Mi equipo', arbitro: 'Árbitro', admin: 'Admin' };
const tabsFor = () => ['tabla', 'partidos', 'equipo'].concat(S.write && !isTeamOwner() ? ['arbitro'] : [], S.admin ? ['admin'] : []);

function renderNav(V) {
  const tabs = tabsFor();
  const nav = $('#tabs'); nav.style.setProperty('--n', tabs.length);
  nav.innerHTML = tabs.map(v => `<a href="#${v}" ${V === v ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${ICON[v]}</svg>${LABEL[v]}</a>`).join('');
}

function scoreCard(m) {
  const [h, a] = C.score(m), live = m.status === 'vivo', fin = m.status === 'fin';
  const lbl = live ? '<span class="pill live"><span class="dot"></span>En vivo</span>' : fin ? 'Final' : `${fmtD(m.date)} · ${esc(m.time)}`;
  return `<button class="sc" data-act="match" data-id="${esc(m.id)}"><div class="meta"><span>${m.phase === 'R' ? 'Jornada ' + esc(m.round) : PH[m.phase]}</span><span>${lbl}</span></div>
  <div class="ln">${crest(m.home)}<span>${esc(tname(m.home))}</span><b>${live || fin ? h : ''}</b></div>
  <div class="ln">${crest(m.away)}<span>${esc(tname(m.away))}</span><b>${live || fin ? a : ''}</b></div>
  <div class="meta" style="margin-top:8px"><span>${esc(m.field)}</span><span>${live || fin ? '' : ''}</span></div></button>`;
}

function vTabla(D) {
  const c = cfg(), ms = sorted();
  const live = ms.filter(m => m.status === 'vivo');
  const nextP = ms.filter(m => m.status === 'prog');
  const nd = nextP[0] && nextP[0].date;
  const strip = live.concat(nextP.filter(m => m.date === nd));
  const lastFin = ms.filter(m => m.status === 'fin').slice(-4);
  const show = strip.length ? strip : lastFin;
  const cut = Math.min(Number(c.playoffTeams) >= 8 ? 8 : 4, S.teams.length);
  const top = Object.entries(D.ps).filter(([, r]) => r.gol).sort((a, b) => b[1].gol - a[1].gol).slice(0, 8);
  const susp = D.sx.filter(s => s.active);
  const po = ms.filter(m => m.phase !== 'R');
  return `${infoCard()}
  <h2>${strip.length ? (live.length ? 'Jugándose ahora' : 'Próxima jornada') : 'Últimos resultados'}</h2>
  ${show.length ? `<div class="strip">${show.map(scoreCard).join('')}</div>` : '<p class="mute">Aún no hay partidos programados.</p>'}
  ${po.length ? `<h2>Liguilla</h2>${bracket(po)}` : ''}
  <h2>Tabla general</h2>
  ${S.teams.length ? `<table class="tbl"><thead><tr><th>#</th><th>Equipo</th><th>PJ</th><th>G</th><th>E</th><th>P</th><th>DG</th><th>Pts</th><th class="hide-s">Últimos</th></tr></thead><tbody>
  ${D.st.map((r, i) => `<tr class="${i === cut - 1 && i < D.st.length - 1 ? 'cut' : ''} ${S.favs.includes(r.id) ? 'fav' : ''}"><td>${i + 1}</td><td><div class="tn">${crest(r.id)}<span>${esc(r.name)}</span></div></td><td>${r.pj}</td><td>${r.g}</td><td>${r.e}</td><td>${r.p}</td><td>${r.dg > 0 ? '+' : ''}${r.dg}</td><td class="pts">${r.pts}</td><td class="hide-s"><div class="form">${r.form.map(f => `<i class="${f}">${f}</i>`).join('')}</div></td></tr>`).join('')}
  </tbody></table><div class="legend"><i></i> Los primeros ${cut} pasan a la liguilla · Desempate: diferencia de goles, goles a favor</div>` : '<p class="mute">Todavía no hay equipos inscritos.</p>'}
  <div class="two cs" style="margin-top:8px">
    <div><h2>Goleadores</h2>${top.length ? `<div class="list">${top.map(([pid, r], i) => `<div class="row card" style="padding:10px 12px"><b style="font:700 18px 'Barlow Condensed';width:18px">${i + 1}</b>${crest(r.team)}<div class="sp"><div style="font-weight:600">${esc(pname(r.team, pid))}</div><div class="small mute">${esc(tname(r.team))}</div></div><b style="font:700 24px 'Barlow Condensed'">${r.gol}</b></div>`).join('')}</div>` : '<p class="mute">Sin goles registrados.</p>'}</div>
    <div><h2>Suspendidos</h2>${susp.length ? `<div class="list">${susp.map(s => `<div class="row card" style="padding:10px 12px"><span class="ic ${/amarillas/.test(s.reason) ? 'am' : 'roja'}"></span><div class="sp"><div style="font-weight:600">${esc(pname(s.team, s.player))}</div><div class="small mute">${esc(tname(s.team))} · ${esc(s.reason)}</div></div><span class="pill no">${s.games} ${s.games > 1 ? 'partidos' : 'partido'}</span></div>`).join('')}</div>` : '<p class="mute">Nadie suspendido por ahora.</p>'}</div>
  </div>
  ${awardsBlock(D)}
  ${cfg().reglamento ? `<details class="more card"><summary>Reglamento de la liga</summary><div class="regl">${esc(cfg().reglamento)}</div></details>` : ''}`;
}
function awardsBlock(D) {
  const aw = D.aw; if (!aw.scorers.length && !aw.defense) return '';
  const card = (label, who, detail, id) => `<div class="award">${id ? crest(id) : ''}<div><div class="small mute">${label}</div><b>${esc(who)}</b><div class="small mute">${esc(detail)}</div></div></div>`;
  return `<h2>Premios del torneo</h2><div class="awards">
  ${aw.scorers.length ? card('Campeón de goleo', aw.scorers.map(s => pname(s.team, s.player)).join(', '), `${aw.scorers[0].gol} goles · ${aw.scorers.map(s => tname(s.team)).join(', ')}`, aw.scorers[0].team) : ''}
  ${aw.defense ? card('Defensa menos goleada', tname(aw.defense.team), `${aw.defense.gc} goles en contra en ${aw.defense.pj} partidos`, aw.defense.team) : ''}
  ${aw.fair ? card('Juego limpio', tname(aw.fair.team), `${aw.fair.pts} ${aw.fair.pts === 1 ? 'punto' : 'puntos'} de tarjetas (amarilla 1, roja 3)`, aw.fair.team) : ''}
  </div><p class="small mute">Se calculan solos con los partidos finalizados. Al terminar el torneo, son los ganadores.</p>`;
}

function bracket(po) {
  const nx = C.nextPhase(S.matches, cfg());
  const cols = ['QF', 'SF', 'F'].filter(p => po.some(m => m.phase === p));
  const champ = nx.done && nx.champion ? `<div class="champ">Campeón: ${esc(tname(nx.champion))}</div>` : '';
  return champ + `<div class="bracket">${cols.map(p => `<div class="col"><h3>${PH[p]}</h3>${po.filter(m => m.phase === p).sort(C.byWhen).map(m => { const [h, a] = C.score(m), w = C.winner(m), on = m.status !== 'prog'; return `<button class="bm" data-act="match" data-id="${esc(m.id)}"><div class="${w === m.home ? 'w' : ''}">${crest(m.home)}<span>${esc(m.hseed ? m.hseed + '. ' : '')}${esc(tname(m.home))}</span><b>${on ? h : ''}${m.pen === 'h' ? ' (p)' : ''}</b></div><div class="${w === m.away ? 'w' : ''}">${crest(m.away)}<span>${esc(m.aseed ? m.aseed + '. ' : '')}${esc(tname(m.away))}</span><b>${on ? a : ''}${m.pen === 'a' ? ' (p)' : ''}</b></div><div class="small mute" style="font-weight:500">${m.status === 'vivo' ? '<span class="pill live">En vivo</span>' : esc(fmtD(m.date) + ' · ' + m.time)}</div></button>`; }).join('')}</div>`).join('')}</div>`;
}

function mrow(m) {
  const [h, a] = C.score(m), on = m.status !== 'prog', w = C.winner(m);
  return `<button class="mrow" data-act="match" data-id="${esc(m.id)}">
  <div class="t">${m.status === 'vivo' ? '<span class="pill live">Vivo</span>' : esc(m.time || 'Por definir')}<small>${esc(m.field)}${m.extra ? ' · extra' : ''}</small></div>
  <div><div class="tm ${w === m.home ? 'w' : ''}">${crest(m.home)}<span>${esc(tname(m.home))}</span></div><div class="tm ${w === m.away ? 'w' : ''}">${crest(m.away)}<span>${esc(tname(m.away))}</span></div></div>
  <div class="s">${on ? `<span>${h}</span><span>${a}</span>` : '<span class="small mute" style="font:500 13px Barlow">vs</span>'}</div></button>`;
}

function roundsList() {
  const r = [...new Set(S.matches.filter(m => m.phase === 'R').map(m => m.round))].sort((a, b) => a - b).map(n => ({ k: 'R' + n, l: 'J' + n }));
  if (S.matches.some(m => m.phase !== 'R')) r.push({ k: 'PO', l: 'Liguilla' });
  return r;
}
function curRound() {
  const rs = roundsList(); if (!rs.length) return null;
  if (S.round && rs.some(r => r.k === S.round)) return S.round;
  const nx = sorted().find(m => m.status !== 'fin');
  if (nx) return nx.phase === 'R' ? 'R' + nx.round : 'PO';
  return rs[rs.length - 1].k;
}
function vPartidos() {
  const rs = roundsList(), cur = curRound(), st = openMode() ? ostate() : null;
  const rolNote = st && st.next ? `<p class="small mute" style="margin:12px 0 0">El rol de la jornada ${st.next} se publica el ${esc(fmtD(st.pubDate))} y se juega el ${esc(fmtD(st.playDate))}.</p>` : '';
  if (!rs.length && st) return `<h2>Partidos</h2><div class="empty">El rol se publica cada semana.${rolNote}</div>`;
  if (!rs.length) return `<h2>Partidos</h2><div class="empty">Aún no hay calendario.${S.admin ? '<br><br><button class="btn pri" data-act="go" data-v="admin" data-t="calendario">Generar calendario</button>' : ''}</div>`;
  const ms = sorted().filter(m => cur === 'PO' ? m.phase !== 'R' : m.phase === 'R' && 'R' + m.round === cur);
  const days = [...new Set(ms.map(m => m.date))];
  const rid = cur === 'PO' ? null : Number(cur.slice(1));
  const all = rid ? S.teams.map(t => t.id) : [];
  const rest = rid ? all.filter(id => !ms.some(m => m.home === id || m.away === id)) : [];
  return `<h2>Partidos</h2><div class="chips" role="tablist">${rs.map(r => `<button class="chip" data-act="round" data-r="${r.k}" aria-pressed="${r.k === cur}">${esc(r.l)}</button>`).join('')}</div>
  ${days.map(d => `<div class="dayh">${esc(fmtD(d))}<span class="small mute">${cur === 'PO' ? '' : 'Jornada ' + rid}</span></div><div class="list">${ms.filter(m => m.date === d).map(mrow).join('')}</div>`).join('')}
  ${S.write && CAP.dl && ms.some(m => m.status !== 'fin') ? `<button class="btn" style="margin-top:14px" data-act="printr" data-r="${cur}">Imprimir cédulas de ${cur === 'PO' ? 'la liguilla' : 'la jornada ' + rid}</button>` : ''}
  ${rest.length ? `<p class="small mute" style="margin-top:12px">Descansa: ${rest.map(id => esc(tname(id))).join(', ')}</p>` : ''}${rolNote}`;
}

function vEquipo(D) {
  const al = alerts(D);
  const favs = S.favs.filter(team);
  const mine = myTeams();
  return `${mine.length ? mine.map(ownerPanel).join('') : ownerIntro()}<h2>Avisos</h2>
  ${al.length ? `<div class="list">${al.map(x => `<div class="alert ${x.k}" ${x.go ? `data-act="go" data-v="admin" data-t="${esc(x.go)}" role="button" tabindex="0"` : x.m ? `data-act="match" data-id="${esc(x.m)}" role="button" tabindex="0"` : ''}><span class="ai">${x.k === 'susp' || x.k === 'ind' ? '!' : x.k === 'live' ? '●' : x.k === 'risk' ? 'A' : x.k === 'recl' ? 'R' : 'J'}</span><div><b>${esc(x.title)}</b><span class="small mute">${esc(x.sub)}</span></div></div>`).join('')}</div>` : `<p class="mute">${favs.length ? 'Sin avisos: te avisaremos aquí 3 días antes de cada partido y cuando haya suspensiones.' : 'Sigue a tu equipo para recibir avisos de partidos y suspensiones.'}</p>`}
  <p class="small mute">Los avisos aparecen dentro de la app. Las notificaciones push al celular llegan en la versión pública.</p>
  <h2>Equipos que sigues</h2>
  <div class="chips" style="flex-wrap:wrap">${S.teams.slice().sort((a, b) => a.name.localeCompare(b.name)).map(t => `<button class="chip" data-act="fav" data-id="${esc(t.id)}" aria-pressed="${S.favs.includes(t.id)}">${esc(t.name)}</button>`).join('')}</div>
  ${favs.map(id => teamCard(id, D)).join('')}`;
}
function h2hBlock(id, riv) {
  const hs = C.h2h(S.matches, id, riv); if (!hs.length) return `<p class="small mute">Primera vez contra ${esc(tname(riv))} en este torneo.</p>`;
  let g = 0, e = 0, p = 0; hs.forEach(m => { const w = C.winner(m); if (!w) e++; else if (w === id) g++; else p++; });
  return `<p class="small" style="margin-bottom:6px"><b>Historial contra ${esc(tname(riv))}:</b> ${g} ${g === 1 ? 'victoria' : 'victorias'}, ${e} ${e === 1 ? 'empate' : 'empates'}, ${p} ${p === 1 ? 'derrota' : 'derrotas'}</p><div class="list">${hs.slice(-3).reverse().map(mrow).join('')}</div>`;
}
function teamCard(id, D) {
  const t = team(id), pos = D.st.findIndex(r => r.id === id), r = D.st[pos] || {};
  const ms = sorted().filter(m => m.home === id || m.away === id);
  const nx = ms.find(m => m.status !== 'fin'), past = ms.filter(m => m.status === 'fin').slice(-3).reverse();
  const nextOut = nx ? D.sx.filter(s => s.team === id && s.out.includes(nx.id)).map(s => s.player) : [];
  return `<h2 class="row" style="gap:10px">${crest(id, 'lg')}<span class="sp">${esc(t.name)}</span></h2>
  <div class="kpis"><div class="kpi"><b>${pos + 1}°</b><span>Lugar</span></div><div class="kpi"><b>${r.pts || 0}</b><span>Puntos</span></div><div class="kpi"><b>${r.g || 0}-${r.e || 0}-${r.p || 0}</b><span>G-E-P</span></div></div>
  ${nx ? `<h3 style="margin:16px 0 8px">Próximo partido</h3>${mrow(nx)}<p class="small mute">${esc(fmtD(nx.date))}</p>${h2hBlock(id, nx.home === id ? nx.away : nx.home)}` : ''}
  ${past.length ? `<h3 style="margin:16px 0 8px">Últimos resultados</h3><div class="list">${past.map(mrow).join('')}</div>` : ''}
  <h3 style="margin:16px 0 8px">Plantel</h3>
  <div class="roster"><div class="h">#</div><div class="h">Jugador</div><div class="h c">G</div><div class="h c">TA</div><div class="h c">TR</div><div class="h"></div>
  ${(t.players || []).map(p => { const s = D.ps[p.id] || {}; return `<div class="n">${esc(p.num)}</div><div>${esc(p.name)}</div><div class="c">${s.gol || ''}</div><div class="c">${s.am || ''}</div><div class="c">${s.roja || ''}</div><div>${p.late ? `<span class="pill y" title="${esc(p.late.reason)}">Alta extra</span> ` : ''}${nextOut.includes(p.id) ? '<span class="pill no">Suspendido</span>' : D.risk.some(r => r.player === p.id) ? '<span class="pill y">En riesgo</span>' : ''}</div>`; }).join('')}</div>
  ${D.risk.some(r => r.team === id) ? '<p class="small mute">En riesgo: a una amarilla de ser suspendido.</p>' : ''}`;
}

/* referee */
const minuteOf = m => m.startedAt ? Math.max(1, Math.floor((Date.now() - m.startedAt) / 60000) + 1) : 1;
function vArbitro(D) {
  const m = S.ref && mById(S.ref);
  if (m) return cedula(m, D);
  const ms = S.allMatches.slice().sort(C.byWhen), t = today();
  const live = ms.filter(x => x.status === 'vivo');
  const todays = ms.filter(x => x.status === 'prog' && x.date === t);
  const late = ms.filter(x => x.status === 'prog' && x.date < t);
  const nd = (ms.find(x => x.status === 'prog' && x.date > t) || {}).date;
  const next = todays.length ? [] : ms.filter(x => x.status === 'prog' && x.date === nd);
  const rec = ms.filter(x => x.status === 'fin').slice(-6).reverse();
  const list = arr => `<div class="list">${arr.map(refRow).join('')}</div>`;
  const now = live.concat(todays);
  return `${now.length ? `<h2>Partidos de hoy</h2><p class="mute" style="margin-top:-4px">Toca tu partido para abrir la cédula.</p>${list(now)}` : ''}
  ${next.length ? `<h2>Próximos partidos</h2><p class="mute" style="margin-top:-4px">${now.length ? '' : 'No hay partidos hoy. '}Siguiente fecha: ${esc(fmtD(nd))}.</p>${list(next)}` : ''}
  ${!now.length && !next.length ? '<h2>Cédula arbitral</h2><div class="empty">No hay partidos pendientes.</div>' : ''}
  ${late.length ? `<h2>Pendientes de días anteriores</h2>${list(late)}` : ''}
  ${rec.length ? `<details class="more"><summary>Corregir un partido terminado</summary>${list(rec)}</details>` : ''}`;
}
const refRow = m => mrow(m).replace('data-act="match"', 'data-act="pitar"').replace('<div class="t">', `<div class="t"><small style="margin:0 0 3px">${esc(fmtD(m.date).slice(0, 10))}</small>`).replace(/<\/button>$/, `<div class="rtag ${m.ref ? '' : 'none'}">${multi() ? `<b style="color:var(--ink)">${esc(divName(divOf(m)))}</b> · ` : ''}${m.ref ? 'Árbitro: ' + esc(m.ref) : 'Sin árbitro'}</div></button>`);
const paperMode = () => cfg().captura === 'papel' && CAP.img && !S.manual;
function cedula(m, D) {
  const [h, a] = C.score(m), st = m.status, ph = m.phase !== 'R', c = cfg();
  const paper = paperMode();
  const clk = st === 'vivo' ? `<span id="clk">Minuto ${minuteOf(m)}</span>` : st === 'fin' ? 'Final' : `${esc(fmtD(m.date))} · ${esc(m.time)}`;
  const can = st !== 'prog';
  const timeUp = st === 'vivo' && minuteOf(m) >= Number(c.duracion || 50);
  const side = tid => `<div><div class="row" style="margin-bottom:8px">${crest(tid)}<b class="sp" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(tname(tid))}</b></div>
    <div class="acts">${['gol', 'am', 'roja'].map(t => `<button class="act" data-act="ev" data-t="${t}" data-team="${esc(tid)}" ${can ? '' : 'disabled'}><span class="ic ${t}"></span>${EVN[t]}</button>`).join('')}</div></div>`;
  const evs = (m.events || []).filter(e => e.t !== 'falta').slice().sort((x, y) => y.min - x.min);
  const fl = tid => (m.events || []).filter(e => e.t === 'falta' && e.team === tid).length;
  const pen = ph && can && h === a && !paper ? `<div class="card" style="margin-bottom:12px"><b>Empate en liguilla: ¿quién ganó en penales?</b><div class="row" style="margin-top:8px"><button class="chip" data-act="pen" data-v="h" aria-pressed="${m.pen === 'h'}">${esc(tname(m.home))}</button><button class="chip" data-act="pen" data-v="a" aria-pressed="${m.pen === 'a'}">${esc(tname(m.away))}</button></div></div>` : '';
  const head = `<div class="row" style="margin-bottom:12px"><button class="btn ghost" data-act="unpitar">‹ Partidos</button><span class="sp"></span><span class="small mute">${m.phase === 'R' ? 'Jornada ' + esc(m.round) : PH[m.phase]} · ${esc(m.field)}</span></div>
  <div class="board"><div>${crest(m.home, 'lg')}<div class="nm">${esc(tname(m.home))}</div></div><div><div class="big">${h} - ${a}</div><div class="clk">${st === 'vivo' ? '<span class="dot"></span>' : ''}${clk}</div></div><div>${crest(m.away, 'lg')}<div class="nm">${esc(tname(m.away))}</div></div></div>
  <div class="refline">${m.ref ? `<span>Árbitro: <b>${esc(m.ref)}</b></span><button class="chip" data-act="who" data-id="${esc(m.id)}">Cambiar</button>` : `<span class="mute">Sin árbitro asignado</span><button class="chip" data-act="who" data-id="${esc(m.id)}">Elegir árbitro</button>`}<button class="chip" data-act="creds" data-id="${esc(m.id)}">Credenciales</button></div>`;
  const list = `<h2>Goles y tarjetas</h2>${evs.length ? evs.map(e => `<div class="ev"><span class="mn">${e.min ? esc(e.min) + "'" : '–'}</span><span class="ic ${esc(e.t)}"></span><div><div style="font-weight:600">${esc(e.player ? pname(e.team, e.player) : 'Jugador no registrado')}</div><div class="small mute">${EVN[e.t] || ''}${e.reason ? ' (' + esc(e.reason) + ')' : ''} · ${esc(tname(e.team))}${indTag(e)}</div></div>${paper ? '<span></span>' : `<button class="del" data-act="rmev" data-id="${esc(e.id)}" aria-label="Borrar evento">×</button>`}</div>`).join('') : '<p class="mute">Sin goles ni tarjetas todavía.</p>'}${fl(m.home) + fl(m.away) ? `<p class="small mute">Faltas: ${fl(m.home)} - ${fl(m.away)}</p>` : ''}
  <div class="card" style="margin-top:14px"><div class="row"><b class="sp">Incidencias</b><button class="chip" data-act="notes">${m.notes ? 'Editar' : 'Agregar'}</button></div>${m.notes ? `<p class="small regl" style="margin:6px 0 0">${esc(m.notes)}</p>` : '<p class="small mute" style="margin:4px 0 0">Expulsiones, protestas o cualquier hecho que la liga deba revisar.</p>'}</div>`;
  if (paper) return head + (st !== 'fin' ? outBanner(m, D) : '') + `
  <div class="steps">
    <div class="stp"><b>1</b><div><div style="font-weight:700">Imprime la cédula</div><div class="small mute">Llénala en la cancha y que firmen los capitanes.</div>${CAP.dl ? `<button class="btn" data-act="printm" data-id="${esc(m.id)}" style="margin-top:8px">Imprimir cédula</button>` : ''}</div></div>
    <div class="stp"><b>2</b><div><div style="font-weight:700">${st === 'fin' ? 'Para corregir, sube otra foto' : 'Sube la foto al terminar'}</div><div class="small mute">Revisas lo que se leyó y confirmas.</div><button class="btn pri" data-act="photo" style="margin-top:8px">Subir foto de la cédula</button></div></div>
  </div>
  ${list}
  <button class="linkbtn" data-act="manual">¿Sin foto? Capturar a mano</button>`;
  return head + `
  ${timeUp ? `<div class="timeup"><div><b>Tiempo cumplido</b><span class="small">${esc(c.duracion)} minutos de juego</span></div><button class="btn" data-act="finish">Finalizar partido</button></div>` : ''}
  <div class="row" style="margin:12px 0">
    ${st === 'prog' ? '<button class="btn pri full" data-act="start">Iniciar partido</button>' : ''}
    ${st === 'vivo' && !timeUp ? '<button class="btn pri sp" data-act="finish">Finalizar partido</button>' : ''}
    ${st === 'fin' ? '<button class="btn sp" data-act="reopen">Reabrir para corregir</button>' : ''}
  </div>
  ${pen}
  ${st !== 'fin' ? outBanner(m, D) : ''}
  ${st === 'prog' ? '<p class="small mute">Inicia el partido para registrar goles y tarjetas.</p>' : ''}
  <div class="two">${side(m.home)}${side(m.away)}</div>
  ${list}
  ${S.manual ? '<button class="linkbtn" data-act="manual">Volver a la captura con foto</button>' : ''}`;
}

/* admin */
function vAdmin(D) {
  const nOpen = S.claims.filter(c => c.status === 'abierto').length;
  const tabs = [['equipos', 'Equipos'], ['pagos', 'Pagos'], ['calendario', 'Calendario'], ['reclamos', 'Reclamos' + (nOpen ? '<span class="cnt">' + nOpen + '</span>' : '')], ['ajustes', 'Ajustes']];
  const late = sorted().filter(m => m.status !== 'fin' && m.date < today());
  return (late.length ? `<div class="banner"><b>${late.length} ${late.length === 1 ? 'partido de fecha pasada sigue' : 'partidos de fechas pasadas siguen'} sin finalizar.</b> No cuentan para la tabla ni para las suspensiones.<div class="list" style="margin-top:8px">${late.slice(0, 6).map(m => mrow(m).replace('data-act="match"', 'data-act="editmatch"')).join('')}</div></div>` : '') + guide() + `<div class="seg">${tabs.map(([k, l]) => `<button data-act="atab" data-t="${k}" aria-pressed="${S.atab === k}">${l}</button>`).join('')}</div>` + ({ equipos: aEquipos, pagos: aPagos, calendario: aCal, reclamos: aReclamos, ajustes: aAjustes })[S.atab](D);
}
function aEquipos() {
  const bal = C.balances(S.teams, S.payments, S.matches, cfg());
  const pendT = S.allTeams.filter(t => t.st === 'pend'), pendP = S.allTeams.reduce((s, t) => s + pendCount(t), 0);
  const all = S.allTeams.slice().sort((x, y) => (y.st === 'pend') - (x.st === 'pend') || pendCount(y) - pendCount(x) || x.name.localeCompare(y.name));
  return `<div class="row"><h2 class="sp" style="margin:4px 0">Inscripciones</h2><button class="btn pri" data-act="newteam">+ Inscribir equipo</button></div>
  ${pendT.length || pendP ? `<div class="banner"><b>Por validar:</b> ${pendT.length ? `${pendT.length} ${pendT.length === 1 ? 'equipo nuevo' : 'equipos nuevos'}` : ''}${pendT.length && pendP ? ' y ' : ''}${pendP ? `${pendP} ${pendP === 1 ? 'jugador' : 'jugadores'}` : ''}. Toca cada equipo para revisar.</div>` : ''}
  <p class="small mute">${S.teams.length} equipos inscritos · ${S.teams.reduce((s, t) => s + (t.players || []).filter(okP).length, 0)} jugadores aprobados · ${Number(cfg().cierreJ) ? 'registro de jugadores hasta la jornada ' + esc(cfg().cierreJ) : deadline() ? 'cierre de registro: ' + esc(fmtD(deadline())) : 'sin cierre de registro (defínelo en Ajustes › Reglas)'}</p>
  <div class="list">${all.map(t => { const b = bal.find(x => x.team === t.id) || {}, n = pendCount(t); const pill = t.st === 'pend' ? '<span class="pill y">Equipo por validar</span>' : t.st === 'rech' ? '<span class="pill no">Rechazado</span>' : n ? `<span class="pill y">${n} por validar</span>` : b.inscOk ? '<span class="pill ok">Inscrito</span>' : '<span class="pill no">Inscripción pendiente</span>'; return `<button class="mrow" style="grid-template-columns:30px minmax(0,1fr) auto" data-act="team" data-id="${esc(t.id)}">${crest(t.id)}<div><div style="font-weight:700">${esc(t.name)}</div><div class="small mute">${(t.players || []).length} jugadores · ${esc(t.delegate || 'Sin delegado')}${(t.owners || []).length ? ' · con dueño' : ''}</div></div>${pill}</button>`; }).join('') || '<div class="empty">Inscribe el primer equipo o comparte la app con los dueños para que se registren.</div>'}</div>`;
}
function aPagos() {
  const c = cfg(), bal = C.balances(S.teams, S.payments, S.matches, c);
  const paid = bal.reduce((s, b) => s + b.paid, 0), owe = bal.reduce((s, b) => s + Math.max(0, b.bal), 0), ok = bal.filter(b => b.bal <= 0).length;
  const recent = S.payments.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 20);
  return `<div class="row"><h2 class="sp" style="margin:4px 0">Pagos</h2><button class="btn pri" data-act="newpay">+ Registrar pago</button></div>
  ${S.matches.some(m => m.phase === 'R' && m.status === 'fin') ? '<button class="btn full" data-act="cobro" style="margin-top:10px">Cobrar arbitraje de una jornada</button>' : ''}
  <div class="kpis" style="margin-top:10px"><div class="kpi"><b>${money(paid)}</b><span>Cobrado</span></div><div class="kpi"><b>${money(owe)}</b><span>Por cobrar</span></div><div class="kpi"><b>${ok}/${bal.length}</b><span>Equipos al corriente</span></div></div>
  <p class="small mute">Cada equipo debe la inscripción (${money(c.fee)}) más ${money(c.refFee)} de arbitraje por partido jugado.</p>
  <h3 style="margin:16px 0 4px">Saldo por equipo</h3>
  ${bal.sort((a, b) => b.bal - a.bal).map(b => `<div class="bal">${crest(b.team)}<div><div style="font-weight:600">${esc(b.name)}</div><div class="bar"><i style="width:${Math.min(100, b.due ? b.paid / b.due * 100 : 100).toFixed(0)}%"></i></div><div class="small mute">Pagó ${money(b.paid)} de ${money(b.due)}</div></div><div class="amt">${b.bal > 0 ? `<span class="pill no">Debe ${money(b.bal)}</span>` : '<span class="pill ok">Al corriente</span>'}</div></div>`).join('')}
  <h3 style="margin:20px 0 4px">Pagos recibidos</h3>
  ${recent.map(p => `<div class="bal">${crest(p.team)}<div><div style="font-weight:600">${esc(p.concept)} · ${esc(tname(p.team))}</div><div class="small mute">${esc(fmtD(p.date))} · ${esc(p.method)}${p.note ? ' · ' + esc(p.note) : ''}</div></div><div class="row" style="gap:6px"><b class="amt">${money(p.amount)}</b><button class="del" data-act="rmpay" data-id="${esc(p.id)}" aria-label="Borrar pago">×</button></div></div>`).join('') || '<p class="mute">Sin pagos registrados.</p>'}`;
}
function aCal() {
  const c = cfg(), R = S.matches.filter(m => m.phase === 'R'), PO = S.matches.filter(m => m.phase !== 'R');
  const n = S.teams.length, rounds = n < 2 ? 0 : (n % 2 ? n : n - 1) * (Number(c.vueltas) === 2 ? 2 : 1);
  const fin = R.filter(m => m.status === 'fin').length;
  const nx = C.nextPhase(S.matches, c);
  let po = '';
  if (!PO.length) po = `<p class="small mute">Pasan los primeros ${Number(c.playoffTeams) >= 8 ? 8 : 4}. Se juega a un partido; el mejor sembrado es local.${fin < R.length ? ` Faltan ${R.length - fin} partidos de fase regular.` : ''}</p><button class="btn pri" data-act="genpo" ${R.length ? '' : 'disabled'}>Generar liguilla</button>`;
  else if (nx.matches) po = `<button class="btn pri" data-act="nextpo">Generar ${PH[nx.matches[0].phase].toLowerCase()}</button>`;
  else if (nx.pending) po = '<p class="small mute">La siguiente ronda se genera cuando terminen todos los partidos de esta ronda.</p>';
  else if (nx.done && nx.champion) po = `<div class="champ">Campeón: ${esc(tname(nx.champion))}</div>`;
  if (PO.length) po += ' <button class="btn" data-act="rmpo">Borrar liguilla</button>';
  if (openMode()) {
    const st = ostate(), wait = S.allTeams.filter(t => divOf(t) === S.div && t.st === 'pend').length;
    po = !PO.length && st.last < st.total ? `<p class="small mute">La liguilla se genera al terminar la jornada ${st.total}. Pasan los primeros ${Number(c.playoffTeams) >= 8 ? 8 : 4} por puntos.</p>` : po;
    return `<h2 style="margin-top:4px">Rol semanal abierto</h2>
    <div class="card"><p style="margin-top:0">${st.last ? `Van <b>${st.last} de ${st.total} jornadas</b> publicadas.` : `Torneo de <b>${st.total} jornadas</b>, cada ${esc(dayName(c))} desde el ${esc(fmtD(c.startDate))}.`} ${st.next ? `El rol de la jornada ${st.next} se publica solo el <b>${esc(fmtD(st.pubDate))}</b> con todos los equipos aprobados hasta ese día.` : 'Ya se publicaron todas las jornadas.'}</p>
    <p class="small mute">${n} equipos en el rol${wait ? ` · ${wait} por aprobar` : ''}. Primero se enfrentan quienes no han jugado entre sí; descansa quien lleva más partidos; con horarios libres, los que van atrás juegan un partido extra.</p>
    ${st.next ? `<button class="btn pri" data-act="pubnow" ${n < 2 ? 'disabled' : ''}>Publicar el rol de la jornada ${st.next} ahora</button>` : ''}</div>
    <h2>Liguilla</h2>${po}
    ${S.matches.length ? `<h2>Jornadas publicadas</h2>${roundsList().map(r => { const ms = sorted().filter(m => r.k === 'PO' ? m.phase !== 'R' : m.phase === 'R' && 'R' + m.round === r.k); return `<div class="dayh">${r.k === 'PO' ? 'Liguilla' : 'Jornada ' + r.k.slice(1)}<span class="small mute sp">${esc(fmtD(ms[0].date))}</span></div><div class="list">${ms.map(m => mrow(m).replace('data-act="match"', 'data-act="editmatch"')).join('')}</div>`; }).join('')}` : ''}`;
  }
  return `<h2 style="margin-top:4px">Fase regular</h2>
  ${R.length ? `<p class="mute">${new Set(R.map(m => m.round)).size} jornadas · ${R.length} partidos · ${fin} jugados. Toca un partido para cambiar fecha, hora, cancha o árbitro.</p>
   <div class="row"><button class="btn" data-act="addmatch">+ Agregar partido</button><button class="btn" data-act="regen" ${fin ? 'disabled' : ''}>Regenerar calendario</button></div>${fin ? '<p class="small mute">Ya hay partidos jugados; para cambios usa la edición de cada partido.</p>' : ''}`
   : `<div class="card"><p style="margin-top:0">Revisa que ya estén inscritos todos los equipos: los que lleguen después se agregan a mano. Con ${n} equipos se arman <b>${rounds} jornadas</b> todos contra todos${Number(c.vueltas) === 2 ? ' (ida y vuelta)' : ''}, una por semana desde el <b>${esc(fmtD(c.startDate))}</b>, en ${c.fields.length} ${c.fields.length === 1 ? 'cancha' : 'canchas'} con horarios ${esc(c.slots.join(', '))}.${n % 2 ? ' Al ser impares, un equipo descansa cada jornada.' : ''}</p><button class="btn pri" data-act="gencal" ${n < 2 ? 'disabled' : ''}>Generar calendario</button> <button class="btn" data-act="atab" data-t="ajustes">Cambiar reglas</button></div>`}
  <h2>Liguilla</h2>${po}
  ${S.matches.length ? `<h2>Todos los partidos</h2>${roundsList().map(r => { const ms = sorted().filter(m => r.k === 'PO' ? m.phase !== 'R' : m.phase === 'R' && 'R' + m.round === r.k); return `<div class="dayh">${r.k === 'PO' ? 'Liguilla' : 'Jornada ' + r.k.slice(1)}<span class="small mute sp">${esc(fmtD(ms[0].date))}</span>${CAP.dl && ms.some(m => m.status !== 'fin') ? `<button class="chip" data-act="printr" data-r="${r.k}">Imprimir cédulas</button>` : ''}</div><div class="list">${ms.map(m => mrow(m).replace('data-act="match"', 'data-act="editmatch"')).join('')}</div>`; }).join('')}` : ''}`;
}
function aAjustes() {
  const c = cfg(), L = divList(), cnt = id => [S.allTeams.filter(t => divOf(t) === id).length, S.allMatches.filter(m => divOf(m) === id).length];
  return `<h2 style="margin-top:4px">Datos de la liga</h2>
  <form class="fg card" data-form="lg">
    <label class="f">Nombre de la liga<input id="c-name" name="name" required value="${esc(c.name)}"></label>
    <label class="f">Torneo<input id="c-season" name="season" value="${esc(c.season)}"></label>
    <div class="two"><label class="f">Días para levantar reclamos<input id="c-plazo" name="plazoReclamo" type="number" min="1" max="15" value="${esc(c.plazoReclamo || 2)}"></label><label class="f">Inscripción de equipos<select id="c-insc" name="inscAbiertas"><option value="1" ${c.inscAbiertas !== false ? 'selected' : ''}>Abierta</option><option value="0" ${c.inscAbiertas === false ? 'selected' : ''}>Cerrada</option></select></label></div>
    <p class="small mute" style="margin:0">Lo siguiente aparece en la ficha pública de la liga; lo que dejes vacío no se muestra.</p>
    <label class="f">Dirección de las canchas<input id="c-addr" name="address" maxlength="160" value="${esc(c.address || '')}" placeholder="Calle, número, colonia, alcaldía"></label>
    <label class="f">WhatsApp de la liga<input id="c-wa" name="whatsapp" type="tel" maxlength="20" value="${esc(c.whatsapp || '')}" placeholder="10 dígitos"></label>
    <label class="f">Premios<textarea id="c-prem" name="premios" rows="3" maxlength="600" placeholder="Ej. Campeón $10,000 y trofeo · Subcampeón $5,000 · Campeón de goleo $1,000">${esc(c.premios || '')}</textarea></label>
    <label class="f">Cómo pagar la inscripción<textarea id="c-pago" name="pagoInfo" rows="2" maxlength="300" placeholder="Ej. Transferencia a nombre de… o en efectivo con el administrador">${esc(c.pagoInfo || '')}</textarea></label>
    <label class="f">Forma de captura<select id="c-cap" name="captura"><option value="digital" ${c.captura !== 'papel' ? 'selected' : ''}>Cédula digital en el celular</option><option value="papel" ${c.captura === 'papel' ? 'selected' : ''}>Cédula en papel con foto</option></select></label>
    <label class="f">Reglamento (lo ven todos en la Tabla)<textarea id="c-regl" name="reglamento" rows="5" maxlength="6000" placeholder="Ej. Los partidos inician con 5 minutos de tolerancia...">${esc(c.reglamento || '')}</textarea></label>
    <button class="btn pri">Guardar datos de la liga</button>
  </form>
  <h2>Divisiones</h2>
  <p class="mute" style="margin-top:-4px">Cada división tiene sus equipos, calendario, tabla, liguilla, campeón y reglas. Ej. Varonil A, Varonil B, Femenil, Mixta.</p>
  ${S.cfg ? L.map(d => { const [nt, nm] = cnt(d.id); return `<div class="bal" style="grid-template-columns:minmax(0,1fr) auto"><div><div style="font-weight:600">${esc(d.name)}${d.id === S.div && multi() ? ' <span class="small" style="color:var(--acc);font-weight:600">· la que estás viendo</span>' : ''}</div><div class="small mute">${nt} ${nt === 1 ? 'equipo' : 'equipos'} · ${nm} ${nm === 1 ? 'partido' : 'partidos'}</div></div><button class="btn" data-act="divedit" data-id="${esc(d.id)}">Editar</button></div>`; }).join('') : ''}
  ${S.cfg ? `<form class="fg card" data-form="divadd" style="margin-top:10px">${multi() ? '' : `<label class="f">Nombre de la división actual<input id="dv-cur" name="cur" maxlength="40" placeholder="Ej. Varonil" value="${esc(L[0].name === 'General' ? '' : L[0].name)}"></label>`}<label class="f">Nueva división<input id="dv-new" name="name" maxlength="40" required placeholder="Ej. Femenil"></label><p class="small mute" style="margin:0">Empieza con las mismas reglas de ${esc(divName(S.div))}; después las ajustas.</p><button class="btn">+ Agregar división</button></form>` : ''}
  <h2>Reglas ${multi() ? 'de ' + esc(divName(S.div)) : 'del torneo'}</h2>
  ${multi() ? `<p class="mute" style="margin-top:-4px">Solo aplican a ${esc(divName(S.div))}. Para editar otra división, cámbiala arriba. Al generar calendarios, la app no usa una cancha y horario ya ocupados por otra división.</p>` : ''}
  <form class="fg card" data-form="cfg">
    <label class="f">Modo de juego<select id="c-modo" name="modo"><option value="abierto" ${c.modo === 'abierto' ? 'selected' : ''}>Rol semanal abierto: los equipos entran en cualquier jornada</option><option value="fijo" ${c.modo !== 'abierto' ? 'selected' : ''}>Calendario fijo: todos contra todos desde el inicio</option></select></label>
    <div class="two"><label class="f">Jornadas del torneo (rol abierto)<input id="c-jor" name="jornadas" type="number" min="2" max="60" value="${esc(c.jornadas)}"></label><label class="f">Publicar el rol (días antes)<input id="c-pub" name="publica" type="number" min="0" max="6" value="${esc(c.publica)}"></label></div>
    <div class="two"><label class="f">Cierre de registro de jugadores (jornada)<input id="c-cj" name="cierreJ" type="number" min="0" max="60" value="${esc(c.cierreJ || '')}" placeholder="Sin cierre"></label><label class="f">Tope de jugadores por equipo<input id="c-mx" name="maxJug" type="number" min="7" max="40" value="${esc(c.maxJug)}"></label></div>
    <div class="two"><label class="f">Asistencias mínimas para la liguilla<input id="c-ml" name="minLiguilla" type="number" min="0" max="20" value="${esc(c.minLiguilla)}"></label><label class="f">Plantel mínimo para jugar<input id="c-mj" name="minJug" type="number" min="5" max="15" value="${esc(c.minJug)}"></label></div>
    <label class="f">Prórrogas de registro por equipo<input id="c-mp" name="maxProrroga" type="number" min="0" max="5" value="${esc(c.maxProrroga)}"></label>
    <p class="small mute" style="margin:-6px 0 0">Un equipo que llega después del cierre juega sus 2 primeros partidos en periodo de gracia y puede registrar jugadores hasta antes del tercero; la liga puede darle prórroga. Para la liguilla, cada jugador necesita haberse presentado al mínimo de partidos (o a la mitad de los de su equipo, lo que sea menor), aunque no haya jugado; cuenta la lista que pasa el árbitro en Credenciales.</p>
    <div class="two"><label class="f">Primera jornada<input id="c-start" name="startDate" type="date" required value="${esc(c.startDate)}"></label><label class="f">Vueltas<select id="c-vueltas" name="vueltas"><option value="1" ${Number(c.vueltas) !== 2 ? 'selected' : ''}>Una vuelta</option><option value="2" ${Number(c.vueltas) === 2 ? 'selected' : ''}>Ida y vuelta</option></select></label></div>
    <label class="f">Canchas (separadas por coma)<input id="c-fields" name="fields" value="${esc(c.fields.join(', '))}"></label>
    <label class="f">Horarios (separados por coma)<input id="c-slots" name="slots" value="${esc(c.slots.join(', '))}"></label>
    <div class="two"><label class="f">Inscripción por equipo ($)<input id="c-fee" name="fee" type="number" min="0" value="${esc(c.fee)}"></label><label class="f">Arbitraje por partido ($)<input id="c-ref" name="refFee" type="number" min="0" value="${esc(c.refFee)}"></label></div>
    <div class="two"><label class="f">Amarillas para suspensión<input id="c-yl" name="yellowLimit" type="number" min="1" value="${esc(c.yellowLimit)}"></label><label class="f">Partidos por roja<input id="c-rg" name="redGames" type="number" min="1" value="${esc(c.redGames)}"></label></div>
    <div class="two"><label class="f">Duración del partido (min)<input id="c-dur" name="duracion" type="number" min="10" max="120" value="${esc(c.duracion)}"></label><label class="f">Equipos en liguilla<select id="c-po" name="playoffTeams"><option value="4" ${Number(c.playoffTeams) !== 8 ? 'selected' : ''}>4 (semifinal y final)</option><option value="8" ${Number(c.playoffTeams) === 8 ? 'selected' : ''}>8 (cuartos, semi y final)</option></select></label></div>
    <button class="btn pri">Guardar reglas${multi() ? ' de ' + esc(divName(S.div)) : ''}</button>
  </form>
  ${CAP.dl ? `<h2>Exportar a Excel</h2><p class="mute" style="margin-top:-4px">Descarga un archivo CSV que se abre en Excel o Google Sheets.</p><div class="row"><button class="btn" data-act="csv" data-k="tabla">Tabla</button><button class="btn" data-act="csv" data-k="goles">Goleadores</button><button class="btn" data-act="csv" data-k="pagos">Pagos</button><button class="btn" data-act="csv" data-k="jugadores">Jugadores</button></div>` : ''}
  <h2>Árbitros</h2>
  <p class="mute" style="margin-top:-4px">Los árbitros eligen su nombre al pitar. Si escriben uno nuevo, se agrega aquí solo.</p>
  ${refNames().length ? refNames().map(n => { const r = S.refs.find(x => x.name === n), cnt = S.matches.filter(m => m.status === 'fin' && m.ref === n).length; return `<div class="bal" style="grid-template-columns:minmax(0,1fr) auto auto"><div><div style="font-weight:600">${esc(n)}</div><div class="small mute">${cnt} ${cnt === 1 ? 'partido pitado' : 'partidos pitados'}${r && r.ext ? ' · agregado en cancha' : ''}</div></div><span></span><button class="del" data-act="rmref" data-id="${esc(r.id)}" aria-label="Quitar árbitro">×</button></div>`; }).join('') : '<p class="mute">Aún no hay árbitros registrados.</p>'}
  <form class="row" data-form="refadd" style="align-items:end;margin-top:10px"><label class="f sp">Nuevo árbitro<input id="r-add" name="name" maxlength="40" placeholder="Nombre y apellido" required></label><button class="btn pri">Agregar</button></form>
  <p class="small mute">Puntos: 3 por victoria, 1 por empate. Las suspensiones se calculan solas con las tarjetas de la cédula. La forma de captura define qué ve el árbitro: un solo camino.</p>`;
}

/* guía "Siguiente paso" del administrador */
function guide() {
  const c = cfg(), dn = multi() ? ' · ' + esc(divName(S.div)) : '';
  const divT = S.allTeams.filter(t => divOf(t) === S.div);
  const pT = divT.filter(t => t.st === 'pend').length, pP = divT.reduce((s, t) => s + pendCount(t), 0), pend = pT + pP;
  const pendTxt = [pT && `${pT} ${pT === 1 ? 'equipo' : 'equipos'}`, pP && `${pP} ${pP === 1 ? 'jugador' : 'jugadores'}`].filter(Boolean).join(' y ') + ' por validar';
  const R = S.matches.filter(m => m.phase === 'R'), PO = S.matches.filter(m => m.phase !== 'R');
  const btn = (l, act, t) => `<button class="btn pri" data-act="${act}"${t ? ` data-t="${t}"` : ''}>${l}</button>`;
  const steps = [
    { done: !!(Number(c.cierreJ) || deadline()), t: 'Elige la jornada de cierre de registro de jugadores', h: 'En Ajustes › Reglas revisa también el modo de juego, canchas, horarios, cuotas y tarjetas de esta división.', b: btn('Ir a Ajustes', 'atab', 'ajustes') },
    ...(typeof guideExtra === 'function' ? guideExtra() : []),
    { done: divT.length >= 2, t: 'Inscribe a los equipos', h: 'Al inscribir cada equipo, copia su código y mándaselo al dueño por WhatsApp para que suba a sus jugadores.', b: btn('+ Inscribir equipo', 'newteam') },
    { done: S.teams.length >= 2 && !pend, t: 'Valida equipos y jugadores', h: pend ? `Hay ${pendTxt}. Revisa foto y número de cada jugador.` : 'Cuando los dueños suban jugadores, aparecerán aquí por validar.', b: btn('Revisar', 'atab', 'equipos') },
    openMode() ? { done: R.length > 0, t: 'Publica el primer rol', h: `La app lo publica sola el ${esc(fmtD(ostate().pubDate || c.startDate))} con los equipos aprobados. Si ya están todos, puedes publicarlo antes.`, b: btn('Ir a Calendario', 'atab', 'calendario') }
      : { done: R.length > 0, t: 'Genera el calendario', h: 'Hazlo después del cierre de registro: todas las jornadas con fecha, hora y cancha.', b: btn('Ir a Calendario', 'atab', 'calendario') }
  ];
  if (steps.some(s => !s.done) && !R.length) {
    const ok = steps.filter(s => s.done).length, next = steps.findIndex(s => !s.done);
    return `<div class="card guide"><div class="row"><b class="sp">Arranque del torneo${dn}</b><span class="small mute">${ok} de ${steps.length} listos</span></div><div class="bar"><i style="width:${(ok / steps.length * 100).toFixed(0)}%"></i></div>
    <ol class="gsteps">${steps.map((s, i) => `<li class="${s.done ? 'done' : i === next ? 'now' : ''}"><span class="gk">${s.done ? '✓' : i + 1}</span><div><div>${s.t}</div>${i === next ? `<p class="small mute">${s.h}</p>${s.b}` : ''}</div></li>`).join('')}</ol></div>`;
  }
  /* torneo en marcha: solo lo que falta esta semana */
  const t0 = today(), d7 = new Date(); d7.setDate(d7.getDate() + 7);
  const wk = d7.getFullYear() + '-' + pad(d7.getMonth() + 1) + '-' + pad(d7.getDate());
  const noRef = S.matches.filter(m => m.status !== 'fin' && m.date >= t0 && m.date <= wk && !m.ref).length;
  const claims = S.claims.filter(x => x.status === 'abierto').length;
  const debt = S.matches.some(m => m.status === 'fin') ? C.balances(S.teams, S.payments, S.matches, c).filter(b => b.bal > 0).length : 0;
  const nx = PO.length ? C.nextPhase(S.matches, c) : null;
  const items = [
    claims && [`${claims} ${claims === 1 ? 'reclamo por resolver' : 'reclamos por resolver'}`, btn('Resolver', 'atab', 'reclamos')],
    pend && [pendTxt, btn('Revisar', 'atab', 'equipos')],
    noRef && [`${noRef} ${noRef === 1 ? 'partido' : 'partidos'} de esta semana sin árbitro`, btn('Asignar', 'atab', 'calendario')],
    debt && [`${debt} ${debt === 1 ? 'equipo debe' : 'equipos deben'} inscripción o arbitraje`, btn('Ver pagos', 'atab', 'pagos')],
    ...S.teams.filter(t => rosterClosed(t) && okCount(t) < minJug(t) && (t.prorrogas || 0) < (Number(c.maxProrroga) || 0)).map(t => [`${esc(t.name)} jugó ${lateTeam(t).mine.length} partidos con ${okCount(t)} ${okCount(t) === 1 ? 'jugador aprobado' : 'jugadores aprobados'}: ¿darle prórroga?`, `<button class="btn" data-act="prorroga" data-id="${esc(t.id)}">Dar prórroga</button>`]),
    R.length && !PO.length && R.every(m => m.status === 'fin') && (!openMode() || ostate().last >= ostate().total) && ['Terminó la fase regular: genera la liguilla', btn('Ir a Calendario', 'atab', 'calendario')],
    nx && nx.matches && [`Lista la siguiente ronda: ${PH[nx.matches[0].phase].toLowerCase()}`, btn('Generar', 'atab', 'calendario')],
    nx && nx.done && nx.champion && [`Campeón: ${esc(tname(nx.champion))}. Exporta tus archivos del torneo`, btn('Exportar', 'atab', 'ajustes')]
  ].filter(Boolean);
  return items.length ? `<div class="card guide"><b>Pendientes${dn}</b><div class="gitems">${items.map(([t, b]) => `<div class="row"><span class="sp">${t}</span>${b.replace('btn pri', 'btn')}</div>`).join('')}</div></div>` : '';
}

function vSetup() {
  if (!S.admin) return '<div class="empty"><h2>La liga aún no está lista</h2>El administrador todavía no ha configurado el torneo.</div>';
  S.atab = 'ajustes';
  return `<div class="card" style="margin-bottom:12px"><h2 style="margin-top:0">Crea tu liga</h2><p class="mute" style="margin:0">Define las reglas, inscribe equipos y genera el calendario. Después invita a tus árbitros como editores para que llenen la cédula desde su celular.</p></div>` + aAjustes();
}

/* ---------- sheets ---------- */
const SH = {
  match(id) {
    const m = mById(id); if (!m) return '<p>Partido no encontrado.</p>';
    const [h, a] = C.score(m), evs = (m.events || []).filter(e => e.t !== 'falta').slice().sort((x, y) => x.min - y.min);
    const f = tid => (m.events || []).filter(e => e.t === 'falta' && e.team === tid).length;
    return `<h2>${m.phase === 'R' ? 'Jornada ' + esc(m.round) : PH[m.phase]}</h2>
    <div class="board"><div>${crest(m.home, 'lg')}<div class="nm">${esc(tname(m.home))}</div></div><div><div class="big">${m.status === 'prog' ? 'vs' : h + ' - ' + a}</div><div class="clk">${m.status === 'vivo' ? '<span class="dot"></span>Minuto ' + minuteOf(m) : m.status === 'fin' ? 'Final' + (m.pen ? ' · penales: ' + esc(tname(m.pen === 'h' ? m.home : m.away)) : '') : 'Programado'}</div></div><div>${crest(m.away, 'lg')}<div class="nm">${esc(tname(m.away))}</div></div></div>
    <p class="mute">${esc(fmtD(m.date))} · ${esc(m.time)} · ${esc(m.field)}${m.ref ? ' · Árbitro: ' + esc(m.ref) : ''}${m.status !== 'prog' ? ` · Faltas ${f(m.home)}-${f(m.away)}` : ''}</p>
    ${evs.map(e => `<div class="ev"><span class="mn">${e.min ? esc(e.min) + "'" : '–'}</span><span class="ic ${esc(e.t)}"></span><div><div style="font-weight:600">${esc(e.player ? pname(e.team, e.player) : 'Jugador no registrado')}</div><div class="small mute">${EVN[e.t]}${e.reason ? ' (' + esc(e.reason) + ')' : ''} · ${esc(tname(e.team))}${indTag(e)}</div></div><span></span></div>`).join('') || (m.status === 'prog' ? '' : '<p class="mute">Sin goles ni tarjetas.</p>')}
    ${adjBlock(m)}${m.notes ? `<div class="card" style="margin-top:10px"><b>Incidencias del árbitro</b><p class="small regl" style="margin:4px 0 0">${esc(m.notes)}</p></div>` : ''}
    <div class="row" style="margin-top:14px">${m.status === 'fin' && CAP.dl ? `<button class="btn pri" data-act="share" data-id="${esc(m.id)}">Compartir resultado</button>` : ''}${S.write ? `<button class="btn ${m.status === 'fin' && CAP.dl ? '' : 'pri'}" data-act="pitar" data-id="${esc(m.id)}">Abrir cédula</button>` : ''}${S.admin ? `<button class="btn" data-act="editmatch" data-id="${esc(m.id)}">Editar partido</button>` : ''}${S.write && CAP.dl && m.status !== 'fin' ? `<button class="btn" data-act="printm" data-id="${esc(m.id)}">Imprimir cédula</button>` : ''}</div>${claimBlock(m)}${m.source === 'foto' ? `<p class="small mute">Capturado desde la cédula en papel${m.review && m.review.at ? ' y confirmado el ' + esc(fmtD(new Date(m.review.at - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10))) + ' a las ' + esc(new Date(m.review.at).toTimeString().slice(0, 5)) : ''}.</p>${m.review && /^[\w-]+$/.test(m.review.photo || '') ? `<img class="shot" src="/_blob/${esc(m.review.photo)}" alt="Cédula original" data-act="zoomph">` : ''}` : ''}`;
  },
  pick({ t, team: tid }) {
    const m = mById(S.ref); if (!m) return '';
    const D = derive();
    return `<h2>${EVN[t]} · ${esc(tname(tid))}</h2>
    <div class="row" style="align-items:end;margin-bottom:12px"><label class="f" style="width:110px">Minuto<input id="ev-min" type="number" min="1" max="130" inputmode="numeric" value="${minuteOf(m)}"></label>${t === 'roja' ? `<label class="f sp">Motivo de la roja<select id="ev-reason">${RED.map(r => `<option>${r}</option>`).join('')}</select></label>` : ''}</div>
    <div class="plist">${players(tid).slice().sort((x, y) => (!!indOf(D, m, x)) - (!!indOf(D, m, y)) || x.num - y.num).map(p => { const ind = indOf(D, m, p); return `<button class="pbtn ${ind ? 'bad' : ''}" data-act="addev" data-t="${t}" data-team="${esc(tid)}" data-p="${esc(p.id)}"><b>${esc(p.num)}</b><span>${esc(p.name)}${ind ? `<small>${IND[ind]}</small>` : ''}</span></button>`; }).join('')}
    <button class="pbtn" data-act="addev" data-t="${t}" data-team="${esc(tid)}" data-p=""><b>?</b><span>Jugador no registrado</span></button></div>`;
  },
  team(id) {
    const t = id ? team(id) : null, ps = t ? (t.players || []).slice().sort((a, b) => a.num - b.num) : [];
    const pend = ps.filter(p => p.st === 'pend'), rest = ps.filter(p => p.st !== 'pend');
    const late = t ? rosterClosed(t) : false;
    return `<h2>${t ? esc(t.name) : 'Inscribir equipo'}</h2>
    ${t && t.st === 'pend' ? `<div class="banner"><b>Equipo registrado por su dueño${multi() ? ' en ' + esc(divName(divOf(t))) : ''}.</b> ${openMode(divOf(t)) ? `Al confirmar su pago entra al rol de la jornada ${ostate(divOf(t)).next || '—'}.` : 'Revisa el nombre y los datos.'}<div class="row" style="margin-top:8px"><button class="btn pri" data-act="payok" data-id="${esc(id)}">Confirmar pago y aprobar</button><button class="btn" data-act="okteam" data-id="${esc(id)}">Aprobar sin pago</button><button class="btn" data-act="rejp" data-team="${esc(id)}" data-p="">Rechazar</button></div></div>` : ''}
    ${t && t.st === 'rech' ? `<div class="banner">Equipo rechazado: ${esc(t.note || '')}<div class="row" style="margin-top:8px"><button class="btn" data-act="okteam" data-id="${esc(id)}">Aprobar de todos modos</button></div></div>` : ''}
    <form class="fg" data-form="team" data-id="${esc(id || '')}">
      <label class="f">Nombre del equipo<input id="t-name" name="name" required maxlength="40" value="${esc(t ? t.name : '')}"></label>
      <div class="two"><label class="f">Delegado<input id="t-del" name="delegate" maxlength="40" value="${esc(t ? t.delegate : '')}"></label><label class="f">Teléfono<input id="t-phone" name="phone" type="tel" maxlength="20" value="${esc(t ? t.phone : '')}"></label></div>
      <label class="f" style="max-width:160px">Color<input id="t-color" name="color" type="color" value="${esc(okColor(t && t.color))}"></label>
      <button class="btn pri">${t ? 'Guardar cambios' : 'Inscribir'}</button>
    </form>
    ${t ? `<div class="card" style="margin-top:14px"><b>Código para el dueño del equipo</b><p class="small mute" style="margin:2px 0 8px">Con este código el dueño vincula su cuenta y sube a sus jugadores. Compártelo solo con él.</p>${t.code ? `<div class="row"><span class="code">${esc(t.code)}</span><button class="chip" data-act="copycode" data-code="${esc(t.code)}">Copiar</button><button class="chip" data-act="gencode" data-id="${esc(id)}">Cambiar código</button></div>` : `<button class="btn" data-act="gencode" data-id="${esc(id)}">Generar código</button>`}</div>
    ${pend.length ? `<div class="row" style="margin:18px 0 8px"><h3 class="sp">Por validar (${pend.length})</h3><button class="btn pri" data-act="okall" data-team="${esc(id)}">Aprobar todos</button></div>
    <div class="list">${pend.map(p => { const dup = dupOf(t, p); return `<div class="prow">${avatar(p, 'lg')}<div><div style="font-weight:600"><b class="num">${esc(p.num)}</b> ${esc(p.name)}</div>${photoSrc(p) ? '' : '<div class="small" style="color:var(--red)">Sin foto</div>'}${dup ? `<div class="small" style="color:var(--red)">Posible duplicado: también está en ${esc(dup.name)}</div>` : ''}${(t.dobs || {})[p.id] ? `<div class="small mute">Nació el ${esc(fmtD(t.dobs[p.id]))} ${esc(t.dobs[p.id].slice(0, 4))}</div>` : ''}</div><div class="row" style="gap:6px"><button class="chip" data-act="okp" data-team="${esc(id)}" data-p="${esc(p.id)}">Aprobar</button><button class="chip" data-act="rejp" data-team="${esc(id)}" data-p="${esc(p.id)}">Rechazar</button></div></div>`; }).join('')}</div>` : ''}
    <div class="row" style="margin:18px 0 8px"><h3 class="sp">Plantel (${rest.filter(okP).length} aprobados)</h3><button class="btn" data-act="oplayer" data-team="${esc(id)}">+ Agregar</button></div>
    ${late ? `<p class="small mute" style="margin-top:-4px">El registro de este equipo ya cerró: cada alta extraordinaria pide un motivo y queda a la vista (${lateUsed(t)} de 2 usadas).${(t.prorrogas || 0) < (Number(cfg(divOf(t)).maxProrroga) || 0) ? ` <button class="chip" data-act="prorroga" data-id="${esc(id)}">Dar prórroga (${t.prorrogas || 0} de ${cfg(divOf(t)).maxProrroga})</button>` : ''}</p>` : ''}
    <div class="list">${rest.map(p => `<div class="prow">${avatar(p)}<div><div style="font-weight:600"><b class="num">${esc(p.num)}</b> ${esc(p.name)}</div>${p.st === 'rech' ? `<span class="pill no">Rechazado</span> <span class="small mute">${esc(p.note || '')}</span>` : ''}${p.late ? `<div class="small mute">Alta tardía: ${esc(p.late.reason)}</div>` : ''}</div><div class="row" style="gap:6px">${okP(p) ? `<button class="chip" data-act="sanc" data-team="${esc(id)}" data-p="${esc(p.id)}">Sancionar</button>` : ''}<button class="del" data-act="orm" data-team="${esc(id)}" data-p="${esc(p.id)}" aria-label="Quitar jugador">×</button></div></div>`).join('') || '<p class="mute">Aún no hay jugadores.</p>'}</div>
    ${S.sanctions.filter(s => s.team === id).length ? `<h3 style="margin:18px 0 8px">Sanciones de la liga</h3><div class="list">${S.sanctions.filter(s => s.team === id).map(s => `<div class="prow" style="grid-template-columns:minmax(0,1fr) auto"><div><b>${esc(pname(id, s.player))}</b><div class="small mute">${esc(s.games)} ${Number(s.games) === 1 ? 'partido' : 'partidos'} · ${esc(s.reason)} · desde ${esc(fmtD(s.date))}</div></div><button class="del" data-act="rmsanc" data-id="${esc(s.id)}" aria-label="Quitar sanción">×</button></div>`).join('')}</div>` : ''}
    <button class="btn warn" style="margin-top:20px" data-act="rmteam" data-id="${esc(id)}">Dar de baja al equipo</button>` : ''}`;
  },
  pay() {
    return `<h2>Registrar pago</h2><form class="fg" data-form="pay">
    <label class="f">Equipo<select id="y-team" name="team" required>${S.teams.slice().sort((a, b) => a.name.localeCompare(b.name)).map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></label>
    <div class="two"><label class="f">Concepto<select id="y-concept" name="concept"><option>Inscripción</option><option>Arbitraje</option><option>Multa</option><option>Otro</option></select></label><label class="f">Monto ($)<input id="y-amount" name="amount" type="number" min="1" required inputmode="decimal"></label></div>
    <div class="two"><label class="f">Fecha<input id="y-date" name="date" type="date" value="${today()}" required></label><label class="f">Método<select id="y-method" name="method"><option>Efectivo</option><option>Transferencia</option><option>Tarjeta</option></select></label></div>
    <label class="f">Nota<input id="y-note" name="note" maxlength="60" placeholder="Opcional"></label>
    <button class="btn pri">Guardar pago</button></form>`;
  },
  edit(id) {
    const m = id ? mById(id) : null, c = cfg();
    const opts = sel => S.teams.slice().sort((a, b) => a.name.localeCompare(b.name)).map(t => `<option value="${esc(t.id)}" ${sel === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
    const rounds = [...new Set(S.matches.filter(x => x.phase === 'R').map(x => x.round))];
    return `<h2>${m ? 'Editar partido' : 'Agregar partido'}</h2><form class="fg" data-form="match" data-id="${esc(id || '')}">
    <div class="two"><label class="f">Local<select id="m-home" name="home">${opts(m && m.home)}</select></label><label class="f">Visitante<select id="m-away" name="away">${opts(m ? m.away : (S.teams[1] || {}).id)}</select></label></div>
    ${m && m.phase !== 'R' ? '' : `<label class="f">Jornada<input id="m-round" name="round" type="number" min="1" value="${esc(m ? m.round : (Math.max(0, ...rounds) || 1))}"></label>`}
    <div class="two"><label class="f">Fecha<input id="m-date" name="date" type="date" required value="${esc(m ? m.date : c.startDate)}"></label><label class="f">Hora<input id="m-time" name="time" type="time" required value="${esc(m ? m.time : c.slots[0])}"></label></div>
    <div class="two"><label class="f">Cancha<input id="m-field" name="field" list="fl" value="${esc(m ? m.field : c.fields[0])}"><datalist id="fl">${c.fields.map(f => `<option value="${esc(f)}">`).join('')}</datalist></label><label class="f">Árbitro<input id="m-ref" name="ref" maxlength="40" list="rl" placeholder="Sin asignar" value="${esc(m ? m.ref : '')}"><datalist id="rl">${refNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist></label></div>
    ${m ? `<label class="f">Estado<select id="m-status" name="status"><option value="prog" ${m.status === 'prog' ? 'selected' : ''}>Programado</option><option value="vivo" ${m.status === 'vivo' ? 'selected' : ''}>En vivo</option><option value="fin" ${m.status === 'fin' ? 'selected' : ''}>Finalizado</option></select></label>` : ''}
    <button class="btn pri">Guardar</button></form>
    ${m ? `<button class="btn warn" style="margin-top:16px" data-act="rmmatch" data-id="${esc(m.id)}">Borrar partido</button>` : ''}`;
  },
  cobro(r) {
    const c = cfg(), rounds = [...new Set(S.matches.filter(m => m.phase === 'R' && m.status === 'fin').map(m => m.round))].sort((x, y) => x - y);
    const R = r || rounds[rounds.length - 1];
    const tag = 'Jornada ' + R;
    const ids = [...new Set(S.matches.filter(m => m.phase === 'R' && m.round === R && m.status === 'fin').flatMap(m => [m.home, m.away]))].filter(team).sort((x, y) => tname(x).localeCompare(tname(y)));
    const paid = id => S.payments.some(p => p.team === id && p.concept === 'Arbitraje' && p.note === tag);
    return `<h2>Cobrar arbitraje</h2><form class="fg" data-form="cobro" data-r="${esc(R)}">
    <label class="f">Jornada<select id="k-round" name="round" data-cobro="1">${rounds.map(x => `<option value="${x}" ${x === R ? 'selected' : ''}>Jornada ${x}</option>`).join('')}</select></label>
    <div class="two"><label class="f">Monto por equipo ($)<input id="k-amt" name="amount" type="number" min="1" value="${esc(c.refFee)}" required></label><label class="f">Método<select id="k-method" name="method"><option>Efectivo</option><option>Transferencia</option><option>Tarjeta</option></select></label></div>
    <div><div class="small mute" style="margin-bottom:6px">Marca a los equipos que pagaron:</div>${ids.map(id => `<label class="chk">${crest(id)}<span class="sp">${esc(tname(id))}</span>${paid(id) ? '<span class="pill ok">Ya pagó</span>' : `<input type="checkbox" name="t_${esc(id)}" checked>`}</label>`).join('')}</div>
    <button class="btn pri">Registrar pagos</button></form>`;
  },
  confirm(msg) { const o = S.askOpt || {}; return `<h2>${esc(o.title || '¿Seguro?')}</h2><p>${esc(msg)}</p><div class="row"><button class="btn warn" data-act="yes">${esc(o.yes || 'Sí, continuar')}</button><button class="btn" data-act="close">Cancelar</button></div>`; }
};
function openSheet(kind, arg, live) { S.sheet = { kind, arg, live }; $('#sheetBody').innerHTML = SH[kind](arg); $('#sheet').hidden = false; const f = $('#sheetBody input:not([type=color])'); if (f && kind !== 'pick' && kind !== 'match') setTimeout(() => f.focus(), 50); }
function closeSheet() { S.sheet = null; S.confirm = null; $('#sheet').hidden = true; }
function ask(msg, fn, opt) { S.confirm = fn; S.askOpt = opt || null; openSheet('confirm', msg); }
let tt; function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 3200); }

/* ---------- referee registry ---------- */
const RLS = 'liga7-ref';
const lastRef = () => { try { return localStorage.getItem(RLS) || ''; } catch (e) { return ''; } };
const refNames = () => S.refs.map(r => String(r.name || '')).filter(Boolean).sort((x, y) => x.localeCompare(y));
const normName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40);
function ensureRef(name) {
  if (!name || S.refs.some(r => String(r.name).toLowerCase() === name.toLowerCase())) return;
  put('refs', C.uid('r'), { name, ext: true, at: Date.now() });
}
SH.who = id => {
  const m = mById(id); if (!m) return '';
  const me = lastRef(), names = refNames().filter(n => n !== me);
  return `<h2>¿Quién pita este partido?</h2><p class="mute" style="margin-top:-6px">${esc(tname(m.home))} vs ${esc(tname(m.away))} · ${esc(fmtD(m.date))} · ${esc(m.time)}</p>
  ${me ? `<button class="btn pri full" data-act="setref" data-n="${esc(me)}" style="margin-bottom:12px">Soy ${esc(me)}</button>` : ''}
  ${names.length ? `<div class="plist">${names.map(n => `<button class="pbtn" data-act="setref" data-n="${esc(n)}"><span>${esc(n)}</span></button>`).join('')}</div>` : '<p class="mute">Aún no hay árbitros registrados.</p>'}
  <form class="fg" data-form="newref" style="margin-top:16px"><label class="f">Otro árbitro (suplente o externo)<input id="r-new" name="name" maxlength="40" placeholder="Nombre y apellido" required></label><button class="btn">Usar este nombre</button></form>
  ${m.ref ? `<button class="linkbtn" data-act="setref" data-n="">Quitar árbitro asignado</button>` : ''}`;
};
function pickRef(name) {
  const m0 = mById(S.whoFor); if (!m0) return closeSheet();
  const m = clone(m0); m.ref = name; ensureRef(name);
  if (name) try { localStorage.setItem(RLS, name); } catch (e) {}
  const after = S.afterWho; S.afterWho = null; S.whoFor = null;
  closeSheet(); saveM(m);
  if (after === 'start') ACT.start(); else if (after === 'photo') ACT.photo(); else toast(name ? `${name} pitará este partido` : 'Árbitro quitado');
}
const needRef = (m, after) => { if (m && !m.ref) { S.whoFor = m.id; S.afterWho = after; openSheet('who', m.id); return true; } return false; };

/* ---------- render ---------- */
let lastView = null;
function render() {
  scope();
  const c = cfg();
  $('#lname').textContent = S.cfg ? c.name : 'Liga Fútbol 7';
  const R = S.matches.filter(m => m.phase === 'R'), done = new Set(R.filter(m => m.status === 'fin').map(m => m.round));
  const total = openMode() ? Number(c.jornadas) || 0 : new Set(R.map(m => m.round)).size;
  $('#lsub').textContent = !S.loaded && !S.cfg ? 'Cargando…' : S.cfg ? `${multi() ? divName(S.div) + ' · ' : ''}${c.season}${total ? ' · ' + done.size + ' de ' + total + ' jornadas' : ''}` : 'Sin configurar';
  const V = tabsFor().includes(S.view) ? S.view : 'tabla';
  renderNav(V);
  const main = $('#main');
  let html;
  const D = derive();
  const al = alerts(), b = $('#badge'); b.hidden = !al.length; b.textContent = al.length;
  if (!S.loaded && !S.cfg && !S.stale) html = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  else if (!S.cfg && S.loaded) html = vSetup();
  else html = ({ tabla: vTabla, partidos: vPartidos, equipo: vEquipo, arbitro: vArbitro, admin: vAdmin })[V](D);
  const top = (S.demo ? '<div class="banner">Vista de demostración con datos de ejemplo: los cambios no se guardan.</div>' : '') + (S.stale ? '<div class="banner">No se pudo conectar con la liga; los datos pueden no estar actualizados.</div>' : '');
  const key = V + S.atab + S.ref;
  const st = main.scrollTop;
  const bar = S.cfg && V !== 'arbitro' && !(V === 'admin' && S.atab === 'reclamos') ? divBar() : '';
  main.innerHTML = `<div class="wrap">${top}${bar}${html}</div>`;
  if (key === lastView) main.scrollTop = st; lastView = key;
  if (S.sheet && S.sheet.live) $('#sheetBody').innerHTML = SH[S.sheet.kind](S.sheet.arg);
  if (typeof autoRol === 'function') { clearTimeout(render.ar); render.ar = setTimeout(autoRol, 1500); }
}
setInterval(() => { const m = S.ref && mById(S.ref); const el = $('#clk'); if (m && el && m.status === 'vivo') el.textContent = 'Minuto ' + minuteOf(m); }, 15000);

/* ---------- actions ---------- */
const curM = () => mById(S.ref);
const saveM = m => { const [h, a] = C.score(m); m.hs = h; m.as = a; return put('matches', m.id, m); };
const clone = o => JSON.parse(JSON.stringify(o));
const ACT = {
  go: d => { if (d.t) S.atab = d.t; location.hash = d.v; },
  close: () => closeSheet(),
  yes: () => { const f = S.confirm; closeSheet(); if (f) f(); },
  round: d => { S.round = d.r; render(); },
  match: d => { const m = mById(d.id); if (m && divOf(m) !== S.div) { setDiv(divOf(m)); render(); } openSheet('match', d.id, true); },
  div: d => { setDiv(d.id); render(); },
  fav: d => { S.favs = S.favs.includes(d.id) ? S.favs.filter(x => x !== d.id) : S.favs.concat(d.id); saveFavs(); },
  atab: d => { S.atab = d.t; render(); },
  pitar: d => { closeSheet(); const m = mById(d.id); if (m) setDiv(divOf(m)); S.ref = d.id; if (S.view !== 'arbitro') location.hash = 'arbitro'; else render(); },
  unpitar: () => { S.ref = null; S.manual = false; render(); },
  manual: () => { S.manual = !S.manual; render(); },
  cobro: () => openSheet('cobro', null),
  rmref: d => ask('El árbitro se quita de la lista. Los partidos que ya pitó conservan su nombre.', () => del('refs', d.id)),
  who: d => { S.whoFor = d.id; S.afterWho = null; openSheet('who', d.id); },
  setref: d => pickRef(normName(d.n)),
  start: () => { if (needRef(curM(), 'start')) return; const m = clone(curM()); m.status = 'vivo'; m.startedAt = Date.now(); saveM(m); toast('Partido iniciado'); },
  finish: () => { const m = clone(curM()), [h, a] = C.score(m); if (m.phase !== 'R' && h === a && !m.pen) { toast('Marca quién ganó en penales antes de finalizar'); return; } ask(`Finalizar ${tname(m.home)} ${h} - ${a} ${tname(m.away)}. El resultado entra a la tabla.`, () => { m.status = 'fin'; saveM(m); toast('Partido finalizado'); }); },
  reopen: () => { const m = clone(curM()); m.status = 'vivo'; saveM(m); },
  pen: d => { const m = clone(curM()); m.pen = m.pen === d.v ? '' : d.v; saveM(m); },
  ev: d => openSheet('pick', { t: d.t, team: d.team }),
  addev: d => {
    const m0 = curM(); if (!m0) return;
    const min = Math.max(1, Math.min(130, parseInt(($('#ev-min') || {}).value, 10) || minuteOf(m0)));
    const reason = (($('#ev-reason') || {}).value) || 'Otra';
    const p = d.p && player(d.team, d.p), ind = p && indOf(derive(), m0, p);
    const riv = tname(d.team === m0.home ? m0.away : m0.home);
    if (ind && d.t === 'gol') return ask(`${p.name}: ${IND[ind].toLowerCase()}. Si registras su gol, la liga y ${riv} recibirán un reporte de alineación indebida.`, () => addEv(d, min, reason), { title: INDS[ind], yes: 'Registrar y reportar' });
    if (ind) toast(`${p.name}: ${INDS[ind].toLowerCase()}. Se envió un reporte a la liga`);
    if (!d.p && !inGrace(m0, d.team) && m0.source !== 'foto' && d.t === 'gol') return ask(`Solo pueden jugar los registrados y aprobados. Si registras un gol de un jugador no registrado, la liga y ${riv} recibirán un reporte de alineación indebida.`, () => addEv(d, min, reason), { title: 'Jugador no registrado', yes: 'Registrar y reportar' });
    addEv(d, min, reason);
  },
  claimnew: d => openSheet('recl', { m: d.id, team: d.team }),
  resolve: d => openSheet('resolve', d.id),
  rmadj: d => ask('Se quitará este ajuste y el marcador volverá a contar solo los goles de la cédula.', () => { const m = clone(mById(d.m)); if (!m) return; if (d.f) delete m.forfeit; else m.adj = (m.adj || []).filter(x => x.id !== d.id); saveM(m); toast('Ajuste quitado'); })
};
function addEv(d, min, reason) {
  {
    const m = clone(curM()); if (!m) return;
    const ev = { id: C.uid('e'), t: d.t, team: d.team, player: d.p || '', min };
    if (d.t === 'roja') ev.reason = reason;
    m.events = (m.events || []).concat(ev);
    if (d.t === 'am' && d.p && m.events.filter(e => e.t === 'am' && e.player === d.p).length === 2) { m.events.push({ id: C.uid('e'), t: 'roja', team: d.team, player: d.p, min, reason: 'Doble amarilla' }); toast('Segunda amarilla: se registró la roja'); }
    else if (!ev.player || !indOf(derive(), m, player(d.team, ev.player))) toast({ gol: 'Gol registrado', am: 'Amarilla registrada', roja: 'Roja registrada', falta: 'Falta registrada' }[d.t]);
    closeSheet(); reportInd(m); saveM(m);
  }
}
Object.assign(ACT, {
  rmev: d => { const m = clone(curM()); m.events = (m.events || []).filter(e => e.id !== d.id); saveM(m); },
  newteam: () => openSheet('team', ''),
  team: d => openSheet('team', d.id),
  rmplayer: d => { const t = clone(team(d.team)); t.players = (t.players || []).filter(p => p.id !== d.p); put('teams', t.id, t); openSheet('team', t.id); },
  rmteam: d => { const used = S.matches.some(m => m.home === d.id || m.away === d.id); ask(used ? 'Este equipo ya tiene partidos en el calendario; esos partidos quedarán "Por definir".' : 'Se borrará el equipo y su plantel.', () => del('teams', d.id)); },
  newpay: () => { if (!S.teams.length) return toast('Primero inscribe un equipo'); openSheet('pay'); },
  rmpay: d => ask('Se borrará este pago del registro.', () => del('payments', d.id)),
  editmatch: d => openSheet('edit', d.id),
  addmatch: () => openSheet('edit', ''),
  rmmatch: d => ask('Se borrará el partido y sus eventos.', () => del('matches', d.id)),
  gencal: async () => { const ms = C.buildSchedule(S.teams, cfg(), busyFor(m => m.phase !== 'R')).map(m => (m.div = S.div, m)); toast(`Creando ${ms.length} partidos…`); await putMany('matches', ms); S.round = null; toast('Calendario listo'); },
  regen: () => ask('Se borrará el calendario actual y se generará de nuevo con las reglas vigentes.', async () => { await delMany('matches', S.matches.filter(m => m.phase === 'R').map(m => m.id)); await putMany('matches', C.buildSchedule(S.teams, cfg(), busyFor(m => m.phase !== 'R')).map(m => (m.div = S.div, m))); toast('Calendario regenerado'); }),
  genpo: () => { const R = S.matches.filter(m => m.phase === 'R'), left = R.filter(m => m.status !== 'fin').length; const go = async () => { await putMany('matches', C.seedPlayoffs(S.teams, S.matches, cfg(), busyFor(m => true)).map(m => (m.div = S.div, m))); S.round = 'PO'; toast('Liguilla generada'); }; left ? ask(`Aún faltan ${left} partidos de fase regular; la liguilla se armará con la tabla actual.`, go) : go(); },
  nextpo: async () => { const r = C.nextPhase(S.matches, cfg(), busyFor(m => true)); if (r.matches) { await putMany('matches', r.matches.map(m => (m.div = S.div, m))); toast('Ronda generada'); } },
  rmpo: () => ask('Se borrarán todos los partidos de liguilla.', () => delMany('matches', S.matches.filter(m => m.phase !== 'R').map(m => m.id)))
});
const FORM = {
  newref: v => { const n = normName(v.name); if (!n) return; pickRef(n); },
  refadd: (v, f) => { const n = normName(v.name); if (!n) return; if (S.refs.some(r => String(r.name).toLowerCase() === n.toLowerCase())) return toast('Ese árbitro ya está registrado'); put('refs', C.uid('r'), { name: n, ext: false, at: Date.now() }); f.reset(); toast('Árbitro registrado'); },
  cobro: async (v, f) => {
    const R = Number(f.dataset.r), amt = Number(v.amount) || 0, ids = Object.keys(v).filter(k => k.startsWith('t_')).map(k => k.slice(2));
    if (!ids.length) return toast('Marca al menos un equipo');
    closeSheet();
    for (const id of ids) await put('payments', C.uid('pay'), { team: id, concept: 'Arbitraje', amount: amt, date: today(), method: v.method, note: 'Jornada ' + R });
    toast(`${ids.length} ${ids.length === 1 ? 'pago registrado' : 'pagos registrados'}`);
  },
  cfg: v => {
    const list = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
    const r = { modo: v.modo === 'abierto' ? 'abierto' : 'fijo', jornadas: Math.max(2, Math.min(60, Number(v.jornadas) || 11)), publica: Math.max(0, Math.min(6, Number(v.publica) || 0)), cierreJ: Math.max(0, Number(v.cierreJ) || 0), maxJug: Math.max(7, Number(v.maxJug) || 20), minLiguilla: Math.max(0, Number(v.minLiguilla) || 0), minJug: Math.max(5, Math.min(15, Number(v.minJug) || 7)), maxProrroga: Math.max(0, Math.min(5, Number(v.maxProrroga) || 0)), startDate: v.startDate, vueltas: Number(v.vueltas), fields: list(v.fields).length ? list(v.fields) : ['Cancha 1'], slots: list(v.slots).filter(x => /^\d{1,2}:\d{2}$/.test(x)).map(x => x.padStart(5, '0')), fee: Number(v.fee) || 0, refFee: Number(v.refFee) || 0, yellowLimit: Math.max(1, Number(v.yellowLimit) || 3), redGames: Math.max(1, Number(v.redGames) || 1), playoffTeams: Number(v.playoffTeams), duracion: Math.max(10, Math.min(120, Number(v.duracion) || 50)) };
    if (!r.slots.length) r.slots = ['09:00'];
    const base = S.cfg ? clone(S.cfg) : C.cfgOf({});
    if (Array.isArray(base.divs) && base.divs.length) base.divs = base.divs.map(d => d.id === S.div ? Object.assign(d, r) : d);
    else Object.assign(base, r);
    put('config', 'league', base); toast(multi() ? `Reglas de ${divName(S.div)} guardadas` : 'Reglas guardadas');
  },
  lg: v => {
    const base = S.cfg ? clone(S.cfg) : C.cfgOf({});
    Object.assign(base, { name: v.name.trim() || 'Mi liga', season: v.season.trim(), captura: v.captura === 'papel' ? 'papel' : 'digital', reglamento: String(v.reglamento || '').slice(0, 6000), plazoReclamo: Math.max(1, Math.min(15, Number(v.plazoReclamo) || 2)), inscAbiertas: v.inscAbiertas !== '0', address: String(v.address || '').trim().slice(0, 160), whatsapp: String(v.whatsapp || '').replace(/[^\d+]/g, '').slice(0, 15), premios: String(v.premios || '').trim().slice(0, 600), pagoInfo: String(v.pagoInfo || '').trim().slice(0, 300) });
    put('config', 'league', base); toast('Datos de la liga guardados');
  },
  divadd: v => {
    const name = String(v.name || '').trim().slice(0, 40); if (!name) return;
    const base = clone(S.cfg), cur = cfg();
    let L = Array.isArray(base.divs) && base.divs.length ? base.divs : [{ id: 'd1', name: 'General' }];
    if (L.some(d => d.name.toLowerCase() === name.toLowerCase())) return toast('Ya existe una división con ese nombre');
    if (L.length === 1 && String(v.cur || '').trim()) L[0].name = String(v.cur).trim().slice(0, 40);
    if (L.length === 1) RULES.forEach(k => { if (L[0][k] === undefined) L[0][k] = cur[k]; });
    const nd = { id: C.uid('d'), name }; RULES.forEach(k => nd[k] = cur[k]);
    base.divs = L.concat(nd); put('config', 'league', base); setDiv(nd.id); render();
    toast(`${name} creada: inscribe sus equipos y revisa sus reglas`);
  },
  divedit: (v, f) => {
    const name = String(v.name || '').trim().slice(0, 40); if (!name) return;
    const base = clone(S.cfg); base.divs = divList().map(d => d.id === f.dataset.id ? Object.assign(clone(d), { name }) : d);
    put('config', 'league', base); closeSheet(); toast('División actualizada');
  },
  team: (v, f) => {
    const id = f.dataset.id, old = id ? clone(team(id)) : { id: C.uid('t'), div: S.div, players: [] };
    const t = Object.assign(old, { name: v.name.trim(), delegate: v.delegate.trim(), phone: v.phone.trim(), color: okColor(v.color) });
    if (!id && openMode()) t.fee = C.lateFee(S.matches, cfg());
    if (!id && S.teams.some(x => x.name.toLowerCase() === t.name.toLowerCase())) return toast('Ya existe un equipo con ese nombre');
    put('teams', t.id, t); toast(id ? 'Equipo actualizado' : 'Equipo inscrito'); openSheet('team', t.id);
  },
  player: (v, f) => {
    const t = clone(team(f.dataset.id)); t.players = t.players || [];
    const num = Number(v.num); if (t.players.some(p => Number(p.num) === num)) return toast('Ese número ya está ocupado');
    t.players.push({ id: C.uid('p'), name: v.name.trim(), num });
    put('teams', t.id, t); openSheet('team', t.id); const n = $('#p-num'); if (n) n.focus();
  },
  pay: v => { put('payments', C.uid('pay'), { team: v.team, concept: v.concept, amount: Number(v.amount), date: v.date, method: v.method, note: v.note.trim() }); closeSheet(); toast('Pago registrado'); },
  match: (v, f) => {
    if (v.home === v.away) return toast('Local y visitante deben ser distintos');
    const id = f.dataset.id, m = id ? clone(mById(id)) : { id: C.uid('m'), div: S.div, phase: 'R', status: 'prog', events: [] };
    Object.assign(m, { home: v.home, away: v.away, date: v.date, time: v.time, field: v.field.trim() || 'Cancha 1', ref: normName(v.ref) });
    ensureRef(m.ref);
    if (v.round) m.round = Number(v.round);
    if (v.status) m.status = v.status;
    saveM(m); closeSheet(); toast('Partido guardado');
  }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b) return; const f = ACT[b.dataset.act]; if (f) { e.preventDefault(); f(b.dataset, b); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.sheet) closeSheet(); if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.alert[data-act]')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('submit', e => { e.preventDefault(); const f = e.target, h = FORM[f.dataset.form]; if (!h) return; if (!S.write && !S.demo) return toast('No tienes permiso para guardar cambios'); h(Object.fromEntries(new FormData(f)), f); });
/* ---------- paper scoresheet: PDF + photo reading ---------- */
const CAP = { dl: null, sample: null, img: false, assets: null };
let pdfLib = null;
function loadPdf() {
  if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
  if (pdfLib) return pdfLib;
  pdfLib = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'; s.onload = () => ok(window.jspdf.jsPDF); s.onerror = () => { pdfLib = null; no(new Error('pdf')); }; document.head.appendChild(s); });
  return pdfLib;
}
function sheetPage(doc, m) {
  const c = cfg(), W = 215.9, L = 12, R = W - 12, CW = R - L;
  const hex = h => { const v = okColor(h).slice(1); return [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16)); };
  doc.setTextColor(12, 29, 20);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(String(c.name), L, 16);
  doc.setFontSize(12); doc.text('CÉDULA ARBITRAL', R, 16, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
  doc.text(`${c.season} · ${m.phase === 'R' ? 'Jornada ' + m.round : PH[m.phase]} · ${fmtD(m.date)} · ${m.time} · ${m.field}`, L, 22);
  doc.text('Código: ' + m.id, R, 22, { align: 'right' });
  doc.text('Árbitro: ' + (m.ref || '______________________________'), L, 28);
  /* score */
  let y = 33;
  doc.setDrawColor(12, 29, 20); doc.setLineWidth(0.5);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
  doc.text(tname(m.home), W / 2 - 22, y + 8, { align: 'right' });
  doc.rect(W / 2 - 18, y, 14, 12); doc.text('-', W / 2, y + 8, { align: 'center' }); doc.rect(W / 2 + 4, y, 14, 12);
  doc.text(tname(m.away), W / 2 + 22, y + 8);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
  doc.text('Marcador final', W / 2, y + 16, { align: 'center' });
  if (m.phase !== 'R') doc.text('Penales (solo liguilla): ______ - ______', W / 2, y + 20.5, { align: 'center' });
  y += m.phase !== 'R' ? 26 : 22;
  doc.setFontSize(8.5);
  doc.text('Escribe el minuto de cada gol en la fila del jugador, separados por coma (ej. 12, 34). En tarjetas anota el minuto. Usa letra de molde.', L, y); y += 4;
  const cols = [['#', 11], ['Jugador', 77], ['Goles (minutos)', 54], ['Amarilla', 17], ['Roja', 17]];
  const all = [m.home, m.away].map(t => players(t).filter(okP).slice().sort((a, b) => a.num - b.num));
  const rows = all[0].length + all[1].length + 6;
  const rh = Math.max(5.2, Math.min(7, (232 - y - 2 * 13) / rows));
  [m.home, m.away].forEach((tid, k) => {
    y += 3;
    const [r, g, b] = hex((team(tid) || {}).color);
    doc.setFillColor(r, g, b); doc.rect(L, y, 4, 7, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text((k ? 'Visitante: ' : 'Local: ') + tname(tid), L + 6, y + 5.2);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text('Faltas del equipo: ______', R, y + 5.2, { align: 'right' });
    y += 8;
    let x = L; doc.setFillColor(232, 240, 234); doc.rect(L, y, CW, 6, 'F'); doc.setFont('helvetica', 'bold');
    cols.forEach(([h, w]) => { doc.text(h, x + 1.5, y + 4.2); x += w; });
    y += 6; doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setLineWidth(0.2);
    const list = all[k].concat([null, null, null]);
    list.forEach(p => {
      x = L; cols.forEach(([, w]) => { doc.rect(x, y, w, rh); x += w; });
      if (p) { doc.setFont('helvetica', 'bold'); doc.text(String(p.num), L + 1.5, y + rh - 1.6); doc.setFont('helvetica', 'normal'); doc.text(String(p.name).slice(0, 38), L + 12.5, y + rh - 1.6); }
      y += rh;
    });
    doc.setLineWidth(0.5);
  });
  y = Math.max(y + 8, 246);
  doc.setFontSize(9); doc.text('Observaciones: ______________________________________________________________________________', L, y);
  y += 14;
  [['Árbitro', L], ['Capitán local', L + CW / 3 + 2], ['Capitán visitante', L + 2 * CW / 3 + 4]].forEach(([t, x]) => { doc.line(x, y, x + CW / 3 - 8, y); doc.text(t, x, y + 4); });
}
async function printSheets(ms, name) {
  if (!CAP.dl) return toast('Descargar archivos no está disponible en esta vista');
  toast('Preparando la cédula…');
  try {
    const J = await loadPdf();
    const doc = new J({ unit: 'mm', format: 'letter' });
    ms.forEach((m, i) => { if (i) doc.addPage(); sheetPage(doc, m); });
    await CAP.dl.save({ filename: name + '.pdf', data: doc.output('blob') });
    toast('Cédula lista para imprimir');
  } catch (e) {
    if (e && e.code === 'declined') return;
    toast(e && e.message === 'pdf' ? 'No se pudo cargar el generador de PDF' : 'No se pudo descargar la cédula');
  }
}
const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();

let photoCtl = null;
async function readPhoto(file) {
  const m = curM(); if (!m || !file) return;
  if (!CAP.sample || !CAP.img) return toast('Leer fotos no está disponible en esta vista');
  photoCtl = new AbortController();
  if (S.photo && S.photo.url) try { URL.revokeObjectURL(S.photo.url); } catch (e) {}
  S.photo = { busy: true, name: file.name, file, url: URL.createObjectURL(file) };
  openSheet('photo');
  const roster = tid => players(tid).filter(okP).slice().sort((a, b) => a.num - b.num).map(p => `#${p.num} ${p.name}`).join('; ');
  const prompt = `La imagen es la foto de una cédula arbitral de fútbol 7 llenada a mano en papel. Transcríbela con cuidado.
Partido esperado: código ${m.id}. Local: ${tname(m.home)} (jugadores: ${roster(m.home)}). Visitante: ${tname(m.away)} (jugadores: ${roster(m.away)}).
Cada fila tiene: número, jugador, "Goles (minutos)" con uno o varios minutos separados por coma (cada minuto es un gol; una marca sin minuto también es un gol), "Amarilla" y "Roja" con el minuto de la tarjeta (una marca sin minuto cuenta como tarjeta). Puede haber filas agregadas a mano al final con número y nombre. Lee también el marcador final de los cuadros, las faltas de cada equipo y, si existen, los penales.
Responde solo con JSON con esta forma:
{"code":"m26","score":[2,1],"pen":null,"fouls":[4,6],"events":[{"side":"home","num":7,"name":"Juan Pérez","type":"gol","min":12}],"unclear":["frase corta sobre lo que no se pudo leer"]}
side es "home" o "away"; type es "gol", "am" o "roja"; min es número o null; pen es "home", "away" o null; fouls con null si está vacío. Si la foto no es una cédula, regresa events vacío y explica en unclear.`;
  try {
    const r = await CAP.sample.json(prompt, { images: file, signal: photoCtl.signal, modelTier: 'default' });
    const sides = { home: m.home, away: m.away };
    const evs = (Array.isArray(r && r.events) ? r.events : []).filter(e => e && sides[e.side] && ['gol', 'am', 'roja'].includes(e.type)).map(e => {
      const tid = sides[e.side], p = players(tid).find(x => Number(x.num) === Number(e.num));
      const min = Number(e.min);
      const mm = min >= 0 && min <= 130 ? Math.round(min) : 0;
      return { id: C.uid('e'), t: e.type, team: tid, player: p ? p.id : '', num: Number(e.num) || null, guess: p ? '' : String(e.name || '').slice(0, 40), min: mm, flag: p ? (mm ? '' : 'Falta el minuto') : Number(e.num) && e.name ? 'No está en el plantel: se dará de alta' : 'Jugador no identificado' };
    });
    const fouls = Array.isArray(r && r.fouls) ? r.fouls.map(n => Math.max(0, Math.min(40, Number(n) || 0))) : [0, 0];
    S.photo = { busy: false, file: S.photo.file, url: S.photo.url, ok: false, evs, score: Array.isArray(r && r.score) ? r.score.map(Number) : null, pen: r && (r.pen === 'home' || r.pen === 'away') ? r.pen : '', fouls, code: String((r && r.code) || ''), unclear: (Array.isArray(r && r.unclear) ? r.unclear : []).map(String).slice(0, 6) };
  } catch (e) {
    if (e && e.code === 'cancelled') { closeSheet(); return; }
    const msg = { not_granted: 'No se dio permiso para usar Claude en esta app.', rate_limited: 'Demasiadas lecturas seguidas. Intenta en unos minutos.', image_rejected: 'La foto no se pudo leer. Prueba con otra foto (JPG o PNG).', invalid_json: 'No se pudo interpretar la cédula. Intenta con una foto más clara.', refused: 'No se pudo leer esa imagen.', images_unavailable: 'Esta vista no permite enviar fotos.' }[e && e.code] || 'No se pudo leer la foto. Revisa tu conexión e intenta de nuevo.';
    S.photo = { busy: false, error: msg, url: S.photo && S.photo.url };
  }
  if (S.sheet && S.sheet.kind === 'photo') openSheet('photo');
}
SH.photo = () => {
  const m = curM(), P = S.photo || {};
  if (!m) return '';
  const img = P.url ? `<img class="shot" src="${esc(P.url)}" alt="Foto de la cédula en papel" data-act="zoomph">` : '';
  if (P.busy) return `<h2>Leyendo la cédula…</h2><p class="mute">Paso 1 de 2. Claude está leyendo la foto; suele tardar entre 15 y 60 segundos. Después revisarás cada dato antes de guardar.</p>${img}<button class="btn" data-act="stopphoto" style="margin-top:12px">Cancelar</button>`;
  if (P.error) return `<h2>No se pudo leer</h2><p>${esc(P.error)}</p>${img}<div class="row" style="margin-top:12px"><button class="btn pri" data-act="photo">Tomar otra foto</button><button class="btn" data-act="close">Cerrar</button></div>`;
  const live = P.evs.filter(e => !e.del);
  const g = tid => live.filter(e => e.t === 'gol' && e.team === tid).length;
  const mism = P.score && P.score.length === 2 && (P.score[0] !== g(m.home) || P.score[1] !== g(m.away));
  const wrongCode = P.code && P.code !== m.id;
  const tOpt = (e) => [m.home, m.away].map(t => `<option value="${esc(t)}" ${e.team === t ? 'selected' : ''}>${esc(tname(t))}</option>`).join('');
  const pOpt = (e) => players(e.team).slice().sort((a, b) => a.num - b.num).map(p => `<option value="${esc(p.id)}" ${e.player === p.id ? 'selected' : ''}>${esc(p.num)} · ${esc(p.name)}</option>`).join('')
    + (e.guess && e.num ? `<option value="__new" ${!e.player ? 'selected' : ''}>Nuevo: #${esc(e.num)} ${esc(e.guess)}</option>` : '')
    + `<option value="" ${!e.player && !(e.guess && e.num) ? 'selected' : ''}>Jugador no registrado</option>`;
  const row = (e, i) => `<div class="rv${e.flag ? ' flag' : ''}">
    <select data-ph="t" data-i="${i}" aria-label="Tipo de evento" class="rv-t">${['gol', 'am', 'roja'].map(t => `<option value="${t}" ${e.t === t ? 'selected' : ''}>${EVN[t]}</option>`).join('')}</select>
    <input data-ph="min" data-i="${i}" type="number" min="0" max="130" inputmode="numeric" value="${e.min || ''}" placeholder="Min" aria-label="Minuto" class="rv-m">
    <select data-ph="team" data-i="${i}" aria-label="Equipo" class="rv-e">${tOpt(e)}</select>
    <select data-ph="p" data-i="${i}" aria-label="Jugador" class="rv-p">${pOpt(e)}</select>
    <button class="del rv-x" data-act="rmph" data-i="${i}" aria-label="Quitar evento">×</button>
    ${e.flag ? `<span class="rv-n small">${esc(e.flag)}</span>` : ''}</div>`;
  const ord = P.evs.map((e, i) => [e, i]).filter(([e]) => !e.del).sort((a, b) => (a[0].min || 999) - (b[0].min || 999));
  return `<h2>Verifica la lectura</h2>
  <p class="mute" style="margin-top:-6px">Paso 2 de 2. Compara con la foto y corrige lo necesario. Nada se guarda hasta que confirmes.</p>
  <div class="rvtop">${img}<div class="board"><div><div class="nm">${esc(tname(m.home))}</div></div><div><div class="big" style="font-size:48px">${g(m.home)} - ${g(m.away)}</div><div class="clk">goles en la lista</div></div><div><div class="nm">${esc(tname(m.away))}</div></div></div></div>
  ${wrongCode ? `<div class="banner">La foto dice código ${esc(P.code)}, pero estás en el partido ${esc(m.id)}. Revisa que sea la cédula correcta.</div>` : ''}
  ${mism ? `<div class="banner">En los cuadros del marcador se leyó ${esc(P.score[0])} - ${esc(P.score[1])}, distinto a los goles de la lista. Revisa antes de confirmar.</div>` : ''}
  ${P.unclear.length ? `<div class="banner"><b>No se leyó con claridad:</b> ${P.unclear.map(esc).join(' · ')}</div>` : ''}
  <h3 style="margin:14px 0 6px">Goles y tarjetas (${ord.length})</h3>
  ${ord.map(([e, i]) => row(e, i)).join('') || '<p class="mute">No se encontraron goles ni tarjetas.</p>'}
  <button class="btn" data-act="addph" style="margin-top:8px">+ Agregar evento</button>
  <div class="two" style="margin-top:14px"><label class="f">Faltas ${esc(tname(m.home))}<input data-ph="f0" type="number" min="0" max="40" inputmode="numeric" value="${esc(P.fouls[0] || 0)}"></label><label class="f">Faltas ${esc(tname(m.away))}<input data-ph="f1" type="number" min="0" max="40" inputmode="numeric" value="${esc(P.fouls[1] || 0)}"></label></div>
  ${m.phase !== 'R' ? `<label class="f" style="margin-top:12px">Ganador en penales<select data-ph="pen"><option value="">No hubo penales</option><option value="home" ${P.pen === 'home' ? 'selected' : ''}>${esc(tname(m.home))}</option><option value="away" ${P.pen === 'away' ? 'selected' : ''}>${esc(tname(m.away))}</option></select></label>` : ''}
  ${(m.events || []).filter(e => e.t !== 'falta').length ? '<div class="banner" style="margin-top:12px">Este partido ya tiene eventos capturados; al confirmar se reemplazan por esta lectura.</div>' : ''}
  <label class="ok"><input type="checkbox" id="ph-ok" data-ph="ok" ${P.ok ? 'checked' : ''}><span>Revisé la foto y los datos coinciden con la cédula en papel.</span></label>
  <div class="row"><button class="btn pri" data-act="savephoto" id="ph-save" ${P.ok ? '' : 'disabled'}>Confirmar y guardar</button><button class="btn" data-act="photo">Tomar otra foto</button><button class="btn ghost" data-act="dropph">Descartar</button></div>
  ${CAP.assets ? '<p class="small mute">La foto se guarda como respaldo del partido.</p>' : ''}`;
};
const rePhoto = () => { const p = document.querySelector('.panel'), y = p ? p.scrollTop : 0; openSheet('photo'); if (p) p.scrollTop = y; };
const unOk = () => { if (S.photo) { S.photo.ok = false; const c = $('#ph-ok'), b = $('#ph-save'); if (c) c.checked = false; if (b) b.disabled = true; } };
const phEdit = el => {
  const P = S.photo; if (!P || !el.dataset.ph) return;
  const k = el.dataset.ph, e = P.evs[Number(el.dataset.i)];
  if (k === 'ok') { P.ok = el.checked; const b = $('#ph-save'); if (b) b.disabled = !el.checked; return; }
  if (k === 'f0' || k === 'f1') P.fouls[k === 'f0' ? 0 : 1] = Math.max(0, Math.min(40, parseInt(el.value, 10) || 0));
  else if (k === 'pen') P.pen = el.value;
  else if (e && k === 'min') e.min = Math.max(0, Math.min(130, parseInt(el.value, 10) || 0));
  else if (e && k === 't') { e.t = el.value; unOk(); return rePhoto(); }
  else if (e && k === 'team') { e.team = el.value; e.player = ''; e.guess = ''; e.num = null; e.flag = 'Elige el jugador'; unOk(); return rePhoto(); }
  else if (e && k === 'p') { e.player = el.value === '__new' ? '' : el.value; if (el.value !== '__new') e.guess = el.value ? '' : e.guess; e.flag = ''; unOk(); return rePhoto(); }
  unOk();
};
document.addEventListener('change', e => { if (e.target.closest && e.target.closest('#sheetBody') && e.target.dataset.ph) phEdit(e.target); });
document.addEventListener('input', e => { if (e.target.closest && e.target.closest('#sheetBody') && e.target.dataset.ph && e.target.type === 'number') phEdit(e.target); });
Object.assign(ACT, {
  printm: d => { const m = mById(d.id); if (m) printSheets([m], 'cedula-' + slug(tname(m.home)) + '-vs-' + slug(tname(m.away))); },
  printr: d => { const ms = sorted().filter(m => d.r === 'PO' ? m.phase !== 'R' : m.phase === 'R' && 'R' + m.round === d.r); if (ms.length) printSheets(ms, 'cedulas-' + (d.r === 'PO' ? 'liguilla' : 'jornada-' + d.r.slice(1))); },
  photo: () => { if (S.ref && needRef(curM(), 'photo')) return; const f = $('#photo-in'); if (f) { f.value = ''; f.click(); } },
  stopphoto: () => { if (photoCtl) photoCtl.abort(); },
  rmph: d => { const e = S.photo && S.photo.evs[Number(d.i)]; if (e) { e.del = true; unOk(); rePhoto(); } },
  addph: () => { const m = curM(); if (!m || !S.photo) return; S.photo.evs.push({ id: C.uid('e'), t: 'gol', team: m.home, player: '', num: null, guess: '', min: 0, flag: 'Elige el jugador' }); unOk(); rePhoto(); },
  zoomph: (d, el) => el.classList.toggle('big'),
  dropph: () => { if (S.photo && S.photo.url) try { URL.revokeObjectURL(S.photo.url); } catch (e) {} S.photo = null; closeSheet(); },
  savephoto: async () => {
    const m0 = curM(), P = S.photo; if (!m0 || !P) return;
    if (!P.ok) return toast('Marca la casilla de confirmación primero');
    const bad = P.evs.find(e => !e.del && !e.player && !(e.guess && e.num) && e.flag === 'Elige el jugador');
    if (bad) return toast('Hay un evento sin jugador: elige uno o márcalo como no registrado');
    const btn = $('#ph-save'); if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
    let photo = null;
    if (CAP.assets && P.file) { try { const a = await CAP.assets.upload(P.file); photo = a.id; } catch (e) { toast('No se pudo guardar la foto; el resultado sí se guarda'); } }
    const m = clone(curM() || m0);
    const added = {};
    P.evs.filter(e => !e.del && !e.player && e.num && e.guess).forEach(e => {
      const t = added[e.team] || (added[e.team] = clone(team(e.team)));
      t.players = t.players || [];
      let p = t.players.find(x => Number(x.num) === e.num);
      if (!p) { p = { id: C.uid('p'), name: e.guess.slice(0, 40), num: e.num }; t.players.push(p); }
      e.player = p.id;
    });
    Object.values(added).forEach(t => put('teams', t.id, t));
    const evs = P.evs.filter(e => !e.del).map(e => ({ id: e.id, t: e.t, team: e.team, player: e.player, min: e.min }));
    [m.home, m.away].forEach((tid, k) => { for (let i = 0; i < (P.fouls[k] || 0); i++) evs.push({ id: C.uid('e'), t: 'falta', team: tid, player: '', min: 0 }); });
    m.events = evs; m.status = 'fin'; m.source = 'foto';
    reportInd(m);
    m.review = { by: S.uid || '', at: Date.now(), photo: photo || (m.review && m.review.photo) || '' };
    if (m.phase !== 'R') m.pen = P.pen === 'home' ? 'h' : P.pen === 'away' ? 'a' : '';
    if (P.url) try { URL.revokeObjectURL(P.url); } catch (e) {}
    S.photo = null; closeSheet(); saveM(m); toast('Lectura confirmada y guardada');
  }
});
document.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.cobro) { openSheet('cobro', Number(e.target.value)); return; } if (e.target.id === 'photo-in' && e.target.files && e.target.files[0]) readPhoto(e.target.files[0]); });
async function initCaps(cl) {
  const [dl, sm, as] = await Promise.all([cl.use('downloads').catch(() => null), cl.use('sample').catch(() => null), cl.use('assets').catch(() => null)]);
  CAP.dl = dl; CAP.sample = sm; CAP.assets = as;
  if (sm) { const lim = await sm.limits().catch(() => null); CAP.img = !!(lim && lim.images); }
  render();
}

/* ---------- reclamos y alineación indebida ---------- */
const CLT = { marcador: 'Marcador incorrecto', jugador: 'Gol o tarjeta al jugador equivocado', tarjeta: 'Tarjeta o expulsión injusta', alineacion: 'Alineación indebida del rival', rival: 'Incumplimiento del rival (balón, uniforme, retraso…)', otro: 'Otro' };
const CST = { abierto: ['En revisión', 'y'], aceptado: ['Aceptado', 'ok'], rechazado: ['Rechazado', 'no'] };
const plazo = () => Math.max(1, Number(cfg().plazoReclamo) || 2);
const tsD = ts => fmtD(new Date(ts - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10));
const mlabel = m => m ? `${tname(m.home)} vs ${tname(m.away)}${multi() ? ' (' + divName(divOf(m)) + ')' : ''}` : 'Partido borrado';
function indOf(D, m, p) {
  if (!p || !m) return '';
  if (C.suspendedIn(D.sx, m.id, p.id)) return 'susp';
  if (!okP(p)) return inGrace(m, tidOfP(p.id)) ? '' : 'noval';
  if (m.phase !== 'R' && !eligible(m, p)) return 'noelig';
  return '';
}
const IND = { susp: 'Suspendido: no puede jugar este partido', noval: 'No validado por la liga', noelig: 'No elegible para liguilla: le faltan asistencias' };
const INDS = { susp: 'Suspendido', noval: 'No validado', noelig: 'No elegible para liguilla' };
/* asistencia: lista del árbitro en credenciales, más quien tuvo gol o tarjeta */
const tidOfP = pid => (S.allTeams.find(t => (t.players || []).some(p => p.id === pid)) || {}).id;
const was = (m, pid) => (m.pres && m.pres[pid]) || (m.events || []).some(e => e.player === pid);
function eligible(m, p) {
  const tid = tidOfP(p.id); if (!tid) return true;
  const R = matchesOf(divOf(m)).filter(x => x.phase === 'R' && x.status === 'fin' && (x.home === tid || x.away === tid));
  if (!R.some(x => x.pres && Object.keys(x.pres).length)) return true; /* sin lista no se puede juzgar */
  const need = Math.min(Number(cfg(divOf(m)).minLiguilla) || 0, Math.ceil(R.length / 2));
  return R.filter(x => was(x, p.id)).length >= need;
}
const indTag = e => e.ind ? ` · <b style="color:var(--red)">${{ susp: 'Jugador suspendido', noval: 'Jugador no validado', noelig: 'Jugador no elegible para liguilla' }[e.ind] || ''}</b>` : '';
function outBanner(m, D) {
  const rows = [m.home, m.away].map(tid => ({ tid, ps: D.sx.filter(s => s.team === tid && s.out.includes(m.id)).map(s => player(tid, s.player)).filter(Boolean) })).filter(r => r.ps.length);
  const extra = [m.home, m.away].filter(tid => shortRoster(m, tid)).map(tid => `<div class="banner out"><b>${esc(tname(tid))} tiene ${okCount(team(tid))} jugadores aprobados; el mínimo es ${minJug(team(tid))}.</b><div class="small">Anótalo en incidencias: la liga decide si el partido se da por perdido.</div></div>`).join('')
    + [m.home, m.away].filter(tid => inGrace(m, tid)).map(tid => `<div class="banner"><b>${esc(tname(tid))} está en periodo de gracia</b><div class="small">Es uno de sus 2 primeros partidos: pueden jugar sus jugadores por validar y los que anotes como no registrados, sin reporte.</div></div>`).join('');
  if (!rows.length) return extra;
  return extra + `<div class="banner out"><b>No pueden jugar este partido</b>${rows.map(r => `<div class="small">${esc(tname(r.tid))}: ${r.ps.map(p => '#' + esc(p.num) + ' ' + esc(p.name)).join(', ')}</div>`).join('')}<div class="small mute">Revísalo con las credenciales antes de iniciar.</div></div>`;
}
function reportInd(m) {
  const D = derive(divOf(m)), seen = {};
  if (m.source !== 'foto') [m.home, m.away].forEach(tid => {
    const evs = (m.events || []).filter(e => e.team === tid && !e.player && e.t !== 'falta');
    if (!evs.length || inGrace(m, tid) || S.claims.some(c => c.auto && c.match === m.id && c.against === tid && c.ind === 'noreg')) return;
    put('claims', C.uid('c'), { auto: true, type: 'alineacion', ind: 'noreg', match: m.id, team: tid === m.home ? m.away : m.home, against: tid, player: '', detail: `La cédula registró ${evs.map(x => EVN[x.t].toLowerCase()).join(', ')} a un jugador no registrado de ${tname(tid)}.`, status: 'abierto', at: Date.now(), by: S.uid || '' });
  });
  (m.events || []).forEach(e => {
    const p = e.player && player(e.team, e.player), ind = indOf(D, m, p);
    if (ind) e.ind = ind; else delete e.ind;
    if (!ind || seen[e.player]) return;
    seen[e.player] = 1;
    if (S.claims.some(c => c.auto && c.match === m.id && c.player === e.player)) return;
    const evs = (m.events || []).filter(x => x.player === e.player && x.t !== 'falta').map(x => EVN[x.t].toLowerCase());
    put('claims', C.uid('c'), { auto: true, type: 'alineacion', ind, match: m.id, team: e.team === m.home ? m.away : m.home, against: e.team, player: e.player, detail: `La cédula registró ${evs.join(', ')} a #${p.num} ${p.name} (${tname(e.team)}), que ${{ susp: 'estaba suspendido para este partido', noval: 'no está validado por la liga', noelig: 'no tenía las asistencias mínimas para jugar la liguilla' }[ind]}.`, status: 'abierto', at: Date.now(), by: S.uid || '' });
  });
}
function claimAlerts() {
  const out = [], mine = myTeams().map(t => t.id), wk = 7 * 864e5;
  const open = S.claims.filter(c => c.status === 'abierto').length;
  if (S.admin && open) out.push({ k: 'recl', go: 'reclamos', title: `${open} ${open === 1 ? 'reclamo por resolver' : 'reclamos por resolver'}`, sub: 'Revísalos en Admin › Reclamos' });
  S.claims.forEach(c => {
    const m = mById(c.match);
    if (mine.includes(c.team) && !c.auto && c.status !== 'abierto' && Date.now() - (c.respAt || 0) < wk) out.push({ k: 'recl', m: c.match, title: `Tu reclamo fue ${c.status === 'aceptado' ? 'aceptado' : 'rechazado'}`, sub: `${mlabel(m)} · ${c.resp || ''}` });
    else if (c.auto && c.status === 'abierto' && mine.includes(c.team)) out.push({ k: 'ind', m: c.match, title: `Posible alineación indebida de ${tname(c.against)}`, sub: `${c.player ? pname(c.against, c.player) : 'Un jugador'} ${{ susp: 'jugó estando suspendido', noval: 'jugó sin estar validado', noelig: 'jugó la liguilla sin las asistencias mínimas', noreg: 'no registrado jugó el partido' }[c.ind] || ''}. La liga lo está revisando.` });
    else if (c.auto && c.status === 'abierto' && mine.includes(c.against)) out.push({ k: 'ind', m: c.match, title: 'Reporte de alineación indebida contra tu equipo', sub: `${c.player ? pname(c.against, c.player) : 'Un jugador no registrado'} ${{ susp: 'estaba suspendido', noval: 'no está validado', noelig: 'no tenía las asistencias mínimas', noreg: 'jugó el partido' }[c.ind] || ''}. La liga lo está revisando.` });
  });
  return out;
}
function adjBlock(m) {
  const adj = m.adj || [];
  if (!adj.length && !m.forfeit) return '';
  return `<div class="card" style="margin-top:10px"><b>Ajustes de la liga al resultado</b>${m.forfeit ? `<div class="row small" style="margin-top:4px"><span class="sp">Partido perdido por default: <b>${esc(tname(m.forfeit))}</b> (mínimo 3-0)</span>${S.admin ? `<button class="del" data-act="rmadj" data-m="${esc(m.id)}" data-f="1" aria-label="Quitar ajuste">×</button>` : ''}</div>` : ''}${adj.map(x => `<div class="row small" style="margin-top:4px"><span class="sp">${Number(x.n) > 0 ? '+' : '−'}${Math.abs(Number(x.n))} ${Math.abs(Number(x.n)) === 1 ? 'gol' : 'goles'} a <b>${esc(tname(x.team))}</b> · ${esc(x.why || '')}</span>${S.admin ? `<button class="del" data-act="rmadj" data-m="${esc(m.id)}" data-id="${esc(x.id)}" aria-label="Quitar ajuste">×</button>` : ''}</div>`).join('')}<p class="small mute" style="margin:6px 0 0">Los goleadores no cambian; solo el marcador que cuenta para la tabla.</p></div>`;
}
function claimItem(c, actions) {
  const st = CST[c.status] || CST.abierto, m = mById(c.match);
  return `<div class="claim"><div class="row"><b class="sp">${esc(CLT[c.type] || 'Reclamo')}</b><span class="pill ${st[1]}">${st[0]}</span></div>
  <div class="small mute">${c.auto ? 'Reporte automático de la cédula' : 'Reclamo de ' + esc(tname(c.team))} · ${esc(tsD(c.at || Date.now()))}${actions ? ' · ' + esc(mlabel(m)) : ''}</div>
  <p class="small regl" style="margin:6px 0 0">${esc(c.detail)}</p>
  ${c.resp ? `<p class="small" style="margin:6px 0 0"><b>Respuesta de la liga:</b> ${esc(c.resp)}</p>` : ''}
  ${actions && S.admin ? `<div class="row" style="margin-top:8px">${c.status === 'abierto' ? `<button class="btn pri" data-act="resolve" data-id="${esc(c.id)}">Resolver</button>` : `<button class="btn" data-act="resolve" data-id="${esc(c.id)}">Cambiar resolución</button>`}${m ? `<button class="btn" data-act="match" data-id="${esc(m.id)}">Ver partido</button>` : ''}</div>` : ''}</div>`;
}
function claimBlock(m) {
  const mine = S.admin ? [] : myTeams().filter(t => t.id === m.home || t.id === m.away);
  const list = S.claims.filter(c => c.match === m.id && (S.admin || mine.some(t => t.id === c.team || t.id === c.against))).sort((a, b) => (b.at || 0) - (a.at || 0));
  const open = m.status === 'fin' && C.diffDays(m.date, today()) <= plazo();
  let act = '';
  if (mine.length && m.status === 'fin') act = open ? mine.map(t => `<button class="btn" data-act="claimnew" data-id="${esc(m.id)}" data-team="${esc(t.id)}">Levantar reclamo${mine.length > 1 ? ' (' + esc(t.name) + ')' : ''}</button>`).join('') : `<p class="small mute">El plazo para reclamos (${plazo()} ${plazo() === 1 ? 'día' : 'días'} después del partido) ya cerró.</p>`;
  else if (mine.length && m.status === 'vivo') act = '<p class="small mute">Podrás levantar un reclamo cuando el árbitro finalice el partido.</p>';
  if (!list.length && !act) return '';
  return `<h3 style="margin:16px 0 8px">Reclamos</h3>${list.map(c => claimItem(c, S.admin)).join('')}<div class="row" style="margin-top:8px">${act}</div>`;
}
function aReclamos() {
  const open = S.claims.filter(c => c.status === 'abierto').sort((a, b) => (b.at || 0) - (a.at || 0));
  const done = S.claims.filter(c => c.status !== 'abierto').sort((a, b) => (b.respAt || 0) - (a.respAt || 0)).slice(0, 20);
  return `<h2 style="margin-top:4px">Reclamos</h2><p class="mute" style="margin-top:-4px">Los dueños y delegados pueden reclamar hasta ${plazo()} ${plazo() === 1 ? 'día' : 'días'} después de cada partido. La cédula también reporta sola cuando se registra a un jugador suspendido o no validado.</p>
  ${open.length ? open.map(c => claimItem(c, true)).join('') : '<div class="empty">No hay reclamos por resolver.</div>'}
  ${done.length ? `<details class="more"><summary>Resueltos (${done.length})</summary>${done.map(c => claimItem(c, true)).join('')}</details>` : ''}`;
}
SH.divedit = id => {
  const d = divList().find(x => x.id === id); if (!d) return '';
  const nt = S.allTeams.filter(t => divOf(t) === id).length, nm = S.allMatches.filter(m => divOf(m) === id).length, can = multi() && !nt && !nm;
  return `<h2>División</h2><form class="fg" data-form="divedit" data-id="${esc(id)}"><label class="f">Nombre<input id="dv-name" name="name" maxlength="40" required value="${esc(d.name)}"></label><button class="btn pri">Guardar</button></form>
  <h3 style="margin:18px 0 6px">Borrar división</h3>${can ? `<button class="btn warn" data-act="divdel" data-id="${esc(id)}">Borrar ${esc(d.name)}</button>` : `<p class="small mute">${multi() ? `Para borrarla no debe tener equipos ni partidos (tiene ${nt} y ${nm}).` : 'La liga necesita al menos una división.'}</p>`}`;
};
ACT.divedit = d => openSheet('divedit', d.id);
ACT.divdel = d => ask(`Se borrará la división ${divName(d.id)}.`, () => { const base = clone(S.cfg); base.divs = divList().filter(x => x.id !== d.id); put('config', 'league', base); toast('División borrada'); });
SH.recl = ({ m: mid, team: tid }) => {
  const m = mById(mid); if (!m) return '';
  const [h, a] = C.score(m);
  return `<h2>Levantar reclamo</h2><p class="mute" style="margin-top:-6px">${esc(tname(m.home))} ${h} - ${a} ${esc(tname(m.away))} · ${esc(fmtD(m.date))}</p>
  <form class="fg" data-form="recl" data-m="${esc(mid)}" data-team="${esc(tid)}">
  <label class="f">¿Qué pasó?<select id="rc-type" name="type">${Object.entries(CLT).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
  <label class="f">Explica el reclamo<textarea id="rc-detail" name="detail" rows="4" maxlength="600" required placeholder="Ej. Fueron 7 goles, no 5: faltan los del #9 al 30' y al 41'."></textarea></label>
  <p class="small mute" style="margin:0">La liga revisa la cédula y te responde aquí. El resultado no cambia hasta que la liga acepte el reclamo.</p>
  <button class="btn pri">Enviar a la liga</button></form>`;
};
SH.resolve = id => {
  const c = S.claims.find(x => x.id === id); if (!c) return '';
  const m = mById(c.match);
  const tOpt = m ? `<option value="${esc(m.home)}">${esc(tname(m.home))}</option><option value="${esc(m.away)}">${esc(tname(m.away))}</option>` : '';
  return `<h2>Resolver reclamo</h2>${claimItem(c, false)}
  <form class="fg" data-form="resolve" data-id="${esc(id)}" style="margin-top:12px">
  <label class="f">Decisión<select id="rs-st" name="status"><option value="aceptado" ${c.status === 'aceptado' ? 'selected' : ''}>Aceptar</option><option value="rechazado" ${c.status === 'rechazado' ? 'selected' : ''}>Rechazar</option></select></label>
  <label class="f">Respuesta para los equipos<textarea id="rs-resp" name="resp" rows="3" maxlength="400" required placeholder="Ej. Se revisó la cédula: se corrige el marcador a 7-3.">${esc(c.resp || '')}</textarea></label>
  ${m ? `<details class="more"><summary>Ajustar el resultado (solo si aceptas)</summary>
    <div class="two"><label class="f">Equipo<select id="rs-at" name="adjTeam"><option value="">Sin ajuste</option>${tOpt}</select></label><label class="f">Goles (− resta, + suma)<input id="rs-an" name="adjN" type="number" min="-9" max="9" value="-1"></label></div>
    <label class="f">Partido perdido por default<select id="rs-ff" name="forfeit"><option value="">No</option>${tOpt}</select></label>
    <p class="small mute" style="margin:0">El default deja el marcador mínimo 3-0 para el otro equipo. Para cambiar quién anotó o una tarjeta, corrige la cédula.</p>
    <button type="button" class="btn" data-act="pitar" data-id="${esc(m.id)}">Corregir cédula</button></details>` : ''}
  <button class="btn pri">Guardar resolución</button></form>`;
};
Object.assign(FORM, {
  recl: (v, f) => {
    const m = mById(f.dataset.m); if (!m) return;
    const tid = f.dataset.team, detail = String(v.detail || '').trim().slice(0, 600);
    if (!detail) return toast('Explica el reclamo');
    put('claims', C.uid('c'), { match: m.id, team: tid, against: tid === m.home ? m.away : m.home, type: CLT[v.type] ? v.type : 'otro', detail, status: 'abierto', at: Date.now(), by: S.uid || '' });
    toast('Reclamo enviado a la liga'); openSheet('match', m.id, true);
  },
  resolve: (v, f) => {
    const c = clone(S.claims.find(x => x.id === f.dataset.id)); if (!c) return;
    c.status = v.status === 'rechazado' ? 'rechazado' : 'aceptado'; c.resp = String(v.resp || '').trim().slice(0, 400); c.respAt = Date.now(); c.respBy = S.uid || '';
    put('claims', c.id, c);
    const m0 = mById(c.match);
    if (m0 && c.status === 'aceptado') {
      const m = clone(m0), n = Math.max(-9, Math.min(9, parseInt(v.adjN, 10) || 0));
      let ch = false;
      if (v.adjTeam && n) { m.adj = (m.adj || []).concat({ id: C.uid('a'), team: v.adjTeam, n, why: 'Reclamo: ' + (CLT[c.type] || 'Otro'), claim: c.id }); ch = true; }
      if (v.forfeit) { m.forfeit = v.forfeit; ch = true; }
      if (ch) saveM(m);
    }
    closeSheet(); toast(c.status === 'aceptado' ? 'Reclamo aceptado' : 'Reclamo rechazado');
  }
});

/* ---------- team-owner roster registration ---------- */
const okT = t => !t.st || t.st === 'ok';
const okP = p => !p.st || p.st === 'ok';
const isId = s => /^[\w-]+$/.test(s || '');
const photoSrc = p => p && isId(p.photo) ? '/_blob/' + p.photo : (p && typeof p.photoUrl === 'string' && p.photoUrl.startsWith('blob:') ? p.photoUrl : '');
const avatar = (p, cls) => { const s = photoSrc(p); return s ? `<img class="ava ${cls || ''}" src="${esc(s)}" alt="">` : `<span class="ava none ${cls || ''}">${esc(initials(p && p.name))}</span>`; };
const myTeams = () => S.uid ? S.allTeams.filter(t => (t.owners || []).includes(S.uid)) : [];
const isTeamOwner = () => !S.owner && myTeams().length > 0;
const deadline = () => cfg().cierre || '';
const closed = () => !!deadline() && today() > deadline();
/* registro de jugadores: cierra al jugarse la jornada X; un equipo que llega después puede registrar hasta antes de su tercer partido */
const lateTeam = t => { const X = Number(cfg(divOf(t)).cierreJ) || 0, mine = matchesOf(divOf(t)).filter(m => m.phase === 'R' && m.status !== 'prog' && (m.home === t.id || m.away === t.id)); return { mine, late: !mine.some(m => Number(m.round) <= X) }; };
function rosterClosed(t) {
  if (!t) return closed();
  const did = divOf(t), c = cfg(did), X = Number(c.cierreJ) || 0;
  if (!X) return !!c.cierre && today() > c.cierre;
  if (!matchesOf(did).some(m => m.phase === 'R' && m.status !== 'prog' && Number(m.round) >= X)) return false;
  const { mine, late } = lateTeam(t);
  if (t.prorroga && mine.length < Number(t.prorroga.upto)) return false;
  return late ? mine.length >= 3 : true;
}
/* periodo de gracia: los 2 primeros partidos de un equipo que entró con el torneo empezado */
function inGrace(m, tid) {
  const t = team(tid); if (!t || !m || m.phase !== 'R') return false;
  const did = divOf(t), X = Number(cfg(did).cierreJ) || 0, mine = matchesOf(did).filter(x => x.phase === 'R' && (x.home === tid || x.away === tid)).sort((a, b) => a.round - b.round || C.byWhen(a, b));
  const joinedLate = mine.length && (openMode(did) && Number(mine[0].round) > 1 || X && Number(mine[0].round) > X);
  return !!joinedLate && mine.slice(0, 2).some(x => x.id === m.id);
}
const minJug = t => Number(cfg(divOf(t)).minJug) || 7;
const okCount = t => (t.players || []).filter(okP).length;
const shortRoster = (m, tid) => { const t = team(tid); return !!t && m.phase === 'R' && !inGrace(m, tid) && okCount(t) < minJug(t); };
const activeP = t => (t.players || []).filter(p => p.st !== 'rech');
const lateUsed = t => (t.players || []).filter(p => p.late && p.st !== 'rech').length;
const normN = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
/* un jugador, un equipo: mismo nombre (y fecha de nacimiento, si ambas existen) en otro equipo de la división */
function dupOf(t, p) {
  const n = normN(p.name), dob = (t.dobs || {})[p.id];
  return S.allTeams.filter(o => o.id !== t.id && o.st !== 'rech' && divOf(o) === divOf(t)).find(o => (o.players || []).some(q => q.st !== 'rech' && normN(q.name) === n && (!dob || !(o.dobs || {})[q.id] || (o.dobs || {})[q.id] === dob)));
}
const genCode = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const pendCount = t => (t.players || []).filter(p => p.st === 'pend').length;
const ST = { pend: ['Por validar', 'y'], ok: ['Aprobado', 'ok'], rech: ['Rechazado', 'no'] };
const stPill = p => { const s = ST[p.st || 'ok']; return `<span class="pill ${s[1]}">${s[0]}</span>`; };
async function shrink(file) {
  try {
    const img = await createImageBitmap(file);
    const side = Math.min(img.width, img.height), sx = (img.width - side) / 2, sy = (img.height - side) * 0.3;
    const out = Math.min(640, side), c = document.createElement('canvas'); c.width = out; c.height = out;
    c.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, out, out);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.82));
  } catch (e) { return file; }
}
function deadlineLine(t) {
  const X = t ? Number(cfg(divOf(t)).cierreJ) || 0 : 0;
  if (X) {
    if (rosterClosed(t)) return '<div class="banner">El registro de jugadores ya cerró para tu equipo. Solo la liga puede autorizar altas extraordinarias (máximo 2 por torneo).</div>';
    const reached = matchesOf(divOf(t)).some(m => m.phase === 'R' && m.status !== 'prog' && Number(m.round) >= X), lt = lateTeam(t);
    const pr = t.prorroga && lt.mine.length < Number(t.prorroga.upto);
    return `<p class="small"><b>${pr ? 'La liga te dio prórroga: registra a tus jugadores antes de tu siguiente partido' : reached && lt.late ? `Puedes registrar jugadores hasta antes de tu tercer partido (llevas ${lt.mine.length} jugados)` : 'El registro de jugadores cierra al jugarse la jornada ' + X}</b> <span class="mute">· máximo ${esc(cfg(divOf(t)).maxJug)} jugadores. Después solo la liga puede autorizar altas.</span></p>`;
  }
  if (!deadline()) return '<p class="small mute">La liga no ha fijado fecha de cierre de registros.</p>';
  const dd = C.diffDays(today(), deadline());
  return closed() ? `<div class="banner">El registro de jugadores cerró el ${esc(fmtD(deadline()))}. Solo el administrador puede autorizar altas.</div>` : `<p class="small"><b>Registro abierto hasta el ${esc(fmtD(deadline()))}</b> <span class="mute">(${dd === 0 ? 'hoy es el último día' : 'faltan ' + dd + (dd === 1 ? ' día' : ' días')})</span></p>`;
}
function ownerPanel(t) {
  const ps = (t.players || []).slice().sort((a, b) => a.num - b.num);
  const pend = ps.filter(p => p.st === 'pend').length, rech = ps.filter(p => p.st === 'rech').length;
  return `<div class="card" style="margin-bottom:8px"><div class="row">${crest(t.id, 'lg')}<div class="sp"><div class="small mute">Tu equipo</div><h3>${esc(t.name)}</h3></div>${t.st === 'pend' ? '<span class="pill y">Inscripción en revisión</span>' : t.st === 'rech' ? '<span class="pill no">Inscripción rechazada</span>' : '<span class="pill ok">Inscrito</span>'}</div>
  ${t.st === 'rech' && t.note ? `<p class="small" style="margin:8px 0 0"><b>Motivo:</b> ${esc(t.note)}</p>` : ''}
  ${firstRolLine(t)}
  ${deadlineLine(t)}
  <p class="small mute" style="margin:0">${ps.length} jugadores · ${pend} por validar${rech ? ` · ${rech} rechazados` : ''}. Los aprobados ya no se pueden editar.</p>
  <div class="row" style="margin-top:10px"><button class="btn pri" data-act="oplayer" data-team="${esc(t.id)}" ${rosterClosed(t) || activeP(t).length >= Number(cfg(divOf(t)).maxJug || 99) ? 'disabled' : ''}>+ Agregar jugador</button><button class="btn" data-act="oteam" data-id="${esc(t.id)}">Datos del equipo</button></div></div>
  <div class="list">${ps.map(p => `<div class="prow">${avatar(p)}<div><div style="font-weight:600"><b class="num">${esc(p.num)}</b> ${esc(p.name)}</div>${stPill(p)}${p.st === 'rech' && p.note ? `<div class="small" style="color:var(--red)">${esc(p.note)}</div>` : ''}</div><div class="row" style="gap:6px">${p.st === 'ok' || !p.st ? '' : `<button class="chip" data-act="oplayer" data-team="${esc(t.id)}" data-p="${esc(p.id)}">Editar</button>`}<button class="del" data-act="orm" data-team="${esc(t.id)}" data-p="${esc(p.id)}" aria-label="Dar de baja">×</button></div></div>`).join('') || '<p class="mute">Agrega a tus jugadores con su foto y número. La liga los valida.</p>'}</div>`;
}
function ownerIntro() {
  if (S.owner || !S.write) return '';
  const can = regDivs().length;
  return `<div class="card" style="margin-bottom:8px"><b>¿Eres dueño de un equipo?</b><p class="small mute" style="margin:4px 0 10px">Inscribe tu equipo y registra a tus jugadores con foto. La liga los valida.</p><div class="row">${can ? '<button class="btn pri" data-act="oteam" data-id="">Inscribir mi equipo</button>' : ''}<button class="btn" data-act="claim">Tengo un código de equipo</button></div></div>`;
}
SH.oteam = id => {
  const t = id ? S.allTeams.find(x => x.id === id) : null, locked = t && okT(t) && t.st === 'ok';
  return `<h2>${t ? 'Datos del equipo' : 'Registrar mi equipo'}</h2><form class="fg" data-form="oteam" data-id="${esc(id || '')}">
  <label class="f">Nombre del equipo<input id="o-name" name="name" required maxlength="40" value="${esc(t ? t.name : '')}" ${locked ? 'readonly' : ''}></label>${locked ? '<p class="small mute" style="margin:-6px 0 0">El nombre ya fue aprobado por la liga; para cambiarlo pídeselo al administrador.</p>' : ''}
  <div class="two"><label class="f">Delegado o capitán<input id="o-del" name="delegate" maxlength="40" value="${esc(t ? t.delegate : '')}"></label><label class="f">Teléfono<input id="o-phone" name="phone" type="tel" maxlength="20" value="${esc(t ? t.phone : '')}"></label></div>
  <label class="f" style="max-width:160px">Color<input id="o-color" name="color" type="color" value="${esc(okColor(t && t.color))}"></label>
  <button class="btn pri">${t ? 'Guardar' : 'Enviar a la liga'}</button></form>`;
};
SH.claim = () => `<h2>Código de equipo</h2><p class="mute" style="margin-top:-6px">Pídele a la liga el código de tu equipo y escríbelo aquí.</p><form class="fg" data-form="claim"><label class="f">Código<input id="cl-code" name="code" maxlength="6" required autocapitalize="characters" style="text-transform:uppercase;letter-spacing:.2em"></label><button class="btn pri">Vincular mi equipo</button></form>`;
SH.oplayer = ({ team: tid, p: pid }) => {
  const t = S.allTeams.find(x => x.id === tid), p = pid && t ? (t.players || []).find(x => x.id === pid) : null;
  const admin = S.owner, late = rosterClosed(t) && !p;
  S.opPhoto = null;
  return `<h2>${p ? 'Editar jugador' : 'Agregar jugador'}</h2><form class="fg" data-form="oplayer" data-team="${esc(tid)}" data-p="${esc(pid || '')}">
  <div class="phpick">${avatar(p, 'xl')}<div class="phbtns"><label class="btn pri"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>Tomar foto<input id="op-cam" class="op-photo" type="file" accept="image/*" capture="environment" hidden></label><label class="btn"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 16l5-5 4 4 3-3 4 4"/></svg>Elegir de la galería<input id="op-gal" class="op-photo" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden></label></div></div>
  <p class="small mute" style="margin:-4px 0 0">Foto de frente, con la cara visible. El árbitro la usa para validar la identidad.</p>
  <div class="two"><label class="f">Número<input id="op-num" name="num" type="number" min="0" max="99" required value="${esc(p ? p.num : '')}"></label><label class="f">Nombre y apellido<input id="op-name" name="name" required maxlength="40" value="${esc(p ? p.name : '')}"></label></div>
  <label class="f">Fecha de nacimiento<input id="op-dob" name="dob" type="date" ${admin ? '' : 'required'} value="${esc(p && t.dobs ? t.dobs[p.id] || '' : '')}"></label>
  ${admin && late ? `<label class="f">Motivo del alta extraordinaria (${lateUsed(t)} de 2 usadas)<input id="op-late" name="late" required maxlength="80" placeholder="Ej. sustituye a jugador lesionado"></label><p class="small mute" style="margin:-6px 0 0">Queda marcado como alta extraordinaria en el plantel y en las credenciales, a la vista de todos.</p>` : ''}
  <button class="btn pri" id="op-save">${admin ? 'Guardar jugador aprobado' : 'Enviar a validación'}</button></form>`;
};
SH.reject = ({ team: tid, p: pid }) => `<h2>Rechazar</h2><form class="fg" data-form="reject" data-team="${esc(tid)}" data-p="${esc(pid || '')}"><label class="f">Motivo (lo verá el dueño del equipo)<input id="rj-note" name="note" required maxlength="80" placeholder="${pid ? 'Ej. la foto no muestra la cara' : 'Ej. ya existe un equipo con ese nombre'}"></label><button class="btn warn">Rechazar</button></form>`;
SH.creds = id => {
  const m = mById(id); if (!m) return '';
  const D = derive();
  const can = S.write && !isTeamOwner();
  const side = tid => { const ps = players(tid).slice().sort((a, b) => a.num - b.num), n = ps.filter(p => m.pres && m.pres[p.id]).length; return `<div class="row" style="margin:14px 0 8px"><h3 class="sp" style="margin:0">${esc(tname(tid))}${can ? ` <span class="small mute">· ${n} de ${ps.length} presentes</span>` : ''}</h3>${can && ps.length ? `<button class="chip" data-act="presall" data-m="${esc(m.id)}" data-team="${esc(tid)}">${n === ps.length ? 'Quitar todos' : 'Todos llegaron'}</button>` : ''}</div><div class="creds">${ps.map(p => { const ind = indOf(D, m, p), on = !!(m.pres && m.pres[p.id]); return `<${can ? 'button' : 'div'} class="cred ${ind ? 'bad' : ''} ${on ? 'on' : ''}" ${can ? `data-act="pres" data-m="${esc(m.id)}" data-p="${esc(p.id)}" aria-pressed="${on}"` : ''}>${avatar(p, 'lg')}<b class="num">${esc(p.num)}</b><span>${esc(p.name)}</span>${ind ? `<small>${INDS[ind]}</small>` : !okP(p) ? '<small class="mute">Periodo de gracia</small>' : on ? '<small class="ok">Presente</small>' : ''}${p.late ? `<small class="mute">Alta extra: ${esc(p.late.reason)}</small>` : ''}</${can ? 'button' : 'div'}>`; }).join('') || '<p class="mute">Sin jugadores.</p>'}</div>`; };
  return `<h2>Credenciales</h2><p class="mute" style="margin-top:-6px">${can ? 'Pasa lista antes del partido: cada jugador que llegó se presenta contigo con su nombre y número; compara su foto y tócalo. Cuenta como asistencia aunque no juegue y sirve para poder jugar la liguilla.' : 'Compara cada foto con el jugador.'} Los marcados en rojo no pueden jugar.</p>${side(m.home)}${side(m.away)}`;
};
const saveTeam = t => put('teams', t.id, t);
const findT = id => clone(S.allTeams.find(x => x.id === id));
Object.assign(ACT, {
  oteam: d => openSheet('oteam', d.id),
  claim: () => openSheet('claim'),
  oplayer: d => openSheet('oplayer', { team: d.team, p: d.p || '' }),
  orm: d => ask('El jugador se da de baja del plantel.' + (rosterClosed(team(d.team)) ? ' Como el registro ya cerró, no podrás agregar a otro sin autorización de la liga.' : ''), () => { const t = findT(d.team); t.players = (t.players || []).filter(p => p.id !== d.p); saveTeam(t); if (S.owner) openSheet('team', t.id); }),
  okp: d => { const t = findT(d.team); const p = t.players.find(x => x.id === d.p); if (p) { p.st = 'ok'; delete p.note; p.okAt = Date.now(); } saveTeam(t); openSheet('team', t.id); },
  okall: d => { const t = findT(d.team); (t.players || []).forEach(p => { if (p.st === 'pend') { p.st = 'ok'; delete p.note; p.okAt = Date.now(); } }); saveTeam(t); toast('Plantel aprobado'); openSheet('team', t.id); },
  rejp: d => openSheet('reject', { team: d.team, p: d.p || '' }),
  okteam: d => { const t = findT(d.id); t.st = 'ok'; delete t.note; saveTeam(t); toast('Equipo aprobado'); openSheet('team', t.id); },
  gencode: d => { const t = findT(d.id); t.code = genCode(); saveTeam(t); openSheet('team', t.id); },
  copycode: async d => { try { await navigator.clipboard.writeText(d.code); toast('Código copiado'); } catch (e) { toast('Código: ' + d.code); } },
  creds: d => openSheet('creds', d.id, true),
  presall: d => { const m = clone(mById(d.m)); if (!m) return; m.pres = m.pres || {}; const ps = players(d.team), all = ps.every(p => m.pres[p.id]); ps.forEach(p => { if (all) delete m.pres[p.id]; else m.pres[p.id] = 1; }); put('matches', m.id, m); },
  pres: d => { const m = clone(mById(d.m)); if (!m) return; m.pres = m.pres || {}; if (m.pres[d.p]) delete m.pres[d.p]; else m.pres[d.p] = 1; put('matches', m.id, m); }
});
Object.assign(FORM, {
  oteam: (v, f) => {
    const id = f.dataset.id, name = v.name.trim();
    if (S.allTeams.some(x => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) return toast('Ya existe un equipo con ese nombre');
    const t = id ? findT(id) : { id: C.uid('t'), players: [], st: 'pend', owners: [S.uid || 'demo'], code: genCode() };
    if (!(id && t.st === 'ok')) t.name = name;
    Object.assign(t, { delegate: v.delegate.trim(), phone: v.phone.trim(), color: okColor(v.color) });
    if (t.st === 'rech') { t.st = 'pend'; delete t.note; }
    saveTeam(t); closeSheet();
    if (!id) { if (!S.favs.includes(t.id)) { S.favs = S.favs.concat(t.id); saveFavs(); } toast('Equipo enviado a la liga. Ya puedes agregar jugadores'); } else toast('Datos guardados');
  },
  claim: v => {
    const code = String(v.code || '').trim().toUpperCase(), t0 = S.allTeams.find(x => String(x.code || '').toUpperCase() === code && code.length === 6);
    if (!t0) return toast('Código no encontrado. Revisa con la liga');
    const t = clone(t0); t.owners = [...new Set((t.owners || []).concat(S.uid || 'demo'))];
    saveTeam(t); closeSheet(); if (!S.favs.includes(t.id)) { S.favs = S.favs.concat(t.id); saveFavs(); }
    toast(`Ahora administras el plantel de ${t.name}`);
  },
  oplayer: async (v, f) => {
    const tid = f.dataset.team, pid = f.dataset.p, admin = S.owner;
    const t = findT(tid); if (!t) return;
    if (!admin && rosterClosed(t) && !pid) return toast('El registro de jugadores ya cerró');
    if (!pid && activeP(t).length >= Number(cfg(divOf(t)).maxJug || 99)) return toast(`El tope es de ${cfg(divOf(t)).maxJug} jugadores por equipo`);
    if (admin && rosterClosed(t) && !pid && lateUsed(t) >= 2) return toast('Este equipo ya usó sus 2 altas extraordinarias');
    t.players = t.players || [];
    const num = Number(v.num), name = v.name.trim();
    if (t.players.some(p => p.id !== pid && Number(p.num) === num)) return toast('Ese número ya está ocupado en tu equipo');
    const btn = $('#op-save'); if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
    let photo = '', photoUrl = '';
    if (S.opPhoto) {
      if (CAP.assets) { try { photo = (await CAP.assets.upload(S.opPhoto)).id; } catch (e) { toast('No se pudo subir la foto; intenta de nuevo'); if (btn) { btn.disabled = false; btn.textContent = 'Reintentar'; } return; } }
      else photoUrl = URL.createObjectURL(S.opPhoto);
    }
    const t2 = findT(tid); t2.players = t2.players || [];
    let p = pid ? t2.players.find(x => x.id === pid) : null;
    if (p && okP(p) && p.st === 'ok' && !admin) return toast('Este jugador ya fue aprobado; no se puede editar');
    if (!p) { p = { id: C.uid('p') }; t2.players.push(p); }
    Object.assign(p, { name, num });
    if (/^\d{4}-\d{2}-\d{2}$/.test(v.dob || '')) { t2.dobs = Object.assign({}, t2.dobs || {}, { [p.id]: v.dob }); }
    if (photo) { p.photo = photo; delete p.photoUrl; } else if (photoUrl) p.photoUrl = photoUrl;
    if (admin) { p.st = 'ok'; delete p.note; if (v.late) p.late = { reason: v.late.trim(), at: Date.now() }; }
    else { p.st = 'pend'; delete p.note; }
    if (!admin && !p.photo && !p.photoUrl) toast('Guardado sin foto: la liga puede pedírtela');
    S.opPhoto = null; saveTeam(t2);
    if (admin) openSheet('team', tid); else { closeSheet(); toast('Jugador enviado a validación'); }
  },
  reject: (v, f) => {
    const t = findT(f.dataset.team), pid = f.dataset.p, note = v.note.trim();
    if (pid) { const p = t.players.find(x => x.id === pid); if (p) { p.st = 'rech'; p.note = note; } }
    else { t.st = 'rech'; t.note = note; }
    saveTeam(t); toast('Rechazado'); openSheet('team', t.id);
  }
});
document.addEventListener('change', async e => {
  if (!e.target.classList || !e.target.classList.contains('op-photo') || !e.target.files || !e.target.files[0]) return;
  const blob = await shrink(e.target.files[0]); S.opPhoto = blob;
  const box = document.querySelector('.phpick .ava'); if (!box) return;
  if (!blob || blob === e.target.files[0] && !/^image\/(jpeg|png|webp)$/.test(blob.type)) { S.opPhoto = null; toast('No se pudo leer esa foto. Prueba con otra o tómala con la cámara'); return; }
  const img = document.createElement('img'); img.className = 'ava xl'; img.alt = ''; img.src = URL.createObjectURL(blob); box.replaceWith(img);
});

/* ---------- extras: sanctions, notes, csv, share image ---------- */
SH.sanc = ({ team: tid, p: pid }) => `<h2>Sancionar a ${esc(pname(tid, pid))}</h2><p class="mute" style="margin-top:-6px">Se suma a las suspensiones automáticas y aplica a los siguientes partidos de ${esc(tname(tid))} desde hoy.</p><form class="fg" data-form="sanc" data-team="${esc(tid)}" data-p="${esc(pid)}"><div class="two"><label class="f">Partidos<input id="sc-games" name="games" type="number" min="1" max="20" value="1" required></label><label class="f">Motivo<input id="sc-reason" name="reason" maxlength="60" required placeholder="Ej. agresión al árbitro"></label></div><button class="btn warn">Aplicar sanción</button></form>`;
SH.notes = () => { const m = curM(); return m ? `<h2>Incidencias</h2><form class="fg" data-form="notes"><label class="f">Describe lo ocurrido<textarea id="in-text" name="notes" rows="6" maxlength="1500">${esc(m.notes || '')}</textarea></label><button class="btn pri">Guardar</button></form>` : ''; };
const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function csvFor(k) {
  const D = derive();
  if (k === 'tabla') return [['Lugar', 'Equipo', 'PJ', 'G', 'E', 'P', 'GF', 'GC', 'DG', 'Pts']].concat(D.st.map((r, i) => [i + 1, r.name, r.pj, r.g, r.e, r.p, r.gf, r.gc, r.dg, r.pts]));
  if (k === 'goles') return [['Jugador', 'Equipo', 'Goles', 'Amarillas', 'Rojas']].concat(Object.entries(D.ps).filter(([, r]) => r.gol || r.am || r.roja).sort((x, y) => y[1].gol - x[1].gol).map(([pid, r]) => [pname(r.team, pid), tname(r.team), r.gol || 0, r.am || 0, r.roja || 0]));
  if (k === 'pagos') return [['Fecha', 'Equipo', 'Concepto', 'Monto', 'Método', 'Nota']].concat(S.payments.slice().sort((x, y) => (x.date || '').localeCompare(y.date || '')).map(p => [p.date, tname(p.team), p.concept, p.amount, p.method, p.note]));
  return [['Equipo', 'Número', 'Jugador', 'Estado', 'Alta tardía']].concat(S.allTeams.flatMap(t => (t.players || []).map(p => [t.name, p.num, p.name, (ST[p.st || 'ok'] || ST.ok)[0], p.late ? p.late.reason : ''])));
}
async function saveFile(filename, data) {
  if (!CAP.dl) return toast('Descargar archivos no está disponible en esta vista');
  try { await CAP.dl.save({ filename, data }); toast('Archivo listo'); } catch (e) { if (!e || e.code !== 'declined') toast('No se pudo descargar el archivo'); }
}
async function shareImage(m) {
  const W = 1080, c = document.createElement('canvas'); c.width = W; c.height = W; const g = c.getContext('2d');
  try { await document.fonts.ready; } catch (e) {}
  for (let i = 0; i < 10; i++) { g.fillStyle = i % 2 ? '#0e7843' : '#0b6b3a'; g.fillRect(i * 108, 0, 108, W); }
  g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 6; g.beginPath(); g.arc(W / 2, W / 2 + 40, 190, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, W); g.stroke();
  const [h, a] = C.score(m), F = (s, w) => `${w || 700} ${s}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
  g.textAlign = 'center'; g.fillStyle = '#ffffff';
  g.font = F(54); g.fillText(cfg().name, W / 2, 110);
  g.font = F(36, 600); g.fillStyle = 'rgba(255,255,255,.85)'; g.fillText(`${m.phase === 'R' ? 'Jornada ' + m.round : PH[m.phase]} · ${fmtD(m.date)} · ${m.field}`, W / 2, 162);
  const side = (tid, x) => { const t = team(tid) || {}; g.fillStyle = okColor(t.color); g.beginPath(); g.arc(x, 420, 110, 0, Math.PI * 2); g.fill(); g.lineWidth = 10; g.strokeStyle = '#ffffff'; g.stroke(); g.fillStyle = '#ffffff'; g.font = F(84); g.fillText(initials(t.name), x, 450); g.font = F(50); const nm = String(t.name || ''); g.fillText(nm.length > 18 ? nm.slice(0, 17) + '…' : nm, x, 590); };
  side(m.home, 250); side(m.away, 830);
  g.font = F(200); g.fillStyle = '#ffffff'; g.fillText(`${h}-${a}`, W / 2, 490);
  g.font = F(38, 600); g.fillStyle = '#ffc928'; g.fillText(m.pen ? `Ganó en penales ${tname(m.pen === 'h' ? m.home : m.away)}` : 'Final', W / 2, 560);
  const goals = tid => (m.events || []).filter(e => e.t === 'gol' && e.team === tid).sort((x, y) => x.min - y.min).slice(0, 6).map(e => `${e.player ? pname(tid, e.player) : 'Gol'}${e.min ? ' ' + e.min + "'" : ''}`);
  g.font = F(36, 600); g.fillStyle = '#ffffff';
  goals(m.home).forEach((s, i) => g.fillText(s, 250, 680 + i * 46)); goals(m.away).forEach((s, i) => g.fillText(s, 830, 680 + i * 46));
  g.font = F(30, 600); g.fillStyle = 'rgba(255,255,255,.8)'; g.fillText(cfg().season || '', W / 2, 1030);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  if (blob) saveFile(`resultado-${slug(tname(m.home))}-vs-${slug(tname(m.away))}.png`, blob);
}
Object.assign(ACT, {
  sanc: d => openSheet('sanc', { team: d.team, p: d.p }),
  rmsanc: d => ask('Se quita la sanción de la liga. Las suspensiones automáticas no cambian.', () => del('sanctions', d.id)),
  notes: () => openSheet('notes'),
  csv: d => { const rows = csvFor(d.k); saveFile(`${slug(cfg().name)}-${d.k}.csv`, '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n')); },
  share: d => { const m = mById(d.id); if (m) shareImage(m); }
});
Object.assign(FORM, {
  sanc: (v, f) => { put('sanctions', C.uid('s'), { team: f.dataset.team, player: f.dataset.p, games: Math.max(1, Math.min(20, Number(v.games) || 1)), reason: v.reason.trim(), date: today(), at: Date.now() }); toast('Sanción aplicada'); openSheet('team', f.dataset.team); },
  notes: v => { const m = clone(curM()); if (!m) return; m.notes = String(v.notes || '').trim().slice(0, 1500); saveM(m); closeSheet(); toast('Incidencias guardadas'); }
});

/* ---------- ficha de la liga, inscripción abierta y rol semanal ---------- */
/* divisiones que aceptan equipos: rol abierto con jornadas por jugar, o calendario fijo aún sin generar */
const regDivs = () => S.cfg && S.cfg.inscAbiertas === false ? [] : divList().filter(d => { const c = cfg(d.id); if (c.modo === 'abierto') return !!C.openState(matchesOf(d.id), c).next; return !matchesOf(d.id).some(m => m.phase === 'R'); });
function divFacts(did) {
  const c = cfg(did), open = c.modo === 'abierto', st = C.openState(matchesOf(did), c);
  const fee = open ? C.lateFee(matchesOf(did), c) : Number(c.fee) || 0;
  return { c, open, st, fee, when: `${dayName(c)}s · ${c.slots.join(', ')} · ${c.fields.join(', ')}` };
}
function infoCard() {
  if (!S.cfg) return '';
  const c = cfg(), f = divFacts(S.div), lg = S.cfg;
  const rows = [
    ['Cuándo', `${f.when}`],
    lg.address && ['Dónde', `${esc(lg.address)} · <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lg.address)}" target="_blank" rel="noopener">Ver mapa</a>`],
    ['Cuotas', `Inscripción ${money(c.fee)}${f.open && f.fee !== Number(c.fee) ? ` (hoy ${money(f.fee)} por las jornadas que faltan)` : ''} · arbitraje ${money(c.refFee)} por partido`],
    f.open ? ['Torneo', `${f.st.last ? 'Va en la jornada ' + f.st.last + ' de ' + f.st.total : f.st.total + ' jornadas desde el ' + esc(fmtD(c.startDate))} · después, liguilla con los primeros ${Number(c.playoffTeams) >= 8 ? 8 : 4}`] : ['Torneo', `Inicia el ${esc(fmtD(c.startDate))} · liguilla con los primeros ${Number(c.playoffTeams) >= 8 ? 8 : 4}`],
    lg.premios && ['Premios', esc(lg.premios)],
    lg.whatsapp && ['Contacto', `<a href="https://wa.me/${esc((lg.whatsapp.length === 10 ? '52' : '') + lg.whatsapp.replace(/\D/g, ''))}" target="_blank" rel="noopener">WhatsApp de la liga</a>`]
  ].filter(Boolean);
  const can = regDivs().some(d => d.id === S.div) && !isTeamOwner();
  return `<details class="card info" ${S.admin || myTeams().length ? '' : 'open'}><summary><b>Información de la liga${multi() ? ' · ' + esc(divName(S.div)) : ''}</b>${can ? ' <span class="pill ok">Inscripciones abiertas</span>' : ''}</summary>
  <dl class="facts">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
  <div class="row">${can ? '<button class="btn pri" data-act="inscribir">Inscribir mi equipo</button>' : ''}<button class="btn" data-act="shareleague">Compartir la liga</button></div></details>`;
}
function firstRolLine(t) {
  const did = divOf(t); if (!openMode(did)) return '';
  const st = ostate(did), plays = matchesOf(did).some(m => m.home === t.id || m.away === t.id);
  if (t.st === 'pend') return `<p class="small" style="margin:8px 0 0"><b>Paga ${money(t.fee !== undefined ? t.fee : C.lateFee(matchesOf(did), cfg(did)))} a la liga.</b> ${S.cfg.pagoInfo ? esc(S.cfg.pagoInfo) + '. ' : ''}<span class="mute">Cuando confirme tu pago entrarás al rol${st.next ? ` de la jornada ${st.next}, que se publica el ${esc(fmtD(st.pubDate))}` : ''}.</span></p>`;
  if (t.st === 'ok' && !plays && st.next) return `<p class="small" style="margin:8px 0 0"><b>Tu primer partido se publica el ${esc(fmtD(st.pubDate))}</b> <span class="mute">(jornada ${st.next}, ${esc(fmtD(st.playDate))}). Te llegará por correo y lo verás en Partidos.</span></p>`;
  return '';
}
SH.oteam = id => {
  const t = id ? S.allTeams.find(x => x.id === id) : null, locked = t && okT(t) && t.st === 'ok';
  const ds = t ? [] : regDivs(), sel = ds.some(d => d.id === S.div) ? S.div : (ds[0] || {}).id;
  const pickDiv = ds.length ? `<fieldset class="f divpick"><legend>¿En qué liga quieres jugar?</legend>${ds.map(d => { const f = divFacts(d.id); return `<label class="chk"><input type="radio" name="div" value="${esc(d.id)}" ${d.id === sel ? 'checked' : ''} required><span class="sp"><b>${esc(multi() ? d.name : S.cfg.name)}</b><span class="small mute" style="display:block">${f.when}</span><span class="small" style="display:block">Inscripción ${money(f.fee)}${f.open && f.st.last ? ` · va en la jornada ${f.st.last} de ${f.st.total}: jugarías hasta ${f.st.total - f.st.last} partidos` : ''}</span></span></label>`; }).join('')}</fieldset>
  <p class="small mute" style="margin:-4px 0 0">Si llegas con el torneo empezado, todos tus partidos cuentan y entras a la liguilla si tus puntos te alcanzan.</p>` : '';
  return `<h2>${t ? 'Datos del equipo' : 'Inscribir mi equipo'}</h2><form class="fg" data-form="oteam" data-id="${esc(id || '')}">
  ${pickDiv}
  <label class="f">Nombre del equipo<input id="o-name" name="name" required maxlength="40" value="${esc(t ? t.name : '')}" ${locked ? 'readonly' : ''}></label>${locked ? '<p class="small mute" style="margin:-6px 0 0">El nombre ya fue aprobado por la liga; para cambiarlo pídeselo al administrador.</p>' : ''}
  <div class="two"><label class="f">Delegado o capitán<input id="o-del" name="delegate" maxlength="40" value="${esc(t ? t.delegate : '')}"></label><label class="f">Teléfono<input id="o-phone" name="phone" type="tel" maxlength="20" value="${esc(t ? t.phone : '')}"></label></div>
  <label class="f" style="max-width:160px">Color<input id="o-color" name="color" type="color" value="${esc(okColor(t && t.color))}"></label>
  <button class="btn pri">${t ? 'Guardar' : 'Inscribir equipo'}</button></form>`;
};
SH.inscrito = id => {
  const t = team(id); if (!t) return '';
  const did = divOf(t), st = ostate(did), open = openMode(did);
  return `<h2>Equipo inscrito</h2><p><b>${esc(t.name)}</b>${multi() ? ' en ' + esc(divName(did)) : ''}.</p>
  <ol class="steps"><li><b>Paga ${money(t.fee !== undefined ? t.fee : cfg(did).fee)}</b> a la liga.${S.cfg.pagoInfo ? ' ' + esc(S.cfg.pagoInfo) + '.' : ''}</li>
  <li>La liga confirma tu pago y aprueba tu equipo.</li>
  <li>${open && st.next ? `Entras al rol de la jornada ${st.next}, que se publica el <b>${esc(fmtD(st.pubDate))}</b>. Te llegará por correo y lo verás en Partidos.` : 'Entras al calendario del torneo.'}</li>
  <li>Mientras tanto, registra a tus jugadores con foto en Mi equipo.</li></ol>
  <button class="btn pri" data-act="close">Entendido</button>`;
};
SH.payok = id => {
  const t = team(id); if (!t) return '';
  const did = divOf(t), amt = t.fee !== undefined ? t.fee : (openMode(did) ? C.lateFee(matchesOf(did), cfg(did)) : cfg(did).fee);
  return `<h2>Confirmar pago</h2><p class="mute" style="margin-top:-6px">${esc(t.name)} queda aprobado y se registra el pago de su inscripción.</p><form class="fg" data-form="payok" data-id="${esc(id)}">
  <div class="two"><label class="f">Monto ($)<input id="po-amt" name="amount" type="number" min="0" required value="${esc(amt)}"></label><label class="f">Método<select id="po-method" name="method"><option>Transferencia</option><option>Efectivo</option><option>Tarjeta</option></select></label></div>
  <button class="btn pri">Confirmar y aprobar</button></form>`;
};
Object.assign(ACT, {
  inscribir: () => { if (!S.write && typeof PUB !== 'undefined' && PUB) return PUB.login(); openSheet('oteam', ''); },
  shareleague: async () => { const url = location.origin + location.pathname, text = (S.cfg && S.cfg.name ? S.cfg.name + ': ' : '') + 'tabla, partidos e inscripciones'; try { if (navigator.share) return await navigator.share({ title: S.cfg.name, text, url }); await navigator.clipboard.writeText(url); toast('Enlace copiado'); } catch (e) {} },
  payok: d => openSheet('payok', d.id),
  prorroga: d => { const t = findT(d.id); if (!t) return; ask(`${t.name} podrá registrar jugadores hasta antes de su siguiente partido. Lleva ${t.prorrogas || 0} de ${cfg(divOf(t)).maxProrroga} prórrogas.`, () => { const t2 = findT(d.id); t2.prorroga = { upto: lateTeam(t2).mine.length + 1, at: Date.now() }; t2.prorrogas = (t2.prorrogas || 0) + 1; saveTeam(t2); toast('Prórroga dada'); if (S.sheet && S.sheet.kind === 'team') openSheet('team', t2.id); }, { title: 'Dar prórroga', yes: 'Dar prórroga' }); },
  pubnow: () => { const st = ostate(); ask(`Se publica el rol de la jornada ${st.next} con los ${S.teams.length} equipos aprobados. Los que se aprueben después entran a la siguiente.`, () => publishRound(S.div), { title: 'Publicar rol', yes: 'Publicar ahora' }); }
});
Object.assign(FORM, {
  oteam: (v, f) => {
    const id = f.dataset.id, name = v.name.trim();
    if (S.allTeams.some(x => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) return toast('Ya existe un equipo con ese nombre');
    let t;
    if (id) t = findT(id);
    else {
      const did = v.div && divList().some(d => d.id === v.div) ? v.div : S.div;
      if (!regDivs().some(d => d.id === did)) return toast('Esa liga no tiene inscripciones abiertas');
      const em = window.CPLAT && CPLAT.session && CPLAT.session.user ? CPLAT.session.user.email : '';
      t = { id: C.uid('t'), div: did, players: [], st: 'pend', owners: [S.uid || 'demo'], code: genCode(), fee: divFacts(did).fee, at: Date.now() };
      if (em) t.email = em;
    }
    if (!(id && t.st === 'ok')) t.name = name;
    Object.assign(t, { delegate: v.delegate.trim(), phone: v.phone.trim(), color: okColor(v.color) });
    if (t.st === 'rech') { t.st = 'pend'; delete t.note; }
    saveTeam(t);
    if (!id) { if (!S.favs.includes(t.id)) { S.favs = S.favs.concat(t.id); saveFavs(); } setDiv(t.div); notify('inscripcion', { team: t.id }); openSheet('inscrito', t.id); } else { closeSheet(); toast('Datos guardados'); }
  },
  payok: async (v, f) => {
    const t = findT(f.dataset.id); if (!t) return;
    const amt = Math.max(0, Number(v.amount) || 0);
    t.st = 'ok'; delete t.note; t.fee = amt; saveTeam(t);
    if (amt) await put('payments', C.uid('pay'), { team: t.id, concept: 'Inscripción', amount: amt, date: today(), method: v.method, note: '' });
    const st = ostate(divOf(t)); closeSheet();
    toast(openMode(divOf(t)) && st.next ? `Aprobado: entra al rol de la jornada ${st.next} (${fmtD(st.pubDate)})` : 'Pago confirmado y equipo aprobado');
    notify('pago', { team: t.id, amount: amt });
  }
});
/* publica la jornada siguiente de una división con rol abierto */
const pubLock = {};
async function publishRound(did) {
  const c = cfg(did), st = C.openState(matchesOf(did), c), T = teamsOf(did);
  if (!st.next || T.length < 2) return false;
  const k = did + ':' + st.next; if (pubLock[k]) return false; pubLock[k] = 1;
  const busy = new Set(S.allMatches.filter(m => divOf(m) !== did).map(m => m.date + '|' + m.time + '|' + m.field));
  const ms = C.buildRound(T, matchesOf(did), c, st.next, busy).map(m => (m.div = did, m));
  await putMany('matches', ms); S.round = null;
  toast(`Rol de la jornada ${st.next}${multi() ? ' de ' + divName(did) : ''} publicado`);
  notify('rol', { div: did, round: st.next });
  return true;
}
/* respaldo en la app: si nadie lo publicó en el servidor, lo publica el administrador al abrir */
function autoRol() {
  if (!S.admin || !S.loaded || !S.cfg) return;
  /* en la versión pública lo publica el servidor ese día; la app solo lo hace si se le pasó un día */
  const late = st => window.CPLAT ? today() > st.pubDate : today() >= st.pubDate;
  divList().forEach(d => { const c = cfg(d.id); if (c.modo !== 'abierto') return; const st = C.openState(matchesOf(d.id), c); if (st.next && late(st)) publishRound(d.id); });
}
function route() { const h = (location.hash || '').slice(1); S.view = LABEL[h] ? h : 'tabla'; closeSheet(); render(); }
window.addEventListener('hashchange', route);

/* ---------- boot ---------- */
function demo() {
  const d = C.sample(today());
  Object.assign(S, { demo: true, loaded: true, uid: 'demo-user', sanctions: [], cfg: d.cfg, allTeams: d.teams, allMatches: d.matches, payments: d.payments, refs: d.refs, owner: true, admin: true, write: true });
  try { S.favs = JSON.parse(localStorage.getItem(LS) || 'null') || ['t3']; } catch (e) { S.favs = ['t3']; }
  render();
}
async function boot() {
  route();
  const cl = window.claude;
  if (!cl || !cl.use) return demo();
  initCaps(cl);
  const [dbx, user] = await Promise.all([cl.use('db').catch(() => null), cl.use('user').catch(() => null)]);
  if (!dbx) return demo();
  db = dbx;
  if (user) {
    try {
      S.owner = !!(await user.isOwner());
      S.admin = S.owner;
      const cw = await user.can('data.write');
      S.write = cw === null || cw === undefined ? true : !!cw;
      S.uid = await user.id();
    } catch (e) { S.write = true; }
  } else { S.admin = true; S.write = true; }
  loadFavs(); subscribe(); render();
}
boot();
}
