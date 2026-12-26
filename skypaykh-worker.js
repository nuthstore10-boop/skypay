/**
 * SKYPAYKH dedicated Cloudflare Worker
 * Flow: Roblox lookup -> manual QR payment -> Telegram admin approves -> BuySellRobux.
 * No ABA API and no Wallet/D1 functionality.
 *
 * Required Worker bindings:
 *   KV namespace binding: SKYPAY_ORDERS
 *   Secrets/variables: BOT_TOKEN, ADMIN_ID, BUYSELLROBUX_API_KEY,
 *     TELEGRAM_WEBHOOK_SECRET, WEBHOOK_SETUP_KEY
 */
const CORS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};
const PACKAGES = {
   "50 Robux": { amount: 50, price: 0.40 },
  "100 Robux": { amount: 100, price: 0.80 },
  "200 Robux": { amount: 200, price: 1.60 },
  "300 Robux": { amount: 300, price: 2.40 },
  "400 Robux": { amount: 400, price: 3.20 },
  "500 Robux": { amount: 500, price: 4.00 },
  "1000 Robux": { amount: 1000, price: 8.00 },
  "1700 Robux": { amount: 1700, price: 13.60 },
  "2000 Robux": { amount: 2000, price: 16.00 },
  "3000 Robux": { amount: 3000, price: 24.00 },
  "4000 Robux": { amount: 4000, price: 32.00 },
  "5000 Robux": { amount: 5000, price: 40.00 }

};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: CORS });
const now = () => Math.floor(Date.now() / 1000);
const validUsername = value => /^[A-Za-z0-9_]{3,20}$/.test(String(value || ''));
const clean = (value, max = 120) => String(value ?? '').trim().slice(0, max);
function requireKV(env) {
  if (!env.SKYPAY_ORDERS || typeof env.SKYPAY_ORDERS.get !== 'function') throw new Error('Cloudflare KV binding SKYPAY_ORDERS is missing.');
}
async function saveOrder(env, order) {
  requireKV(env);
  await env.SKYPAY_ORDERS.put(`order:${order.orderId}`, JSON.stringify(order));
}
async function readOrder(env, id) {
  requireKV(env);
  const raw = await env.SKYPAY_ORDERS.get(`order:${id}`);
  return raw ? JSON.parse(raw) : null;
}
async function telegram(env, method, body) {
  if (!env.BOT_TOKEN || !env.ADMIN_ID) throw new Error('Telegram BOT_TOKEN or ADMIN_ID is missing.');
  const response = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.description || `Telegram ${method} failed.`);
  return data.result;
}
async function lookupRoblox(username) {
  const response = await fetch('https://users.roblox.com/v1/usernames/users', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: false })
  });
  if (!response.ok) throw new Error('Roblox lookup service is temporarily unavailable.');
  const data = await response.json();
  const user = data.data?.[0];
  if (!user) return null;
  const thumbUrl = new URL('https://thumbnails.roblox.com/v1/users/avatar-headshot');
  thumbUrl.search = new URLSearchParams({ userIds: String(user.id), size: '150x150', format: 'Png', isCircular: 'false' });
  const thumbResponse = await fetch(thumbUrl);
  const thumb = thumbResponse.ok ? await thumbResponse.json() : {};
  return { id: user.id, username: user.name, displayName: user.displayName || user.name, avatarUrl: thumb.data?.[0]?.imageUrl || '' };
}
async function supplierRequest(env, method, path, body) {
  if (!env.BUYSELLROBUX_API_KEY) throw new Error('BUYSELLROBUX_API_KEY is missing.');
  try {
    const response = await fetch(`https://buysellrobux.com/api/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${env.BUYSELLROBUX_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await response.json().catch(() => null);
    return { status: response.status, data };
  } catch (error) {
    return { status: 0, data: null, error: error.message };
  }
}
function orderText(order, heading = 'SKYPAYKH ROBUX ORDER') {
  return [
    `🛒 ${heading}`,
    `🆔 Order: ${order.orderId}`,
    `👤 Roblox: ${order.username}`,
    `🔢 User ID: ${order.userId}`,
    `📦 Package: ${order.packageName}`,
    `💵 Price: $${order.priceAmount.toFixed(2)}`,
    `📨 Supplier: ${order.supplierOrderNumber || 'Not submitted yet'}`,
    `📌 Status: ${order.status}`
  ].join('\n');
}
async function submitSupplierOrder(env, order) {
  // Persist the state before the supplier request so repeated Telegram callbacks cannot normally submit twice.
  order.status = 'supplier_submitting';
  order.updatedAt = now();
  await saveOrder(env, order);
  const result = await supplierRequest(env, 'POST', '/robux/orders', {
    username: order.username, amount: order.robuxAmount, external_id: order.orderId
  });
  if ([200, 201].includes(result.status) && result.data?.order) {
    order.supplierOrderNumber = result.data.order.number || null;
    order.supplierOrder = result.data.order;
    order.status = 'supplier_pending';
    order.supplierError = null;
  } else if ([0, 408, 409, 429, 500, 502, 503, 504].includes(result.status)) {
    order.status = 'supplier_unknown';
    order.supplierError = result.error || result.data?.message || 'Supplier response unclear. Check the supplier dashboard before retrying.';
  } else {
    order.status = 'failed';
    order.supplierError = result.data?.message || result.data?.error || `BuySellRobux HTTP ${result.status}`;
  }
  order.updatedAt = now();
  await saveOrder(env, order);
  return order;
}
async function refreshSupplier(env, order) {
  if (!order.supplierOrderNumber || !['supplier_pending', 'checking'].includes(order.status)) return order;
  if (order.lastSupplierCheck && now() - order.lastSupplierCheck < 6) return order;
  const result = await supplierRequest(env, 'GET', `/robux/orders/${encodeURIComponent(order.supplierOrderNumber)}`);
  order.lastSupplierCheck = now();
  if (result.status !== 200 || !result.data?.order) {
    order.supplierCheckError = result.data?.message || `Supplier status HTTP ${result.status}`;
    await saveOrder(env, order);
    return order;
  }
  const supplier = result.data.order;
  order.supplierOrder = supplier;
  const delivered = Number(supplier.delivered || 0);
  const refunded = Number(supplier.refunded || 0);
  if (supplier.final === true && delivered >= order.robuxAmount && refunded === 0) {
    order.status = 'delivered';
    order.deliveredAt = now();
    await telegram(env, 'sendMessage', { chat_id: env.ADMIN_ID, text: orderText(order, '✅ SKYPAYKH ORDER DELIVERED') }).catch(() => null);
  } else if (supplier.final === true) {
    order.status = 'failed';
    order.supplierError = 'Supplier finished without full delivery or reported a refund.';
    await telegram(env, 'sendMessage', { chat_id: env.ADMIN_ID, text: `${orderText(order, '⚠️ SKYPAYKH ORDER NEEDS REVIEW')}\n${order.supplierError}` }).catch(() => null);
  } else if (supplier.status === 'checking') {
    order.status = 'checking';
  } else {
    order.status = 'supplier_pending';
  }
  await saveOrder(env, order);
  return order;
}
async function createOrder(request, env) {
  requireKV(env);
  if (!env.BOT_TOKEN || !env.ADMIN_ID || !env.BUYSELLROBUX_API_KEY) return json({ success: false, message: 'Worker Telegram or BuySellRobux settings are incomplete.' }, 503);
  const body = await request.json().catch(() => null);
  if (!body) return json({ success: false, message: 'Invalid JSON body.' }, 400);
  const username = clean(body.username, 20);
  const userId = clean(body.userId, 30);
  const displayName = clean(body.displayName, 40);
  const packageName = clean(body.packageName, 30);
  const pack = PACKAGES[packageName];
  if (!validUsername(username) || !userId || !pack) return json({ success: false, message: 'Invalid Roblox account or package.' }, 400);
  const verifiedUser = await lookupRoblox(username);
  if (!verifiedUser || String(verifiedUser.id) !== userId) return json({ success: false, message: 'Roblox username and User ID do not match. Please check the username again.' }, 400);
  const orderId = `SKY-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const order = {
    orderId, siteName: 'SKYPAYKH', username, userId, displayName, packageName,
    robuxAmount: pack.amount, priceAmount: pack.price, status: 'pending', createdAt: now()
  };
  await saveOrder(env, order);
  try {
    const sent = await telegram(env, 'sendMessage', {
      chat_id: env.ADMIN_ID,
      text: `${orderText(order, '🛒 SKYPAYKH — NEW PAID-CLAIM ORDER')}\n\n⏳ Customer says payment has been made. Please check the payment receipt before approving.`,
      reply_markup: { inline_keyboard: [[
        { text: '✅ Approve & Send Robux', callback_data: `approve|${orderId}` },
        { text: '❌ Cancel', callback_data: `cancel|${orderId}` }
      ]] }
    });
    order.telegramChatId = sent.chat?.id;
    order.telegramMessageId = sent.message_id;
    await saveOrder(env, order);
  } catch (error) {
    order.telegramError = error.message;
    await saveOrder(env, order);
    return json({ success: false, orderId, message: `Order saved but Telegram notification failed: ${error.message}` }, 502);
  }
  return json({ success: true, orderId, status: order.status, message: 'Order sent to SKYPAYKH admin for payment verification.' });
}
async function handleTelegramWebhook(request, env) {
  if (!env.TELEGRAM_WEBHOOK_SECRET) return json({ success: false, message: 'TELEGRAM_WEBHOOK_SECRET is missing.' }, 500);
  if (request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.TELEGRAM_WEBHOOK_SECRET) return json({ success: false }, 403);
  const update = await request.json().catch(() => ({}));
  const cb = update.callback_query;
  if (!cb) return json({ success: true });
  if (String(cb.from?.id) !== String(env.ADMIN_ID)) {
    await telegram(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'អ្នកមិនមានសិទ្ធិទេ។', show_alert: true }).catch(() => null);
    return json({ success: false, message: 'Forbidden' }, 403);
  }
  const [action, orderId] = String(cb.data || '').split('|');
  const order = await readOrder(env, orderId);
  if (!order || !['approve', 'cancel'].includes(action)) {
    await telegram(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'រកមិនឃើញ Order ទេ។', show_alert: true }).catch(() => null);
    return json({ success: false }, 404);
  }
  if (order.status !== 'pending') {
    await telegram(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: `Order: ${order.status}` }).catch(() => null);
    return json({ success: true, status: order.status });
  }
  if (action === 'cancel') {
    order.status = 'cancelled';
    order.updatedAt = now();
    await saveOrder(env, order);
  } else {
    await telegram(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'កំពុងបញ្ជូន Order ទៅ BuySellRobux...' }).catch(() => null);
    await submitSupplierOrder(env, order);
  }
  await telegram(env, 'editMessageText', {
    chat_id: cb.message.chat.id, message_id: cb.message.message_id,
    text: orderText(order, order.status === 'cancelled' ? '❌ SKYPAYKH ORDER CANCELLED' : 'SKYPAYKH ORDER UPDATE'),
    reply_markup: { inline_keyboard: [] }
  }).catch(() => null);
  return json({ success: true, status: order.status });
}
async function setupWebhook(env, url) {
  if (!env.WEBHOOK_SETUP_KEY || url.searchParams.get('key') !== env.WEBHOOK_SETUP_KEY) return json({ success: false, message: 'Invalid setup key.' }, 403);
  if (!env.TELEGRAM_WEBHOOK_SECRET) return json({ success: false, message: 'TELEGRAM_WEBHOOK_SECRET is missing.' }, 500);
  const webhookUrl = `${url.origin}/telegram-webhook`;
  const result = await telegram(env, 'setWebhook', {
    url: webhookUrl, secret_token: env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ['callback_query'], drop_pending_updates: false
  });
  return json({ success: true, webhookUrl, telegram: result });
}
function publicOrder(order) {
  return {
    success: true, orderId: order.orderId, status: order.status,
    username: order.username, packageName: order.packageName,
    robuxAmount: order.robuxAmount,
    delivered: Number(order.supplierOrder?.delivered || 0),
    requested: Number(order.robuxAmount || 0),
    message: order.status === 'delivered' ? 'Robux delivered successfully.' :
      order.status === 'failed' ? 'Supplier could not complete this order. Please contact support.' :
      order.status === 'cancelled' ? 'Order was cancelled.' :
      order.status === 'pending' ? 'Waiting for admin payment verification.' : 'Your order is being processed.'
  };
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      if (request.method === 'GET' && path === '/health') return json({
        success: true, service: 'SKYPAYKH Worker',
        routes: ['/health', '/lookup', '/order', '/status', '/telegram-webhook', '/setup-webhook'],
        telegramConfigured: Boolean(env.BOT_TOKEN && env.ADMIN_ID && env.TELEGRAM_WEBHOOK_SECRET),
        supplierConfigured: Boolean(env.BUYSELLROBUX_API_KEY),
        kvConfigured: Boolean(env.SKYPAY_ORDERS)
      });
      if (request.method === 'POST' && path === '/lookup') {
        const body = await request.json().catch(() => ({}));
        const username = clean(body.username, 20);
        if (!validUsername(username)) return json({ success: false, message: 'Invalid Roblox username.' }, 400);
        const user = await lookupRoblox(username);
        return user ? json({ success: true, user }) : json({ success: false, message: 'Roblox username was not found.' }, 404);
      }
      if (request.method === 'POST' && path === '/order') return createOrder(request, env);
      if (request.method === 'POST' && path === '/telegram-webhook') return handleTelegramWebhook(request, env);
      if (request.method === 'GET' && path === '/setup-webhook') return setupWebhook(env, url);
      if (request.method === 'GET' && path === '/status') {
        const id = clean(url.searchParams.get('id'), 100);
        if (!id) return json({ success: false, message: 'Missing order id.' }, 400);
        let order = await readOrder(env, id);
        if (!order) return json({ success: false, message: 'Order not found.' }, 404);
        if (['supplier_pending', 'checking'].includes(order.status)) order = await refreshSupplier(env, order);
        return json(publicOrder(order));
      }
      return json({ success: false, message: 'Route not found.' }, 404);
    } catch (error) {
      return json({ success: false, message: error.message || 'Worker error.' }, 500);
    }
  }
};
