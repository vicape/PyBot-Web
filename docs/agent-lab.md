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

## Ficha guiada del piloto
- Campos para tipo, idioma y opciones personalizadas; detección local de parámetros comunes desde la consigna libre.
- Validación de extensión y tiempos. Si la ficha supera el tope no se recorta: queda pendiente una versión más breve.
- Las fuentes se mantienen literalmente y las evidencias citadas se cotejan con ellas. La interpretación queda para revisión docente.
- Imágenes locales (solo navegador) o candidatas CC0/PDM/CC BY/CC BY-SA de Openverse, con autor, licencia y página original. No se afirma que Openverse avale el contenido.
- Pruebas: `node --test test/agent-lab/*.test.mjs`.

## Material visto en clase
En «Evaluación» se puede pegar un enlace HTTPS público (HTML, TXT o Markdown), un enlace a Google Docs cuyo texto sea accesible sin sesión, o un enlace a una colección, unidad o lección propia de PyClass. Para enlaces de PyClass se usa la sesión habitual y su permiso de lectura; nunca se consultan alumnos, entregas ni calificaciones. Los documentos privados externos no se fuerzan a compartir: se puede pegar el fragmento o adjuntar un TXT/Markdown.
El análisis devuelve temas con evidencia literal verificable. El docente elige qué evaluar; por defecto se instruye al generador a limitarse a la selección y se verifica su lista declarada. Todavía requiere revisión docente de cada consigna. No se persiste el archivo, el material ni la evaluación. El análisis lee hasta 8.500 caracteres y avisa si es parcial.

Material de referencia también está disponible fuera del modo Evaluación. Leé PDFs públicos con texto, con páginas opcionales y fragmentos identificados por página física; archivos escaneados o protegidos requieren texto pegado. El piloto analiza hasta 110 páginas y envía solo extractos. En “Más opciones”, un máximo explícito activa un objetivo aproximado del 93% y marca la ficha como corta si no llega al 80%; nunca se supera el máximo publicado.

### Piloto de especialistas
- Plan pedagógico y selección de fragmentos antes de generar. Se limita el trabajo extra a una revisión de secciones clave en casos con fuentes o evaluaciones complejas. No se reintenta una revisión que supera la cuota o el tiempo.
- `?piloto=directo` muestra el flujo de una sola consulta; `?piloto=especialistas` muestra consultas, tokens reportados y tiempo del servidor para comparar. Ambos usan las mismas fuentes recuperadas. La revisión no es una certificación.
- `?perfiles=1` abre la biblioteca del proyecto aislado **PyClass Auth Staging**. Los perfiles activos requieren sesión de pruebas; sin sesión se aplican las reglas incorporadas. Solo superadministradores o editores autorizados para ese piloto pueden guardar y activar; probar una versión no la publica. No guarda datos de estudiantes. Los perfiles no están habilitados en producción.

Ensayo A/B inicial, una corrida por modo con el mismo PDF público del SV106 y la misma solicitud: ambos eligieron páginas 18–21, 52 y 62. Directo: 4.069 tokens reportados, 1,2 s de generación, sin evidencia literal verificada. Especialistas: 6.292 tokens reportados, 12,2 s de servidor, tres referencias verificadas y advertencias sobre pasos de guardado. Los dos borradores se marcaron incompletos. No es una evaluación generalizada ni un procedimiento operativo verificado.
