import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const HTML = readFileSync(`${RAIZ}index.html`, 'utf8');
const bloque = HTML.slice(HTML.indexOf('const HERO_PHOTOS = {'), HTML.indexOf('const HERO_FLIP_MS'));
const fotos = [...bloque.matchAll(/\{ base: "([^"]+)"[^}]*?tag: "([^"]+)", alt: "([^"]+)"/g)].map((m) => ({ base: m[1], tag: m[2], alt: m[3] }));

describe('hero de la landing — fotos que rotan', () => {
  it('hay 4 lugares × 2 fotos, y la primera de cada lugar sigue siendo la original', () => {
    expect(fotos).toHaveLength(8);
    expect(fotos.map((f) => f.base).filter((_, i) => i % 2 === 0)).toEqual([
      '/assets/hero/brazaletes-morelos', '/assets/hero/figura-coroplast-just-married',
      '/assets/hero/boletos-texmola', '/assets/hero/brazaletes-toluca',
    ]);
  });

  it('cada foto tiene AVIF y JPG en tamaño completo y -640', () => {
    for (const { base } of fotos) {
      for (const ext of ['.avif', '.jpg', '-640.avif', '-640.jpg']) {
        expect(existsSync(`${RAIZ}${base.slice(1)}${ext}`), base + ext).toBe(true);
      }
    }
  });

  it('las ilustraciones de coroplast se etiquetan como tales (no son trabajos entregados)', () => {
    const ilus = fotos.filter((f) => /cafe-croissant|hombre-helado/.test(f.base));
    expect(ilus).toHaveLength(2);
    for (const f of ilus) {
      expect(f.tag).toContain('Ilustración');
      expect(f.alt).toContain('Ilustración de concepto');
    }
  });

  it('el rótulo del collage ya no afirma que todo son trabajos reales', () => {
    expect(HTML).toContain('Trabajos e ideas · GRAFIK');
    expect(HTML).not.toContain('Trabajos reales · Producidos por GRAFIK');
  });

  it('la segunda foto solo se carga al armar el collage, y la rotación respeta prefers-reduced-motion', () => {
    expect(HTML).toContain('(i === 0 || armed)');
    expect(HTML).toMatch(/prefers-reduced-motion: reduce\)'\)\.matches\) return;/);
    expect(readFileSync(`${RAIZ}styles.css`, 'utf8')).toMatch(/prefers-reduced-motion: reduce\) \{[\s\S]*?\.cp-slide \{ transition: none; \}/);
  });
});
