import { useState } from "react";

export default function AgentLabPage() {
  const [prompt, setPrompt] = useState("Prepará una clase de Historia de 50 minutos para estudiantes de 15 años sobre la década perdida en Argentina (1980–1989). Diferenciá causas y consecuencias, proponé una actividad para comparar dos fuentes e incluí una pregunta de salida.");
  const [answer, setAnswer] = useState("");
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState("");
  const [incomplete, setIncomplete] = useState(false);
  const [retryCompact, setRetryCompact] = useState(false);
  const [lastPrompt, setLastPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(event, compact = false) {
    event.preventDefault();
    if (busy) return;
    const message = compact ? lastPrompt : prompt.trim();
    setBusy(true); setError(""); setRetryCompact(false);
    if (!compact) { setLastPrompt(message); setIncomplete(false); setAnswer(""); setUsage(null); }
    try {
      const response = await fetch("/api/agent-lab/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, compact }),
      });
      const data = await response.json();
      if (!response.ok) { setRetryCompact(Boolean(data.retryCompact) || compact); throw new Error(data.error || "Error del servidor"); }
      setIncomplete(Boolean(data.truncated));
      setAnswer(data.text || ""); setUsage(data.usage);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <main style={{ maxWidth: 850, margin: "40px auto", padding: 20, fontFamily: "system-ui", lineHeight: 1.6 }}>
    <h1>Agent Lab</h1>
    <p>Laboratorio de agentes educativos de PyClass · Mastra + Groq</p>
    <form onSubmit={run}>
      <label htmlFor="prompt">Consigna de prueba</label>
      <textarea id="prompt" value={prompt} onChange={e => setPrompt(e.target.value)} maxLength={2500}
        rows={6} style={{ display: "block", width: "100%", margin: "8px 0 16px", padding: 12, boxSizing: "border-box" }} />
      <button type="submit" disabled={busy || !prompt.trim()}>{busy ? "Generando…" : "Probar agente"}</button>
    </form>
    {error && <p role="alert" style={{ color: "crimson" }}>{error}</p>}
    {usage && <p>Tokens: entrada {usage.inputTokens ?? usage.promptTokens ?? "—"} · salida {usage.outputTokens ?? usage.completionTokens ?? "—"}</p>}
    {incomplete && <p role="status" style={{color:"#92400e"}}>La respuesta alcanzó el límite. {answer ? "Lo que ves es un borrador incompleto." : "No llegó a generar el borrador."}</p>}
    {(incomplete || retryCompact) && <button type="button" disabled={busy} onClick={event => run(event, true)}>Generar una versión más breve</button>}
    {answer && <section aria-live="polite"><h2>{incomplete ? "Respuesta parcial" : "Respuesta"}</h2><div style={{ whiteSpace: "pre-wrap" }}>{answer}</div></section>}
    <p style={{ marginTop: 32, fontSize: 13 }}>Entorno experimental. Usá consignas ficticias, sin datos de estudiantes. Nada se guarda ni se publica en PyClass.</p>
  </main>;
}
