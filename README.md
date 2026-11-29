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
