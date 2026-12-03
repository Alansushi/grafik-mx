-- Embudo de catálogos más fiel. Las 15 primeras columnas no cambian; se agrega
-- whatsapp_sessions al final.
-- 1) Excluye sesiones de QA (utm_source qa/codex_qa o utm_campaign qa_*).
-- 2) Agrega la ubicación «directo»: sesiones que abrieron un catálogo sin ver
--    antes la promoción (enlace directo, QR o buscador). En esas filas
--    exposed_sessions cuenta sesiones de entrada directa, no exposiciones, y
--    sólo aparece el catálogo que abrieron.
-- 3) whatsapp_sessions: sesiones con clic en el botón de WhatsApp del catálogo.
--    Es una acción opcional; no confirma una conversación.
-- Nota: exposed_sessions se repite en cada catálogo (cada exposición se cruza con
-- ambos); no sumar filas de catálogos distintos.
create or replace view public.v_catalog_funnel with (security_invoker = true) as
with promo as (
  select distinct on (e.sid, e.props->>'placement')
    e.sid, e.props->>'placement' as placement,
    date_trunc('week', e.ts at time zone 'America/Mexico_City')::date as week,
    coalesce(nullif(e.utm_source, ''), nullif(e.referrer_host, ''), '(directo)') as source,
    e.utm_campaign as campaign, e.device
  from public.site_events e
  where e.event = 'catalog_promo_exposure'
    and not exists (select 1 from public.site_events t where t.sid = e.sid
      and (t.utm_source ~* '^(codex_)?qa$' or t.utm_campaign ~* '^qa[_-]'))
  order by e.sid, e.props->>'placement', e.ts
), directo as (
  select distinct on (e.sid)
    e.sid, 'directo'::text as placement,
    date_trunc('week', e.ts at time zone 'America/Mexico_City')::date as week,
    coalesce(nullif(e.utm_source, ''), nullif(e.referrer_host, ''), '(directo)') as source,
    e.utm_campaign as campaign, e.device
  from public.site_events e
  where e.event = 'catalog_open'
    and not exists (select 1 from public.site_events p
      where p.sid = e.sid and p.event = 'catalog_promo_exposure')
    and not exists (select 1 from public.site_events t where t.sid = e.sid
      and (t.utm_source ~* '^(codex_)?qa$' or t.utm_campaign ~* '^qa[_-]'))
  order by e.sid, e.ts
), exposures as (
  select * from promo union all select * from directo
), catalogs as (
  select unnest(array['navidad-2026','agendas-2027']) as catalog
)
select e.week, e.placement, c.catalog, e.source, e.campaign, e.device,
  count(*) as exposed_sessions,
  count(*) filter (where exists (select 1 from public.site_events s
    where s.sid=e.sid and s.event='catalog_promo_click' and s.props->>'placement'=e.placement)) as clicked_sessions,
  count(*) filter (where exists (select 1 from public.site_events s
    where s.sid=e.sid and s.event='catalog_open' and s.props->>'catalog'=c.catalog)) as opened_sessions,
  count(*) filter (where exists (select 1 from public.site_events s
    where s.sid=e.sid and s.event='catalog_item' and s.props->>'catalog'=c.catalog and s.props->>'action'='add')) as selected_sessions,
  count(*) filter (where exists (select 1 from public.quote_intents i
    where i.analytics_sid=e.sid and i.status='completed' and i.channel='catalogos'
      and i.items @> jsonb_build_array(jsonb_build_object('catalog', c.catalog)))) as saved_sessions,
  count(*) filter (where exists (select 1 from public.quote_intents i
    join public.sales_opportunities o on o.quote_intent_id=i.id
    where i.analytics_sid=e.sid and i.status='completed' and i.channel='catalogos'
      and i.items @> jsonb_build_array(jsonb_build_object('catalog', c.catalog))
      and o.stage in ('contactada','cotizada','ganada'))) as contacted_sessions,
  count(*) filter (where exists (select 1 from public.quote_intents i
    join public.sales_opportunities o on o.quote_intent_id=i.id
    where i.analytics_sid=e.sid and i.status='completed' and i.channel='catalogos'
      and i.items @> jsonb_build_array(jsonb_build_object('catalog', c.catalog))
      and o.stage in ('cotizada','ganada'))) as quoted_sessions,
  count(*) filter (where exists (select 1 from public.quote_intents i
    join public.sales_opportunities o on o.quote_intent_id=i.id
    where i.analytics_sid=e.sid and i.status='completed' and i.channel='catalogos'
      and i.items @> jsonb_build_array(jsonb_build_object('catalog', c.catalog))
      and o.stage='ganada')) as won_sessions,
  coalesce(sum((select sum(o.amount_collected) from public.quote_intents i
    join public.sales_opportunities o on o.quote_intent_id=i.id
    where i.analytics_sid=e.sid and i.status='completed' and i.channel='catalogos'
      and i.items @> jsonb_build_array(jsonb_build_object('catalog', c.catalog))
      and o.stage='ganada'
      -- Una solicitud mixta no tiene importe asignado por catálogo.
      and (select count(distinct part->>'catalog') from jsonb_array_elements(i.items) part) = 1)),0) as amount_collected,
  count(*) filter (where exists (select 1 from public.site_events s
    where s.sid=e.sid and s.event='catalog_whatsapp_click')) as whatsapp_sessions
from exposures e cross join catalogs c
where e.placement <> 'directo' or exists (select 1 from public.site_events s
  where s.sid=e.sid and s.event='catalog_open' and s.props->>'catalog'=c.catalog)
group by e.week,e.placement,c.catalog,e.source,e.campaign,e.device;
