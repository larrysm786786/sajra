-- Allow non-member guests to request committee participation and retain a stable
-- participant identity for approvals, contributions, and the payout schedule.
alter table public.savings_committee_members
  alter column member_id drop not null,
  add column if not exists participant_type text not null default 'member',
  add column if not exists guest_name text,
  add column if not exists guest_father_name text,
  add column if not exists guest_phone text;

alter table public.savings_committee_members
  drop constraint if exists savings_committee_members_participant_identity_check;
alter table public.savings_committee_members
  add constraint savings_committee_members_participant_identity_check check (
    (participant_type = 'member' and member_id is not null and guest_name is null and guest_father_name is null and guest_phone is null)
    or
    (participant_type = 'guest' and member_id is null and nullif(btrim(guest_name), '') is not null and nullif(btrim(guest_father_name), '') is not null and nullif(btrim(guest_phone), '') is not null)
  );
alter table public.savings_committee_members
  drop constraint if exists savings_committee_members_participant_type_check;
alter table public.savings_committee_members
  add constraint savings_committee_members_participant_type_check check (participant_type in ('member', 'guest'));

create unique index if not exists savings_committee_guest_phone_unique
  on public.savings_committee_members (committee_id, guest_phone)
  where participant_type = 'guest';

alter table public.savings_committee_contributions
  alter column member_id drop not null,
  add column if not exists participant_id uuid references public.savings_committee_members(id) on delete cascade;
update public.savings_committee_contributions c
set participant_id = m.id
from public.savings_committee_members m
where c.participant_id is null and c.committee_id = m.committee_id and c.member_id = m.member_id;
create unique index if not exists savings_committee_contributions_participant_cycle_unique
  on public.savings_committee_contributions (committee_id, participant_id, cycle_number);

alter table public.savings_committee_payouts
  alter column member_id drop not null,
  add column if not exists participant_id uuid references public.savings_committee_members(id) on delete cascade;
update public.savings_committee_payouts p
set participant_id = m.id
from public.savings_committee_members m
where p.participant_id is null and p.committee_id = m.committee_id and p.member_id = m.member_id;
create unique index if not exists savings_committee_payouts_participant_unique
  on public.savings_committee_payouts (committee_id, participant_id);

-- Build the same rotating schedule for member and guest participants.
create or replace function public.lock_savings_committee(p_committee_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  committee_row public.savings_committees%rowtype;
  participant_count integer;
  draw_data jsonb;
begin
  select * into committee_row from public.savings_committees where id = p_committee_id for update;
  if not found or committee_row.status <> 'enrolling' then raise exception 'Committee is not accepting a draw.'; end if;
  select count(*) into participant_count from public.savings_committee_members where committee_id = p_committee_id and status = 'approved';
  if participant_count < 2 then raise exception 'At least two approved participants are required.'; end if;

  with shuffled as (
    select id, row_number() over (order by gen_random_uuid())::integer as draw_number
    from public.savings_committee_members where committee_id = p_committee_id and status = 'approved'
  )
  update public.savings_committee_members m set draw_number = shuffled.draw_number
  from shuffled where m.id = shuffled.id;

  insert into public.savings_committee_contributions (committee_id, participant_id, member_id, cycle_number, amount)
  select p_committee_id, m.id, m.member_id, cycles.cycle_number, committee_row.installment_amount
  from public.savings_committee_members m cross join generate_series(1, participant_count) as cycles(cycle_number)
  where m.committee_id = p_committee_id and m.status = 'approved';

  insert into public.savings_committee_payouts (committee_id, participant_id, member_id, member_name, cycle_number, amount)
  select p_committee_id, m.id, m.member_id, m.member_name, m.draw_number,
         committee_row.installment_amount * participant_count
  from public.savings_committee_members m where m.committee_id = p_committee_id and m.status = 'approved';

  update public.savings_committees set status = 'active', locked_at = now() where id = p_committee_id;
  select jsonb_agg(jsonb_build_object(
    'participantId', id,
    'memberId', member_id,
    'memberName', member_name,
    'participantType', participant_type,
    'fatherName', guest_father_name,
    'drawNumber', draw_number
  ) order by draw_number)
  into draw_data from public.savings_committee_members where committee_id = p_committee_id and status = 'approved';
  return draw_data;
end;
$$;
revoke all on function public.lock_savings_committee(uuid) from public, anon, authenticated;
grant execute on function public.lock_savings_committee(uuid) to service_role;
