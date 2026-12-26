# Río Gestión — prototipo

Prototipo estático y adaptable para revisar la experiencia visual de la plataforma de gestión de tiendas.

## Probar en local

Abre `index.html` en un navegador o inicia un servidor estático desde esta carpeta:

```sh
python3 -m http.server 4173
```

Después visita `http://localhost:4173`.

## Publicar una vista de prueba en Netlify

Este prototipo estático puede publicarse conectando el repositorio privado a Netlify:

1. Inicia sesión en Netlify con GitHub y autoriza el acceso al repositorio `rio-gestion-supermercados`.
2. Selecciona **Add new site** → **Import an existing project** y elige este repositorio.
3. Deja vacío el comando de compilación y usa `.` como directorio de publicación.
4. Publica el sitio. Netlify asignará una dirección de prueba y volverá a publicar los cambios que se suban a `main`.

La publicación será accesible por Internet. En esta etapa solo debe mostrar datos ficticios: todavía no hay inicio de sesión ni base de datos segura.

## Preparar Supabase

El archivo `supabase/setup.sql` crea la estructura inicial de regiones, tiendas, perfiles y turnos.

1. En Supabase abre `SQL Editor`.
2. Pega el contenido completo de `supabase/setup.sql` y ejecuta.
3. Después crea los usuarios de prueba en Authentication y sus perfiles en la tabla `profiles`.
4. Mantén las claves Secret/Service Role fuera del navegador y del repositorio.
5. Si ya ejecutaste una versión anterior, vuelve a ejecutar el `setup.sql` actualizado para agregar metas de inspectores, presencia y bitácora; el script conserva los turnos existentes.

## Qué incluye

- Resumen con conteo de clientes, monto recuperado, casos de hurto, tienda con más casos y tienda con mayor monto recuperado; filtros por fecha, región y tienda.
- Vista de afluencia por día, semana o mes, con exportación CSV.
- Formulario semanal de gasoil y cálculo del porcentaje disponible.
- Prototipo de turnos para inspectores, operadores y supervisores, metas por tienda/horario configurables por el administrador y asistencia; los datos se guardan solo localmente en el navegador.
- Esquema Supabase preparado para presencia reciente, eventos de inicio de sesión y bitácora de cambios de perfiles, turnos y metas; falta conectar la autenticación y las actualizaciones en vivo a la aplicación.
- Navegación adaptable con menú lateral plegable en escritorio y desplegable en móvil.
- Pantallas de referencia para pernocta, registros, historial y usuarios.

## Limitaciones importantes

Este repositorio es solo un prototipo de interfaz. Los indicadores y registros precargados son **datos ficticios**. Los reportes de gasoil, turnos y metas de demostración se guardan en el almacenamiento local del navegador: no se sincronizan entre equipos y no son un registro corporativo. El botón "Reiniciar demo a cero" borra únicamente los turnos, asistencias y metas guardados localmente en ese navegador; no borra el catálogo de tiendas ni datos de Supabase.

El esquema Supabase incluye tablas y políticas para los módulos descritos, pero la página publicada todavía no está conectada a ellas: faltan el inicio de sesión, la sincronización de registros y la pantalla de presencia/actividad. No cargar información personal, de empleados, clientes, seguridad o de operación real hasta terminar y probar esa conexión en un entorno autorizado.
