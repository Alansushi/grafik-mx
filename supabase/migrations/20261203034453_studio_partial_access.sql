-- El Estudio guarda un borrador desde la primera letra. La validación completa
-- se conserva en /api/submit-quote al crear el pedido.
alter table public.quote_intents drop constraint quote_intents_name_check;
alter table public.quote_intents add constraint quote_intents_name_check
  check (name is null or char_length(name) between 1 and 120);
alter table public.quote_intents drop constraint quote_intents_contact_check;
alter table public.quote_intents add constraint quote_intents_contact_check
  check (channel = 'catalogos' or (channel = 'estudio' and status = 'started') or email is not null);
-- Los pedidos históricos ya completados pueden carecer de teléfono o correo válido.
-- Sólo esas filas quedan exentas; los nuevos registros siempre deben cumplir.
alter table public.quote_intents add column legacy_complete_contact_exempt boolean not null default false;
update public.quote_intents
set legacy_complete_contact_exempt = true
where channel = 'estudio' and status = 'completed'
  and not coalesce(char_length(name) between 2 and 120 and
    email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    and phone ~ '^\+?[0-9]{10,13}$', false);
alter table public.quote_intents add constraint quote_intents_studio_complete_contact
  check (legacy_complete_contact_exempt or channel <> 'estudio' or status <> 'completed' or
    coalesce(char_length(name) between 2 and 120 and
      email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      and phone ~ '^\+?[0-9]{10,13}$', false));

-- El cron sólo reclama contactos que ya tienen una dirección utilizable.
create or replace function public.claim_quote_reminders(p_limit integer default 50)
returns setof public.quote_intents
language sql security invoker set search_path = '' as $$
  update public.quote_intents q
  set reminder_claimed_at = now()
  where q.id in (
    select id from public.quote_intents
    where status = 'started' and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      and (channel <> 'estudio' or (char_length(name) >= 2 and phone ~ '^\+?[0-9]{10,13}$'))
      and unsubscribed_at is null
      and (reminder_claimed_at is null or reminder_claimed_at < now() - interval '1 hour')
      and reminder_sent_at is null
      and updated_at <= now() - interval '24 hours'
    order by updated_at
    for update skip locked
    limit least(greatest(p_limit, 0), 50)
  )
  returning q.*;
$$;
revoke all on function public.claim_quote_reminders(integer) from public, anon, authenticated;
grant execute on function public.claim_quote_reminders(integer) to service_role;
