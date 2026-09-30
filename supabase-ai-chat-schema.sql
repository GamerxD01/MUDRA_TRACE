-- MUDRA_TRACE AI chat — schema for chat sessions, messages, and abuse-protection counters.
--
-- Run this once in your Supabase project's SQL editor (Dashboard -> SQL Editor -> New query).
-- Not applied automatically: the Supabase MCP tool available in this dev session is connected
-- to a different (and inactive) Supabase project than this app's own .env points to, so it
-- can't reach your real database from here.
--
-- Design notes:
--  - Every one of these tables is written/read ONLY from server functions using the
--    service-role client (supabaseAdmin in client.server.ts), never directly from the
--    browser — unlike `cases`/`case_transactions` etc., which the client code touches
--    directly. RLS is enabled with no permissive policies, so the anon/publishable key
--    (the one shipped to the browser) gets nothing here even if someone tries; only the
--    service-role key (server-side only) can read/write these tables at all.
--  - ai_chat_cases.updated_at is bumped by the server function on every message, not a
--    trigger — same style as cases.updated in db.ts's updateCaseStatus().
--  - ai_usage_counters backs BOTH the per-IP hourly limit and the global daily circuit
--    breaker via one small table, keyed by (scope, bucket_key, bucket_start). The
--    try_increment_ai_usage() RPC does the check-and-increment atomically in one
--    statement, so concurrent requests can't race past the limit.

create table if not exists ai_chat_cases (
  id uuid primary key default gen_random_uuid(),
  address text not null,
  chain text not null,
  -- Snapshot of the LiveTrace/Investigation at the time /check ran, so
  -- /history can reopen a past session without re-tracing. Kept as jsonb so
  -- the exact shape can evolve without a schema migration.
  trace_snapshot jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_chat_cases_updated_at_idx on ai_chat_cases (updated_at desc);
create index if not exists ai_chat_cases_address_idx on ai_chat_cases (lower(address), chain);

create table if not exists ai_chat_messages (
  id uuid primary key default gen_random_uuid(),
  chat_case_id uuid not null references ai_chat_cases(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists ai_chat_messages_case_idx on ai_chat_messages (chat_case_id, created_at);

create table if not exists ai_usage_counters (
  scope text not null,        -- 'ip_hour' | 'global_day'
  bucket_key text not null,   -- the IP address, or the literal 'global'
  bucket_start timestamptz not null,  -- truncated to the hour or day this bucket covers
  count integer not null default 0,
  primary key (scope, bucket_key, bucket_start)
);

alter table ai_chat_cases enable row level security;
alter table ai_chat_messages enable row level security;
alter table ai_usage_counters enable row level security;
-- No policies added on purpose — see design note above. The service-role
-- client bypasses RLS entirely, which is the only client that ever touches
-- these three tables.

-- Atomically checks the current count against p_limit and increments only
-- if still under it, in one statement (no separate SELECT-then-UPDATE, which
-- would let two concurrent requests both read "under limit" and both get
-- through). Returns true if the caller is allowed to proceed, false if the
-- bucket is already at or over its limit.
create or replace function try_increment_ai_usage(
  p_scope text,
  p_bucket_key text,
  p_bucket_start timestamptz,
  p_limit integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  new_count integer;
begin
  insert into ai_usage_counters (scope, bucket_key, bucket_start, count)
  values (p_scope, p_bucket_key, p_bucket_start, 0)
  on conflict (scope, bucket_key, bucket_start) do nothing;

  update ai_usage_counters
  set count = count + 1
  where scope = p_scope
    and bucket_key = p_bucket_key
    and bucket_start = p_bucket_start
    and count < p_limit
  returning count into new_count;

  return new_count is not null;
end;
$$;

-- Housekeeping: old buckets accumulate forever otherwise. Safe to run
-- manually now and then, or wire up as a scheduled Supabase cron job later
-- (pg_cron) — not required for the feature to work.
-- delete from ai_usage_counters where bucket_start < now() - interval '7 days';
