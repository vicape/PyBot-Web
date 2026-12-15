# Agent Lab — implementación inicial

Laboratorio de agentes dentro de PyBot-Web, aislado de PyClass.

## Arquitectura comprobada
- El repositorio actual usa React + Vite, React Router y despliegue Vercel; no es Next.js.
- Frontend: ruta pública `/agent-lab` sin autenticación, con chat, pruebas de clases y panel de métricas.
- Backend: endpoint serverless `/api/agent-lab/chat`; jamás exponer `GROQ_API_KEY` en Vite ni en el navegador.
- Agente: Mastra (TypeScript) conectado a la API oficial de Groq, sujeto a validación de compatibilidad con el runtime de Vercel.
- Seguridad: controles de tasa por IP, protección contra abuso, topes de tokens y solicitudes, límite diario global, mensajes de error cuando se agota la cuota; nunca facturación automática.
- Calidad: conjunto fijo de consignas educativas y rúbrica de exactitud, pertinencia curricular, claridad y utilidad; revisión humana de materiales antes de publicar.
- Futuro: integrar login y cuotas internas por docente sin crear automáticamente cuentas gratuitas del proveedor ni intentar multiplicar sus cuotas.

## Criterios de aceptación
1. La ruta /agent-lab se abre sin login, sin exponer secretos.
2. El backend rechaza consultas si falta la clave o se alcanza el límite.
3. El panel muestra solicitudes y tokens efectivamente reportados por Groq.
4. PyClass conserva sus rutas y comportamiento existentes.
5. No se publica material directamente sin revisión docente.

## Configuración pendiente
Crear cuenta Groq y cargar `GROQ_API_KEY` como variable de entorno privada en Vercel. Nunca registrar ni enviar la clave en el frontend.
