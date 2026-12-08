import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const leer = (r) => readFileSync(`${RAIZ}${r}`, 'utf8');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const INDEX = leer('index.html');
const fechaJsonLd = INDEX.match(/"dateModified":\s*"(\d{4}-\d{2}-\d{2})"/)[1];

describe('Frescura: la fecha de actualización cuadra en todos los lugares', () => {
  it('JSON-LD, <time> del SSR y <time> del footer de index.html son la misma fecha', () => {
    const times = [...INDEX.matchAll(/<time (?:datetime|dateTime)="(\d{4}-\d{2}-\d{2})"/g)].map((m) => m[1]);
    expect(times.length).toBeGreaterThanOrEqual(2);
    for (const t of times) expect(t).toBe(fechaJsonLd);
  });

  it('el texto visible del SSR nombra el mismo mes y año', () => {
    const [y, m] = fechaJsonLd.split('-');
    const texto = INDEX.match(/<time datetime="[^"]+">Actualizado: ([^<]+)<\/time>/)[1];
    expect(texto).toBe(`${MESES[+m - 1]} de ${y}`);
  });

  it('el lastmod de "/" en sitemap.xml es esa fecha', () => {
    const sitemap = leer('sitemap.xml');
    const lastmod = sitemap.match(/<loc>https:\/\/www\.grafik\.mx\/<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/)[1];
    expect(lastmod).toBe(fechaJsonLd);
  });

  it('las 3 fechas de llms.txt / llms-full.txt son esa fecha', () => {
    const fechas = [
      ...leer('llms.txt').matchAll(/Última actualización:\*{0,2}\s*(\d{4}-\d{2}-\d{2})/g),
      ...leer('llms-full.txt').matchAll(/Última actualización:\*{0,2}\s*(\d{4}-\d{2}-\d{2})/g),
    ].map((m) => m[1]);
    expect(fechas).toHaveLength(3);
    for (const f of fechas) expect(f).toBe(fechaJsonLd);
  });
});
