-- Cachirul · esquema de base de datos (Supabase / Postgres)
-- Pegar completo en Supabase > SQL Editor > New query > Run. Se puede volver a correr sin romper nada.

-- ============ Tablas ============
create table if not exists public.leagues (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  name text not null check (char_length(name) between 2 and 80),
  status text not null default 'prueba',
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

-- admins y árbitros de cada liga (los dueños de equipo se guardan en el propio equipo)
create table if not exists public.members (
  league_id uuid not null references public.leagues on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('admin', 'referee')),
  name text,
  email text,
  created_at timestamptz not null default now(),
  primary key (league_id, user_id, role)
);

-- todos los datos de la liga como documentos: config, teams, matches, payments, refs, sanctions, claims...
create table if not exists public.docs (
  league_id uuid not null references public.leagues on delete cascade,
  col text not null check (col in ('config', 'teams', 'matches', 'payments', 'refs', 'sanctions', 'claims', 'teampriv', 'leaguepriv', 'prefs')),
  id text not null check (char_length(id) between 1 and 80),
  body jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (league_id, col, id)
);
create index if not exists docs_league_col on public.docs (league_id, col);

-- ============ Acceso de la API (las reglas RLS de abajo deciden qué filas ve y cambia cada quien) ============
grant usage on schema public to anon, authenticated;
grant select on public.leagues, public.docs to anon, authenticated;
grant update on public.leagues to authenticated;
grant insert, update, delete on public.docs to authenticated;
grant select, delete on public.members to authenticated;

-- ============ Funciones de permisos ============
create or replace function public.is_admin(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where league_id = l and user_id = auth.uid() and role = 'admin');
$$;

create or replace function public.is_ref(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where league_id = l and user_id = auth.uid() and role in ('admin', 'referee'));
$$;

create or replace function public.owns_team(l uuid, tid text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from docs where league_id = l and col = 'teams' and id = tid and (body -> 'owners') ? auth.uid()::text);
$$;

create or replace function public.owns_any(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from docs where league_id = l and col = 'teams' and (body -> 'owners') ? auth.uid()::text);
$$;

-- ============ Reglas de seguridad (RLS) ============
alter table public.leagues enable row level security;
alter table public.members enable row level security;
alter table public.docs enable row level security;

drop policy if exists leagues_read on public.leagues;
create policy leagues_read on public.leagues for select using (true);
drop policy if exists leagues_admin_update on public.leagues;
create policy leagues_admin_update on public.leagues for update using (public.is_admin(id)) with check (public.is_admin(id));

drop policy if exists members_read on public.members;
create policy members_read on public.members for select using (user_id = auth.uid() or public.is_admin(league_id));
drop policy if exists members_admin_write on public.members;
create policy members_admin_write on public.members for delete using (public.is_admin(league_id) and user_id <> auth.uid());

-- lectura: lo público lo ve cualquiera; pagos, reclamos y datos privados solo quien corresponde
drop policy if exists docs_read on public.docs;
create policy docs_read on public.docs for select using (
  col in ('config', 'teams', 'matches', 'refs', 'sanctions')
  or (col = 'payments' and (public.is_admin(league_id) or public.owns_team(league_id, body ->> 'team')))
  or (col = 'claims' and (public.is_ref(league_id) or public.owns_team(league_id, body ->> 'team') or public.owns_team(league_id, body ->> 'against')))
  or (col = 'teampriv' and (public.is_admin(league_id) or public.owns_team(league_id, id)))
  or (col = 'leaguepriv' and public.is_admin(league_id))
  or (col = 'prefs' and id = auth.uid()::text)
);

drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert with check (
  public.is_admin(league_id)
  or (col in ('matches', 'refs') and public.is_ref(league_id))
  or (col = 'claims' and (public.is_ref(league_id) or (public.owns_team(league_id, body ->> 'team') and body ->> 'by' = auth.uid()::text)))
  or (col = 'teams' and auth.uid() is not null and body -> 'owners' = jsonb_build_array(auth.uid()::text) and body ->> 'st' = 'pend')
  or (col = 'teampriv' and public.owns_team(league_id, id))
  or (col = 'prefs' and id = auth.uid()::text)
);

drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update using (
  public.is_admin(league_id)
  or (col in ('matches', 'refs', 'teams') and public.is_ref(league_id))
  or (col in ('teams', 'teampriv') and public.owns_team(league_id, id))
  or (col = 'prefs' and id = auth.uid()::text)
) with check (
  public.is_admin(league_id)
  or (col in ('matches', 'refs', 'teams') and public.is_ref(league_id))
  or (col in ('teams', 'teampriv') and public.owns_team(league_id, id))
  or (col = 'prefs' and id = auth.uid()::text)
);

drop policy if exists docs_delete on public.docs;
create policy docs_delete on public.docs for delete using (
  public.is_admin(league_id) or (col = 'prefs' and id = auth.uid()::text)
);

-- registro de jugadores cerrado: ya se jugó la jornada de cierre de su división y el equipo jugó antes del cierre;
-- un equipo que llegó después puede registrar hasta antes de su tercer partido; la liga puede dar prórroga
create or replace function public.roster_locked(l uuid, tid text, d text) returns boolean
language sql stable security definer set search_path = public as $$
  with c as (select body from public.docs where league_id = l and col = 'config' and id = 'league'),
  x as (
    select coalesce(
      nullif((select dv ->> 'cierreJ' from c, jsonb_array_elements(coalesce(c.body -> 'divs', '[]')) dv where dv ->> 'id' = d limit 1), ''),
      nullif(c.body ->> 'cierreJ', ''), '0')::int as cj,
      (select dv ->> 'id' from c, jsonb_array_elements(coalesce(c.body -> 'divs', '[]')) dv limit 1) as d0
    from c),
  mine as (select (m.body ->> 'round')::int as r from public.docs m where m.league_id = l and m.col = 'matches'
      and m.body ->> 'phase' = 'R' and coalesce(m.body ->> 'status', 'prog') <> 'prog' and (m.body ->> 'round') ~ '^\d+$'
      and (m.body ->> 'home' = tid or m.body ->> 'away' = tid))
  select coalesce((select cj from x), 0) > 0
    and exists (select 1 from public.docs m, x where m.league_id = l and m.col = 'matches'
      and coalesce(m.body ->> 'div', x.d0, '') = coalesce(d, x.d0, '')
      and m.body ->> 'phase' = 'R' and coalesce(m.body ->> 'status', 'prog') <> 'prog'
      and (m.body ->> 'round') ~ '^\d+$' and (m.body ->> 'round')::int >= x.cj)
    and not coalesce((select (t.body -> 'prorroga' ->> 'upto')::int > (select count(*) from mine) from public.docs t
      where t.league_id = l and t.col = 'teams' and t.id = tid and (t.body -> 'prorroga' ->> 'upto') ~ '^\d+$'), false)
    and (exists (select 1 from mine, x where mine.r <= x.cj) or (select count(*) from mine) >= 3);
$$;

-- ============ Candado de validación ============
-- un dueño no puede aprobar su propio equipo ni a sus jugadores, ni cambiar quién es dueño
create or replace function public.guard_team() returns trigger
language plpgsql security definer set search_path = public as $$
declare p jsonb; old_p jsonb;
begin
  if new.col <> 'teams' or public.is_ref(new.league_id) or current_setting('cachirul.bypass', true) = 'on' then
    new.updated_at := now(); return new;
  end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from jsonb_array_elements(coalesce(new.body -> 'players', '[]')) x where coalesce(x ->> 'st', 'ok') <> 'pend') then
      raise exception 'Los jugadores nuevos deben quedar por validar';
    end if;
    -- la cuota y las prórrogas las pone la liga, nunca quien inscribe
    new.body := new.body - 'fee' - 'prorroga' - 'prorrogas';
  else
    if (new.body ->> 'st') is distinct from (old.body ->> 'st')
       and not (old.body ->> 'st' = 'rech' and new.body ->> 'st' = 'pend') then
      raise exception 'Solo la liga puede cambiar el estado del equipo';
    end if;
    if (new.body -> 'owners') is distinct from (old.body -> 'owners') then
      raise exception 'Los dueños se vinculan con el código del equipo';
    end if;
    if (new.body -> 'fee') is distinct from (old.body -> 'fee') or (new.body ->> 'div') is distinct from (old.body ->> 'div')
       or (new.body -> 'prorroga') is distinct from (old.body -> 'prorroga') or (new.body -> 'prorrogas') is distinct from (old.body -> 'prorrogas') then
      raise exception 'Solo la liga puede cambiar la cuota, la división o las prórrogas del equipo';
    end if;
    if public.roster_locked(new.league_id, new.id, new.body ->> 'div') and exists (
      select 1 from jsonb_array_elements(coalesce(new.body -> 'players', '[]')) x
      where not exists (select 1 from jsonb_array_elements(coalesce(old.body -> 'players', '[]')) y where y ->> 'id' = x ->> 'id')) then
      raise exception 'El registro de jugadores ya cerró para este equipo';
    end if;
    for p in select * from jsonb_array_elements(coalesce(new.body -> 'players', '[]')) loop
      if coalesce(p ->> 'st', 'ok') = 'ok' then
        select x into old_p from jsonb_array_elements(coalesce(old.body -> 'players', '[]')) x where x ->> 'id' = p ->> 'id';
        if old_p is null or coalesce(old_p ->> 'st', 'ok') <> 'ok' then
          raise exception 'Solo la liga puede aprobar jugadores';
        end if;
      end if;
    end loop;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists docs_guard on public.docs;
create trigger docs_guard before insert or update on public.docs for each row execute function public.guard_team();

-- ============ Acciones (RPC) ============
-- crear una liga: quien la crea queda como administrador
create or replace function public.create_league(p_slug text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare l uuid; s text := lower(trim(p_slug));
begin
  if auth.uid() is null then raise exception 'Inicia sesión para crear una liga'; end if;
  if s in ('api', 'admin', 'app', 'www', 'login', 'entrar', 'ayuda', 'precios', 'demo', 'nueva', 'liga', 'ligas', 'cachirul', 'soporte', 'hola', 'blog', 'terminos', 'privacidad') then
    raise exception 'Ese enlace está reservado; elige otro';
  end if;
  if (select count(*) from leagues where created_by = auth.uid()) >= 5 then
    raise exception 'Límite de ligas por cuenta alcanzado; escríbenos a hola@cachirul.com.mx';
  end if;
  insert into leagues (slug, name, created_by) values (s, trim(p_name), auth.uid()) returning id into l;
  insert into members (league_id, user_id, role, email) values (l, auth.uid(), 'admin', auth.jwt() ->> 'email');
  return l;
end $$;

-- ============ Intentos con códigos (contra fuerza bruta) ============
-- más de 10 códigos equivocados en una hora bloquea a esa cuenta una hora
create table if not exists public.code_attempts (
  user_id uuid not null, at timestamptz not null default now()
);
create index if not exists code_attempts_user on public.code_attempts (user_id, at);
alter table public.code_attempts enable row level security;
create or replace function public.code_blocked() returns boolean
language sql security definer set search_path = public as $$
  select (select count(*) from public.code_attempts where user_id = auth.uid() and at > now() - interval '1 hour') >= 10;
$$;
revoke all on function public.code_blocked() from public, anon, authenticated;

-- un dueño vincula su cuenta a su equipo con el código que le da la liga (devuelve null si el código no es válido)
create or replace function public.claim_team(p_league uuid, p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare tid text;
begin
  if auth.uid() is null then raise exception 'Inicia sesión primero'; end if;
  if public.code_blocked() then raise exception 'Demasiados intentos con códigos. Espera una hora o pide ayuda a la liga.'; end if;
  select id into tid from docs where league_id = p_league and col = 'teampriv'
    and upper(body ->> 'code') = upper(trim(p_code)) and char_length(trim(p_code)) = 6 limit 1;
  if tid is null then insert into code_attempts (user_id) values (auth.uid()); return null; end if;
  perform set_config('cachirul.bypass', 'on', true);
  update docs set body = jsonb_set(body, '{owners}',
      (select coalesce(jsonb_agg(distinct v), '[]'::jsonb) from jsonb_array_elements_text(coalesce(body -> 'owners', '[]') || to_jsonb(auth.uid()::text)) v))
    where league_id = p_league and col = 'teams' and id = tid;
  return tid;
end $$;

-- un árbitro entra a la liga con el código de árbitros (devuelve false si el código no es válido)
create or replace function public.join_referee(p_league uuid, p_code text, p_name text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión primero'; end if;
  if public.code_blocked() then raise exception 'Demasiados intentos con códigos. Espera una hora o pide ayuda a la liga.'; end if;
  if not exists (select 1 from docs where league_id = p_league and col = 'leaguepriv' and id = 'codes'
                 and upper(body ->> 'ref') = upper(trim(p_code)) and char_length(trim(p_code)) = 6) then
    insert into code_attempts (user_id) values (auth.uid());
    return false;
  end if;
  insert into members (league_id, user_id, role, name, email)
    values (p_league, auth.uid(), 'referee', left(trim(p_name), 60), auth.jwt() ->> 'email')
    on conflict (league_id, user_id, role) do update set name = excluded.name;
  return true;
end $$;

-- el admin agrega a otro administrador por correo (debe haber entrado una vez a Cachirul)
create or replace function public.add_admin(p_league uuid, p_email text) returns boolean
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if not public.is_admin(p_league) then raise exception 'Solo un administrador puede hacerlo'; end if;
  select id into u from auth.users where lower(email) = lower(trim(p_email));
  if u is null then raise exception 'Esa persona debe entrar una vez a Cachirul con ese correo antes de hacerla administradora'; end if;
  insert into members (league_id, user_id, role, email) values (p_league, u, 'admin', lower(trim(p_email))) on conflict do nothing;
  return true;
end $$;

-- mis permisos en una liga
create or replace function public.my_roles(p_league uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(role), '{}') from members where league_id = p_league and user_id = auth.uid();
$$;

revoke all on function public.create_league, public.claim_team, public.join_referee, public.add_admin from anon;
grant execute on function public.create_league, public.claim_team, public.join_referee, public.add_admin, public.my_roles to authenticated;
grant execute on function public.my_roles to anon;

-- ============ Tiempo real ============
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- ============ Fotos (Storage) ============
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 4194304, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 4194304, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- nombre de archivo: <id de liga>_<aleatorio>.jpg ; sube quien es árbitro/admin o dueño de un equipo de esa liga
create or replace function public.can_upload(objname text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare l uuid;
begin
  begin l := left(objname, 36)::uuid; exception when others then return false; end;
  return public.is_ref(l) or public.owns_any(l);
end $$;

-- fotos privadas: las ven la liga, sus árbitros y el dueño del equipo del jugador; el público ve iniciales
create or replace function public.can_view_photo(objname text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare l uuid;
begin
  begin l := left(objname, 36)::uuid; exception when others then return false; end;
  return public.is_ref(l) or exists (
    select 1 from docs t, jsonb_array_elements(coalesce(t.body -> 'players', '[]')) p
    where t.league_id = l and t.col = 'teams' and coalesce(t.body -> 'owners', '[]') ? auth.uid()::text and p ->> 'photo' = objname);
end $$;
drop policy if exists photos_select on storage.objects;
create policy photos_select on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.can_view_photo(name));

drop policy if exists photos_insert on storage.objects;
create policy photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.can_upload(name));
