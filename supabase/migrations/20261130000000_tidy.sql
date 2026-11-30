-- StudentStay tidy migration (applied to the live database on 30 Nov 2026)
-- Written against the live function definitions read on 30 Nov 2026.

-- 1. Shortlist: students only (was: any signed-in user with their own id).
drop policy if exists short_all on shortlist;
create policy short_all on shortlist for all to authenticated
  using (student_id = auth.uid() and app_role() = 'student')
  with check (student_id = auth.uid() and app_role() = 'student');

-- 2. Withdraw: a repeat withdrawal no longer erases the first reason.
create or replace function public.withdraw_application(p_app uuid, p_reason text default null)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_app applications%rowtype;
begin
  select * into v_app from applications where id = p_app for update;
  if not found or v_app.student_id <> auth.uid() then raise exception 'NOT_ALLOWED' using errcode = '42501'; end if;
  if v_app.status = 'withdrawn' then return; end if;
  update applications set status = 'withdrawn', status_reason = p_reason where id = p_app;
  perform _release_beds(p_app, 'Released: application withdrawn');
  update beds set state = 'available', state_note = 'Released: application withdrawn'
   where state = 'reserved' and id in (select bed_id from bookings where application_id = p_app and state = 'reserved');
end $function$;

-- 3. Confirming a student number now leaves an audit record.
create or replace function public.confirm_student_number(p_student uuid)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if app_role() <> 'university_admin' or not exists (select 1 from profiles where id = p_student and institution_id = app_institution()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  update profiles set student_number_matched = true where id = p_student;
  perform log_audit('profiles.student_number_confirmed', 'profile', p_student::text, '{}'::jsonb, 'success');
end $function$;

-- 4. Payments: a place to keep the reason a payment was marked failed.
alter table payments add column if not exists status_reason text;
grant select, update (status_reason) on payments to authenticated;

-- 5. One successful deposit per application (no duplicates exist today).
create unique index if not exists payments_one_successful_deposit
  on payments (application_id) where purpose = 'deposit' and status = 'successful';

create or replace function public.record_simulated_payment(p_app uuid, p_purpose payment_purpose, p_amount numeric, p_method text default 'Mobile money (simulated)')
returns payments language plpgsql security definer set search_path to 'public' as $function$
declare v_app applications%rowtype; v_pay payments%rowtype; v_bk uuid; v_bed uuid;
begin
  select * into v_app from applications where id = p_app;
  if not found or v_app.student_id <> auth.uid() then raise exception 'NOT_ALLOWED' using errcode = '42501'; end if;
  if p_purpose = 'deposit' and exists (select 1 from payments where application_id = p_app and purpose = 'deposit' and status = 'successful') then
    raise exception 'ALREADY_PAID' using errcode = 'P0001';
  end if;
  insert into payments (application_id, payer_id, purpose, amount_zmw, status, method)
  values (p_app, auth.uid(), p_purpose, p_amount, 'successful', p_method) returning * into v_pay;
  if p_purpose = 'deposit' and v_app.status in ('accepted','approved') then
    select id into v_bk from bookings where application_id = p_app and state in ('reserved','occupied');
    if v_bk is null then
      select id into v_bed from beds where held_for_application_id = p_app and state = 'held';
      if v_bed is not null then v_bk := _commit_booking(p_app, v_bed, current_date, current_date + 180); end if;
    end if;
    update payments set booking_id = v_bk where id = v_pay.id returning * into v_pay;
  end if;
  return v_pay;
end $function$;

-- 6. Owners can read the moderation note on their own listing.
create or replace function public.owner_moderation_note(p_listing uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select l.moderation_note from listings l where l.id = p_listing and owns_listing(p_listing)
$$;
revoke all on function public.owner_moderation_note(uuid) from public, anon;
grant execute on function public.owner_moderation_note(uuid) to authenticated;
