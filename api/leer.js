// Lectura de cédulas en papel con Claude (servicio adicional).
// Variables en Vercel: ANTHROPIC_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY. Opcional: ANTHROPIC_MODEL.
export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  const { ANTHROPIC_API_KEY: KEY, SUPABASE_URL: SU, SUPABASE_ANON_KEY: AN } = process.env;
  if (!KEY || !SU || !AN) return res.status(503).json({ error: 'La lectura de fotos no está activada', code: 'images_unavailable' });
  const auth = req.headers.authorization || '';
  const { league, prompt, image, type } = req.body || {};
  if (!auth.startsWith('Bearer ') || !league || !prompt || !image) return res.status(400).json({ error: 'Solicitud incompleta' });
  if (image.length > 7_000_000) return res.status(413).json({ error: 'La foto es muy pesada', code: 'image_rejected' });

  // solo árbitros y administradores de esa liga
  const roles = await fetch(`${SU}/rest/v1/rpc/my_roles`, {
    method: 'POST', headers: { apikey: AN, authorization: auth, 'content-type': 'application/json' },
    body: JSON.stringify({ p_league: league })
  }).then(r => r.ok ? r.json() : []).catch(() => []);
  if (!Array.isArray(roles) || !roles.some(r => r === 'admin' || r === 'referee')) return res.status(403).json({ error: 'Solo árbitros de la liga', code: 'not_granted' });

  const media = ['image/jpeg', 'image/png', 'image/webp'].includes(type) ? type : 'image/jpeg';
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
      max_tokens: 2000,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: media, data: image } },
        { type: 'text', text: prompt + '\n\nResponde únicamente con el objeto JSON, sin texto adicional.' }
      ] }]
    })
  }).catch(() => null);
  if (!r) return res.status(502).json({ error: 'No se pudo conectar con el servicio de lectura' });
  if (r.status === 429) return res.status(429).json({ error: 'Demasiadas lecturas seguidas', code: 'rate_limited' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return res.status(502).json({ error: 'La foto no se pudo leer', code: 'image_rejected' });
  const text = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  const m = text.match(/\{[\s\S]*\}/);
  try { return res.status(200).json({ result: JSON.parse(m ? m[0] : text) }); }
  catch (e) { return res.status(422).json({ error: 'No se pudo interpretar la cédula', code: 'invalid_json' }); }
}
