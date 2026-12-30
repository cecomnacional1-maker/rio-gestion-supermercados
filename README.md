# Río Gestión

Aplicación web estática y adaptable para gestión multi-tienda. `app.js` usa Supabase para autenticación, catálogos y reportes; las políticas RLS y la Edge Function `manage-users` deben estar desplegadas y probadas para que la publicación sea segura.

## Probar en local

Abre `index.html` en un navegador o inicia un servidor estático desde esta carpeta:

```sh
python3 -m http.server 4173
```

Después visita `http://localhost:4173`.

## Publicar en Vercel

Si el repositorio ya está conectado a Vercel, reemplaza los archivos del frontend en GitHub y confirma los cambios en la rama que despliega el proyecto. Vercel generará una nueva publicación automáticamente.

Para una configuración estática, usa el preset **Other**, sin comando de compilación, y publica desde la raíz del proyecto (donde está `index.html`).

La publicación será accesible por Internet. Antes de usar datos reales, valida inicio de sesión, políticas RLS y permisos de cada rol en el sitio publicado.

## Preparar Supabase

Esta entrega no incluye `supabase/setup.sql`: se prepara para una instalación que ya tiene las tablas base de Río Gestión. Para una base existente, aplica las migraciones indicadas en **Actualizar una instalación existente**, en el orden señalado. Mantén las claves Secret/Service Role fuera del navegador y del repositorio.

### Edición de tiendas y cuentas administrativas

Después de aplicar la configuración base de RLS:

1. Ejecuta `supabase/admin-management.sql` para permitir que solo el administrador cambie el nombre y la región de una tienda. Los roles con permiso conservan la edición de capacidades según las políticas existentes.
2. Despliega el código de `supabase/functions/manage-users/index.ts` como Edge Function `manage-users` (por ejemplo, con `supabase functions deploy manage-users`).
3. Configura `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` como secretos de la función en Supabase. La clave `service_role` nunca debe agregarse a `app.js` ni publicarse en Vercel.

La función permite que el administrador edite el nombre, rol, región/tienda y estado de cuentas subordinadas. El nombre de usuario no se modifica desde la interfaz.

### Roles y permisos de las cuentas

Después de instalar las tablas y políticas base, ejecuta `supabase/reception-access-and-data.sql`. Esta migración agrega **CENDI Guatire** a Capital y **CENDI 4 de Mayo** a Insular, crea la tabla de recepciones y agrega los roles iniciales de acceso limitado. Luego aplica `supabase/role-access-refinements.sql` para configurar el alcance final; convierte a **Operador CENDI** las cuentas `cecom_operator` ya asignadas correctamente a un CENDI.

- **Administrador:** lectura y gestión de los módulos operativos, incluidos Consumos, Control Final, Recepción, Visitas, Horarios, Asistencia, Hurtos y Arqueos; se permiten como máximo dos cuentas.
- **Gerente Nacional:** consulta todas las secciones y tiendas, sin editar ni configurar.
- **Coordinador:** acceso de gestión dentro de su región; puede crear supervisores, operadores e inspectores.
- **Supervisor de Tienda:** alcance de su tienda; puede editar horarios y agregar inspectores, pero no modificar metas de personal.
- **Operador CECOM:** alcance de una tienda regular; solo puede registrar y consultar los formatos de conteo de clientes, hurtos y consumos. No administra usuarios.
- **Operador CENDI:** se asigna a un CENDI; solo accede a Control de Recepción y Rondas Perimetrales de ese CENDI.
- **Inspector:** se asigna a una tienda; puede consultar la recepción de esa tienda, registrar llegadas con fotos, mover camiones de portón a muelle y registrar salida. No tiene acceso a otros módulos.
- En Usuarios y permisos, asigna cada cuenta al rol y la tienda/región correctos. Los dos roles CECOM/CENDI son distintos; un Operador CENDI debe asignarse a una tienda marcada como CENDI.
- El color personal se puede definir desde la edición de la cuenta cuando tengas los colores.

El proyecto de Apps Script recibido usa Firebase Authentication y Google Sheets; no comparte usuarios ni datos con Supabase. Esta integración usa las cuentas de Río Gestión en Supabase. Las cuentas antiguas deben volver a crearse desde Usuarios y permisos con contraseñas temporales; los movimientos históricos de la hoja de cálculo no se importan automáticamente y permanecen en la hoja.

## Qué incluye

- Resumen con conteo de clientes, monto recuperado, casos de hurto, tienda con más casos y tienda con mayor monto recuperado; filtros por fecha, región y tienda.
- Vista de afluencia por día, semana o mes, con exportación CSV.
- Formulario semanal de gasoil y cálculo del porcentaje disponible.
- Gestión de turnos y personal con persistencia en Supabase y filtros por región/tienda; la sección compara la meta de cada tienda con el personal activo registrado y calcula los faltantes.
- Indicadores específicos por formato: clientes contados y promedio; casos de hurto y tiendas afectadas; consumos y tiendas con reportes. Arqueos, valijas y gasoil muestran sus estados relevantes.
- Estado conectado/desconectado de cada usuario para administradores, con actualización periódica y lectura exclusiva para el rol admin.
- Registro y conciliación de arqueos; control de retiro, entrega y diferencias de valijas con acceso RLS por tienda.
- Registro de rondas perimetrales con fotos privadas, responsable automático, filtros por fecha/región/tienda/condición y exportación CSV.
- Control de Recepción integrado con Supabase: registro de llegada, avance portón/muelle/salida, resumen, historial y exportación CSV.
- Registro de preaperturas, aperturas y cierres con responsable automático y avisos en tiempo real; el Resumen muestra el estado de cada tienda según el último movimiento de la fecha seleccionada.
- El rol CECOM Nacional puede consultar el Resumen y el historial de aperturas, preaperturas y cierres de todas las tiendas, sin recibir permisos administrativos.
- El rol Gerente Nacional puede consultar todos los módulos y tiendas, pero no editar datos ni configuraciones.
- Las cuentas nuevas usan una contraseña temporal asignada al crearlas y deben cambiarla en su primer ingreso.
- Avisos persistentes de movimientos de tiendas para administradores, CECOM Nacional y coordinadores de la región; cada destinatario puede marcar avisos como leídos.
- Identidad de quien registra guardada como nombre histórico en formularios, gasoil, alertas, arqueos, valijas y turnos.
- Filtros regionales para afluencia y resumen, con exportación CSV de los resultados filtrados.
- Navegación adaptable con menú lateral plegable en escritorio y desplegable en móvil.
- Plan semanal de visitas por día y tienda para coordinadores; confirmación del supervisor de llegada y salida, validación de llegada/salida por CECOM y registro de tareas con auditoría de tiempos.
- Centro de notificaciones interno, avisos de visitas y tramos de conteo; recordatorios por horario y notificaciones del sistema mientras la aplicación está abierta.
- PWA instalable, caché del shell para uso sin conexión, galerías privadas con descarga y visitas imprevistas con duración.
- Asistencia diaria por persona, indicadores por rol y disponibilidad por turno en la vista Horarios y asistencia.
- Teléfono en perfiles y formulario de creación/edición administrada de usuarios.
- Historial filtrable por fechas, módulo, región y tienda, con descarga CSV compatible con Excel.
- Reinicio de datos de prueba disponible solo para administradores, protegido por una función SQL con validación de rol y confirmación escrita.

## Limitaciones importantes

La exportación de historial incluye afluencia, hurtos, consumos, gasoil, arqueos y valijas, y respeta las tiendas visibles para la cuenta. Para habilitar persistencia de arqueos y valijas, ejecuta primero `supabase/operational-cash-modules.sql`; después ejecuta `supabase/rounds-opening-closing-and-actors.sql` para guardar nombres de responsables, crear el módulo de rondas/fotos y habilitar avisos de operación de tiendas. Ejecuta `supabase/store-preopening-status.sql` para permitir que los eventos incluyan preapertura y `supabase/user-presence.sql` para el estado conectado/desconectado de usuarios. Finalmente vuelve a ejecutar `supabase/clear-operational-data.sql` para incluir rondas y eventos en el archivado restaurable. Despliega también la Edge Function `manage-users`; los administradores pueden restaurar lotes desde Historial. Las fotos de rondas se guardan en el bucket privado `ronda-perimetral`; no las hagas públicas.

Para actualizar una instalación existente:

1. En Supabase SQL Editor, ejecuta `supabase/manager-dashboard-and-first-password.sql` después de las migraciones base del Resumen, arqueos, valijas y eventos de tiendas. La migración agrega el rol de gerente, los permisos de lectura nacional del Resumen y el indicador de cambio de contraseña inicial; detiene la ejecución si faltan tablas o RLS.
2. Ejecuta `supabase/reception-access-and-data.sql` después de que existan `profiles`, `stores`, `regions`, `fuel_reports`, `form_submissions`, `perimeter_rounds`, las tablas de horarios y los módulos de arqueos/valijas.
3. Ejecuta `supabase/role-access-refinements.sql` para habilitar Operador CENDI, limitar formatos/tiendas, permitir al Inspector administrar el flujo de Recepción de su tienda y adjuntar fotos privadas, extender la vista de solo lectura del gerente y fijar el máximo de dos administradores.
4. Publica `index.html`, `app.js` y `styles.css`; actualiza la versión del script cuando publiques cambios.
5. Despliega la Edge Function `manage-users` actualizada.
6. En Usuarios y permisos, asigna cada usuario a su rol y ubicación; un usuario CENDI debe usar el rol **Operador CENDI**.
7. En Supabase SQL Editor, ejecuta (o vuelve a ejecutar) `supabase/store-staff-targets.sql` para permitir solo al administrador editar metas por tienda en Horarios y asistencia.
8. Ejecuta `supabase/cecom-store-operation-read.sql` y `supabase/store-operation-notifications.sql` después de tener creada la tabla `store_operation_events`.
9. Ejecuta la versión corregida de `supabase/user-presence.sql` si todavía no aplicaste la migración de presencia.
10. Si el archivado operativo ya está instalado, ejecuta `supabase/operational-archive-validation.sql` después de `supabase/clear-operational-data.sql`. En instalaciones nuevas, instala primero las migraciones base de rondas/eventos y archivado.
11. Después de `supabase/migrations/new_modules.sql`, ejecuta `supabase/migrations/coordinator-visit-workflow.sql` para activar planes semanales por fecha, confirmación de supervisores, check-in/check-out CECOM, tareas diarias y sus políticas RLS. El script valida roles y alcance de tienda en el servidor; no requiere secretos ni Edge Function adicionales.
12. Ejecuta `supabase/migrations/pilot-notifications-and-workflow.sql` después de la migración anterior. Agrega la confirmación de salida del supervisor, el Centro de Notificaciones, el guardado independiente de tramos de conteo, el número de factura de Arqueos, validaciones de texto para Recepción y la función `reset_pilot_data`, protegida en servidor para Administradores. El reinicio elimina registros operativos y visitas de prueba sin borrar cuentas, tiendas, regiones, permisos ni horarios. No elimina archivos privados de Storage; esas fotos de prueba se deben retirar desde Storage por separado.
13. Ejecuta `supabase/migrations/pilot-comprehensive-updates.sql` después de las migraciones 11 y 12. Agrega conversión de bolívares a USD, clasificación de arqueos, asistencia, marcas de tiempo de visitas, visitas imprevistas, permisos de lectura por rol y `profiles.phone_number`.
14. Ejecuta `supabase/migrations/account-security-and-reception-hardening.sql` después de las migraciones piloto. Agrega los datos de identificación/empleado, la cola de aprobación, límites de solicitudes, la columna `updated_at` de horarios y validaciones servidor de Recepción. No borra registros.
15. Ejecuta `supabase/migrations/rbac-admin-visits-clients.sql` después del paso 14. Limita la planificación semanal a administradores/coordinadores, mantiene visitas imprevistas para roles autorizados dentro de su alcance y agrega el cargo requerido al Registro de Visitas.
16. Despliega `manage-users` y `register-pending-user` desde sus carpetas en `supabase/functions/`. Configura `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `ALLOWED_ORIGINS` (dominio HTTPS publicado, sin comodines). Para `register-pending-user`, configura también `REGISTRATION_HASH_SECRET` como secreto aleatorio largo. Nunca pongas esas claves en `app.js` ni en GitHub.
17. Publica `index.html`, `app.js`, `styles.css`, `manifest.json`, `sw.js`, `supabase/functions/register-pending-user/index.ts` y la carpeta `pwa/`; la instalación requiere HTTPS.

El autorregistro solicita usuario, nombre completo, documento, teléfono y contraseña; crea cuentas sin perfil operativo hasta que Administración les asigne rol y tienda/región desde **Usuarios y permisos → Solicitudes pendientes**. Para TOTP, la app usa MFA TOTP de Supabase Auth; cada usuario lo activa desde **Mi seguridad** y debe conservar un método de recuperación seguro. El cierre por inactividad ocurre después de 60 segundos y se ajusta en `IDLE_TIMEOUT_MS` dentro de `app.js`.

Los avisos Push con la app completamente cerrada todavía requieren configurar claves VAPID, guardar suscripciones y conectar un webhook de `user_notifications` a un servicio de envío. Hasta completar esa configuración, se muestran avisos internos y notificaciones del sistema mientras la app está activa; no se debe considerar el Push como desplegado.

Antes de dar por terminado el despliegue, prueba cada rol por separado: confirma que el gerente solo consulte, coordinadores trabajen dentro de su región, supervisores editen horarios pero no metas, CECOM registre solo formatos en su tienda, CENDI use solo Recepción y Rondas, e Inspectores solo registren llegadas. Confirma también que no se creen más de dos administradores. No incluyas claves `service_role`, contraseñas ni datos personales reales en archivos estáticos o en el repositorio.
