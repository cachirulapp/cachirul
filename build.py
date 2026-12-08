#!/usr/bin/env python3
"""Arma public/index.html: prototipo (src/app.html + core.js + app.js) + parches de la versión pública."""
import re, sys, pathlib
R = pathlib.Path(__file__).parent
src = lambda n: (R / 'src' / n).read_text()
app = src('app.js')

def rep(a, b, n=1):
    global app
    c = app.count(a)
    if c != n: sys.exit(f'PARCHE FALLÓ ({c}x): {a[:90]}')
    app = app.replace(a, b)

# fotos: servidas desde Supabase Storage
rep("'/_blob/' + p.photo", "(window.CACHIRUL_PHOTO ? window.CACHIRUL_PHOTO(p.photo) : '/_blob/' + p.photo)")
rep('src="/_blob/${esc(m.review.photo)}"', 'src="${esc(window.CACHIRUL_PHOTO ? window.CACHIRUL_PHOTO(m.review.photo) : \'/_blob/\' + m.review.photo)}"')
# quién ve la pestaña Árbitro y la cédula
rep("S.write && !isTeamOwner() ? ['arbitro']", "canRef() ? ['arbitro']")
rep("""${S.write ? `<button class="btn ${m.status === 'fin' && CAP.dl ? '' : 'pri'}" data-act="pitar\"""", """${canRef() ? `<button class="btn ${m.status === 'fin' && CAP.dl ? '' : 'pri'}" data-act="pitar\"""")
# mensajes de error de la base de datos
rep("  else toast('No se pudo guardar. Revisa tu conexión');", "  else if (code === 'denied') toast('No tienes permiso para guardar ese cambio');\n  else if (e && e.message && !/fetch|network|Failed/i.test(e.message)) toast(e.message);\n  else toast('No se pudo guardar. Revisa tu conexión');")
# aficionados sin cuenta: invitación a entrar
rep("  if (S.owner || !S.write) return '';\n  const can = regDivs().length;", "  if (!S.write && PUB) return loginCard();\n  if (S.owner || !S.write) return '';\n  const can = regDivs().length;")
# acceso de árbitros y administradores en Ajustes
rep("  ${CAP.dl ? `<h2>Exportar a Excel</h2>", "  ${accessCard()}\n  ${CAP.dl ? `<h2>Exportar a Excel</h2>")
# nombre de la liga mientras no hay configuración
rep("$('#lname').textContent = S.cfg ? c.name : 'Liga Fútbol 7';", "$('#lname').textContent = S.cfg ? c.name : (PUB && PUB.league ? PUB.league.name : 'Cachirul');")
# extensiones + arranque después de resolver la liga y la sesión
ext = src('public-ext.js')
rep("\nboot();\n}", "\n" + ext + "\ndocument.title = PUB && PUB.league ? PUB.league.name + ' · Cachirul' : 'Cachirul';\nPUB.start().then(ok => { if (ok) { document.title = PUB.league.name + ' · Cachirul'; boot(); } });\n}")

html = src('app.html')
head_extra = ('<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#0b6b3a">'
              '<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icon-192.png">'
              '<meta name="description" content="La app para ligas de fútbol amateur: calendario, tabla en vivo, cédula digital y registro de jugadores.">')
html = html.replace('</head>', head_extra + '\n<style>' + src('public.css') + '</style>\n</head>', 1)
html = html.replace('<script>\n/*CORE*/', '<script src="/config.js"></script>\n<script src="/supabase.js"></script>\n<script>\n' + src('platform.js') + '\n</script>\n<script>\n/*CORE*/', 1)
html = html.replace('/*CORE*/', src('core.js')).replace('/*APP*/', app)
html = html.replace('</body>', '<script>if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});</script>\n</body>', 1)
(R / 'public' / 'index.html').write_text(html)
print('public/index.html', len(html), 'bytes')
# núcleo compartido con las funciones del servidor (rol semanal y correos)
(R / 'api' / '_core.js').write_text('// Generado por build.py desde src/core.js: no editar.\n' + src('core.js') + '\nexport default Core;\n')
