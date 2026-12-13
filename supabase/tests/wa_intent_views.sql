-- Ejecutar tras migrar; la transacción se deshace y no altera las cifras reales.
-- Todo clic que abre WhatsApp cuenta como intención, tenga o no data-cta.
begin;
create temp table antes on commit drop as
  select coalesce(sum(clics), 0) as directos from public.v_cta_performance where cta_id = 'wa-directo';
insert into public.site_events (sid, event, path, t_ms, props)
values
  ('waintent0001', 'page_view', '/', 0, '{}'),
  ('waintent0001', 'direct_whatsapp_click', '/', 500, '{}'),
  ('waintent0002', 'page_view', '/catalogos/navidad-2026/', 0, '{}'),
  ('waintent0002', 'catalog_help_click', '/catalogos/navidad-2026/', 600, '{}'),
  ('waintent0003', 'page_view', '/catalogos/agendas-2027/', 0, '{}'),
  ('waintent0003', 'catalog_whatsapp_click', '/catalogos/agendas-2027/', 700, '{}'),
  ('waintent0004', 'page_view', '/', 0, '{}'),
  ('waintent0004', 'direct_whatsapp_click', '/estudio/', 800, '{}'),
  ('waintent0005', 'page_view', '/coroplast/', 0, '{}'),
  ('waintent0005', 'direct_whatsapp_click', '/coroplast/', 900, '{}'),
  ('waintent0006', 'page_view', '/', 0, '{}'),
  ('waintent0006', 'cta_click', '/', 950, '{"cta_id":"hero","kind":"whatsapp"}');
do $$ begin
  if (select count(*) from public.v_sessions v
      join (values ('waintent0001', 'wa-directo', 500), ('waintent0002', 'wa-catalogo-ayuda', 600),
                   ('waintent0003', 'wa-catalogo-lista', 700), ('waintent0006', 'hero', 950)) e(sid, cta, ms)
        on e.sid = v.sid and v.tuvo_cta and v.primer_cta = e.cta and v.ms_primer_cta = e.ms) <> 4 then
    raise exception 'un clic a WhatsApp no contó como intención del sitio';
  end if;
  if not exists (select 1 from public.v_sessions where sid = 'waintent0004' and not tuvo_cta) then
    raise exception 'un clic dentro de /estudio/ contó como intención del sitio';
  end if;
  if not exists (select 1 from public.v_coroplast_sessions where sid = 'waintent0005' and tuvo_cta and primer_cta = 'wa-directo') then
    raise exception 'el clic directo de /coroplast/ no contó';
  end if;
  if (select coalesce(sum(clics), 0) from public.v_cta_performance where cta_id = 'wa-directo')
     - (select directos from antes) <> 3 then
    raise exception 'v_cta_performance no lista los clics directos';
  end if;
end $$;
rollback;
