-- A3. Marca de pruebas internas. Una fila es de prueba si su contacto es del
-- equipo (dominios internos o public.test_contacts), el nombre empieza con
-- «Prueba»/«Test», o viene de una campaña de QA. Los recordatorios y las alertas
-- del equipo no se envían a filas de prueba; la confirmación sí, para poder
-- probar el flujo. Las vistas del panel no se modifican: los reportes filtran
-- por is_test.
-- public.test_contacts guarda las direcciones personales del equipo; se llena a
-- mano (insert) y no vive en el repositorio.
create table public.test_contacts (
  email text primary key check (email = lower(email)),
  note text,
  created_at timestamptz not null default now()
);
alter table public.test_contacts enable row level security;
revoke all on public.test_contacts from anon, authenticated;

alter table public.quote_intents add column is_test boolean not null default false;
alter table public.orders add column is_test boolean not null default false;
alter table public.sales_opportunities add column is_test boolean not null default false;
alter table public.site_events add column is_test boolean not null default false;

create or replace function public.is_test_contact(p_email text, p_name text, p_utm_source text default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(lower(split_part(coalesce(p_email, ''), '@', 2)) in ('orkestalo.com', 'ejemplo.mx', 'example.com'), false)
    or exists (select 1 from public.test_contacts t where t.email = lower(coalesce(p_email, '')))
    or coalesce(p_name ~* '^(prueba|test)([^[:alpha:]]|$)', false)
    or coalesce(p_utm_source ~* '^(codex_)?qa$', false);
$$;
revoke all on function public.is_test_contact(text, text, text) from public, anon, authenticated;
grant execute on function public.is_test_contact(text, text, text) to service_role;

create or replace function public.flag_test_intent() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.is_test := new.is_test or public.is_test_contact(new.email, new.name, new.utm_source);
  return new;
end $$;
create trigger quote_intents_flag_test before insert or update of email, name, utm_source, is_test
  on public.quote_intents for each row execute function public.flag_test_intent();

create or replace function public.flag_test_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.is_test := new.is_test
    or exists (select 1 from public.customers c where c.id = new.customer_id and public.is_test_contact(c.email, c.name))
    or exists (select 1 from public.quote_intents i where i.order_id = new.id and i.is_test);
  return new;
end $$;
create trigger orders_flag_test before insert or update of customer_id, is_test
  on public.orders for each row execute function public.flag_test_order();

create or replace function public.flag_test_opportunity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.is_test := new.is_test
    or exists (select 1 from public.quote_intents i where i.id = new.quote_intent_id and i.is_test)
    or exists (select 1 from public.orders o where o.id = new.order_id and o.is_test);
  return new;
end $$;
create trigger sales_opportunities_flag_test before insert or update of quote_intent_id, order_id, is_test
  on public.sales_opportunities for each row execute function public.flag_test_opportunity();

-- Reevalúa todas las filas (p. ej. después de agregar direcciones a test_contacts).
-- Sólo marca; nunca desmarca.
create or replace function public.refresh_test_flags()
returns table (intents integer, orders integer, opportunities integer, events bigint)
language plpgsql security definer set search_path = '' as $$
declare i integer; o integer; s integer; e bigint;
begin
  update public.quote_intents q set is_test = true
    where not q.is_test and public.is_test_contact(q.email, q.name, q.utm_source);
  get diagnostics i = row_count;
  update public.orders r set is_test = true
    where not r.is_test and (
      exists (select 1 from public.customers c where c.id = r.customer_id and public.is_test_contact(c.email, c.name))
      or exists (select 1 from public.quote_intents q where q.order_id = r.id and q.is_test));
  get diagnostics o = row_count;
  update public.sales_opportunities p set is_test = true
    where not p.is_test and (
      exists (select 1 from public.quote_intents q where q.id = p.quote_intent_id and q.is_test)
      or exists (select 1 from public.orders r where r.id = p.order_id and r.is_test));
  get diagnostics s = row_count;
  -- Las sesiones que guardaron una solicitud de prueba o llegaron de una campaña
  -- de QA son del equipo.
  update public.site_events ev set is_test = true
    where not ev.is_test and ev.sid in (
      select q.analytics_sid from public.quote_intents q where q.is_test and q.analytics_sid is not null
      union select x.sid from public.site_events x
        where x.utm_source ~* '^(codex_)?qa$' or x.utm_campaign ~* '^qa[_-]');
  get diagnostics e = row_count;
  return query select i, o, s, e;
end $$;
revoke all on function public.refresh_test_flags() from public, anon, authenticated;
grant execute on function public.refresh_test_flags() to service_role;

-- El cron sólo reclama contactos reales con una dirección utilizable.
create or replace function public.claim_quote_reminders(p_limit integer default 50)
returns setof public.quote_intents
language sql security invoker set search_path = '' as $$
  update public.quote_intents q
  set reminder_claimed_at = now()
  where q.id in (
    select id from public.quote_intents
    where status = 'started' and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      and not is_test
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

do $$ begin perform public.refresh_test_flags(); end $$;
