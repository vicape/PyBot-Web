# PyClass: seguimiento pedagógico y asistentes, corte de prueba

Ruta en la vista previa privada: `/agent-lab?asistentes=1`. Agent Lab conserva su flujo habitual en `/agent-lab`. No hace falta configurar una cuenta adicional para operar la demostración una vez dentro de la vista previa.

## Qué verifica

- Docente: avance habilitado y total, pendientes y entregas por corregir. El caso de aceptación reproduce 36/50 (72%), con desglose 14/18, 8/10, 8/12, 3/5, 2/3 y 1/2. El segundo alumno comprueba los denominadores 24/40 y 24/50.
- Tutor: dos vistas simuladas con avances separados. Pistas progresivas para el material de Ecosistemas y una restricción simulada de evaluación que ni siquiera consulta al modelo.
- Sin cuenta real: las identidades son roles ficticios, no equivalen a validar el aislamiento de Supabase. No se consulta ni escribe ninguna tabla. No se acepta ningún identificador de un curso real, estudiante real o nota. 
- Ninguna pregunta docente, progreso, identificación o calificación se envía al proveedor. Configuración opcional: un intento acotado con el proveedor ya configurado para elegir entre dos pistas pedagógicas escritas; ante ausencia de clave, límite o respuesta no válida, se usa la pista local. El modelo no escribe la pista ni ve el material de ningún usuario. Conserva el bloqueo de producción y el límite existente; no es un límite distribuido para un colegio.
- El selector de escenarios no representa la futura interfaz de alumno: la app derivará identidad y rol en servidor. El formulario docente admite tres tipos delimitados de consulta; devuelve fuera de alcance antes que inferir métricas.

## Auditoría inicial de código (sin afirmar estado de migraciones activas)

- Progreso: `activityItemProgress.js` y `get_activity_item_progress` ya almacenan estado, identidad del snapshot/ítem y marcas temporales. El progreso actual usa ítems obligatorios del snapshot; no reemplazar su semántica con la nueva métrica de avance habilitado del curso.
- Seguimiento: `get_course_learning_status_overview` ya reúne snapshots, miembros, progreso, dedicación y entregas. Autoriza a docentes del curso o superadministradores en el SQL fuente. Su respuesta es amplia, incluso con correos: **no conectarla al proveedor**. Usar una vista de lectura autorizada y proyecciones mínimas, y verificar la versión desplegada, asignaciones por alumno y consistencia de identidades en pruebas.
- Videos: la implementación actual completa por posición o fin del medio. Mantener intacta la finalización actual mientras se compara en pruebas una medición separada por unión de intervalos realmente reproducidos. Para videos sin telemetría o historial, mostrar «Sin datos de cobertura». No reinterpretar registros antiguos como cobertura real.
- Dedicación, evaluación, feedback y exportaciones requieren verificar permisos, métricas e historial en staging. El tutor real necesita una sesión verificada, selección del contexto por permisos, controles docentes, validación con dos cuentas y revisión de tratamiento de datos de menores. Analítica exportable, telemetría, sincronización y publicación no están incluidas en este corte.

## Pruebas y reversión

`node --test test/agent-lab/*.test.mjs`. Para volver al estado anterior se puede revertir el cambio en la rama de vista previa; no hay migraciones ni escrituras que revertir.

### Verificación complementaria de permisos

Se verificaron 73 migraciones del repositorio en Postgres desechable local y se ejecutó `supabase/tests/learning_assistants_isolation.sql`. Los registros son transaccionales y se revierten. Las aserciones cubren: docente de su propio curso, rechazo entre cursos, restricciones de la asignación individual, dos alumnos con avances independientes, rechazo de acceso directo entre alumnos y una persona que actúa de alumna en un curso y docente en otro. El entorno simula localmente el rol `authenticated` y las funciones de identidad de Supabase; **no es una prueba de login, token real ni integración HTTP**.

Para repetirlo, copiar `scripts/test-learning-assistants-isolation.mjs` a una carpeta temporal, instalar allí `@electric-sql/pglite@0.6.3` y pasar como argumento la raíz de una copia del repositorio. No agrega dependencias a PyClass ni toca ningún proyecto alojado.

### Inicio de sesión real en un entorno desechable

`scripts/test-learning-assistants-real-login.mjs` prueba la ruta de lectura local `server/learningAssistantsAuthenticatedTest.js` con Supabase Auth (GoTrue v2.176.0), PostgREST v12.2.3 y PostgreSQL 17.12. Es una prueba real por HTTP y base de datos; no simula la firma ni el rol. No se conecta al servicio alojado, al asistente de IA ni a producción. Tres identidades ficticias (docente, alumno A, alumno B) inician sesión con contraseña, sin SMTP. La prueba comprueba 36/50 y 24/50, rechazo sin token o con token inválido, de alumno como docente, entre cursos y de una asignación individual a otro alumno. No se devuelven nombres, correos ni identificadores. El adaptador rechaza entornos alojados y solo acepta loopback explícito; no se agregó una ruta al sitio.

Para repetir: preparar una carpeta temporal con `pg` y `embedded-postgres@17.12.0-beta.19` (Linux x64), los binarios oficiales `gotrue-bin` y `postgrest-bin` de las versiones de arriba, un clúster nuevo `pgdata` inicializado con PostgreSQL (usuario postgres y contraseña local aleatoria en un archivo restringido `pg-pass`), y copiar el script a esa carpeta. Ejecutarlo **desde** la carpeta temporal con la raíz del repositorio como argumento. El script inicia tres servicios exclusivamente en `127.0.0.1`, usa una base de nombre aleatorio, y la elimina y termina los procesos al cerrar. No usar credenciales alojadas ni un clúster existente. El arranque local reproduce las funciones básicas de identidad e infraestructura de Supabase; quedan fuera integraciones externas, permisos institucionales y la experiencia UI autenticada.

Este corte solo valida una lección con la semántica actual de snapshots y asignación. No define el denominador histórico del curso, no interpreta una asignación individual como habilitada para todos y no autoriza publicar el tutor para alumnos reales.

### Interfaz autenticada en el laboratorio local

El ensayo `--ui` monta el flujo React de `qa/learning-assistants/` en un DOM de pruebas. Simula la interacción con el formulario y los botones, pero **no** simula la red: el login pasa por GoTrue real y las consultas por PostgREST y PostgreSQL locales. El docente obtiene el resumen de la lección; alumno A ve 36/50, alumno B 24/50. El tutor presenta dos pistas sucesivas en la práctica, muestra ayuda restringida en la evaluación autorizada y rechaza el acceso desde la cuenta sin asignación. Al salir se limpian el token y los resultados de la pantalla. No se afirma revocación global del token ni se usan cuentas o servicios externos.

Para el ensayo, instalar las dependencias habituales del repositorio, agregar `happy-dom` solo a la carpeta temporal de pruebas y usar `node test-learning-assistants-real-login.mjs /ruta/al/repositorio --ui` desde esa misma carpeta. El token vive en memoria; el entorno de prueba no usa correo real, no llama a Groq y ningún archivo de este laboratorio está enlazado desde la aplicación publicada. El resultado valida funcionalidad y autorización en un DOM automatizado, no la apariencia final, uso con menores o una prueba completa de navegador en el sitio alojado.

### Cobertura de video, cálculo candidato independiente

`src/platform/videoCoverage.js` calcula el porcentaje a partir de la unión de intervalos vistos; usa los rangos `played` del reproductor HTML, no su posición, buffer ni evento de fin. Ver 0:00–2:00 y 9:00–10:00 devuelve 30%; repetir tramos no incrementa el tiempo cubierto. Una fuente que no informa rangos devuelve «sin datos». El umbral opcional se compara sin redondear. El cálculo no pretende medir atención o tiempo real de permanencia. Aún no se usa para modificar la finalización actual ni se escribe en la base de datos; quedan la persistencia, las pruebas de reproductores y la integración en Seguimiento. Referencia: [HTML Standard, media elements](https://html.spec.whatwg.org/multipage/media.html).

### Progreso de una lección asignada a un subconjunto

El adaptador local de lectura ahora distingue entre una lección para todo el curso y otra con asignaciones individuales. El resumen docente de la segunda usa solo la intersección de la matrícula vigente y la lista completa de destinatarios. No cuenta registros históricos de quien ya no tiene acceso. La lista se consulta con el token docente y las políticas existentes; si llega vacía, incompleta o inconsistente, se devuelve «no disponible» en vez de tomar a todo el curso como denominador. No expone la lista individual en la respuesta. Los contratos de transporte cubren esos casos y el guion de ensayo autenticado incluye una aserción del nuevo resultado. Esta proyección sigue siendo local, limitada a una lección; falta el agregado canónico por curso, y no introduce escrituras, migraciones ni cambios de permisos.
