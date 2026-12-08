// Correos que dispara la app: inscripción de equipo, pago confirmado y rol publicado desde la app.
import { ready, caller, isAdmin, rest, docs, upsertDoc, admins, teamEmails, mail, mailRound, cfgFor, divOf, divList, Core, fmtD, money, esc, site } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  if (!ready()) return res.status(200).json({ ok: false, reason: 'not_configured' });
  const user = await caller(req); if (!user || !user.id) return res.status(401).json({ error: 'Inicia sesión' });
  const { league, ev, data = {} } = req.body || {};
  const L = (await rest(`leagues?id=eq.${league}&select=id,slug,name`))[0]; if (!L) return res.status(404).json({ error: 'Liga no encontrada' });
  const c = ((await docs(L.id, 'config')).find(d => d.id === 'league')) || {};
  const admin = await isAdmin(L.id, user.id);
  const teams = await docs(L.id, 'teams'), t = teams.find(x => x.id === data.team);
  const ms = await docs(L.id, 'matches');
  const did = t ? divOf(c, t) : data.div, cc = cfgFor(c, did), dn = (divList(c).find(d => d.id === did) || {}).name;
  const open = cc.modo === 'abierto', st = Core.openState(ms.filter(m => divOf(c, m) === did), cc);
  const rolTxt = open && st.next ? `entra al rol de la jornada ${st.next}, que se publica el <b>${esc(fmtD(st.pubDate))}</b> y se juega el ${esc(fmtD(st.playDate))}` : 'entra al calendario del torneo';
  const multi = divList(c).length > 1;
  if (ev === 'inscripcion') {
    if (!t || !(t.owners || []).includes(user.id)) return res.status(403).json({ error: 'No es tu equipo' });
    /* un solo aviso por equipo, y solo recién inscrito: evita que se use para mandar correos en masa */
    const sent = (await docs(L.id, 'leaguepriv')).find(d => d.id === 'mailed') || { keys: [] };
    if ((sent.keys || []).includes('insc:' + t.id) || !t.at || Date.now() - Number(t.at) > 30 * 60000) return res.status(200).json({ ok: true, skipped: true });
    await upsertDoc(L.id, 'leaguepriv', 'mailed', { keys: (sent.keys || []).concat('insc:' + t.id).slice(-500) });
    const fee = t.fee !== undefined ? t.fee : cc.fee;
    await mail(await admins(L.id), `Nuevo equipo inscrito: ${t.name}`, `<p><b>${esc(t.name)}</b> se inscribió${multi ? ' en ' + esc(dn) : ''}. Delegado: ${esc(t.delegate || 'sin dato')}.</p><p>Cuota: <b>${money(fee)}</b>. Cuando confirmes su pago en la app, ${rolTxt}.</p><p><a href="${site(L.slug)}#admin">Revisar y confirmar pago</a></p>`, L.name);
    await mail(await teamEmails(L.id, t), `Inscripción recibida: ${t.name}`, `<p>Recibimos la inscripción de <b>${esc(t.name)}</b>${multi ? ' en ' + esc(dn) : ''}.</p><p>1. Paga <b>${money(fee)}</b> a la liga.${c.pagoInfo ? ' ' + esc(c.pagoInfo) + '.' : ''}<br>2. Cuando la liga confirme tu pago, tu equipo ${rolTxt}.<br>3. Mientras tanto registra a tus jugadores con foto en Mi equipo.</p><p><a href="${site(L.slug)}#equipo">Abrir mi equipo</a></p>`, L.name);
    return res.status(200).json({ ok: true });
  }
  if (!admin) return res.status(403).json({ error: 'Solo la liga' });
  if (ev === 'pago') {
    if (!t) return res.status(404).json({ error: 'Equipo no encontrado' });
    await mail(await teamEmails(L.id, t), `Pago confirmado: ${t.name}`, `<p>La liga confirmó el pago de <b>${esc(t.name)}</b>${data.amount ? ' por ' + money(data.amount) : ''}. Tu equipo ya está aprobado y ${rolTxt}.</p><p>Te mandaremos tu partido por correo ese día. <a href="${site(L.slug)}#partidos">Ver partidos</a></p>`, L.name);
    return res.status(200).json({ ok: true });
  }
  if (ev === 'rol') { await mailRound(L, c, data.div, data.round); return res.status(200).json({ ok: true }); }
  return res.status(200).json({ ok: true });
}
