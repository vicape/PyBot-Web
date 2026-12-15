import submitDraft from "./drafts.js";

const legacyVersions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const keyPattern = /^[A-Za-z0-9._-]{8,120}$/;
const bearerPattern = /^Bearer pca_[a-f0-9]{64}$/;
const tool = {
  name: "submit_pyclass_draft",
  title: "Guardar borrador en PyClass",
  description: "Guarda en PyClass un paquete privado con curso, materiales, actividades o rúbricas. Solo cuando el usuario pida guardarlo. No publica, asigna ni accede a alumnos. No incluyas datos personales de alumnos. Usá un UUID nuevo por envío y conservá el mismo UUID y paquete para reintentos.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      idempotency_key: { type: "string", pattern: "^[A-Za-z0-9._-]{8,120}$" },
      draft: {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "course": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "title": {
                "type": "string",
                "minLength": 1,
                "maxLength": 160
              }
            },
            "required": [
              "title"
            ]
          },
          "materials": {
            "type": "array",
            "minItems": 1,
            "maxItems": 12,
            "items": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "kind": {
                  "type": "string",
                  "enum": [
                    "material",
                    "example",
                    "exercise",
                    "assignment"
                  ]
                },
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 160
                },
                "text": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 12000
                }
              },
              "required": [
                "kind",
                "title",
                "text"
              ]
            }
          },
          "rubrics": {
            "type": "array",
            "minItems": 1,
            "maxItems": 4,
            "items": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "name": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 160
                },
                "description": {
                  "type": "string",
                  "maxLength": 1500
                },
                "scoring_mode": {
                  "type": "string",
                  "enum": [
                    "qualitative",
                    "points"
                  ],
                  "description": "En points todos los niveles incluyen puntos; en qualitative se omiten."
                },
                "criteria": {
                  "type": "array",
                  "minItems": 1,
                  "maxItems": 12,
                  "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "properties": {
                      "name": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 160
                      },
                      "description": {
                        "type": "string",
                        "maxLength": 1500
                      },
                      "levels": {
                        "type": "array",
                        "minItems": 2,
                        "maxItems": 6,
                        "items": {
                          "type": "object",
                          "additionalProperties": false,
                          "properties": {
                            "name": {
                              "type": "string",
                              "minLength": 1,
                              "maxLength": 160
                            },
                            "descriptor": {
                              "type": "string",
                              "minLength": 1,
                              "maxLength": 1500
                            },
                            "points": {
                              "type": "integer",
                              "minimum": 0,
                              "maximum": 999
                            }
                          },
                          "required": [
                            "name",
                            "descriptor"
                          ]
                        }
                      }
                    },
                    "required": [
                      "name",
                      "levels"
                    ]
                  }
                }
              },
              "required": [
                "name",
                "scoring_mode",
                "criteria"
              ]
            }
          }
        },
        "required": [
          "title"
        ],
        "anyOf": [
          {
            "required": [
              "course"
            ]
          },
          {
            "required": [
              "materials"
            ]
          },
          {
            "required": [
              "rubrics"
            ]
          }
        ]
      },
    },
    required: ["idempotency_key", "draft"],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
};
const toolErrors = {
  400: "El envío requiere un identificador válido.",
  409: "Ese identificador ya corresponde a otro borrador. Usá otra clave solo si se trata de un envío nuevo.",
  413: "El paquete es demasiado grande. Reducí el borrador y volvé a intentarlo.",
  422: "El borrador no cumple el formato aceptado por PyClass.",
  429: "Se alcanzó el límite de envíos o la bandeja está llena.",
  503: "PyClass no está disponible. Reintentá con el mismo paquete y el mismo identificador.",
};
const isObject = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
const error = (res, status, id, code, message) => res.status(status).json({
  jsonrpc: "2.0", id, error: { code, message },
});
const complete = (res, id, result) => res.status(200).json({ jsonrpc: "2.0", id, result });
const authRequired = (res, id) => {
  res.setHeader("WWW-Authenticate", 'Bearer realm="PyClass MCP"');
  return error(res, 401, id, -32001, "Se necesita una clave de PyClass válida.");
};

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.PYCLASS_AI_DRAFTS_ENABLED !== "true") {
    return error(res, 404, null, -32004, "Conector no disponible");
  }
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== "https://pybot-web.vercel.app") {
    return error(res, 403, null, -32003, "Origin no permitido");
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return error(res, 405, null, -32005, "Este conector no abre un canal SSE independiente");
  }
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) {
    return error(res, 415, null, -32600, "Usá application/json");
  }

  let body;
  try {
    const raw = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    if (typeof raw !== "string") return error(res, 400, null, -32600, "Solicitud inválida");
    if (Buffer.byteLength(raw) > 100 * 1024) return error(res, 413, null, -32600, "Solicitud demasiado grande");
    body = JSON.parse(raw);
  } catch {
    return error(res, 400, null, -32700, "JSON inválido");
  }
  if (!isObject(body) || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return error(res, 400, null, -32600, "Solicitud inválida");
  }
  const { method, params } = body;
  const hasId = Object.hasOwn(body, "id");
  const id = hasId ? body.id : null;
  if (hasId && (typeof id !== "string" && !Number.isSafeInteger(id))) {
    return error(res, 400, null, -32600, "Identificador inválido");
  }
  const protocol = req.headers["mcp-protocol-version"];
  if (protocol !== undefined && !legacyVersions.includes(protocol)) {
    return error(res, 400, id, -32600, "Versión de MCP no compatible");
  }
  const authorization = req.headers.authorization;
  if (typeof authorization !== "string" || !bearerPattern.test(authorization)) {
    return authRequired(res, id);
  }
  // Notifications never trigger writes. The transport has no persistent sessions.
  if (!hasId) return res.status(202).end();
  if (method === "initialize") {
    if (!isObject(params) || typeof params.protocolVersion !== "string") {
      return error(res, 200, id, -32602, "Falta protocolVersion");
    }
    return complete(res, id, {
      protocolVersion: legacyVersions.includes(params.protocolVersion) ? params.protocolVersion : legacyVersions[0],
      capabilities: { tools: {} },
      serverInfo: { name: "pyclass", version: "1.0.0" },
      instructions: "Crea borradores privados. La revisión, importación y publicación son acciones de la persona en PyClass.",
    });
  }
  if (method === "ping") return complete(res, id, {});
  if (method === "tools/list") return complete(res, id, { tools: [tool] });
  if (method !== "tools/call") return error(res, 200, id, -32601, "Método no disponible");
  if (!isObject(params) || params.name !== tool.name) {
    return error(res, 200, id, -32602, "Herramienta no disponible");
  }
  const args = params.arguments;
  if (!isObject(args) || Object.keys(args).length !== 2 ||
      typeof args.idempotency_key !== "string" || !keyPattern.test(args.idempotency_key) || !isObject(args.draft)) {
    return error(res, 200, id, -32602, "Enviá un borrador y su identificador de reintento");
  }
  // The same production API validates permissions, expiration, quota and the draft schema.
  // Never add a second write path or forward client-supplied identity.
  let status, outcome;
  await submitDraft({
    method: "POST",
    headers: { authorization, "idempotency-key": args.idempotency_key, "content-type": "application/json" },
    body: args.draft,
  }, {
    setHeader() {},
    status(value) { status = value; return this; },
    json(value) { outcome = value; },
  });
  if (status === 401) return authRequired(res, id);
  const ok = status === 200 || status === 201;
  const result = ok
    ? { ...outcome, inbox_url: "https://pybot-web.vercel.app/dashboard/ai-drafts", published: false, assigned: false }
    : { error: outcome?.error ?? "temporarily_unavailable", ...(outcome?.field ? { field: outcome.field } : {}) };
  return complete(res, id, {
    content: [{
      type: "text",
      text: ok ? "Borrador guardado en PyClass. No se publicó ni se asignó nada. " + result.inbox_url
        : toolErrors[status] ?? toolErrors[503],
    }],
    structuredContent: result,
    ...(ok ? {} : { isError: true }),
  });
}
