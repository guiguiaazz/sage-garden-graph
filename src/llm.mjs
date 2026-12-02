// src/llm.mjs — minimal OpenAI-compatible chat client (BYOK). No SDK, no key ever stored server-side.

export async function chat({ baseUrl, apiKey, model, messages, temperature = 0.4, timeoutMs = 45000 }) {
  if (!baseUrl || !apiKey || !model) throw new Error("llm not configured");
  const url = baseUrl.replace(/\/+$/, "") + "/chat/completions";
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages, temperature, stream: false }),
      signal: ac.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`llm ${res.status}: ${body.slice(0, 300)}`);
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) throw new Error("llm returned empty content");
    return text.trim();
  } finally {
    clearTimeout(timer);
  }
}

export function parseJsonLoose(text) {
  const raw = String(text).trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : raw;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("no json object in model output");
  return JSON.parse(body.slice(start, end + 1));
}
