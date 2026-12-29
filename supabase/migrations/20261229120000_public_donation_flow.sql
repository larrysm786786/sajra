-- Public donations support visitors while member submissions are tied to a
-- verified member session by the profile-updates Edge Function.
create table if not exists public.sajra_donation_private_details (
  donation_id bigint primary key,
  member_id bigint,
  donor_name text,
  donor_contact text,
  created_at timestamptz not null default now()
);
alter table public.sajra_donation_private_details enable row level security;
revoke all on public.sajra_donation_private_details from public, anon, authenticated;
grant all on public.sajra_donation_private_details to service_role;

create or replace function public.submit_sajra_donation(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  archive public.sajra_state%rowtype;
  item jsonb;
  new_array jsonb;
  next_id bigint;
  member_id bigint := nullif(p_payload ->> 'donorMemberId', '')::bigint;
  donor_name text := nullif(btrim(p_payload ->> 'donorName'), '');
  cause_key text := p_payload ->> 'cause';
  amount_value numeric := (p_payload ->> 'amount')::numeric;
  target_value numeric;
  raised_value numeric;
begin
  select * into archive from public.sajra_state where id = 'main' for update;
  if not found then raise exception 'Sajra archive is not initialized'; end if;
  if cause_key not in ('sickMember', 'masjid', 'madarsa', 'iftari', 'sehri') then raise exception 'Invalid cause'; end if;
  if not (coalesce(archive.state -> 'donationSettings' -> 'activeCauses', '[]'::jsonb) ? cause_key) then raise exception 'This cause is not currently open for donations'; end if;
  if amount_value is null or amount_value <= 0 or amount_value > 1000000 then raise exception 'Invalid amount'; end if;
  if member_id is not null then
    select m ->> 'name' into donor_name from jsonb_array_elements(coalesce(archive.state -> 'members', '[]'::jsonb)) m where (m ->> 'id')::bigint = member_id;
    if donor_name is null then raise exception 'Profile not found'; end if;
  elsif donor_name is null then
    raise exception 'A visitor donation needs a donor name';
  end if;
  target_value := coalesce(nullif(archive.state -> 'donationSettings' -> 'targetAmounts' ->> cause_key, '')::numeric, 0);
  select coalesce(sum((r ->> 'amount')::numeric), 0) into raised_value
    from jsonb_array_elements(coalesce(archive.state -> 'donationEntries', '[]'::jsonb)) r
    where r ->> 'cause' = cause_key and r ->> 'status' = 'confirmed';
  if target_value > 0 and raised_value >= target_value then raise exception 'This cause has reached its target and is closed'; end if;
  if target_value > 0 and amount_value > target_value - raised_value then raise exception 'This amount is more than the remaining target amount'; end if;
  select coalesce(max((r ->> 'id')::bigint), 0) + 1 into next_id from jsonb_array_elements(coalesce(archive.state -> 'donationEntries', '[]'::jsonb)) r;
  item := jsonb_build_object(
    'id', next_id, 'cause', cause_key, 'donorMemberId', case when coalesce((p_payload ->> 'anonymous')::boolean, false) then null else member_id end,
    'donorName', case when coalesce((p_payload ->> 'anonymous')::boolean, false) then 'Anonymous donor' else donor_name end,
    'anonymous', coalesce((p_payload ->> 'anonymous')::boolean, false),
    'amount', amount_value, 'status', 'pending', 'createdAt', now()
  );
  new_array := jsonb_build_array(item) || coalesce(archive.state -> 'donationEntries', '[]'::jsonb);
  update public.sajra_state set state = jsonb_set(archive.state, '{donationEntries}', (
    select coalesce(jsonb_agg(value order by ord), '[]'::jsonb) from jsonb_array_elements(new_array) with ordinality as rows(value, ord) where ord <= 500
  )), updated_at = now() where id = 'main';
  if nullif(btrim(p_payload ->> 'donorContact'), '') is not null or coalesce((p_payload ->> 'anonymous')::boolean, false) then
    insert into public.sajra_donation_private_details (donation_id, member_id, donor_name, donor_contact)
    values (next_id, member_id, nullif(btrim(p_payload ->> 'donorName'), ''), nullif(btrim(p_payload ->> 'donorContact'), ''));
  end if;
  return item;
end;
$$;

revoke all on function public.submit_sajra_donation(jsonb) from public, anon, authenticated;
grant execute on function public.submit_sajra_donation(jsonb) to service_role;
