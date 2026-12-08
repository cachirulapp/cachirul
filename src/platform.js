/* Cachirul · plataforma pública
   Reemplaza los servicios del prototipo (window.claude) con Supabase:
   datos en tiempo real, inicio de sesión con código por correo o Google, fotos y lectura de cédulas. */
(function () {
  const CFG = window.CACHIRUL || {};
  const sb = window.supabase.createClient(CFG.url, CFG.anon, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
  const P = window.CPLAT = { sb, league: null, session: null, roles: [], ready: null };
  window.CACHIRUL_BLOB = CFG.url + '/storage/v1/object/public/photos/';
  /* fotos privadas: enlaces firmados de 1 hora, pedidos en lote; sin permiso se muestran iniciales */
  const signed = {}, pendingPh = new Set(); let phTimer = null;
  window.CACHIRUL_PHOTO = id => {
    const hit = signed[id];
    if (hit && hit.exp > Date.now()) return hit.url;
    if (!P.session) return '';
    pendingPh.add(id); clearTimeout(phTimer); phTimer = setTimeout(flushPhotos, 40);
    return hit ? hit.url : '';
  };
  async function flushPhotos() {
    const ids = [...pendingPh]; pendingPh.clear(); if (!ids.length || !sb) return;
    const { data } = await sb.storage.from('photos').createSignedUrls(ids, 3600).catch(() => ({ data: null }));
    let got = false;
    ids.forEach(id => { signed[id] = { url: '', exp: Date.now() + 600e3 }; });
    (data || []).forEach(d => { if (d && d.path && d.signedUrl) { signed[d.path] = { url: d.signedUrl, exp: Date.now() + 3300e3 }; got = true; } });
    if (got && window.CACHIRUL_RERENDER) window.CACHIRUL_RERENDER();
  }
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = (location.pathname.split('/')[1] || '').toLowerCase();
  const err = (e, fallback) => { const x = new Error((e && e.message) || fallback || 'Error'); x.code = e && (e.code === '42501' || /row-level security/i.test(e.message || '')) ? 'denied' : (e && e.code) || 'error'; return x; };
  function toast(msg) { const t = $('#toast'); if (!t) return alert(msg); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, 3200); }
  P.toast = toast;

  /* ---------- sesión ---------- */
  async function loadSession() {
    const { data } = await sb.auth.getSession();
    P.session = data.session || null;
    return P.session;
  }
  /* el enlace del correo funciona aunque se abra en otro navegador o app: la sesión se activa donde se abra */
  sb.auth.onAuthStateChange((ev, s) => {
    const had = !!P.session; P.session = s || null;
    if (!P.booted) return;
    if ((ev === 'SIGNED_IN' && !had) || ev === 'SIGNED_OUT') location.reload();
  });
  const uid = () => P.session && P.session.user && P.session.user.id;
  const email = () => P.session && P.session.user && P.session.user.email;

  /* ---------- hoja de inicio de sesión (fuera de la app, sobre la misma UI) ---------- */
  function sheet(html) {
    const sh = $('#sheet'), body = $('#sheetBody');
    body.innerHTML = html; sh.hidden = false; document.body.style.overflow = 'hidden';
    const f = body.querySelector('input'); if (f) setTimeout(() => f.focus(), 50);
  }
  function close() { const sh = $('#sheet'); if (sh) sh.hidden = true; document.body.style.overflow = ''; }
  P.login = function (why) {
    sheet(`<h2>Entrar a Cachirul</h2><p class="mute" style="margin-top:-6px">${esc(why || 'Te mandamos un código a tu correo. No necesitas contraseña.')}</p>
    <form class="fg" id="pl-mail"><label class="f">Correo<input id="pl-email" type="email" required autocomplete="email" inputmode="email" placeholder="tucorreo@ejemplo.com"></label><button class="btn pri">Enviarme el código</button></form>
    ${CFG.google ? '<div style="text-align:center;margin:12px 0" class="small mute">o</div><button class="btn" id="pl-google" style="width:100%">Continuar con Google</button>' : ''}
    <p class="small mute" style="margin-top:14px">Al entrar aceptas los términos y el aviso de privacidad de Cachirul.</p>`);
    $('#pl-mail').onsubmit = async e => {
      e.preventDefault();
      const em = $('#pl-email').value.trim().toLowerCase(), b = e.target.querySelector('button');
      b.disabled = true; b.textContent = 'Enviando…';
      const { error } = await sb.auth.signInWithOtp({ email: em, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } });
      if (error) { b.disabled = false; b.textContent = 'Enviarme el código'; return toast(/rate|seconds/i.test(error.message) ? 'Espera un minuto antes de pedir otro código' : 'No se pudo enviar el código. Revisa el correo.'); }
      sheet(`<h2>Revisa tu correo</h2><p class="mute" style="margin-top:-6px">Mandamos un código de 6 dígitos a <b>${esc(em)}</b>. Escríbelo aquí o toca <b>Entrar a Cachirul</b> en el correo. Si no llega en un minuto, revisa spam.</p>
      <form class="fg" id="pl-code"><label class="f">Código<input id="pl-otp" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required style="letter-spacing:.3em;font-size:22px;text-align:center"></label><button class="btn pri">Entrar</button></form>
      <button class="btn" id="pl-back" style="margin-top:8px">Usar otro correo</button>`);
      $('#pl-back').onclick = () => P.login(why);
      $('#pl-code').onsubmit = async ev => {
        ev.preventDefault();
        const bt = ev.target.querySelector('button'); bt.disabled = true; bt.textContent = 'Entrando…';
        const { error: e2 } = await sb.auth.verifyOtp({ email: em, token: $('#pl-otp').value.trim(), type: 'email' });
        if (e2) { bt.disabled = false; bt.textContent = 'Entrar'; return toast('Código incorrecto o vencido'); }
      };
    };
    const g = $('#pl-google');
    if (g) g.onclick = () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.href } });
  };
  P.logout = async () => { await sb.auth.signOut(); };

  /* ---------- menú de cuenta en el encabezado ---------- */
  function accountButton() {
    const top = $('header.top'); if (!top || $('#acct')) return;
    const b = document.createElement('button');
    b.id = 'acct'; b.className = 'acct'; b.type = 'button';
    b.setAttribute('aria-label', uid() ? 'Mi cuenta' : 'Entrar');
    b.textContent = uid() ? (email() || '?').slice(0, 1).toUpperCase() : 'Entrar';
    b.onclick = e => { e.stopPropagation(); uid() ? accountMenu() : P.login(); };
    top.appendChild(b);
  }
  function accountMenu() {
    const L = P.league, isRef = P.roles.includes('referee') || P.roles.includes('admin');
    sheet(`<h2>Mi cuenta</h2><p class="mute" style="margin-top:-6px">${esc(email() || '')}</p>
    <div class="list">
      ${L && !isRef ? '<button class="btn" id="am-ref" style="width:100%">Soy árbitro de esta liga</button>' : ''}
      <a class="btn" href="/" style="width:100%;text-align:center;display:block;text-decoration:none">Mis ligas y crear una liga</a>
      <button class="btn warn" id="am-out" style="width:100%">Cerrar sesión</button>
    </div>`);
    $('#am-out').onclick = P.logout;
    const r = $('#am-ref'); if (r) r.onclick = joinRef;
  }
  function joinRef() {
    sheet(`<h2>Entrar como árbitro</h2><p class="mute" style="margin-top:-6px">Pide a la liga el código de árbitros.</p>
    <form class="fg" id="jr"><label class="f">Tu nombre<input id="jr-name" required maxlength="60" placeholder="Ej. Árbitro Ramos"></label><label class="f">Código de árbitros<input id="jr-code" required maxlength="6" style="text-transform:uppercase;letter-spacing:.2em"></label><button class="btn pri">Entrar</button></form>`);
    $('#jr').onsubmit = async e => {
      e.preventDefault();
      const { data, error } = await sb.rpc('join_referee', { p_league: P.league.id, p_code: $('#jr-code').value, p_name: $('#jr-name').value });
      if (error) return toast(error.message);
      if (!data) return toast('Código de árbitro no válido');
      toast('Listo: ya puedes pitar partidos'); setTimeout(() => location.reload(), 600);
    };
  }
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-pl="close"]')) close(); });

  /* ---------- datos: documentos de la liga en tiempo real ---------- */
  function makeDb(L) {
    const cache = {}, subs = {}, loaded = {};
    const PRIV = ['code', 'phone', 'email', 'dobs'];
    const emit = col => {
      const merged = col === 'teams' || col === 'teampriv';
      if (merged) { (subs.teams || []).forEach(f => f()); return; }
      (subs[col] || []).forEach(f => f());
    };
    const rowsOf = col => Object.entries(cache[col] || {}).map(([id, body]) => {
      if (col !== 'teams') return { id, body };
      const pv = (cache.teampriv || {})[id];
      return { id, body: pv ? Object.assign({}, body, pv) : body };
    });
    async function load(col) {
      if (loaded[col]) return loaded[col];
      return loaded[col] = (async () => {
        const { data, error } = await sb.from('docs').select('id,body').eq('league_id', L.id).eq('col', col);
        if (error) throw err(error);
        cache[col] = {}; (data || []).forEach(r => cache[col][r.id] = r.body);
      })();
    }
    sb.channel('docs-' + L.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'docs', filter: 'league_id=eq.' + L.id }, p => {
        const r = (p.new && p.new.col) ? p.new : p.old; if (!r || !r.col) return;
        cache[r.col] = cache[r.col] || {};
        if (p.eventType === 'DELETE') delete cache[r.col][r.id]; else cache[r.col][r.id] = r.body;
        emit(r.col);
      }).subscribe();
    const split = path => {
      const a = path.split('/');
      if (a[0] === 'config') return ['config', a[1] || 'league'];
      if (a[0] === 'data' && a[1] === 'users') return ['prefs', a[2]];
      return [a[0], a[1]];
    };
    /* insertar o actualizar por separado: un upsert exigiría que el cambio cumpla también la regla de alta */
    async function upsert(col, id, body) {
      const key = { league_id: L.id, col, id };
      const update = () => sb.from('docs').update({ body }).match(key).select('id');
      let res = cache[col] && Object.prototype.hasOwnProperty.call(cache[col], id) ? await update() : await sb.from('docs').insert(Object.assign({ body }, key));
      if (res.error && res.error.code === '23505') res = await update();
      if (res.error) throw err(res.error);
      if (Array.isArray(res.data) && !res.data.length) throw err({ code: '42501', message: 'No tienes permiso para guardar ese cambio' });
      cache[col] = cache[col] || {}; cache[col][id] = body;
    }
    function snap(body) { return { exists: !!body, data: () => body }; }
    return {
      doc(path) {
        const [col, id] = split(path);
        return {
          async set(body) {
            body = JSON.parse(JSON.stringify(body || {})); delete body.id;
            if (col === 'teams') {
              const pv = {}; PRIV.forEach(k => { if (body[k] !== undefined) { pv[k] = body[k]; delete body[k]; } });
              await upsert('teams', id, body);
              if (Object.keys(pv).length) {
                const old = (cache.teampriv || {})[id] || {};
                if (PRIV.some(k => JSON.stringify(pv[k]) !== JSON.stringify(old[k]))) await upsert('teampriv', id, Object.assign({}, old, pv)).catch(() => {});
              }
              emit('teams'); return;
            }
            await upsert(col, id, body); emit(col);
          },
          async delete() {
            const { error } = await sb.from('docs').delete().match({ league_id: L.id, col, id });
            if (error) throw err(error);
            if (cache[col]) delete cache[col][id];
            if (col === 'teams') await sb.from('docs').delete().match({ league_id: L.id, col: 'teampriv', id });
            emit(col);
          },
          onSnapshot(cb, fail) {
            const f = () => cb(snap((cache[col] || {})[id]));
            (subs[col] = subs[col] || []).push(f);
            load(col).then(f, e => fail && fail(e));
            return () => {};
          }
        };
      },
      collection(col) {
        return {
          onSnapshot(cb, fail) {
            const f = () => cb({ docs: rowsOf(col).map(r => ({ id: r.id, data: () => r.body })) });
            (subs[col] = subs[col] || []).push(f);
            const extra = col === 'teams' ? load('teampriv').catch(() => {}) : Promise.resolve();
            Promise.all([load(col), extra]).then(f, e => fail && fail(e));
            return () => {};
          }
        };
      },
      async reload(col) { loaded[col] = null; await load(col); emit(col); }
    };
  }

  /* ---------- servicios que usa la app (mismo contrato que el prototipo) ---------- */
  function services(L) {
    const db = makeDb(L);
    P.db = db;
    const user = {
      isOwner: async () => P.roles.includes('admin'),
      can: async () => !!uid(),
      id: async () => uid() || ''
    };
    const downloads = {
      save: async ({ filename, data }) => {
        const blob = data instanceof Blob ? data : new Blob([data], { type: 'text/plain' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
        document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      }
    };
    const assets = {
      upload: async file => {
        if (!uid()) throw err({ message: 'Inicia sesión' });
        const id = L.id + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        const { error } = await sb.storage.from('photos').upload(id, file, { contentType: file.type || 'image/jpeg', upsert: false, cacheControl: '31536000' });
        if (error) throw err(error);
        return { id };
      }
    };
    const sample = {
      limits: async () => ({ images: !!CFG.photos }),
      json: async (prompt, opts) => {
        const file = opts && opts.images;
        const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });
        const resp = await fetch('/api/leer', {
          method: 'POST', signal: opts && opts.signal,
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (P.session ? P.session.access_token : '') },
          body: JSON.stringify({ league: L.id, prompt, image: b64, type: file.type || 'image/jpeg' })
        });
        const j = await resp.json().catch(() => ({}));
        if (!resp.ok) { const e = new Error(j.error || 'Error'); e.code = j.code || 'error'; throw e; }
        return j.result;
      }
    };
    const map = { db, user, downloads, assets, sample };
    return { use: async name => { await P.ready; if (!map[name]) throw err({ message: 'No disponible' }); return map[name]; } };
  }

  /* ---------- página de inicio (cachirul.com.mx) ---------- */
  async function landing() {
    document.title = 'Cachirul · La app para ligas de fútbol amateur';
    $('#lname').textContent = 'Cachirul';
    $('#lsub').textContent = 'La app para ligas de fútbol amateur';
    const bell = $('header .bell'); if (bell) bell.remove();
    $('#tabs').hidden = true;
    let mine = [];
    if (uid()) {
      const [{ data: ms }, { data: own }] = await Promise.all([
        sb.from('members').select('league_id,role,leagues(slug,name)').eq('user_id', uid()),
        sb.from('docs').select('league_id,body').eq('col', 'teams').contains('body', { owners: [uid()] })
      ]);
      const seen = {};
      (ms || []).forEach(m => { if (m.leagues && !seen[m.league_id]) { seen[m.league_id] = 1; mine.push({ slug: m.leagues.slug, name: m.leagues.name, role: m.role === 'admin' ? 'Administrador' : 'Árbitro' }); } });
      const ids = (own || []).map(o => o.league_id).filter(id => !seen[id]);
      if (ids.length) {
        const { data: ls } = await sb.from('leagues').select('id,slug,name').in('id', ids);
        (ls || []).forEach(l => { seen[l.id] = 1; mine.push({ slug: l.slug, name: l.name, role: 'Dueño de equipo' }); });
      }
    }
    $('#main').innerHTML = `<div class="wrap">
      <section class="hero"><h2>Tu liga, en el celular de todos</h2>
      <p>Calendario automático, tabla en tiempo real, cédula del árbitro en el celular y registro de jugadores sin cachirules.</p></section>
      ${mine.length ? `<h2>Mis ligas</h2><div class="list">${mine.map(l => `<a class="mrow" style="grid-template-columns:minmax(0,1fr) auto;text-decoration:none;color:inherit" href="/${esc(l.slug)}/"><div><div style="font-weight:700">${esc(l.name)}</div><div class="small mute">cachirul.com.mx/${esc(l.slug)}</div></div><span class="pill ok">${esc(l.role)}</span></a>`).join('')}</div>` : ''}
      <h2>Entrar a una liga</h2>
      <form class="fg card" id="go"><label class="f">Enlace de la liga<div class="row" style="gap:6px;align-items:center"><span class="mute">cachirul.com.mx/</span><input id="go-slug" required placeholder="liga-oriente" autocapitalize="none" style="flex:1"></div></label><button class="btn">Ir a la liga</button></form>
      <h2>Crear una liga</h2>
      <form class="fg card" id="nl"><label class="f">Nombre de la liga<input id="nl-name" required maxlength="80" placeholder="Ej. Liga Fútbol 7 Oriente"></label>
      <label class="f">Enlace<div class="row" style="gap:6px;align-items:center"><span class="mute">cachirul.com.mx/</span><input id="nl-slug" required maxlength="40" pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]" placeholder="liga-oriente" autocapitalize="none" style="flex:1"></div></label>
      <p class="small mute" style="margin:0">El primer torneo es gratis. Después de crearla, configuras divisiones, reglas y equipos.</p>
      <button class="btn pri">Crear mi liga</button></form>
      <p class="small mute" style="margin-top:24px;text-align:center">¿Dudas? <a href="mailto:hola@cachirul.com.mx">hola@cachirul.com.mx</a></p></div>`;
    const sl = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    $('#nl-name').oninput = e => { const s = $('#nl-slug'); if (!s.dataset.touched) s.value = sl(e.target.value); };
    $('#nl-slug').oninput = e => { e.target.dataset.touched = 1; };
    $('#go').onsubmit = e => { e.preventDefault(); const s = sl($('#go-slug').value); if (s) location.href = '/' + s + '/'; };
    const PEND = 'cachirul-nueva-liga';
    async function create(name, s) {
      const b = $('#nl button.pri'); if (b) { b.disabled = true; b.textContent = 'Creando…'; }
      const { error } = await sb.rpc('create_league', { p_slug: s, p_name: name });
      if (error) {
        if (b) { b.disabled = false; b.textContent = 'Crear mi liga'; }
        $('#nl-name').value = name; $('#nl-slug').value = s; $('#nl-slug').dataset.touched = 1;
        return toast(/duplicate|unique/i.test(error.message) ? 'Ese enlace ya está ocupado; prueba otro' : error.message);
      }
      location.href = '/' + s + '/#admin';
    }
    $('#nl').onsubmit = async e => {
      e.preventDefault();
      const name = $('#nl-name').value.trim(), s = sl($('#nl-slug').value);
      if (!uid()) { try { localStorage.setItem(PEND, JSON.stringify({ name, s })); } catch (x) {} return P.login('Para crear tu liga entra con tu correo. Al volver, la liga se crea sola.'); }
      create(name, s);
    };
    let pend = null; try { pend = JSON.parse(localStorage.getItem(PEND) || 'null'); } catch (x) {}
    if (pend && pend.name && pend.s) {
      if (uid()) { try { localStorage.removeItem(PEND); } catch (x) {} toast('Creando tu liga…'); create(pend.name, pend.s); }
      else { $('#nl-name').value = pend.name; $('#nl-slug').value = pend.s; $('#nl-slug').dataset.touched = 1; }
    }
  }

  function notFound() {
    document.title = 'Liga no encontrada · Cachirul';
    $('#lname').textContent = 'Cachirul'; $('#lsub').textContent = 'Liga no encontrada';
    const bell = $('header .bell'); if (bell) bell.remove();
    $('#tabs').hidden = true;
    $('#main').innerHTML = `<div class="wrap"><div class="empty" style="margin-top:24px">No existe una liga en <b>cachirul.com.mx/${esc(slug)}</b>. Revisa el enlace con tu liga.<div style="margin-top:14px"><a class="btn pri" href="/">Ir al inicio</a></div></div></div>`;
  }

  /* ---------- arranque ---------- */
  let done; P.ready = new Promise(r => done = r);
  P.start = async () => {
    await loadSession();
    if (!slug) { accountButton(); P.booted = true; await landing(); return false; }
    const { data: L } = await sb.from('leagues').select('id,slug,name,status').eq('slug', slug).maybeSingle();
    if (!L) { accountButton(); P.booted = true; notFound(); return false; }
    P.league = L;
    if (uid()) { const { data: r } = await sb.rpc('my_roles', { p_league: L.id }); P.roles = r || []; }
    window.__roles = P.roles;
    window.claude = services(L);
    accountButton();
    P.booted = true;
    done();
    return true;
  };
  P.claimTeam = async code => {
    const { data, error } = await sb.rpc('claim_team', { p_league: P.league.id, p_code: code });
    if (error) throw err(error);
    if (!data) throw new Error('Código no válido. Pídelo de nuevo a la liga.');
    await P.db.reload('teams');
    return data;
  };
  P.members = async () => {
    const { data, error } = await sb.from('members').select('user_id,role,name,email,created_at').eq('league_id', P.league.id).order('created_at');
    if (error) throw err(error); return data || [];
  };
  P.removeMember = async (u, role) => { const { error } = await sb.from('members').delete().match({ league_id: P.league.id, user_id: u, role }); if (error) throw err(error); };
  P.addAdmin = async em => { const { error } = await sb.rpc('add_admin', { p_league: P.league.id, p_email: em }); if (error) throw err(error); };
})();
