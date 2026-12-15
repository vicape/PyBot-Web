# Enlace de IA en un contenido de PyClass

## Para el docente
En el editor de tu contenido, junto a **Nueva unidad**, elegí **Generar enlace para IA**. Ese clic da permiso para leer solamente el índice de ese contenido (títulos de unidades, lecciones e ítems) y guardar una propuesta ahí. El enlace vence en 15 minutos y solo se puede canjear una vez. Copialo en el chat que tenga el conector PyClass y pedí, por ejemplo: «Completá este contenido con unidades de Python para chicos de 12–13, sin repetir lo que ya existe». No hace falta confirmar el permiso en otra pantalla de PyClass. Algunos asistentes pueden pedir su propia aprobación al usar una herramienta externa.

Abrí **Propuestas de IA para este contenido** y elegí **Actualizar propuestas** si ya estabas en la página. Revisá las unidades y lecciones. **Agregar unidades** las incorpora al final del mismo contenido privado en borrador, sin modificar lo existente, publicar o asignar. También podés descartar la propuesta. Un enlace nuevo o **Revocar enlace** invalida el anterior sin borrar borradores que ya se guardaron. No compartas ese enlace en otro chat o foro: la primera persona o herramienta que lo use con el conector obtiene ese permiso temporal.

## Instalación en el asistente
Registrá el MCP remoto de PyClass en **https://pybot-web.vercel.app/api/pyclass/v1/link-mcp** con transporte Streamable HTTP y método **sin autenticación** a nivel del conector. El descubrimiento solo enumera herramientas. El acceso al contenido exige el enlace temporal por cada solicitud. No pegues el endpoint público como si fuera el enlace de una clase: el enlace de la clase se genera dentro de PyClass. Este conector de enlaces convive con el conector anterior basado en claves.

Este diseño no instala un conector por pegar el enlace. En un chat que no tenga acceso a herramientas MCP o que no permita agregar conectores propios, el enlace no puede completar el trabajo. Consultá [conexiones MCP en ChatGPT](https://developers.openai.com/api/docs/guides/custom-mcp-server), [Claude](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities) o [requisitos de Gemini web](https://support.google.com/gemini/answer/17209137).

## Lanzamiento y verificación
- La migración es aditiva. No cambia el registro, el login existente, la API de borradores, el acceso a Classroom ni las reglas de edición de otros contenidos.
- Configurá `VITE_PYCLASS_AI_CLASS_LINKS=true` y `PYCLASS_AI_CLASS_LINKS_ENABLED=true` solamente en el entorno que tenga la migración. Para staging definí `PYCLASS_AI_LINK_ORIGIN` con el origen HTTPS exacto de la vista previa y usá un Supabase separado.
- El fragmento del enlace no se envía al abrir una página o vista previa. En la base se guardan hashes. Un canje da una sola sesión de hasta 20 minutos; solo se admite una propuesta, con reintento idéntico sin duplicación. Se revalida propietario y se bloquea la incorporación a contenidos compartidos o publicados. El modelo no recibe nombres de autores, texto de las lecciones ni datos de alumnos.
- Para deshabilitar el tráfico externo, apagar `PYCLASS_AI_CLASS_LINKS_ENABLED` y redeplegar; para bloquear acceso directo al RPC, revocar EXECUTE a anon de `pyclass_ai_content_link_redeem` y `pyclass_ai_content_link_submit`. No eliminar propuestas existentes.
- Pruebas HTTP: `node --test test/pyclassAiContentLink.test.mjs`. Prueba de base aislada: `PYCLASS_BASELINE_MIGRATIONS=… PGLITE_MODULE=… node test/manual/pyclass-ai-content-links-db.mjs`. Verificar aparte en el chat real del proveedor antes de declarar compatibilidad.
