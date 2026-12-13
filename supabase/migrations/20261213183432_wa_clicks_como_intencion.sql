-- Todo clic que abre WhatsApp cuenta como intención de cotizar en los reportes.
--
-- Hasta ahora sólo contaba `cta_click` (enlaces con data-cta). Quedaban fuera los
-- enlaces sin él (`direct_whatsapp_click`: 404, índice y pie de catálogos, estudio,
-- teléfono de /coroplast/) y los dos botones propios del lector de catálogos.
-- En las vistas aparecen como `wa-directo`, `wa-catalogo-ayuda` y
-- `wa-catalogo-lista`. No se solapan: analytics.js emite uno solo por clic.
--
-- Sólo vistas, mismas columnas y orden: no toca datos. Cambia cifras pasadas, porque
-- los clics ya guardados empiezan a contar. Se revierte con v_sessions y
-- v_coroplast_sessions de 20261207120000 y v_cta_performance de 0010.

-- Sitio (sin /estudio/ ni /coroplast/, que tienen sus propias vistas).
create or replace view public.v_sessions with (security_invoker = true) as
select
  sid,
  min(ts)                                             as inicio,
  (min(ts) at time zone 'America/Mexico_City')::date  as dia,
  (array_agg(device        order by ts) filter (where event = 'page_view' and coalesce(path, '') not like '/estudio%' and coalesce(path, '') not like '/coroplast%'))[1] as device,
  (array_agg(referrer_host order by ts) filter (where event = 'page_view' and coalesce(path, '') not like '/estudio%' and coalesce(path, '') not like '/coroplast%'))[1] as referrer_host,
  (array_agg(utm_source    order by ts) filter (where event = 'page_view' and coalesce(path, '') not like '/estudio%' and coalesce(path, '') not like '/coroplast%'))[1] as utm_source,
  (array_agg(utm_medium    order by ts) filter (where event = 'page_view' and coalesce(path, '') not like '/estudio%' and coalesce(path, '') not like '/coroplast%'))[1] as utm_medium,
  (array_agg(utm_campaign  order by ts) filter (where event = 'page_view' and coalesce(path, '') not like '/estudio%' and coalesce(path, '') not like '/coroplast%'))[1] as utm_campaign,
  (array_agg(country       order by ts) filter (where event = 'page_view' and coalesce(path, '') not like '/estudio%' and coalesce(path, '') not like '/coroplast%'))[1] as country,
  count(*)                                            as eventos,
  bool_or(intencion is not null)                      as tuvo_cta,
  min(t_ms) filter (where intencion is not null)      as ms_primer_cta,
  (array_agg(intencion order by ts) filter (where intencion is not null))[1] as primer_cta
from (
  select *,
    case
      when event = 'cta_click' then props->>'cta_id'
      when coalesce(path, '') like '/estudio%' or coalesce(path, '') like '/coroplast%' then null
      when event = 'direct_whatsapp_click'  then 'wa-directo'
      when event = 'catalog_help_click'     then 'wa-catalogo-ayuda'
      when event = 'catalog_whatsapp_click' then 'wa-catalogo-lista'
    end as intencion
  from public.site_events
) e
group by sid
having bool_or(event = 'page_view' and coalesce(path, '') not like '/estudio%' and coalesce(path, '') not like '/coroplast%');

-- Qué botón se usa, en todas las páginas.
create or replace view public.v_cta_performance with (security_invoker = true) as
select
  case event
    when 'cta_click'              then props->>'cta_id'
    when 'direct_whatsapp_click'  then 'wa-directo'
    when 'catalog_help_click'     then 'wa-catalogo-ayuda'
    when 'catalog_whatsapp_click' then 'wa-catalogo-lista'
  end                                                  as cta_id,
  case when event = 'cta_click' then props->>'kind' else 'whatsapp' end as kind,
  count(*)                                             as clics,
  count(distinct sid)                                  as sesiones,
  round(100.0 * count(*) / sum(count(*)) over (), 1)   as pct_de_clics
from public.site_events
where event in ('cta_click', 'direct_whatsapp_click', 'catalog_help_click', 'catalog_whatsapp_click')
group by 1, 2
order by clics desc;

-- /coroplast/: suma su enlace de teléfono por WhatsApp, que no lleva data-cta.
create or replace view public.v_coroplast_sessions with (security_invoker = true) as
select
  sid,
  (min(ts) at time zone 'America/Mexico_City')::date  as dia,
  (array_agg(device        order by ts) filter (where event = 'page_view'))[1] as device,
  (array_agg(referrer_host order by ts) filter (where event = 'page_view'))[1] as referrer_host,
  (array_agg(utm_source    order by ts) filter (where event = 'page_view'))[1] as utm_source,
  (array_agg(utm_medium    order by ts) filter (where event = 'page_view'))[1] as utm_medium,
  coalesce(array_agg(distinct props->>'section')
           filter (where event = 'section_view' and props->>'section' like 'coroplast-%'), '{}') as giros_vistos,
  bool_or(intencion is not null)                      as tuvo_cta,
  min(t_ms) filter (where intencion is not null)      as ms_primer_cta,
  (array_agg(intencion order by ts) filter (where intencion is not null))[1] as primer_cta
from (
  select *,
    case
      when event = 'cta_click' and props->>'cta_id' like 'coroplast-%' then props->>'cta_id'
      when event = 'direct_whatsapp_click' and coalesce(path, '') like '/coroplast%' then 'wa-directo'
    end as intencion
  from public.site_events
) e
group by sid
having bool_or(event = 'page_view' and coalesce(path, '') like '/coroplast%');
