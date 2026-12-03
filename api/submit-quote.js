// POST /api/submit-quote — crea el pedido de Etapa A.
//
// Cierra el embudo sin cobrar: el pedido nace en estado `quoted` y el cliente
// lo manda por WhatsApp. En Etapa B, el botón de pagar lo moverá a
// `pending_payment` sin tocar nada de este archivo.
//
// Etapa A no cotiza: el pedido se guarda SIN precios finales. Frazadas guardan
// en pricing_snapshot un precio base de referencia por medida; Pulsera exige
// el mínimo del catálogo. pricing_rules y estudio/lib/pricing.js siguen ahí
// para la Etapa B.
//
// ── Regla de seguridad que sostiene todo lo demás ──
//
// LAS RUTAS DE STORAGE DEBEN PERTENECER AL PROPIO BORRADOR. upload-url emite
//    rutas con la forma `YYYY/MM/<draftId>/archivo`. Sin comprobar que el
//    draftId de cada ruta coincide con el del cuerpo, un cliente podría mandar
//    la ruta del logo de OTRO pedido y después leerlo con su propia liga de
//    /api/order-status, que firma lo que encuentre en la fila. Es el agujero
//    clásico de referencia directa a objetos, y aquí se cierra de entrada.

import { readEnv } from './_lib/env.js';
import { metric } from '@vercel/functions';
import { json, requireMethod, readJsonBody, clientIp } from './_lib/http.js';
import { buildPostgrestUrl, sbHeaders } from './_lib/supabase.js';
import { logError } from './_lib/log.js';
import { isUuid, isEmail, normalizeMxPhone, isMxPhone } from './_lib/validation.js';
import { sendQuoteEmail } from './_lib/quote-mail.js';
import { captureEnabled } from './_lib/capture-config.js';
import { normalizeBreakdown, validateBreakdown, totalUnits } from '../estudio/lib/sizes.js';
import { blanketSize, validateBlanketItems } from '../estudio/lib/blankets.js';

const MAX_ITEMS = 10;
// Un pedido por WhatsApp no se manda diez veces seguidas. Limita el daño de un
// reintento en bucle o de un script: cinco envíos por IP cada diez minutos.
const RATE = { window: 600, max: 5 };

export default async function handler(req, res) {
  if (!requireMethod(req, res, 'POST')) return;

  let supabaseUrl;
  let serviceKey;
  try {
    supabaseUrl = readEnv(process.env, 'SUPABASE_URL', { required: true });
    serviceKey = readEnv(process.env, 'SUPABASE_SERVICE_ROLE_KEY', { required: true });
  } catch (err) {
    logError('submit-quote', err);
    return json(res, 503, { error: 'NOT_CONFIGURED' });
  }

  let body;
  try {
    body = await readJsonBody(req, { maxBytes: 65536 });
  } catch (err) {
    return json(res, err.code === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: err.code ?? 'BAD_REQUEST' });
  }

  const headers = sbHeaders({ key: serviceKey });
  const ip = clientIp(req);

  // ── Validación del cuerpo ────────────────────────────────────────────────
  const { draftId, intentKey, customer, items } = body ?? {};

  if (!isUuid(draftId)) return json(res, 400, { error: 'INVALID_DRAFT_ID' });
  if (!customer || !isEmail(customer.email)) return json(res, 400, { error: 'INVALID_EMAIL' });
  if (!customer.name || String(customer.name).trim().length < 2) {
    return json(res, 400, { error: 'INVALID_NAME' });
  }
  if (!customer.phone || !isMxPhone(customer.phone)) {
    return json(res, 400, { error: 'INVALID_PHONE' });
  }
  if (!Array.isArray(items) || items.length === 0) return json(res, 400, { error: 'EMPTY_ITEMS' });
  if (items.length > MAX_ITEMS) return json(res, 400, { error: 'TOO_MANY_ITEMS', max: MAX_ITEMS });

  for (const [i, it] of items.entries()) {
    const inputError = validateQuoteItemInput(it, draftId);
    if (inputError) return json(res, 400, { ...inputError, index: i });
  }

  try {
    const permitido = await rateLimit(supabaseUrl, headers, `submit:${ip}`);
    if (!permitido) return json(res, 429, { error: 'RATE_LIMITED' });

    // ── Validación contra el catálogo ──────────────────────────────────────
    const garmentIds = [...new Set(items.map((i) => i.garment_type_id))];
    const [garments, variants] = await Promise.all([
      sbGet(supabaseUrl, headers, 'garment_types', {
        select: 'id,slug,name,allowed_sizes,min_qty,max_qty,is_active,render_type',
        in: { id: garmentIds },
      }),
      sbGet(supabaseUrl, headers, 'garment_variants', {
        select: 'id,garment_type_id,color_hex,color_name',
        in: { garment_type_id: garmentIds },
      }),
    ]);

    const preparados = [];

    for (const [index, it] of items.entries()) {
      const garment = garments.find((g) => g.id === it.garment_type_id);
      if (!garment?.is_active) return json(res, 404, { error: 'GARMENT_NOT_FOUND', index });

      // El color debe pertenecer a ESA prenda: un variant_id de otra prenda
      // produciría un pedido imposible de producir.
      const variant = variants.find(
        (v) => v.id === it.garment_variant_id && v.garment_type_id === it.garment_type_id,
      );
      if (!variant) return json(res, 404, { error: 'VARIANT_NOT_FOUND', index });

      const bracelet = garment.render_type === 'bracelet';
      const blanket = garment.render_type === 'blanket';
      if (!validTechniqueForGarment(it.technique_id, garment.render_type)) {
        return json(res, 400, { error: 'INVALID_TECHNIQUE', index });
      }
      if (!bracelet && !blanket) {
        const [technique] = await sbGet(supabaseUrl, headers, 'print_techniques', {
          select: 'id,is_active', eq: { id: it.technique_id }, limit: 1,
        });
        if (!technique?.is_active) return json(res, 404, { error: 'TECHNIQUE_NOT_FOUND', index });
      }

      let breakdown;
      try {
        breakdown = normalizeBreakdown(it.size_breakdown ?? {});
      } catch (err) {
        return json(res, 400, { error: err.code ?? 'INVALID_BREAKDOWN', index });
      }

      const check = validateCatalogBreakdown(breakdown, garment);
      if (!check.valid || check.total < 1 || (bracelet && !validBraceletBreakdown(breakdown))) {
        return json(res, 400, {
          error: 'INVALID_BREAKDOWN', index,
          details: check.valid ? [{ code: 'EMPTY' }] : check.errors,
        });
      }

      preparados.push({ index, item: it, garment, variant, breakdown });
    }

    if (preparados.some(({ garment }) => garment.render_type === 'blanket')) {
      const first = preparados[0];
      if (preparados.some(({ garment, variant }) => garment.render_type !== 'blanket'
        || garment.id !== first.garment.id || variant.id !== first.variant.id)) {
        return json(res, 400, { error: 'INVALID_BLANKET_ITEMS' });
      }
      const check = validateBlanketItems(preparados.map(({ item, breakdown }) => ({
        ...item, size_breakdown: breakdown,
      })), first.garment.max_qty);
      if (!check.valid) return json(res, 400, { error: check.error });
    }

    // ── Persistencia ───────────────────────────────────────────────────────
    const customerId = await upsertCustomer(supabaseUrl, headers, customer);

    const [order] = await sbInsert(supabaseUrl, headers, 'orders', [{
      customer_id: customerId,
      status: 'quoted',
      total_cents: null,
    }], 'id,short_code,public_token');

    const filas = preparados.map(({ index, item, garment, variant, breakdown }) => ({
      order_id: order.id,
      item_index: index,
      garment_type_id: garment.id,
      garment_variant_id: variant.id,
      technique_id: item.technique_id ?? null,
      size_breakdown: breakdown,
      qty: totalUnits(breakdown),
      logo_object_path: item.logo_path,
      preview_object_path: item.preview_path,
      logo_transform: item.logo_transform,
      unit_price_cents: null,
      subtotal_cents: null,
      pricing_snapshot: garment.render_type === 'blanket'
        ? { reference_unit_price_cents: blanketSize(Object.keys(breakdown)[0]).priceCents,
            reference_size: Object.keys(breakdown)[0], reference_only: true }
        : null,
    }));

    try {
      await sbInsert(supabaseUrl, headers, 'order_items', filas, 'id');
    } catch (err) {
      // Un pedido sin líneas es basura que nadie va a poder interpretar: se
      // borra para no dejarlo huérfano en el panel. Si el borrado también
      // falla, se registra con el short_code para poder limpiarlo a mano.
      await sbDelete(supabaseUrl, headers, 'orders', order.id).catch((e2) =>
        logError('submit-quote', e2, { huerfano: order.short_code }));
      throw err;
    }

    // El pedido ya existe: enlazar el intento es idempotente y no puede romper
    // la cotización si una petición de analítica/seguimiento falla.
    if (captureEnabled() && isUuid(intentKey)) {
      try {
        const matched = await sbGet(supabaseUrl, headers, 'quote_intents', {
          select: 'id,status,email,name,channel,unsubscribed_at,unsubscribe_token', eq: { client_key: intentKey }, limit: 1,
        });
        const contact = { name: String(customer.name).trim(),
          email: String(customer.email).trim().toLowerCase(), phone: normalizeMxPhone(customer.phone) };
        let consentAllowed = false;
        if (body.marketingConsent === true && !matched[0]?.unsubscribed_at) {
          const suppression = await fetch(`${buildPostgrestUrl(supabaseUrl, 'quote_intents', {
            select: 'id', eq: { email: contact.email }, limit: 1,
          })}&unsubscribed_at=not.is.null`, { headers });
          consentAllowed = suppression.ok && (await suppression.json()).length === 0;
        }
        const completion = { ...contact, marketing_consent: consentAllowed,
          consent_at: consentAllowed ? new Date().toISOString() : null,
          status: 'completed', order_id: order.id,
          completed_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        let intent = matched[0];
        if (!intent) {
          const inserted = await fetch(buildPostgrestUrl(supabaseUrl, 'quote_intents'), {
            method: 'POST', headers: sbHeaders({ key: serviceKey, prefer: 'return=representation' }),
            body: JSON.stringify({ ...completion, client_key: intentKey, channel: 'estudio' }),
          });
          if (inserted.ok) [intent] = await inserted.json();
          else if (inserted.status === 409) {
            [intent] = await sbGet(supabaseUrl, headers, 'quote_intents', {
              select: 'id,status,email,name,channel,unsubscribed_at,unsubscribe_token',
              eq: { client_key: intentKey }, limit: 1,
            });
          } else throw new Error(`intent insert ${inserted.status}`);
        }
        if (intent?.channel === 'estudio' && intent.status === 'started') {
          const r = await fetch(buildPostgrestUrl(supabaseUrl, 'quote_intents', { eq: { id: intent.id, status: 'started' } }), {
            method: 'PATCH', headers: sbHeaders({ key: serviceKey, prefer: 'return=representation' }),
            body: JSON.stringify(completion),
          });
          if (!r.ok) throw new Error(`intent order link ${r.status}`);
          const [updated] = await r.json();
          if (updated) await sendQuoteEmail(supabaseUrl, serviceKey, updated, 'confirmation');
        } else if (intent?.channel === 'estudio' && intent.status === 'completed' && intent.order_id === order.id) {
          await sendQuoteEmail(supabaseUrl, serviceKey, intent, 'confirmation');
        }
      } catch (error) { logError('submit-quote-intent', error); }
    }

    metric('studio_order.created', 1);
    return json(res, 201, {
      short_code: order.short_code,
      public_token: order.public_token,
    });
  } catch (err) {
    metric('studio_order.failed', 1);
    logError('submit-quote', err, { ip });
    return json(res, 502, { error: 'SUBMIT_FAILED' });
  }
}

export function validateQuoteItemInput(it, draftId) {
  if (!isUuid(it?.garment_type_id) || !isUuid(it?.garment_variant_id)
    || (it?.technique_id != null && !isUuid(it.technique_id))) return { error: 'INVALID_ID' };
  for (const [field, extension] of [['logo_path', '(png|jpg|jpeg|webp|svg)'], ['preview_path', 'png']]) {
    const path = it?.[field];
    const pattern = new RegExp(`^\\d{4}/\\d{2}/${draftId}/[a-zA-Z0-9._-]+\\.${extension}$`);
    if (typeof path !== 'string' || !pattern.test(path) || path.includes('..')) {
      return { error: 'PATH_NOT_IN_DRAFT', field };
    }
  }
  if (!it?.logo_transform || typeof it.logo_transform !== 'object' || Array.isArray(it.logo_transform)) {
    return { error: 'MISSING_TRANSFORM' };
  }
  return null;
}

export function validTechniqueForGarment(id, renderType) {
  return renderType === 'bracelet' || renderType === 'blanket' ? id == null : isUuid(id);
}

export function validBraceletBreakdown(breakdown) {
  return Object.keys(breakdown).length === 1 && Number.isInteger(breakdown.U) && breakdown.U > 0;
}

export function validateCatalogBreakdown(breakdown, garment) {
  return validateBreakdown(breakdown, {
    allowedSizes: garment.allowed_sizes,
    ...(garment.render_type === 'bracelet' ? { minTotal: garment.min_qty } : {}),
  });
}

/**
 * Cliente invitado: sin cuenta ni contraseña, el correo lo identifica. Si ya
 * existe se reutiliza su fila en vez de duplicarla — el índice único es sobre
 * lower(email), así que insertar de nuevo fallaría de todos modos.
 */
async function upsertCustomer(baseUrl, headers, customer) {
  const email = String(customer.email).trim().toLowerCase();
  const existentes = await sbGet(baseUrl, headers, 'customers', {
    select: 'id', eq: { email }, limit: 1,
  });
  if (existentes[0]) return existentes[0].id;

  const [fila] = await sbInsert(baseUrl, headers, 'customers', [{
    email,
    name: String(customer.name).trim(),
    phone: normalizeMxPhone(customer.phone),
  }], 'id');
  return fila.id;
}

async function rateLimit(baseUrl, headers, bucket) {
  const r = await fetch(`${baseUrl.replace(/\/+$/, '')}/rest/v1/rpc/rpc_rate_limit_hit`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_bucket: bucket, p_window_seconds: RATE.window, p_max_hits: RATE.max }),
  });
  // Si el limitador falla, se deja pasar: cortar pedidos legítimos porque una
  // función auxiliar se cayó sería peor que el abuso que previene. Queda el log.
  if (!r.ok) {
    logError('submit-quote', new Error(`rate limit ${r.status}`), { bucket });
    return true;
  }
  return r.json();
}

async function sbGet(baseUrl, headers, table, params) {
  const r = await fetch(buildPostgrestUrl(baseUrl, table, params), { headers });
  if (!r.ok) throw new Error(`PostgREST ${r.status} en ${table}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

async function sbInsert(baseUrl, headers, table, rows, select) {
  const url = buildPostgrestUrl(baseUrl, table, { select });
  const r = await fetch(url, {
    method: 'POST',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify(rows),
  });
  if (!r.ok) throw new Error(`PostgREST ${r.status} insertando en ${table}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

async function sbDelete(baseUrl, headers, table, id) {
  const r = await fetch(buildPostgrestUrl(baseUrl, table, { eq: { id } }), { method: 'DELETE', headers });
  if (!r.ok) throw new Error(`PostgREST ${r.status} borrando de ${table}`);
}
