// Utilidades del servidor: Supabase con la llave de servicio y correos con Resend.
// Variables en Vercel: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY. Opcional: MAIL_FROM, SITE_URL.
import Core from './_core.js';
export { Core };
const env = () => process.env;
export const ready = () => !!(env().SUPABASE_URL && env().SUPABASE_SERVICE_ROLE_KEY);
const H = () => ({ apikey: env().SUPABASE_SERVICE_ROLE_KEY, authorization: 'Bearer ' + env().SUPABASE_SERVICE_ROLE_KEY, 'content-type': 'application/json' });
export async function rest(path, opt = {}) {
  const r = await fetch(`${env().SUPABASE_URL}/rest/v1/${path}`, Object.assign({ headers: Object.assign(H(), opt.headers || {}) }, opt));
  if (!r.ok) throw new Error('supabase ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.status === 204 || opt.method === 'POST' ? null : r.json();
}
export const docs = async (league, col) => (await rest(`docs?league_id=eq.${league}&col=eq.${col}&select=id,body`)).map(d => Object.assign({}, d.body, { id: d.id }));
export const putDocs = (league, col, rows) => rows.length ? rest('docs', { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify(rows.map(r => { const b = Object.assign({}, r); delete b.id; return { league_id: league, col, id: r.id, body: b }; })) }) : null;
export async function upsertDoc(league, col, id, body) {
  return rest('docs?on_conflict=league_id,col,id', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([{ league_id: league, col, id, body }]) });
}
export const admins = async league => (await rest(`members?league_id=eq.${league}&role=eq.admin&select=email`)).map(m => m.email).filter(Boolean);
export async function userEmail(id) {
  const r = await fetch(`${env().SUPABASE_URL}/auth/v1/admin/users/${id}`, { headers: H() }).catch(() => null);
  if (!r || !r.ok) return '';
  return ((await r.json()) || {}).email || '';
}
export async function caller(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  const r = await fetch(`${env().SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env().SUPABASE_ANON_KEY || env().SUPABASE_SERVICE_ROLE_KEY, authorization: auth } }).catch(() => null);
  return r && r.ok ? r.json() : null;
}
export const isAdmin = async (league, uid) => (await rest(`members?league_id=eq.${league}&user_id=eq.${uid}&role=eq.admin&select=user_id`)).length > 0;
/* reglas de una división: las de la liga más las propias de la división */
const RULES = ['startDate', 'slots', 'fields', 'vueltas', 'fee', 'refFee', 'yellowLimit', 'redGames', 'playoffTeams', 'duracion', 'modo', 'jornadas', 'publica', 'cierreJ', 'minLiguilla', 'maxJug'];
export const divList = c => (c && Array.isArray(c.divs) && c.divs.length) ? c.divs : [{ id: 'd1', name: 'General' }];
export const divOf = (c, x) => (x && x.div) || divList(c)[0].id;
export function cfgFor(c, did) { const base = Core.cfgOf(c), d = divList(c).find(x => x.id === did) || divList(c)[0]; RULES.forEach(k => { if (d[k] !== undefined && d[k] !== '') base[k] = d[k]; }); delete base.divs; return base; }
export const todayMx = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const DOW = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'], MON = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const fmtD = s => { const d = Core.parse(s); return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} de ${MON[d.getUTCMonth()]}`; };
export const money = n => '$' + Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 0 });
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const site = slug => (env().SITE_URL || 'https://cachirul.vercel.app') + '/' + slug;
export async function teamEmails(league, team) {
  const pv = (await rest(`docs?league_id=eq.${league}&col=eq.teampriv&id=eq.${encodeURIComponent(team.id)}&select=body`))[0];
  const out = new Set(); if (pv && pv.body && pv.body.email) out.add(pv.body.email);
  for (const o of team.owners || []) { if (/^[0-9a-f-]{36}$/.test(o)) { const e = await userEmail(o); if (e) out.add(e); } }
  return [...out];
}
export async function mail(to, subject, body, league) {
  const list = [...new Set([].concat(to).filter(Boolean))];
  if (!list.length || !env().RESEND_API_KEY) return false;
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#0c1d14"><div style="background:#0b6b3a;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0;font-size:20px;font-weight:bold">${esc(league || 'Cachirul')}</div><div style="border:1px solid #d3dfd6;border-top:0;padding:20px;border-radius:0 0 12px 12px;font-size:16px;line-height:1.5">${body}</div><p style="color:#4b5f55;font-size:12px;text-align:center">Enviado por Cachirul · la app de tu liga</p></div>`;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + env().RESEND_API_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ from: env().MAIL_FROM || 'Cachirul <hola@cachirul.com.mx>', to: list.length === 1 ? list[0] : 'hola@cachirul.com.mx', bcc: list.length > 1 ? list : undefined, subject, html }) }).catch(() => null);
  return !!(r && r.ok);
}
/* correos del rol publicado: a cada delegado su partido y al administrador el resumen */
export async function mailRound(L, c, did, round) {
  const mailed = (await docs(L.id, 'leaguepriv')).find(d => d.id === 'mailed') || { id: 'mailed', keys: [] };
  const key = did + ':' + round; if ((mailed.keys || []).includes(key)) return;
  const teams = await docs(L.id, 'teams'), ms = (await docs(L.id, 'matches')).filter(m => m.phase === 'R' && Number(m.round) === Number(round) && divOf(c, m) === did);
  const tn = id => (teams.find(t => t.id === id) || {}).name || 'Por definir', dn = (divList(c).find(d => d.id === did) || {}).name;
  const multi = divList(c).length > 1, title = `Jornada ${round}${multi ? ' · ' + dn : ''}`;
  for (const t of teams.filter(t => divOf(c, t) === did && (!t.st || t.st === 'ok'))) {
    const mine = ms.filter(m => m.home === t.id || m.away === t.id), to = await teamEmails(L.id, t);
    const body = mine.length ? `<p>Hola, este es el rol de <b>${esc(t.name)}</b> para la jornada ${round}:</p>${mine.map(m => `<p style="background:#eff5f0;padding:12px;border-radius:10px"><b>${esc(tn(m.home))} vs ${esc(tn(m.away))}</b><br>${esc(fmtD(m.date))} · ${esc(m.time || 'hora por definir')} · ${esc(m.field || '')}</p>`).join('')}<p>Revisa que todos tus jugadores estén aprobados. Consulta la tabla y los partidos en <a href="${site(L.slug)}">${site(L.slug)}</a>.</p>`
      : `<p>En la jornada ${round} <b>${esc(t.name)}</b> descansa.</p><p><a href="${site(L.slug)}">Ver la tabla y los partidos</a></p>`;
    await mail(to, `${L.name}: tu partido de la ${title}`, body, L.name);
  }
  const resumen = ms.map(m => `<li>${esc(tn(m.home))} vs ${esc(tn(m.away))} · ${esc(m.time || 'sin hora')} · ${esc(m.field || '')}${m.extra ? ' (extra)' : ''}</li>`).join('');
  await mail(await admins(L.id), `Rol publicado: ${title}`, `<p>Se publicó el rol de la ${title} (${ms.length} partidos). Cada delegado recibió su partido.</p><ul>${resumen}</ul><p><a href="${site(L.slug)}#admin">Abrir la liga</a></p>`, L.name);
  mailed.keys = (mailed.keys || []).concat(key).slice(-500);
  await upsertDoc(L.id, 'leaguepriv', 'mailed', { keys: mailed.keys });
}
