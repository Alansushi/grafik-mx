// estudio/ui/studio-app.js — la raíz. Dueña de TODO el estado de negocio.
//
// Konva no es React: el stage es imperativo y vive fuera del árbol, en un ref.
// El trato es de una sola dirección — React decide y llama al stage; el stage
// sólo devuelve el transform cuando el usuario arrastra. Nunca al revés. Si el
// stage empezara a ser fuente de verdad de algo, habría dos estados que
// mantener sincronizados y ése es el camino a los bugs difíciles.

import { h, useState, useEffect, useMemo, useRef, useCallback, Fragment, createPortal } from './react.js';
import { PanelPrenda } from './panel-prenda.js';
import { PanelLogo } from './panel-logo.js';
import { PanelTallas } from './panel-tallas.js';
import { PanelResumen } from './panel-resumen.js';
import { ViewPill } from './view-pill.js';
import { CanvasDropzone } from './canvas-dropzone.js';
import { LogoToolbar } from './logo-toolbar.js';
import { StepIndicator } from './step-indicator.js';

import { createStudioStage } from '../canvas/konva-adapter.js';
import { createBraceletStage } from '../canvas/bracelet-stage.js';
import { createBlanketStage } from '../canvas/blanket-stage.js';
import { resolvePrintArea } from '../lib/geometry.js';
import { loadImageFromUrl, loadImageFromFile } from '../canvas/image-loader.js';
import { normalizeBreakdown, validateBreakdown } from '../lib/sizes.js';
import { dominantColorFromPixels, pixelsHaveAlpha } from '../lib/compose.js';
import { breakdownToLabel } from '../lib/sizes.js';
import { track, trackOnce } from './track.js';
import { logoFormat, rejectedKind, safeCode, trackedQty } from '../lib/track-props.js';
import { BLANKET_SIZES, blanketQuality, buildBlanketItems } from '../lib/blankets.js';

const DEFAULT_CANVAS_SIZE = { width: 900, height: 900 };
const SIZES_DEBOUNCE_MS = 350;

export function StudioApp({ catalog, stageContainer }) {
  const garments = catalog.garments;
  const techniques = catalog.techniques;

  const [garmentSlug, setGarmentSlug] = useState(garments[0].slug);
  const [colorHex, setColorHex] = useState(garments[0].variants[0].color_hex);
  const [techniqueSlug, setTechniqueSlug] = useState(techniques[0].slug);
  // 'front' es la única vista imprimible (tiene logo y print_area); el resto
  // (garment.views: left/right de la gorra, back de la playera) son de
  // presentación. Se resetea a 'front' cada vez que cambia la prenda, más
  // abajo — una prenda nueva puede no tener las mismas vistas.
  const [activeView, setActiveView] = useState('front');
  const [activeBlanketSize, setActiveBlanketSize] = useState('P');
  const [logo, setLogo] = useState(null);
  const [transform, setTransform] = useState(null);
  // Escala del último "ajustar al área": referencia para mostrar el %
  // de Escala relativo al fit en PanelLogo (ver konva-adapter.js#getFitScale).
  const [fitScale, setFitScale] = useState(1);
  const [breakdown, setBreakdown] = useState({});
  const [rawSizes, setRawSizes] = useState({});
  const [customer, setCustomer] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('grafik_studio_access'));
      return { name: saved?.name || '', email: saved?.email || '', phone: saved?.phone || '' };
    } catch { return { name: '', email: '', phone: '' }; }
  });
  useEffect(() => {
    const sync = (event) => setCustomer(event.detail);
    document.addEventListener('gk:access-change', sync);
    return () => document.removeEventListener('gk:access-change', sync);
  }, []);
  const [logoError, setLogoError] = useState(null);
  const [stageBusy, setStageBusy] = useState(true);
  // Si el stage no monta, la página se veía NORMAL: controles activos, canvas
  // vacío, y el logo "adjunto" sin posición real. Peor, canSubmit lo dejaba
  // pasar. Lo encontró la puerta de revisión del incremento 8.
  const [stageError, setStageError] = useState(null);
  // Valores que normalizeBreakdown rechazó, por talla.
  const [sizeErrors, setSizeErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [submitted, setSubmitted] = useState(null);

  const stageRef = useRef(null);
  const logoImageRef = useRef(null);
  // Imágenes ya cargadas de cada vista de la prenda ACTUAL, por slug
  // ('front' + las de garment.views). Se precargan todas al montar el stage
  // para que cambiar de vista sea instantáneo (no hay spinner por clic).
  const viewImagesRef = useRef({});
  // Identificador del borrador. Agrupa en Storage el logo y el preview de ESTA
  // sesión, y api/submit-quote exige que toda ruta enviada lo contenga — así un
  // cliente no puede adjuntar a su pedido el archivo de otro.
  const draftIdRef = useRef(null);
  if (draftIdRef.current === null) draftIdRef.current = crypto.randomUUID();
  // Único <input type="file"> del configurador (vive en canvas-dropzone.js).
  // logo-toolbar.js abre el mismo picker por este ref — así no hay dos
  // <input> ni dos orígenes de "qué archivo se eligió".
  const fileInputRef = useRef(null);
  const openPicker = useCallback(() => {
    if (!stageBusy) fileInputRef.current?.click();
  }, [stageBusy]);

  // commit() del stage notifica de forma SÍNCRONA a onTransformChange, y lo hace
  // igual cuando el ajuste es automático (encajar el logo al subirlo, o
  // reencajarlo al cambiar de prenda) que cuando lo mueve el cliente. Esta marca
  // deja distinguirlos: `studio_placed` es "el cliente colocó el logo", no "el
  // sistema lo encajó".
  const programmaticRef = useRef(false);
  const sinContarComoColocado = useCallback((fn) => {
    programmaticRef.current = true;
    try { fn(); } finally { programmaticRef.current = false; }
  }, []);

  // ── Vista (front/left/right/back) ──────────────────────────────────────
  //
  // Cambiar de vista NUNCA recrea el stage (a diferencia de cambiar de
  // prenda): sólo reemplaza la imagen y muestra/oculta lo que sólo aplica al
  // front (logo, guía, Transformer). El transform del logo se conserva tal
  // cual para cuando se vuelva a "front". Declarado ANTES de onFile/
  // onTransform/onFit a propósito: los tres lo usan en su lista de
  // dependencias de useCallback, y esa lista se evalúa en el orden del
  // archivo — referenciarlo antes de esta línea rompería con un error de
  // "acceso antes de inicializar".
  const onView = useCallback((slug) => {
    const image = viewImagesRef.current[slug];
    if (!image || !stageRef.current) return;
    setActiveView(slug);
    stageRef.current.setView({ baseImage: image, printable: slug === 'front' });
  }, []);

  // Si el cliente sube o mueve el logo estando en una vista de presentación,
  // el cambio se aplica igual (el nodo queda listo, oculto) pero no se ve en
  // pantalla — puede parecer que "no funcionó". Volver a 'front' primero deja
  // que vea el efecto de inmediato.
  const ensureFrontView = useCallback(() => {
    if (activeView !== 'front') onView('front');
  }, [activeView, onView]);

  const garment = useMemo(
    () => garments.find((g) => g.slug === garmentSlug) ?? garments[0],
    [garments, garmentSlug],
  );
  const isBracelet = garment.render_type === 'bracelet';
  const isBlanket = garment.render_type === 'blanket';
  const technique = useMemo(
    () => techniques.find((t) => t.slug === techniqueSlug) ?? techniques[0],
    [techniques, techniqueSlug],
  );

  // ── El stage se RECREA al cambiar de prenda ────────────────────────────
  //
  // createStudioStage fija printArea, ancho y alto al construirse. El shell del
  // incremento 7 reusaba el stage inicial al cambiar de prenda, así que la
  // gorra heredaba el área imprimible de la playera — el logo quedaba colocado
  // donde no se imprime. Recrear es más barato que añadir un camino de
  // redimensionado a konva-adapter, y deja una sola forma de construir el stage.
  useEffect(() => {
    let cancelled = false;
    let created = null;

    (async () => {
      setStageBusy(true);
      setStageError(null);
      const size = garment.canvas_size || DEFAULT_CANVAS_SIZE;
      const printArea = resolvePrintArea(garment.print_area, size);

      const baseImage = isBracelet || isBlanket ? null : await loadImageFromUrl(garment.base_mockup_url);
      const blanketImages = isBlanket ? Object.fromEntries(await Promise.all(
        BLANKET_SIZES.map(async (size) => [size.code, await loadImageFromUrl(size.mockup)]),
      )) : null;

      // Vistas no-front (presentación): pocas y ligeras, se precargan todas
      // de una vez para que el selector de vista no tenga que esperar red en
      // cada clic.
      const extraViews = await Promise.all(
        (garment.views ?? []).map(async (v) => [v.slug, await loadImageFromUrl(v.base_mockup_url)]),
      );

      if (cancelled) return;

      stageRef.current?.destroy();
      stageContainer.style.aspectRatio = `${size.width} / ${size.height}`;

      created = isBracelet
        ? createBraceletStage({ container: stageContainer, colorHex: garment.variants[0].color_hex })
        : isBlanket
          ? createBlanketStage({ container: stageContainer, mockups: blanketImages, initialSize: 'P' })
        : createStudioStage({ container: stageContainer, width: size.width, height: size.height, printArea });
      if (!isBracelet && !isBlanket) created.setGarment({ baseImage, foldImage: null, colorHex });
      created.onTransformChange((t) => {
        setTransform(t);
        setFitScale(created.getFitScale());
        if (!programmaticRef.current) trackOnce('studio_placed');
      });

      viewImagesRef.current = { front: baseImage, ...Object.fromEntries(extraViews) };
      setActiveView('front');
      if (isBlanket) setActiveBlanketSize('P');

      // El logo ya colocado sobrevive al cambio de prenda, reencajado en el
      // área nueva. Perderlo obligaría a subirlo otra vez por cambiar de
      // playera a gorra, que es justo la comparación que el cliente quiere hacer.
      if (logoImageRef.current) {
        const { image, naturalSize } = logoImageRef.current;
        sinContarComoColocado(() => created.setLogo({ image, naturalSize }));
      }

      stageRef.current = created;
      setStageBusy(false);
    })().catch((err) => {
      // El chequeo de `cancelled` aquí NO es de adorno: si el usuario cambia de
      // prenda dos veces rápido y la primera carga falla tarde, sin esto su
      // catch apagaría `stageBusy` mientras la SEGUNDA prenda sigue montándose
      // — reactivando los controles sobre un stage que todavía no existe.
      if (cancelled) return;
      console.error('[estudio] no se pudo montar el stage', err);
      const codigo = safeCode(err?.code, 'STAGE_FAILED');
      trackOnce('studio_error', { where: 'stage', code: codigo }, `error:stage:${codigo}`);
      setStageError({
        code: err?.code ?? 'STAGE_FAILED',
        message: 'No pudimos cargar la vista previa. Recarga la página o escríbenos por WhatsApp.',
      });
      setStageBusy(false);
    });

    return () => { cancelled = true; };
    // colorHex NO va en las dependencias a propósito: cambiar de color no debe
    // reconstruir el stage, sólo repintar la prenda (efecto de abajo).
    // eslint-disable-next-line
  }, [garment, stageContainer]);

  // Liberar el stage al DESMONTAR. Va en su propio efecto con dependencias
  // vacías porque el cleanup del efecto de arriba corre también en cada cambio
  // de prenda, y ahí el destroy NO debe pasar: el stage vigente se reemplaza al
  // inicio del run siguiente. Sin esto quedarían vivos los canvas y sus
  // listeners si el componente se desmontara de verdad.
  useEffect(() => () => { stageRef.current?.destroy(); }, []);

  // ── Cambiar de color: sólo repinta ──────────────────────────────────────
  useEffect(() => {
    if (!stageRef.current || stageBusy) return;
    if (isBlanket) return;
    stageRef.current.setGarment({ colorHex });
  }, [colorHex, stageBusy, isBlanket]);

  // Al cambiar de prenda, el color anterior puede no existir en la nueva.
  useEffect(() => {
    if (!garment.variants.some((v) => v.color_hex === colorHex)) {
      setColorHex(garment.variants[0].color_hex);
    }
  }, [garment, colorHex]);

  // ── Tallas asentadas ────────────────────────────────────────────────────
  //
  // Etapa A no cotiza precios. Se conserva el debounce
  // sólo para que `studio_sizes` mida la cantidad ya asentada (no el "1" de
  // escribir "12").
  const piezas = Object.values(breakdown).reduce((s, n) => s + n, 0);
  useEffect(() => {
    if (piezas === 0) return undefined;
    const id = setTimeout(() => trackOnce('studio_sizes', { qty: trackedQty(piezas) }), SIZES_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [piezas]);

  // ── Logo ────────────────────────────────────────────────────────────────
  const onFile = useCallback(async (file) => {
    setLogoError(null);
    try {
      const image = await loadImageFromFile(file);
      const naturalSize = { width: image.naturalWidth, height: image.naturalHeight };

      // Se lee el logo una vez para dos cosas: saber si trae transparencia (el
      // §6 decidió no remover fondos automáticamente, así que hay que AVISAR) y
      // sacar su color dominante para la advertencia de contraste.
      const probe = document.createElement('canvas');
      probe.width = Math.min(naturalSize.width, 160);
      probe.height = Math.min(naturalSize.height, 160);
      const pctx = probe.getContext('2d', { willReadFrequently: true });
      pctx.drawImage(image, 0, 0, probe.width, probe.height);
      const px = pctx.getImageData(0, 0, probe.width, probe.height).data;

      // dominantColorFromPixels lanza NO_OPAQUE_PIXELS cuando ningún píxel
      // supera el umbral de alfa — o sea, cuando el archivo NO TIENE NADA
      // VISIBLE. Antes se tragaba en silencio y el logo se aceptaba como
      // válido: el cliente subía un PNG vacío y nada se lo decía, aunque no se
      // fuera a imprimir absolutamente nada.
      let dominantHex = null;
      let emptyLogo = false;
      try {
        dominantHex = dominantColorFromPixels(px);
      } catch (err) {
        if (err?.code === 'NO_OPAQUE_PIXELS') emptyLogo = true;
        else throw err;
      }

      const isVector = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);

      logoImageRef.current = { image, naturalSize, file };
      setLogo({
        name: file.name,
        sizeBytes: file.size,
        naturalSize,
        hasAlpha: pixelsHaveAlpha(px),
        dominantHex,
        isEmpty: emptyLogo,
        // Un SVG se rasteriza en el RIP de impresión al tamaño que haga falta,
        // así que no tiene resolución fija y el aviso de dpi no le aplica.
        // Avisar de "baja resolución" sobre un vector sería un falso positivo,
        // y los falsos positivos enseñan al cliente a ignorar los avisos.
        isVector,
      });
      if (emptyLogo) {
        setLogoError({
          code: 'NO_OPAQUE_PIXELS',
          message: 'Ese archivo parece estar vacío o totalmente transparente: no se imprimiría nada. Revisa que exportaste el logo con su contenido.',
        });
        track('studio_error', { where: 'logo', code: 'NO_OPAQUE_PIXELS' });
      }
      sinContarComoColocado(() => stageRef.current?.setLogo({ image, naturalSize }));
      // Si estaba viendo una vista de presentación, el logo se acaba de
      // colocar oculto: volver a "front" para que vea el resultado ya mismo.
      ensureFrontView();
      // Formato de una lista cerrada, nunca el nombre del archivo: suele ser el de
      // la marca o el del cliente.
      track('studio_logo', { format: logoFormat(file), vector: isVector });
    } catch (err) {
      console.error('[estudio] no se pudo cargar el logo', err);
      setLogoError({ code: err.code ?? 'LOGO_FAILED', message: 'No pudimos leer ese archivo. Prueba con un PNG.' });
      track('studio_error', { where: 'logo', code: safeCode(err?.code, 'LOGO_FAILED') });
    }
  }, [sinContarComoColocado, ensureFrontView]);

  const onRemoveLogo = useCallback(() => {
    logoImageRef.current = null;
    setLogo(null);
    setTransform(null);
    stageRef.current?.setLogo({ image: null });
  }, []);

  // Teclado sobre el lienzo, con el logo seleccionado. No actúa mientras se
  // escribe en un campo (tallas, escala, rotación, formulario).
  //  · Delete/Backspace quita el logo.
  //  · Flechas lo mueven 1 px (10 con Mayús), SÓLO con el foco dentro del lienzo:
  //    con el logo seleccionado casi siempre, secuestrarlas en toda la página
  //    impediría desplazarla con el teclado.
  const FLECHAS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const esBorrar = e.key === 'Delete' || e.key === 'Backspace';
      const flecha = FLECHAS[e.key];
      if (!esBorrar && !flecha) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const stage = stageRef.current;
      if (!stage?.isLogoSelected()) return;
      if (esBorrar) {
        e.preventDefault();
        onRemoveLogo();
      } else if (t?.closest?.('#es-stage')) {
        e.preventDefault();
        const paso = e.shiftKey ? 10 : 1;
        stage.nudge(flecha[0] * paso, flecha[1] * paso);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onRemoveLogo]);

  const onTransform = useCallback((partial) => {
    const s = stageRef.current;
    if (!s) return;
    ensureFrontView();
    s.setTransform({ ...s.getTransform(), ...partial });
  }, [ensureFrontView]);

  const onFit = useCallback((mode) => {
    ensureFrontView();
    stageRef.current?.fitLogo(mode);
  }, [ensureFrontView]);

  // Sólo cuando CAMBIA: el botón de la prenda ya elegida también llama a onGarment.
  // El slug viene del catálogo; el servidor sólo acepta [a-z0-9-] y descartaría uno distinto.
  const onGarment = useCallback((slug) => {
    if (slug !== garmentSlug) {
      track('studio_garment', { garment: slug });
      const selected = garments.find((g) => g.slug === slug);
      if (selected?.render_type === 'bracelet') {
        setBreakdown({ U: selected.min_qty });
        setRawSizes({ U: selected.min_qty });
        setSizeErrors({});
      } else if (selected?.render_type === 'blanket' || isBlanket) {
        setBreakdown({});
        setRawSizes({});
        setSizeErrors({});
        setActiveBlanketSize('P');
      }
    }
    setGarmentSlug(slug);
  }, [garmentSlug, garments, isBlanket]);

  const onBlanketSize = useCallback((code) => {
    if (!isBlanket || !BLANKET_SIZES.some((size) => size.code === code)) return;
    stageRef.current?.setSize(code);
    setActiveBlanketSize(code);
  }, [isBlanket]);

  // ── Tallas ──────────────────────────────────────────────────────────────
  //
  // El input entrega strings. normalizeBreakdown es quien los convierte, y
  // totalUnits lanza si se le pasa algo sin normalizar — ese guardia existe
  // porque antes se concatenaban y un pedido de 12 piezas se cotizaba como 57.
  const onSize = useCallback((size, rawValue) => {
    setRawSizes((prev) => {
      const next = { ...prev, [size]: rawValue };
      try {
        setBreakdown(normalizeBreakdown(next));
        setSizeErrors((errs) => {
          if (errs[size] === undefined) return errs;
          const { [size]: _, ...resto } = errs;
          return resto;
        });
      } catch (err) {
        // ANTES esto era un catch vacío, y era un fallo silencioso de verdad:
        // pegar "1,000" desde Excel hacía que el campo revirtiera al valor
        // anterior sin ningún aviso. El cliente no tenía forma de saber por qué
        // su cantidad "no se guardó" — y en un pedido por volumen eso termina
        // en la cantidad equivocada. Ahora el rechazo se muestra junto al campo.
        setSizeErrors((errs) => ({
          ...errs,
          [size]: err?.code === 'NON_NUMERIC_QTY'
            ? 'Escribe sólo números, sin comas ni puntos.'
            : 'Esa cantidad no es válida.',
        }));
      }
      return next;
    });
  }, []);

  // ── Envío del pedido ────────────────────────────────────────────────────
  //
  // Orden: logo → snapshot → pedido → WhatsApp. Los binarios NUNCA pasan por
  // api/*: se piden URLs firmadas y el PUT va directo a Storage (spec §7.2).
  //
  // El snapshot se genera AQUÍ y no en el servidor porque es literalmente lo
  // que el cliente tiene delante: el mismo canvas que aprobó, no una
  // reconstrucción que podría diferir.
  const onSubmit = useCallback(async () => {
    const stage = stageRef.current;
    if (!stage || !logoImageRef.current?.file) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      const draftId = draftIdRef.current;

      const logoFile = logoImageRef.current.file;
      const logoPath = await subirArchivo({
        kind: 'logo', draftId, blob: logoFile,
        filename: logoFile.name, mime: logoFile.type || 'image/png',
      });

      const variant = garment.variants.find((v) => v.color_hex === colorHex);
      let items;
      if (isBlanket) {
        const requested = BLANKET_SIZES.filter(({ code }) => breakdown[code] > 0);
        const previews = {};
        const transforms = {};
        try {
          for (const [index, size] of requested.entries()) {
            stage.setSize(size.code);
            transforms[size.code] = stage.getTransform();
            const snapshot = await stage.snapshot();
            previews[size.code] = await subirArchivo({
              kind: 'preview', draftId, blob: snapshot,
              itemIndex: index, mime: 'image/png',
            });
          }
        } finally {
          stage.setSize(activeBlanketSize);
        }
        items = buildBlanketItems({ garmentId: garment.id, variantId: variant.id,
          breakdown, originalPath: logoPath, previews, transforms });
      } else {
        // pixelRatio 2 para los previews de prenda y pulsera ya existentes.
        const snapshot = await stage.snapshot({ pixelRatio: 2 });
        const previewPath = await subirArchivo({
          kind: 'preview', draftId, blob: snapshot,
          itemIndex: 0, mime: 'image/png',
        });
        items = [{
          garment_type_id: garment.id,
          garment_variant_id: variant.id,
          technique_id: isBracelet ? null : technique.id,
          size_breakdown: isBracelet ? { U: breakdown.U } : breakdown,
          logo_path: logoPath,
          preview_path: previewPath,
          logo_transform: stage.getTransform(),
        }];
      }
      const res = await fetch('/api/submit-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draftId,
          intentKey: (() => { try { return JSON.parse(sessionStorage.getItem('grafik_studio_access'))?.key; } catch { return null; } })(),
          marketingConsent: (() => { try { return JSON.parse(sessionStorage.getItem('grafik_studio_access'))?.marketingConsent === true; } catch { return false; } })(),
          customer,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw Object.assign(new Error(data.error), { code: data.error });

      const whatsappUrl = construirMensajeWhatsApp({
        data, garment, variant, technique, breakdown, customer,
      });
      setSubmitted({ ...data, whatsappUrl });
      // El folio une este evento con su fila de `orders` (es sólo para mostrar,
      // nunca una credencial: spec §7.8). Nada del cliente viaja aquí.
      //
      // La suma va a mano y NO con totalUnits(): totalUnits LANZA ante algo sin
      // normalizar, y una excepción de la medición justo aquí habría cortado el
      // flujo DESPUÉS de crear el pedido, sin abrir WhatsApp. Medir jamás puede
      // romper un pedido.
      track('studio_submit', { short_code: data.short_code, qty: trackedQty(piezas) });
      // El folio y el token salen de lo que DEVOLVIÓ el servidor, no del cliente.
      const whatsappWindow = window.open(whatsappUrl, '_blank');
      if (whatsappWindow) whatsappWindow.opener = null;
      // Pedido creado y apertura de WhatsApp son dos pasos distintos. Este
      // evento registra la apertura intentada, nunca un mensaje enviado.
      track('studio_whatsapp_click', { short_code: data.short_code });
      // Si el navegador bloquea la pestaña tras las subidas y el fetch,
      // navega en esta pestaña para que el pedido no quede sólo en la BBDD.
      if (!whatsappWindow) window.location.assign(whatsappUrl);
    } catch (err) {
      console.error('[estudio] no se pudo enviar el pedido', err);
      track('studio_error', { where: 'submit', code: safeCode(err?.code, 'SUBMIT_FAILED') });
      setSubmitError({
        code: err?.code ?? 'SUBMIT_FAILED',
        message: 'No pudimos enviar tu pedido. Vuelve a intentarlo o escríbenos por WhatsApp.',
      });
    } finally {
      setSubmitting(false);
    }
  }, [garment, colorHex, technique, breakdown, customer, isBracelet, isBlanket, activeBlanketSize]);

  // canSubmit exige además que el stage esté VIVO y que el logo tenga posición
  // real. Sin eso, un fallo al montar la vista previa dejaba el botón activo
  // con un logo "adjunto" pero sin transform: el pedido habría salido con el
  // logo sin colocar. Es el mismo bug de "el logo queda donde no se imprime",
  // pero a nivel de pedido.
  const canSubmit = Boolean(
    validateBreakdown(breakdown, {
      allowedSizes: garment.allowed_sizes,
      ...(isBracelet ? { minTotal: garment.min_qty } : {}),
    }).valid && piezas > 0 && !Object.keys(sizeErrors).length
    && (!isBracelet || (Object.keys(breakdown).length === 1 && Number.isInteger(breakdown.U) && breakdown.U > 0))
    && logo && !logo.isEmpty && transform
    && !stageBusy && !stageError && stageRef.current
    && customer.name.trim().length >= 2
    && customer.email.includes('@')
    && telefonoValido(customer.phone),
  );

  // Indicador de pasos del header (step-indicator.js): mismos ingredientes
  // que canSubmit, pero por separado — "tallas" se marca lista al cumplir
  // el mínimo de Pulsera o tener una pieza en las otras prendas. Es sólo de lectura: no hay wizard ni pasos que
  // navegar, el configurador entero sigue en una sola pantalla.
  const stepsDone = {
    prenda: true,
    logo: Boolean(logo && !logo.isEmpty && transform),
    tallas: piezas > 0 && (!isBracelet || piezas >= garment.min_qty),
    contacto: customer.name.trim().length >= 2 && customer.email.includes('@') && telefonoValido(customer.phone),
  };
  const blanketQualityInfo = isBlanket && logo && !logo.isVector && transform
    ? blanketQuality(logo.naturalSize, activeBlanketSize, transform) : null;
  useEffect(() => {
    if (blanketQualityInfo && blanketQualityInfo.level !== 'ok') {
      trackOnce('studio_lowres', { level: blanketQualityInfo.level, dpi: blanketQualityInfo.dpi },
        `blanket-lowres:${activeBlanketSize}:${blanketQualityInfo.level}`);
    }
  }, [blanketQualityInfo?.level, activeBlanketSize]);

  // Puente para el gancho de depuración de boot.js. Se publica SIEMPRE (es sólo
  // una referencia interna), pero boot.js sólo lo envuelve en window.__studio
  // cuando la URL trae ?debug=1 — así no hay objeto de depuración accesible en
  // producción. Se reasigna en cada render para que los getters lean estado
  // vivo y no una foto del montaje.
  window.__studioBridge = {
    get stage() { return stageRef.current; },
    garment, colorHex, transform, activeView, stageBusy, logo,
    setColor: setColorHex,
    setGarmentBySlug: setGarmentSlug,
    setView: onView,
    setSize: onSize,
    loadLogoFromFile: onFile,
  };

  // Puntos de montaje fuera de #es-controls (ver estudio/index.html): piezas
  // de UI que conceptualmente pertenecen al canvas, no al sidebar. Se
  // consultan en cada render (getElementById es barato) en vez de guardarse
  // en un ref: estos <div> son estáticos y siempre existen mientras
  // data-state="ready", así que no hace falta más que esto.
  const viewPillMount = document.getElementById('es-view-pill-mount');
  const dropzoneMount = document.getElementById('es-canvas-dropzone-mount');
  const toolbarMount = document.getElementById('es-logo-toolbar-mount');
  const stepsMount = document.getElementById('es-steps-mount');

  return h(Fragment, null,
    stepsMount ? createPortal(h(StepIndicator, { done: stepsDone, bracelet: isBracelet, blanket: isBlanket }), stepsMount) : null,
    viewPillMount
      ? createPortal(
          h(ViewPill, { views: garment.views ?? [], activeView, onView, busy: stageBusy }),
          viewPillMount,
        )
      : null,
    dropzoneMount
      ? createPortal(
          h(CanvasDropzone, {
            visible: !logo,
            imageLabel: isBracelet || isBlanket ? 'imagen' : 'logo',
            busy: stageBusy,
            fileInputRef,
            onFile,
            // Formato de una lista cerrada (¿suben PDF, AI, CDR?), nunca el nombre del archivo.
            onReject: (reason, file) => track('studio_logo_rejected', { reason, ext: rejectedKind(file) }),
          }),
          dropzoneMount,
        )
      : null,
    toolbarMount
      ? createPortal(
          h(Fragment, null,
            h(LogoToolbar, {
              logo, transform, fitScale, busy: stageBusy, openPicker,
              imageLabel: isBracelet || isBlanket ? 'imagen' : 'logo', bracelet: isBracelet,
              blanket: isBlanket,
              onTransform, onFit, onRemove: onRemoveLogo,
            }),
            isBracelet ? h('p', { className: 'es-bracelet-note' },
              'La tira plana y la pulsera cerrada son aproximaciones visuales, no el arte final de impresión.') : null,
            isBlanket ? h('p', { className: 'es-bracelet-note' },
              'Simulación aproximada: los pliegues y el color final pueden variar. Arrastra la imagen para ajustar el recorte de cada medida.') : null,
          ),
          toolbarMount,
        )
      : null,
    stageError
      ? h('p', { className: 'es-logo-alert', role: 'alert' },
          stageError.message, ' ',
          h('a', {
            href: 'https://wa.me/525539014600', target: '_blank', rel: 'noopener',
            'data-event': 'studio_fallback', 'data-where': 'stage',
          }, 'Escríbenos'))
      : null,
    h(PanelPrenda, {
      garments, techniques, garmentSlug, colorHex, techniqueSlug,
      isBracelet, isBlanket,
      onGarment, onColor: setColorHex, onTechnique: setTechniqueSlug,
      busy: stageBusy,
    }),
    isBracelet || isBlanket
      ? h('section', { className: 'es-panel es-panel-logo' },
          h('h2', { className: 'es-panel-title' }, 'Imagen'),
          h('p', { className: 'es-hint' }, logo ? logo.name
            : isBlanket ? 'Sube una imagen para cubrir la frazada.' : 'Sube una imagen para personalizar la pulsera.'),
          logoError ? h('p', { className: 'es-error-text', role: 'alert' }, logoError.message) : null,
          blanketQualityInfo && blanketQualityInfo.level !== 'ok'
            ? h('p', { className: 'es-logo-alert', role: 'alert' },
                `Resolución baja: ${blanketQualityInfo.dpi} dpi en ${activeBlanketSize}. La impresión puede verse pixelada. Sube una imagen más grande o reduce el acercamiento.`)
            : null,
          h('p', { className: 'es-hint' },
            isBlanket ? 'Puedes pedir una o varias medidas con la misma imagen. Cada una guarda su propio recorte.'
              : '¿Necesitas un diseño más específico o usar más imágenes? Envíanos tus archivos por WhatsApp y el equipo de GRAFIK te ayudará a adaptarlos a la pulsera.'))
      : h(PanelLogo, {
      logo, transform, garmentHex: colorHex, logoDominantHex: logo?.dominantHex,
      busy: stageBusy, error: logoError,
      // El área en PÍXELES del canvas (no la fracción) y su ancho real en cm:
      // con esas dos cosas, printQuality traduce la escala del Transformer a
      // los dpi con los que la prenda va a salir de la impresora.
      printArea: resolvePrintArea(garment.print_area, garment.canvas_size || DEFAULT_CANVAS_SIZE),
      printAreaWidthCm: garment.print_area_width_cm,
      fitScale, onReduce: (scale) => onTransform({ scaleX: scale, scaleY: scale }),
      onChangeFile: openPicker,
      // Una vez por nivel y sesión: es "¿le salió alguna vez este aviso?".
      onQualityWarning: (level, dpi) => trackOnce('studio_lowres', { level, dpi }, `lowres:${level}`),
    }),
    h(PanelTallas, {
      allowedSizes: garment.allowed_sizes,
      minTotal: isBracelet ? garment.min_qty : undefined,
      blanket: isBlanket, activeSize: activeBlanketSize, onSelectSize: onBlanketSize,
      breakdown, rawSizes, rawErrors: sizeErrors,
      onChange: onSize,
    }),
    h(PanelResumen, {
      summary: {
        garmentName: garment.name,
        colorName: garment.variants.find((v) => v.color_hex === colorHex)?.color_name ?? '',
        techniqueName: isBracelet ? 'Pendiente de confirmar' : technique.name,
        isBracelet,
        isBlanket,
        breakdown, qty: piezas,
      },
      customer, onCustomer: (k, v) => {
        setCustomer((c) => ({ ...c, [k]: v }));
        document.dispatchEvent(new CustomEvent('gk:customer-change', { detail: { field: k, value: v } }));
      },
      onSubmit, canSubmit, submitting, error: submitError,
      submitted,
    }),
  );
}

/** 10 dígitos tras quitar +52/521 y separadores (mismo criterio que api/_lib/validation.js#isMxPhone). */
function telefonoValido(valor) {
  const d = String(valor ?? '').replace(/\D+/g, '');
  const local = d.length === 12 && d.startsWith('52') ? d.slice(2)
    : d.length === 13 && d.startsWith('521') ? d.slice(3) : d;
  return /^\d{10}$/.test(local);
}

/**
 * Pide una URL firmada y hace el PUT directo a Storage. Devuelve la ruta del
 * objeto, que es lo único que viaja después a /api/submit-quote.
 */
async function subirArchivo({ kind, draftId, blob, filename, itemIndex, mime }) {
  const firma = await fetch('/api/upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, draftId, filename, itemIndex, size: blob.size, mime }),
  });
  const datos = await firma.json();
  if (!firma.ok) throw Object.assign(new Error(datos.error), { code: datos.error });

  const put = await fetch(datos.upload_url, {
    method: 'PUT',
    headers: { 'Content-Type': mime, authorization: `Bearer ${datos.token}` },
    body: blob,
  });
  if (!put.ok) {
    throw Object.assign(new Error(`Storage ${put.status}`), { code: 'UPLOAD_FAILED' });
  }
  return datos.path;
}

/**
 * wa.me no admite adjuntos, así que el mensaje lleva el resumen en texto y una
 * liga a /estudio/pedido/?t=..., donde se ve el preview que el cliente aprobó.
 */
function construirMensajeWhatsApp({ data, garment, variant, technique, breakdown, customer }) {
  const isBracelet = garment.render_type === 'bracelet';
  const isBlanket = garment.render_type === 'blanket';
  const liga = `${location.origin}/estudio/pedido/?t=${data.public_token}`;
  const lineas = [
    `Hola GRAFIK, quiero cotizar mi pedido. (Ref. ${data.short_code})`,
    '',
    `${isBracelet || isBlanket ? 'Producto' : 'Prenda'}: ${garment.name}`,
    `${isBlanket ? 'Material' : 'Color'}: ${variant?.color_name ?? ''}`,
    ...(isBlanket ? [
      ...BLANKET_SIZES.filter(({ code }) => breakdown[code] > 0).map((size) =>
        `${size.name} (${size.widthCm} × ${size.heightCm} cm): ${breakdown[size.code]} ${breakdown[size.code] === 1 ? 'pieza' : 'piezas'} · precio base $${size.priceCents / 100} c/u`),
      'Precios base de referencia; espero la cotización final de GRAFIK.',
    ] : isBracelet ? [`Cantidad: ${breakdown.U ?? 0} piezas`] : [
      `Técnica: ${technique.name}`, `Tallas: ${breakdownToLabel(breakdown)}`]),
    '',
    `Mi diseño: ${liga}`,
    ...(isBracelet ? ['Si necesito añadir archivos, los envío en esta conversación.'] : []),
    '',
    `Soy ${customer.name.trim()}.`,
    `Correo: ${customer.email.trim()}`,
    `WhatsApp: ${customer.phone.trim()}`,
  ];
  return `https://wa.me/525539014600?text=${encodeURIComponent(lineas.join('\n'))}`;
}
