# PyClass: registro verificado por correo

El login por Google y Classroom no cambian. La ruta de correo no asigna roles, ni requiere Google o institución. El nombre es público dentro del curso como nombre de perfil; se ingresa por correo, no por nombre.

## Habilitación solo después de probar en un proyecto aislado
- Habilitar Email/password, Confirm email y registro en Supabase. No habilitar autoconfirmación. Configurar contraseña de al menos 12 caracteres en el servidor. Verificar límites de envío y protección antiabuso, con SMTP propio verificado que entregue a direcciones externas. No guardar credenciales SMTP en Git ni en variables VITE.
- Lista de redirecciones: autorizar solo los orígenes exactos que se usan, con /auth/email-confirm y /auth/password-reset. No usar comodines para producción.
- En las plantillas Confirm signup y Reset password usar un enlace a {{ .RedirectTo }}#token_hash={{ .TokenHash }}. Mantener mensajes y enlaces de OAuth separados. Deshabilitar reescritura/tracking de enlaces en el proveedor. Probar enlace desde otro dispositivo y reutilización de enlace, recuperación expirada y cuenta duplicada.
- Solo después de validar envío y confirmación del lado servidor, incluir VITE_PYCLASS_EMAIL_AUTH=true y compilar en el entorno aislado. En producción por defecto queda apagado. El flag oculta el ingreso, no bloquea el API de Supabase: configuración del servidor y protección antiabuso son parte del lanzamiento.
- Usar dos cuentas de prueba verificadas sin Google ni institución: crear curso personal, invitar, asignar, entregar, evaluar y ver devolución/nota; probar acceso denegado a otra cuenta sin permisos y que no se altere el login de Google.

## Una cuenta por correo verificado
- La unicidad depende de Supabase Auth, no de una búsqueda pública de perfiles. No agregar un endpoint para saber si un correo existe, ni crear perfiles por fuera del usuario autenticado.
- Prueba obligatoria: ingresar con Google en pruebas, anotar el identificador de la cuenta y registrar una membresía ficticia. Cerrar sesión e intentar Crear cuenta con el mismo correo (también en mayúsculas). Esperar respuesta neutra, ninguna confirmación de alta, ningún segundo identificador ni segundo perfil y que la contraseña del intento no sirva para entrar. Volver a Google y comprobar que conserva el identificador, la membresía y los datos.
- Probar las dos secuencias con el mismo correo verificado: Google y luego alta por correo; correo confirmado y luego acceso con Google. Si Supabase vincula métodos compatibles, comprobar siempre que la cuenta y el perfil sean los mismos. No agregar una interfaz para vincular métodos ni fusionar cuentas con direcciones distintas.
- Referencia oficial: https://supabase.com/docs/guides/auth/auth-identity-linking
