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
3. Configura `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` como secretos de la función en Supabase. La clave `service_role` nunca debe agregarse a `app.js` ni publicarse en Netlify.

La función permite que el administrador edite el nombre, rol, región/tienda y estado de cuentas subordinadas. El nombre de usuario no se modifica desde la interfaz.

### Recepción, CENDIs y roles asignados

Después de instalar las tablas y políticas base, ejecuta `supabase/reception-access-and-data.sql`. Esta migración agrega **CENDI Guatire** a Capital y **CENDI 4 de Mayo** a Insular, crea la tabla de recepciones y agrega los roles `cecom_operator` e `inspector`.

- `cecom_operator` debe asignarse a uno de esos CENDIs; solo tendrá Recepción, Gasoil, Horarios de consulta, Historial/exportaciones y Ronda perimetral para su CENDI.
- `inspector` se asigna a una sola tienda; solo puede crear registros de Recepción para esa ubicación, sin leer ni modificar los registros existentes.
- En Usuarios y permisos, edita las cuentas existentes de CECOM y asígnales el rol **Operador CECOM** y su CENDI. Asigna a cada inspector el rol **Inspector** y su tienda.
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
- El rol Gerente Nacional ve el Resumen nacional y su desglose por tienda, sin acceso a otros módulos ni permisos para editar.
- Las cuentas nuevas usan una contraseña temporal asignada al crearlas y deben cambiarla en su primer ingreso.
- Avisos persistentes de movimientos de tiendas para administradores, CECOM Nacional y coordinadores de la región; cada destinatario puede marcar avisos como leídos.
- Identidad de quien registra guardada como nombre histórico en formularios, gasoil, alertas, arqueos, valijas y turnos.
- Filtros regionales para afluencia y resumen, con exportación CSV de los resultados filtrados.
- Navegación adaptable con menú lateral plegable en escritorio y desplegable en móvil.
- Historial filtrable por fechas, módulo, región y tienda, con descarga CSV compatible con Excel.
- Limpieza de registros operativos solo para administradores, protegida por Edge Function y confirmación escrita.

## Limitaciones importantes

La exportación de historial incluye afluencia, hurtos, consumos, gasoil, arqueos y valijas, y respeta las tiendas visibles para la cuenta. Para habilitar persistencia de arqueos y valijas, ejecuta primero `supabase/operational-cash-modules.sql`; después ejecuta `supabase/rounds-opening-closing-and-actors.sql` para guardar nombres de responsables, crear el módulo de rondas/fotos y habilitar avisos de operación de tiendas. Ejecuta `supabase/store-preopening-status.sql` para permitir que los eventos incluyan preapertura y `supabase/user-presence.sql` para el estado conectado/desconectado de usuarios. Finalmente vuelve a ejecutar `supabase/clear-operational-data.sql` para incluir rondas y eventos en el archivado restaurable. Despliega también la Edge Function `manage-users`; los administradores pueden restaurar lotes desde Historial. Las fotos de rondas se guardan en el bucket privado `ronda-perimetral`; no las hagas públicas.

Para actualizar una instalación existente:

1. En Supabase SQL Editor, ejecuta `supabase/manager-dashboard-and-first-password.sql` después de las migraciones base del Resumen, arqueos, valijas y eventos de tiendas. La migración agrega el rol de gerente, los permisos de lectura nacional del Resumen y el indicador de cambio de contraseña inicial; detiene la ejecución si faltan tablas o RLS.
2. Ejecuta `supabase/reception-access-and-data.sql` después de que existan `profiles`, `stores`, `regions`, `fuel_reports`, `form_submissions`, `perimeter_rounds`, las tablas de horarios y los módulos de arqueos/valijas.
3. Publica `index.html`, `app.js` y `styles.css`; el frontend carga `app.js?v=59`.
4. Despliega la Edge Function `manage-users` actualizada.
5. En Usuarios y permisos, cambia las cuentas que correspondan a **Operador CECOM** o **Inspector** y asígnales la ubicación.
6. En Supabase SQL Editor, ejecuta (o vuelve a ejecutar) `supabase/store-staff-targets.sql` para habilitar y restringir al administrador la edición de metas por tienda en Horarios y asistencia. Los demás roles solo pueden consultar meta, personal activo y faltantes.
7. Ejecuta `supabase/cecom-store-operation-read.sql` y `supabase/store-operation-notifications.sql` después de tener creada la tabla `store_operation_events`.
8. Ejecuta la versión corregida de `supabase/user-presence.sql` si todavía no aplicaste la migración de presencia.
9. Si el archivado operativo ya está instalado, ejecuta `supabase/operational-archive-validation.sql` después de `supabase/clear-operational-data.sql`. En instalaciones nuevas, instala primero las migraciones base de rondas/eventos y archivado.

Antes de dar por terminado el despliegue, inicia sesión por separado como admin, CECOM, coordinador, supervisor y operador: confirma que CECOM ve tiendas nacionales y avisos persistentes, coordinadores solo sus regiones, y que solo admin puede gestionar usuarios, limpiar/restaurar o verificar copias. Crea un archivo pequeño de prueba, verifica la copia, restáurala y confirma que los datos reaparecen; la verificación previa ejecuta una prueba transaccional que se revierte y no deja cambios activos. No incluyas claves `service_role`, contraseñas ni datos personales reales en archivos estáticos o en el repositorio.
