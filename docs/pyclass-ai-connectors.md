# PyClass: conectar asistentes de IA

PyClass es dueño de la API, las claves y los borradores. No hace falta una cuenta ni una clave de OpenAI, Anthropic o Google para usar la API. No se cambia el inicio de sesión de PyClass ni la integración opcional con Classroom.

## Dos entradas, una bandeja
* **MCP remoto (Streamable HTTP):** `https://pybot-web.vercel.app/api/pyclass/v1/mcp`. Herramienta `submit_pyclass_draft`.
* **API REST:** `POST https://pybot-web.vercel.app/api/pyclass/v1/drafts`. Ver [contrato OpenAPI](pyclass-ai-drafts.openapi.json). Si importás el contrato en tu herramienta, reemplazá el servidor de ejemplo por `https://pybot-web.vercel.app`.

En **Inicio → Borradores de IA → Conectar un asistente** creá una clave distinta para cada cliente que uses. Configurala como secreto en el cliente, nunca en el chat o en la URL. El encabezado es `Authorization: Bearer <clave de PyClass>`. Podés revocar la clave en PyClass. La misma cuota, validación, caducidad e idempotencia se aplican en ambas entradas. No se listan datos académicos; no se publica, modifica, califica ni asigna contenido. Para usar el borrador entrá a PyClass, revisalo y elegí **Importar para editar**.

Ejemplo de pedido: «Prepará un curso de ESP32 para Y8, con tres actividades y una rúbrica de cuatro niveles. Guardalo como borrador en PyClass, sin publicarlo». El cliente debe mantener el mismo identificador y contenido al reintentar.

## Compatibilidad

| Cliente | Qué se necesita |
| --- | --- |
| Claude web y escritorio | Un conector remoto que permita un encabezado fijo de autorización, según las [opciones de Anthropic](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities). |
| ChatGPT normal | OpenAI documenta [la instalación de un MCP privado con OAuth](https://developers.openai.com/api/docs/guides/custom-mcp-server). Este endpoint con clave no equivale a una app instalada; falta el inicio de sesión integrado y la verificación desde un chat. |
| Gemini web | Google [limita actualmente las apps personalizadas en Gemini a cuentas personales en Estados Unidos y en inglés](https://support.google.com/gemini/answer/17209137). No se puede prometer la conexión nativa desde Argentina ni con cuentas escolares. Otros clientes basados en Gemini pueden usar MCP o REST si admiten la autenticación correspondiente. |
| Otros asistentes o automatizaciones | Cliente MCP Streamable HTTP que admita encabezados fijos, o capacidad para llamar a una API REST con credenciales protegidas. |

Para un cliente que no pueda conectarse ni llamar una API, el modelo puede preparar el paquete según el contrato, pero no guardarlo por sí solo.

## Antes de habilitar la conexión con un clic
Usar un servicio OAuth con audiencia exclusiva del MCP de PyClass, consentimiento explícito y un alcance de envío de borradores. Los tokens OAuth de integraciones no pueden ser sesiones normales del sitio ni credenciales de Supabase: los alcances OIDC por sí solos no limitan el acceso a las tablas de PyClass. Mantener separados los tokens y no activar la emisión a terceros en el proyecto de producción sin probar ese aislamiento. Verificar la revocación en PyClass y probar los chats reales con cuentas ficticias antes de hacer público el conector.
