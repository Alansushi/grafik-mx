# Activación del seguimiento de cotizaciones

La captura quedó activa el 28 de octubre de 2026 mediante el despliegue Git de Production `dpl_Cc7VpBuPPzvqZxhvyUBeN2vVP6fd`. Se verificó que `GET https://www.grafik.mx/api/quote-intent` devuelve `enabled: true`. El responsable configurado es **Orkestalo S.A.S. de C.V.**, que recibe y atiende las solicitudes dirigidas a GRAFIK; domicilio: **Norte 13 núm. 282, colonia Moctezuma 2.ª Sección, alcaldía Venustiano Carranza, C.P. 15530, Ciudad de México**; correo de privacidad/ARCO: **info@orkestalo.com**. Estos valores están guardados en Vercel Production.

1. El aviso integral, el texto junto al formulario y la pantalla de acceso al Estudio explican que Enviar abre WhatsApp con el mensaje preparado, que la persona debe enviarlo desde esa aplicación y que Orkestalo atiende las solicitudes. El sistema sólo puede registrar el intento y los datos guardados; no puede comprobar que el mensaje de WhatsApp efectivamente se envió.
2. La migración `supabase/migrations/20261027193344_quote_intents.sql` está aplicada en producción. Se verificó RLS activo en las tres tablas, sin `SELECT` para `anon`; las políticas de lectura de `authenticated` exigen `is_admin()`. `v_quote_funnel` usa `security_invoker=true`.
3. `RESEND_API_KEY` y `EMAIL_FROM=GRAFIK <info@orkestalo.com>` están configurados en Vercel Production. El nombre visible del remitente y el contenido de los correos de cotización usan GRAFIK; Orkestalo sólo aparece en la dirección de envío. Resend reporta `orkestalo.com` como Verified y los tres registros (DKIM, `rsend`, `send`) como Verified. No se modificaron los registros MX, SPF ni DKIM actuales de Private Email.
4. El endpoint `https://www.grafik.mx/api/resend-webhook` quedó registrado y Enabled en Resend con `email.delivered`, `email.bounced`, `email.clicked` y `contact.updated`. Su secreto de firma quedó guardado como Secret de Production `RESEND_WEBHOOK_SECRET` en Vercel.
5. `QUOTE_CRON_SECRET` está guardado como Secret de Production en Vercel y, junto con `grafik_quote_cron_url`, en Supabase Vault. `pg_cron` y `pg_net` están instalados. El job `grafik-quote-reminders` quedó programado cada 15 minutos en Supabase Cron.
6. `QUOTE_CAPTURE_ENABLED=1` está configurado y la ruta devuelve `enabled: true` en Production. La función usa identificadores de envío y una fila única por tipo; Resend retiene la idempotencia 24 h, así que la app no reintenta resultados ambiguos después de 23 h. El sistema registra los eventos que llegan, pero WhatsApp no permite confirmar desde GRAFIK que la persona envió el mensaje.
7. Crear el segmento/lista de campañas en Resend exclusivamente con la consulta de `campaign-seasonal.md` y contrastar el total antes de enviar. El primer Broadcast requiere el catálogo de temporada revisado; el borrador actual no se envía.

Cuando se solicite llevar cambios a producción, seguir el flujo del proyecto: commit, push, PR a `main`, integración y despliegue automático de Vercel. No usar despliegue directo por CLI.

## Pruebas reales de correo, 30 de octubre de 2026

El [PR #26](https://github.com/Alansushi/grafik-mx/pull/26) se integró en `main` como `51b5387`. La integración Git de Vercel creó Production `dpl_FxdNWVhrWj3TPJ1aYoBU8PkU3d52`, estado `Ready`, con alias `www.grafik.mx` y `grafik.mx`. La ruta de captura respondió `enabled: true`. Antes del PR pasaron 21 archivos y 491 pruebas; se revisaron por HTTP las tres vistas previas de correo.

Se enviaron dos solicitudes de prueba con `info@orkestalo.com`, sin abrir WhatsApp:

| Tipo | ID de solicitud | Estado observado | ID de Resend | Evento de entrega | Resultado pendiente |
|---|---|---|---|---|---|
| Completada, Contacto | `ed05ebe7-4298-4d1b-872c-2171f49587a7` | `completed`; una fila `confirmation`, `delivered` | `01a18e57-c1c8-7c4f-b7be-90e4e61a57f5` | 1 `delivered`, 0 `bounced` | La persona responsable confirmó que recibió el correo en `info@orkestalo.com` el 30 de octubre. |
| Iniciada, Contacto | `d9cac76e-1faa-4a6b-b4d5-793b5182dd3c` | `started`; sin correo prematuro en la prueba inicial | Por verificar | Por verificar | La persona responsable confirmó que recibió el recordatorio de 24 h el 31 de octubre, con el encabezado «TU COTIZACIÓN TE ESPERA», el botón «Retomar mi cotización» y el enlace para dejar de recibir correos. |

Ambos IDs están excluidos del reporte agregado en `queries.sql`. Tras la confirmación de recepción del recordatorio, falta comprobar que haya una sola fila `reminder` con ID de Resend y un evento `delivered`, sin rebote. También falta abrir su enlace y contrastar `returned_at` antes y después de abrirlo dos veces: sólo debe pasar de `NULL` a una marca de tiempo. La visita no confirma una cotización completada ni un mensaje de WhatsApp enviado.

**Clics de Resend:** el webhook está habilitado para `email.clicked`, pero aún no se ha verificado la configuración de seguimiento del dominio. En el reporte, `tracking_habilitado=false` deja clics y tasa de clic como `NULL` hasta confirmar esa configuración. Si permanece deshabilitada, usar `returned_at` como medida de regreso para los recordatorios.

## Corte A2 del acceso al Estudio

La línea base de noviembre tiene **8 sesiones**. Tras publicar A2 y acumular sesiones reales, ejecutar la consulta «A2» de `docs/analytics/queries.sql` con el mismo criterio de sesión (`sid`), cambiando `desde` a la hora UTC del despliegue y `hasta` a `NULL`. Reportar cada resultado como **numerador/denominador**. La meta es que al menos **25 %** de quienes ven el acceso escriban un primer dato y que se cree **al menos un pedido** desde el Estudio. `studio_access` distingue visto, iniciado y guardado; `studio_ready`, `studio_lowres` y `studio_submit` miden por separado editor listo, aviso y pedido creado. Un clic en WhatsApp no cuenta como pedido ni como mensaje enviado.

## Corte A6 de Catálogos

La línea base del lanzamiento (22 de noviembre al 1 de diciembre de 2026, sin pruebas) es de **19 sesiones que vieron la promoción, 3 con clic, 1 solicitud y 0 cotizadas**. La consulta «A6» de `docs/analytics/queries.sql` reproduce esas cifras con los parámetros que trae y se reutiliza en cada corte cambiando `desde` por la hora UTC del corte anterior y `hasta` por `NULL`. Cada paso cuenta `DISTINCT sid` y se reporta como numerador/denominador: exposición, clic, apertura, selección, solicitud guardada, contactada, cotizada, cotizada en 48 h o menos, ganada e importe cobrado. También reporta cuántas sesiones abrieron un catálogo sin haber visto la promoción (entrada directa).

- Las etapas contactada, cotizada y ganada sólo avanzan cuando alguien mueve la oportunidad en `admin.grafik.mx`; el tiempo de cotización sale de `sales_activity`. Sin ese seguimiento el embudo se queda en «solicitud».
- La meta es que cada solicitud de catálogo tenga la primera etapa «cotizada» a 48 h o menos de `completed_at` (columna `meta_cotizadas_48h`). Con una sola solicitud real la cifra es sólo ilustrativa: reportar siempre el conteo.
- La consulta excluye sesiones con `utm_source` `qa` o `codex_qa` y `utm_campaign` que empieza con `qa_`; agregar a `ids_prueba` los IDs de solicitudes de prueba.
- El mensaje de WhatsApp de Catálogos lleva una referencia corta (los primeros 9 caracteres del folio, p. ej. `GQ-ABCDEF`). Para localizar la oportunidad en el panel, buscar por esa referencia; la unión del embudo se hace por `analytics_sid`, no por el texto del mensaje.
- Un clic en WhatsApp no cuenta como solicitud ni como conversación confirmada.
- La vista `v_catalog_funnel` (migración `20261203150000_catalog_funnel_quality.sql`, aplicada el 3 de diciembre de 2026) excluye sesiones de QA, agrega la ubicación `directo` para quien abre un catálogo sin ver la promoción y la columna `whatsapp_sessions`. Sus 15 primeras columnas no cambiaron. Con la exclusión de QA, las sesiones expuestas del histórico bajan respecto de la cifra con pruebas.

## Corte A4 de las visitas desde ChatGPT

La línea base (1 de octubre al 1 de diciembre de 2026, sin QA) es de **8 de 19 sesiones con clic de WhatsApp en octubre y 5 de 29 en noviembre**. La consulta «A4» de `docs/analytics/queries.sql` la reproduce por mes y dispositivo y agrega la versión por «visita aproximada» (sesiones del mismo dispositivo y ancho de pantalla separadas por menos de 30 minutos: octubre 7 de 16, noviembre 5 de 20). Para cortes posteriores, cambiar `desde` por la hora UTC del despliegue y `hasta` por `NULL`.

La meta es una tasa de clic de al menos **25 %**, o una explicación documentada de la diferencia. Explicación al corte del 2 de diciembre:

- La baja es **móvil**: 8 de 14 sesiones en octubre y 3 de 25 en noviembre; en escritorio 0 de 4 y 2 de 4. El tráfico móvil de ChatGPT casi se duplicó y los clics bajaron.
- Una sesión es una pestaña y quien abre varios enlaces desde ChatGPT genera varias, así que la tasa por sesión exagera la caída. Por visita aproximada, noviembre (5 de 20, 25 %) alcanza la meta; octubre fue 7 de 16 (44 %). El criterio es una aproximación, no identifica personas.
- Las visitas móviles son cortas (mediana de unos 7 segundos) y ChatGPT sólo envía `utm_source=chatgpt.com`, sin `utm_medium` ni referente.
- Con menos de 30 sesiones por mes un solo caso mueve varios puntos: reportar siempre el conteo junto al porcentaje.

## Corte A3 de las pruebas internas

La migración `20261203180000_is_test_flags.sql` (aplicada el 3 de diciembre de 2026) agrega `is_test` a `quote_intents`, `orders`, `sales_opportunities` y `site_events`. Una solicitud es de prueba si su correo es de `orkestalo.com`, `ejemplo.mx` o `example.com`, está en `public.test_contacts`, su nombre empieza con «Prueba» o «Test», o llegó con `utm_source` `qa`/`codex_qa`. Los pedidos y las oportunidades heredan la marca de su solicitud, pedido o cliente. Los eventos de las sesiones que guardaron una solicitud de prueba y los de campañas de QA también quedan marcados.

- **Línea base antes de marcar:** 0 filas marcadas y 7 de 9 recordatorios enviados a correos del equipo.
- **Estado al aplicar:** 9 de 12 solicitudes, 4 de 4 pedidos y 9 de 25 oportunidades marcadas. Los 7 recordatorios históricos a pruebas se conservan como registro.
- `public.test_contacts` guarda las direcciones personales del equipo y se llena a mano (`insert`); no vive en el repositorio. Después de agregar direcciones, ejecutar `select * from public.refresh_test_flags();` (sólo marca, nunca desmarca).
- Los recordatorios (`claim_quote_reminders`) y las alertas del equipo no se envían a filas de prueba. La confirmación sí, para poder probar el flujo.
- Las vistas `v_*` del panel no se modificaron. Los reportes y consultas deben filtrar con `not is_test` (en `site_events`, `quote_intents`, `orders` y `sales_opportunities`).

