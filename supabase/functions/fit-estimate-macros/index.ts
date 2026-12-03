// Recomp Log tab, AI fallback: estimates macros for food lines nothing else matched.
// Only signed-in users can call it (Supabase verifies the JWT before this runs).
// The Anthropic key is a function secret (ANTHROPIC_API_KEY); it never reaches the app.
import Anthropic from 'npm:@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-5';
const UNITS = ['g', 'oz', 'lb', 'cup', 'tbsp', 'tsp', 'ml', 'scoop', 'slice', 'piece', 'serving'];
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'qty', 'unit', 'grams', 'kcal', 'p', 'c', 'f'],
        properties: {
          name: { type: 'string' },
          qty: { type: 'number' },
          unit: { type: 'string', enum: UNITS },
          grams: { type: 'number' },
          kcal: { type: 'number' },
          p: { type: 'number' },
          c: { type: 'number' },
          f: { type: 'number' },
        },
      },
    },
  },
};

const SYSTEM = `You estimate nutrition for foods a high-school athlete logged. For each input line return one item, in the same order.
- If the line states an amount, use exactly that amount and unit (qty, unit). Do not change it.
- If no amount is stated, use one typical serving and pick a practical unit (oz for meat, cups for grains and mixed dishes, pieces for countable foods).
- kcal, p (protein g), c (carbs g), f (fat g) and grams are totals for that whole amount.
- For homemade or mixed dishes, assume a typical home recipe. Use US portions.
- name: a short clean name for the food, without the amount.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let items: string[];
  try {
    const body = await req.json();
    items = Array.isArray(body?.items) ? body.items.filter((x: unknown) => typeof x === 'string' && x.trim()).map((x: string) => x.trim().slice(0, 160)) : [];
  } catch { return json({ error: 'bad json' }, 400); }
  if (!items.length || items.length > 12) return json({ error: 'send 1-12 items' }, 400);

  const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
  try {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: items.map((x, i) => `${i + 1}. ${x}`).join('\n') }],
    } as any);
    if (res.stop_reason === 'refusal') return json({ error: 'declined' }, 422);
    const text = res.content.find((b: any) => b.type === 'text') as { text: string } | undefined;
    const out = JSON.parse(text?.text ?? '{}');
    const list = Array.isArray(out.items) ? out.items.slice(0, items.length) : [];
    return json({ items: items.map((_, i) => list[i] ?? null) });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'busy, try again' }, 429);
    if (e instanceof Anthropic.APIError) return json({ error: `ai error ${e.status}` }, 502);
    return json({ error: 'failed' }, 500);
  }
});
