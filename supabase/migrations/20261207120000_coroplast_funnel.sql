-- Analítica de /coroplast/ (página SEO por giro de negocio).
--
-- Sólo vistas: no toca datos ni la tabla site_events. Se revierte con DROP VIEW de las
-- tres vistas nuevas y restaurando v_sessions desde 0012. Igual que en 0010–0012:
-- security_invoker = true (respetan el RLS de site_events) y los privilegios se cierran a
-- mano porque una vista nueva hereda los default privileges.
--
-- ── v_sessions: /coroplast/ NO es una visita a la landing ───────────────────
-- Misma razón que /estudio/ (0012): sus sesiones entrarían en el denominador de
-- v_intent_daily, v_source_intent, v_form_funnel y v_cta_exposure, y la tasa de intención de
-- la landing se diluiría. /coroplast/ se mide en sus propias vistas, abajo.
-- Mismas columnas y en el mismo orden que 0012: CREATE OR REPLACE VIEW no admite otra cosa.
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
  bool_or(event = 'cta_click')                        as tuvo_cta,
  min(t_ms) filter (where event = 'cta_click')        as ms_primer_cta,
  (array_agg(props->>'cta_id' order by ts) filter (where event = 'cta_click'))[1] as primer_cta
from public.site_events
group by sid
having bool_or(event = 'page_view' and coalesce(path, '') not like '/estudio%' and coalesce(path, '') not like '/coroplast%');

-- ── Una fila por sesión que abrió /coroplast/ ───────────────────────────────
-- `giros_vistos`: secciones coroplast-* que estuvieron a la vista (section_view: una vez
-- por sesión, tras 800 ms con ≥ 160 px). `giro_clic`: giro del primer CTA de giro pulsado.
-- Un clic en wa.me es INTENCIÓN de cotizar, no un mensaje enviado.
create view public.v_coroplast_sessions with (security_invoker = true) as
select
  sid,
  (min(ts) at time zone 'America/Mexico_City')::date  as dia,
  (array_agg(device        order by ts) filter (where event = 'page_view'))[1] as device,
  (array_agg(referrer_host order by ts) filter (where event = 'page_view'))[1] as referrer_host,
  (array_agg(utm_source    order by ts) filter (where event = 'page_view'))[1] as utm_source,
  (array_agg(utm_medium    order by ts) filter (where event = 'page_view'))[1] as utm_medium,
  coalesce(array_agg(distinct props->>'section')
           filter (where event = 'section_view' and props->>'section' like 'coroplast-%'), '{}') as giros_vistos,
  bool_or(event = 'cta_click' and props->>'cta_id' like 'coroplast-%')             as tuvo_cta,
  min(t_ms) filter (where event = 'cta_click' and props->>'cta_id' like 'coroplast-%') as ms_primer_cta,
  (array_agg(props->>'cta_id' order by ts)
     filter (where event = 'cta_click' and props->>'cta_id' like 'coroplast-%'))[1] as primer_cta
from public.site_events
group by sid
having bool_or(event = 'page_view' and coalesce(path, '') like '/coroplast%');

-- Visitas → vieron algún giro → clic para cotizar, por día y dispositivo.
create view public.v_coroplast_funnel with (security_invoker = true) as
select
  dia,
  device,
  count(*)                                              as sesiones,
  count(*) filter (where cardinality(giros_vistos) > 0) as vieron_algun_giro,
  count(*) filter (where tuvo_cta)                      as con_clic_cotizar,
  round(100.0 * count(*) filter (where tuvo_cta) / nullif(count(*), 0), 1) as pct_clic_sobre_sesiones
from public.v_coroplast_sessions
group by dia, device
order by dia desc, device;

-- Rendimiento por CTA sobre la gente que PUDO verlo. `mapa` DEBE contener los CTA que
-- empiezan por "coroplast-" en CTA_IDS (api/_lib/events.js) y sus secciones deben estar en
-- SECTIONS: tests/unit/events.test.js lo cruza. Sin sección (null) = siempre a la vista.
create view public.v_coroplast_cta_exposure with (security_invoker = true) as
with mapa(cta_id, seccion) as (values
  ('coroplast-hero',        null),
  ('coroplast-cafeterias',  'coroplast-cafeterias'),
  ('coroplast-heladerias',  'coroplast-heladerias'),
  ('coroplast-bebidas',     'coroplast-bebidas'),
  ('coroplast-comida',      'coroplast-comida'),
  ('coroplast-faq',         'coroplast-faq'),
  ('coroplast-final',       'coroplast-final')
),
por_sesion as (
  select
    s.sid,
    s.giros_vistos as secciones,
    coalesce(array_agg(distinct e.props->>'cta_id') filter (where e.event = 'cta_click'), '{}') as ctas
  from public.v_coroplast_sessions s
  join public.site_events e on e.sid = s.sid
  group by s.sid, s.giros_vistos
),
base as (
  select
    m.cta_id,
    m.seccion,
    -- Quien hizo clic estuvo expuesto aunque su section_view no llegara a registrarse.
    (m.seccion is null or m.seccion = any(p.secciones) or m.cta_id = any(p.ctas)) as expuesta,
    (m.cta_id = any(p.ctas)) as hizo_clic
  from mapa m
  cross join por_sesion p
)
select
  cta_id,
  seccion,
  count(*) filter (where expuesta)                as sesiones_expuestas,
  count(*) filter (where expuesta and hizo_clic)  as sesiones_con_clic,
  round(100.0 * count(*) filter (where expuesta and hizo_clic)
        / nullif(count(*) filter (where expuesta), 0), 1) as pct_clic_sobre_expuestas
from base
group by cta_id, seccion
order by pct_clic_sobre_expuestas desc nulls last;

revoke all on public.v_coroplast_sessions, public.v_coroplast_funnel, public.v_coroplast_cta_exposure from anon, authenticated;
grant select on public.v_coroplast_sessions, public.v_coroplast_funnel, public.v_coroplast_cta_exposure to authenticated;
