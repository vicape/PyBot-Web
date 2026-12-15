# Agent Lab

Piloto docente de PyClass para cualquier materia, aislado de los cursos reales.
La prueba inicial usa una clase de Historia sobre la década perdida en Argentina.
El prototipo genera un borrador para revisar; no guarda ni publica material.

## Probar
- `npm ci && npm run build && node --test test/agent-lab/contract.test.mjs`. Para llamadas reales, usar solamente un entorno local
  o una vista previa de acceso restringido, nunca la URL pública.
- Configurar `AGENT_LAB_ENABLED=true` y `GROQ_API_KEY` solo del lado del servidor.
  No incluir la clave en código, variables VITE ni chats. En producción el endpoint
  permanece apagado incluso si las variables están presentes.
- Verificar en Groq que la organización usa el plan gratuito antes de la primera
  llamada real. No se activa facturación desde PyClass.
- El límite en memoria por instancia es solo preventivo en el piloto. Hace falta
  una cuota persistente global y por docente antes de abrirlo al público.
- Evaluar precisión histórica, claridad para la edad, utilidad de la actividad y
  evaluación alineada. Medir tiempo y tokens; distinguir pruebas simuladas de IA real.
