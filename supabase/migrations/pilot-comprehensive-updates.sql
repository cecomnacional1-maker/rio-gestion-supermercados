-- Comprehensive pilot extensions. Run after coordinator-visit-workflow.sql
-- and pilot-notifications-and-workflow.sql.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS phone_number text;

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS inspector_target integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS supervisor_target integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS operator_target integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.set_store_role_targets(
  p_store_id bigint, p_inspector_target integer, p_supervisor_target integer, p_operator_target integer
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE actor public.profiles%ROWTYPE;
BEGIN
  SELECT * INTO actor FROM public.profiles WHERE id = auth.uid() AND active;
  IF NOT FOUND OR actor.role <> 'admin' THEN
    RAISE EXCEPTION 'Solo el administrador puede editar metas de personal';
  END IF;
  IF p_store_id IS NULL OR p_inspector_target IS NULL OR p_inspector_target NOT BETWEEN 0 AND 500 OR
     p_supervisor_target IS NULL OR p_supervisor_target NOT BETWEEN 0 AND 500 OR
     p_operator_target IS NULL OR p_operator_target NOT BETWEEN 0 AND 500 THEN
    RAISE EXCEPTION 'Las metas deben ser enteros entre 0 y 500';
  END IF;
  UPDATE public.stores SET
    inspector_target = p_inspector_target,
    supervisor_target = p_supervisor_target,
    operator_target = p_operator_target
  WHERE id = p_store_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tienda no encontrada'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_store_role_targets(bigint,integer,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_store_role_targets(bigint,integer,integer,integer) TO authenticated;

ALTER TABLE public.visit_plans
  ADD COLUMN IF NOT EXISTS coordinator_arrived_at timestamptz,
  ADD COLUMN IF NOT EXISTS coordinator_departed_at timestamptz;

ALTER TABLE public.cash_arqueos
  ADD COLUMN IF NOT EXISTS result_status text,
  ADD COLUMN IF NOT EXISTS received_exchange_rate numeric(14, 6),
  ADD COLUMN IF NOT EXISTS visual_exchange_rate numeric(14, 6),
  ADD COLUMN IF NOT EXISTS received_usd_calculated numeric(14, 2),
  ADD COLUMN IF NOT EXISTS visual_usd_calculated numeric(14, 2);

ALTER TABLE public.cash_arqueos
  DROP CONSTRAINT IF EXISTS cash_arqueos_result_status_check;
ALTER TABLE public.cash_arqueos
  ADD CONSTRAINT cash_arqueos_result_status_check
  CHECK (result_status IS NULL OR result_status IN ('Cuadre exacto', 'Sobrante', 'Faltante')) NOT VALID;

CREATE OR REPLACE FUNCTION public.calculate_cash_arqueo_usd()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' AND COALESCE(NEW.received_bs, 0) > 0 AND
     COALESCE(NEW.received_exchange_rate, 0) <= 0 THEN
    RAISE EXCEPTION 'Se requiere una tasa válida para convertir bolívares recibidos';
  END IF;
  IF NEW.visual_bs IS NOT NULL AND NEW.visual_bs > 0 AND
     COALESCE(NEW.visual_exchange_rate, 0) <= 0 THEN
    RAISE EXCEPTION 'Se requiere una tasa válida para convertir bolívares visualizados';
  END IF;

  IF NEW.received_exchange_rate IS NOT NULL AND NEW.received_exchange_rate > 0 THEN
    NEW.received_usd_calculated := round(NEW.received_bs / NEW.received_exchange_rate, 2);
  ELSIF NEW.visual_exchange_rate IS NOT NULL AND NEW.visual_exchange_rate > 0 THEN
    NEW.received_usd_calculated := round(NEW.received_bs / NEW.visual_exchange_rate, 2);
  END IF;
  IF NEW.visual_exchange_rate IS NOT NULL AND NEW.visual_exchange_rate > 0 THEN
    NEW.visual_usd_calculated := round(NEW.visual_bs / NEW.visual_exchange_rate, 2);
  END IF;
  IF NEW.visual_usd IS NOT NULL AND NEW.visual_bs IS NOT NULL THEN
    IF COALESCE(NEW.received_exchange_rate, NEW.visual_exchange_rate) > 0 AND
       NEW.visual_exchange_rate > 0 THEN
      IF abs(
        (COALESCE(NEW.visual_usd, 0) + COALESCE(NEW.visual_usd_calculated, 0)) -
        (COALESCE(NEW.received_usd, 0) + COALESCE(NEW.received_usd_calculated, 0))
      ) < 0.01 THEN
        NEW.result_status := 'Cuadre exacto';
      ELSIF
        (COALESCE(NEW.visual_usd, 0) + COALESCE(NEW.visual_usd_calculated, 0)) <
        (COALESCE(NEW.received_usd, 0) + COALESCE(NEW.received_usd_calculated, 0)) THEN
        NEW.result_status := 'Faltante';
      ELSE
        NEW.result_status := 'Sobrante';
      END IF;
    ELSIF NEW.visual_usd = NEW.received_usd AND NEW.visual_bs = NEW.received_bs THEN
      NEW.result_status := 'Cuadre exacto';
    ELSIF NEW.visual_usd < NEW.received_usd OR NEW.visual_bs < NEW.received_bs THEN
      NEW.result_status := 'Faltante';
    ELSIF NEW.visual_usd > NEW.received_usd OR NEW.visual_bs > NEW.received_bs THEN
      NEW.result_status := 'Sobrante';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS cash_arqueos_calculate_usd ON public.cash_arqueos;
CREATE TRIGGER cash_arqueos_calculate_usd
BEFORE INSERT OR UPDATE OF received_bs, received_exchange_rate, visual_bs, visual_exchange_rate, visual_usd
ON public.cash_arqueos FOR EACH ROW EXECUTE FUNCTION public.calculate_cash_arqueo_usd();

CREATE TABLE IF NOT EXISTS public.schedule_attendance (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  staff_id bigint NOT NULL REFERENCES public.schedule_staff(id) ON DELETE CASCADE,
  store_id bigint NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  work_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('Asiste', 'No asiste', 'Llegada tarde', 'Día libre')),
  reason varchar(250) NOT NULL DEFAULT '',
  marked_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_id, work_date)
);
ALTER TABLE public.schedule_attendance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS schedule_attendance_read_scope ON public.schedule_attendance;
CREATE POLICY schedule_attendance_read_scope ON public.schedule_attendance
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.profiles p JOIN public.stores s ON s.id = schedule_attendance.store_id
      WHERE p.id = auth.uid() AND p.active AND (
        p.role::text IN ('admin', 'cecom', 'gerente', 'manager', 'national_manager', 'gerente_nacional') OR
        (p.role = 'coordinator' AND s.region_id = p.region_id) OR
        (p.role = 'supervisor' AND s.id = p.store_id)
      )
    )
  );
DROP POLICY IF EXISTS schedule_attendance_write_scope ON public.schedule_attendance;
CREATE POLICY schedule_attendance_write_scope ON public.schedule_attendance
  FOR ALL TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.profiles p JOIN public.stores s ON s.id = schedule_attendance.store_id
      WHERE p.id = auth.uid() AND p.active AND (
        p.role IN ('admin', 'coordinator') OR (p.role = 'supervisor' AND s.id = p.store_id)
      )
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p JOIN public.stores s ON s.id = schedule_attendance.store_id
      WHERE p.id = auth.uid() AND p.active AND (
        p.role IN ('admin', 'coordinator') OR (p.role = 'supervisor' AND s.id = p.store_id)
      )
    )
  );
GRANT SELECT, INSERT, UPDATE ON public.schedule_attendance TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.schedule_attendance_id_seq TO authenticated;

DROP POLICY IF EXISTS schedule_staff_comprehensive_read ON public.schedule_staff;
CREATE POLICY schedule_staff_comprehensive_read ON public.schedule_staff
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.stores s ON s.id = schedule_staff.store_id
      WHERE p.id = auth.uid() AND p.active AND (
        p.role::text IN ('admin','cecom','gerente','manager','national_manager','gerente_nacional') OR
        (p.role = 'coordinator' AND s.region_id = p.region_id) OR
        (p.role = 'supervisor' AND s.id = p.store_id)
      )
    )
  );
DROP POLICY IF EXISTS schedule_assignments_comprehensive_read ON public.schedule_assignments;
CREATE POLICY schedule_assignments_comprehensive_read ON public.schedule_assignments
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.schedule_staff staff
      JOIN public.stores s ON s.id = staff.store_id
      JOIN public.profiles p ON p.id = auth.uid() AND p.active
      WHERE staff.id = schedule_assignments.staff_id AND (
        p.role::text IN ('admin','cecom','gerente','manager','national_manager','gerente_nacional') OR
        (p.role = 'coordinator' AND s.region_id = p.region_id) OR
        (p.role = 'supervisor' AND s.id = p.store_id)
      )
    )
  );
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
         AND tablename = 'schedule_attendance'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.schedule_attendance;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_schedule_attendance(
  p_staff_id bigint, p_work_date date, p_status text, p_reason text DEFAULT ''
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  actor public.profiles%ROWTYPE;
  staff_store_id bigint;
  store_region_id bigint;
  attendance_id bigint;
BEGIN
  SELECT * INTO actor FROM public.profiles WHERE id = auth.uid() AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Se requiere una cuenta activa'; END IF;
  IF p_status NOT IN ('Asiste','No asiste','Llegada tarde','Día libre') OR
     length(COALESCE(p_reason, '')) > 250 THEN
    RAISE EXCEPTION 'Estado o motivo de asistencia inválido';
  END IF;
  SELECT store_id INTO staff_store_id FROM public.schedule_staff WHERE id = p_staff_id AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Persona activa no encontrada'; END IF;
  SELECT region_id INTO store_region_id FROM public.stores WHERE id = staff_store_id;
  IF actor.role = 'supervisor' AND actor.store_id IS DISTINCT FROM staff_store_id THEN
    RAISE EXCEPTION 'Solo puedes registrar asistencia de tu tienda';
  ELSIF actor.role = 'coordinator' AND actor.region_id IS DISTINCT FROM store_region_id THEN
    RAISE EXCEPTION 'La persona está fuera de tu región';
  ELSIF actor.role NOT IN ('admin','coordinator','supervisor') THEN
    RAISE EXCEPTION 'Tu rol no puede marcar asistencia';
  END IF;
  INSERT INTO public.schedule_attendance (staff_id, store_id, work_date, status, reason, marked_by, updated_at)
  VALUES (p_staff_id, staff_store_id, p_work_date, p_status, trim(COALESCE(p_reason,'')), actor.id, now())
  ON CONFLICT (staff_id, work_date) DO UPDATE SET
    status = EXCLUDED.status, reason = EXCLUDED.reason, marked_by = EXCLUDED.marked_by, updated_at = now()
  RETURNING id INTO attendance_id;
  RETURN attendance_id;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_schedule_attendance(bigint,date,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_schedule_attendance(bigint,date,text,text) TO authenticated;

CREATE TABLE IF NOT EXISTS public.coordinator_week_days_off (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  coordinator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  day_index smallint NOT NULL CHECK (day_index BETWEEN 0 AND 6),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (coordinator_id, week_start, day_index)
);
ALTER TABLE public.coordinator_week_days_off ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coordinator_week_days_off_read ON public.coordinator_week_days_off;
CREATE POLICY coordinator_week_days_off_read ON public.coordinator_week_days_off FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.active AND
  (p.role::text IN ('admin','cecom','gerente','manager','national_manager','gerente_nacional')
   OR (p.role = 'coordinator' AND p.id = coordinator_week_days_off.coordinator_id))));
CREATE OR REPLACE FUNCTION public.save_coordinator_day_off(p_week_start date, p_day_index smallint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE actor public.profiles%ROWTYPE; entry_id bigint;
BEGIN
  SELECT * INTO actor FROM public.profiles WHERE id = auth.uid() AND active;
  IF NOT FOUND OR actor.role NOT IN ('admin','coordinator') THEN
    RAISE EXCEPTION 'Solo un administrador o coordinador puede planificar días libres';
  END IF;
  IF p_week_start IS NULL OR extract(isodow FROM p_week_start) <> 1 OR p_day_index NOT BETWEEN 0 AND 6 THEN
    RAISE EXCEPTION 'Selecciona un lunes y un día de la semana válido';
  END IF;
  INSERT INTO public.coordinator_week_days_off (coordinator_id, week_start, day_index)
  VALUES (CASE WHEN actor.role = 'coordinator' THEN actor.id ELSE actor.id END, p_week_start, p_day_index)
  ON CONFLICT (coordinator_id, week_start, day_index) DO UPDATE SET created_at = now()
  RETURNING id INTO entry_id;
  RETURN entry_id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_coordinator_day_off(date,smallint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_coordinator_day_off(date,smallint) TO authenticated;
GRANT SELECT ON public.coordinator_week_days_off TO authenticated;

CREATE OR REPLACE FUNCTION public.record_coordinator_visit_time(p_plan_id uuid, p_action text)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE actor public.profiles%ROWTYPE; marked_at timestamptz;
BEGIN
  SELECT * INTO actor FROM public.profiles WHERE id = auth.uid() AND active AND role = 'coordinator';
  IF NOT FOUND THEN RAISE EXCEPTION 'Solo el coordinador asignado puede marcar su tiempo'; END IF;
  IF p_action = 'arrival' THEN
    UPDATE public.visit_plans SET coordinator_arrived_at = COALESCE(coordinator_arrived_at, now())
    WHERE id = p_plan_id AND operator_id = actor.id
      AND visit_date = (now() AT TIME ZONE 'America/Caracas')::date
      AND cecom_checkin_at IS NOT NULL
    RETURNING coordinator_arrived_at INTO marked_at;
  ELSIF p_action = 'departure' THEN
    UPDATE public.visit_plans SET coordinator_departed_at = COALESCE(coordinator_departed_at, now())
    WHERE id = p_plan_id AND operator_id = actor.id
      AND visit_date = (now() AT TIME ZONE 'America/Caracas')::date
      AND coordinator_arrived_at IS NOT NULL
    RETURNING coordinator_departed_at INTO marked_at;
  ELSE
    RAISE EXCEPTION 'Acción de visita inválida';
  END IF;
  IF marked_at IS NULL THEN RAISE EXCEPTION 'Visita no disponible para registrar esta marca'; END IF;
  RETURN marked_at;
END;
$$;
REVOKE ALL ON FUNCTION public.record_coordinator_visit_time(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_coordinator_visit_time(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.validate_visit_checkin(p_plan_id uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE actor public.profiles%ROWTYPE; checked_at timestamptz;
BEGIN
  SELECT * INTO actor FROM public.profiles
  WHERE id = auth.uid() AND active AND role = 'cecom';
  IF NOT FOUND THEN RAISE EXCEPTION 'Se requiere un rol de CECOM autorizado'; END IF;
  UPDATE public.visit_plans
  SET cecom_checkin_at = now(), cecom_checkin_by = actor.id
  WHERE id = p_plan_id
    AND visit_date = (now() AT TIME ZONE 'America/Caracas')::date
    AND supervisor_confirmed_at IS NOT NULL AND cecom_checkin_at IS NULL
  RETURNING cecom_checkin_at INTO checked_at;
  IF checked_at IS NULL THEN RAISE EXCEPTION 'La llegada requiere confirmación del supervisor y visita de hoy'; END IF;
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
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE actor public.profiles%ROWTYPE; checked_out_at timestamptz;
BEGIN
  SELECT * INTO actor FROM public.profiles
  WHERE id = auth.uid() AND active AND role = 'cecom';
  IF NOT FOUND THEN RAISE EXCEPTION 'Se requiere un rol de CECOM autorizado'; END IF;
  UPDATE public.visit_plans
  SET cecom_checkout_at = now(), cecom_checkout_by = actor.id
  WHERE id = p_plan_id
    AND visit_date = (now() AT TIME ZONE 'America/Caracas')::date
    AND cecom_checkin_at IS NOT NULL
    AND supervisor_checkout_confirmed_at IS NOT NULL
    AND cecom_checkout_at IS NULL
  RETURNING cecom_checkout_at INTO checked_out_at;
  IF checked_out_at IS NULL THEN
    RAISE EXCEPTION 'La salida requiere confirmación del supervisor y llegada CECOM validada';
  END IF;
  RETURN checked_out_at;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_visit_checkin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.validate_visit_checkout(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_visit_checkin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.validate_visit_checkout(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.confirm_supervisor_checkout(p_plan_id uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE actor public.profiles%ROWTYPE; confirmed_at timestamptz;
BEGIN
  SELECT * INTO actor FROM public.profiles
  WHERE id = auth.uid() AND active AND role = 'supervisor';
  IF NOT FOUND THEN RAISE EXCEPTION 'Solo el supervisor de tienda puede confirmar la salida'; END IF;
  UPDATE public.visit_plans
  SET supervisor_checkout_confirmed_at = COALESCE(supervisor_checkout_confirmed_at, now()),
      supervisor_checkout_confirmed_by = COALESCE(supervisor_checkout_confirmed_by, actor.id)
  WHERE id = p_plan_id AND store_id = actor.store_id
    AND visit_date = (now() AT TIME ZONE 'America/Caracas')::date
    AND coordinator_departed_at IS NOT NULL
    AND supervisor_checkout_confirmed_at IS NULL
  RETURNING supervisor_checkout_confirmed_at INTO confirmed_at;
  IF confirmed_at IS NULL THEN
    RAISE EXCEPTION 'La salida requiere una marca del coordinador para esta tienda y fecha';
  END IF;
  RETURN confirmed_at;
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_supervisor_checkout(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_supervisor_checkout(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.notify_pilot_events()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_code text; v_block integer; v_store_name text; v_answers_changed boolean;
BEGIN
  IF TG_TABLE_NAME = 'visit_plans' THEN
    SELECT name INTO v_store_name FROM public.stores WHERE id = NEW.store_id;
    IF TG_OP = 'INSERT' THEN
      INSERT INTO public.user_notifications (user_id, type, title, message, metadata)
      SELECT p.id, 'visit_scheduled', 'Visita de coordinador programada',
        format('Visita a %s el %s.', COALESCE(v_store_name, 'tu tienda'), NEW.visit_date),
        jsonb_build_object('plan_id', NEW.id, 'store_id', NEW.store_id, 'visit_date', NEW.visit_date)
      FROM public.profiles p
      WHERE p.active AND p.role = 'supervisor' AND p.store_id = NEW.store_id;
      RETURN NEW;
    END IF;

    IF OLD.supervisor_confirmed_at IS NULL AND NEW.supervisor_confirmed_at IS NOT NULL THEN
      INSERT INTO public.user_notifications (user_id, type, title, message, metadata)
      SELECT p.id, 'supervisor_checkin', 'Supervisor confirmó la llegada',
        format('El supervisor confirmó la llegada del coordinador en %s.', COALESCE(v_store_name, 'la tienda')),
        jsonb_build_object('plan_id', NEW.id, 'store_id', NEW.store_id, 'confirmed_at', NEW.supervisor_confirmed_at)
      FROM public.profiles p
      WHERE p.active AND (p.role = 'cecom' OR p.id = NEW.operator_id);
    END IF;

    IF OLD.coordinator_arrived_at IS NULL AND NEW.coordinator_arrived_at IS NOT NULL THEN
      INSERT INTO public.user_notifications (user_id, type, title, message, metadata)
      SELECT p.id, 'coordinator_arrival', 'Llegada del coordinador',
        format('El coordinador registró su llegada en %s.', COALESCE(v_store_name, 'la tienda')),
        jsonb_build_object('plan_id', NEW.id, 'store_id', NEW.store_id, 'arrived_at', NEW.coordinator_arrived_at)
      FROM public.profiles p
      WHERE p.active AND (p.role = 'cecom' OR
        (p.role = 'supervisor' AND p.store_id = NEW.store_id));
    END IF;

    IF OLD.cecom_checkin_at IS NULL AND NEW.cecom_checkin_at IS NOT NULL THEN
      INSERT INTO public.user_notifications (user_id, type, title, message, metadata)
      SELECT p.id, 'visit_checkin', 'Llegada validada por CECOM',
        format('CECOM validó la llegada del coordinador en %s.', COALESCE(v_store_name, 'la tienda')),
        jsonb_build_object('plan_id', NEW.id, 'store_id', NEW.store_id, 'validated_at', NEW.cecom_checkin_at)
      FROM public.profiles p
      WHERE p.active AND (p.role = 'cecom' OR p.id = NEW.operator_id OR
        (p.role = 'supervisor' AND p.store_id = NEW.store_id));
    END IF;

    IF OLD.coordinator_departed_at IS NULL AND NEW.coordinator_departed_at IS NOT NULL THEN
      INSERT INTO public.user_notifications (user_id, type, title, message, metadata)
      SELECT p.id, 'coordinator_departure', 'Salida del coordinador pendiente de validar',
        format('El coordinador registró su salida de %s; confirma el retiro para que CECOM valide.', COALESCE(v_store_name, 'la tienda')),
        jsonb_build_object('plan_id', NEW.id, 'store_id', NEW.store_id, 'departed_at', NEW.coordinator_departed_at)
      FROM public.profiles p
      WHERE p.active AND (p.role = 'cecom' OR
        (p.role = 'supervisor' AND p.store_id = NEW.store_id));
    END IF;

    IF OLD.supervisor_checkout_confirmed_at IS NULL AND NEW.supervisor_checkout_confirmed_at IS NOT NULL THEN
      INSERT INTO public.user_notifications (user_id, type, title, message, metadata)
      SELECT p.id, 'supervisor_checkout', 'Salida confirmada por supervisor',
        format('El supervisor confirmó la salida del coordinador de %s; CECOM puede validar el cierre.', COALESCE(v_store_name, 'la tienda')),
        jsonb_build_object('plan_id', NEW.id, 'store_id', NEW.store_id, 'confirmed_at', NEW.supervisor_checkout_confirmed_at)
      FROM public.profiles p
      WHERE p.active AND (p.role = 'cecom' OR p.id = NEW.operator_id);
    END IF;

    IF OLD.cecom_checkout_at IS NULL AND NEW.cecom_checkout_at IS NOT NULL THEN
      INSERT INTO public.user_notifications (user_id, type, title, message, metadata)
      SELECT p.id, 'visit_checkout', 'Salida validada por CECOM',
        format('CECOM validó la salida del coordinador de %s.', COALESCE(v_store_name, 'la tienda')),
        jsonb_build_object('plan_id', NEW.id, 'store_id', NEW.store_id, 'validated_at', NEW.cecom_checkout_at)
      FROM public.profiles p
      WHERE p.active AND (p.role = 'cecom' OR p.id = NEW.operator_id OR
        (p.role = 'supervisor' AND p.store_id = NEW.store_id));
    END IF;
    RETURN NEW;
  END IF;

  SELECT code INTO v_code FROM public.form_templates WHERE id = NEW.template_id;
  IF TG_OP = 'INSERT' THEN
    v_answers_changed := true;
  ELSE
    v_answers_changed := NEW.answers_json IS DISTINCT FROM OLD.answers_json;
  END IF;
  IF v_code = 'CLI-CNT' AND v_answers_changed THEN
    v_block := NULLIF(NEW.answers_json->>'count_block_index', '')::integer;
    SELECT name INTO v_store_name FROM public.stores WHERE id = NEW.store_id;
    INSERT INTO public.user_notifications (user_id, type, title, message, metadata)
    SELECT p.id, 'client_count', 'Tramo de conteo registrado',
      format('Se registró el tramo %s del Conteo de Clientes en %s.',
        COALESCE((v_block + 1)::text, 'actual'), COALESCE(v_store_name, 'la tienda')),
      jsonb_build_object('store_id', NEW.store_id, 'block_index', v_block, 'submission_id', NEW.id)
    FROM public.profiles p
    WHERE p.active AND (
      (p.role = 'supervisor' AND p.store_id = NEW.store_id) OR
      (p.role = 'operator' AND p.store_id = NEW.store_id)
    );
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS visit_plans_pilot_notifications ON public.visit_plans;
CREATE TRIGGER visit_plans_pilot_notifications
AFTER INSERT OR UPDATE OF supervisor_confirmed_at, coordinator_arrived_at, cecom_checkin_at,
  coordinator_departed_at, supervisor_checkout_confirmed_at, cecom_checkout_at
ON public.visit_plans FOR EACH ROW EXECUTE FUNCTION public.notify_pilot_events();

DROP POLICY IF EXISTS "visit_plans_read" ON public.visit_plans;
CREATE POLICY "visit_plans_read" ON public.visit_plans FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    LEFT JOIN public.stores s ON s.id = visit_plans.store_id
    WHERE p.id = auth.uid() AND p.active AND (
      p.role::text IN ('admin','cecom','gerente','manager','national_manager','gerente_nacional') OR
      (p.role = 'coordinator' AND s.region_id = p.region_id) OR
      (p.role = 'supervisor' AND s.id = p.store_id)
    )
  )
);
DROP POLICY IF EXISTS visit_plan_tasks_read ON public.visit_plan_tasks;
CREATE POLICY visit_plan_tasks_read ON public.visit_plan_tasks FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.visit_plans plan
    JOIN public.profiles p ON p.id = auth.uid() AND p.active
    LEFT JOIN public.stores s ON s.id = plan.store_id
    WHERE plan.id = visit_plan_tasks.plan_id AND (
      p.role::text IN ('admin','cecom','gerente','manager','national_manager','gerente_nacional') OR
      (p.role = 'coordinator' AND s.region_id = p.region_id) OR
      (p.role = 'supervisor' AND s.id = p.store_id)
    )
  )
);
DROP POLICY IF EXISTS visit_daily_tasks_comprehensive_read ON public.visit_daily_tasks;
CREATE POLICY visit_daily_tasks_comprehensive_read ON public.visit_daily_tasks
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.visit_plans plan
      JOIN public.profiles p ON p.id = auth.uid() AND p.active
      JOIN public.stores s ON s.id = plan.store_id
      WHERE plan.id = visit_daily_tasks.plan_id AND (
        p.role::text IN ('admin','cecom','gerente','manager','national_manager','gerente_nacional') OR
        (p.role = 'coordinator' AND s.region_id = p.region_id) OR
        (p.role = 'supervisor' AND s.id = p.store_id)
      )
    )
  );

CREATE TABLE IF NOT EXISTS public.ad_hoc_store_visits (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  store_id bigint NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  visitor_type text NOT NULL CHECK (visitor_type IN ('coordinator', 'director')),
  visitor_name text NOT NULL CHECK (length(trim(visitor_name)) BETWEEN 2 AND 160),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 2 AND 1000),
  entered_at timestamptz NOT NULL DEFAULT now(),
  exited_at timestamptz,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ad_hoc_store_visits_store_date_idx
  ON public.ad_hoc_store_visits (store_id, entered_at DESC);
ALTER TABLE public.ad_hoc_store_visits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ad_hoc_store_visits_read_scope ON public.ad_hoc_store_visits;
CREATE POLICY ad_hoc_store_visits_read_scope ON public.ad_hoc_store_visits
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.profiles p JOIN public.stores s ON s.id = ad_hoc_store_visits.store_id
      WHERE p.id = auth.uid() AND p.active AND (
        p.role::text IN ('admin', 'cecom', 'gerente', 'manager', 'national_manager', 'gerente_nacional') OR
        (p.role = 'coordinator' AND s.region_id = p.region_id) OR
        (p.role = 'supervisor' AND s.id = p.store_id)
      )
    )
  );
CREATE OR REPLACE FUNCTION public.register_ad_hoc_visit(
  p_store_id bigint, p_visitor_type text, p_visitor_name text, p_reason text
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  actor public.profiles%ROWTYPE;
  store_region bigint;
  visit_id bigint;
BEGIN
  SELECT * INTO actor FROM public.profiles WHERE id = auth.uid() AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Se requiere una cuenta activa'; END IF;
  IF p_visitor_type NOT IN ('coordinator', 'director') OR
     length(trim(COALESCE(p_visitor_name, ''))) NOT BETWEEN 2 AND 160 OR
     length(trim(COALESCE(p_reason, ''))) NOT BETWEEN 2 AND 1000 THEN
    RAISE EXCEPTION 'Completa tipo, nombre y motivo de la visita';
  END IF;
  SELECT region_id INTO store_region FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tienda no encontrada'; END IF;
  IF actor.role = 'coordinator' AND store_region IS DISTINCT FROM actor.region_id THEN
    RAISE EXCEPTION 'La tienda está fuera de tu región';
  ELSIF actor.role = 'supervisor' AND actor.store_id IS DISTINCT FROM p_store_id THEN
    RAISE EXCEPTION 'Solo puedes registrar visitas en tu tienda';
  ELSIF actor.role::text NOT IN ('admin','cecom','coordinator','supervisor','gerente','manager','national_manager','gerente_nacional') THEN
    RAISE EXCEPTION 'Tu rol no puede registrar visitas imprevistas';
  END IF;
  INSERT INTO public.ad_hoc_store_visits (store_id, visitor_type, visitor_name, reason, created_by)
  VALUES (p_store_id, p_visitor_type, trim(p_visitor_name), trim(p_reason), actor.id)
  RETURNING id INTO visit_id;
  RETURN visit_id;
END;
$$;
CREATE OR REPLACE FUNCTION public.close_ad_hoc_visit(p_visit_id bigint)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  actor public.profiles%ROWTYPE;
  visit_store bigint;
  store_region bigint;
  visit_exit timestamptz;
BEGIN
  SELECT * INTO actor FROM public.profiles WHERE id = auth.uid() AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Se requiere una cuenta activa'; END IF;
  SELECT store_id INTO visit_store FROM public.ad_hoc_store_visits WHERE id = p_visit_id AND exited_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Visita no disponible o ya cerrada'; END IF;
  SELECT region_id INTO store_region FROM public.stores WHERE id = visit_store;
  IF actor.role = 'coordinator' AND store_region IS DISTINCT FROM actor.region_id THEN
    RAISE EXCEPTION 'La visita está fuera de tu región';
  ELSIF actor.role = 'supervisor' AND actor.store_id IS DISTINCT FROM visit_store THEN
    RAISE EXCEPTION 'Solo puedes cerrar visitas de tu tienda';
  ELSIF actor.role::text NOT IN ('admin','cecom','coordinator','supervisor','gerente','manager','national_manager','gerente_nacional') THEN
    RAISE EXCEPTION 'Tu rol no puede cerrar visitas';
  END IF;
  UPDATE public.ad_hoc_store_visits SET exited_at = now()
  WHERE id = p_visit_id AND exited_at IS NULL
  RETURNING exited_at INTO visit_exit;
  RETURN visit_exit;
END;
$$;
REVOKE ALL ON FUNCTION public.register_ad_hoc_visit(bigint,text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_ad_hoc_visit(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_ad_hoc_visit(bigint,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_ad_hoc_visit(bigint) TO authenticated;
GRANT SELECT ON public.ad_hoc_store_visits TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
         AND tablename = 'ad_hoc_store_visits'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ad_hoc_store_visits;
  END IF;
END;
$$;
