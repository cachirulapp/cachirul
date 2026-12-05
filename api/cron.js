// Tarea diaria (Vercel Cron, 20:00 en Ciudad de México): publica el rol de cada división con rol abierto
// el día que toca y manda los correos. Variables: CRON_SECRET además de las de _lib.js.
import { ready, rest, docs, putDocs, mailRound, cfgFor, divList, divOf, Core, todayMx } from './_lib.js';
export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== 'Bearer ' + secret) return res.status(401).json({ error: 'No autorizado' });
  if (!ready()) return res.status(200).json({ ok: false, reason: 'not_configured' });
  const today = todayMx(), done = [];
  for (const L of await rest('leagues?select=id,slug,name')) {
    try {
      const c = ((await docs(L.id, 'config')).find(d => d.id === 'league')); if (!c) continue;
      for (const d of divList(c)) {
        const cc = cfgFor(c, d.id); if (cc.modo !== 'abierto') continue;
        const all = await docs(L.id, 'matches'), ms = all.filter(m => divOf(c, m) === d.id), st = Core.openState(ms, cc);
        if (!st.next || today < st.pubDate) continue;
        const teams = (await docs(L.id, 'teams')).filter(t => divOf(c, t) === d.id && (!t.st || t.st === 'ok'));
        if (teams.length < 2) continue;
        const busy = new Set(all.filter(m => divOf(c, m) !== d.id).map(m => m.date + '|' + m.time + '|' + m.field));
        const round = Core.buildRound(teams, ms, cc, st.next, busy).map(m => Object.assign(m, { div: d.id }));
        await putDocs(L.id, 'matches', round);
        await mailRound(L, c, d.id, st.next);
        done.push(`${L.slug}/${d.name}: jornada ${st.next}`);
      }
    } catch (e) { done.push(`${L.slug}: error ${e.message}`); }
  }
  return res.status(200).json({ ok: true, today, done });
}
