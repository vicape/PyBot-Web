import { Agent } from "@mastra/core/agent";
import { createGroq } from "@ai-sdk/groq";
import { prepareLabRequest, modelBrief, DRAFT_INSTRUCTIONS, validateDraft } from "../../src/lib/agentLabDraft.js";
import { labImages } from "../../src/lib/agentLabImages.js";

const MAX_OUTPUT_TOKENS = 4200;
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
  if (process.env.VERCEL_ENV === "production" || process.env.AGENT_LAB_ENABLED !== "true") {
    return res.status(503).json({ error: "El piloto todavía no está habilitado en este entorno" });
  }
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin) {
    let sameHost = false;
    try { sameHost = new URL(origin).host === host; } catch { /* Rechazar orígenes inválidos. */ }
    if (!sameHost) return res.status(403).json({ error: "Origen no permitido" });
  }
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0];
  if (!allow(ip)) return res.status(429).json({ error: "Límite de 5 solicitudes por minuto alcanzado" });
  const key = process.env.GROQ_API_KEY;
  if (!key) return res.status(503).json({ error: "Agent Lab requiere GROQ_API_KEY en Vercel" });
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  const guided = req.body?.parameters != null ? prepareLabRequest(req.body) : null;
  if (guided?.error) return res.status(400).json({ error: guided.error });
  if ((!guided && !message) || message.length > 2500) return res.status(400).json({ error: "Escribí una consigna de hasta 2500 caracteres" });
  const compact = req.body?.compact === true;
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-20b";
  try {
    const groq = createGroq({ apiKey: key });
    const agent = new Agent({
      id: "pyclass-educational-pilot",
      maxRetries: 0,
      name: "PyClass Educational Agent",
      instructions: guided ? DRAFT_INSTRUCTIONS : "Sos el asistente docente de PyClass, una plataforma educativa para cualquier materia. Respondé en español claro, adaptado a la edad, materia y duración pedidas. Para una lección, distinguí objetivos observables, apertura, desarrollo, actividad del alumnado y cierre o evaluación. Si hay lagunas o datos inciertos, marcá qué falta verificar; no inventes hechos, citas ni fuentes. Preparás borradores: no publicás ni pedís nombres, notas u otros datos de estudiantes. Entregá primero todos los componentes solicitados y ajustá la extensión antes que omitir el cierre. " + (compact ? "Redactá una versión completa y compacta de hasta 450 palabras. No omitas la actividad ni el cierre si fueron solicitados." : "Para una sola clase, apuntá a unas 700 palabras como máximo, salvo pedido explícito de otro formato."),
      model: groq(model),
    });
    const result = await agent.generate(guided ? modelBrief(guided) : message, {
      maxSteps: 1,
      modelSettings: { maxOutputTokens: MAX_OUTPUT_TOKENS },
      providerOptions: /^openai\/gpt-oss-(20|120)b$/.test(model) ? { groq: { reasoningEffort: "low" } } : undefined,
      abortSignal: AbortSignal.timeout(25000),
    });
    const text = typeof result.text === "string" ? result.text.trim() : "";
    const usage = result.usage || null;
    const finishReason = await result.finishReason;
    const truncated = finishReason === "length" || (usage?.outputTokens ?? usage?.completionTokens ?? 0) >= MAX_OUTPUT_TOKENS;
    if (guided) {
      const validated = validateDraft(text, guided, truncated);
      const pictures = validated.draft && guided.searchImage ? await labImages(guided.imageQuery) : {images:[],imageStatus:"off"};
      return res.status(200).json({ ...validated, ...pictures, truncated, usage, sources: guided.sources,
        minutes: guided.type === "lesson" ? guided.minutes : [], language: guided.language, type:guided.type, maxWords: guided.maxWords });
    }
    if (!text && !truncated) {
      return res.status(502).json({ error: "No llegó una respuesta de Groq. Probá de nuevo con una consigna más breve.", retryCompact: true });
    }
    return res.status(200).json({ text, usage, truncated });
  } catch (error) {
    const status = error?.statusCode === 429 || error?.status === 429 ? 429 : 502;
    return res.status(status).json({ error: status === 429 ? "Cuota del proveedor agotada temporalmente" : "No se pudo completar la consulta con Groq" });
  }
}
