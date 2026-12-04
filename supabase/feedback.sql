-- Nook: feedback from students when they leave the library.
-- Students can send a rating (1 to 5) and an optional comment; only admins can read them.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Run AFTER moderation.sql. It is safe to run again.

create table if not exists public.feedback (
  id         bigint generated always as identity primary key,
  user_id    uuid references auth.users (id) on delete set null,
  email      text not null,
  name       text not null default '' check (char_length(name) <= 40),
  rating     int  not null check (rating between 1 and 5),
  comment    text not null default '' check (char_length(comment) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists feedback_created on public.feedback (created_at desc);

-- Nobody reads or changes this table directly; only the functions below.
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;

-- A student sends feedback (at most 5 a day each, to stop spam)
create or replace function public.send_feedback(n_rating int, n_comment text, n_name text)
returns json language plpgsql security definer set search_path = public as $$
declare today int;
begin
  if not public.is_iub() then return json_build_object('ok', false, 'reason', 'not allowed'); end if;
  if n_rating is null or n_rating < 1 or n_rating > 5 then return json_build_object('ok', false, 'reason', 'bad rating'); end if;
  select count(*) into today from public.feedback
    where user_id = auth.uid() and created_at > now() - interval '1 day';
  if today >= 5 then return json_build_object('ok', false, 'reason', 'limit'); end if;
  insert into public.feedback (user_id, email, name, rating, comment)
    values (auth.uid(), public.my_email(), left(coalesce(n_name, ''), 40), n_rating, left(coalesce(n_comment, ''), 1000));
  return json_build_object('ok', true);
end;
$$;

-- Admin: the latest feedback
create or replace function public.admin_feedback(n_limit int default 200)
returns table (id bigint, email text, name text, rating int, comment text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query
    select f.id, f.email, f.name, f.rating, f.comment, f.created_at
    from public.feedback f
    order by f.created_at desc
    limit least(greatest(n_limit, 1), 1000);
end;
$$;

-- Admin: delete one piece of feedback
create or replace function public.admin_delete_feedback(n_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  delete from public.feedback where id = n_id;
end;
$$;

revoke execute on function public.send_feedback(int, text, text) from anon, public;
revoke execute on function public.admin_feedback(int) from anon, public;
revoke execute on function public.admin_delete_feedback(bigint) from anon, public;
grant execute on function public.send_feedback(int, text, text) to authenticated;
grant execute on function public.admin_feedback(int) to authenticated;
grant execute on function public.admin_delete_feedback(bigint) to authenticated;
