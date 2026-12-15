import { Agent } from "@mastra/core/agent";
import { createGroq } from "@ai-sdk/groq";

const windows = new Map();
function allow(ip) {
  const now = Date.now();
  for (const [key, item] of windows) if (now - item.start > 60000) windows.delete(key);
  const current = windows.get(ip) || { start: now, count: 0 };
  if (current.count >= 5) return false;
  current.count += 1;
  windows.set(ip, current);
  return true;
}
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido" });
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && new URL(origin).host !== host) return res.status(403).json({ error: "Origen no permitido" });
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0];
  if (!allow(ip)) return res.status(429).json({ error: "Límite de 5 solicitudes por minuto alcanzado" });
  const key = process.env.GROQ_API_KEY;
  if (!key) return res.status(503).json({ error: "Agent Lab requiere GROQ_API_KEY en Vercel" });
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!message || message.length > 2500) return res.status(400).json({ error: "Escribí una consigna de hasta 2500 caracteres" });
  try {
    const groq = createGroq({ apiKey: key });
    const agent = new Agent({
      name: "PyClass Educational Agent",
      instructions: "Sos un docente experto. Respondé en español claro y preciso. Si se solicita una lección, incluí objetivos, contexto histórico, desarrollo, ejemplos, actividad y preguntas de evaluación. No inventes datos ni fuentes; reconocé incertidumbres.",
      model: groq(process.env.GROQ_MODEL || "openai/gpt-oss-20b"),
    });
    const result = await agent.generate(message, { maxSteps: 1 });
    return res.status(200).json({ text: result.text, usage: result.usage || null });
  } catch (error) {
    const status = error?.statusCode === 429 || error?.status === 429 ? 429 : 502;
    return res.status(status).json({ error: status === 429 ? "Cuota del proveedor agotada temporalmente" : "No se pudo completar la consulta con Groq" });
  }
}
