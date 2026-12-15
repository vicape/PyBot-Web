import { useState } from "react";

export default function AgentLabPage() {
  const [prompt, setPrompt] = useState("Prepará una clase de Historia de 50 minutos para estudiantes de 15 años sobre la década perdida en Argentina (1980–1989). Diferenciá causas y consecuencias, proponé una actividad para comparar dos fuentes e incluí una pregunta de salida.");
  const [answer, setAnswer] = useState("");
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(event) {
    event.preventDefault();
    setBusy(true); setError(""); setAnswer(""); setUsage(null);
    try {
      const response = await fetch("/api/agent-lab/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: prompt }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Error del servidor");
      setAnswer(data.text || "Sin respuesta"); setUsage(data.usage);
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
    {answer && <section aria-live="polite"><h2>Respuesta</h2><div style={{ whiteSpace: "pre-wrap" }}>{answer}</div></section>}
    <p style={{ marginTop: 32, fontSize: 13 }}>Entorno experimental. Usá consignas ficticias, sin datos de estudiantes. Nada se guarda ni se publica en PyClass.</p>
  </main>;
}
