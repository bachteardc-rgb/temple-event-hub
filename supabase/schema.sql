-- ============================================================================
--  사찰 행사 신청·관리 (범용판) — Supabase(PostgreSQL) 스키마 + teh_api RPC
-- ----------------------------------------------------------------------------
--  · gas/Code.gs(Google Sheets + Apps Script) 백엔드를 그대로 옮긴 것입니다.
--    24개 액션 · 데이터 구조 · 응답 필드(camelCase) · 초기 시드(행사 4종 ·
--    신청 20건 · 대기자 1건 · 계정 11개)를 기존과 똑같이 맞춥니다.
--  · 모든 표(teh_*)는 RLS 켜짐 + 외부 정책 없음 + anon/authenticated 권한 회수.
--    외부에는 public.teh_api(text, jsonb) 단일 RPC(SECURITY DEFINER)만 열립니다.
--  · 관리자·직원 비밀번호는 계정별 소금값 + SHA-256 해시로 저장합니다.
--  · 주민등록번호(rrn)는 직원 응답에서 통째로 빠지고 관리자만 볼 수 있습니다.
--  · 이 파일에는 DB 비밀번호·API 키 같은 시크릿이 없습니다.
--    (초기 계정 비밀번호 temple1234는 기존 gas/Code.gs 시드와 같은 값입니다.)
--
--  실행 방법: Supabase Dashboard → SQL Editor 에 이 파일 전체를 붙여 넣고 Run.
--  ※ 다시 실행하면 모든 자료가 초기 예시 상태로 되돌아갑니다.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0. 기존 객체 정리 (다시 실행 가능하도록)
-- ----------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'teh\_%'
  loop
    execute 'drop function if exists ' || r.sig || ' cascade';
  end loop;
end $$;

drop table if exists public.teh_archives;
drop table if exists public.teh_sessions;
drop table if exists public.teh_settings;
drop table if exists public.teh_accounts;
drop table if exists public.teh_waitlist;
drop table if exists public.teh_details;
drop table if exists public.teh_apps;
drop table if exists public.teh_events;

-- ----------------------------------------------------------------------------
-- 1. 표 (신청접수·세부명단·대기자명단·계정관리·설정·보관·세션)
-- ----------------------------------------------------------------------------
create table public.teh_events (
  id              text primary key,
  title           text not null default '',
  type            text not null,
  schedule        text not null default '',
  place           text not null default '',
  capacity        integer not null default 0,
  fee_type        text not null default 'free',
  fee_amount      integer not null default 0,
  fee_note        text not null default '',
  fee_tiers       text not null default '',
  bank_name       text not null default '',
  account_number  text not null default '',
  account_holder  text not null default '',
  notice          text not null default '',
  detail          text not null default '',
  supplies        text not null default '',
  contact         text not null default '',
  boarding_places text not null default '',
  poster          text not null default '',
  status          text not null default 'open',
  rrn_purged_at   text not null default '',
  created_at      text not null default '',
  updated_at      text not null default ''
);

create table public.teh_apps (
  app_no         text not null,
  event_id       text not null,
  event_title    text not null default '',
  type           text not null default '',
  applicant_name text not null default '',
  phone          text not null default '',
  depositor      text not null default '',
  deposit_date   text not null default '',
  headcount      integer not null default 0,
  fee            integer not null default 0,
  payment_status text not null default '미확인',
  attended       text not null default '미출석',
  summary        text not null default '',
  wish           text not null default '',
  data           jsonb not null default '{}'::jsonb,
  created_at     text not null default '',
  updated_at     text not null default '',
  checked_by     text not null default '',
  checked_at     text not null default '',
  attended_by    text not null default '',
  attended_at    text not null default '',
  primary key (event_id, app_no)
);
create index teh_apps_event_idx on public.teh_apps (event_id);
create index teh_apps_name_phone_idx on public.teh_apps (applicant_name, phone);

create table public.teh_details (
  id          bigserial primary key,
  app_no      text not null default '',
  event_id    text not null default '',
  event_title text not null default '',
  role        text not null default '',
  name        text not null default '',
  gender      text not null default '',
  birth       text not null default '',
  school      text not null default '',
  rrn         text not null default '',
  phone       text not null default '',
  extra       text not null default '',
  note        text not null default ''
);
create index teh_details_event_idx on public.teh_details (event_id);
create index teh_details_app_idx on public.teh_details (event_id, app_no);

create table public.teh_waitlist (
  wait_no     text not null,
  event_id    text not null,
  event_title text not null default '',
  name        text not null default '',
  phone       text not null default '',
  headcount   integer not null default 0,
  memo        text not null default '',
  status      text not null default '대기',
  created_at  text not null default '',
  handled_by  text not null default '',
  handled_at  text not null default '',
  primary key (event_id, wait_no)
);

create table public.teh_accounts (
  id         text primary key,
  name       text not null default '',
  role       text not null default '직원',
  salt       text not null default '',
  hash       text not null default '',
  active     boolean not null default true,
  created_at text not null default '',
  last_login text not null default ''
);

create table public.teh_settings (
  key         text primary key,
  value       text not null default '',
  description text not null default ''
);

create table public.teh_sessions (
  token      text primary key,
  account_id text not null,
  expires_at timestamptz not null
);
create index teh_sessions_account_idx on public.teh_sessions (account_id);

-- 기존 '보관_연도' 시트에 해당하는 보관 자료
create table public.teh_archives (
  id           bigserial primary key,
  archived_at  text not null default '',
  year         text not null default '',
  event_id     text not null default '',
  event_title  text not null default '',
  kind         text not null default '',
  no           text not null default '',
  name         text not null default '',
  phone        text not null default '',
  headcount    integer,
  fee          integer,
  payment_status text not null default '',
  attended     text not null default '',
  summary      text not null default '',
  payload      jsonb
);

-- ----------------------------------------------------------------------------
-- 2. 도우미 함수
-- ----------------------------------------------------------------------------
create function public.teh_now() returns text language sql stable as $$
  select to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI');
$$;

create function public.teh_fail(p_msg text, p_code text default 'ERR') returns void language plpgsql as $$
begin
  raise exception using errcode = 'P0001', message = coalesce(p_msg, '처리하지 못했습니다.'), detail = coalesce(p_code, 'ERR');
end $$;

create function public.teh_clean(p text, p_max integer default 200) returns text language sql immutable as $$
  select left(btrim(coalesce(p, '')), coalesce(p_max, 200));
$$;

create function public.teh_as_int(p jsonb) returns integer language plpgsql immutable as $$
declare v numeric;
begin
  if p is null or jsonb_typeof(p) = 'null' then return 0; end if;
  begin
    v := (p #>> '{}')::numeric;
  exception when others then
    return 0;
  end;
  if v is null then return 0; end if;
  if v > 2147483647 then return 2147483647; end if;
  if v < -2147483648 then return -2147483648; end if;
  return trunc(v)::integer;
end $$;

create function public.teh_clamp_amount(p jsonb) returns integer language plpgsql immutable as $$
declare n integer;
begin
  n := public.teh_as_int(p);
  if n < 0 then n := 0; end if;
  if n > 10000000 then n := 10000000; end if;
  return n;
end $$;

create function public.teh_pad2(p integer) returns text language sql immutable as $$
  select lpad(greatest(p, 0)::text, 2, '0');
$$;

create function public.teh_is_valid_date(p text) returns boolean language plpgsql immutable as $$
declare m text[]; y integer; mo integer; d integer;
begin
  m := regexp_match(coalesce(p, ''), '^(\d{4})-(\d{2})-(\d{2})$');
  if m is null then return false; end if;
  y := m[1]::integer; mo := m[2]::integer; d := m[3]::integer;
  if y < 1 or mo < 1 or mo > 12 or d < 1 then return false; end if;
  return d <= extract(day from (make_date(y, mo, 1) + interval '1 month - 1 day'))::integer;
end $$;

create function public.teh_only_digits(p text) returns text language sql immutable as $$
  select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g');
$$;

create function public.teh_is_valid_phone(p text) returns boolean language sql immutable as $$
  select btrim(coalesce(p, '')) ~ '^01[016789]-[0-9]{3,4}-[0-9]{4}$';
$$;

create function public.teh_is_valid_rrn(p text) returns boolean language sql immutable as $$
  select btrim(coalesce(p, '')) ~ '^[0-9]{6}-[0-9]{7}$';
$$;

create function public.teh_safe_url(p text) returns boolean language sql immutable as $$
  select coalesce(p, '') ~* '^https?://' or coalesce(p, '') ~* '^data:image/(png|jpe?g|gif|webp|svg\+xml);';
$$;

-- GAS hashPassword_ 와 같은 방식: hex(SHA-256(salt + ':' + password))
create function public.teh_hash_password(p_password text, p_salt text) returns text language sql immutable as $$
  select encode(sha256(convert_to(coalesce(p_salt, '') || ':' || coalesce(p_password, ''), 'UTF8')), 'hex');
$$;

create function public.teh_new_salt() returns text language sql volatile as $$
  select left(replace(gen_random_uuid()::text, '-', ''), 24);
$$;

create function public.teh_parse_tiers(p_text text) returns jsonb language plpgsql immutable as $$
declare
  line text; m text[]; out jsonb := '{}'::jsonb; k text; v integer;
begin
  for line in select unnest(regexp_split_to_array(coalesce(p_text, ''), E'[\n,]')) loop
    m := regexp_match(line, '^\s*([^:：]+?)\s*[:：]\s*([0-9,]+)\s*$');
    if m is not null then
      k := btrim(m[1]);
      v := coalesce(nullif(replace(m[2], ',', ''), '')::integer, 0);
      out := out || jsonb_build_object(k, v);
    end if;
  end loop;
  return out;
end $$;

create function public.teh_boarding_list(p_raw text) returns text[] language plpgsql immutable as $$
declare s text; r text[] := array[]::text[];
begin
  if btrim(coalesce(p_raw, '')) = '' then
    return array['사찰 정문', '시내 중심가'];
  end if;
  foreach s in array regexp_split_to_array(coalesce(p_raw, ''), E'[\n,]') loop
    if btrim(s) <> '' then r := array_append(r, btrim(s)); end if;
  end loop;
  return r;
end $$;

-- ----------------------------------------------------------------------------
-- 3. 응답 변환 (gas/Code.gs 와 같은 camelCase 필드)
-- ----------------------------------------------------------------------------
create function public.teh_event_raw_json(e public.teh_events) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'id', e.id, 'title', e.title, 'type', e.type, 'schedule', e.schedule, 'place', e.place,
    'capacity', e.capacity, 'feeType', e.fee_type, 'feeAmount', e.fee_amount, 'feeNote', e.fee_note,
    'feeTiers', e.fee_tiers, 'bankName', e.bank_name, 'accountNumber', e.account_number, 'accountHolder', e.account_holder,
    'notice', e.notice, 'detail', e.detail, 'supplies', e.supplies, 'contact', e.contact,
    'boardingPlaces', e.boarding_places, 'poster', e.poster, 'status', e.status,
    'rrnPurgedAt', e.rrn_purged_at, 'createdAt', e.created_at, 'updatedAt', e.updated_at
  );
$$;

create function public.teh_event_with_counts(e public.teh_events) returns jsonb language plpgsql stable as $$
declare cnt integer; head integer; rem integer; wcnt integer;
begin
  select count(*), coalesce(sum(headcount), 0) into cnt, head
    from public.teh_apps
    where event_id = e.id and payment_status <> '취소·환불';
  select count(*) into wcnt
    from public.teh_waitlist
    where event_id = e.id and status = '대기';
  rem := greatest(0, coalesce(e.capacity, 0) - coalesce(head, 0));
  return public.teh_event_raw_json(e) || jsonb_build_object(
    'appliedCount', coalesce(cnt, 0),
    'appliedHeadcount', coalesce(head, 0),
    'remaining', rem,
    'isFull', (rem <= 0),
    'waitCount', coalesce(wcnt, 0)
  );
end $$;

create function public.teh_app_json(a public.teh_apps) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'appNo', a.app_no, 'eventId', a.event_id, 'eventTitle', a.event_title, 'type', a.type,
    'applicantName', a.applicant_name, 'phone', a.phone, 'depositor', a.depositor, 'depositDate', a.deposit_date,
    'headcount', a.headcount, 'fee', a.fee, 'paymentStatus', a.payment_status, 'attended', a.attended,
    'summary', a.summary, 'wish', a.wish, 'data', coalesce(a.data, '{}'::jsonb),
    'createdAt', a.created_at, 'updatedAt', a.updated_at,
    'checkedBy', a.checked_by, 'checkedAt', a.checked_at, 'attendedBy', a.attended_by, 'attendedAt', a.attended_at
  );
$$;

-- p_is_admin 이 false(직원)이면 rrn 키를 통째로 뺀다.
create function public.teh_detail_json(d public.teh_details, p_is_admin boolean default false) returns jsonb language sql stable as $$
  select case when p_is_admin then
    jsonb_build_object(
      'appNo', d.app_no, 'eventId', d.event_id, 'eventTitle', d.event_title, 'role', d.role, 'name', d.name,
      'gender', d.gender, 'birth', d.birth, 'school', d.school, 'rrn', d.rrn, 'phone', d.phone, 'extra', d.extra, 'note', d.note
    )
  else
    jsonb_build_object(
      'appNo', d.app_no, 'eventId', d.event_id, 'eventTitle', d.event_title, 'role', d.role, 'name', d.name,
      'gender', d.gender, 'birth', d.birth, 'school', d.school, 'phone', d.phone, 'extra', d.extra, 'note', d.note
    )
  end;
$$;

create function public.teh_wait_json(w public.teh_waitlist) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'waitNo', w.wait_no, 'eventId', w.event_id, 'eventTitle', w.event_title, 'name', w.name, 'phone', w.phone,
    'headcount', w.headcount, 'memo', w.memo, 'status', w.status, 'createdAt', w.created_at,
    'handledBy', w.handled_by, 'handledAt', w.handled_at
  );
$$;

create function public.teh_account_json(a public.teh_accounts) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'id', a.id, 'name', a.name, 'role', a.role, 'active', a.active,
    'createdAt', a.created_at, 'lastLogin', coalesce(a.last_login, '')
  );
$$;

create function public.teh_settings_json() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'templeName', coalesce((select value from public.teh_settings where key = 'templeName'), '○○사찰'),
    'defaultContact', coalesce((select value from public.teh_settings where key = 'defaultContact'), ''),
    'listIntro', coalesce((select value from public.teh_settings where key = 'listIntro'), '')
  );
$$;

create function public.teh_events_list() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(public.teh_event_with_counts(e) order by
    case e.status when 'open' then 0 when 'upcoming' then 1 when 'closed' then 2 when 'archived' then 3 else 9 end,
    e.created_at asc), '[]'::jsonb)
  from public.teh_events e;
$$;

create function public.teh_event_data_json(ev public.teh_events, p_is_admin boolean) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'event', public.teh_event_with_counts(ev),
    'applications', coalesce((select jsonb_agg(public.teh_app_json(a) order by a.app_no) from public.teh_apps a where a.event_id = ev.id), '[]'::jsonb),
    'details', coalesce((select jsonb_agg(public.teh_detail_json(d, p_is_admin) order by d.id) from public.teh_details d where d.event_id = ev.id), '[]'::jsonb),
    'waitlist', coalesce((select jsonb_agg(public.teh_wait_json(w) order by w.wait_no) from public.teh_waitlist w where w.event_id = ev.id), '[]'::jsonb),
    'archived', (ev.status = 'archived')
  );
$$;

create function public.teh_archives_json() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'sheetName', '보관_' || x.year,
    'at', x.at_max,
    'eventId', x.first_event_id,
    'eventTitle', x.first_event_title,
    'applications', x.applications,
    'details', x.details,
    'waitlist', x.waitlist
  ) order by x.first_id), '[]'::jsonb)
  from (
    select
      a.year,
      min(a.id) as first_id,
      max(a.archived_at) as at_max,
      (array_agg(a.event_id order by a.id))[1] as first_event_id,
      (array_agg(a.event_title order by a.id))[1] as first_event_title,
      (count(*) filter (where a.kind = '신청'))::integer as applications,
      coalesce(sum(case when a.kind = '신청' then coalesce(jsonb_array_length(a.payload -> 'details'), 0) else 0 end), 0)::integer as details,
      (count(*) filter (where a.kind = '대기'))::integer as waitlist
    from public.teh_archives a
    group by a.year
  ) x;
$$;

-- ----------------------------------------------------------------------------
-- 4. 인증·세션
-- ----------------------------------------------------------------------------
create function public.teh_authorize(p_token text) returns public.teh_accounts language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts; tok text;
begin
  tok := btrim(coalesce(p_token, ''));
  if tok = '' then perform public.teh_fail('로그인이 필요합니다. 다시 로그인해 주세요.', 'AUTH'); end if;
  select a.* into acc
    from public.teh_sessions s join public.teh_accounts a on a.id = s.account_id
    where s.token = tok and s.expires_at > now();
  if not found then perform public.teh_fail('로그인이 만료되었습니다. 다시 로그인해 주세요.', 'AUTH'); end if;
  if not acc.active then perform public.teh_fail('사용할 수 없는 계정입니다. 다시 로그인해 주세요.', 'AUTH'); end if;
  return acc;
end $$;

create function public.teh_require_admin(p_token text) returns public.teh_accounts language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts;
begin
  acc := public.teh_authorize(p_token);
  if acc.role <> '관리자' then perform public.teh_fail('관리자만 할 수 있는 기능입니다.', 'FORBIDDEN'); end if;
  return acc;
end $$;

create function public.teh_next_app_no(p_event_id text) returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare mx integer := 0; m text[];
begin
  for m in select regexp_match(app_no, '-([0-9]+)$') from public.teh_apps where event_id = p_event_id loop
    if m is not null then mx := greatest(mx, m[1]::integer); end if;
  end loop;
  return upper(p_event_id) || '-' || lpad((mx + 1)::text, 3, '0');
end $$;

create function public.teh_next_wait_no(p_event_id text) returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare mx integer := 0; m text[];
begin
  for m in select regexp_match(wait_no, '-W([0-9]+)$') from public.teh_waitlist where event_id = p_event_id loop
    if m is not null then mx := greatest(mx, m[1]::integer); end if;
  end loop;
  return upper(p_event_id) || '-W' || lpad((mx + 1)::text, 2, '0');
end $$;

-- ----------------------------------------------------------------------------
-- 5. 신청 계산 (computeForType_ 이식)
-- ----------------------------------------------------------------------------
create function public.teh_calc_application(p_ev public.teh_events, p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  out_head integer := 0;
  out_fee integer := 0;
  out_summary text := '';
  out_data jsonb := '{}'::jsonb;
  out_details jsonb := '[]'::jsonb;
  out_wish text := public.teh_clean(p->>'wish', 500);
  i integer;
  n integer;
  ch jsonb; nm text; g text; b text; rrn text;
  clean jsonb := '[]'::jsonb;
  kids_data jsonb := '[]'::jsonb;
  stay text; birth text; dharma text; hope text;
  entries jsonb; en jsonb; kind text; rel text; tiers jsonb; counts jsonb; fee integer; parts text[];
  places text[]; place text; comp integer; people integer;
  k text;
begin
  if p_ev.type = 'family_kids' then
    entries := coalesce(p->'children', '[]'::jsonb);
    if jsonb_typeof(entries) <> 'array' then entries := '[]'::jsonb; end if;
    n := jsonb_array_length(entries);
    if n < 1 or n > 6 then perform public.teh_fail('자녀는 1명 이상 6명까지 입력할 수 있습니다.', 'VALID'); end if;
    for i in 0 .. n - 1 loop
      ch := entries -> i;
      nm := public.teh_clean(ch->>'name', 20);
      if nm = '' then perform public.teh_fail('자녀 ' || (i + 1) || '의 성명을 입력해 주세요.', 'VALID'); end if;
      g := public.teh_clean(ch->>'gender', 2);
      if g <> '여' and g <> '남' then perform public.teh_fail('자녀 ' || (i + 1) || '의 성별을 골라 주세요.', 'VALID'); end if;
      b := public.teh_clean(ch->>'birth', 10);
      if not public.teh_is_valid_date(b) then perform public.teh_fail('자녀 ' || (i + 1) || '의 생년월일을 입력해 주세요.', 'VALID'); end if;
      rrn := btrim(coalesce(ch->>'rrn', ''));
      if not public.teh_is_valid_rrn(rrn) then perform public.teh_fail('자녀 ' || (i + 1) || '의 주민등록번호 13자리를 입력해 주세요.', 'VALID'); end if;
      clean := clean || jsonb_build_array(jsonb_build_object(
        'name', nm, 'gender', g, 'birth', b, 'school', public.teh_clean(ch->>'school', 40), 'rrn', rrn));
    end loop;
    out_head := n;
    if p_ev.fee_type = 'fixed' then out_fee := coalesce(p_ev.fee_amount, 0) * n;
    elsif p_ev.fee_type = 'donation' then out_fee := public.teh_clamp_amount(p->'amount');
    end if;
    out_summary := '자녀 ' || (clean->0->>'name') || case when n > 1 then ' 외 ' || (n - 1) || '명' else '' end;
    for i in 0 .. n - 1 loop
      kids_data := kids_data || jsonb_build_array(jsonb_build_object(
        'name', clean->i->>'name', 'gender', clean->i->>'gender', 'birth', clean->i->>'birth', 'school', clean->i->>'school'));
      out_details := out_details || jsonb_build_array(jsonb_build_object(
        'role', '아동', 'name', clean->i->>'name', 'gender', clean->i->>'gender', 'birth', clean->i->>'birth',
        'school', clean->i->>'school', 'rrn', clean->i->>'rrn', 'phone', '',
        'extra', '보호자 ' || public.teh_clean(p->>'applicantName', 30), 'note', ''));
    end loop;
    out_data := jsonb_build_object('children', kids_data);

  elsif p_ev.type = 'individual' then
    g := public.teh_clean(p->>'gender', 2);
    if g <> '여' and g <> '남' then perform public.teh_fail('성별을 골라 주세요.', 'VALID'); end if;
    stay := public.teh_clean(p->>'stayType', 20);
    if stay = '' then perform public.teh_fail('숙박 여부를 골라 주세요.', 'VALID'); end if;
    birth := public.teh_clean(p->>'birth', 10);
    if birth <> '' and not public.teh_is_valid_date(birth) then perform public.teh_fail('생년월일을 다시 확인해 주세요.', 'VALID'); end if;
    dharma := public.teh_clean(p->>'dharmaName', 20);
    if coalesce(p->>'hope', '') = '' then hope := public.teh_clean(p->>'wish', 500); else hope := public.teh_clean(p->>'hope', 500); end if;
    out_head := 1;
    if p_ev.fee_type = 'fixed' then out_fee := coalesce(p_ev.fee_amount, 0);
    elsif p_ev.fee_type = 'donation' then out_fee := public.teh_clamp_amount(p->'amount');
    end if;
    out_summary := (case when dharma <> '' then '법명 ' || dharma || ' · ' else '' end) || stay;
    out_wish := hope;
    out_data := jsonb_build_object('gender', g, 'dharmaName', dharma, 'birth', birth, 'stayType', stay, 'hope', hope);
    out_details := jsonb_build_array(jsonb_build_object(
      'role', '신청자', 'name', public.teh_clean(p->>'applicantName', 30), 'gender', g, 'birth', birth, 'school', '', 'rrn', '',
      'phone', public.teh_clean(p->>'phone', 20),
      'extra', (case when dharma <> '' then '법명 ' || dharma || ' · ' else '' end) || stay, 'note', hope));

  elsif p_ev.type = 'prayer' then
    entries := coalesce(p->'entries', '[]'::jsonb);
    if jsonb_typeof(entries) <> 'array' then entries := '[]'::jsonb; end if;
    n := jsonb_array_length(entries);
    if n < 1 or n > 20 then perform public.teh_fail('명단은 1명 이상 20명까지 입력할 수 있습니다.', 'VALID'); end if;
    tiers := public.teh_parse_tiers(p_ev.fee_tiers);
    counts := jsonb_build_object('동참', 0, '영가', 0, '가족', 0);
    fee := 0;
    for i in 0 .. n - 1 loop
      en := entries -> i;
      kind := public.teh_clean(en->>'kind', 6);
      if kind not in ('동참', '영가', '가족') then perform public.teh_fail('명단 ' || (i + 1) || '의 구분을 골라 주세요.', 'VALID'); end if;
      nm := public.teh_clean(en->>'name', 30);
      if nm = '' then perform public.teh_fail('명단 ' || (i + 1) || '의 성명을 입력해 주세요.', 'VALID'); end if;
      rel := public.teh_clean(en->>'relation', 30);
      clean := clean || jsonb_build_array(jsonb_build_object('kind', kind, 'name', nm, 'relation', rel));
      counts := jsonb_set(counts, array[kind], to_jsonb((counts->>kind)::integer + 1));
      fee := fee + coalesce((tiers->>kind)::integer, 0);
    end loop;
    out_head := n;
    if p_ev.fee_type = 'tiered' then out_fee := fee;
    elsif p_ev.fee_type = 'fixed' then out_fee := coalesce(p_ev.fee_amount, 0) * n;
    elsif p_ev.fee_type = 'donation' then out_fee := public.teh_clamp_amount(p->'amount');
    end if;
    parts := array[]::text[];
    foreach k in array array['동참', '영가', '가족'] loop
      if (counts->>k)::integer > 0 then parts := array_append(parts, k || ' ' || (counts->>k)); end if;
    end loop;
    out_summary := array_to_string(parts, ' · ');
    out_data := jsonb_build_object('entries', clean);
    for i in 0 .. n - 1 loop
      out_details := out_details || jsonb_build_array(jsonb_build_object(
        'role', clean->i->>'kind', 'name', clean->i->>'name', 'gender', '', 'birth', '', 'school', '', 'rrn', '', 'phone', '',
        'extra', clean->i->>'relation', 'note', ''));
    end loop;

  elsif p_ev.type = 'bus' then
    places := public.teh_boarding_list(p_ev.boarding_places);
    place := public.teh_clean(p->>'boardingPlace', 40);
    if place = '' then perform public.teh_fail('탑승 장소를 골라 주세요.', 'VALID'); end if;
    if coalesce(array_length(places, 1), 0) > 0 and not (place = any(places)) then
      perform public.teh_fail('탑승 장소를 목록에서 골라 주세요.', 'VALID');
    end if;
    comp := public.teh_as_int(p->'companions');
    if comp < 0 then comp := 0; end if;
    if comp > 10 then perform public.teh_fail('동행 인원은 0명에서 10명까지 입력할 수 있습니다.', 'VALID'); end if;
    people := 1 + comp;
    out_head := people;
    if p_ev.fee_type = 'fixed' then out_fee := coalesce(p_ev.fee_amount, 0) * people;
    elsif p_ev.fee_type = 'donation' then out_fee := public.teh_clamp_amount(p->'amount');
    end if;
    out_summary := place || ' · 동행 ' || comp || '명';
    out_data := jsonb_build_object('boardingPlace', place, 'companions', comp, 'busPeople', people);
    out_details := jsonb_build_array(jsonb_build_object(
      'role', '신청자', 'name', public.teh_clean(p->>'applicantName', 30), 'gender', '', 'birth', '', 'school', '', 'rrn', '',
      'phone', public.teh_clean(p->>'phone', 20),
      'extra', '탑승지 ' || place || ' · 동행 ' || comp || '명 · 버스 인원 ' || people || '명', 'note', out_wish));

  else
    perform public.teh_fail('지원하지 않는 행사 유형입니다.', 'VALID');
  end if;

  return jsonb_build_object(
    'headcount', out_head, 'fee', out_fee, 'summary', out_summary,
    'data', out_data, 'details', out_details, 'wish', out_wish);
end $$;

-- ----------------------------------------------------------------------------
-- 6. 공개 API (신청 페이지)
-- ----------------------------------------------------------------------------
create function public.teh_bootstrap() returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('events', public.teh_events_list(), 'settings', public.teh_settings_json(), 'initialized', true);
$$;

create function public.teh_get_event(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare ev public.teh_events;
begin
  select * into ev from public.teh_events where id = p->>'eventId';
  if not found then perform public.teh_fail('행사를 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  return jsonb_build_object('event', public.teh_event_with_counts(ev));
end $$;

create function public.teh_submit_application(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev public.teh_events;
  name text; phone text; calc jsonb;
  depositor text := ''; deposit_date text := '';
  cur integer; cap integer; rem integer;
  stamp text; app_no text; head integer; fee integer;
  dets jsonb; det jsonb; i integer;
begin
  select * into ev from public.teh_events where id = p->>'eventId';
  if not found then perform public.teh_fail('행사를 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  if ev.status = 'closed' then perform public.teh_fail('지금은 신청을 받지 않습니다. (마감)', 'CLOSED'); end if;
  if ev.status = 'upcoming' then perform public.teh_fail('아직 접수 기간이 아닙니다.', 'CLOSED'); end if;
  if ev.status = 'archived' then perform public.teh_fail('종료된 행사입니다.', 'CLOSED'); end if;

  name := public.teh_clean(p->>'applicantName', 30);
  if name = '' then perform public.teh_fail('신청자 성명을 입력해 주세요.', 'VALID'); end if;
  phone := public.teh_clean(p->>'phone', 20);
  if not public.teh_is_valid_phone(phone) then perform public.teh_fail('휴대폰 번호를 확인해 주세요.', 'VALID'); end if;
  if (p->'agree1') is distinct from 'true'::jsonb then perform public.teh_fail('개인정보 수집·이용에 동의해 주세요.', 'VALID'); end if;
  if ev.type = 'family_kids' and (p->'agree2') is distinct from 'true'::jsonb then perform public.teh_fail('법정대리인 확인에 동의해 주세요.', 'VALID'); end if;

  calc := public.teh_calc_application(ev, jsonb_build_object(
    'applicantName', name, 'phone', phone, 'children', p->'children', 'gender', p->'gender', 'dharmaName', p->'dharmaName',
    'birth', p->'birth', 'stayType', p->'stayType', 'hope', p->'hope', 'entries', p->'entries', 'wish', p->'wish',
    'boardingPlace', p->'boardingPlace', 'companions', p->'companions', 'amount', p->'amount'));

  if ev.fee_type <> 'free' then
    depositor := public.teh_clean(p->>'depositor', 30);
    if depositor = '' then perform public.teh_fail('입금자명을 입력해 주세요.', 'VALID'); end if;
    deposit_date := public.teh_clean(p->>'depositDate', 10);
    if not public.teh_is_valid_date(deposit_date) then perform public.teh_fail('입금일자를 입력해 주세요.', 'VALID'); end if;
  end if;

  head := (calc->>'headcount')::integer;
  fee := (calc->>'fee')::integer;
  select coalesce(sum(headcount), 0) into cur from public.teh_apps where event_id = ev.id and payment_status <> '취소·환불';
  cap := coalesce(ev.capacity, 0);
  if cur + head > cap then
    rem := greatest(0, cap - cur);
    if rem > 0 then
      perform public.teh_fail('남은 자리가 ' || rem || '명이라 이번 신청(' || head || '명)을 받을 수 없습니다. 대기자로 등록해 주세요.', 'FULL');
    else
      perform public.teh_fail('정원이 마감되었습니다. 대기자로 등록해 주세요.', 'FULL');
    end if;
  end if;

  stamp := public.teh_now();
  app_no := public.teh_next_app_no(ev.id);
  insert into public.teh_apps (app_no, event_id, event_title, type, applicant_name, phone, depositor, deposit_date,
      headcount, fee, payment_status, attended, summary, wish, data, created_at, updated_at, checked_by, checked_at, attended_by, attended_at)
  values (app_no, ev.id, ev.title, ev.type, name, phone, depositor, deposit_date,
      head, fee, '미확인', '미출석', coalesce(calc->>'summary', ''), coalesce(calc->>'wish', ''), coalesce(calc->'data', '{}'::jsonb),
      stamp, stamp, '', '', '', '');

  dets := coalesce(calc->'details', '[]'::jsonb);
  for i in 0 .. jsonb_array_length(dets) - 1 loop
    det := dets -> i;
    insert into public.teh_details (app_no, event_id, event_title, role, name, gender, birth, school, rrn, phone, extra, note)
    values (app_no, ev.id, ev.title, coalesce(det->>'role', ''), coalesce(det->>'name', ''), coalesce(det->>'gender', ''),
      coalesce(det->>'birth', ''), coalesce(det->>'school', ''), coalesce(det->>'rrn', ''), coalesce(det->>'phone', ''),
      coalesce(det->>'extra', ''), coalesce(det->>'note', ''));
  end loop;

  return jsonb_build_object(
    'appNo', app_no, 'eventTitle', ev.title, 'fee', fee, 'headcount', head,
    'summary', coalesce(calc->>'summary', ''), 'createdAt', stamp, 'paymentStatus', '미확인', 'phone', phone);
end $$;

create function public.teh_submit_waitlist(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev public.teh_events; name text; phone text; head integer; stamp text; wait_no text;
begin
  select * into ev from public.teh_events where id = p->>'eventId';
  if not found then perform public.teh_fail('행사를 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  if ev.status = 'upcoming' then perform public.teh_fail('아직 접수 기간이 아닙니다.', 'CLOSED'); end if;
  if ev.status = 'archived' then perform public.teh_fail('종료된 행사입니다.', 'CLOSED'); end if;
  if ev.status = 'closed' then perform public.teh_fail('접수가 마감되어 대기자 등록을 받지 않습니다.', 'CLOSED'); end if;

  name := public.teh_clean(p->>'name', 30);
  if name = '' then perform public.teh_fail('성명을 입력해 주세요.', 'VALID'); end if;
  phone := public.teh_clean(p->>'phone', 20);
  if not public.teh_is_valid_phone(phone) then perform public.teh_fail('휴대폰 번호를 확인해 주세요.', 'VALID'); end if;
  head := public.teh_as_int(p->'headcount');
  if head = 0 then head := 1; end if;
  if head < 1 or head > 30 then perform public.teh_fail('인원은 1명에서 30명까지 입력할 수 있습니다.', 'VALID'); end if;

  stamp := public.teh_now();
  wait_no := public.teh_next_wait_no(ev.id);
  insert into public.teh_waitlist (wait_no, event_id, event_title, name, phone, headcount, memo, status, created_at, handled_by, handled_at)
  values (wait_no, ev.id, ev.title, name, phone, head, public.teh_clean(p->>'memo', 200), '대기', stamp, '', '');

  return jsonb_build_object('waitNo', wait_no, 'eventTitle', ev.title, 'createdAt', stamp, 'headcount', head, 'name', name, 'phone', phone);
end $$;

create function public.teh_lookup_applications(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text; v_digits text;
  apps jsonb; waits jsonb;
begin
  v_name := public.teh_clean(p->>'name', 30);
  v_digits := public.teh_only_digits(p->>'phone');
  if v_name = '' then perform public.teh_fail('이름을 입력해 주세요.', 'VALID'); end if;
  if length(v_digits) < 10 then perform public.teh_fail('휴대폰 번호를 입력해 주세요.', 'VALID'); end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'appNo', a.app_no, 'eventId', a.event_id, 'eventTitle', a.event_title, 'type', a.type,
    'headcount', a.headcount, 'fee', a.fee, 'paymentStatus', a.payment_status, 'attended', a.attended,
    'summary', a.summary, 'createdAt', a.created_at, 'depositDate', a.deposit_date
  ) order by a.created_at desc), '[]'::jsonb) into apps
  from public.teh_apps a
  where a.applicant_name = v_name and public.teh_only_digits(a.phone) = v_digits;

  select coalesce(jsonb_agg(jsonb_build_object(
    'waitNo', w.wait_no, 'eventId', w.event_id, 'eventTitle', w.event_title, 'headcount', w.headcount,
    'memo', w.memo, 'status', w.status, 'createdAt', w.created_at
  ) order by w.created_at desc), '[]'::jsonb) into waits
  from public.teh_waitlist w
  where w.name = v_name and public.teh_only_digits(w.phone) = v_digits;

  return jsonb_build_object('applications', apps, 'waitlists', waits);
end $$;

-- ----------------------------------------------------------------------------
-- 7. 로그인·관리자·직원 API
-- ----------------------------------------------------------------------------
create function public.teh_login(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id text; pw text; acc public.teh_accounts; tok text; out jsonb;
  want text; ev public.teh_events;
  is_admin boolean;
begin
  v_id := public.teh_clean(p->>'id', 30);
  pw := coalesce(p->>'password', '');
  select * into acc from public.teh_accounts where id = v_id;
  if not found or not acc.active or acc.hash <> public.teh_hash_password(pw, acc.salt) then
    perform public.teh_fail('아이디 또는 비밀번호가 맞지 않습니다.', 'LOGIN');
  end if;

  delete from public.teh_sessions where expires_at <= now();
  tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.teh_sessions (token, account_id, expires_at) values (tok, acc.id, now() + interval '6 hours');
  update public.teh_accounts set last_login = public.teh_now() where id = acc.id;

  out := jsonb_build_object(
    'token', tok,
    'user', jsonb_build_object('id', acc.id, 'name', acc.name, 'role', acc.role));

  if (p->'includeAll') = 'true'::jsonb then
    out := out || jsonb_build_object('adminData', jsonb_build_object(
      'user', jsonb_build_object('id', acc.id, 'name', acc.name, 'role', acc.role),
      'events', public.teh_events_list(),
      'settings', public.teh_settings_json(),
      'archives', public.teh_archives_json(),
      'sheetUrl', '',
      'mode', 'live'
    ));

    want := public.teh_clean(p->>'eventId', 40);
    if want <> '' then select * into ev from public.teh_events where id = want; end if;
    if ev.id is null then
      select * into ev from public.teh_events where status <> 'archived'
        order by case status when 'open' then 0 when 'upcoming' then 1 when 'closed' then 2 when 'archived' then 3 else 9 end, created_at
        limit 1;
    end if;
    if ev.id is null then
      select * into ev from public.teh_events
        order by case status when 'open' then 0 when 'upcoming' then 1 when 'closed' then 2 when 'archived' then 3 else 9 end, created_at
        limit 1;
    end if;
    if ev.id is not null then
      is_admin := (acc.role = '관리자');
      out := out || jsonb_build_object('eventData', public.teh_event_data_json(ev, is_admin));
    end if;
  end if;

  return out;
end $$;

create function public.teh_logout(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.teh_sessions where token = btrim(coalesce(p->>'token', ''));
  return '{}'::jsonb;
end $$;

create function public.teh_get_admin_data(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts;
begin
  acc := public.teh_authorize(p->>'token');
  return jsonb_build_object(
    'user', jsonb_build_object('id', acc.id, 'name', acc.name, 'role', acc.role),
    'events', public.teh_events_list(),
    'settings', public.teh_settings_json(),
    'archives', public.teh_archives_json(),
    'sheetUrl', '',
    'mode', 'live');
end $$;

create function public.teh_get_event_data(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts; ev public.teh_events;
begin
  acc := public.teh_authorize(p->>'token');
  select * into ev from public.teh_events where id = p->>'eventId';
  if not found then perform public.teh_fail('행사를 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  return public.teh_event_data_json(ev, acc.role = '관리자');
end $$;

create function public.teh_set_payment_status(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts; st text; a public.teh_apps; stamp text;
begin
  acc := public.teh_authorize(p->>'token');
  st := coalesce(p->>'status', '');
  if st not in ('미확인', '입금확인', '취소·환불') then perform public.teh_fail('바꿀 수 없는 입금 상태입니다.', 'VALID'); end if;
  select * into a from public.teh_apps where app_no = p->>'appNo' and event_id = p->>'eventId';
  if not found then perform public.teh_fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  stamp := public.teh_now();
  update public.teh_apps set
    payment_status = st,
    checked_by = case when st = '입금확인' then acc.name else '' end,
    checked_at = case when st = '입금확인' then stamp else '' end,
    updated_at = stamp
  where app_no = a.app_no and event_id = a.event_id
  returning * into a;
  return jsonb_build_object('application', public.teh_app_json(a));
end $$;

create function public.teh_toggle_payment(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.teh_apps; checked boolean;
begin
  perform public.teh_authorize(p->>'token');
  select * into a from public.teh_apps where app_no = p->>'appNo' and event_id = p->>'eventId';
  if not found then perform public.teh_fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  if a.payment_status = '취소·환불' then perform public.teh_fail('취소·환불된 신청입니다. 먼저 취소를 해제해 주세요.', 'VALID'); end if;
  checked := ((p->'checked') = 'true'::jsonb);
  return public.teh_set_payment_status(jsonb_build_object(
    'token', p->>'token', 'eventId', p->>'eventId', 'appNo', p->>'appNo',
    'status', case when checked then '입금확인' else '미확인' end));
end $$;

create function public.teh_toggle_attend(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts; a public.teh_apps; att text; stamp text;
begin
  acc := public.teh_authorize(p->>'token');
  select * into a from public.teh_apps where app_no = p->>'appNo' and event_id = p->>'eventId';
  if not found then perform public.teh_fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  att := case when p->>'attended' = '출석' then '출석' else '미출석' end;
  stamp := public.teh_now();
  update public.teh_apps set
    attended = att,
    attended_by = case when att = '출석' then acc.name else '' end,
    attended_at = case when att = '출석' then stamp else '' end,
    updated_at = stamp
  where app_no = a.app_no and event_id = a.event_id
  returning * into a;
  return jsonb_build_object('application', public.teh_app_json(a));
end $$;

create function public.teh_set_wait_status(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts; st text; w public.teh_waitlist; stamp text;
begin
  acc := public.teh_authorize(p->>'token');
  st := coalesce(p->>'status', '');
  if st not in ('대기', '연락완료') then perform public.teh_fail('바꿀 수 없는 대기 상태입니다.', 'VALID'); end if;
  select * into w from public.teh_waitlist where wait_no = p->>'waitNo' and event_id = p->>'eventId';
  if not found then perform public.teh_fail('대기자 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  stamp := public.teh_now();
  update public.teh_waitlist set
    status = st,
    handled_by = case when st = '연락완료' then acc.name else '' end,
    handled_at = case when st = '연락완료' then stamp else '' end
  where wait_no = w.wait_no and event_id = w.event_id
  returning * into w;
  return jsonb_build_object('wait', public.teh_wait_json(w));
end $$;

-- 행사 저장 (sanitizeEvent_ 이식). 새 행사면 p_existing 은 NULL.
create function public.teh_sanitize_event(p_raw jsonb, p_existing public.teh_events) returns public.teh_events language plpgsql security definer set search_path = public, pg_temp as $$
declare ev public.teh_events; cap integer; amt integer; poster text; tid text;
begin
  if p_existing is null then
    ev.id := lower(public.teh_clean(p_raw->>'id', 30));
    if ev.id !~ '^[a-z][a-z0-9_-]{1,29}$' then
      perform public.teh_fail('행사ID는 영문 소문자로 시작하는 2~30자의 영문·숫자·밑줄·붙임표로 지어 주세요.', 'VALID');
    end if;
    if exists (select 1 from public.teh_events where id = ev.id) then
      perform public.teh_fail('이미 쓰고 있는 행사ID입니다.', 'VALID');
    end if;
  else
    ev.id := p_existing.id;
  end if;

  ev.title := public.teh_clean(p_raw->>'title', 60);
  if ev.title = '' then perform public.teh_fail('행사명을 입력해 주세요.', 'VALID'); end if;
  if coalesce(p_raw->>'type', '') not in ('family_kids', 'individual', 'prayer', 'bus') then
    perform public.teh_fail('행사 유형을 골라 주세요.', 'VALID');
  end if;
  ev.type := p_raw->>'type';
  ev.schedule := public.teh_clean(p_raw->>'schedule', 100);
  if ev.schedule = '' then perform public.teh_fail('일시를 입력해 주세요.', 'VALID'); end if;
  ev.place := public.teh_clean(p_raw->>'place', 100);
  cap := public.teh_as_int(p_raw->'capacity');
  if not (cap >= 1 and cap <= 10000) then perform public.teh_fail('정원은 1명에서 10,000명 사이로 입력해 주세요.', 'VALID'); end if;
  ev.capacity := cap;
  if coalesce(p_raw->>'feeType', '') not in ('free', 'fixed', 'tiered', 'donation') then
    perform public.teh_fail('참가비 유형을 골라 주세요.', 'VALID');
  end if;
  ev.fee_type := p_raw->>'feeType';
  amt := public.teh_as_int(p_raw->'feeAmount');
  ev.fee_amount := greatest(0, least(100000000, amt));
  if ev.fee_type = 'fixed' and not (ev.fee_amount >= 1) then
    perform public.teh_fail('정액 참가비 금액을 입력해 주세요.', 'VALID');
  end if;
  ev.fee_note := public.teh_clean(p_raw->>'feeNote', 300);
  ev.fee_tiers := public.teh_clean(p_raw->>'feeTiers', 500);
  if ev.fee_type = 'tiered' and (select count(*) from jsonb_object_keys(public.teh_parse_tiers(ev.fee_tiers))) = 0 then
    perform public.teh_fail('차등 기준을 "동참:30000" 같은 줄 형식으로 입력해 주세요.', 'VALID');
  end if;
  ev.bank_name := public.teh_clean(p_raw->>'bankName', 40);
  ev.account_number := public.teh_clean(p_raw->>'accountNumber', 60);
  ev.account_holder := public.teh_clean(p_raw->>'accountHolder', 40);
  ev.notice := public.teh_clean(p_raw->>'notice', 1000);
  ev.detail := public.teh_clean(p_raw->>'detail', 5000);
  ev.supplies := public.teh_clean(p_raw->>'supplies', 500);
  ev.contact := public.teh_clean(p_raw->>'contact', 100);
  ev.boarding_places := public.teh_clean(p_raw->>'boardingPlaces', 300);
  poster := btrim(coalesce(p_raw->>'poster', ''));
  if poster <> '' and not public.teh_safe_url(poster) then
    perform public.teh_fail('포스터 주소는 http(s) 주소나 이미지 파일이어야 합니다.', 'VALID');
  end if;
  if left(poster, 5) = 'data:' and length(poster) > 2500000 then
    perform public.teh_fail('포스터 이미지가 너무 큽니다. 2.5MB 이하의 이미지로 줄여 주세요.', 'VALID');
  end if;
  ev.poster := poster;
  if coalesce(p_raw->>'status', '') not in ('open', 'closed', 'upcoming', 'archived') then
    perform public.teh_fail('행사 상태를 골라 주세요.', 'VALID');
  end if;
  ev.status := p_raw->>'status';
  ev.rrn_purged_at := '';
  ev.created_at := '';
  ev.updated_at := '';
  return ev;
end $$;

create function public.teh_save_event(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  acc public.teh_accounts; raw jsonb; existing public.teh_events; ev public.teh_events;
  has_existing boolean := false; stamp text;
begin
  acc := public.teh_require_admin(p->>'token');
  raw := coalesce(p->'event', '{}'::jsonb);
  if coalesce(p->>'eventId', '') <> '' then
    select * into existing from public.teh_events where id = p->>'eventId';
    if found then has_existing := true; end if;
  end if;
  if not has_existing and coalesce(raw->>'id', '') <> '' then
    select * into existing from public.teh_events where id = raw->>'id';
    if found then has_existing := true; end if;
  end if;

  ev := public.teh_sanitize_event(raw, case when has_existing then existing else null end);
  stamp := public.teh_now();

  if has_existing then
    update public.teh_events set
      title = ev.title, type = ev.type, schedule = ev.schedule, place = ev.place,
      capacity = ev.capacity, fee_type = ev.fee_type, fee_amount = ev.fee_amount, fee_note = ev.fee_note,
      fee_tiers = ev.fee_tiers, bank_name = ev.bank_name, account_number = ev.account_number, account_holder = ev.account_holder,
      notice = ev.notice, detail = ev.detail, supplies = ev.supplies, contact = ev.contact,
      boarding_places = ev.boarding_places, poster = ev.poster, status = ev.status,
      updated_at = stamp
    where id = existing.id
    returning * into ev;
  else
    ev.created_at := stamp;
    ev.updated_at := stamp;
    ev.rrn_purged_at := '';
    insert into public.teh_events (id, title, type, schedule, place, capacity, fee_type, fee_amount, fee_note, fee_tiers,
      bank_name, account_number, account_holder, notice, detail, supplies, contact, boarding_places, poster, status,
      rrn_purged_at, created_at, updated_at)
    values (ev.id, ev.title, ev.type, ev.schedule, ev.place, ev.capacity, ev.fee_type, ev.fee_amount, ev.fee_note, ev.fee_tiers,
      ev.bank_name, ev.account_number, ev.account_holder, ev.notice, ev.detail, ev.supplies, ev.contact, ev.boarding_places, ev.poster, ev.status,
      ev.rrn_purged_at, ev.created_at, ev.updated_at);
  end if;

  return jsonb_build_object('event', public.teh_event_with_counts(ev));
end $$;

create function public.teh_save_settings(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts; s jsonb; temple text; contact text; intro text;
begin
  acc := public.teh_require_admin(p->>'token');
  s := coalesce(p->'settings', '{}'::jsonb);
  temple := public.teh_clean(s->>'templeName', 40);
  if temple = '' then perform public.teh_fail('사찰명(기관명)을 입력해 주세요.', 'VALID'); end if;
  contact := public.teh_clean(s->>'defaultContact', 60);
  intro := public.teh_clean(s->>'listIntro', 400);

  insert into public.teh_settings (key, value, description) values ('templeName', temple, '사찰명(기관명)')
    on conflict (key) do update set value = excluded.value, description = excluded.description;
  insert into public.teh_settings (key, value, description) values ('defaultContact', contact, '기본 문의처')
    on conflict (key) do update set value = excluded.value, description = excluded.description;
  insert into public.teh_settings (key, value, description) values ('listIntro', intro, '행사 목록 소개문')
    on conflict (key) do update set value = excluded.value, description = excluded.description;

  return jsonb_build_object('settings', jsonb_build_object('templeName', temple, 'defaultContact', contact, 'listIntro', intro));
end $$;

-- 포스터는 Data URL 이미지 자체를 행사 자료(poster)에 저장합니다. (외부 업로드 통로 없음)
create function public.teh_upload_poster(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare m text[]; du text; mime text; b64 text; bytes integer; ext text; base text; fname text;
begin
  perform public.teh_require_admin(p->>'token');
  du := coalesce(p->>'dataUrl', '');
  m := regexp_match(du, '^data:(image/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$', 'i');
  if m is null then perform public.teh_fail('이미지 파일만 올릴 수 있습니다. (PNG · JPG · GIF · WEBP · SVG)', 'VALID'); end if;
  mime := lower(m[1]);
  b64 := regexp_replace(m[2], '\s', '', 'g');
  begin
    bytes := octet_length(decode(b64, 'base64'));
  exception when others then
    perform public.teh_fail('이미지 파일을 읽지 못했습니다. 다시 골라 주세요.', 'VALID');
  end;
  if bytes > 5 * 1024 * 1024 then perform public.teh_fail('이미지가 너무 큽니다. 5MB 이하로 줄여 주세요.', 'VALID'); end if;
  if length(du) > 2500000 then perform public.teh_fail('포스터 이미지가 너무 큽니다. 더 작은 이미지로 줄여 주세요.', 'VALID'); end if;

  ext := case mime when 'image/png' then '.png' when 'image/gif' then '.gif' when 'image/webp' then '.webp'
                   when 'image/svg+xml' then '.svg' else '.jpg' end;
  base := regexp_replace(public.teh_clean(p->>'fileName', 60), '\.[^.]+$', '');
  base := regexp_replace(base, '[\\/:*?"<>|]', '_', 'g');
  if base = '' then base := 'poster'; end if;
  fname := base || '_' || to_char(now() at time zone 'Asia/Seoul', 'YYYYMMDD_HH24MISS') || ext;

  return jsonb_build_object('url', du, 'fileId', '', 'fileName', fname, 'mode', 'data');
end $$;

-- ===== 계정 관리 (관리자) =====
create function public.teh_list_accounts(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare accounts jsonb;
begin
  perform public.teh_require_admin(p->>'token');
  select coalesce(jsonb_agg(public.teh_account_json(a) order by
      case when a.role = '관리자' then 0 when a.role = '직원' then 1 else 9 end, a.id), '[]'::jsonb) into accounts
  from public.teh_accounts a;
  return jsonb_build_object('accounts', accounts);
end $$;

create function public.teh_create_account(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id text; v_name text; v_role text; pw text; salt text; acc public.teh_accounts;
begin
  perform public.teh_require_admin(p->>'token');
  v_id := public.teh_clean(p->>'id', 20);
  if v_id !~ '^([A-Za-z0-9_-]|[가-힣]){2,20}$' then
    perform public.teh_fail('아이디는 2~20자의 영문·숫자·한글·밑줄·붙임표로 지어 주세요.', 'VALID');
  end if;
  if exists (select 1 from public.teh_accounts where id = v_id) then perform public.teh_fail('이미 있는 아이디입니다.', 'VALID'); end if;
  v_name := public.teh_clean(p->>'name', 30);
  if v_name = '' then perform public.teh_fail('이름을 입력해 주세요.', 'VALID'); end if;
  v_role := case when p->>'role' = '관리자' then '관리자' else '직원' end;
  pw := coalesce(p->>'password', '');
  if length(pw) < 6 then perform public.teh_fail('비밀번호는 6자 이상으로 정해 주세요.', 'VALID'); end if;
  salt := public.teh_new_salt();
  insert into public.teh_accounts (id, name, role, salt, hash, active, created_at, last_login)
  values (v_id, v_name, v_role, salt, public.teh_hash_password(pw, salt), true, public.teh_now(), '')
  returning * into acc;
  return jsonb_build_object('account', public.teh_account_json(acc));
end $$;

create function public.teh_update_account(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts; v_name text; v_role text; n integer;
begin
  perform public.teh_require_admin(p->>'token');
  select * into acc from public.teh_accounts where id = public.teh_clean(p->>'id', 20);
  if not found then perform public.teh_fail('계정을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  v_name := public.teh_clean(p->>'name', 30);
  if v_name = '' then perform public.teh_fail('이름을 입력해 주세요.', 'VALID'); end if;
  v_role := case when p->>'role' = '관리자' then '관리자' else '직원' end;
  select count(*) into n from public.teh_accounts a where a.role = '관리자' and a.active;
  if acc.role = '관리자' and acc.active and v_role <> '관리자' and n <= 1 then
    perform public.teh_fail('마지막 관리자 계정은 역할을 바꿀 수 없습니다.', 'VALID');
  end if;
  update public.teh_accounts set name = v_name, role = v_role where id = acc.id returning * into acc;
  return jsonb_build_object('account', public.teh_account_json(acc));
end $$;

create function public.teh_reset_password(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts; pw text; v_salt text;
begin
  perform public.teh_require_admin(p->>'token');
  select * into acc from public.teh_accounts where id = public.teh_clean(p->>'id', 20);
  if not found then perform public.teh_fail('계정을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  pw := coalesce(p->>'newPassword', '');
  if length(pw) < 6 then perform public.teh_fail('비밀번호는 6자 이상으로 정해 주세요.', 'VALID'); end if;
  v_salt := public.teh_new_salt();
  update public.teh_accounts set salt = v_salt, hash = public.teh_hash_password(pw, v_salt) where id = acc.id;
  return '{}'::jsonb;
end $$;

create function public.teh_toggle_account(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare me public.teh_accounts; acc public.teh_accounts; v_active boolean; n integer;
begin
  me := public.teh_require_admin(p->>'token');
  select * into acc from public.teh_accounts where id = public.teh_clean(p->>'id', 20);
  if not found then perform public.teh_fail('계정을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  v_active := ((p->'active') = 'true'::jsonb);
  if acc.id = me.id and not v_active then perform public.teh_fail('본인 계정은 사용 중지할 수 없습니다.', 'VALID'); end if;
  select count(*) into n from public.teh_accounts a where a.role = '관리자' and a.active;
  if acc.role = '관리자' and acc.active and not v_active and n <= 1 then
    perform public.teh_fail('마지막 관리자 계정은 사용 중지할 수 없습니다.', 'VALID');
  end if;
  update public.teh_accounts set active = v_active where id = acc.id returning * into acc;
  return jsonb_build_object('account', public.teh_account_json(acc));
end $$;

create function public.teh_change_password(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts; pw text; v_salt text;
begin
  acc := public.teh_authorize(p->>'token');
  if acc.hash <> public.teh_hash_password(coalesce(p->>'currentPassword', ''), acc.salt) then
    perform public.teh_fail('현재 비밀번호가 맞지 않습니다.', 'VALID');
  end if;
  pw := coalesce(p->>'newPassword', '');
  if length(pw) < 6 then perform public.teh_fail('새 비밀번호는 6자 이상으로 정해 주세요.', 'VALID'); end if;
  v_salt := public.teh_new_salt();
  update public.teh_accounts set salt = v_salt, hash = public.teh_hash_password(pw, v_salt) where id = acc.id;
  return '{}'::jsonb;
end $$;

-- ===== 개인정보·보관 (관리자) =====
create function public.teh_archive_event(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  acc public.teh_accounts; ev public.teh_events;
  app_cnt integer; det_cnt integer; wait_cnt integer;
  stamp text; yr text;
begin
  acc := public.teh_require_admin(p->>'token');
  select * into ev from public.teh_events where id = p->>'eventId';
  if not found then perform public.teh_fail('행사를 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  select count(*) into app_cnt from public.teh_apps where event_id = ev.id;
  select count(*) into det_cnt from public.teh_details where event_id = ev.id;
  select count(*) into wait_cnt from public.teh_waitlist where event_id = ev.id;
  if app_cnt + det_cnt + wait_cnt = 0 then perform public.teh_fail('보관할 자료가 없습니다.', 'VALID'); end if;

  stamp := public.teh_now();
  yr := left(stamp, 4);

  insert into public.teh_archives (archived_at, year, event_id, event_title, kind, no, name, phone, headcount, fee,
    payment_status, attended, summary, payload)
  select stamp, yr, ev.id, ev.title, '신청', a.app_no, a.applicant_name, a.phone, a.headcount, a.fee,
    a.payment_status, a.attended, a.summary,
    jsonb_build_object(
      'application', public.teh_app_json(a),
      'details', coalesce((select jsonb_agg(public.teh_detail_json(d, true) order by d.id)
                           from public.teh_details d where d.event_id = ev.id and d.app_no = a.app_no), '[]'::jsonb))
  from public.teh_apps a
  where a.event_id = ev.id
  order by a.app_no;

  insert into public.teh_archives (archived_at, year, event_id, event_title, kind, no, name, phone, headcount, fee,
    payment_status, attended, summary, payload)
  select stamp, yr, ev.id, ev.title, '대기', w.wait_no, w.name, w.phone, w.headcount, null,
    w.status, '', w.memo, null
  from public.teh_waitlist w
  where w.event_id = ev.id
  order by w.wait_no;

  delete from public.teh_apps where event_id = ev.id;
  delete from public.teh_details where event_id = ev.id;
  delete from public.teh_waitlist where event_id = ev.id;
  update public.teh_events set status = 'archived', updated_at = stamp where id = ev.id;

  return jsonb_build_object('sheetName', '보관_' || yr, 'year', yr,
    'applications', app_cnt, 'details', det_cnt, 'waitlist', wait_cnt);
end $$;

create function public.teh_purge_rrn(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare acc public.teh_accounts; ev public.teh_events; cleared integer; stamp text;
begin
  acc := public.teh_require_admin(p->>'token');
  select * into ev from public.teh_events where id = p->>'eventId';
  if not found then perform public.teh_fail('행사를 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  update public.teh_details set rrn = '' where event_id = ev.id and rrn <> '';
  get diagnostics cleared = row_count;
  if coalesce(cleared, 0) = 0 then perform public.teh_fail('파기할 주민등록번호가 없습니다.', 'VALID'); end if;
  stamp := public.teh_now();
  update public.teh_events set rrn_purged_at = stamp, updated_at = stamp where id = ev.id;
  return jsonb_build_object('cleared', cleared, 'purgedAt', stamp);
end $$;

-- ----------------------------------------------------------------------------
-- 8. 단일 진입점 RPC (화이트리스트 24개 액션)
-- ----------------------------------------------------------------------------
create function public.teh_api(p_action text, p_payload jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_action text := coalesce(p_action, '');
  p jsonb := coalesce(p_payload, '{}'::jsonb);
  res jsonb;
  v_msg text;
  v_detail text;
begin
  if v_action not in (
    'bootstrap', 'getEvent', 'submitApplication', 'submitWaitlist', 'lookupApplications',
    'login', 'logout', 'getAdminData', 'getEventData', 'setPaymentStatus', 'togglePayment', 'toggleAttend',
    'setWaitStatus', 'saveEvent', 'saveSettings', 'uploadPoster', 'listAccounts', 'createAccount', 'updateAccount',
    'resetPassword', 'toggleAccount', 'changePassword', 'archiveEvent', 'purgeRrn'
  ) then
    return jsonb_build_object('ok', false, 'code', 'ACTION', 'message', '알 수 없는 요청입니다. (' || v_action || ')');
  end if;

  -- 자료를 바꾸는 요청은 한 줄로 세워 번호(접수번호·대기번호)가 겹치지 않게 한다.
  if v_action in (
    'submitApplication', 'submitWaitlist', 'login', 'logout', 'setPaymentStatus', 'togglePayment', 'toggleAttend',
    'setWaitStatus', 'saveEvent', 'saveSettings', 'createAccount', 'updateAccount', 'resetPassword', 'toggleAccount',
    'changePassword', 'archiveEvent', 'purgeRrn'
  ) then
    perform pg_advisory_xact_lock(731900425);
  end if;

  begin
    res := case v_action
      when 'bootstrap' then public.teh_bootstrap()
      when 'getEvent' then public.teh_get_event(p)
      when 'submitApplication' then public.teh_submit_application(p)
      when 'submitWaitlist' then public.teh_submit_waitlist(p)
      when 'lookupApplications' then public.teh_lookup_applications(p)
      when 'login' then public.teh_login(p)
      when 'logout' then public.teh_logout(p)
      when 'getAdminData' then public.teh_get_admin_data(p)
      when 'getEventData' then public.teh_get_event_data(p)
      when 'setPaymentStatus' then public.teh_set_payment_status(p)
      when 'togglePayment' then public.teh_toggle_payment(p)
      when 'toggleAttend' then public.teh_toggle_attend(p)
      when 'setWaitStatus' then public.teh_set_wait_status(p)
      when 'saveEvent' then public.teh_save_event(p)
      when 'saveSettings' then public.teh_save_settings(p)
      when 'uploadPoster' then public.teh_upload_poster(p)
      when 'listAccounts' then public.teh_list_accounts(p)
      when 'createAccount' then public.teh_create_account(p)
      when 'updateAccount' then public.teh_update_account(p)
      when 'resetPassword' then public.teh_reset_password(p)
      when 'toggleAccount' then public.teh_toggle_account(p)
      when 'changePassword' then public.teh_change_password(p)
      when 'archiveEvent' then public.teh_archive_event(p)
      when 'purgeRrn' then public.teh_purge_rrn(p)
    end;
    return jsonb_build_object('ok', true) || coalesce(res, '{}'::jsonb);
  exception when others then
    get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
    return jsonb_build_object(
      'ok', false,
      'code', coalesce(nullif(v_detail, ''), 'ERR'),
      'message', coalesce(v_msg, '처리하지 못했습니다.'));
  end;
end $$;

-- ----------------------------------------------------------------------------
-- 9. 잠금: RLS 켜기 + 외부 직접 접근 차단 + teh_api 만 열기
-- ----------------------------------------------------------------------------
alter table public.teh_events   enable row level security;
alter table public.teh_apps     enable row level security;
alter table public.teh_details  enable row level security;
alter table public.teh_waitlist enable row level security;
alter table public.teh_accounts enable row level security;
alter table public.teh_settings enable row level security;
alter table public.teh_sessions enable row level security;
alter table public.teh_archives enable row level security;

revoke all on table public.teh_events, public.teh_apps, public.teh_details, public.teh_waitlist,
  public.teh_accounts, public.teh_settings, public.teh_sessions, public.teh_archives from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

revoke all on function public.teh_api(text, jsonb) from public;
grant execute on function public.teh_api(text, jsonb) to anon, authenticated;

-- 내부 함수는 teh_api 안에서만 쓰이고 외부에서는 직접 부를 수 없게 한다.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'teh\_%' and p.proname <> 'teh_api'
  loop
    execute 'revoke all on function ' || r.sig || ' from public, anon, authenticated';
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 10. 초기 시드 (행사 4종 · 신청 20건 · 대기자 1건 · 계정 11개 · 설정)
-- ----------------------------------------------------------------------------
-- 시드: 설정 3건
insert into public.teh_settings (key, value, description) values
  ('templeName', '○○사찰', '사찰명(기관명)'),
  ('defaultContact', '사무실 02 000 0000', '기본 문의처'),
  ('listIntro', '사찰에서 마련한 법회와 불교학교, 템플스테이, 성지순례 일정을 한곳에서 확인하고 신청하실 수 있습니다. 행사를 누르면 자세한 안내와 신청서가 열립니다.', '행사 목록 소개문');

-- 시드: 행사 4종
insert into public.teh_events (id, title, type, schedule, place, capacity, fee_type, fee_amount, fee_note, fee_tiers, bank_name, account_number, account_holder, notice, detail, supplies, contact, boarding_places, poster, status, rrn_purged_at, created_at, updated_at) values
  ('summer2027', '여름불교학교', 'family_kids', '2027. 7. 24(토) ~ 7. 26(월) · 2박 3일', '○○사찰 교육관 · 대웅전', 12, 'fixed', 20000, '아동 1인당 20,000원 (보호자 동반 무료)', '', '국민은행', '000 0000 0000 00', '○○사찰', '여름불교학교 신청을 받습니다. 정원은 12명(아동 기준)이며, 정원이 차면 대기자로 접수해 주세요. 입금 후 꼭 신청서를 제출해 주세요.', '아이들이 부처님 이야기와 예절, 명상 놀이를 통해 마음 챙김을 배우는 2박 3일 여름불교학교입니다.

- 대상: 초등학생 1~6학년
- 일정: 2027년 7월 24일(토) 오전 9시 30분 ~ 7월 26일(월) 오후 2시
- 장소: ○○사찰 교육관 · 대웅전
- 준비물: 편한 복장, 여분 옷 2벌, 세면도구, 물병, 개인 상비약
- 참가비: 아동 1인 20,000원 (보호자 동반 무료)

문의는 사무실로 연락해 주세요.', '편한 복장, 여분 옷 2벌, 세면도구, 물병, 개인 상비약', '사무실 02 000 0000', '', 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D''http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg''%20width%3D''800''%20height%3D''1000''%20viewBox%3D''0%200%20800%201000''%3E%0A%3Crect%20width%3D''800''%20height%3D''1000''%20fill%3D''%23FAF0F2''%2F%3E%0A%3Crect%20x%3D''36''%20y%3D''36''%20width%3D''728''%20height%3D''928''%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.35''%20stroke-width%3D''1.5''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''112''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''18''%20letter-spacing%3D''7''%20fill%3D''%238F4A54''%3ESUMMER%20DHARMA%20SCHOOL%3C%2Ftext%3E%0A%3Cline%20x1%3D''338''%20y1%3D''140''%20x2%3D''462''%20y2%3D''140''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.4''%20stroke-width%3D''1.5''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''264''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''104''%20letter-spacing%3D''-4''%20fill%3D''%231F1A1B''%3E%EC%97%AC%EB%A6%84%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''372''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''104''%20letter-spacing%3D''-4''%20fill%3D''%231F1A1B''%3E%EB%B6%88%EA%B5%90%ED%95%99%EA%B5%90%3C%2Ftext%3E%0A%3Ccircle%20cx%3D''400''%20cy%3D''556''%20r%3D''128''%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.45''%20stroke-width%3D''1.5''%2F%3E%0A%3Ccircle%20cx%3D''400''%20cy%3D''556''%20r%3D''96''%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.2''%20stroke-width%3D''1.5''%2F%3E%0A%3Cg%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.62''%20stroke-width%3D''2''%20stroke-linejoin%3D''round''%3E%0A%3Cpath%20d%3D''M400%20628%20C%20373%20598%20373%20544%20400%20508%20C%20427%20544%20427%20598%20400%20628%20Z''%2F%3E%0A%3Cpath%20d%3D''M400%20628%20C%20354%20612%20327%20572%20327%20530%20C%20367%20539%20392%20580%20400%20628%20Z''%2F%3E%0A%3Cpath%20d%3D''M400%20628%20C%20446%20612%20473%20572%20473%20530%20C%20433%20539%20408%20580%20400%20628%20Z''%2F%3E%0A%3Cpath%20d%3D''M400%20630%20C%20362%20628%20323%20604%20303%20574%20C%20338%20571%20381%20592%20400%20630%20Z''%2F%3E%0A%3Cpath%20d%3D''M400%20630%20C%20438%20628%20477%20604%20497%20574%20C%20462%20571%20419%20592%20400%20630%20Z''%2F%3E%0A%3C%2Fg%3E%0A%3Ctext%20x%3D''400''%20y%3D''752''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''40''%20letter-spacing%3D''1''%20fill%3D''%236E3540''%3E2027.%207.%2024%20%E2%80%94%207.%2026%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''806''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''21''%20letter-spacing%3D''2''%20fill%3D''%234A4143''%3E%E2%97%8B%E2%97%8B%EC%82%AC%EC%B0%B0%20%EA%B5%90%EC%9C%A1%EA%B4%80%20%C2%B7%20%EB%8C%80%EC%9B%85%EC%A0%84%3C%2Ftext%3E%0A%3Cline%20x1%3D''290''%20y1%3D''844''%20x2%3D''510''%20y2%3D''844''%20stroke%3D''%231F1A1B''%20stroke-opacity%3D''0.16''%20stroke-width%3D''1''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''884''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''17''%20letter-spacing%3D''3''%20fill%3D''%237C6F72''%3E%EC%96%B4%EB%A6%B0%EC%9D%B4%20%C2%B7%20%EA%B0%80%EC%A1%B1%EA%B3%BC%20%ED%95%A8%EA%BB%98%ED%95%98%EB%8A%94%20%EC%9D%B4%ED%8B%80%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''930''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''12.5''%20letter-spacing%3D''5''%20fill%3D''%238F4A54''%3EAPPLICATION%20OPEN%3C%2Ftext%3E%0A%3C%2Fsvg%3E', 'open', '', '2026-12-10 09:00', '2026-12-10 09:00'),
  ('temple2027', '봄 템플스테이', 'individual', '2027. 4. 17(토) ~ 4. 18(일) · 1박 2일', '○○사찰 수련원 · 대웅전', 20, 'donation', 0, '자율보시금 (형편에 따라 보시해 주세요. 30,000원 이상 권장)', '', '국민은행', '000 0000 0000 00', '○○사찰', '봄 템플스테이 참가자를 받습니다. 숙박은 1박 2일 또는 당일 참석 중에 고르실 수 있습니다. 당일 참석은 오전 9시 30분까지 오시면 됩니다.', '도심을 잠시 벗어나 절에서 하루를 머무는 봄 템플스테이입니다.

- 일정: 2027년 4월 17일(토) 오전 10시 ~ 4월 18일(일) 오전 11시
- 장소: ○○사찰 수련원
- 프로그램: 108배, 참선, 사찰 예절, 스님과의 차담
- 준비물: 편한 복장, 세면도구
- 참가비: 자율보시금 (정해진 금액은 없습니다. 형편에 따라 보시해 주세요.)', '편한 복장, 세면도구, 개인 상비약', '사무실 02 000 0000', '', 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D''http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg''%20width%3D''800''%20height%3D''1000''%20viewBox%3D''0%200%20800%201000''%3E%0A%3Crect%20width%3D''800''%20height%3D''1000''%20fill%3D''%23FCF5F6''%2F%3E%0A%3Crect%20x%3D''36''%20y%3D''36''%20width%3D''728''%20height%3D''928''%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.35''%20stroke-width%3D''1.5''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''112''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''18''%20letter-spacing%3D''7''%20fill%3D''%238F4A54''%3ESPRING%20TEMPLE%20STAY%3C%2Ftext%3E%0A%3Cline%20x1%3D''338''%20y1%3D''140''%20x2%3D''462''%20y2%3D''140''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.4''%20stroke-width%3D''1.5''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''262''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''96''%20letter-spacing%3D''-3''%20fill%3D''%231F1A1B''%3E%EB%B4%84%2C%20%EC%9E%A0%EC%8B%9C%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''368''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''96''%20letter-spacing%3D''-3''%20fill%3D''%231F1A1B''%3E%EB%A8%B8%EB%AC%B4%EB%8A%94%20%EB%A7%88%EC%9D%8C%3C%2Ftext%3E%0A%3Ccircle%20cx%3D''400''%20cy%3D''562''%20r%3D''126''%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.45''%20stroke-width%3D''1.5''%2F%3E%0A%3Ccircle%20cx%3D''400''%20cy%3D''562''%20r%3D''94''%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.2''%20stroke-width%3D''1.5''%2F%3E%0A%3Cg%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.62''%20stroke-width%3D''2''%20stroke-linejoin%3D''round''%3E%0A%3Cpath%20d%3D''M316%20636%20L372%20548%20L414%20606%20L456%20532%20L496%20636%20Z''%2F%3E%0A%3Ccircle%20cx%3D''466''%20cy%3D''486''%20r%3D''15''%2F%3E%0A%3Cline%20x1%3D''330''%20y1%3D''648''%20x2%3D''470''%20y2%3D''648''%2F%3E%0A%3C%2Fg%3E%0A%3Ctext%20x%3D''400''%20y%3D''756''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''40''%20letter-spacing%3D''1''%20fill%3D''%236E3540''%3E2027.%204.%2017%20%E2%80%94%204.%2018%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''808''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''21''%20letter-spacing%3D''2''%20fill%3D''%234A4143''%3E%E2%97%8B%E2%97%8B%EC%82%AC%EC%B0%B0%20%EC%88%98%EB%A0%A8%EC%9B%90%20%C2%B7%20%EB%8C%80%EC%9B%85%EC%A0%84%3C%2Ftext%3E%0A%3Cline%20x1%3D''290''%20y1%3D''846''%20x2%3D''510''%20y2%3D''846''%20stroke%3D''%231F1A1B''%20stroke-opacity%3D''0.16''%20stroke-width%3D''1''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''886''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''17''%20letter-spacing%3D''3''%20fill%3D''%237C6F72''%3E%ED%95%98%EB%A3%A8%EC%9D%98%20%EA%B3%A0%EC%9A%94%2C%20%ED%95%98%EB%A3%BB%EB%B0%A4%EC%9D%98%20%EC%89%BC%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''930''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''12.5''%20letter-spacing%3D''5''%20fill%3D''%238F4A54''%3EAPPLICATION%20OPEN%3C%2Ftext%3E%0A%3C%2Fsvg%3E', 'open', '', '2026-12-10 09:10', '2026-12-10 09:10'),
  ('prayer2027', '백중 기도 · 연등 접수', 'prayer', '2027. 8. 1(일) ~ 8. 29(일) · 매주 일요일', '○○사찰 대웅전', 200, 'tiered', 0, '동참 1인 30,000원 · 영가 1위 50,000원 · 가족 1인 10,000원', '동참:30000
영가:50000
가족:10000', '국민은행', '000 0000 0000 00', '○○사찰', '백중 기도와 연등 접수를 함께 받습니다. 명단에 올릴 이름(동참·영가·가족)을 정확히 적어 주세요. 접수 마감은 8월 29일입니다.', '백중(음력 7월 15일)을 맞아 조상 영가를 천도하고 가족의 안녕을 비는 기도를 올립니다.

- 기간: 2027년 8월 1일 ~ 8월 29일 매주 일요일 오전 10시
- 장소: ○○사찰 대웅전
- 참가비: 동참 1인 30,000원 / 영가 1위 50,000원 / 가족 1인 10,000원
- 명단은 접수 후 수정이 어려우니 성함을 바르게 적어 주세요. 영가는 성함 앞에 "故"를 붙이셔도 됩니다.', '', '사무실 02 000 0000', '', 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D''http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg''%20width%3D''800''%20height%3D''1000''%20viewBox%3D''0%200%20800%201000''%3E%0A%3Crect%20width%3D''800''%20height%3D''1000''%20fill%3D''%23FAF0F2''%2F%3E%0A%3Crect%20x%3D''36''%20y%3D''36''%20width%3D''728''%20height%3D''928''%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.35''%20stroke-width%3D''1.5''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''112''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''18''%20letter-spacing%3D''6''%20fill%3D''%238F4A54''%3EBAEKJUNG%20PRAYER%20%C2%B7%20LANTERN%3C%2Ftext%3E%0A%3Cline%20x1%3D''338''%20y1%3D''140''%20x2%3D''462''%20y2%3D''140''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.4''%20stroke-width%3D''1.5''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''262''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''100''%20letter-spacing%3D''-3''%20fill%3D''%231F1A1B''%3E%EB%B0%B1%EC%A4%91%20%EA%B8%B0%EB%8F%84%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''370''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''100''%20letter-spacing%3D''-3''%20fill%3D''%231F1A1B''%3E%EC%97%B0%EB%93%B1%20%EC%A0%91%EC%88%98%3C%2Ftext%3E%0A%3Cg%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-width%3D''1.6''%20stroke-opacity%3D''0.62''%3E%0A%3Cline%20x1%3D''236''%20y1%3D''430''%20x2%3D''564''%20y2%3D''430''%20stroke-opacity%3D''0.3''%2F%3E%0A%3Cline%20x1%3D''400''%20y1%3D''430''%20x2%3D''400''%20y2%3D''470''%2F%3E%0A%3Crect%20x%3D''356''%20y%3D''470''%20width%3D''88''%20height%3D''118''%20rx%3D''42''%2F%3E%0A%3Cline%20x1%3D''400''%20y1%3D''588''%20x2%3D''400''%20y2%3D''632''%2F%3E%0A%3Cline%20x1%3D''384''%20y1%3D''632''%20x2%3D''416''%20y2%3D''632''%2F%3E%0A%3Cline%20x1%3D''296''%20y1%3D''430''%20x2%3D''296''%20y2%3D''454''%2F%3E%0A%3Crect%20x%3D''264''%20y%3D''454''%20width%3D''64''%20height%3D''88''%20rx%3D''30''%2F%3E%0A%3Cline%20x1%3D''296''%20y1%3D''542''%20x2%3D''296''%20y2%3D''576''%2F%3E%0A%3Cline%20x1%3D''504''%20y1%3D''430''%20x2%3D''504''%20y2%3D''454''%2F%3E%0A%3Crect%20x%3D''472''%20y%3D''454''%20width%3D''64''%20height%3D''88''%20rx%3D''30''%2F%3E%0A%3Cline%20x1%3D''504''%20y1%3D''542''%20x2%3D''504''%20y2%3D''576''%2F%3E%0A%3C%2Fg%3E%0A%3Ctext%20x%3D''400''%20y%3D''752''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''40''%20letter-spacing%3D''1''%20fill%3D''%236E3540''%3E2027.%208.%201%20%E2%80%94%208.%2029%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''806''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''21''%20letter-spacing%3D''2''%20fill%3D''%234A4143''%3E%E2%97%8B%E2%97%8B%EC%82%AC%EC%B0%B0%20%EB%8C%80%EC%9B%85%EC%A0%84%20%C2%B7%20%EB%A7%A4%EC%A3%BC%20%EC%9D%BC%EC%9A%94%EC%9D%BC%3C%2Ftext%3E%0A%3Cline%20x1%3D''290''%20y1%3D''844''%20x2%3D''510''%20y2%3D''844''%20stroke%3D''%231F1A1B''%20stroke-opacity%3D''0.16''%20stroke-width%3D''1''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''884''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''17''%20letter-spacing%3D''3''%20fill%3D''%237C6F72''%3E%EB%8F%99%EC%B0%B8%20%C2%B7%20%EC%98%81%EA%B0%80%20%C2%B7%20%EA%B0%80%EC%A1%B1%20%EB%AA%85%EB%8B%A8%EC%9D%84%20%EB%B0%9B%EC%8A%B5%EB%8B%88%EB%8B%A4%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''930''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''12.5''%20letter-spacing%3D''5''%20fill%3D''%238F4A54''%3EAPPLICATION%20OPEN%3C%2Ftext%3E%0A%3C%2Fsvg%3E', 'open', '', '2026-12-10 09:20', '2026-12-10 09:20'),
  ('bus2027', '가을 성지순례 버스', 'bus', '2027. 10. 16(토) 06:30 출발 · 당일', '○○사찰 출발 · 성지 일대', 40, 'fixed', 15000, '1인 15,000원 (차량비 · 중식 포함)', '', '국민은행', '000 0000 0000 00', '○○사찰', '가을 성지순례 버스 탑승자를 받습니다. 탑승 장소를 꼭 골라 주세요. 출발 10분 전까지 도착해 주시기 바랍니다.', '가을 날씨에 오래된 사찰과 성지를 하루 동안 둘러보는 버스 순례입니다.

- 일정: 2027년 10월 16일(토) 오전 6시 30분 사찰 정문 출발 ~ 오후 6시경 도착
- 탑승 장소: 사찰 정문 / 잠실역 8번 출구 / 광화문역 5번 출구
- 참가비: 1인 15,000원 (차량비 · 중식 포함)
- 준비물: 편한 신발, 물, 우산, 상비약', '편한 신발, 물, 우산, 상비약', '사무실 02 000 0000', '사찰 정문, 잠실역 8번 출구, 광화문역 5번 출구', 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D''http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg''%20width%3D''800''%20height%3D''1000''%20viewBox%3D''0%200%20800%201000''%3E%0A%3Crect%20width%3D''800''%20height%3D''1000''%20fill%3D''%23FCF5F6''%2F%3E%0A%3Crect%20x%3D''36''%20y%3D''36''%20width%3D''728''%20height%3D''928''%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.35''%20stroke-width%3D''1.5''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''112''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''18''%20letter-spacing%3D''7''%20fill%3D''%238F4A54''%3EAUTUMN%20PILGRIMAGE%3C%2Ftext%3E%0A%3Cline%20x1%3D''338''%20y1%3D''140''%20x2%3D''462''%20y2%3D''140''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.4''%20stroke-width%3D''1.5''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''262''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''104''%20letter-spacing%3D''-4''%20fill%3D''%231F1A1B''%3E%EA%B0%80%EC%9D%84%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''374''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''104''%20letter-spacing%3D''-4''%20fill%3D''%231F1A1B''%3E%EC%84%B1%EC%A7%80%EC%88%9C%EB%A1%80%3C%2Ftext%3E%0A%3Ccircle%20cx%3D''400''%20cy%3D''566''%20r%3D''124''%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.45''%20stroke-width%3D''1.5''%2F%3E%0A%3Ccircle%20cx%3D''400''%20cy%3D''566''%20r%3D''92''%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.2''%20stroke-width%3D''1.5''%2F%3E%0A%3Cg%20fill%3D''none''%20stroke%3D''%238F4A54''%20stroke-opacity%3D''0.62''%20stroke-width%3D''2''%20stroke-linejoin%3D''round''%3E%0A%3Cline%20x1%3D''312''%20y1%3D''624''%20x2%3D''488''%20y2%3D''624''%20stroke-dasharray%3D''2%209''%2F%3E%0A%3Ccircle%20cx%3D''312''%20cy%3D''624''%20r%3D''9''%20fill%3D''%238F4A54''%20stroke%3D''none''%2F%3E%0A%3Ccircle%20cx%3D''488''%20cy%3D''624''%20r%3D''9''%2F%3E%0A%3Crect%20x%3D''360''%20y%3D''538''%20width%3D''80''%20height%3D''44''%20rx%3D''9''%2F%3E%0A%3Cline%20x1%3D''360''%20y1%3D''560''%20x2%3D''440''%20y2%3D''560''%2F%3E%0A%3Ccircle%20cx%3D''378''%20cy%3D''586''%20r%3D''8''%2F%3E%0A%3Ccircle%20cx%3D''422''%20cy%3D''586''%20r%3D''8''%2F%3E%0A%3C%2Fg%3E%0A%3Ctext%20x%3D''400''%20y%3D''756''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Serif%20KR%2C%20Noto%20Serif%20CJK%20KR%2C%20serif''%20font-size%3D''36''%20letter-spacing%3D''0.5''%20fill%3D''%236E3540''%3E2027.%2010.%2016%20(%ED%86%A0)%2006%3A30%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''808''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''21''%20letter-spacing%3D''2''%20fill%3D''%234A4143''%3E%E2%97%8B%E2%97%8B%EC%82%AC%EC%B0%B0%20%EC%B6%9C%EB%B0%9C%20%C2%B7%20%EB%8B%B9%EC%9D%BC%20%EC%88%9C%EB%A1%80%3C%2Ftext%3E%0A%3Cline%20x1%3D''290''%20y1%3D''846''%20x2%3D''510''%20y2%3D''846''%20stroke%3D''%231F1A1B''%20stroke-opacity%3D''0.16''%20stroke-width%3D''1''%2F%3E%0A%3Ctext%20x%3D''400''%20y%3D''886''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''17''%20letter-spacing%3D''3''%20fill%3D''%237C6F72''%3E%EC%84%B1%EC%A7%80%EC%88%9C%EB%A1%80%20%C2%B7%20%EB%B0%A9%EC%83%9D%20%EB%B2%84%EC%8A%A4%3C%2Ftext%3E%0A%3Ctext%20x%3D''400''%20y%3D''930''%20text-anchor%3D''middle''%20font-family%3D''Noto%20Sans%20KR%2C%20sans-serif''%20font-size%3D''12.5''%20letter-spacing%3D''5''%20fill%3D''%238F4A54''%3EAPPLICATION%20OPEN%3C%2Ftext%3E%0A%3C%2Fsvg%3E', 'open', '', '2026-12-10 09:30', '2026-12-10 09:30');

-- 시드: 계정 11개 (admin · 직원1~직원10 / 초기 비밀번호 temple1234, 계정별 소금값 + SHA-256)
insert into public.teh_accounts (id, name, role, salt, hash, active, created_at, last_login)
select v.id, v.name, v.role, s.salt, public.teh_hash_password('temple1234', s.salt), true, '2026-12-10 08:30', ''
from (values ('admin', '관리자', '관리자'), ('직원1', '직원1', '직원'), ('직원2', '직원2', '직원'), ('직원3', '직원3', '직원'), ('직원4', '직원4', '직원'), ('직원5', '직원5', '직원'), ('직원6', '직원6', '직원'), ('직원7', '직원7', '직원'), ('직원8', '직원8', '직원'), ('직원9', '직원9', '직원'), ('직원10', '직원10', '직원')) as v(id, name, role)
cross join lateral (select public.teh_new_salt() as salt) s;

-- 시드: 신청 20건
insert into public.teh_apps (app_no, event_id, event_title, type, applicant_name, phone, depositor, deposit_date, headcount, fee, payment_status, attended, summary, wish, data, created_at, updated_at, checked_by, checked_at, attended_by, attended_at) values
  ('SUMMER2027-001', 'summer2027', '여름불교학교', 'family_kids', '김보리', '010-0000-0001', '김보리', '2026-12-15', 2, 40000, '입금확인', '출석', '자녀 김하늘 외 1명', '', '{"children": [{"name": "김하늘", "gender": "여", "birth": "2018-05-03", "school": "○○초등학교 3학년"}, {"name": "김바다", "gender": "남", "birth": "2020-01-12", "school": "○○초등학교 1학년"}]}'::jsonb, '2026-12-15 10:12', '2026-12-15 10:12', '관리자', '2026-12-15 11:02', '관리자', '2026-12-17 09:10'),
  ('SUMMER2027-002', 'summer2027', '여름불교학교', 'family_kids', '박정순', '010-0000-0002', '박정순', '2026-12-16', 2, 40000, '입금확인', '미출석', '자녀 박서준 외 1명', '', '{"children": [{"name": "박서준", "gender": "남", "birth": "2016-09-21", "school": "△△초등학교 5학년"}, {"name": "박서연", "gender": "여", "birth": "2019-03-08", "school": "△△초등학교 2학년"}]}'::jsonb, '2026-12-16 09:30', '2026-12-16 09:30', '관리자', '2026-12-16 10:05', '', ''),
  ('SUMMER2027-003', 'summer2027', '여름불교학교', 'family_kids', '정미경', '010-0000-0003', '정미경', '2026-12-17', 1, 20000, '입금확인', '출석', '자녀 정도윤', '', '{"children": [{"name": "정도윤", "gender": "남", "birth": "2017-11-02", "school": "□□초등학교 4학년"}]}'::jsonb, '2026-12-17 13:40', '2026-12-17 13:40', '관리자', '2026-12-17 14:20', '관리자', '2026-12-17 09:15'),
  ('SUMMER2027-004', 'summer2027', '여름불교학교', 'family_kids', '최은영', '010-0000-0004', '최은영', '2026-12-18', 3, 60000, '입금확인', '미출석', '자녀 최지우 외 2명', '', '{"children": [{"name": "최지우", "gender": "여", "birth": "2015-06-15", "school": "□□초등학교 6학년"}, {"name": "최시우", "gender": "남", "birth": "2018-08-27", "school": "□□초등학교 3학년"}, {"name": "최하윤", "gender": "여", "birth": "2021-02-19", "school": "□□초등학교 1학년"}]}'::jsonb, '2026-12-18 08:55', '2026-12-18 08:55', '관리자', '2026-12-18 09:40', '', ''),
  ('SUMMER2027-005', 'summer2027', '여름불교학교', 'family_kids', '한소망', '010-0000-0005', '한소망', '2026-12-19', 1, 20000, '미확인', '미출석', '자녀 한가온', '', '{"children": [{"name": "한가온", "gender": "남", "birth": "2019-07-07", "school": "○○초등학교 2학년"}]}'::jsonb, '2026-12-19 09:10', '2026-12-19 09:10', '', '', '', ''),
  ('TEMPLE2027-001', 'temple2027', '봄 템플스테이', 'individual', '윤서진', '010-0000-0006', '윤서진', '2026-12-12', 1, 50000, '입금확인', '출석', '법명 정안 · 1박 2일', '처음 참여합니다. 차담 시간을 기대합니다.', '{"gender": "여", "dharmaName": "정안", "birth": "1978-04-12", "stayType": "1박 2일", "hope": "처음 참여합니다. 차담 시간을 기대합니다."}'::jsonb, '2026-12-12 11:20', '2026-12-12 11:20', '관리자', '2026-12-12 13:10', '관리자', '2026-12-17 09:20'),
  ('TEMPLE2027-002', 'temple2027', '봄 템플스테이', 'individual', '강도현', '010-0000-0007', '강도현', '2026-12-14', 1, 30000, '입금확인', '미출석', '법명 보현 · 당일 참석', '오전 참선만 참여하고 점심 후 귀가하겠습니다.', '{"gender": "남", "dharmaName": "보현", "birth": "1969-11-30", "stayType": "당일 참석", "hope": "오전 참선만 참여하고 점심 후 귀가하겠습니다."}'::jsonb, '2026-12-14 15:02', '2026-12-14 15:02', '관리자', '2026-12-14 16:00', '', ''),
  ('TEMPLE2027-003', 'temple2027', '봄 템플스테이', 'individual', '임하늘', '010-0000-0008', '임하늘', '2026-12-15', 1, 100000, '입금확인', '미출석', '법명 묘연 · 1박 2일', '조용한 방을 원합니다.', '{"gender": "여", "dharmaName": "묘연", "birth": "1985-08-05", "stayType": "1박 2일", "hope": "조용한 방을 원합니다."}'::jsonb, '2026-12-15 10:05', '2026-12-15 10:05', '관리자', '2026-12-15 11:30', '', ''),
  ('TEMPLE2027-004', 'temple2027', '봄 템플스테이', 'individual', '오승민', '010-0000-0009', '오승민', '2026-12-17', 1, 50000, '취소·환불', '미출석', '법명 자현 · 1박 2일', '일정이 생겨 취소합니다. 다음에 참여하겠습니다.', '{"gender": "남", "dharmaName": "자현", "birth": "1992-02-17", "stayType": "1박 2일", "hope": "일정이 생겨 취소합니다. 다음에 참여하겠습니다."}'::jsonb, '2026-12-17 10:45', '2026-12-17 10:45', '', '', '', ''),
  ('TEMPLE2027-005', 'temple2027', '봄 템플스테이', 'individual', '서유진', '010-0000-0010', '서유진', '2026-12-19', 1, 20000, '미확인', '미출석', '법명 혜원 · 당일 참석', '', '{"gender": "여", "dharmaName": "혜원", "birth": "1988-06-28", "stayType": "당일 참석", "hope": ""}'::jsonb, '2026-12-19 08:20', '2026-12-19 08:20', '', '', '', ''),
  ('PRAYER2027-001', 'prayer2027', '백중 기도 · 연등 접수', 'prayer', '이길순', '010-0000-0011', '이길순', '2026-12-13', 3, 90000, '입금확인', '출석', '동참 1 · 영가 1 · 가족 1', '선친의 극락왕생과 가족의 건강을 빕니다.', '{"entries": [{"kind": "동참", "name": "이길순", "relation": "본인"}, {"kind": "영가", "name": "故 이만복", "relation": "아버지"}, {"kind": "가족", "name": "이수진", "relation": "딸"}]}'::jsonb, '2026-12-13 09:40', '2026-12-13 09:40', '관리자', '2026-12-13 10:30', '관리자', '2026-12-19 09:05'),
  ('PRAYER2027-002', 'prayer2027', '백중 기도 · 연등 접수', 'prayer', '조명자', '010-0000-0012', '조명자', '2026-12-15', 1, 50000, '입금확인', '출석', '영가 1', '남편의 명복을 빕니다.', '{"entries": [{"kind": "영가", "name": "故 조성구", "relation": "남편"}]}'::jsonb, '2026-12-15 14:10', '2026-12-15 14:10', '관리자', '2026-12-15 15:00', '관리자', '2026-12-19 09:06'),
  ('PRAYER2027-003', 'prayer2027', '백중 기도 · 연등 접수', 'prayer', '신옥분', '010-0000-0013', '신옥분', '2026-12-16', 3, 110000, '입금확인', '미출석', '동참 2 · 영가 1', '온 가족이 두루 평안하기를 빕니다.', '{"entries": [{"kind": "동참", "name": "신옥분", "relation": "본인"}, {"kind": "동참", "name": "신명희", "relation": "딸"}, {"kind": "영가", "name": "故 신판석", "relation": "아버지"}]}'::jsonb, '2026-12-16 16:25', '2026-12-16 16:25', '관리자', '2026-12-16 17:10', '', ''),
  ('PRAYER2027-004', 'prayer2027', '백중 기도 · 연등 접수', 'prayer', '권말순', '010-0000-0014', '권말순', '2026-12-18', 3, 30000, '입금확인', '미출석', '가족 3', '', '{"entries": [{"kind": "가족", "name": "권말순", "relation": "본인"}, {"kind": "가족", "name": "권도영", "relation": "아들"}, {"kind": "가족", "name": "권도윤", "relation": "손자"}]}'::jsonb, '2026-12-18 10:05', '2026-12-18 10:05', '관리자', '2026-12-18 11:00', '', ''),
  ('PRAYER2027-005', 'prayer2027', '백중 기도 · 연등 접수', 'prayer', '배정희', '010-0000-0015', '배정희', '2026-12-19', 2, 100000, '미확인', '미출석', '영가 2', '두 분의 극락왕생을 빕니다.', '{"entries": [{"kind": "영가", "name": "故 배성호", "relation": "아버지"}, {"kind": "영가", "name": "故 김순덕", "relation": "어머니"}]}'::jsonb, '2026-12-19 11:30', '2026-12-19 11:30', '', '', '', ''),
  ('BUS2027-001', 'bus2027', '가을 성지순례 버스', 'bus', '황인수', '010-0000-0016', '황인수', '2026-12-14', 2, 30000, '입금확인', '미출석', '사찰 정문 · 동행 1명', '', '{"boardingPlace": "사찰 정문", "companions": 1, "busPeople": 2}'::jsonb, '2026-12-14 08:30', '2026-12-14 08:30', '관리자', '2026-12-14 09:10', '', ''),
  ('BUS2027-002', 'bus2027', '가을 성지순례 버스', 'bus', '문선영', '010-0000-0017', '문선영', '2026-12-16', 1, 15000, '입금확인', '미출석', '잠실역 8번 출구 · 동행 0명', '', '{"boardingPlace": "잠실역 8번 출구", "companions": 0, "busPeople": 1}'::jsonb, '2026-12-16 12:15', '2026-12-16 12:15', '관리자', '2026-12-16 13:00', '', ''),
  ('BUS2027-003', 'bus2027', '가을 성지순례 버스', 'bus', '유재호', '010-0000-0018', '유재호', '2026-12-17', 3, 45000, '입금확인', '미출석', '광화문역 5번 출구 · 동행 2명', '', '{"boardingPlace": "광화문역 5번 출구", "companions": 2, "busPeople": 3}'::jsonb, '2026-12-17 09:50', '2026-12-17 09:50', '관리자', '2026-12-17 10:35', '', ''),
  ('BUS2027-004', 'bus2027', '가을 성지순례 버스', 'bus', '남기순', '010-0000-0019', '남기순', '2026-12-18', 2, 30000, '미확인', '미출석', '사찰 정문 · 동행 1명', '', '{"boardingPlace": "사찰 정문", "companions": 1, "busPeople": 2}'::jsonb, '2026-12-18 15:20', '2026-12-18 15:20', '', '', '', ''),
  ('BUS2027-005', 'bus2027', '가을 성지순례 버스', 'bus', '백미숙', '010-0000-0020', '백미숙', '2026-12-19', 1, 15000, '미확인', '미출석', '잠실역 8번 출구 · 동행 0명', '', '{"boardingPlace": "잠실역 8번 출구", "companions": 0, "busPeople": 1}'::jsonb, '2026-12-19 13:05', '2026-12-19 13:05', '', '', '', '');

-- 시드: 세부명단 31행
insert into public.teh_details (app_no, event_id, event_title, role, name, gender, birth, school, rrn, phone, extra, note) values
  ('SUMMER2027-001', 'summer2027', '여름불교학교', '아동', '김하늘', '여', '2018-05-03', '○○초등학교 3학년', '000000-1000001', '', '보호자 김보리', ''),
  ('SUMMER2027-001', 'summer2027', '여름불교학교', '아동', '김바다', '남', '2020-01-12', '○○초등학교 1학년', '000000-1000002', '', '보호자 김보리', ''),
  ('SUMMER2027-002', 'summer2027', '여름불교학교', '아동', '박서준', '남', '2016-09-21', '△△초등학교 5학년', '000000-1000003', '', '보호자 박정순', ''),
  ('SUMMER2027-002', 'summer2027', '여름불교학교', '아동', '박서연', '여', '2019-03-08', '△△초등학교 2학년', '000000-1000004', '', '보호자 박정순', ''),
  ('SUMMER2027-003', 'summer2027', '여름불교학교', '아동', '정도윤', '남', '2017-11-02', '□□초등학교 4학년', '000000-1000005', '', '보호자 정미경', ''),
  ('SUMMER2027-004', 'summer2027', '여름불교학교', '아동', '최지우', '여', '2015-06-15', '□□초등학교 6학년', '000000-1000006', '', '보호자 최은영', ''),
  ('SUMMER2027-004', 'summer2027', '여름불교학교', '아동', '최시우', '남', '2018-08-27', '□□초등학교 3학년', '000000-1000007', '', '보호자 최은영', ''),
  ('SUMMER2027-004', 'summer2027', '여름불교학교', '아동', '최하윤', '여', '2021-02-19', '□□초등학교 1학년', '000000-1000008', '', '보호자 최은영', ''),
  ('SUMMER2027-005', 'summer2027', '여름불교학교', '아동', '한가온', '남', '2019-07-07', '○○초등학교 2학년', '000000-1000009', '', '보호자 한소망', ''),
  ('TEMPLE2027-001', 'temple2027', '봄 템플스테이', '신청자', '윤서진', '여', '1978-04-12', '', '', '010-0000-0006', '법명 정안 · 1박 2일', '처음 참여합니다. 차담 시간을 기대합니다.'),
  ('TEMPLE2027-002', 'temple2027', '봄 템플스테이', '신청자', '강도현', '남', '1969-11-30', '', '', '010-0000-0007', '법명 보현 · 당일 참석', '오전 참선만 참여하고 점심 후 귀가하겠습니다.'),
  ('TEMPLE2027-003', 'temple2027', '봄 템플스테이', '신청자', '임하늘', '여', '1985-08-05', '', '', '010-0000-0008', '법명 묘연 · 1박 2일', '조용한 방을 원합니다.'),
  ('TEMPLE2027-004', 'temple2027', '봄 템플스테이', '신청자', '오승민', '남', '1992-02-17', '', '', '010-0000-0009', '법명 자현 · 1박 2일', '일정이 생겨 취소합니다. 다음에 참여하겠습니다.'),
  ('TEMPLE2027-005', 'temple2027', '봄 템플스테이', '신청자', '서유진', '여', '1988-06-28', '', '', '010-0000-0010', '법명 혜원 · 당일 참석', ''),
  ('PRAYER2027-001', 'prayer2027', '백중 기도 · 연등 접수', '동참', '이길순', '', '', '', '', '', '본인', ''),
  ('PRAYER2027-001', 'prayer2027', '백중 기도 · 연등 접수', '영가', '故 이만복', '', '', '', '', '', '아버지', ''),
  ('PRAYER2027-001', 'prayer2027', '백중 기도 · 연등 접수', '가족', '이수진', '', '', '', '', '', '딸', ''),
  ('PRAYER2027-002', 'prayer2027', '백중 기도 · 연등 접수', '영가', '故 조성구', '', '', '', '', '', '남편', ''),
  ('PRAYER2027-003', 'prayer2027', '백중 기도 · 연등 접수', '동참', '신옥분', '', '', '', '', '', '본인', ''),
  ('PRAYER2027-003', 'prayer2027', '백중 기도 · 연등 접수', '동참', '신명희', '', '', '', '', '', '딸', ''),
  ('PRAYER2027-003', 'prayer2027', '백중 기도 · 연등 접수', '영가', '故 신판석', '', '', '', '', '', '아버지', ''),
  ('PRAYER2027-004', 'prayer2027', '백중 기도 · 연등 접수', '가족', '권말순', '', '', '', '', '', '본인', ''),
  ('PRAYER2027-004', 'prayer2027', '백중 기도 · 연등 접수', '가족', '권도영', '', '', '', '', '', '아들', ''),
  ('PRAYER2027-004', 'prayer2027', '백중 기도 · 연등 접수', '가족', '권도윤', '', '', '', '', '', '손자', ''),
  ('PRAYER2027-005', 'prayer2027', '백중 기도 · 연등 접수', '영가', '故 배성호', '', '', '', '', '', '아버지', ''),
  ('PRAYER2027-005', 'prayer2027', '백중 기도 · 연등 접수', '영가', '故 김순덕', '', '', '', '', '', '어머니', ''),
  ('BUS2027-001', 'bus2027', '가을 성지순례 버스', '신청자', '황인수', '', '', '', '', '010-0000-0016', '탑승지 사찰 정문 · 동행 1명 · 버스 인원 2명', ''),
  ('BUS2027-002', 'bus2027', '가을 성지순례 버스', '신청자', '문선영', '', '', '', '', '010-0000-0017', '탑승지 잠실역 8번 출구 · 동행 0명 · 버스 인원 1명', ''),
  ('BUS2027-003', 'bus2027', '가을 성지순례 버스', '신청자', '유재호', '', '', '', '', '010-0000-0018', '탑승지 광화문역 5번 출구 · 동행 2명 · 버스 인원 3명', ''),
  ('BUS2027-004', 'bus2027', '가을 성지순례 버스', '신청자', '남기순', '', '', '', '', '010-0000-0019', '탑승지 사찰 정문 · 동행 1명 · 버스 인원 2명', ''),
  ('BUS2027-005', 'bus2027', '가을 성지순례 버스', '신청자', '백미숙', '', '', '', '', '010-0000-0020', '탑승지 잠실역 8번 출구 · 동행 0명 · 버스 인원 1명', '');

-- 시드: 대기자 1건 (여름불교학교)
insert into public.teh_waitlist (wait_no, event_id, event_title, name, phone, headcount, memo, status, created_at, handled_by, handled_at) values
  ('SUMMER2027-W01', 'summer2027', '여름불교학교', '노유진', '010-0000-0021', 2, '자녀 2명(7세, 9세) · 자리가 나면 연락 부탁드립니다.', '대기', '2026-12-18 17:20', '', '');

commit;
