// estudio/boot.js — arranque del configurador.
//
// Responsabilidad acotada: comprobar que Konva llegó, pedir el catálogo y
// montar la app de React. Nada más. Toda la interfaz y el estado viven en
// estudio/ui/studio-app.js, y el stage de Konva lo construye esa app (porque
// depende de qué prenda esté elegida, y eso cambia).
//
// ESM nativo sin Babel. El estudio usa `h` (React.createElement) en vez de JSX
// — el razonamiento está en estudio/ui/react.js.

import { React, ReactDOM } from './ui/react.js';
import { StudioApp } from './ui/studio-app.js';
import { trackOnce } from './ui/track.js';

const els = {
  app: document.getElementById('es-app'),
  stage: document.getElementById('es-stage'),
  controls: document.getElementById('es-controls'),
};

boot().catch((err) => {
  // Cualquier fallo no previsto también debe degradar con un mensaje: nunca una
  // consola muda y un canvas en blanco.
  console.error('[estudio] fallo inesperado al iniciar el configurador', err);
  setState('catalog-error');
});

async function boot() {
  // Si Konva no cargó, el script inline de index.html ya pintó el aviso (corre
  // en DOMContentLoaded, antes que este módulo). Aquí sólo se corta para no
  // pedir el catálogo si de todos modos no hay dónde dibujar.
  if (typeof window.Konva === 'undefined') return;

  void requestAccess();

  const catalog = await fetchCatalog();
  if (!catalog) return; // fetchCatalog ya dejó la página en estado de error

  if (!catalog.garments[0]?.variants?.[0] || !catalog.techniques?.[0]) {
    console.error('[estudio] el catálogo no trae prendas, colores o técnicas utilizables', catalog);
    setState('catalog-error');
    return;
  }

  const root = ReactDOM.createRoot(els.controls);
  root.render(React.createElement(StudioApp, { catalog, stageContainer: els.stage }));

  setState('ready');
  revealMobilePreview();
  maybeExposeDebugHook(catalog);

  // El evento se dispara tras el primer render. Los tests esperan por
  // window.__studio, que es más preciso, pero esto deja un gancho para
  // cualquier integración futura que sólo necesite saber que ya arrancó.
  queueMicrotask(() => document.dispatchEvent(new CustomEvent('gk:ready')));
}

async function requestAccess() {
  let enabled = false;
  try {
    const response = await fetch('/api/quote-intent');
    const data = response.ok ? await response.json() : {};
    enabled = response.ok ? data.enabled === true : true;
  } catch { enabled = true; /* Sin red, permite capturar en la pestaña. */ }
  if (!enabled) return;
  const storageKey = 'grafik_studio_access';
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null'); } catch { saved = null; }

  const gate = document.getElementById('es-access');
  const form = document.getElementById('es-access-form');
  const error = document.getElementById('es-access-error');
  const fields = ['name', 'email', 'phone'].map((field) => document.getElementById(`es-access-${field}`));
  const consent = document.getElementById('es-access-consent');
  const draft = saved?.key ? saved : { key: crypto.randomUUID(), name: '', email: '', phone: '', marketingConsent: false, pending: false };
  // El catálogo puede montar el resumen antes de que responda la consulta de
  // captura. En ese intervalo el usuario ya pudo escribir allí.
  for (const field of ['name', 'email', 'phone']) {
    const summaryInput = document.getElementById(`es-customer-${field}`);
    if (summaryInput && draft[field] !== summaryInput.value) {
      draft[field] = summaryInput.value;
      draft.pending = true;
    }
  }
  fields.forEach((field, i) => { field.value = draft[['name', 'email', 'phone'][i]] || ''; });
  consent.checked = draft.marketingConsent === true;
  sessionStorage.setItem(storageKey, JSON.stringify(draft));
  let timer;
  let writing = null;
  let dirty = false;
  const persist = () => {
    [draft.name, draft.email, draft.phone] = fields.map((field) => field.value);
    draft.marketingConsent = consent.checked;
    draft.pending = true;
    sessionStorage.setItem(storageKey, JSON.stringify(draft));
    document.dispatchEvent(new CustomEvent('gk:access-change', { detail: { name: draft.name, email: draft.email, phone: draft.phone } }));
  };
  const flush = async () => {
    clearTimeout(timer);
    if (![draft.name, draft.email, draft.phone].some(Boolean)) return;
    dirty = true;
    if (writing) return writing;
    writing = (async () => {
      while (dirty) {
        dirty = false;
        const snapshot = { ...draft };
        try {
          await saveDraft(snapshot);
          if (snapshot.name === draft.name && snapshot.email === draft.email && snapshot.phone === draft.phone && snapshot.marketingConsent === draft.marketingConsent) {
            draft.pending = false;
            sessionStorage.setItem(storageKey, JSON.stringify(draft));
          }
          error.hidden = true;
          trackOnce('studio_access', { step: 'saved' }, 'access:saved');
        } catch {
          error.hidden = false;
          trackOnce('studio_access', { step: 'error' }, 'access:error');
          timer = setTimeout(() => void flush(), 5000);
          break;
        }
      }
    })().finally(() => { writing = null; });
    return writing;
  };
  for (const field of [...fields, consent]) {
    field.addEventListener('input', () => {
      persist();
      if ([draft.name, draft.email, draft.phone].some(Boolean))
        trackOnce('studio_access', { step: 'started' }, 'access:started');
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), 450);
    });
    field.addEventListener('change', () => { persist(); void flush(); });
    field.addEventListener('blur', () => { persist(); void flush(); });
  }
  document.addEventListener('gk:customer-change', (event) => {
    const { field, value } = event.detail;
    const input = document.getElementById(`es-access-${field}`);
    if (!input) return;
    input.value = value;
    persist();
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), 450);
  });
  const close = () => { gate.hidden = true; void flush(); };
  document.getElementById('es-access-close').addEventListener('click', close);
  form.addEventListener('submit', (event) => { event.preventDefault(); persist(); close(); });
  if (draft.pending && [draft.name, draft.email, draft.phone].some(Boolean)) void flush();
  if (!saved?.key) {
    gate.hidden = false;
    trackOnce('studio_access', { step: 'view' }, 'access:view');
    revealMobilePreview();
  }
}

function revealMobilePreview() {
  if (innerWidth > 640 || els.app.dataset.state !== 'ready' || document.getElementById('es-access').hidden) return;
  requestAnimationFrame(() => els.stage.scrollIntoView({ block: 'start' }));
}

async function saveDraft(draft) {
  let ctx = {};
  try { ctx = JSON.parse(sessionStorage.getItem('grafik_ctx') || '{}'); } catch { /* sin atribución */ }
  const response = await fetch('/api/quote-intent', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: draft.key, action: 'start', channel: 'estudio',
      name: draft.name, email: draft.email, phone: draft.phone,
      analyticsSid: sessionStorage.getItem('grafik_sid'),
      marketingConsent: draft.marketingConsent,
      utmSource: ctx.utm_source, utmMedium: ctx.utm_medium,
      utmCampaign: ctx.utm_campaign, referrerHost: ctx.referrer_host,
      device: innerWidth < 640 ? 'mobile' : innerWidth < 960 ? 'tablet' : 'desktop' }),
  });
  if (!response.ok) throw new Error('access save failed');
}

async function fetchCatalog() {
  try {
    const res = await fetch('/api/catalog');
    if (!res.ok) throw new Error(`respuesta ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data?.garments) || data.garments.length === 0) {
      throw new Error('el catálogo no trae garments');
    }
    return data;
  } catch (err) {
    // Camino esperado al servir el repo sin backend: /api/catalog no existe en
    // un `python3 -m http.server`. Va a consola para depurar, pero la UI nunca
    // se queda en blanco.
    console.error('[estudio] no se pudo cargar /api/catalog', err);
    setState('catalog-error');
    return null;
  }
}

/** Único punto que cambia el estado visible (ver los [data-state] de studio.css). */
function setState(name) {
  els.app.dataset.state = name;
  // Un estado de error es un cliente que no pudo ni empezar: es lo que más
  // importa medir. `ready` da además el tiempo hasta poder usarlo (t_ms).
  if (name === 'ready') trackOnce('studio_ready');
  else if (name === 'catalog-error') trackOnce('studio_error', { where: 'catalog' }, 'error:catalog');
}

/**
 * Gancho de pruebas (spec §3.5). Se publica ÚNICAMENTE con `?debug=1`.
 *
 * Ahora que el estado vive en React, el hook no puede leerlo directamente: la
 * app se registra a sí misma en `window.__studioBridge` al montarse, y esto lo
 * envuelve. Los getters van contra el puente vivo, así que un test lee el
 * estado actual y no una foto del arranque.
 */
function maybeExposeDebugHook(catalog) {
  if (new URLSearchParams(location.search).get('debug') !== '1') return;
  window.__studio = {
    get stage() { return window.__studioBridge?.stage ?? null; },
    get catalog() { return catalog; },
    get garment() { return window.__studioBridge?.garment ?? null; },
    get colorHex() { return window.__studioBridge?.colorHex ?? null; },
    get transform() { return window.__studioBridge?.transform ?? null; },
    get activeView() { return window.__studioBridge?.activeView ?? null; },
    get stageBusy() { return window.__studioBridge?.stageBusy ?? true; },
    setColor: (hex) => window.__studioBridge?.setColor(hex),
    setGarmentBySlug: (slug) => window.__studioBridge?.setGarmentBySlug(slug),
    setView: (slug) => window.__studioBridge?.setView(slug),
    setSize: (talla, valor) => window.__studioBridge?.setSize(talla, valor),
    loadLogoFromFile: (file) => window.__studioBridge?.loadLogoFromFile(file),
  };
}
