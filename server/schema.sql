-- Receives Tachyon's anonymous results. Running it again is harmless.
--
-- It can share a database with something else: everything lives in the schema "tachyon", which the web API does not
-- serve, plus two functions in "public" that start with tachyon_. It touches nothing else, and stops at 100 MB.
-- Only the web function in server/functions/tachyon may call those two, so the app carries no key to the database.
-- Nothing here can tell who sent something: there is no id, no address and no time of day, only the date, and the
-- parts of one report are stored without a link between them.
--
-- To take it all out again: drop schema tachyon cascade;
--   drop function public.tachyon_submit_report(jsonb), public.tachyon_typical_times(text);

create schema if not exists tachyon;
revoke all on schema tachyon from public;

/* ---------------- Tables ---------------- */

-- One row per maintenance task per report: how long it took, next to how long Tachyon said it would.
create table if not exists tachyon.boost_times (
  day date not null default current_date,
  app text not null,
  disk text not null,
  cores text not null,
  ram text not null,
  gpu text not null,
  laptop boolean not null,
  win smallint not null,
  task text not null,
  ok boolean not null,
  runs smallint not null,
  ms integer not null,
  expected integer not null
);
create index if not exists boost_times_day on tachyon.boost_times (day);

-- Turned on or off, and whether it worked: only counted, per day.
create table if not exists tachyon.change_counts (
  day date not null default current_date,
  app text not null,
  win smallint not null,
  gpu text not null,
  laptop boolean not null,
  change text not null,
  turned_on boolean not null,
  ok boolean not null,
  n integer not null,
  primary key (day, app, win, gpu, laptop, change, turned_on, ok)
);

create table if not exists tachyon.repair_counts (
  day date not null default current_date,
  app text not null,
  win smallint not null,
  kind text not null,
  ok boolean not null,
  n integer not null,
  primary key (day, app, win, kind, ok)
);

-- What typical_times hands out, worked out in advance.
create table if not exists tachyon.typical (
  disk text not null,
  task text not null,
  ms integer not null,
  reports integer not null,
  primary key (disk, task)
);

-- How many reports came in this hour, for all PCs together.
create table if not exists tachyon.intake (hour timestamptz primary key, n integer not null);

alter table tachyon.boost_times enable row level security;
alter table tachyon.change_counts enable row level security;
alter table tachyon.repair_counts enable row level security;
alter table tachyon.typical enable row level security;
alter table tachyon.intake enable row level security;
revoke all on all tables in schema tachyon from public;

/* ---------------- What the web function can call ---------------- */

-- Takes one report. Anything that is not exactly the shape in src/shared/sharing.ts is refused with HTTP 400, which
-- tells the app to drop it. 429 and 503 tell it to try again later.
create or replace function public.tachyon_submit_report(report jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  most_per_hour constant integer := 1000;
  most_bytes constant bigint := 100 * 1024 * 1024;
  so_far integer;
  id_like constant text := '^[a-z]{2,16}\.[a-z0-9]{2,24}$';
  pc jsonb := report -> 'pc';
  entry jsonb;
begin
  if report is null or jsonb_typeof(report) <> 'object' or octet_length(report::text) > 40000 then
    raise exception 'not a report';
  end if;
  if (select array_agg(k order by k) from jsonb_object_keys(report) k) is distinct from array['app', 'boosts', 'changes', 'pc', 'repairs', 'v']
    or report -> 'v' is distinct from '1'::jsonb
    or jsonb_typeof(report -> 'app') is distinct from 'string'
    or report ->> 'app' !~ '^\d{1,3}\.\d{1,3}\.\d{1,3}$'
    or jsonb_typeof(pc) is distinct from 'object'
    or jsonb_typeof(report -> 'boosts') is distinct from 'array'
    or jsonb_typeof(report -> 'changes') is distinct from 'array'
    or jsonb_typeof(report -> 'repairs') is distinct from 'array' then
    raise exception 'not a report';
  end if;
  if (select array_agg(k order by k) from jsonb_object_keys(pc) k) is distinct from array['cores', 'disk', 'gpu', 'laptop', 'ram', 'win']
    or coalesce(pc ->> 'disk' not in ('SSD', 'HDD', 'Unknown'), true)
    or coalesce(pc ->> 'cores' not in ('1-4', '5-8', '9-16', '17+'), true)
    or coalesce(pc ->> 'ram' not in ('0-8', '9-16', '17-32', '33+'), true)
    or coalesce(pc ->> 'gpu' not in ('nvidia', 'amd', 'intel', 'other'), true)
    or jsonb_typeof(pc -> 'laptop') is distinct from 'boolean'
    or coalesce(pc -> 'win' not in ('10'::jsonb, '11'::jsonb), true) then
    raise exception 'not a known kind of PC';
  end if;
  if jsonb_array_length(report -> 'boosts') > 60 or jsonb_array_length(report -> 'changes') > 300 or jsonb_array_length(report -> 'repairs') > 40
    or jsonb_array_length(report -> 'boosts') + jsonb_array_length(report -> 'changes') + jsonb_array_length(report -> 'repairs') = 0 then
    raise exception 'too much or nothing in it';
  end if;

  for entry in select * from jsonb_array_elements(report -> 'boosts') loop
    if jsonb_typeof(entry) <> 'object'
      or (select array_agg(k order by k) from jsonb_object_keys(entry) k) is distinct from array['expected', 'id', 'ms', 'ok']
      or jsonb_typeof(entry -> 'id') is distinct from 'string' or entry ->> 'id' !~ id_like
      or jsonb_typeof(entry -> 'ok') is distinct from 'boolean'
      or jsonb_typeof(entry -> 'ms') is distinct from 'number' or (entry ->> 'ms')::numeric not between 1 and 7200000
      or jsonb_typeof(entry -> 'expected') is distinct from 'number' or (entry ->> 'expected')::numeric not between 1 and 7200000 then
      raise exception 'not a task result';
    end if;
  end loop;
  for entry in select * from jsonb_array_elements(report -> 'changes') loop
    if jsonb_typeof(entry) <> 'object'
      or (select array_agg(k order by k) from jsonb_object_keys(entry) k) is distinct from array['id', 'ok', 'on']
      or jsonb_typeof(entry -> 'id') is distinct from 'string' or entry ->> 'id' !~ id_like
      or jsonb_typeof(entry -> 'on') is distinct from 'boolean' or jsonb_typeof(entry -> 'ok') is distinct from 'boolean' then
      raise exception 'not a change result';
    end if;
  end loop;
  for entry in select * from jsonb_array_elements(report -> 'repairs') loop
    if jsonb_typeof(entry) <> 'object'
      or (select array_agg(k order by k) from jsonb_object_keys(entry) k) is distinct from array['kind', 'ok']
      or jsonb_typeof(entry -> 'kind') is distinct from 'string' or entry ->> 'kind' !~ '^[a-z]{2,16}$'
      or jsonb_typeof(entry -> 'ok') is distinct from 'boolean' then
      raise exception 'not a repair result';
    end if;
  end loop;

  if pg_total_relation_size('tachyon.boost_times') + pg_total_relation_size('tachyon.change_counts') + pg_total_relation_size('tachyon.repair_counts') > most_bytes then
    raise sqlstate 'PT503' using message = 'full for now';
  end if;
  insert into tachyon.intake as i (hour, n) values (date_trunc('hour', now()), 1)
    on conflict (hour) do update set n = i.n + 1 where i.n < most_per_hour
    returning i.n into so_far;
  if not found then
    raise sqlstate 'PT429' using message = 'busy, try again later';
  end if;

  -- One row per task, however often it ran, so one busy PC counts as much as any other.
  insert into tachyon.boost_times (app, disk, cores, ram, gpu, laptop, win, task, ok, runs, ms, expected)
    select report ->> 'app', pc ->> 'disk', pc ->> 'cores', pc ->> 'ram', pc ->> 'gpu', (pc ->> 'laptop')::boolean, (pc ->> 'win')::smallint,
      b ->> 'id', (b ->> 'ok')::boolean, count(*),
      percentile_disc(0.5) within group (order by (b ->> 'ms')::numeric::integer),
      percentile_disc(0.5) within group (order by (b ->> 'expected')::numeric::integer)
    from jsonb_array_elements(report -> 'boosts') b
    group by b ->> 'id', (b ->> 'ok')::boolean;

  insert into tachyon.change_counts as c (app, win, gpu, laptop, change, turned_on, ok, n)
    select report ->> 'app', (pc ->> 'win')::smallint, pc ->> 'gpu', (pc ->> 'laptop')::boolean, e ->> 'id', (e ->> 'on')::boolean, (e ->> 'ok')::boolean, count(*)
    from jsonb_array_elements(report -> 'changes') e
    group by e ->> 'id', (e ->> 'on')::boolean, (e ->> 'ok')::boolean
    order by e ->> 'id', (e ->> 'on')::boolean, (e ->> 'ok')::boolean
    on conflict (day, app, win, gpu, laptop, change, turned_on, ok) do update set n = c.n + excluded.n;

  insert into tachyon.repair_counts as r (app, win, kind, ok, n)
    select report ->> 'app', (pc ->> 'win')::smallint, e ->> 'kind', (e ->> 'ok')::boolean, count(*)
    from jsonb_array_elements(report -> 'repairs') e
    group by e ->> 'kind', (e ->> 'ok')::boolean
    order by e ->> 'kind', (e ->> 'ok')::boolean
    on conflict (day, app, win, kind, ok) do update set n = r.n + excluded.n;

  -- The first report of an hour also does the upkeep. If that fails, the report still counts.
  if so_far = 1 then
    begin
      perform tachyon.refresh();
    exception when query_canceled or others then
      raise warning 'upkeep failed: %', sqlerrm;
    end;
  end if;
end
$$;

-- The usual time of each task on PCs with this kind of drive, as {"clean.temp": 4100, ...}.
create or replace function public.tachyon_typical_times(disk text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(t.task, t.ms), '{}'::jsonb) from tachyon.typical t where t.disk = tachyon_typical_times.disk
$$;

/* ---------------- Upkeep ---------------- */

-- Works the usual times out again and deletes what is older than half a year.
create or replace function tachyon.refresh() returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from tachyon.boost_times where day < current_date - 180;
  delete from tachyon.change_counts where day < current_date - 180;
  delete from tachyon.repair_counts where day < current_date - 180;
  delete from tachyon.intake where hour < now() - interval '2 days';
  delete from tachyon.typical where true;
  -- A handful of reports says little, and could say too much about the few who sent them.
  insert into tachyon.typical (disk, task, ms, reports)
    select b.disk, b.task, percentile_disc(0.5) within group (order by b.ms), count(*)
    from tachyon.boost_times b
    where b.ok and b.day >= current_date - 90
    group by b.disk, b.task
    having count(*) >= 20;
end
$$;

/* ---------------- For reading the results ---------------- */

-- Which changes fail, worst first.
create or replace view tachyon.failing_changes with (security_invoker = true) as
  select app, change, turned_on, sum(n) filter (where not ok) as failed, sum(n) as total,
    round(100.0 * sum(n) filter (where not ok) / sum(n), 1) as percent
  from tachyon.change_counts
  group by app, change, turned_on
  having sum(n) filter (where not ok) > 0
  order by percent desc, failed desc;

create or replace view tachyon.failing_repairs with (security_invoker = true) as
  select app, kind, sum(n) filter (where not ok) as failed, sum(n) as total, round(100.0 * sum(n) filter (where not ok) / sum(n), 1) as percent
  from tachyon.repair_counts
  group by app, kind
  having sum(n) filter (where not ok) > 0
  order by percent desc, failed desc;

-- How good the time estimates are: 1 is spot on, 2 means it took twice as long as Tachyon said.
create or replace view tachyon.estimate_accuracy with (security_invoker = true) as
  select app, task, count(*) as reports,
    round((percentile_cont(0.5) within group (order by ms::float8 / expected))::numeric, 2) as middle,
    round((percentile_cont(0.9) within group (order by ms::float8 / expected))::numeric, 2) as slow,
    round(100.0 * count(*) filter (where not ok) / count(*), 1) as failed_percent
  from tachyon.boost_times
  group by app, task
  order by reports desc;

/* ---------------- Who may do what ---------------- */

revoke all on all tables in schema tachyon from public, anon, authenticated;
revoke all on all functions in schema tachyon from public, anon, authenticated;
revoke all on function public.tachyon_submit_report(jsonb) from public, anon, authenticated;
revoke all on function public.tachyon_typical_times(text) from public, anon, authenticated;
grant execute on function public.tachyon_submit_report(jsonb) to service_role;
grant execute on function public.tachyon_typical_times(text) to service_role;
