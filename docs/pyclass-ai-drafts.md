# API docente de PyClass: borradores de IA v1
Compatible con asistentes o conectores que puedan realizar solicitudes HTTP autenticadas. No requiere contratar ni integrar un proveedor de IA en PyClass. No es un servidor MCP ni un conector OAuth administrado.

## Flujo
1. En una vista previa habilitada, abrir **Cuenta → Borradores de IA y claves de conexión**. Crear una clave de 30 días por asistente y guardarla en el gestor de secretos del conector, nunca en el prompt.
2. Configurar el origen de la vista previa en el [contrato OpenAPI](./pyclass-ai-drafts.openapi.json). Si se usa un intermediario, debe conservar Authorization y generar un Idempotency-Key estable por operación.
3. Enviar un paquete como el [ejemplo ESP32](./examples/pyclass-ai-sensores.json). Puede incluir un curso personal nuevo, materiales de texto y rúbricas cualitativas o por puntos, juntos o por separado. La IA no recibe credenciales del docente ni datos de alumnos.
4. En PyClass, abrir el borrador, desplegar sus materiales y criterios y elegir **Importar para editar**. La importación es atómica y no se repite si se presiona de nuevo. Los contenidos quedan en una biblioteca privada, las rúbricas en el repositorio personal y el curso queda vacío de alumnos. No se vinculan ni asignan automáticamente. Revisar y asignar desde el flujo habitual.

Ejemplo (usar una URL de pruebas y una clave real únicamente desde un entorno seguro):
```sh
curl --fail-with-body "${PYCLASS_BASE_URL}/api/pyclass/v1/drafts" \
  -H "Authorization: Bearer ${PYCLASS_DRAFT_KEY}" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: esp32-curso-001' \
  --data-binary @docs/examples/pyclass-ai-sensores.json
```

## Activación y límites de la primera versión
- Aplicar la migración en una base aislada y usar su clave **pública** y URL de Supabase. Activar solo en la vista previa `PYCLASS_AI_DRAFTS_ENABLED=true` (servidor) y `VITE_PYCLASS_AI_DRAFTS=true` (pantalla). No se requiere una service-role key.
- En el entorno de prueba, verificar dos cuentas: curso/material/rúbrica importados por su dueño, y acceso de otro usuario bloqueado. Mantener desactivado en producción hasta comprobar este recorrido.
- El contrato acepta únicamente texto, no archivos, HTML interpretado, enlaces ejecutables ni IDs de registros ajenos. No usar nombres ni datos de alumnos en el texto generado. Cuestionarios autocorregibles, importación a un curso existente, conectores OAuth/MCP y adjuntos están fuera de v1.
- Las claves solo pueden presentar borradores, se pueden revocar y se guardan como huellas. El docente puede tener 5 claves activas; la bandeja admite 30 envíos por hora y 100 pendientes por cuenta. Un reintento idéntico no consume otro lugar.
- Retiro: desactivar las dos variables y volver a desplegar. Si se requiere detener también PostgREST, revocar `EXECUTE` para `anon` sobre `public.pyclass_ai_submit_draft(text,text,jsonb)`. Las importaciones previas no se borran.

## Verificación
- `node --test test/pyclassAiDrafts.test.mjs` valida contrato, controles de entrada, idempotencia y el filtrado de errores del adaptador HTTP.
- La prueba SQL efímera de `test/manual/pyclass-ai-drafts-db.mjs` se ejecuta con PGlite disponible (opcionalmente `PGLITE_MODULE`) y `PYCLASS_BASELINE_MIGRATIONS` apuntando a la copia ya preparada del esquema académico de pruebas, sin migraciones ni datos exclusivos de producción. No usar una base alojada con este guion.
