import { test, expect } from '@playwright/test';

test('shared catalog request saves only after API success and supports retry', async ({ page }) => {
  let attempts = 0;
  let savedBody;
  await page.route('**/api/quote-intent', async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === 'start') return route.fulfill({status:200,contentType:'application/json',body:'{"saved":true,"completed":false}'});
    attempts++;
    savedBody = body;
    return route.fulfill({status: attempts === 1 ? 502 : 200,contentType:'application/json',
      body: attempts === 1 ? '{"error":"SAVE_FAILED"}' : '{"saved":true,"completed":true,"folio":"GQ-ABCDEF0123"}'});
  });
  await page.goto('/catalogos/navidad-2026/?p=26');
  await expect(page.locator('#reader-page-label')).toContainText('Página 26');
  await page.getByRole('button', { name: 'Añadir Cutters' }).click();
  await page.goto('/catalogos/agendas-2027/?p=2');
  await page.getByRole('button', { name: /Añadir Agenda Semanal Luxemburgo Ejecutiva 2027/ }).click();
  await page.locator('#open-quote').click();
  await expect(page.locator('#cart-items')).toContainText('Cutters');
  await expect(page.locator('#cart-items')).toContainText('ASLE2027');
  await page.locator('[name=name]').fill('Ana Ruiz');
  await page.locator('[name=phone]').fill('5512345678');
  await page.locator('[name=buyerType]').selectOption('empresa');
  await page.locator('[name=intendedUse]').fill('Regalo para clientes');
  await page.locator('[name=personalization]').fill('Logotipo a un color');
  await page.locator('[name=requiredDate]').fill('2026-12-10');
  await page.locator('#save-quote').click();
  await expect(page.locator('#quote-status')).toContainText('No se pudo guardar');
  await expect(page.locator('#saved-actions')).toBeHidden();
  await page.locator('#save-quote').click();
  await expect(page.locator('#quote-status')).toContainText('Solicitud guardada');
  await expect(page.locator('#saved-actions')).toBeVisible();
  expect(savedBody.items).toHaveLength(2);
  expect(savedBody.email).toBe('');
  expect(savedBody.phone).toBe('5512345678');
  await expect(page.locator('#catalog-whatsapp')).toHaveAttribute('href', /GQ-ABCDEF/);
  expect(decodeURIComponent(new URL(await page.locator('#catalog-whatsapp').getAttribute('href')).searchParams.get('text'))).not.toContain('GQ-ABCDEF0123');
  await expect(page.locator('#quote-status')).toContainText('GQ-ABCDEF');
  await expect(page.locator('#quote-status')).not.toContainText('GQ-ABCDEF0123');
  await page.evaluate(() => document.getElementById('catalog-whatsapp').addEventListener('click', (event) => event.preventDefault()));
  await page.locator('#catalog-whatsapp').click();
  await expect(page.locator('#catalog-whatsapp')).not.toHaveAttribute('href', /GW-/);
  const originalKey = savedBody.key;
  await page.reload();
  await page.locator('#open-quote').click();
  await expect(page.locator('#quote-status')).toContainText('Solicitud guardada');
  await expect(page.locator('#quote-status')).toContainText('GQ-ABCDEF');
  await expect(page.locator('#quote-status')).not.toContainText('GQ-ABCDEF0123');
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('grafik_catalog_draft_v1'))).folio).toBe('GQ-ABCDEF0123');
  await page.locator('#cart-items [data-qty]').first().fill('21');
  await page.locator('#cart-items [data-qty]').first().blur();
  await expect(page.locator('#saved-actions')).toBeHidden();
  await page.locator('[name=name]').fill('Ana Ruiz');
  await page.locator('[name=phone]').fill('5512345678');
  await page.locator('[name=buyerType]').selectOption('empresa');
  await page.locator('[name=intendedUse]').fill('Regalo para clientes');
  await page.locator('[name=requiredDate]').fill('2026-12-10');
  await page.locator('#save-quote').click();
  await expect(page.locator('#quote-status')).toContainText('Solicitud guardada');
  expect(savedBody.key).not.toBe(originalKey);
  expect(savedBody.items[0].quantity).toBe(21);
});

test('reader search, original numbering and mobile spread halves', async ({ page, isMobile }) => {
  await page.goto('/catalogos/navidad-2026/?p=55');
  await page.locator('#page-next').click();
  await expect(page.locator('#reader-page-label')).toContainText('Página 57');
  await page.locator('#sku-search').fill('A2786');
  await expect(page.locator('#search-results a')).toHaveCount(2);
  await page.locator('#search-results a').first().click();
  await expect(page.locator('#reader-page-label')).toContainText('Página 26');
  await page.goto('/catalogos/agendas-2027/?p=2');
  if (isMobile) {
    await expect(page.locator('#reader-stage')).toHaveAttribute('data-side', 'left');
    await page.locator('#page-next').click();
    await expect(page.locator('#reader-stage')).toHaveAttribute('data-side', 'right');
    await expect(page.locator('#reader-page-label')).toContainText('Página 2');
    await page.locator('#page-next').click();
    await expect(page.locator('#reader-page-label')).toContainText('Página 3');
  } else {
    await page.locator('#page-next').click();
    await expect(page.locator('#reader-page-label')).toContainText('Página 3');
  }
});

test('email request autosaves its draft and finishes with the same key', async ({ page }) => {
  const calls = [];
  await page.route('**/api/quote-intent', async (route) => {
    const body = route.request().postDataJSON();
    calls.push(body);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      saved: true, completed: body.action === 'complete', folio: body.action === 'complete' ? 'GQ-ABCDEF0123' : undefined,
    }) });
  });
  await page.goto('/catalogos/agendas-2027/?p=2');
  await page.getByRole('button', { name: /Añadir Agenda Semanal Luxemburgo Ejecutiva 2027/ }).click();
  await page.locator('#open-quote').click();
  await page.locator('[name=name]').fill('Ana Ruiz');
  await page.locator('[name=email]').fill('ana@example.com');
  await page.locator('[name=email]').blur();
  await expect.poll(() => calls.some((call) => call.action === 'start')).toBe(true);
  await page.locator('[name=buyerType]').selectOption('empresa');
  await page.locator('[name=intendedUse]').fill('Agenda para equipo');
  await page.locator('[name=requiredDate]').fill('2026-12-10');
  await page.locator('#save-quote').click();
  await expect(page.locator('#quote-status')).toContainText('Solicitud guardada');
  expect(calls.map((call) => call.action)).toEqual(['start', 'complete']);
  expect(calls[0].key).toBe(calls[1].key);
  expect(calls[1].email).toBe('ana@example.com');
});

test('a saved historical catalog request still opens WhatsApp with the short reference', async ({ page }) => {
  await page.addInitScript(() => {
    if (!location.pathname.startsWith('/catalogos/')) return;
    localStorage.setItem('grafik_catalog_draft_v1', JSON.stringify({
      key: '0cde0a1e-e50a-4efc-8298-77d6b88f0061', completed: true,
      folio: 'GQ-ABCDEF0123456789',
      waHref: 'https://wa.me/525539014600?text=Hola%20GRAFIK%2C%20guard%C3%A9%20la%20solicitud%20GQ-ABCDEF0123456789.',
    }));
  });
  await page.goto('/catalogos/agendas-2027/');
  await page.locator('#open-quote').click();
  const message = new URL(await page.locator('#catalog-whatsapp').getAttribute('href')).searchParams.get('text');
  expect(message).toContain('GQ-ABCDEF');
  expect(message).not.toContain('GQ-ABCDEF0123456789');
  await expect(page.locator('#quote-status')).toContainText('GQ-ABCDEF');
});

test('without JavaScript a SKU link opens its original sheet in the HTML index', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/catalogos/navidad-2026/');
  await expect(page.locator('.all-pages')).not.toHaveAttribute('open');
  await page.locator('.all-pages summary').click();
  await page.getByRole('link', { name: 'Cutters A2786' }).click();
  await expect(page).toHaveURL(/p=26&sku=A2786#pagina-26$/);
  await expect(page.locator('#pagina-26')).toBeInViewport();
  await context.close();
});

test('send list uses the form; help opens a separate GW folio without list data', async ({ page }) => {
  const requests = [];
  await page.addInitScript(() => {
    window.grafikAnalyticsConfig = { force: true };
    navigator.sendBeacon = () => false;
  });
  await page.route('**/api/track', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.events) requests.push(body);
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/catalogos/navidad-2026/');
  await page.locator('#send-list').click();
  await expect(page.locator('#quote-dialog')).toBeVisible();
  await page.locator('#close-quote').click();
  const preparedMessage = new URL(await page.locator('#catalog-help').getAttribute('href')).searchParams.get('text');
  expect(preparedMessage).toMatch(/Ref\. GW-[0-9A-F]{6}/);
  await page.locator('#catalog-help').evaluate((link) => {
    link.addEventListener('click', (event) => event.preventDefault());
    link.addEventListener('auxclick', (event) => event.preventDefault());
  });
  await page.locator('#catalog-help').click();
  const href = await page.locator('#catalog-help').getAttribute('href');
  const helpMessage = new URL(href).searchParams.get('text');
  expect(helpMessage).toMatch(/ayuda con los catálogos.*Ref\. GW-[0-9A-F]{6}/i);
  expect(helpMessage).not.toMatch(/GW-[0-9A-F]{10}/);
  expect(href).not.toContain('A2786');
  await expect.poll(() => requests.some((body) => body.events.some((event) => event.name === 'catalog_help_click'))).toBe(true);
  const help = requests.flatMap((body) => body.events).find((event) => event.name === 'catalog_help_click');
  expect(help.props).toEqual({ folio: expect.stringMatching(/^GW-[0-9A-F]{10}$/) });
  expect(helpMessage).toContain(`GW-${help.props.folio.slice(3, 9)}`);
  expect(requests.flatMap((body) => body.events).filter((event) => event.name === 'direct_whatsapp_click')).toHaveLength(0);
  await page.locator('#catalog-help').click({ button: 'middle' });
  await expect.poll(() => requests.flatMap((body) => body.events).filter((event) => event.name === 'catalog_help_click').length).toBe(2);
  const middle = requests.flatMap((body) => body.events).filter((event) => event.name === 'catalog_help_click')[1];
  const middleMessage = new URL(await page.locator('#catalog-help').getAttribute('href')).searchParams.get('text');
  expect(middleMessage).toContain(`GW-${middle.props.folio.slice(3, 9)}`);
  expect(requests.flatMap((body) => body.events).filter((event) => event.name === 'direct_whatsapp_click')).toHaveLength(0);
});

test('page reference thumbnails wait until the native section opens', async ({ page }) => {
  const requested = [];
  page.on('request', (request) => { if (request.url().includes('/previews/04.webp')) requested.push(request.url()); });
  await page.goto('/catalogos/navidad-2026/?p=26');
  await expect(page.locator('.all-pages')).not.toHaveAttribute('open');
  expect(requested).toHaveLength(0);
  await expect(page.locator('.all-pages img[data-src]')).toHaveCount(56);
  await page.locator('.all-pages summary').click();
  await expect(page.locator('.all-pages img[data-src]')).toHaveCount(0);
  await expect.poll(() => requested.length).toBeGreaterThan(0);
});
