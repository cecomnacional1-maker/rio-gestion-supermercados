-- ============================================================================
-- new_modules.sql — Planificación de visitas + foliado automático de casos
-- EJECUCIÓN MANUAL en Supabase → SQL Editor. No se ejecuta automáticamente.
--
-- Añadido respecto al SQL original: "DROP POLICY IF EXISTS" antes de cada
-- CREATE POLICY para que el script pueda re-ejecutarse sin error.
--
-- NOTAS DE SEGURIDAD (pendientes de decisión, se mantiene la semántica pedida):
--  * visit_activities_all: cualquier usuario autenticado puede leer/escribir
--    actividades de cualquier plan (no filtra por tienda/región).
--  * case_folios_all: cualquier usuario autenticado puede leer y modificar los
--    contadores de folio. generate_folio es SECURITY DEFINER y no necesita esta
--    política; se podría restringir a solo SELECT.
--  * generate_folio puede invocarse para cualquier tienda.
-- ============================================================================

-- MÓDULO 1: Planificación semanal de visitas
CREATE TABLE IF NOT EXISTS public.visit_plans (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start  date NOT NULL,
  store_id    bigint NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  operator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  shift       text NOT NULL CHECK (shift IN ('morning','afternoon','night')),
  status      text NOT NULL DEFAULT 'pendiente'
              CHECK (status IN ('pendiente','seguimiento','finalizado')),
  notes       text,
  created_by  uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.visit_activities (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan_id     uuid NOT NULL REFERENCES public.visit_plans(id) ON DELETE CASCADE,
  start_time  time NOT NULL,
  end_time    time NOT NULL,
  description text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activity_time_check CHECK (start_time <> end_time)
);

-- MÓDULO 3: Foliado automático de casos
CREATE TABLE IF NOT EXISTS public.case_folios (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id   bigint NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  folio_date date NOT NULL DEFAULT CURRENT_DATE,
  counter    integer NOT NULL DEFAULT 1,
  CONSTRAINT case_folios_unique UNIQUE (store_id, folio_date)
);

CREATE OR REPLACE FUNCTION public.generate_folio(p_store_id bigint)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  store_name  text;
  store_init  text;
  today_date  date := CURRENT_DATE;
  next_num    integer;
  folio_code  text;
BEGIN
  SELECT name INTO store_name FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tienda no encontrada'; END IF;
  store_init := upper(left(regexp_replace(store_name, '[^a-zA-ZáéíóúÁÉÍÓÚñÑ]', '', 'g'), 3));
  INSERT INTO public.case_folios (store_id, folio_date, counter)
  VALUES (p_store_id, today_date, 1)
  ON CONFLICT (store_id, folio_date)
  DO UPDATE SET counter = case_folios.counter + 1
  RETURNING counter INTO next_num;
  folio_code := store_init || '-' || to_char(today_date, 'DDMMYYYY') || '-' || lpad(next_num::text, 3, '0');
  RETURN folio_code;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_folio(bigint) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.generate_folio(bigint) TO authenticated;

ALTER TABLE public.visit_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visit_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.case_folios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "visit_plans_read" ON public.visit_plans;
CREATE POLICY "visit_plans_read" ON public.visit_plans FOR SELECT USING (EXISTS (
  SELECT 1 FROM public.profiles v JOIN public.stores s ON s.id = visit_plans.store_id
  WHERE v.id = auth.uid() AND v.active AND (v.role IN ('admin','cecom') OR (v.role = 'coordinator' AND s.region_id = v.region_id) OR (v.role IN ('supervisor','inspector') AND s.id = v.store_id) OR (v.role = 'operator' AND visit_plans.operator_id = v.id))
));

DROP POLICY IF EXISTS "visit_plans_write" ON public.visit_plans;
CREATE POLICY "visit_plans_write" ON public.visit_plans FOR ALL USING (EXISTS (
  SELECT 1 FROM public.profiles e JOIN public.stores s ON s.id = visit_plans.store_id
  WHERE e.id = auth.uid() AND e.active AND (e.role = 'admin' OR (e.role = 'coordinator' AND s.region_id = e.region_id) OR (e.role = 'supervisor' AND s.id = e.store_id))
)) WITH CHECK (EXISTS (
  SELECT 1 FROM public.profiles e JOIN public.stores s ON s.id = visit_plans.store_id
  WHERE e.id = auth.uid() AND e.active AND (e.role = 'admin' OR (e.role = 'coordinator' AND s.region_id = e.region_id) OR (e.role = 'supervisor' AND s.id = e.store_id))
));

DROP POLICY IF EXISTS "visit_activities_all" ON public.visit_activities;
CREATE POLICY "visit_activities_all" ON public.visit_activities FOR ALL
  USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "case_folios_all" ON public.case_folios;
CREATE POLICY "case_folios_all" ON public.case_folios FOR ALL
  USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
