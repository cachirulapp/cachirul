/* ---------- extensiones de la versión pública (se insertan dentro de la app) ---------- */
const PUB = window.CPLAT;
const canRef = () => S.admin || (window.__roles || []).includes('referee');
FORM.claim = async v => {
  const code = String(v.code || '').trim().toUpperCase();
  if (code.length !== 6) return toast('El código tiene 6 letras y números');
  try {
    const tid = await PUB.claimTeam(code); closeSheet();
    if (!S.favs.includes(tid)) { S.favs = S.favs.concat(tid); saveFavs(); }
    toast(`Ahora administras el plantel de ${tname(tid)}`);
  } catch (e) { toast(e.message || 'Código no válido'); }
};
ACT.plogin = () => PUB.login();
function loginCard() {
  return `<div class="card" style="margin-bottom:8px"><b>¿Eres dueño de equipo, delegado o árbitro?</b><p class="small mute" style="margin:4px 0 10px">Entra con tu correo para registrar tu equipo, subir jugadores o pitar partidos. Para ver la tabla y los partidos no necesitas cuenta.</p><button class="btn pri" data-act="plogin">Entrar</button></div>`;
}
/* acceso: código de árbitros, administradores y árbitros con cuenta */
const ROLE = { admin: 'Administrador', referee: 'Árbitro' };
let MEM = null, memBusy = false, CODES = null, codesSub = false;
function loadAccess() {
  if (!codesSub && db) { codesSub = true; db.doc('leaguepriv/codes').onSnapshot(s => { CODES = s.exists ? s.data() : {}; render(); }, () => {}); }
  if (!MEM && !memBusy) { memBusy = true; PUB.members().then(m => { MEM = m; memBusy = false; render(); }, () => { memBusy = false; }); }
}
function accessCard() {
  if (!S.admin || !PUB || !PUB.league) return '';
  loadAccess();
  const code = CODES && CODES.ref;
  const me = S.uid;
  return `<h2>Acceso a la liga</h2>
  <p class="mute" style="margin-top:-4px">Los aficionados ven todo sin cuenta en <b>cachirul.com.mx/${esc(PUB.league.slug)}</b>. Los dueños entran con el código de su equipo y los árbitros con el código de árbitros.</p>
  <div class="card"><b>Código para árbitros</b><p class="small mute" style="margin:2px 0 8px">Cada árbitro entra con su correo, toca su inicial arriba → "Soy árbitro de esta liga" y escribe este código.</p>
  ${code ? `<div class="row"><span class="code">${esc(code)}</span><button class="chip" data-act="copycode" data-code="${esc(code)}">Copiar</button><button class="chip" data-act="refcode">Cambiar código</button></div>` : '<button class="btn" data-act="refcode">Generar código</button>'}</div>
  <h3 style="margin:16px 0 8px">Personas con acceso</h3>
  ${MEM ? `<div class="list">${MEM.map(m => `<div class="prow" style="grid-template-columns:minmax(0,1fr) auto"><div><div style="font-weight:600">${esc(m.name || m.email || 'Sin nombre')}</div><div class="small mute">${esc(ROLE[m.role] || m.role)}${m.email && m.name ? ' · ' + esc(m.email) : ''}</div></div>${m.user_id !== me ? `<button class="del" data-act="rmmem" data-u="${esc(m.user_id)}" data-r="${esc(m.role)}" aria-label="Quitar acceso">×</button>` : '<span class="small mute">Tú</span>'}</div>`).join('')}</div>` : '<p class="mute">Cargando…</p>'}
  <button class="btn" data-act="addadm" style="margin-top:10px">+ Agregar administrador</button>`;
}
ACT.refcode = () => { db.doc('leaguepriv/codes').set(Object.assign({}, CODES || {}, { ref: genCode() })).then(() => toast('Código de árbitros listo'), onErr); };
ACT.rmmem = d => ask(`Se quitará el acceso de ${ROLE[d.r] || d.r} a esta persona.`, async () => { try { await PUB.removeMember(d.u, d.r); MEM = null; toast('Acceso quitado'); render(); } catch (e) { toast(e.message); } });
ACT.addadm = () => openSheet('addadm');
SH.addadm = () => `<h2>Agregar administrador</h2><p class="mute" style="margin-top:-6px">La persona debe haber entrado una vez a Cachirul con su correo.</p><form class="fg" data-form="addadm"><label class="f">Correo<input id="aa-email" name="email" type="email" required></label><button class="btn pri">Agregar</button></form>`;
FORM.addadm = async v => { try { await PUB.addAdmin(v.email); MEM = null; closeSheet(); toast('Administrador agregado'); } catch (e) { toast(e.message); } };
/* paso extra en la guía del administrador: código de árbitros */
function guideExtra() {
  if (!S.admin || !PUB || !PUB.league) return [];
  loadAccess();
  return [{ done: !!(CODES && CODES.ref), t: 'Genera el código de árbitros', h: 'Un solo código para todos tus árbitros. Lo copias en Ajustes › Acceso a la liga y se lo mandas por WhatsApp.', b: '<button class="btn pri" data-act="refcode">Generar código</button>' }];
}
/* correos: inscripción, pago confirmado y rol publicado desde la app */
function pubNotify(ev, data) {
  if (!PUB || !PUB.league || !PUB.session) return;
  setTimeout(() => fetch('/api/notify', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + PUB.session.access_token }, body: JSON.stringify({ league: PUB.league.id, ev, data }) }).catch(() => {}), 2500);
}
/* vuelve a pintar cuando llegan los enlaces firmados de las fotos */
window.CACHIRUL_RERENDER = () => { try { render(); } catch (e) {} };
