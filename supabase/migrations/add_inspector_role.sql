-- MIGRACIÓN: Añadir rol inspector al enum y actualizar constraint
-- Ejecutar en Supabase → SQL Editor como superusuario o service_role
--
-- NOTA: el paso 1 va FUERA de la transacción a propósito. En PostgreSQL,
-- un valor añadido con ALTER TYPE ... ADD VALUE no puede usarse dentro de
-- la misma transacción (error 55P04 "unsafe use of new enum value"), y los
-- pasos 2 y 3 lo usan. Ejecuta el script completo de una vez: el paso 1 se
-- confirma solo y los pasos 2-3 se aplican juntos en una transacción.
--
-- ANTES DE EJECUTAR: comprueba que no queden perfiles con roles que la nueva
-- constraint no admite (si devuelve filas, la transacción fallará sin cambios):
--   SELECT role, count(*) FROM public.profiles GROUP BY role;

-- 1. Añadir 'inspector' al tipo enumerado (idempotente en Postgres 14+)
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'inspector';

BEGIN;

-- 2. Actualizar la constraint profile_scope para incluir inspector
--    (inspector requiere store_id, como supervisor y operator)
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profile_scope;
ALTER TABLE public.profiles ADD CONSTRAINT profile_scope CHECK (
  (role = 'admin'       AND region_id IS NULL  AND store_id IS NULL)
  OR (role = 'coordinator' AND region_id IS NOT NULL AND store_id IS NULL)
  OR (role = 'supervisor'  AND store_id IS NOT NULL)
  OR (role = 'operator'    AND store_id IS NOT NULL)
  OR (role = 'cecom')
  OR (role = 'inspector'   AND store_id IS NOT NULL)
);

-- 3. Política de lectura de horarios para inspector (ver horarios de su tienda)
--    La política schedules_read ya cubre inspector si inspector.store_id = schedules.store_id
--    pero actualmente no lo incluye. Reemplazarla:
DROP POLICY IF EXISTS "schedules_read" ON public.schedules;
CREATE POLICY "schedules_read" ON public.schedules
FOR SELECT USING (
  EXISTS (
    SELECT 1
    FROM public.profiles viewer
    JOIN public.stores store ON store.id = schedules.store_id
    WHERE viewer.id = auth.uid()
      AND viewer.active
      AND (
        viewer.role IN ('admin', 'cecom')
        OR (viewer.role = 'coordinator' AND store.region_id = viewer.region_id)
        OR (viewer.role = 'supervisor'  AND store.id = viewer.store_id)
        OR (viewer.role = 'operator'    AND schedules.operator_id = viewer.id)
        OR (viewer.role = 'inspector'   AND store.id = viewer.store_id)
      )
  )
);

COMMIT;
