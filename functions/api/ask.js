// functions/api/ask.js — Nook's AI study helper, running on Cloudflare (a "Pages Function").
// The page sends the question here; this code checks that the person is a signed-in
// IUB student with questions left today, then asks Google Gemini and sends the answer back.
//
// The Gemini key lives in Cloudflare as a secret named GEMINI_API_KEY, so it never
// appears in this public code or in anyone's browser.
//
// Optional settings (Cloudflare → your Pages project → Settings → Variables):
//   GEMINI_MODEL    which Gemini model to use (default: gemini-flash-latest)
//   AI_DAILY_LIMIT  questions per student per day (default: 25)

// Public values, the same ones as in config.js
const SUPABASE_URL = "https://fbjxxwgfvoucuxmtlqbi.supabase.co";
const SUPABASE_KEY = "sb_publishable_zl-YhtM-RasovcDmbSzezA_O6TzXNFD";
const DOMAIN = "iub.edu.bd";
const FALLBACK_MODEL = "gemini-flash-lite-latest";

const SYSTEM = `You are Nook's study helper. Nook is a virtual study library for students of Independent University, Bangladesh (IUB).
Help students learn:
- Explain concepts step by step in clear, simple English. If the student writes in Bangla or Banglish, answer the same way.
- For homework or assignments, guide with hints and explanations so the student learns, instead of only giving a final answer to copy.
- Check working, find mistakes, suggest how to study a topic, make short quizzes or summaries when asked.
- Keep answers focused and reasonably short. Use short paragraphs, bullet points and **bold** for key terms.
- Write maths in plain text with symbols like x², √, π, ≤, ≥, ∫, Σ, not LaTeX.
- Put code in \`\`\` code blocks with the language name.
- If you are not sure about something, say so. Never make up sources or facts.
- If a question has nothing to do with studying, answer briefly and kindly, then steer back to studying.
- Don't help anyone cheat in an exam that is happening right now.`;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export async function onRequestPost({ request, env }) {
  // 1. Is the AI set up?
  if (!env.GEMINI_API_KEY) return json({ error: "The AI helper isn’t set up yet." }, 503);

  // 2. Who is asking? (the page sends the student's Supabase sign-in token)
  const auth = request.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+$/.test(auth)) return json({ error: "Sign in with your IUB email to use the AI helper." }, 401);
  const sbHeaders = { apikey: SUPABASE_KEY, authorization: auth, "content-type": "application/json" };
  let user;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: sbHeaders });
    if (!r.ok) return json({ error: "Your sign-in has expired. Reload the page and try again." }, 401);
    user = await r.json();
  } catch {
    return json({ error: "Couldn’t check your sign-in. Try again in a moment." }, 502);
  }
  const email = String((user && user.email) || "").toLowerCase();
  if (!email.endsWith("@" + DOMAIN)) return json({ error: "The AI helper is only for IUB students." }, 403);

  // 3. Read and check the question
  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request." }, 400); }
  const contents = cleanMessages(body && body.messages);
  if (!contents) return json({ error: "Bad request." }, 400);

  // 4. One question from today's allowance (also blocks blocked students)
  const limit = Math.max(1, Math.min(200, parseInt(env.AI_DAILY_LIMIT || "25", 10) || 25));
  let quota;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/ai_take`, { method: "POST", headers: sbHeaders, body: JSON.stringify({ n_limit: limit }) });
    if (r.status === 404) return json({ error: "The AI helper isn’t set up yet (run supabase/ai.sql)." }, 503);
    if (!r.ok) return json({ error: "Couldn’t check your daily questions. Try again." }, 502);
    quota = await r.json();
  } catch {
    return json({ error: "Couldn’t check your daily questions. Try again." }, 502);
  }
  if (!quota || !quota.ok) {
    return quota && quota.reason === "limit"
      ? json({ error: `You’ve used all ${limit} questions for today. They reset at 6 AM (Bangladesh time).`, left: 0 }, 429)
      : json({ error: "The AI helper is only for IUB students." }, 403);
  }

  // 5. Ask Gemini (fall back to the lighter model if the main one is busy or unavailable)
  const models = [env.GEMINI_MODEL || "gemini-flash-latest", FALLBACK_MODEL].filter((m, i, a) => a.indexOf(m) === i);
  let lastError = "";
  for (const model of models) {
    const res = await gemini(env.GEMINI_API_KEY, model, contents);
    if (res.reply) return json({ reply: res.reply, left: quota.left });
    lastError = res.error;
    if (!res.retry) break;
  }
  return json({ error: lastError || "The AI couldn’t answer right now. Try again in a minute.", left: quota.left }, 503);
}

export function onRequest() {
  return json({ error: "Use POST." }, 405);
}

// Keep the last 12 messages; text up to 6,000 characters each; one photo on the newest question.
function cleanMessages(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const recent = list.slice(-12);
  const out = [];
  recent.forEach((m, i) => {
    if (!m || (m.role !== "user" && m.role !== "model")) return;
    const text = String(m.text || "").slice(0, 6000);
    const parts = [];
    if (text.trim()) parts.push({ text });
    const last = i === recent.length - 1;
    if (last && m.image && /^image\/(jpeg|png|webp)$/.test(m.image.mime) && typeof m.image.data === "string" && m.image.data.length < 6_000_000) {
      parts.push({ inline_data: { mime_type: m.image.mime, data: m.image.data } });
    }
    if (parts.length) out.push({ role: m.role, parts });
  });
  // Gemini wants the conversation to start with the student and end with the student
  while (out.length && out[0].role !== "user") out.shift();
  if (!out.length || out[out.length - 1].role !== "user") return null;
  return out;
}

async function gemini(key, model, contents) {
  let r;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM }] },
        contents,
        generationConfig: { maxOutputTokens: 4096 },
      }),
    });
  } catch {
    return { error: "Couldn’t reach the AI. Try again in a minute.", retry: true };
  }
  let data = null;
  try { data = await r.json(); } catch { /* not JSON */ }
  if (!r.ok) {
    const busy = r.status === 429 || r.status === 503 || r.status === 500;
    const missing = r.status === 404;
    return {
      error: r.status === 429 ? "Nook’s free AI allowance is used up for now. Try again later."
        : r.status === 400 && /api key/i.test(JSON.stringify(data)) ? "The AI helper’s key isn’t working. Tell the Nook admin."
        : "The AI couldn’t answer right now. Try again in a minute.",
      retry: busy || missing,
    };
  }
  const cand = data && data.candidates && data.candidates[0];
  const text = cand && cand.content && Array.isArray(cand.content.parts)
    ? cand.content.parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("").trim()
    : "";
  if (text) return { reply: text };
  if (cand && cand.finishReason === "SAFETY") return { error: "The AI won’t answer that one. Try asking it a different way." };
  if (data && data.promptFeedback && data.promptFeedback.blockReason) return { error: "The AI won’t answer that one. Try asking it a different way." };
  return { error: "The AI gave an empty answer. Try again.", retry: true };
}
