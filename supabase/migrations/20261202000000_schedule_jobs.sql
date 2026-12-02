-- StudentStay: scheduled jobs (review before applying; not applied yet)
-- Run the demo reset (demo_reset_before_schedule.sql) FIRST, otherwise the
-- first run expires all 18 seeded holds and escalates 3 overdue tickets.

create extension if not exists pg_cron;

-- Free beds whose hold has passed, and expire the application behind them.
select cron.schedule('studentstay-expire-holds', '*/15 * * * *', $$select public.expire_holds()$$);

-- Escalate assigned or in-progress repairs that are past their target time.
select cron.schedule('studentstay-escalate-tickets', '0 * * * *', $$select public.escalate_overdue_tickets()$$);
