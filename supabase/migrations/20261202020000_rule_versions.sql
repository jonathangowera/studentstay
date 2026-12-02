-- StudentStay: safe editing of allocation rules (applied to the live database on 2 Dec 2026)

-- 1. A rule that is active, or that any matching run has used, cannot have its
--    name, weights or constraints changed. Past recommendations keep the rule
--    they were produced with; to change behaviour, create a new version.
create or replace function public.allocation_rules_freeze()
returns trigger language plpgsql as $$
begin
  if (new.name, new.hard_constraints, new.w_room_type, new.w_budget, new.w_distance, new.w_facilities, new.w_availability)
     is distinct from
     (old.name, old.hard_constraints, old.w_room_type, old.w_budget, old.w_distance, old.w_facilities, old.w_availability)
     and (old.active or exists (select 1 from public.allocation_runs r where r.rule_id = old.id)) then
    raise exception 'RULE_LOCKED' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists allocation_rules_freeze on public.allocation_rules;
create trigger allocation_rules_freeze before update on public.allocation_rules
  for each row execute function public.allocation_rules_freeze();

-- 2. Switch the active version in one step. Runs as the caller, so the existing
--    rule_all policy still decides who may do it (their own institution, or a
--    system administrator). Leaves exactly one active version.
create or replace function public.activate_allocation_rule(p_rule uuid)
returns void language plpgsql security invoker set search_path to 'public' as $$
declare v_inst uuid;
begin
  select institution_id into v_inst from allocation_rules where id = p_rule for update;
  if v_inst is null then raise exception 'RULE_NOT_FOUND' using errcode = 'P0001'; end if;
  update allocation_rules set active = false where institution_id = v_inst and active and id <> p_rule;
  update allocation_rules set active = true where id = p_rule;
  if not found then raise exception 'NOT_ALLOWED' using errcode = '42501'; end if;
end $$;

revoke all on function public.activate_allocation_rule(uuid) from public, anon;
grant execute on function public.activate_allocation_rule(uuid) to authenticated;
