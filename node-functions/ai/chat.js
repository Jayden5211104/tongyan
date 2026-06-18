const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function corsResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  const apiKey = env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    return corsResponse({ error: 'DeepSeek API key not configured' }, 500);
  }

  let body;
  try {
    const text = await request.text();
    body = JSON.parse(text);
  } catch {
    return corsResponse({ error: 'Invalid JSON body' }, 400);
  }

  const { messages } = body;
  if (!messages || !Array.isArray(messages)) {
    return corsResponse({ error: 'messages array is required' }, 400);
  }

  try {
    const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages,
        temperature: 0.7,
        max_tokens: 2000,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error('[DEEPSEEK API ERROR]', JSON.stringify(data));
      return corsResponse({ error: data.error?.message || 'DeepSeek API error' }, response.status);
    }

    return corsResponse(data);
  } catch (e) {
    console.error('[DEEPSEEK PROXY ERROR]', e.message);
    return corsResponse({ error: 'Failed to call DeepSeek API' }, 500);
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
