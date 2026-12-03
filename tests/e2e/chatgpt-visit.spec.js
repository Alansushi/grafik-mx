import { test, expect } from '@playwright/test';

// Visitas que llegan desde ChatGPT (utm_source=chatgpt.com): el mensaje de
// WhatsApp lo indica y, en móvil, la burbuja del botón flotante sale antes.
// Cualquier otra visita conserva el comportamiento de siempre. Sin red real:
// sólo la landing local; el reloj se controla para no depender de la carga.

const MOVIL = (page) => page.viewportSize().width <= 640;

async function abrir(page, query = '') {
  await page.clock.install();
  await page.goto(`/${query}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.floating-wa')).toBeVisible({ timeout: 20_000 });
  // Fija el reloj apenas monta React: los temporizadores ya están armados.
  const ahora = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(ahora + 50);
}

const mensaje = async (page, selector) =>
  new URL(await page.locator(selector).first().getAttribute('href')).searchParams.get('text');

test('con utm_source=chatgpt.com el mensaje de WhatsApp indica el origen y conserva la referencia', async ({ page }) => {
  await abrir(page, '?utm_source=chatgpt.com');
  for (const cta of ['hero', 'floating']) {
    const text = await mensaje(page, `[data-cta="${cta}"]`);
    expect(text).toContain('vi su sitio en ChatGPT');
    expect(text).toMatch(/\(Ref\. GW-[0-9A-F]{6}\)$/);
  }
});

test('sin ese origen el mensaje y la burbuja no cambian', async ({ page }) => {
  await abrir(page);
  expect(await mensaje(page, '[data-cta="floating"]')).not.toContain('ChatGPT');
  await page.clock.runFor(2500);
  await expect(page.locator('.wa-bubble')).toHaveCount(0);
  await page.clock.runFor(2000);
  await expect(page.locator('.wa-bubble')).toBeVisible();
});

test('en móvil la burbuja de una visita de ChatGPT sale antes y dura más', async ({ page }) => {
  await abrir(page, '?utm_source=chatgpt.com');
  await page.clock.runFor(2000);
  if (MOVIL(page)) {
    await expect(page.locator('.wa-bubble')).toBeVisible();
    await page.clock.runFor(8000);
    await expect(page.locator('.wa-bubble')).toBeVisible();
    await page.clock.runFor(2000);
    await expect(page.locator('.wa-bubble')).toHaveCount(0);
  } else {
    // En escritorio el calendario no cambia: sale a los 4 s.
    await expect(page.locator('.wa-bubble')).toHaveCount(0);
    await page.clock.runFor(2500);
    await expect(page.locator('.wa-bubble')).toBeVisible();
  }
});

test('el botón flotante y el hero conservan su cta_id', async ({ page }) => {
  await abrir(page, '?utm_source=chatgpt.com');
  await expect(page.locator('a[data-cta="floating"]')).toHaveCount(1);
  await expect(page.locator('a[data-cta="hero"]')).toHaveCount(1);
});
