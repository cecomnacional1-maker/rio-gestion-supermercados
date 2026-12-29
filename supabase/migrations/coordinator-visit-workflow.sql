-- Flujo de visitas semanales con confirmación de supervisor y validación CECOM.
-- Ejecutar una vez en Supabase SQL Editor después de new_modules.sql.

ALTER TABLE public.visit_plans
  ADD COLUMN IF NOT EXISTS visit_date date;

UPDATE public.visit_plans
SET visit_date = week_start
WHERE visit_date IS NULL;

ALTER TABLE public.visit_plans
  ALTER COLUMN visit_date SET NOT NULL,
  ADD COLUMN IF NOT EXISTS coordinator_name text,
  ADD COLUMN IF NOT EXISTS supervisor_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS supervisor_confirmed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cecom_checkin_at timestamptz,
  ADD COLUMN IF NOT EXISTS cecom_checkin_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cecom_checkout_at timestamptz,
  ADD COLUMN IF NOT EXISTS cecom_checkout_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

UPDATE public.visit_plans plan
SET coordinator_name = profile.full_name
FROM public.profiles profile
WHERE plan.operator_id = profile.id
  AND plan.coordinator_name IS NULL;

CREATE INDEX IF NOT EXISTS visit_plans_visit_date_store_idx
  ON public.visit_plans (visit_date, store_id);

CREATE TABLE IF NOT EXISTS public.visit_plan_tasks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan_id uuid NOT NULL REFERENCES public.visit_plans(id) ON DELETE CASCADE,
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.visit_daily_tasks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan_id uuid NOT NULL REFERENCES public.visit_plans(id) ON DELETE CASCADE,
  planned_task_id bigint REFERENCES public.visit_plan_tasks(id) ON DELETE SET NULL,
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 500),
  observations text NOT NULL DEFAULT '' CHECK (length(observations) <= 2000),
  status text NOT NULL DEFAULT 'En proceso'
    CHECK (status IN ('En proceso', 'Seguimiento', 'Consolidado')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS visit_daily_tasks_planned_unique
  ON public.visit_daily_tasks (plan_id, planned_task_id)
  WHERE planned_task_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS visit_daily_tasks_plan_idx
  ON public.visit_daily_tasks (plan_id, created_at);

CREATE OR REPLACE FUNCTION public.touch_visit_daily_task()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS visit_daily_tasks_touch_updated_at ON public.visit_daily_tasks;
CREATE TRIGGER visit_daily_tasks_touch_updated_at
BEFORE UPDATE ON public.visit_daily_tasks
FOR EACH ROW EXECUTE FUNCTION public.touch_visit_daily_task();

ALTER TABLE public.visit_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visit_plan_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visit_daily_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "visit_plans_read" ON public.visit_plans;
CREATE POLICY "visit_plans_read" ON public.visit_plans
FOR SELECT USING (
  EXISTS (
    SELECT 1
    FROM public.profiles viewer
    JOIN public.stores store ON store.id = visit_plans.store_id
    WHERE viewer.id = auth.uid() AND viewer.active
      AND (
        viewer.role IN ('admin', 'cecom')
        OR (viewer.role = 'coordinator' AND store.region_id = viewer.region_id)
        OR (viewer.role = 'supervisor' AND store.id = viewer.store_id)
      )
  )
);

DROP POLICY IF EXISTS "visit_plans_write" ON public.visit_plans;
DROP POLICY IF EXISTS "visit_activities_all" ON public.visit_activities;

DROP POLICY IF EXISTS "visit_plan_tasks_read" ON public.visit_plan_tasks;
CREATE POLICY "visit_plan_tasks_read" ON public.visit_plan_tasks
FOR SELECT USING (
  EXISTS (
    SELECT 1
    FROM public.visit_plans plan
    JOIN public.profiles viewer ON viewer.id = auth.uid() AND viewer.active
    JOIN public.stores store ON store.id = plan.store_id
    WHERE plan.id = visit_plan_tasks.plan_id
      AND (
        viewer.role IN ('admin', 'cecom')
        OR (viewer.role = 'coordinator' AND store.region_id = viewer.region_id)
        OR (viewer.role = 'supervisor' AND store.id = viewer.store_id)
      )
  )
);

DROP POLICY IF EXISTS "visit_daily_tasks_read" ON public.visit_daily_tasks;
CREATE POLICY "visit_daily_tasks_read" ON public.visit_daily_tasks
FOR SELECT USING (
  EXISTS (
    SELECT 1
    FROM public.visit_plans plan
    JOIN public.profiles viewer ON viewer.id = auth.uid() AND viewer.active
    JOIN public.stores store ON store.id = plan.store_id
    WHERE plan.id = visit_daily_tasks.plan_id
      AND (
        viewer.role IN ('admin', 'cecom')
        OR (viewer.role = 'coordinator' AND store.region_id = viewer.region_id)
        OR (viewer.role = 'supervisor' AND store.id = viewer.store_id)
      )
  )
);

DROP POLICY IF EXISTS "visit_daily_tasks_coordinator_write" ON public.visit_daily_tasks;
CREATE POLICY "visit_daily_tasks_coordinator_write" ON public.visit_daily_tasks
FOR ALL USING (
  EXISTS (
    SELECT 1
    FROM public.visit_plans plan
    JOIN public.profiles editor ON editor.id = auth.uid() AND editor.active
    JOIN public.stores store ON store.id = plan.store_id
    WHERE plan.id = visit_daily_tasks.plan_id
      AND editor.role = 'coordinator'
      AND plan.operator_id = editor.id
      AND store.region_id = editor.region_id
      AND plan.cecom_checkin_at IS NOT NULL
      AND plan.cecom_checkout_at IS NULL
      AND plan.visit_date = (now() AT TIME ZONE 'America/Caracas')::date
  )
)
WITH CHECK (
  created_by = auth.uid()
  AND EXISTS (
    SELECT 1
    FROM public.visit_plans plan
    JOIN public.profiles editor ON editor.id = auth.uid() AND editor.active
    JOIN public.stores store ON store.id = plan.store_id
    WHERE plan.id = visit_daily_tasks.plan_id
      AND editor.role = 'coordinator'
      AND plan.operator_id = editor.id
      AND store.region_id = editor.region_id
      AND plan.cecom_checkin_at IS NOT NULL
      AND plan.cecom_checkout_at IS NULL
      AND plan.visit_date = (now() AT TIME ZONE 'America/Caracas')::date
  )
);

REVOKE INSERT, UPDATE, DELETE ON public.visit_plans, public.visit_plan_tasks FROM authenticated;
REVOKE DELETE ON public.visit_daily_tasks FROM authenticated;
GRANT SELECT ON public.visit_plans, public.visit_plan_tasks, public.visit_daily_tasks TO authenticated;
GRANT INSERT, UPDATE ON public.visit_daily_tasks TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.visit_daily_tasks_id_seq TO authenticated;
REVOKE ALL ON FUNCTION public.touch_visit_daily_task() FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_visit_week(p_week_start date, p_visits jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor public.profiles%ROWTYPE;
  visit jsonb;
  task text;
  day_date date;
  visit_store_id bigint;
  plan_id uuid;
  saved_count integer := 0;
BEGIN
  SELECT * INTO actor
  FROM public.profiles
  WHERE id = auth.uid() AND active;
  IF NOT FOUND OR actor.role NOT IN ('admin', 'coordinator') THEN
    RAISE EXCEPTION 'Solo un administrador o coordinador activo puede publicar visitas';
  END IF;
  IF p_week_start IS NULL OR extract(isodow FROM p_week_start) <> 1 THEN
    RAISE EXCEPTION 'La semana debe comenzar un lunes';
  END IF;
  IF p_visits IS NULL OR jsonb_typeof(p_visits) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'La planificación debe enviarse como una lista de visitas';
  END IF;
  IF jsonb_array_length(p_visits) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Agrega entre 1 y 100 visitas a la planificación';
  END IF;

  FOR visit IN SELECT value FROM jsonb_array_elements(p_visits)
  LOOP
    day_date := (visit ->> 'visit_date')::date;
    visit_store_id := (visit ->> 'store_id')::bigint;
    IF day_date < p_week_start OR day_date > p_week_start + 6 THEN
      RAISE EXCEPTION 'Cada visita debe pertenecer a la semana seleccionada';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.stores store
      WHERE store.id = visit_store_id
        AND (actor.role = 'admin' OR store.region_id = actor.region_id)
    ) THEN
      RAISE EXCEPTION 'La tienda no está dentro del alcance del coordinador';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext(day_date::text || ':' || visit_store_id::text));
    IF EXISTS (
      SELECT 1 FROM public.visit_plans existing
      WHERE existing.visit_date = day_date AND existing.store_id = visit_store_id
    ) THEN
      RAISE EXCEPTION 'Ya existe una visita para esa tienda y fecha';
    END IF;
    IF coalesce(jsonb_typeof(visit -> 'tasks'), '') <> 'array' THEN
      RAISE EXCEPTION 'Las tareas previstas deben enviarse como una lista';
    END IF;
    IF jsonb_array_length(visit -> 'tasks') < 1 THEN
      RAISE EXCEPTION 'Cada visita debe tener al menos una tarea prevista';
    END IF;

    INSERT INTO public.visit_plans (
      week_start, visit_date, store_id, operator_id, coordinator_name, shift, status, notes, created_by
    ) VALUES (
      p_week_start, day_date, visit_store_id, actor.id, actor.full_name, 'morning', 'pendiente', NULL, actor.id
    )
    RETURNING id INTO plan_id;

    FOR task IN SELECT value FROM jsonb_array_elements_text(visit -> 'tasks')
    LOOP
      IF length(trim(task)) NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'Cada tarea prevista debe tener entre 1 y 500 caracteres';
      END IF;
      INSERT INTO public.visit_plan_tasks (plan_id, description) VALUES (plan_id, trim(task));
    END LOOP;
    saved_count := saved_count + 1;
  END LOOP;
  RETURN saved_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_supervisor_visit(p_plan_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor public.profiles%ROWTYPE;
  confirmed_at timestamptz;
BEGIN
  SELECT * INTO actor FROM public.profiles
  WHERE id = auth.uid() AND active AND role = 'supervisor';
  IF NOT FOUND THEN RAISE EXCEPTION 'Se requiere una cuenta activa de Supervisor de Tienda'; END IF;
  UPDATE public.visit_plans
  SET supervisor_confirmed_at = now(), supervisor_confirmed_by = actor.id
  WHERE id = p_plan_id
    AND store_id = actor.store_id
    AND visit_date = (now() AT TIME ZONE 'America/Caracas')::date
    AND supervisor_confirmed_at IS NULL
  RETURNING supervisor_confirmed_at INTO confirmed_at;
  IF confirmed_at IS NULL THEN
    RAISE EXCEPTION 'No hay una visita pendiente de confirmar hoy para esta tienda';
  END IF;
  RETURN confirmed_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_visit_checkin(p_plan_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor public.profiles%ROWTYPE;
  checked_at timestamptz;
BEGIN
  SELECT * INTO actor FROM public.profiles
  WHERE id = auth.uid() AND active AND role = 'cecom';
  IF NOT FOUND THEN RAISE EXCEPTION 'Se requiere una cuenta activa de CECOM Nacional'; END IF;
  UPDATE public.visit_plans
  SET cecom_checkin_at = now(), cecom_checkin_by = actor.id
  WHERE id = p_plan_id
    AND visit_date = (now() AT TIME ZONE 'America/Caracas')::date
    AND supervisor_confirmed_at IS NOT NULL
    AND cecom_checkin_at IS NULL
  RETURNING cecom_checkin_at INTO checked_at;
  IF checked_at IS NULL THEN
    RAISE EXCEPTION 'La llegada requiere confirmación del supervisor y una visita de hoy';
  END IF;
  INSERT INTO public.visit_daily_tasks (plan_id, planned_task_id, description, created_by)
  SELECT tasks.plan_id, tasks.id, tasks.description, plan.operator_id
  FROM public.visit_plan_tasks tasks
  JOIN public.visit_plans plan ON plan.id = tasks.plan_id
  WHERE plan.id = p_plan_id
  ON CONFLICT (plan_id, planned_task_id) WHERE planned_task_id IS NOT NULL DO NOTHING;
  RETURN checked_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_visit_checkout(p_plan_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor public.profiles%ROWTYPE;
  checked_out_at timestamptz;
BEGIN
  SELECT * INTO actor FROM public.profiles
  WHERE id = auth.uid() AND active AND role = 'cecom';
  IF NOT FOUND THEN RAISE EXCEPTION 'Se requiere una cuenta activa de CECOM Nacional'; END IF;
  UPDATE public.visit_plans
  SET cecom_checkout_at = now(), cecom_checkout_by = actor.id
  WHERE id = p_plan_id
    AND visit_date = (now() AT TIME ZONE 'America/Caracas')::date
    AND cecom_checkin_at IS NOT NULL
    AND cecom_checkout_at IS NULL
  RETURNING cecom_checkout_at INTO checked_out_at;
  IF checked_out_at IS NULL THEN
    RAISE EXCEPTION 'La salida requiere una llegada CECOM validada previamente';
  END IF;
  RETURN checked_out_at;
END;
$$;

REVOKE ALL ON FUNCTION public.save_visit_week(date, jsonb) FROM public, anon;
REVOKE ALL ON FUNCTION public.confirm_supervisor_visit(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.validate_visit_checkin(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.validate_visit_checkout(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_visit_week(date, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_supervisor_visit(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.validate_visit_checkin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.validate_visit_checkout(uuid) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'visit_plans'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.visit_plans;
  END IF;
END
$$;
