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

El archivo `supabase/setup.sql` crea la estructura inicial de regiones, tiendas, perfiles y turnos.

1. En Supabase abre `SQL Editor`.
2. Pega el contenido completo de `supabase/setup.sql` y ejecuta.
3. Después crea los usuarios de prueba en Authentication y sus perfiles en la tabla `profiles`.
4. Mantén las claves Secret/Service Role fuera del navegador y del repositorio.
5. Si ya ejecutaste una versión anterior, vuelve a ejecutar el `setup.sql` actualizado para agregar metas de inspectores, presencia y bitácora; el script conserva los turnos existentes.

### Edición de tiendas y cuentas administrativas

Después de aplicar la configuración base de RLS:

1. Ejecuta `supabase/admin-management.sql` para permitir que solo el administrador cambie el nombre y la región de una tienda. Los roles con permiso conservan la edición de capacidades según las políticas existentes.
2. Despliega el código de `supabase/functions/manage-users/index.ts` como Edge Function `manage-users` (por ejemplo, con `supabase functions deploy manage-users`).
3. Configura `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` como secretos de la función en Supabase. La clave `service_role` nunca debe agregarse a `app.js` ni publicarse en Netlify.

La función permite que el administrador edite el nombre, rol, región/tienda y estado de cuentas subordinadas. El nombre de usuario no se modifica desde la interfaz.

## Qué incluye

- Resumen con conteo de clientes, monto recuperado, casos de hurto, tienda con más casos y tienda con mayor monto recuperado; filtros por fecha, región y tienda.
- Vista de afluencia por día, semana o mes, con exportación CSV.
- Formulario semanal de gasoil y cálculo del porcentaje disponible.
- Gestión de turnos y personal con persistencia en Supabase y filtros por región/tienda.
- Estado conectado/desconectado de cada usuario para administradores, con actualización periódica y lectura exclusiva para el rol admin.
- Registro y conciliación de arqueos; control de retiro, entrega y diferencias de valijas con acceso RLS por tienda.
- Registro de rondas perimetrales con fotos privadas, responsable automático, filtros por fecha/región/tienda/condición y exportación CSV.
- Registro de preaperturas, aperturas y cierres con responsable automático y avisos en tiempo real para administradores y coordinadores de la región; el Resumen muestra cuántas tiendas están aperturadas o en preapertura según el último movimiento de la fecha seleccionada.
- El rol CECOM Nacional puede consultar el Resumen y el historial de aperturas, preaperturas y cierres de todas las tiendas, sin recibir permisos administrativos.
- Identidad de quien registra guardada como nombre histórico en formularios, gasoil, alertas, arqueos, valijas y turnos.
- Filtros regionales para afluencia y resumen, con exportación CSV de los resultados filtrados.
- Navegación adaptable con menú lateral plegable en escritorio y desplegable en móvil.
- Historial filtrable por fechas, módulo, región y tienda, con descarga CSV compatible con Excel.
- Limpieza de registros operativos solo para administradores, protegida por Edge Function y confirmación escrita.

## Limitaciones importantes

La exportación de historial incluye afluencia, hurtos, consumos, gasoil, arqueos y valijas, y respeta las tiendas visibles para la cuenta. Para habilitar persistencia de arqueos y valijas, ejecuta primero `supabase/operational-cash-modules.sql`; después ejecuta `supabase/rounds-opening-closing-and-actors.sql` para guardar nombres de responsables, crear el módulo de rondas/fotos y habilitar avisos de operación de tiendas. Ejecuta `supabase/store-preopening-status.sql` para permitir que los eventos incluyan preapertura y `supabase/user-presence.sql` para el estado conectado/desconectado de usuarios. Finalmente vuelve a ejecutar `supabase/clear-operational-data.sql` para incluir rondas y eventos en el archivado restaurable. Despliega también la Edge Function `manage-users`; los administradores pueden restaurar lotes desde Historial. Las fotos de rondas se guardan en el bucket privado `ronda-perimetral`; no las hagas públicas.

Para habilitar en una instalación existente la lectura nacional de eventos de tienda por CECOM, ejecuta `supabase/cecom-store-operation-read.sql` en Supabase SQL Editor. Prueba en Supabase con cuentas de cada rol antes de publicar. No incluyas claves `service_role`, contraseñas ni datos personales reales en archivos estáticos o en el repositorio.
