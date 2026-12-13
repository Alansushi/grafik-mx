# CLAUDE.md

Sitio standalone de una sola página para servicios de **imprenta y publicidad en CDMX**. Sin build step, sin npm — React 18 + Babel desde CDN, CSS compartido en `styles.css`.

## Correr localmente

```bash
python3 -m http.server 8080
# → http://localhost:8080
```

## Arquitectura

Una sola página (`index.html`) con React 18 + Babel-standalone desde CDN (con hashes SRI). Todo el CSS en `styles.css`. Íconos en sprite SVG (`defs.svg`). Solo español — sin objeto TRANSLATIONS ni toggle de idioma.

**CONFIG** (top del babel script):
- `brand`, `tagline`, `whatsapp` (`525539014600`), `tel`, `waMsg`
- Cualquier cambio de número o marca empieza aquí.

**Formulario de contacto**: No usa email ni Formspree. Al enviar, construye un mensaje con los datos del formulario y abre `wa.me/525539014600?text=...` en WhatsApp.

## Secciones

`Hero C+ → TrustStrip → Intencion (#crear) → Trabajos (casos + marquee) → EstudioTeaser (#estudio) → Proceso → Productos (#servicios) → Acabados → FAQs → Contacto → CtaFinal → Footer + FloatingWA` (landing «C+ Proof First»: primero prueba con fotos reales, luego catálogo). Las tarjetas de Intención/Productos preseleccionan chip y mensaje del formulario con `pickIntent` → evento `grafik:intent` que escucha `Contacto`. Hero con fotos de `assets/hero/` (AVIF+JPG ~1000 px; **8 fotos: cada uno de los 4 lugares del collage rota entre 2**, fundido cada ~7,2 s escalonado, `HERO_PHOTOS`/`useHeroCarousel` en `index.html`; la 2.ª foto se pide solo tras `load`, se pausa con hover/foco/pestaña oculta/hero fuera de vista y no rota con `prefers-reduced-motion`. `cafe-croissant` y `hombre-helado` son **ilustraciones de concepto** (IA) y deben llevar la etiqueta «Ilustración · Coroplast»; por eso el rótulo del collage dice «Trabajos e ideas», no «Trabajos reales»; lo cubre `tests/unit/hero-rotation.test.js`); `EstudioMock` es un preview ilustrativo (no importa código de `/estudio/`). Acabados usa fotos a escala 1 (sin zoom) en 3 columnas explícitas; mate/brillante se añaden como tiles cuando haya close-ups reales. `EstudioMock` tiene selector Playera/Gorra (bases `assets/estudio-playera.avif`, `assets/estudio-gorra.avif`: escala de grises + alfa, teñidas por `mix-blend-mode: multiply`).

**Trabajos**: marquee auto-desplazable de fotos reales. Los datos viven en el array `works` del babel script; al hacer clic abren un `Lightbox` (Esc/flechas/backdrop, con CTA a WhatsApp). Se pausa en hover y respeta `prefers-reduced-motion`.

### Pipeline de imágenes (dos tamaños)

Cada foto vive en dos resoluciones, ambas generadas con `sips`:

| Archivo | Uso | Receta |
|---|---|---|
| `assets/trabajos/<slug>.jpg` | Lightbox y crawlers (JSON-LD + SSR) | `sips -Z 1100 -s format jpeg -s formatOptions 70` |
| `assets/trabajos/thumb/<slug>.avif` | Lo que carga el marquee | `sips --resampleHeight 720 -s format avif -s formatOptions 50` |
| `assets/trabajos/thumb/<slug>.jpg` | Fallback del `<picture>` | `sips --resampleHeight 720 -s format jpeg -s formatOptions 68` |

Los thumbs se generan **por altura** (`--resampleHeight`), no por lado mayor: el marquee restringe la altura (`.work-card`, `clamp(280px, 40vh, 360px)`) y 720 px la cubre a 2× DPR. **Nunca ampliar** — si la altura del origen ya es ≤ 720 px (caso `chamarra-4ases`, `vasos-luis`), sólo re-encodear sin `--resampleHeight`.

Cuidados al tocar esta sección:

- El marquee usa `<picture>` (`source` AVIF + `img` JPEG). El `img` **debe** llevar `width`/`height` de `tw`/`th`: con `height:100%; width:auto`, sin ellos la tarjeta mide 0 px de ancho hasta que carga y el track salta mientras la animación corre.
- `w`/`h` y `tw`/`th` en `works` deben ser las dimensiones **reales** de los archivos — leerlas de `sips -g pixelWidth -g pixelHeight`, no calcularlas.
- `marquee-scroll` en `styles.css` se recalibra con el número de tarjetas: ~6.5 s por foto (26 fotos → 169 s). Si no, añadir fotos acelera el desplazamiento.
- **Fotos de celular/cámara (no WhatsApp) traen EXIF orientation** (p. ej. `6`). `sips` conserva la etiqueta y el navegador gira la imagen aunque los píxeles estén "derechos" (ocurrió con `fotos reales 3`: todo salió girado 90° y los `w/h` invertidos). Antes de `sips`, hornear la rotación: `ImageOps.exif_transpose(Image.open(f)).save(...)` (Pillow) y verificar con `sips -g pixelWidth -g pixelHeight` y `getexif().get(274)` vacío.
- **Comprobar que cada AVIF nuevo decodifica en el navegador** (no solo en `sips`): un AVIF con ancho impar (1153 px) salió *vacío* en Chrome sin ningún error (el `<picture>` no cae al JPEG). Receta: generar a ancho par y verificar con un canvas (`drawImage` + promedio de píxeles > 0). Los thumbs actuales ya se verificaron (33/33).
- Las 8 fotos del hero llevan además una variante `-640` (`srcset`/`sizes` + `imagesrcset` en el preload).
- Las fuentes suelen llegar como exports de WhatsApp (1280–1600 px). **Revisar cada foto antes de integrarla**: descartar capturas de pantalla de chats (llevan barra de estado y teléfonos de clientes).

## Catálogo

12 servicios: Lonas · Flyers · Pósters · Boletos · Pendones · Brazaletes · Artículos Promocionales · Stickers · Tarjetas de presentación · Caballetes · Figuras en coroplast · Impresión 3D.
Los chips del formulario son los mismos (más "Volantes" como alias de Flyers).

Cada servicio vive en **cuatro** lugares que hay que mantener sincronizados: la tarjeta en el componente `Productos`, la `Offer` del `hasOfferCatalog`, el `<li>` del `.ssr-fallback` y los archivos `llms.txt` / `llms-full.txt`.

## SEO / AEO

- JSON-LD: `Organization`, `LocalBusiness` (PrintingService con `hasOfferCatalog`), `FAQPage`, `WebSite`, `BreadcrumbList`, `ImageGallery`
- `.ssr-fallback` completo con todo el contenido para crawlers sin JS
- **Las FAQs están triplicadas** — acordeón React, `FAQPage` JSON-LD y `.ssr-fallback`. Google exige que el schema refleje lo visible: al tocar una, tocar las tres.
- **La galería de Trabajos está triplicada** — array `works` (React), `ImageGallery` JSON-LD y las `<figure>` del `.ssr-fallback`. Al añadir/quitar una foto, tocar las tres.
- `robots.txt` permite explícitamente crawlers IA (ClaudeBot, GPTBot, PerplexityBot, etc.)
- `sitemap.xml` — actualizar `lastmod` después de cambios de contenido; si una sección nueva
  tiene `id` propio, evaluar si amerita su propia entrada `#anchor`
- HTTPS: además de la terminación TLS de Vercel, `vercel.json` fija `Strict-Transport-Security`
  a mano (bloque `headers`, `source: "/(.*)"`) — no quitarlo al tocar ese archivo.
- Scripts del CDN (React/ReactDOM/Babel-standalone en `index.html`) van con `defer`, en ese
  orden, con `<link rel="preconnect" href="https://cdnjs.cloudflare.com" crossorigin>` antes.
  El script de la app (`type="text/babel"`) NO lleva `defer`: el navegador nunca lo ejecuta
  (tipo MIME desconocido), Babel-standalone lo transforma y lo corre solo cuando los tres
  `defer` terminan. Un script nuevo que dependa de React/ReactDOM debe ir después de esos tres.

### Host canónico, sitemap y activos SEO (oct 2026)

- **Host canónico = `https://www.grafik.mx`.** Toda URL absoluta (canonical, hreflang, `og:*`, `@id`/`url` del JSON-LD, `sitemap.xml`, `robots.txt`, `llms*.txt`) usa `www`. El texto de marca visible "grafik.mx" (footer, mockup del Estudio) NO es una URL: no se toca. Verificación: `grep -c 'https://grafik\.mx'` debe dar 0 en esos archivos.
- **`sitemap.xml` = una sola URL (`/`) + extensión de imágenes** (`image:image` con las fotos de Trabajos y su caption, generadas desde el `ImageGallery`). No añadir entradas `#fragmento`: Google las ignora. Al añadir/quitar una foto de Trabajos, regenerar también este bloque.
- **El `.ssr-fallback` es lo que ven los crawlers de IA** (no ejecutan JS). Debe llevar: definición de entidad ("GRAFIK es una imprenta…"), tabla de variantes por producto, pasos del Estudio, lista de acabados, zona de servicio y horario, y fecha visible. Cualquier texto nuevo de la landing se refleja ahí.
- **FAQs: 8** (React, `FAQPage` y SSR). Productos: **12** (React, `Offer` con `provider`, SSR, `llms*.txt`).
- `og-image.png` (1200×630, <200 KB) se versiona con `?v=N` en `og:image`/`twitter:image` para invalidar cachés sociales. `404.html` es la página 404 de marca (`noindex`).
- Datos que NO se pueden inventar y siguen pendientes del dueño: `sameAs` (redes, Google Business Profile), dirección física, fundador, reseñas verificables. No añadir `aggregateRating`, `priceRange` ni dirección sin fuente.

### Checklist al agregar o modificar una sección de la landing

Una sección nueva, eliminada o reordenada puede desincronizar hasta 6 lugares. Repasar TODA
esta lista, no sólo el punto que motivó el cambio:

- **Jerarquía de encabezados**: un solo `h1` real (el del Hero) y sin saltos (`h2` → `h4` sin
  pasar por `h3`). Revisar con `grep -n '<h[1-4]' index.html`.
- **`id` propio → Nav + Footer + sitemap**: toda sección con anchor debe vivir en `NAV_LINKS`
  (fuente única que usan `Nav` y `Footer`) y evaluar si amerita una entrada nueva en
  `sitemap.xml`.
- **Homologar el `id` entre React y `.ssr-fallback`**: mismo nombre en ambos lados. El
  `.ssr-fallback` sigue sin participar en la analítica — se ignora a propósito — pero un `id`
  distinto ahí solo genera confusión al leer el código.
- **Cualquier conteo cuadra en 3 lugares — React, JSON-LD y `.ssr-fallback`**: la regla no es
  solo de FAQs (`FAQPage`) y Trabajos (`ImageGallery`); aplica a cualquier colección repetida
  en más de un formato (servicios, pasos del proceso, preguntas, imágenes).
- **Imágenes nuevas fuera del pipeline de Trabajos**: mismo criterio de compresión y tamaño de
  la tabla de arriba (`sips`, JPEG/AVIF, nunca ampliar el origen).
- **Meta title/description**: si se tocan, mantener title ~50-60 caracteres visibles en el
  SERP y description ~150-160. Contar caracteres es solo una aproximación — confirmar con una
  vista previa de SERP en cambios grandes.
- **Íconos decorativos**: todo `<svg>` que no use el helper `Ico` (aplica `aria-hidden="true"`
  por defecto) necesita `aria-hidden="true"` a mano si es puramente decorativo y hay texto
  adyacente que ya lo nombra (p. ej. el wordmark "GRAFIK" junto al logo del nav y del splash).
- **Fecha de actualización única**: `dateModified` (JSON-LD), los dos `<time>` de `index.html` (SSR y footer), el `lastmod` de `/` en `sitemap.xml` y las 3 fechas de `llms*.txt` deben ser la misma. `tests/unit/freshness-dates.test.js` lo exige.
- **`llms.txt` / `llms-full.txt`**: además de los "4 lugares" del catálogo (arriba), actualizar
  la fecha ("Última actualización" / "Last-Updated") en AMBOS archivos cuando cambie el
  contenido que describen — hay 4 ocurrencias de la fecha entre los dos archivos, no una.

## `/coroplast/` — ideas de figuras en coroplast por giro (dic 2026)

Página estática (HTML + `coroplast.css` + `coroplast.js`, sin React) con 12 **ilustraciones de concepto generadas con IA** (no son trabajos entregados) segmentadas en Cafeterías · Heladerías · Bebidas · Comida rápida/postres. **Regla dura:** nunca presentarlas como "trabajos realizados" ni meterlas en `ImageGallery`; cada imagen lleva la etiqueta visible "Ilustración de concepto". Si llegan fotos reales de coroplast, van a Trabajos (pipeline normal).
- Imágenes en `assets/coroplast/` (JPG 1100 + `thumb/` AVIF/JPG a 720 de alto, mismo pipeline `sips`). El HTML se generó con un script puntual; edítalo a mano (FAQ visible = `FAQPage` JSON-LD, lo valida `tests/unit/coroplast-page.test.js`).
- Hero en dos columnas (texto + aviso + CTA a la izquierda, foto `cafe-croissant` a la derecha, apilado ≤ 900 px). Botón flotante de WhatsApp propio (HTML + CSS/JS en `coroplast/`, `data-cta="coroplast-flotante"`; no importa `styles.css`). Todos los mensajes `wa.me` son de coroplast y traen campos (giro, qué representar, cantidad, fecha); un test lo exige.
- Medición: 8 `data-cta` `coroplast-*` en `CTA_IDS` y 6 secciones `coroplast-*` en `SECTIONS`. Migraciones `20261207120000_coroplast_funnel.sql` y `20261208120000_coroplast_flotante.sql` (redefine `v_coroplast_cta_exposure`; el `mapa` vigente es el de la última, que cruzan los tests 33-34): excluye `/coroplast%` de `v_sessions` y crea `v_coroplast_sessions`, `v_coroplast_funnel`, `v_coroplast_cta_exposure` (su `mapa` se cruza en tests 33-34). `v_cta_exposure` sigue siendo solo del sitio.
- Enlazada desde la tarjeta de coroplast de Productos (`href: "/coroplast/"`, ya no preselecciona el formulario), `.ssr-fallback`, `Offer.url`, `sitemap.xml` y `llms*.txt`.

## Analítica

Mide cuántas sesiones terminan en un clic para cotizar. Dos fuentes: **Vercel Web Analytics**
(visitas, fuentes, dispositivos; se ve en el dashboard) y **eventos propios** en la tabla
`site_events` de Supabase (clics en CTA), que se conservan sin límite de retención.

- `analytics.js` (raíz, JS plano) expone `window.grafikTrack(nombre, props)`. **Un único listener
  delegado** detecta el clic en cualquier `[data-cta]`; el formulario no es un enlace, así que
  `handleSubmit` llama a `grafikTrack` a mano. Cola de 2 s, envío inmediato en clics de CTA,
  `sendBeacon` en `pagehide`. Falla en silencio: medir no puede romper el sitio.
- `POST /api/track` (`api/track.js`) valida con **lista blanca** (`api/_lib/events.js`), filtra
  bots y hosts que no son de producción, limita por IP con `rpc_rate_limit_hit` y guarda con
  `service_role`.
- **Añadir un CTA**: (1) `data-cta="<id>"` en el enlace, (2) añadir `<id>` a `CTA_IDS` en
  `api/_lib/events.js`, (3) `npm test`. El servidor **descarta sin error** un `cta_id`
  desconocido; `tests/unit/events.test.js` cruza `CTA_IDS` con los `data-cta` reales de
  `index.html` para que ese descarte no pase inadvertido.
- **Interacciones secundarias** (además de `page_view` y `cta_click`): `section_view` (una vez por
  sesión, tras 800 ms con ≥160 px a la vista; el hero `top` no cuenta), `nav_click` (cualquier
  `a[href^="#"]`; `from` = `nav` o `page`), `service_chip`, `form_start`, `faq_open`, `work_open`.
  Se activan con atributos en el marcado: `data-faq` en cada `<details>` de FAQ, `data-work` y
  `data-work-cat` en las tarjetas del marquee, `data-track-form` en el `<form>`, y
  `data-section="…"` en los bloques sin `id` (CTA final, footer). Los chips llaman a `grafikTrack`
  desde React porque sólo el componente sabe si el clic selecciona o deselecciona.
- **Añadir una sección medible**: `id` (o `data-section`) en el HTML **y** en `SECTIONS`
  (`api/_lib/events.js`); si tiene un CTA, también en el `mapa` de `v_cta_exposure` (migración
  0011; un test lo cruza con `CTA_IDS`). Ojo: el `.ssr-fallback` declara sus propias
  `<section id>` (deben homologarse con las de React — ver checklist en "## SEO / AEO") y se
  ignora a propósito en la analítica.
- **Embudo de `/estudio/`** (Fase 3): `analytics.js` se carga también en `estudio/index.html`, antes
  de `boot.js`; el `page_view` de `/estudio/` ya es "abrió el configurador". Eventos:
  `studio_ready`, `studio_garment`, `studio_logo`, `studio_placed`, `studio_sizes`,
  `studio_submit` (lleva el `short_code`, que une con `orders`), `studio_lowres`,
  `studio_logo_rejected`, `studio_error{where,code}` y `studio_fallback{where}`. Se emiten con
  `track`/`trackOnce` (`estudio/ui/track.js`, no-op si `analytics.js` no está) y los valores cerrados
  salen de `estudio/lib/track-props.js` (PURA), que el servidor **también importa**: una sola fuente
  de verdad. `/estudio/pedido/` no tiene embudo ni entra en las vistas del estudio: carga `analytics.js`, así que sólo registra la visita y los clics a WhatsApp (sin la query, donde viaja el token).
- **Añadir un evento del estudio**: (1) emitirlo con `track`/`trackOnce`, (2) declararlo en `EVENTS`
  (`api/_lib/events.js`), (3) si lleva un valor cerrado, definirlo en `track-props.js`. Un test cruza
  los `track(...)` y los `where:` del código del estudio con el servidor; lo que no cuadre se
  descarta en silencio.
- **`studio_placed` es "el cliente colocó el logo", no "el sistema lo encajó"**: `commit()` del stage
  notifica igual en los dos casos, así que `studio-app.js` marca las llamadas programáticas
  (`sinContarComoColocado`). Todo `stage.setLogo` nuevo que se añada debe ir envuelto en ella.
- **Nunca viaja** del estudio: nombre/correo/teléfono/detalle, el nombre del archivo del logo (sólo su
  formato, o la extensión de una lista cerrada si se rechaza), montos ni el `draftId`. Y en un flujo que
  ya creó un pedido la medición **no puede lanzar**: por eso `studio_submit` suma las piezas a mano y
  no con `totalUnits()`, que lanza ante datos sin normalizar.
- Las vistas del SITIO (`v_sessions`, `v_intent_daily`…) **excluyen** `/estudio/*` (migración 0012);
  el estudio tiene las suyas: `v_studio_sessions`, `v_studio_funnel`, `v_studio_problems` y
  `v_studio_orders` (cuadre de cada envío con su fila de `orders`).
- **Privacidad**: sin cookies, sin ID persistente (`sid` en `sessionStorage`, por pestaña), la IP
  no se guarda (sólo entra como HMAC al límite de tasa) y **nunca** viaja texto que el usuario
  escribió: nombre y detalle del formulario no están en la lista blanca. Se respeta Do Not Track
  y Global Privacy Control.
- **Excluir tus pruebas**: abre `/?notrack` en cada navegador que uses para revisar el sitio
  (`/?notrack=0` lo revierte). `/?debug` imprime los eventos en consola.
- **Intención = cualquier clic que abre WhatsApp** (migración `20261213183432`): además de `cta_click`,
  `v_sessions` y `v_cta_performance` cuentan `direct_whatsapp_click` (`wa-directo`),
  `catalog_help_click` y `catalog_whatsapp_click`. Un evento nuevo que abra WhatsApp debe sumarse ahí;
  lo cubre `supabase/tests/wa_intent_views.sql`.
- **Reportes**: vistas `v_intent_daily`, `v_cta_performance`, `v_source_intent`, `v_sessions`,
  `v_form_funnel`, `v_section_reach` y `v_cta_exposure`
  (`security_invoker`, sólo lectura para admin). Consultas listas en `docs/analytics/queries.sql`.
- **Probar con `curl`**: el filtro anti-bot descarta `curl`; hay que mandar un `User-Agent` de
  navegador y `Host: www.grafik.mx` (o poner el host de un preview en `TRACK_ALLOWED_HOSTS`).
  Con Playwright contra producción, fija el UA en el **navegador** (`chromium.launch({ args:
  ['--user-agent=…'] })`), no en el contexto: el `userAgent` de `newContext` no llega a los beacons
  de `pagehide`, que salen con `HeadlessChrome`; el filtro los descarta y responde `204` sin
  guardar nada (verificado 2026-09-21; parece un fallo del cliente y no lo es).
- **Un `204` no prueba que se guardó**: el filtro de bots/hosts también responde `204`. La prueba
  real es consultar `site_events`. Y el `SELECT` de una consulta con un `DELETE` en un CTE ve la
  tabla *antes* del borrado: verificar el borrado con una consulta aparte.
- Tests: `npx vitest run` y, para navegador, `npx playwright test --project=analytics` (fixture
  hermético, sin CDN, ligero) y `npx playwright test --project=studio-analytics` (el embudo del
  estudio con la UI real; PESADO, corre sin paralelismo dentro del archivo).
- **Las pruebas de navegador que cargan el estudio (`studio-analytics`, `studio-flow`, `a11y`,
  `canvas`) se corren con `--workers=1`.** Cargan React y Konva del CDN y pintan canvas de 900×900:
  en paralelo, el `waitForFunction` de arranque vence por carga de la máquina y parece un fallo del
  código. Verificado el 2026-09-21: en serie pasan todas (`a11y` 5/5, `studio-flow` 12/12, `canvas`
  9/9, `studio-analytics` 11/11); en paralelo fallaban las mismas al azar. Ojo: `--repeat-each` clona
  las pruebas y las corre en paralelo entre sí aunque el proyecto sea `fullyParallel: false`; para
  repetir usa también `--workers=1`.
- **Límite honesto**: un clic en `wa.me` es *intención* de cotizar, no un mensaje enviado.
  "Visitantes únicos" ≈ sesiones. Los bloqueadores de anuncios ocultan una fracción: la tasa es
  una cota, no un valor exacto.

## Pendientes

- [x] Nombre de marca: **GRAFIK** — ya aplicado en `CONFIG.brand`, JSON-LD y SSR fallback
- [x] Dominio resuelto: **`www.grafik.mx`** es el host canónico (el apex `grafik.mx` redirige 308 a `www`) — aplicado en canonical, hreflang, og, JSON-LD, sitemap, robots y `llms*.txt`
- [x] `og-image.png` (1200×630 px) — ya existe en la raíz
- [ ] Añadir dirección física si se quiere mejorar el schema `LocalBusiness`
- [ ] Íconos propios en `defs.svg` para Flyers, Pósters, Boletos y Pendones — hoy reusan `i-dtf`, `i-vinil`, `i-promo` y `i-lona`

## `/estudio/` — configurador de playeras y gorras (en producción)

Ruta **indexable desde oct 2026** (enlazada desde la landing, en `sitemap.xml`, con meta/JSON-LD propios y un `<details class="es-about">` cerrado al final de la página (el texto "¿Cómo funciona?" + FAQ que ven los crawlers sin JS y que respalda el `FAQPage`; ver más abajo); `/estudio/pedido/` SIGUE `noindex`, con meta y `X-Robots-Tag` en `vercel.json`) con un configurador
self-service: preview del logo sobre la prenda, precio, cobro por Mercado Pago y panel
de administración. Es un subsistema aparte del sitio de una página.

**La especificación completa —contratos, tablas de casos de prueba, esquema SQL— vive en
`docs/superpowers/specs/2026-09-11-configurador-estudio-design.md`. Léela antes de tocar
`estudio/`, `api/` o `supabase/`.**

**Texto informativo y ayuda dentro del estudio.** El bloque "¿Cómo funciona? / Preguntas frecuentes" va en un
`<details>` cerrado para no distraer al cliente que viene a diseñar. Sigue en la misma URL a propósito: sacarlo a otra
ruta deja a `/estudio/` sin texto indexable y un enlace sacaría al cliente perdiendo su logo. Debe seguir diciendo
**exactamente** lo mismo que el `FAQPage` del `<head>` (F22 lo compara). En el encabezado hay un CTA "¿Necesitas ayuda o
un pedido especial?" a WhatsApp con mensaje prellenado; se mide con `data-event="studio_help"` y no con `data-cta`, porque
un id nuevo en `CTA_IDS` obliga a sincronizar la migración 0011 y esas vistas excluyen `/estudio/*`.

Reglas que NO se pueden romper (cada una protege algo que ya se rompió o se rompería):

1. **No crear `public/` en la raíz.** Vercel cambiaría el output directory ahí y el sitio
   entero devolvería 404. `vercel.json` lo fija con `outputDirectory: "."`.
2. **No tocar `index.html` ni `styles.css`.** El estudio importa `styles.css` sólo por sus
   tokens `:root`; sus estilos propios van en `estudio/studio.css` con prefijo `.es-`.
   *Excepción autorizada (2026-09-21): el trabajo de analítica añade a `index.html` los
   `data-cta`, una llamada en `handleSubmit` y `<script src="/analytics.js">`. `styles.css`
   sigue intocable.*
3. **Cero dependencias de runtime.** `package.json` sólo tiene `devDependencies` (Vitest,
   Playwright) y **ningún** script `build`. Mercado Pago, Resend y Supabase se consumen con
   `fetch` crudo contra sus REST APIs desde `api/*.js` en JS plano.
4. **`.vercelignore` es la única barrera** que impide servir `tests/`, `supabase/`, `docs/`
   y `*.md` como estáticos, porque el sitio se sirve desde la raíz. Al añadir una carpeta
   que no deba ser pública, añadirla ahí.
5. **`img.src` sólo recibe `blob:` o `data:`, nunca una URL remota.** Una imagen remota
   contamina el canvas y `toDataURL()` falla — ahí muere el snapshot del pedido. Todo lo
   remoto pasa por `fetch → blob → createObjectURL` (`estudio/canvas/image-loader.js`).
6. **Todo lo que se mezcla vive en una sola `Konva.Layer`.** Cada Layer es un `<canvas>`
   distinto y `globalCompositeOperation` no cruza esa frontera. El `Transformer` va en su
   propia Layer y el snapshot sale de `composeLayer.toDataURL()`, no de `stage.toDataURL()`.
7. **El precio lo calcula el servidor, siempre.** `/api/checkout` re-cotiza desde la base e
   ignora cualquier cifra del cliente. `pricing_rules` no tiene política RLS para `anon`.
   *Etapa A (lanzamiento, 2026-10-04): el estudio sale **sin precios, mínimos ni máximos**. No existe `/api/quote`; `submit-quote` guarda el pedido con montos en NULL (migración 0015) y el cliente lo manda por WhatsApp con nombre, correo y teléfono (los tres obligatorios) para cotizarlo a mano. `pricing_rules` y `estudio/lib/pricing.js` quedan para la Etapa B. `v_studio_funnel.vio_precio` ya no se llena.*
8. **Dinero en centavos enteros.** Ninguna función devuelve un float de dinero.

### Mockups de prenda

`garment_types.base_mockup_url` es siempre una URL real, que pasa por `loadImageFromUrl`
(el mockup procedural `procedural:tee`/`cap` y `estudio/canvas/mockup.js` se retiraron: no
existían en producción y sólo servían de maqueta). Playera y gorra usan foto real para
**varias vistas** (playera: front + back; gorra: front + left + right). `garment_types` representa **siempre la vista "front"** — la única imprimible: tiene
`print_area`, logo, Transformer, y es la que entra a `order_items`. Las demás vistas son de
**presentación** (giran la prenda teñida, sin logo ni área de impresión propia) y viven en
`garment_type_views`, tabla hija de `garment_types` (mismo molde que `garment_variants`;
migración `0013_garment_type_views.sql`). El selector "Vista" vive en `estudio/ui/panel-prenda.js`
y `estudio/canvas/konva-adapter.js#setView()` cambia de imagen sin tocar `print_area` ni el
logo — cambiar de vista **nunca** recrea el `Stage` (a diferencia de cambiar de prenda).

La foto base es un **mapa de sombreado**, no una imagen de color: `paintGarment` la normaliza
contra el nivel de tela plana (percentil 0.9) y la **multiplica** por el color elegido. De ahí
dos requisitos duros:

- **Alfa recortando la silueta.** Sin él la prenda sale dentro de un rectángulo de color.
- **Escala de grises EXACTA (`r === g === b`).** `paintGarment` lee sólo el canal rojo como
  valor de sombreado. Un canal desviado sesga el teñido sin lanzar ningún error.

Por eso el recorte y el paso a grises van en `tools/mockup-cutout.swift` (Vision, el mismo
motor que "Eliminar fondo" de Vista Previa), y **el redimensionado va dentro de esa misma
herramienta, nunca con `sips` después**: el remuestreo de `sips` interpola cada canal por
separado y dejó 24 173 píxeles con `r != g != b` en la primera prueba. Es una herramienta de
**una foto adentro → un PNG afuera**, sin lote: si el origen es un sheet con varios ángulos en
una sola imagen (como los que generó IA para la gorra y la playera), primero hay que partirlo
en paneles individuales — `tools/crop-mockup-sheet.py` (Pillow) hace ese recorte por bounding
box, **antes** de pasar cada panel al `.swift`. Revisar cada panel recortado a ojo antes de
procesarlo: un sheet generado puede traer texto horneado en los píxeles (rótulos "FRENTE" /
"LADO IZQUIERDO"...) que, si no se excluye del recorte, Vision puede leer como una segunda
instancia y dejarlo como letras fantasma en el mockup final.

Al cambiar la foto **front** de una prenda hay que tocar tres columnas de `garment_types`, no una:

| Columna | Por qué |
|---|---|
| `base_mockup_url` | Nombre **versionado** (`-v2`, `-v3`...): el bucket sirve `Cache-Control: immutable` |
| `canvas_size` | `paintGarment` hace `drawImage` estirando al canvas. Si la proporción no coincide con la foto, la prenda sale deformada |
| `print_area` | Va en fracciones (0..1) y está calibrada a la silueta anterior. El pecho de otra foto no cae en el mismo sitio |
| `print_area_width_cm` | Ancho REAL del área en centímetros. Es lo único que traduce píxeles a mundo físico, y de ahí sale el aviso de resolución (`estudio/lib/print-quality.js`). Es dato de la prenda, no constante: una gorra imprime a ~11 cm y una playera a ~31.6. Sin medirlo, la migración lo bloquea con `NOT NULL` en vez de inventar un valor |

Al cambiar o añadir una vista **no-front** (left/right/back), tocar en `garment_type_views`:

| Columna | Por qué |
|---|---|
| `base_mockup_url` | Mismo razonamiento: nombre versionado, bucket immutable |
| `canvas_size` | Debe compartir proporción (idealmente el **mismo valor exacto**) que el `canvas_size` del front de esa prenda: `setView()` nunca redimensiona el Stage al cambiar de vista, sólo cambia la imagen — si la proporción no coincide, la prenda se deforma al girar |

Sin `print_area` ni `print_area_width_cm` en `garment_type_views`: estas vistas nunca llevan logo.

El coste de teñir es `O(n log n)` sobre `canvas_size` y se paga **en cada clic de color**:
medido, 51 ms a 955×900 contra 129 ms a 1595×1504. Por eso `canvas_size` se mantiene en el
presupuesto de ~0.86 MP aunque la foto tenga más resolución. La nitidez en pantalla se separa
de ese presupuesto con `Konva.pixelRatio` (ver más abajo), no subiendo `canvas_size`.

**`Konva.pixelRatio` es global, no de instancia.** `new Konva.Stage({..., pixelRatio})` y `new
Konva.Layer({..., pixelRatio})` **no hacen nada** en Konva 10.3.3 — cada Layer crea su
SceneCanvas leyendo la propiedad global `Konva.pixelRatio` (o `window.devicePixelRatio` si no
se fijó), nunca un config por instancia. `konva-adapter.js` fija `window.Konva.pixelRatio =
Math.min(Math.max(devicePixelRatio, 2), 3)` **antes** de crear las layers, con piso 2 (nitidez
incluso sin retina) y techo 3 (memoria en 3x). Es seguro pisar el global porque este archivo es
el único que toca Konva y sólo existe un stage a la vez. Verificado en navegador: pasarlo al
config dejaba el backing-store en el `canvas_size` lógico sin multiplicar, a cualquier dpr.

### Interacción directa sobre el lienzo

Todo vive en `konva-adapter.js`. Con un logo: clic/tap lo selecciona (Transformer) y clic fuera lo
deselecciona; arrastrar mueve con **imán y guías rojas al centro** del área (`CENTER_SNAP_PX`, en la
`uiLayer`, nunca en el snapshot); esquinas escalan con proporción (piso `MIN_SCALE_FRACTION` de
`geometry.js`, el mismo que el slider); el handle superior rota; Delete/Backspace quita el logo y las
flechas lo mueven 1 px (10 con Mayús) **sólo con el foco en `#es-stage`**. El snapshot oculta la guía
punteada del área antes de exportar.

Dos trampas que ya costaron un bug cada una:

- **El puntero se escala a mano.** `studio.css` fuerza `.konvajs-content` a `width:100%`, y Konva calcula
  la escala del puntero como `rect.width / content.clientWidth` (siempre 1 con ese CSS). Sin el override
  de `stage._getContentPosition` en el adaptador, clics y arrastres caen a 0.61× de donde se toca (a
  552 px de pantalla; peor en móvil). Cualquier test con ratón real lo delata; uno que **no** empieza el
  arrastre sobre el logo pasa en vacío (F4 lo hacía).
- **La UI de edición se dimensiona en píxeles de PANTALLA.** `applyUiScale()` convierte tirador (12 px,
  24 con `pointer: coarse`), bordes y guías con la escala vigente y se recalcula con `ResizeObserver`.
  En lógico, el tirador medía ~4 px en móvil. La guía punteada del área **no** se escala: vive en
  `composeLayer` y C2/C3 muestrean píxeles ahí.

`touch-action: none` sólo con logo (`[data-editing="true"]`), para no bloquear el scroll de la prenda vacía.
Los tests que prueban gestos deben subir el logo por la UI (`input[type=file]`): inyectarlo con
`stage.setLogo` deja el dropzone encima del lienzo y se come los clics.

**Un test de gestos debe comprobar que algo cambió** (el logo se movió, la escala bajó): arrancar el
arrastre en un punto donde no hay nada también "pasa". Así F4 estuvo en verde con el puntero roto.
Los tiradores se dibujan de 12 px pero su zona sensible es de 24 px (`UI_CSS_PX.hit`, vía
`anchorStyleFunc`); F21 agarra a ~9 px del centro en tres tamaños de ventana.

**Fixtures con las fotos reales.** `tests/fixtures/catalog.js` replica `grafik.mx/api/catalog` y las
fotos viven en `tests/fixtures/mockups/` (copias del bucket `mockups`, mismo nombre versionado). Al
cambiar una foto en producción: traer el archivo nuevo, y copiar también `canvas_size`, `print_area`
y `print_area_width_cm` (ver la tabla de columnas de arriba). Los tests de píxeles (C2/C3) barren la
prenda en proporciones, así que no dependen de coordenadas fijas. El servidor de los tests es
`tests/serve.py` (cola de conexiones amplia): con `python3 -m http.server` la ráfaga de ~25 módulos ES
daba `ERR_CONNECTION_RESET` en ~1 de cada 60 arranques y el test parecía fallar por el código.

Verificar siempre **mirando el render**, no sólo los números: así se encontró que la guía
punteada del área imprimible (`konva-adapter.js`) era de un trazo fijo casi blanco y
desaparecía sobre una playera blanca. Mismo principio detrás de `print_area` de la gorra en
`0014_multi_view_mockups.sql`: se estimó geométricamente (perfilando el ancho de la silueta
por fila para ubicar el panel frontal) por no tener una costura de referencia tan nítida como
el cuello de una playera — confirmar con la guía punteada en el navegador antes de darla por
buena.

## Sistema de diseño

Ver `design-system.html` (guía visual) y `design-system.md` (referencia de tokens).

```
Paleta:
  --negro: #0C0C0C  --carbon: #181818  --carbon-hi: #2E2E2E
  --rojo: #D02B34   --rojo-dark: #A0202A
  --blanco: #F0F0EE  --plata: #B8B8B8  --wa: #25D366

Fuentes: Barlow Condensed (display/logo, peso 900) · Barlow (body/UI)

Logo: anillos concéntricos SVG con punto rojo central (#D02B34)
Símbolo: defs.svg#mark · Favicon: favicon.svg
```

## Responsive

- `960px`: nav links ocultos, hamburger visible; grids → 2 col
- `640px`: grids → 1 col; CTAs se apilan; padding 80px → 56px; logo 68→44px

**El botón flotante de WhatsApp no debe tapar la última línea del footer.** Es `position: fixed` abajo a la
derecha (64 px de alto, + el globo "¿qué vas a imprimir hoy?" de ~190 px durante 6 s, una vez por sesión), así
que lo que quede al final de la página a la derecha o abajo queda debajo. Por eso el crédito "Desarrollado por
orkestalo.com" va en su propia línea, **centrada y la última**, y `.site-footer` lleva un colchón inferior
(112 px; 208 px en ≤ 900 px, donde el globo coincide horizontalmente con el texto centrado). Al añadir algo al
final del footer, comprobar el solape con `getBoundingClientRect` en 320–1920 px y con el globo visible.

`--nav-h` debe coincidir con el alto real del navbar (símbolo + 32px de padding + 1px de borde). Alimenta el `min-height` del hero y el `scroll-padding-top` que evita que la barra sticky tape los anclajes.
