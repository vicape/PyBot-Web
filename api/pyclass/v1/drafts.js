const maxBytes = 96 * 1024;
const tokenPattern = /^Bearer (pca_[a-f0-9]{64})$/;
const keyPattern = /^[A-Za-z0-9._-]{8,120}$/;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.PYCLASS_AI_DRAFTS_ENABLED !== "true") {
    return res.status(404).json({ error: "not_found" });
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  const token = tokenPattern.exec(req.headers.authorization ?? "")?.[1];
  if (!token) return res.status(401).json({ error: "invalid_integration_key" });
  const key = req.headers["idempotency-key"];
  if (typeof key !== "string" || !keyPattern.test(key)) {
    return res.status(400).json({ error: "idempotency_key_required" });
  }
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) {
    return res.status(415).json({ error: "json_required" });
  }
  let draft;
  try {
    const raw = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    if (typeof raw !== "string") return res.status(400).json({ error: "invalid_json" });
    if (Buffer.byteLength(raw) > maxBytes) return res.status(413).json({ error: "draft_too_large" });
    draft = JSON.parse(raw);
  } catch {
    return res.status(400).json({ error: "invalid_json" });
  }
  const url = process.env.VITE_SUPABASE_URL?.trim();
  const publicKey = process.env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!url || !publicKey) return res.status(503).json({ error: "temporarily_unavailable" });

  try {
    const response = await fetch(new URL("/rest/v1/rpc/pyclass_ai_submit_draft", url), {
      method: "POST",
      headers: { apikey: publicKey, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: token, p_request_key: key, p_draft: draft }),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const result = await response.json();
      if (result?.draft_id && typeof result.replayed === "boolean") {
        const { draft_id, replayed } = result;
        return res.status(replayed ? 200 : 201).json({ draft_id, status: "accepted", replayed });
      }
    } else {
      const { code, message } = await response.json().catch(() => ({}));
      const known = {
        PT401: [401, "invalid_integration_key"],
        PT409: [409, "idempotency_conflict"],
        PT413: [413, "draft_too_large"],
        PT422: [422, "invalid_draft"],
        PT429: [429, "draft_quota_reached"],
      }[code];
      if (known) {
        const [status, error] = known;
        const field = status === 422 && typeof message === "string" && /^[a-z._]+$/.test(message)
          ? message : undefined;
        return res.status(status).json({ error, ...(field ? { field } : {}) });
      }
    }
  } catch {
    // No payloads, credentials, or upstream error messages in application logs.
  }
  return res.status(503).json({ error: "temporarily_unavailable" });
}
