# Cachirul

App para ligas de fútbol amateur: calendario, tabla en vivo, cédula digital o en papel, registro de jugadores, pagos, reclamos y divisiones. Una sola app para muchas ligas: `cachirul.com.mx/<liga>`.

## Estructura
- `src/` — código fuente: `core.js` (reglas del torneo), `app.js` (interfaz), `app.html` (estilos y estructura), `platform.js` (Supabase: datos, sesión, fotos), `public-ext.js` y `public.css` (ajustes de la versión pública).
- `build.py` — arma `public/index.html` a partir de `src/`. Correr `python3 build.py` después de cada cambio.
- `public/` — lo que publica Vercel. `config.js` tiene la URL y la llave **anon** de Supabase (públicas por diseño).
- `api/leer.js` — lectura de cédulas en papel con Claude (servicio adicional).
- `supabase/schema.sql` — tablas, reglas de seguridad y funciones. Se pega en Supabase › SQL Editor.

## Seguridad
- Aficionados: leen tabla, partidos, equipos y sanciones sin cuenta.
- Dueños de equipo: editan solo su equipo; sus jugadores quedan "por validar" hasta que la liga los aprueba (lo impide la base de datos, no solo la app).
- Árbitros: capturan partidos con el código de árbitros de la liga.
- Administradores: todo en su liga. Pagos, códigos y teléfonos no son públicos.

## Variables en Vercel (solo para la lectura de fotos)
`ANTHROPIC_API_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` y, en `public/config.js`, `photos: true`.

## Variables en Vercel (rol semanal automático y correos)
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` y `CRON_SECRET` (cualquier texto largo al azar).
Opcionales: `MAIL_FROM` (por defecto `Cachirul <hola@cachirul.com.mx>`) y `SITE_URL` (por defecto `https://cachirul.vercel.app`).
La tarea diaria (`vercel.json` › `crons`) corre a las 20:00 de Ciudad de México y publica el rol de cada división con rol abierto el día que toca.
Sin estas variables la app sigue funcionando: el administrador publica el rol al abrir la app y no se mandan correos.

## Base de datos
Después de cada cambio en `supabase/schema.sql`, vuelve a correrlo completo en Supabase › SQL Editor (es seguro repetirlo).
