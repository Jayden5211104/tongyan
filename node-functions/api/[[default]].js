import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_FILE = path.join(__dirname, 'data.json');

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Pair-Id',
};

function corsResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function loadFromFile() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      return JSON.parse(raw);
    }
  } catch (e) {
    console.error('[DATA LOAD ERROR]', e.message);
  }
  return {
    pairs: [],
    users: [],
    records: {
      bills: [], budgets: [], shopping: [], dreams: [], emotions: [],
      anniversaries: [], affirmations: [], chores: [], inventory: [],
      travel: [], recipes: [], calendar_events: [], tasks: [],
    },
  };
}

function saveToFile(data) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (e) {
    console.error('[DATA SAVE ERROR]', e.message);
  }
}

function matchRoute(pathname) {
  // POST /api/login
  if (pathname === '/api/login') return { handler: 'login' };

  // GET /api/partner/:pairId/:userId
  let m = pathname.match(/^\/api\/partner\/([^/]+)\/([^/]+)$/);
  if (m) return { handler: 'partner', pairId: m[1], userId: m[2] };

  // /api/data/:pairId/:type with optional /:id
  m = pathname.match(/^\/api\/data\/([^/]+)\/([^/]+)(?:\/([^/]+))?$/);
  if (m) return { handler: 'data', pairId: m[1], type: m[2], id: m[3] || null };

  return null;
}

async function readJsonBody(request) {
  try {
    const text = await request.text();
    return JSON.parse(text);
  } catch {
    return {};
  }
}

export async function onRequest(context) {
  const { request } = context;
  const method = request.method;
  const url = new URL(request.url);
  const pathname = url.pathname;

  // Handle CORS preflight
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const route = matchRoute(pathname);
  if (!route) {
    return corsResponse({ error: 'Not Found' }, 404);
  }

  // Load data from file on every request for consistency in serverless
  const data = loadFromFile();
  let { pairs, users, records } = data;

  try {
    // POST /api/login
    if (route.handler === 'login' && method === 'POST') {
      const body = await readJsonBody(request);
      const { secret_code, name, role } = body;

      if (!secret_code || secret_code.length < 6) {
        return corsResponse({ error: '暗号至少需要6位' }, 400);
      }
      if (!name) {
        return corsResponse({ error: '请输入名字' }, 400);
      }

      let pair = pairs.find(p => p.secret_code === secret_code);

      if (!pair) {
        pair = {
          id: `pair_${uuidv4()}`,
          secret_code: secret_code,
          created_at: new Date().toISOString(),
        };
        pairs.push(pair);
        console.log(`[CREATE PAIR] ${pair.id} for secret_code: ${secret_code}`);
      }

      let user = users.find(u => u.pair_id === pair.id && u.name === name);

      if (!user) {
        user = {
          id: `user_${uuidv4()}`,
          pair_id: pair.id,
          name: name,
          role: role,
          created_at: new Date().toISOString(),
        };
        users.push(user);
        console.log(`[CREATE USER] ${user.id} (${user.name}) in pair ${pair.id}`);
      } else if (user.role !== role) {
        user.role = role;
      }

      const token = `token_${uuidv4()}`;

      console.log(`[LOGIN SUCCESS] User: ${user.name}, Pair ID: ${pair.id}, Role: ${role}`);

      saveToFile({ pairs, users, records });

      return corsResponse({
        token: token,
        user_id: user.id,
        pair_id: pair.id,
        user: user,
        pair: pair,
      });
    }

    // GET /api/partner/:pairId/:userId
    if (route.handler === 'partner' && method === 'GET') {
      const { pairId, userId } = route;
      const partner = users.find(u => u.pair_id === pairId && u.id !== userId);
      return corsResponse(partner ? { name: partner.name } : { name: '' });
    }

    // GET /api/data/:pairId/:type
    if (route.handler === 'data' && !route.id && method === 'GET') {
      const { pairId, type } = route;
      const items = records[type] || [];
      const filtered = items.filter(item => item.pair_id === pairId);
      console.log(`[QUERY DATA] Pair ID: ${pairId}, Type: ${type}, Count: ${filtered.length}`);
      return corsResponse(filtered);
    }

    // POST /api/data/:pairId/:type
    if (route.handler === 'data' && !route.id && method === 'POST') {
      const { pairId, type } = route;
      const item = await readJsonBody(request);

      if (!records[type]) {
        records[type] = [];
      }

      const newItem = {
        ...item,
        id: `item_${Date.now()}`,
        pair_id: pairId,
        created_at: new Date().toISOString(),
      };

      records[type].push(newItem);
      saveToFile({ pairs, users, records });

      console.log(`[CREATE DATA] Pair ID: ${pairId}, Type: ${type}, ID: ${newItem.id}`);
      return corsResponse(newItem);
    }

    // PUT /api/data/:pairId/:type/:id
    if (route.handler === 'data' && route.id && method === 'PUT') {
      const { pairId, type, id } = route;
      const updates = await readJsonBody(request);

      if (!records[type]) {
        return corsResponse({ error: 'Type not found' }, 404);
      }

      const index = records[type].findIndex(item => item.id === id && item.pair_id === pairId);

      if (index === -1) {
        return corsResponse({ error: 'Item not found' }, 404);
      }

      records[type][index] = {
        ...records[type][index],
        ...updates,
        updated_at: new Date().toISOString(),
      };
      saveToFile({ pairs, users, records });

      console.log(`[UPDATE DATA] Pair ID: ${pairId}, Type: ${type}, ID: ${id}`);
      return corsResponse(records[type][index]);
    }

    // DELETE /api/data/:pairId/:type/:id
    if (route.handler === 'data' && route.id && method === 'DELETE') {
      const { pairId, type, id } = route;

      if (!records[type]) {
        return corsResponse({ error: 'Type not found' }, 404);
      }

      const initialLength = records[type].length;
      records[type] = records[type].filter(item => !(item.id === id && item.pair_id === pairId));

      if (records[type].length === initialLength) {
        return corsResponse({ error: 'Item not found' }, 404);
      }
      saveToFile({ pairs, users, records });

      console.log(`[DELETE DATA] Pair ID: ${pairId}, Type: ${type}, ID: ${id}`);
      return corsResponse({ success: true });
    }

    return corsResponse({ error: 'Method Not Allowed' }, 405);
  } catch (e) {
    console.error('[REQUEST ERROR]', e.message);
    return corsResponse({ error: 'Internal Server Error' }, 500);
  }
}
