-- Consultas de analítica del sitio. Se corren en el SQL editor de Supabase
-- (proyecto grafik-estudio) o pidiéndoselas a Claude. Todas leen las vistas de
-- supabase/migrations/0010_site_events.sql; fechas en hora de CDMX.
--
-- Recordatorio de lo que SÍ y NO mide: un clic en un botón de WhatsApp es
-- INTENCIÓN de cotizar, no un mensaje enviado (eso ocurre dentro de WhatsApp).
-- Y "sesión" es una pestaña, no una persona: sin cookies no hay visitantes únicos.

-- 1. LA métrica: % de sesiones que terminan en un clic para cotizar, por día.
select * from v_intent_daily limit 30;

-- 2. ¿Qué botón se usa? (clics, sesiones distintas, peso sobre el total)
select * from v_cta_performance;

-- 3. ¿De dónde vienen las sesiones que cotizan? (UTM; si no, referrer; si no, directo)
select * from v_source_intent limit 20;

-- 4. Móvil vs escritorio.
select device,
       count(*)                                   as sesiones,
       count(*) filter (where tuvo_cta)           as con_cta,
       round(100.0 * count(*) filter (where tuvo_cta) / count(*), 1) as pct_intencion
from v_sessions
group by device
order by sesiones desc;

-- 5. ¿Qué botón fue el PRIMERO en cada sesión que cotizó?
select primer_cta, count(*) as sesiones
from v_sessions
where tuvo_cta
group by primer_cta
order by sesiones desc;

-- 6. Categoría de trabajo que la gente cotiza después de verla en el lightbox.
select props->>'work_cat' as categoria, count(*) as clics
from site_events
where event = 'cta_click' and props->>'cta_id' = 'lightbox'
group by 1
order by clics desc;

-- 7. Servicio elegido en el formulario al enviarlo.
select coalesce(props->>'servicio', '(sin elegir)') as servicio, count(*) as envios
from site_events
where event = 'cta_click' and props->>'cta_id' = 'contacto-form'
group by 1
order by envios desc;

-- 8. Salud del pipeline: eventos por día y tipo. Si un día sale en cero con
--    tráfico en Vercel Analytics, algo está fallando (adblock, /api/track caído).
select (ts at time zone 'America/Mexico_City')::date as dia, event, count(*) as n
from site_events
group by 1, 2
order by 1 desc, 3 desc
limit 30;

-- ═══════════════════════════════════════════════════════════════════════════
-- Fase 2 — interacciones secundarias (migración 0011)
-- ═══════════════════════════════════════════════════════════════════════════

-- 9. ¿Hasta dónde llega la gente? % de sesiones que vio cada sección.
--    Una sección cuenta tras 800 ms con >= 160 px a la vista (o la mitad, si es más chica).
select * from v_section_reach;

-- 10. Embudo del formulario, en porcentajes sobre las sesiones de cada día/dispositivo.
--     No es un embudo anidado: `empezaron` puede superar a `vieron_contacto`.
select dia, device, sesiones,
       round(100.0 * vieron_contacto    / sesiones, 1) as pct_vio_contacto,
       round(100.0 * empezaron          / sesiones, 1) as pct_empezo_form,
       round(100.0 * eligieron_servicio / sesiones, 1) as pct_eligio_servicio,
       round(100.0 * enviaron           / sesiones, 1) as pct_envio
from v_form_funnel
order by dia desc, device;

-- 11. Rendimiento de cada CTA sobre la gente que PUDO verlo (no sobre todas las sesiones).
--     El de la barra sólo se mide en escritorio: en móvil está oculto.
select * from v_cta_exposure;

-- 12. Preguntas frecuentes más abiertas.
select props->>'q' as pregunta, count(distinct sid) as sesiones
from site_events
where event = 'faq_open'
group by 1
order by sesiones desc;

-- 13. ¿Qué dudas se abren en las sesiones que cotizan y en las que no?
--     Ojo: no se exige que la pregunta fuera ANTES del clic, sólo la misma sesión.
select e.props->>'q' as pregunta,
       count(distinct e.sid) filter (where s.tuvo_cta)     as en_sesiones_que_cotizaron,
       count(distinct e.sid) filter (where not s.tuvo_cta) as en_sesiones_que_no
from site_events e
join v_sessions s on s.sid = e.sid
where e.event = 'faq_open'
group by 1
order by en_sesiones_que_cotizaron desc;

-- 14. Trabajos que más se abren y a qué categoría pertenecen.
select props->>'slug' as trabajo, props->>'cat' as categoria, count(*) as aperturas, count(distinct sid) as sesiones
from site_events
where event = 'work_open'
group by 1, 2
order by aperturas desc;

-- 15. Servicios que la gente SELECCIONA en el formulario (los "deseleccionar" no cuentan).
select props->>'servicio' as servicio, count(*) as selecciones
from site_events
where event = 'service_chip' and (props->>'selected')::boolean
group by 1
order by selecciones desc;

-- 16. Uso de la navegación: barra vs botones de la página, y a dónde van.
select props->>'from' as desde, props->>'target' as destino, count(*) as clics
from site_events
where event = 'nav_click'
group by 1, 2
order by clics desc;

-- ═══════════════════════════════════════════════════════════════════════════
-- Fase 3 — embudo de /estudio/ (migración 0012)
-- ═══════════════════════════════════════════════════════════════════════════
-- Las vistas del SITIO (v_intent_daily, v_sessions...) excluyen las sesiones del
-- estudio; éstas son las del configurador. El "abrió el configurador" es el
-- page_view exacto de /estudio/; /estudio/pedido/ no es una entrada. "Vio precio"
-- exige studio_price_view al hacerse visible el precio base de frazada.
-- Los porcentajes son sobre `sesiones`.

-- 17. Embudo del configurador, en porcentajes, por día y dispositivo.
select dia, device, sesiones,
       round(100.0 * listos          / sesiones, 1) as pct_listo,
       round(100.0 * subieron_logo   / sesiones, 1) as pct_subio_logo,
       round(100.0 * colocaron_logo  / sesiones, 1) as pct_coloco,
       round(100.0 * pusieron_tallas / sesiones, 1) as pct_tallas,
       round(100.0 * vieron_precio   / sesiones, 1) as pct_vio_precio,
       round(100.0 * enviaron        / sesiones, 1) as pct_envio,
       mediana_ms_hasta_listo, mediana_ms_hasta_envio
from v_studio_funnel
order by dia desc, device;

-- 18. ¿Dónde se atora la gente? Errores, avisos, archivos rechazados y respaldos a WhatsApp.
--     Ojo con `archivo_rechazado`: la extensión dice QUÉ formato intentan subir (¿PDF, AI, CDR?).
select * from v_studio_problems;

-- Solicitudes que pueden unirse a la sesión de navegación del mismo canal.
-- Los registros históricos sin analytics_sid permanecen sin asociación.
select i.channel, i.status, count(*) as solicitudes,
       count(*) filter (where i.analytics_sid is not null) as con_sesion,
       count(*) filter (where i.analytics_sid is not null and exists (
         select 1 from public.site_events e where e.sid = i.analytics_sid
       )) as con_eventos
from public.quote_intents i
group by i.channel, i.status
order by i.channel, i.status;

-- 19. Cuadre con los pedidos reales: cada envío medido y su fila en `orders`.
--     Un `estado_pedido` nulo = evento sin pedido (raro: el evento sale DESPUÉS de crear el pedido).
select * from v_studio_orders;

-- 20. El cuadre inverso: pedidos del estudio que NO tienen evento. Esperables los anteriores a la
--     analítica y los de quien bloquea scripts; muchos recientes = se están perdiendo eventos.
select o.short_code, o.status, o.created_at
from public.orders o
where not exists (
  select 1 from public.site_events e
  where e.event = 'studio_submit' and e.props->>'short_code' = o.short_code
)
order by o.created_at desc;

-- 21. Tiempo hasta poder usar el configurador (mediana y p90), por dispositivo.
--     Sube cuando React/Konva/el catálogo tardan: es la experiencia real del primer minuto.
select device,
       count(*) filter (where listo) as sesiones_listas,
       (percentile_cont(0.5) within group (order by ms_hasta_listo))::int as mediana_ms,
       (percentile_cont(0.9) within group (order by ms_hasta_listo))::int as p90_ms
from v_studio_sessions
group by device;

-- A2. Cohorte comparable con la línea base de noviembre: sesiones reales que
-- vieron el acceso. Cada paso es DISTINCT sid y muestra numerador/denominador.
-- El inicio cuenta el primer dato escrito, aunque sea incompleto. Completar
-- significa pedido creado (studio_submit), nunca sólo abrir WhatsApp.
-- Para el corte posterior, cambiar desde por la hora UTC del despliegue y
-- hasta por NULL. Los valores actuales reproducen el periodo de noviembre.
with params as (
  select timestamptz '2026-11-01 06:00:00+00' as desde,
         timestamptz '2026-12-01 06:00:00+00' as hasta
), access_sessions as (
  select distinct e.sid from public.site_events e cross join params p
  where e.event = 'studio_access' and e.props->>'step' = 'view'
    and e.ts >= p.desde and (p.hasta is null or e.ts < p.hasta)
), counts as (
  select count(*) as vieron,
    count(*) filter (where exists (select 1 from public.site_events e
      where e.sid=a.sid and e.event='studio_access' and e.props->>'step'='started')) as iniciaron,
    count(*) filter (where exists (select 1 from public.site_events e
      where e.sid=a.sid and e.event='studio_access' and e.props->>'step'='saved')) as guardaron,
    count(*) filter (where exists (select 1 from public.site_events e
      where e.sid=a.sid and e.event='studio_ready')) as listos,
    count(*) filter (where exists (select 1 from public.site_events e
      where e.sid=a.sid and e.event='studio_lowres')) as avisos_resolucion,
    count(*) filter (where exists (select 1 from public.site_events e
      where e.sid=a.sid and e.event='studio_submit')) as pedidos
  from access_sessions a
)
select p.desde, p.hasta, vieron as denominador, iniciaron, guardaron, listos, avisos_resolucion, pedidos,
  round(100.0 * iniciaron / nullif(vieron, 0), 1) as pct_iniciaron,
  iniciaron >= ceil(vieron * 0.25) as meta_inicio,
  pedidos >= 1 as meta_pedido
from counts cross join params p;

-- A6. Embudo de Catálogos de punta a punta, comparable con la línea base del
-- lanzamiento (22-nov al 1-dic de 2026). La cohorte son las sesiones reales
-- que vieron la promoción; cada paso es DISTINCT sid y se muestra con su
-- denominador. Los pasos de ventas usan la oportunidad de la solicitud guardada
-- (quote_intents.analytics_sid) y sus cambios de etapa en sales_activity, así
-- que sólo avanzan cuando alguien mueve la etapa en admin.grafik.mx (A1).
-- «Cotizada en 48 h» compara la primera etapa «cotizada» contra completed_at.
-- Un clic en WhatsApp no cuenta como solicitud ni como conversación.
-- Excluye sesiones de QA (utm_source qa/codex_qa, utm_campaign qa_*) y los IDs
-- de solicitudes de prueba listados en ids_prueba. Para el corte posterior,
-- cambiar desde por la hora UTC del despliegue y hasta por NULL.
with params as (
  select timestamptz '2026-11-22 06:00:00+00' as desde,
         timestamptz '2026-12-01 06:00:00+00' as hasta,
         array[]::uuid[] as ids_prueba -- agregar aquí los IDs de futuras pruebas
), reales as (
  select distinct e.sid from public.site_events e cross join params p
  where e.ts >= p.desde and (p.hasta is null or e.ts < p.hasta)
    and not exists (select 1 from public.site_events t where t.sid = e.sid
      and (t.utm_source ~* '^(codex_)?qa$' or t.utm_campaign ~* '^qa[_-]'))
), expuestas as (
  select distinct e.sid from public.site_events e
  join reales r using (sid) cross join params p
  where e.event = 'catalog_promo_exposure'
    and e.ts >= p.desde and (p.hasta is null or e.ts < p.hasta)
), solicitudes as (
  select i.id, i.analytics_sid as sid, i.completed_at,
         o.stage, o.amount_collected,
         (select min(a.created_at) from public.sales_activity a
           where a.opportunity_id = o.id and a.new_stage = 'cotizada') as cotizada_en
  from public.quote_intents i cross join params p
  left join public.sales_opportunities o on o.quote_intent_id = i.id
  where i.channel = 'catalogos' and i.status = 'completed'
    and not (i.id = any(p.ids_prueba))
), pasos as (
  select
    count(*) as expuestas,
    count(*) filter (where exists (select 1 from public.site_events s
      where s.sid = x.sid and s.event = 'catalog_promo_click')) as clic,
    count(*) filter (where exists (select 1 from public.site_events s
      where s.sid = x.sid and s.event = 'catalog_open')) as abrieron,
    count(*) filter (where exists (select 1 from public.site_events s
      where s.sid = x.sid and s.event = 'catalog_item' and s.props->>'action' = 'add')) as seleccionaron,
    count(*) filter (where exists (select 1 from solicitudes q where q.sid = x.sid)) as solicitud,
    count(*) filter (where exists (select 1 from solicitudes q
      where q.sid = x.sid and q.stage in ('contactada','cotizada','ganada'))) as contactadas,
    count(*) filter (where exists (select 1 from solicitudes q
      where q.sid = x.sid and q.stage in ('cotizada','ganada'))) as cotizadas,
    count(*) filter (where exists (select 1 from solicitudes q
      where q.sid = x.sid and q.cotizada_en <= q.completed_at + interval '48 hours')) as cotizadas_48h,
    count(*) filter (where exists (select 1 from solicitudes q
      where q.sid = x.sid and q.stage = 'ganada')) as ganadas,
    coalesce(sum((select sum(q.amount_collected) from solicitudes q
      where q.sid = x.sid and q.stage = 'ganada')), 0) as importe_cobrado
  from expuestas x
), directas as (
  select count(distinct e.sid) as abrieron_sin_promocion
  from public.site_events e join reales r using (sid) cross join params p
  where e.event = 'catalog_open' and e.ts >= p.desde and (p.hasta is null or e.ts < p.hasta)
    and e.sid not in (select sid from expuestas)
)
select p.desde, p.hasta, pasos.*, directas.abrieron_sin_promocion,
  round(100.0 * clic / nullif(expuestas, 0), 1) as pct_clic,
  round(100.0 * solicitud / nullif(expuestas, 0), 1) as pct_solicitud,
  solicitud >= 1 and cotizadas_48h >= solicitud as meta_cotizadas_48h
from pasos cross join directas cross join params p;

-- A4. Visitas desde ChatGPT (utm_source = chatgpt.com): tasa de clic de WhatsApp
-- por sesión y por «visita aproximada», por mes y dispositivo (más el total).
-- Una sesión es una pestaña: quien abre varios enlaces desde ChatGPT genera
-- varias sesiones. La visita aproximada agrupa sesiones del mismo dispositivo
-- y ancho de pantalla (vw) separadas por menos de 30 minutos; es una
-- aproximación (el ancho no identifica a una persona), úsala sólo como
-- contraste de la tasa por sesión. Siempre reportar conteos junto al
-- porcentaje: con menos de 30 sesiones por mes un solo caso mueve varios puntos.
-- Excluye QA (utm_source qa/codex_qa, utm_campaign qa_*). Para el corte
-- posterior, cambiar desde por la hora UTC del despliegue y hasta por NULL.
with params as (
  select timestamptz '2026-10-01 06:00:00+00' as desde,
         timestamptz '2026-12-01 06:00:00+00' as hasta
), sesiones as (
  select e.sid, min(e.ts) as t0, max(e.device) as device, max(e.vw) as vw,
         bool_or(e.event = 'cta_click' and e.props->>'kind' = 'whatsapp') as clic
  from public.site_events e cross join params p
  where e.ts >= p.desde and (p.hasta is null or e.ts < p.hasta)
  group by e.sid
  having bool_or(e.utm_source = 'chatgpt.com')
     and not coalesce(bool_or(e.utm_source ~* '^(codex_)?qa$' or e.utm_campaign ~* '^qa[_-]'), false)
), con_anterior as (
  select *, lag(t0) over (partition by device, vw order by t0) as anterior from sesiones
), marcadas as (
  select *, case when anterior is null or t0 - anterior > interval '30 minutes' then 1 else 0 end as nueva
  from con_anterior
), islas as (
  select *, sum(nueva) over (partition by device, vw order by t0) as isla from marcadas
), visitas as (
  select device, min(t0) as t0, count(*) as sesiones,
         count(*) filter (where clic) as sesiones_con_clic, bool_or(clic) as clic
  from islas group by device, vw, isla
), por_mes as (
  select to_char(date_trunc('month', t0 at time zone 'America/Mexico_City'), 'YYYY-MM') as mes,
         device, sesiones, sesiones_con_clic, clic
  from visitas
)
select mes, coalesce(device, 'todos') as dispositivo,
       sum(sesiones) as sesiones,
       sum(sesiones_con_clic) as sesiones_con_clic,
       count(*) as visitas_aproximadas,
       count(*) filter (where clic) as visitas_con_clic
from por_mes
group by grouping sets ((mes, device), (mes))
order by mes, dispositivo;

-- Fase 4: trayecto servicio -> Contacto/Estudio y solicitudes reales.
-- Ejecutar para los siete días completos previos al martes del corte.
-- Las vistas de Supabase son la fuente de sesiones; copiar las cifras de
-- visitantes/vistas de Vercel por separado y marcar «sin dato» si faltan.
select (e.ts at time zone 'America/Mexico_City')::date as dia,
       e.props->>'servicio' as servicio,
       count(distinct e.sid) as sesiones_contacto
from public.site_events e
where e.event = 'service_contact'
group by 1, 2 order by 1 desc, 3 desc;

select s.dia, s.device,
       coalesce(nullif(s.utm_source, ''), s.referrer_host, '(directo)') as fuente,
       count(*) as sesiones,
       count(*) filter (where exists (
         select 1 from public.site_events e where e.sid = s.sid and e.event = 'studio_open'
       )) as abrieron_estudio,
       count(*) filter (where exists (
         select 1 from public.site_events e where e.sid = s.sid and e.event = 'form_step'
           and e.props->>'step' = 'submit_attempt'
       )) as intentaron_enviar
from public.v_sessions s
group by 1, 2, 3 order by 1 desc, 4 desc;

select * from public.v_quote_funnel order by dia desc, intentos desc;

-- 22. Quien llegó al precio y NO envió, por dispositivo: el hueco más caro del embudo.
select device,
       count(*) filter (where vio_precio and not envio) as vieron_precio_y_no_enviaron,
       count(*) filter (where envio)                    as enviaron
from v_studio_sessions
group by device;

-- 23. Seguimiento de correos por cohorte de envío (día CDMX y tipo).
-- Cambiar fechas, IDs de prueba y tracking_habilitado antes de ejecutar.
-- La cohorte usa quote_email_log.created_at: los eventos posteriores se
-- atribuyen al día del envío, no al día en que llegó el webhook.
-- "Aceptados" exige provider_id: Resend devolvió un ID y quedó registrado.
-- Entrega, rebote y clic cuentan un correo una sola vez aunque haya varios
-- eventos. El regreso es sólo del recordatorio y returned_at no prueba envío
-- de WhatsApp. Cada porcentaje divide entre aceptados de la misma cohorte.
-- Si no se ha comprobado el tracking del dominio, dejar false: clics y su
-- tasa salen NULL (= no disponible), no cero. La entrega puede llegar tarde.
with parametros as (
  select '2026-10-01'::date as desde,
         '2026-11-01'::date as hasta_exclusiva,
         false::boolean as tracking_habilitado,
         array[
           'ed05ebe7-4298-4d1b-872c-2171f49587a7', -- confirmación 2026-10-30
           'd9cac76e-1faa-4a6b-b4d5-793b5182dd3c'  -- recordatorio pendiente 2026-10-31
         ]::uuid[] as ids_prueba -- agregar aquí los IDs de futuras pruebas
), correos as (
  select l.id, l.kind, l.provider_id,
         (l.created_at at time zone 'America/Mexico_City')::date as dia,
         (i.returned_at is not null and l.kind = 'reminder') as regreso,
         exists (select 1 from public.quote_email_events e
                 where e.provider_id = l.provider_id and e.event = 'delivered') as entregado,
         exists (select 1 from public.quote_email_events e
                 where e.provider_id = l.provider_id and e.event = 'bounced') as rebotado,
         exists (select 1 from public.quote_email_events e
                 where e.provider_id = l.provider_id and e.event = 'clicked') as clic
  from public.quote_email_log l
  join public.quote_intents i on i.id = l.intent_id
  cross join parametros p
  where l.created_at >= (p.desde::timestamp at time zone 'America/Mexico_City')
    and l.created_at < (p.hasta_exclusiva::timestamp at time zone 'America/Mexico_City')
    and not (l.intent_id = any(p.ids_prueba))
), agregado as (
  select dia, kind,
         count(*) filter (where provider_id is not null) as aceptados,
         count(*) filter (where provider_id is not null and entregado) as entregados,
         count(*) filter (where provider_id is not null and rebotado) as rebotes,
         count(*) filter (where provider_id is not null and clic) as clics,
         count(*) filter (where provider_id is not null and regreso) as regresos
  from correos group by dia, kind
)
select a.dia, a.kind, a.aceptados, a.entregados, a.rebotes,
       case when p.tracking_habilitado then a.clics end as clics,
       case when a.kind = 'reminder' then a.regresos end as regresos,
       round(100.0 * a.entregados / nullif(a.aceptados, 0), 1) as pct_entrega,
       round(100.0 * a.rebotes / nullif(a.aceptados, 0), 1) as pct_rebote,
       case when p.tracking_habilitado
            then round(100.0 * a.clics / nullif(a.aceptados, 0), 1) end as pct_clic,
       case when a.kind = 'reminder'
            then round(100.0 * a.regresos / nullif(a.aceptados, 0), 1) end as pct_regreso
from agregado a cross join parametros p
order by a.dia desc, a.kind;

-- ── /coroplast/ (requiere la migración 20261207120000) ───────────────────────
-- Embudo diario: visitas → vieron algún giro → clic para cotizar.
select * from public.v_coroplast_funnel limit 30;
-- Rendimiento por CTA/giro sobre quien pudo verlo.
select * from public.v_coroplast_cta_exposure;
-- De dónde llegan (incluye tráfico de buscadores/IA).
select coalesce(referrer_host, '(directo)') as fuente, count(*) as sesiones, count(*) filter (where tuvo_cta) as con_clic
from public.v_coroplast_sessions group by 1 order by 2 desc;
