# PyClass: registro verificado por correo

El login por Google y Classroom no cambian. La ruta de correo no asigna roles, ni requiere Google o institución. El nombre es público dentro del curso como nombre de perfil; se ingresa por correo, no por nombre.

## Habilitación solo después de probar en un proyecto aislado
- Habilitar Email/password, Confirm email y registro en Supabase. No habilitar autoconfirmación. Configurar contraseña de al menos 12 caracteres en el servidor. Verificar límites de envío y protección antiabuso, con SMTP propio verificado que entregue a direcciones externas. No guardar credenciales SMTP en Git ni en variables VITE.
- Lista de redirecciones: autorizar solo los orígenes exactos que se usan, con /auth/email-confirm y /auth/password-reset. No usar comodines para producción.
- En las plantillas Confirm signup y Reset password usar un enlace a {{ .RedirectTo }}#token_hash={{ .TokenHash }}. Mantener mensajes y enlaces de OAuth separados. Deshabilitar reescritura/tracking de enlaces en el proveedor. Probar enlace desde otro dispositivo y reutilización de enlace, recuperación expirada y cuenta duplicada.
- Solo después de validar envío y confirmación del lado servidor, incluir VITE_PYCLASS_EMAIL_AUTH=true y compilar en el entorno aislado. En producción por defecto queda apagado. El flag oculta el ingreso, no bloquea el API de Supabase: configuración del servidor y protección antiabuso son parte del lanzamiento.
- Usar dos cuentas de prueba verificadas sin Google ni institución: crear curso personal, invitar, asignar, entregar, evaluar y ver devolución/nota; probar acceso denegado a otra cuenta sin permisos y que no se altere el login de Google.
