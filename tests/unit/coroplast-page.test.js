import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const leer = (r) => readFileSync(`${RAIZ}${r}`, 'utf8');
const HTML = leer('coroplast/index.html');
const LD = JSON.parse(HTML.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/)[1]);
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&amp;/g, '&');

describe('/coroplast/ — SEO y estructura', () => {
  it('canonical y og:url usan el host www, y no queda ningún apex', () => {
    expect(HTML).toContain('<link rel="canonical" href="https://www.grafik.mx/coroplast/">');
    expect(HTML).toContain('<meta property="og:url" content="https://www.grafik.mx/coroplast/">');
    expect(HTML).not.toMatch(/https:\/\/grafik\.mx/);
  });

  it('un solo h1 y sin saltos de nivel (h1 → h2)', () => {
    const niveles = [...HTML.matchAll(/<h([1-6])\b/g)].map((m) => +m[1]);
    expect(niveles.filter((n) => n === 1)).toHaveLength(1);
    for (let i = 1; i < niveles.length; i++) expect(niveles[i] - niveles[i - 1]).toBeLessThanOrEqual(1);
  });

  it('title ~50-60 y description ~150-160 caracteres', () => {
    const t = HTML.match(/<title>([^<]+)<\/title>/)[1];
    const d = HTML.match(/<meta name="description" content="([^"]+)"/)[1];
    expect(t.length).toBeGreaterThanOrEqual(45);
    expect(t.length).toBeLessThanOrEqual(62);
    expect(d.length).toBeGreaterThanOrEqual(140);
    expect(d.length).toBeLessThanOrEqual(165);
  });

  it('el FAQPage JSON-LD dice exactamente lo mismo que el FAQ visible', () => {
    const faq = LD['@graph'].find((n) => n['@type'] === 'FAQPage');
    const visibles = [...HTML.matchAll(/<summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p>/g)].map((m) => [decode(m[1]), decode(m[2])]);
    expect(visibles.length).toBe(faq.mainEntity.length);
    faq.mainEntity.forEach((q, i) => {
      expect(q.name).toBe(visibles[i][0]);
      expect(q.acceptedAnswer.text).toBe(visibles[i][1]);
    });
  });

  it('el aviso sigue diciendo "ilustraciones de concepto" sin la frase "no son trabajos entregados"', () => {
    const nota = HTML.match(/<p class="cp-note"[^>]*>([\s\S]*?)<\/p>/)[1];
    expect(nota).toContain('ilustraciones de concepto');
    expect(nota).not.toContain('no son trabajos entregados');
  });

  it('no inventa datos: sin aggregateRating, priceRange, dirección, ImageGallery ni "trabajos realizados"', () => {
    const json = JSON.stringify(LD);
    for (const prohibido of ['aggregateRating', 'priceRange', 'PostalAddress', 'ImageGallery', '"review"']) expect(json).not.toContain(prohibido);
    expect(HTML.toLowerCase()).not.toContain('trabajos realizados');
  });
});

describe('/coroplast/ — imágenes', () => {
  const imgs = [...HTML.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((t) => t.includes('/assets/coroplast/'));

  it('usa las 12 ilustraciones únicas, cada una con width, height y alt', () => {
    expect(imgs).toHaveLength(13); // 12 + la repetida del hero (eager)
    expect(new Set(imgs.map((t) => t.match(/src="([^"]+)"/)[1])).size).toBe(12);
    for (const t of imgs) {
      expect(t).toMatch(/width="\d+"/);
      expect(t).toMatch(/height="\d+"/);
      expect(t).toMatch(/alt="[^"]{20,}"/);
      expect(t).toContain('Ilustración de concepto');
    }
  });

  it('todos los archivos existen (JPG completo, thumb JPG y thumb AVIF)', () => {
    const slugs = new Set(imgs.map((t) => t.match(/thumb\/([a-z0-9-]+)\.jpg/)[1]));
    for (const s of slugs) {
      for (const f of [`assets/coroplast/${s}.jpg`, `assets/coroplast/thumb/${s}.jpg`, `assets/coroplast/thumb/${s}.avif`]) {
        expect(existsSync(`${RAIZ}${f}`), f).toBe(true);
      }
    }
  });

  it('los giros están segmentados: 4 secciones con id propio', () => {
    for (const g of ['cafeterias', 'heladerias', 'bebidas', 'comida']) expect(HTML).toContain(`<section id="coroplast-${g}"`);
  });
});

describe('/coroplast/ — enlazado, sitemap y medición', () => {
  it('todo data-cta es un enlace wa.me al número de CONFIG y carga los 3 scripts de analítica', () => {
    const enlaces = [...HTML.matchAll(/<a\b[^>]*data-cta="([a-z-]+)"[^>]*>/g)];
    expect(enlaces.length).toBe(8);
    for (const [tag, id] of enlaces) expect(tag, id).toContain('href="https://wa.me/525539014600?text=');
    for (const src of ['/vercel-analytics.js', '/_vercel/insights/script.js', '/analytics.js']) expect(HTML).toContain(`src="${src}"`);
  });

  it('todos los mensajes de WhatsApp son específicos de coroplast y traen campos para ordenar la cotización', () => {
    const urls = [...HTML.matchAll(/href="(https:\/\/wa\.me\/525539014600\?text=[^"]+)"/g)].map((m) => m[1]);
    expect(urls.length).toBe(8);
    for (const u of urls) {
      const texto = decodeURIComponent(new URL(u).searchParams.get('text'));
      expect(texto.toLowerCase(), texto).toContain('coroplast');
    }
    const hero = decodeURIComponent(HTML.match(/data-cta="coroplast-hero" href="[^"?]+\?text=([^"]+)"/)[1]);
    for (const campo of ['Giro de mi negocio', 'Cantidad aproximada', 'Fecha en que lo necesito']) expect(hero).toContain(campo);
  });

  it('el botón flotante de WhatsApp existe y mide con coroplast-flotante', () => {
    expect(HTML).toMatch(/<a class="floating-wa"[^>]*data-cta="coroplast-flotante"/);
    expect(HTML).toContain('/defs.svg#i-wa');
  });

  it('el hero usa el texto nuevo, en dos columnas, y la definición de entidad sigue en la página', () => {
    expect(HTML).toContain('Convierte a tus clientes en protagonistas de tu publicidad.');
    expect(HTML).toContain('class="cp-wrap cp-hero-grid"');
    expect(HTML).toContain('GRAFIK es una imprenta y agencia de publicidad en Ciudad de México');
    expect(HTML.indexOf('cp-hero-text')).toBeLessThan(HTML.indexOf('class="cp-hero-img"'));
  });

  it('la sección de 2 fotos usa cuadrícula ancha y el hero anima su foto respetando prefers-reduced-motion', () => {
    const comida = HTML.slice(HTML.indexOf('<section id="coroplast-comida"'));
    expect(comida.slice(0, comida.indexOf('</section>'))).toContain('class="cp-grid cp-grid--duo"');
    const css = leer('coroplast/coroplast.css');
    expect(css).toContain('@keyframes cp-float');
    expect(css).toContain('@keyframes cp-glow');
    expect(css).toMatch(/prefers-reduced-motion:reduce\)\{[^}]*\.cp-hero-img \.cp-fig[^}]*animation:none/);
  });

  it('heladerías: 2 fotos grandes (sin la de vasos Frosty) y su foto retirada ya no está publicada', () => {
    const sec = HTML.slice(HTML.indexOf('<section id="coroplast-heladerias"'));
    const cuerpo = sec.slice(0, sec.indexOf('</section>'));
    expect(cuerpo).toContain('class="cp-grid cp-grid--duo" style="--box:658/720"');
    expect([...cuerpo.matchAll(/<figure class="cp-fig"/g)]).toHaveLength(2);
    expect(HTML).not.toContain('helados-artesanales');
    expect(leer('sitemap.xml')).not.toContain('helados-artesanales');
    expect(existsSync(`${RAIZ}assets/coroplast/helados-artesanales.jpg`)).toBe(false);
    // La imagen llena la caja y object-fit:contain la ajusta: así la foto vertical no se recorta (max-height:100% no resuelve con aspect-ratio).
    expect(leer('coroplast/coroplast.css')).toMatch(/\.cp-grid--duo \.cp-fig img\{position:absolute;inset:0;width:100%;height:100%/);
  });

  it('el sitemap incluye /coroplast/ y las 12 imágenes', () => {
    const sm = leer('sitemap.xml');
    expect(sm).toContain('<loc>https://www.grafik.mx/coroplast/</loc>');
    expect([...sm.matchAll(/assets\/coroplast\/[a-z0-9-]+\.jpg/g)]).toHaveLength(12);
  });

  it('la landing, el SSR, la Offer y llms*.txt enlazan a /coroplast/', () => {
    const idx = leer('index.html');
    expect(idx).toContain('href: "/coroplast/"');
    expect(idx).toContain('<a href="/coroplast/">');
    expect(idx).toContain('"url": "https://www.grafik.mx/coroplast/"');
    expect(leer('llms.txt')).toContain('https://www.grafik.mx/coroplast/');
    expect(leer('llms-full.txt')).toContain('https://www.grafik.mx/coroplast/');
  });
});
