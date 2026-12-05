// Generado por build.py desde src/core.js: no editar.
/* core: pure league logic (no DOM) */
const Core = (() => {
  const DAY = 86400000;
  const pad = n => String(n).padStart(2, '0');
  const toYmd = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(Date.UTC(y, (m || 1) - 1, d || 1)); };
  const addDays = (s, n) => toYmd(new Date(parse(s).getTime() + n * DAY));
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / DAY);
  let ctr = 0;
  const uid = p => (p || 'x') + Date.now().toString(36) + (ctr++).toString(36) + Math.random().toString(36).slice(2, 6);

  const DEF = { name: 'Mi liga', season: 'Torneo', startDate: '2026-12-06', slots: ['09:00', '10:15', '11:30'], fields: ['Cancha 1'], vueltas: 1, fee: 3000, refFee: 300, yellowLimit: 3, redGames: 1, playoffTeams: 4, ptsWin: 3, ptsDraw: 1, captura: 'digital', duracion: 50, modo: 'fijo', jornadas: 11, publica: 4, cierreJ: 0, minLiguilla: 3, maxJug: 20, minJug: 7, maxProrroga: 2 };
  const cfgOf = c => Object.assign({}, DEF, c || {});

  /* circle method; null = descansa */
  function roundRobin(ids, vueltas) {
    const t = ids.slice();
    if (t.length % 2) t.push(null);
    const n = t.length, rounds = [];
    for (let r = 0; r < n - 1; r++) {
      const pairs = [];
      for (let i = 0; i < n / 2; i++) {
        let h = t[i], a = t[n - 1 - i];
        if ((i === 0 && r % 2) ) [h, a] = [a, h];
        pairs.push([h, a]);
      }
      rounds.push(pairs);
      t.splice(1, 0, t.pop());
    }
    if (vueltas === 2) rounds.slice().forEach(p => rounds.push(p.map(([h, a]) => [a, h])));
    return rounds;
  }

  /* busy = Set of 'date|time|field' already used by other divisions: the slot is skipped */
  function slotAt(k, cfg) {
    const F = cfg.fields.length || 1, slots = cfg.slots.length ? cfg.slots : ['09:00'], si = Math.floor(k / F);
    return { time: slots[si] || extraSlot(slots, si), field: cfg.fields[k % F] || 'Cancha 1' };
  }
  function take(date, k, cfg, busy) {
    for (let i = 0; i < 400; i++, k++) {
      const s = slotAt(k, cfg), key = date + '|' + s.time + '|' + s.field;
      if (!busy || !busy.has(key)) { if (busy) busy.add(key); return Object.assign({ k }, s); }
    }
    return Object.assign({ k }, slotAt(k, cfg));
  }
  function buildSchedule(teams, cfg, busy) {
    cfg = cfgOf(cfg);
    const rounds = roundRobin(teams.map(t => t.id), Number(cfg.vueltas) === 2 ? 2 : 1);
    const out = [];
    rounds.forEach((pairs, r) => {
      const date = addDays(cfg.startDate, r * 7);
      let k = 0;
      pairs.forEach(([h, a]) => {
        if (!h || !a) return;
        const s = take(date, k, cfg, busy); k = s.k + 1;
        out.push({ id: uid('m'), phase: 'R', round: r + 1, home: h, away: a, date, time: s.time, field: s.field, status: 'prog', events: [], ref: '' });
      });
    });
    return out;
  }

  /* ---------- rol semanal abierto: una jornada a la vez ---------- */
  const roundDate = (cfg, r) => addDays(cfgOf(cfg).startDate, (r - 1) * 7);
  const publishDate = (cfg, r) => addDays(roundDate(cfg, r), -Math.max(0, Number(cfgOf(cfg).publica) || 0));
  /* estado del rol: jornadas publicadas, siguiente y su fecha de publicación */
  function openState(matches, cfg) {
    cfg = cfgOf(cfg);
    const R = matches.filter(m => m.phase === 'R'), N = Math.max(1, Number(cfg.jornadas) || 1);
    const last = R.reduce((x, m) => Math.max(x, Number(m.round) || 0), 0), next = last + 1;
    return { last, next: next <= N ? next : null, total: N, pubDate: next <= N ? publishDate(cfg, next) : null, playDate: next <= N ? roundDate(cfg, next) : null };
  }
  /* cuota proporcional a las jornadas que aún puede jugar */
  function lateFee(matches, cfg) {
    cfg = cfgOf(cfg); const st = openState(matches, cfg), N = st.total, left = Math.max(0, N - st.last);
    if (cfg.modo !== 'abierto' || !st.last) return Number(cfg.fee) || 0;
    return Math.round((Number(cfg.fee) || 0) * left / N / 10) * 10;
  }
  function freeSlots(date, cfg, busy) {
    const out = [];
    (cfg.slots.length ? cfg.slots : ['09:00']).forEach(time => (cfg.fields.length ? cfg.fields : ['Cancha 1']).forEach(field => { if (!busy || !busy.has(date + '|' + time + '|' + field)) out.push({ time, field }); }));
    return out;
  }
  /* arma la jornada r: primero rivales que no se han enfrentado; descansa quien lleva más partidos;
     con horarios libres, partidos extra para los que van atrás (máximo 2 por jornada) */
  function buildRound(teams, matches, cfg, r, busy) {
    cfg = cfgOf(cfg);
    const R = matches.filter(m => m.phase === 'R' && m.status !== 'cancel'), ids = teams.map(t => t.id);
    const played = {}, home = {}, lastBye = {}, met = {};
    ids.forEach(id => { played[id] = 0; home[id] = 0; lastBye[id] = 0; });
    const key = (a, b) => a < b ? a + '|' + b : b + '|' + a;
    R.forEach(m => { if (played[m.home] !== undefined) { played[m.home]++; home[m.home]++; } if (played[m.away] !== undefined) played[m.away]++; met[key(m.home, m.away)] = (met[key(m.home, m.away)] || 0) + 1; });
    const rounds = [...new Set(R.map(m => m.round))];
    rounds.forEach(n => ids.forEach(id => { if (!R.some(m => m.round === n && (m.home === id || m.away === id))) lastBye[id] = Math.max(lastBye[id], n); }));
    const date = roundDate(cfg, r), slots = freeSlots(date, cfg, busy), out = [], cnt = {};
    let pool = ids.slice().sort((a, b) => played[a] - played[b] || a.localeCompare(b));
    let bye = null;
    if (pool.length % 2) {
      bye = pool.slice().sort((a, b) => played[b] - played[a] || lastBye[a] - lastBye[b] || b.localeCompare(a))[0];
      pool = pool.filter(x => x !== bye);
    }
    const busyT = id => out.filter(m => m.home === id || m.away === id).map(m => m.time);
    const mk = (a, b) => {
      const avoid = busyT(a).concat(busyT(b)), si = slots.findIndex(x => !avoid.includes(x.time));
      const s = si >= 0 ? slots.splice(si, 1)[0] : { time: '', field: '' };
      const [h, w] = home[a] <= home[b] ? [a, b] : [b, a]; home[h]++;
      cnt[a] = (cnt[a] || 0) + 1; cnt[b] = (cnt[b] || 0) + 1; played[a]++; played[b]++; met[key(a, b)] = (met[key(a, b)] || 0) + 1;
      out.push({ id: uid('m'), phase: 'R', round: r, home: h, away: w, date, time: s.time, field: s.field, status: 'prog', events: [], ref: '' });
    };
    /* emparejamiento: varias pasadas y se queda con la de menos repeticiones */
    const cost = (a, b) => (met[key(a, b)] || 0) * 100 + Math.abs(played[a] - played[b]);
    let best = null, bestC = Infinity;
    for (let tr = 0; tr < 300 && bestC > 0; tr++) {
      const rest = tr ? pool.slice().sort(() => Math.random() - 0.5) : pool.slice(), pairs = []; let c = 0;
      while (rest.length > 1) {
        const a = rest.shift(); let bi = 0;
        rest.forEach((b, i) => { if (cost(a, b) < cost(a, rest[bi])) bi = i; });
        const b = rest.splice(bi, 1)[0]; c += cost(a, b) * 10 + (met[key(a, b)] ? 1000 : 0); pairs.push([a, b]);
      }
      c = pairs.reduce((x, [a, b]) => x + cost(a, b), 0);
      if (c < bestC) { bestC = c; best = pairs; }
    }
    (best || []).forEach(([a, b]) => mk(a, b));
    /* partidos extra en horarios que sobran para quien va 2 o más partidos atrás */
    for (let guard = 0; guard < 20 && slots.length; guard++) {
      const maxP = Math.max(0, ...ids.map(id => played[id]));
      const a = ids.filter(id => id !== bye && (cnt[id] || 0) < 2 && maxP - played[id] >= 2).sort((x, y) => played[x] - played[y])[0];
      if (!a) break;
      const b = ids.filter(id => id !== a && (cnt[id] || 0) < 2 && !met[key(a, id)]).sort((x, y) => played[x] - played[y])[0];
      if (!b || !slots.some(x => !busyT(a).concat(busyT(b)).includes(x.time))) break;
      mk(a, b); out[out.length - 1].extra = true;
    }
    return out;
  }
  function extraSlot(slots, i) {
    const last = slots[slots.length - 1] || '09:00';
    const [h, m] = last.split(':').map(Number);
    const step = slots.length > 1 ? toMin(slots[1]) - toMin(slots[0]) : 75;
    const t = h * 60 + m + step * (i - slots.length + 1);
    return pad(Math.floor(t / 60) % 24) + ':' + pad(t % 60);
  }
  const toMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };

  const score = m => {
    let h = 0, a = 0;
    (m.events || []).forEach(e => { if (e.t === 'gol') { if (e.team === m.home) h++; else if (e.team === m.away) a++; } });
    (m.adj || []).forEach(x => { const n = Number(x.n) || 0; if (x.team === m.home) h = Math.max(0, h + n); else if (x.team === m.away) a = Math.max(0, a + n); });
    if (m.forfeit && m.forfeit === m.home) return [0, Math.max(3, a)];
    if (m.forfeit && m.forfeit === m.away) return [Math.max(3, h), 0];
    return [h, a];
  };
  const byWhen = (x, y) => (x.date + x.time).localeCompare(y.date + y.time) || (x.field || '').localeCompare(y.field || '');

  function winner(m) {
    if (m.status !== 'fin') return null;
    const [h, a] = score(m);
    if (h > a) return m.home; if (a > h) return m.away;
    if (m.pen === 'h') return m.home; if (m.pen === 'a') return m.away;
    return null;
  }

  function standings(teams, matches, cfg) {
    cfg = cfgOf(cfg);
    const T = {};
    teams.forEach(t => T[t.id] = { id: t.id, name: t.name, color: t.color, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0, form: [] });
    matches.filter(m => m.phase === 'R' && m.status === 'fin').sort(byWhen).forEach(m => {
      const H = T[m.home], A = T[m.away]; if (!H || !A) return;
      const [h, a] = score(m);
      H.pj++; A.pj++; H.gf += h; H.gc += a; A.gf += a; A.gc += h;
      if (h > a) { H.g++; A.p++; H.pts += cfg.ptsWin; H.form.push('G'); A.form.push('P'); }
      else if (a > h) { A.g++; H.p++; A.pts += cfg.ptsWin; A.form.push('G'); H.form.push('P'); }
      else { H.e++; A.e++; H.pts += cfg.ptsDraw; A.pts += cfg.ptsDraw; H.form.push('E'); A.form.push('E'); }
    });
    return Object.values(T).map(r => (r.dg = r.gf - r.gc, r.form = r.form.slice(-5), r))
      .sort((x, y) => y.pts - x.pts || y.dg - x.dg || y.gf - x.gf || x.name.localeCompare(y.name));
  }

  function sanctions(teams, matches, cfg, manual) {
    cfg = cfgOf(cfg);
    const list = [];
    teams.forEach(t => {
      const tm = matches.filter(m => m.home === t.id || m.away === t.id).sort(byWhen);
      const yc = {};
      tm.forEach((m, i) => {
        if (m.status !== 'fin') return;
        (m.events || []).filter(e => e.team === t.id && e.player).forEach(e => {
          let games = 0, reason = '';
          if (e.t === 'am') { yc[e.player] = (yc[e.player] || 0) + 1; if (yc[e.player] % cfg.yellowLimit === 0) { games = 1; reason = cfg.yellowLimit + ' amarillas acumuladas'; } }
          if (e.t === 'roja') { games = cfg.redGames; reason = 'Tarjeta roja'; }
          if (games) {
            const outM = tm.slice(i + 1, i + 1 + games).map(x => x.id);
            const served = outM.filter(id => (matches.find(x => x.id === id) || {}).status === 'fin').length;
            list.push({ team: t.id, player: e.player, reason, games, src: m.id, out: outM, active: served < games });
          }
        });
      });
    });
    return addManual(list, teams, matches, manual);
  }
  function addManual(list, teams, matches, manual) {
    (manual || []).forEach(s => {
      if (!teams.some(t => t.id === s.team)) return;
      const tm = matches.filter(m => (m.home === s.team || m.away === s.team) && m.date >= (s.date || '')).sort(byWhen);
      const games = Math.max(1, Number(s.games) || 1), outM = tm.slice(0, games).map(m => m.id);
      const served = tm.slice(0, games).filter(m => m.status === 'fin').length;
      list.push({ team: s.team, player: s.player, reason: s.reason || 'Sanción de la liga', games, src: null, out: outM, active: served < games, manual: s.id });
    });
    return list;
  }
  function atRisk(teams, matches, cfg) {
    cfg = cfgOf(cfg); const lim = Number(cfg.yellowLimit) || 3, out = [];
    if (lim < 2) return out;
    teams.forEach(t => {
      const yc = {};
      matches.filter(m => m.status === 'fin' && (m.home === t.id || m.away === t.id)).forEach(m => (m.events || []).forEach(e => { if (e.t === 'am' && e.team === t.id && e.player) yc[e.player] = (yc[e.player] || 0) + 1; }));
      Object.keys(yc).forEach(pid => { if (yc[pid] % lim === lim - 1) out.push({ team: t.id, player: pid, yellows: yc[pid] }); });
    });
    return out;
  }
  function awards(teams, matches, cfg) {
    const st = standings(teams, matches, cfg).filter(r => r.pj > 0);
    const ps = playerStats(matches.filter(m => m.status === 'fin'));
    const top = Object.entries(ps).filter(([, r]) => r.gol).sort((a, b) => b[1].gol - a[1].gol);
    const best = top.length ? top.filter(x => x[1].gol === top[0][1].gol).map(([pid, r]) => ({ player: pid, team: r.team, gol: r.gol })) : [];
    const def = st.length ? st.slice().sort((a, b) => a.gc / a.pj - b.gc / b.pj || b.pj - a.pj)[0] : null;
    const fair = teams.map(t => { let pts = 0; matches.filter(m => m.status === 'fin').forEach(m => (m.events || []).forEach(e => { if (e.team === t.id) pts += e.t === 'am' ? 1 : e.t === 'roja' ? 3 : 0; })); return { team: t.id, pts }; }).filter(x => st.some(r => r.id === x.team)).sort((a, b) => a.pts - b.pts);
    return { scorers: best, defense: def ? { team: def.id, gc: def.gc, pj: def.pj } : null, fair: fair.length ? fair[0] : null };
  }
  const h2h = (matches, a, b) => matches.filter(m => m.status === 'fin' && ((m.home === a && m.away === b) || (m.home === b && m.away === a))).sort(byWhen);
  const suspendedIn = (sx, matchId, playerId) => sx.some(s => s.player === playerId && s.out.includes(matchId));

  function playerStats(matches) {
    const P = {};
    matches.filter(m => m.status === 'fin' || m.status === 'vivo').forEach(m => (m.events || []).forEach(e => {
      if (!e.player) return;
      const r = P[e.player] || (P[e.player] = { gol: 0, am: 0, roja: 0, falta: 0, team: e.team });
      r[e.t] = (r[e.t] || 0) + 1;
    }));
    return P;
  }

  function seedPlayoffs(teams, matches, cfg, busy) {
    cfg = cfgOf(cfg);
    const st = standings(teams, matches, cfg);
    let n = Number(cfg.playoffTeams) >= 8 && st.length >= 8 ? 8 : Math.min(4, st.length);
    if (n < 2) return [];
    if (n === 3) n = 2;
    const top = st.slice(0, n);
    const reg = matches.filter(m => m.phase === 'R').sort(byWhen);
    const date = addDays(reg.length ? reg[reg.length - 1].date : cfg.startDate, 7);
    const order = n === 8 ? [[0, 7], [3, 4], [1, 6], [2, 5]] : n === 4 ? [[0, 3], [1, 2]] : [[0, 1]];
    const phase = n === 8 ? 'QF' : n === 4 ? 'SF' : 'F';
    return order.map(([i, j], k) => mk(phase, top[i].id, top[j].id, i + 1, j + 1, date, cfg, k, busy));
  }
  function mk(phase, h, a, hs, as, date, cfg, k, busy) {
    const s = take(date, k, cfg, busy);
    return { id: uid('m'), phase, round: 0, home: h, away: a, hseed: hs, aseed: as, date, time: s.time, field: s.field, status: 'prog', events: [], ref: '' };
  }
  const NEXT = { QF: 'SF', SF: 'F' };
  function nextPhase(matches, cfg, busy) {
    cfg = cfgOf(cfg);
    for (const ph of ['F', 'SF', 'QF']) {
      const cur = matches.filter(m => m.phase === ph).sort(byWhen);
      if (!cur.length) continue;
      if (ph === 'F') return { done: true, champion: winner(cur[0]) };
      if (matches.some(m => m.phase === NEXT[ph])) return { done: false };
      if (cur.some(m => !winner(m))) return { pending: true };
      const ws = cur.map(m => winner(m) === m.home ? [m.home, m.hseed] : [m.away, m.aseed]);
      const date = addDays(cur[cur.length - 1].date, 7), out = [];
      for (let i = 0; i < ws.length; i += 2) {
        let [x, y] = [ws[i], ws[i + 1]];
        if (y[1] < x[1]) [x, y] = [y, x];
        out.push(mk(NEXT[ph], x[0], y[0], x[1], y[1], date, cfg, i / 2, busy));
      }
      return { matches: out };
    }
    return { none: true };
  }

  function balances(teams, payments, matches, cfg) {
    cfg = cfgOf(cfg);
    return teams.map(t => {
      const played = matches.filter(m => m.status === 'fin' && (m.home === t.id || m.away === t.id)).length;
      const fee = t.fee !== undefined && t.fee !== '' ? Number(t.fee) : Number(cfg.fee);
      const due = fee + Number(cfg.refFee) * played;
      const paid = payments.filter(p => p.team === t.id).reduce((s, p) => s + Number(p.amount || 0), 0);
      const insc = payments.filter(p => p.team === t.id && p.concept === 'Inscripción').reduce((s, p) => s + Number(p.amount || 0), 0);
      return { team: t.id, name: t.name, played, due, paid, bal: due - paid, inscOk: insc >= fee };
    });
  }

  /* deterministic sample league */
  function sample(today) {
    let s = 20261127;
    const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
    const pick = a => a[Math.floor(rnd() * a.length)];
    const start = addDays(today, -((parse(today).getUTCDay() + 7) % 7 || 7) - 35); /* sunday 6 weeks back */
    const cfg = cfgOf({ name: 'Liga Fútbol 7 Oriente', season: 'Torneo Invierno 2026', startDate: start, slots: ['09:00', '10:15'], fields: ['Cancha 1', 'Cancha 2'], vueltas: 1, fee: 3500, refFee: 350, yellowLimit: 3, redGames: 1, playoffTeams: 4 });
    const names = ['Deportivo Ajolotes', 'Real Tlalpan', 'Atlético Xochimilco', 'Halcones FC', 'Juventud Iztapalapa', 'Club Coyotes', 'Unión San Ángel', 'Toros del Sur'];
    const colors = ['#e4572e', '#2e86de', '#16a085', '#8e44ad', '#f1c40f', '#7f8c8d', '#c0392b', '#2c3e50'];
    const delegates = ['Jorge Ramírez', 'Luis Hernández', 'Miguel Torres', 'Andrés Castillo', 'Raúl Mendoza', 'Óscar Flores', 'Daniel Vega', 'Pedro Salinas'];
    const fn = ['Juan', 'Carlos', 'Luis', 'José', 'Miguel', 'Diego', 'Ángel', 'Iván', 'Erick', 'Brandon', 'Kevin', 'Alan', 'Uriel', 'Saúl', 'Omar', 'Héctor', 'Rodrigo', 'Emilio', 'Fernando', 'Sergio'];
    const ln = ['García', 'López', 'Martínez', 'Pérez', 'Sánchez', 'Romero', 'Cruz', 'Morales', 'Reyes', 'Ortiz', 'Jiménez', 'Ruiz', 'Navarro', 'Gómez', 'Díaz', 'Vargas', 'Castro', 'Rojas'];
    const teams = names.map((n, i) => {
      const used = new Set(), players = [];
      for (let k = 0; k < 10; k++) {
        let num; do { num = 1 + Math.floor(rnd() * 30); } while (used.has(num)); used.add(num);
        players.push({ id: 'p' + i + '_' + k, name: pick(fn) + ' ' + pick(ln), num });
      }
      players.sort((a, b) => a.num - b.num);
      return { id: 't' + (i + 1), name: n, color: colors[i], delegate: delegates[i], phone: '55 5' + (100 + i * 37) + ' ' + (2000 + i * 113), players };
    });
    const matches = buildSchedule(teams, cfg).map((m, i) => (m.id = 'm' + String(i + 1).padStart(2, '0'), m));
    const T = id => teams.find(t => t.id === id);
    matches.forEach(m => {
      if (m.date >= today) return;
      m.status = 'fin'; m.ref = pick(['Árbitro Ramos', 'Árbitro Lara', 'Árbitro Ibarra']);
      const ev = [];
      [m.home, m.away].forEach(tid => {
        const g = Math.floor(rnd() * 4.2);
        for (let k = 0; k < g; k++) ev.push({ id: uid('e'), t: 'gol', team: tid, player: pick(T(tid).players.slice(3)).id, min: 1 + Math.floor(rnd() * 50) });
        const f = 2 + Math.floor(rnd() * 5);
        for (let k = 0; k < f; k++) ev.push({ id: uid('e'), t: 'falta', team: tid, player: pick(T(tid).players).id, min: 1 + Math.floor(rnd() * 50) });
        if (rnd() < 0.35) ev.push({ id: uid('e'), t: 'am', team: tid, player: pick(T(tid).players).id, min: 1 + Math.floor(rnd() * 50) });
      });
      m.events = ev;
    });
    /* guaranteed storylines: accumulated yellows and a red in the last played round */
    const played = matches.filter(m => m.status === 'fin');
    const lastRound = Math.max(0, ...played.map(m => m.round));
    const p1 = T('t3').players[4];
    played.forEach(m => m.events = m.events.filter(e => !(e.player === p1.id && e.t === 'am')));
    played.filter(m => m.home === 't3' || m.away === 't3').slice(-3).forEach(m => m.events.push({ id: uid('e'), t: 'am', team: 't3', player: p1.id, min: 30 + m.round }));
    const rm = played.find(m => m.round === lastRound && (m.home === 't6' || m.away === 't6'));
    if (rm) rm.events.push({ id: uid('e'), t: 'roja', team: 't6', player: T('t6').players[2].id, min: 41 });
    played.forEach(m => { m.events.sort((a, b) => a.min - b.min); const [h, a] = score(m); m.hs = h; m.as = a; });
    const payments = [];
    teams.forEach((t, i) => {
      const insc = i % 3 === 2 ? 2000 : 3500;
      payments.push({ id: 'pay' + i + 'a', team: t.id, concept: 'Inscripción', amount: insc, date: addDays(start, -7 + (i % 4)), method: i % 2 ? 'Transferencia' : 'Efectivo', note: '' });
      if (i % 4 !== 1) payments.push({ id: 'pay' + i + 'b', team: t.id, concept: 'Arbitraje', amount: 350 * (lastRound - (i % 3)), date: addDays(today, -5 - i), method: 'Efectivo', note: '' });
    });
    const refs = ['Árbitro Ibarra', 'Árbitro Lara', 'Árbitro Ramos'].map((name, i) => ({ id: 'r' + (i + 1), name, ext: false }));
    /* second division: femenil on saturdays, sharing Cancha 1 */
    const d2 = { id: 'd2', name: 'Femenil', startDate: addDays(start, -1), slots: ['16:00', '17:15'], fields: ['Cancha 1'], fee: 2500, refFee: 300 };
    cfg.divs = [{ id: 'd1', name: 'Varonil' }, d2];
    teams.forEach(t => t.div = 'd1'); matches.forEach(m => m.div = 'd1');
    const fw = ['Ana', 'Fernanda', 'Daniela', 'Valeria', 'Mariana', 'Karla', 'Paola', 'Andrea', 'Ximena', 'Brenda', 'Diana', 'Lucía', 'Sofía', 'Itzel', 'Regina'];
    const n2 = ['Guerreras FC', 'Club Gacelas', 'Atlético Lince', 'Real Coyoacán', 'Deportivo Aztecas', 'Las Panteras'];
    const c2 = ['#d35400', '#1abc9c', '#9b59b6', '#34495e', '#e84393', '#27ae60'];
    const teams2 = n2.map((n, i) => {
      const used = new Set(), players = [];
      for (let k = 0; k < 9; k++) { let num; do { num = 1 + Math.floor(rnd() * 25); } while (used.has(num)); used.add(num); players.push({ id: 'q' + i + '_' + k, name: pick(fw) + ' ' + pick(ln), num }); }
      players.sort((a, b) => a.num - b.num);
      return { id: 't' + (9 + i), div: 'd2', name: n, color: c2[i], delegate: pick(fw) + ' ' + pick(ln), phone: '55 6' + (200 + i * 41) + ' ' + (3000 + i * 97), players };
    });
    const m2 = buildSchedule(teams2, cfgOf(Object.assign({}, cfg, d2))).map((m, i) => (m.id = 'f' + String(i + 1).padStart(2, '0'), m.div = 'd2', m));
    m2.forEach(m => {
      if (m.date >= today) return;
      m.status = 'fin'; m.ref = pick(['Árbitro Lara', 'Árbitro Ibarra']);
      const ev = [];
      [m.home, m.away].forEach(tid => {
        const P = teams2.find(t => t.id === tid).players, g = Math.floor(rnd() * 4);
        for (let k = 0; k < g; k++) ev.push({ id: uid('e'), t: 'gol', team: tid, player: pick(P.slice(2)).id, min: 1 + Math.floor(rnd() * 50) });
        for (let k = 0; k < 2 + Math.floor(rnd() * 4); k++) ev.push({ id: uid('e'), t: 'falta', team: tid, player: pick(P).id, min: 1 + Math.floor(rnd() * 50) });
        if (rnd() < 0.25) ev.push({ id: uid('e'), t: 'am', team: tid, player: pick(P).id, min: 1 + Math.floor(rnd() * 50) });
      });
      m.events = ev.sort((a, b) => a.min - b.min); const [h, a] = score(m); m.hs = h; m.as = a;
    });
    teams2.forEach((t, i) => payments.push({ id: 'payf' + i, team: t.id, concept: 'Inscripción', amount: 2500, date: addDays(start, -6), method: 'Efectivo', note: '' }));
    return { cfg, teams: teams.concat(teams2), matches: matches.concat(m2), payments, refs };
  }

  return { roundDate, publishDate, openState, lateFee, buildRound, atRisk, awards, h2h, DEF, cfgOf, uid, addDays, diffDays, parse, toYmd, roundRobin, buildSchedule, score, byWhen, winner, standings, sanctions, suspendedIn, playerStats, seedPlayoffs, nextPhase, balances, sample };
})();
if (typeof module !== 'undefined') module.exports = Core;

export default Core;
