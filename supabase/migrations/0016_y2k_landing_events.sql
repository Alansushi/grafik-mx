-- La nueva landing conserva el embudo de formularios y ajusta los CTA visibles.
create or replace view public.v_cta_exposure with (security_invoker = true) as
with mapa(cta_id, seccion, solo_desktop) as (values
  ('nav',              null,        true),
  ('hero',             null,        false),
  ('floating',         null,        false),
  ('trabajos-bottom',  'trabajos',  false),
  ('lightbox',         'trabajos',  false),
  ('contacto-card',    'contacto',  false),
  ('contacto-tel',     'contacto',  false),
  ('contacto-form',    'contacto',  false),
  ('footer-tel',       'footer',    false)
),
por_sesion as (
  select
    s.sid,
    s.device,
    coalesce(array_agg(distinct e.props->>'section') filter (where e.event = 'section_view'), '{}') as secciones,
    coalesce(array_agg(distinct e.props->>'cta_id')  filter (where e.event = 'cta_click'),    '{}') as ctas
  from public.v_sessions s
  join public.site_events e on e.sid = s.sid
  group by s.sid, s.device
),
base as (
  select
    m.cta_id,
    m.seccion,
    -- Quien hizo clic estuvo expuesto aunque su section_view no llegara a
    -- registrarse (pasó < 800 ms): sin esto la tasa podría superar el 100 %.
    ((not m.solo_desktop or p.device = 'desktop')
      and (m.seccion is null or m.seccion = any(p.secciones) or m.cta_id = any(p.ctas))) as expuesta,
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
