-- /coroplast/: botón flotante de WhatsApp (CTA `coroplast-flotante`, siempre a la vista).
-- Sólo redefine la vista v_coroplast_cta_exposure (mismas columnas) añadiendo el CTA al `mapa`.
-- Se revierte volviendo a la definición de 20261207120000.

-- Rendimiento por CTA sobre la gente que PUDO verlo. `mapa` DEBE contener los CTA que
-- empiezan por "coroplast-" en CTA_IDS (api/_lib/events.js) y sus secciones deben estar en
-- SECTIONS: tests/unit/events.test.js lo cruza. Sin sección (null) = siempre a la vista.
create or replace view public.v_coroplast_cta_exposure with (security_invoker = true) as
with mapa(cta_id, seccion) as (values
  ('coroplast-hero',        null),
  ('coroplast-cafeterias',  'coroplast-cafeterias'),
  ('coroplast-heladerias',  'coroplast-heladerias'),
  ('coroplast-bebidas',     'coroplast-bebidas'),
  ('coroplast-comida',      'coroplast-comida'),
  ('coroplast-faq',         'coroplast-faq'),
  ('coroplast-final',       'coroplast-final'),
  ('coroplast-flotante',    null)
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

revoke all on public.v_coroplast_cta_exposure from anon, authenticated;
grant select on public.v_coroplast_cta_exposure to authenticated;
