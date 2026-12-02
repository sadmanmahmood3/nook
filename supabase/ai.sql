-- Nook: daily limit for the AI study helper.
-- Counts how many questions each student asks per day, so the free Gemini
-- allowance is shared fairly. Only the count is stored, never the questions.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Run AFTER moderation.sql. It is safe to run again.

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null default current_date,
  count   int  not null default 0,
  primary key (user_id, day)
);
-- Nobody reads or changes this table directly; only the functions below.
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

-- Take one question from today's allowance. Returns whether you may ask, and how many are left.
create or replace function public.ai_take(n_limit int default 25)
returns json language plpgsql security definer set search_path = public as $$
declare used int;
begin
  if not public.is_iub() then
    return json_build_object('ok', false, 'left', 0, 'reason', 'not allowed');
  end if;
  n_limit := least(greatest(coalesce(n_limit, 25), 1), 200);
  insert into public.ai_usage (user_id, day, count) values (auth.uid(), current_date, 1)
    on conflict (user_id, day) do update set count = public.ai_usage.count + 1
    where public.ai_usage.count < n_limit
    returning count into used;
  if used is null then
    return json_build_object('ok', false, 'left', 0, 'reason', 'limit');
  end if;
  -- tidy up old days
  delete from public.ai_usage where day < current_date - 30;
  return json_build_object('ok', true, 'left', n_limit - used);
end;
$$;

-- Admin: questions asked per day (no question text is ever stored)
create or replace function public.admin_ai_usage(n_days int default 7)
returns table (day date, students bigint, questions bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query
    select u.day, count(*)::bigint, sum(u.count)::bigint
    from public.ai_usage u
    where u.day > current_date - n_days
    group by u.day order by u.day desc;
end;
$$;

revoke execute on function public.ai_take(int) from anon, public;
revoke execute on function public.admin_ai_usage(int) from anon, public;
grant execute on function public.ai_take(int) to authenticated;
grant execute on function public.admin_ai_usage(int) to authenticated;
