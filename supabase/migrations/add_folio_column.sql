-- MIGRACIÓN: Columna folio en la tabla de registros
-- Ejecutar en Supabase → SQL Editor (después de new_modules.sql y storage_buckets.sql)
--
-- Los formatos HUR-REG y CON-REG (y CLI-CNT, REC-FIN, etc.) se guardan en la tabla
-- genérica public.form_submissions (template_id, store_id, submitted_by, status,
-- answers_json). Esa tabla NO está definida en supabase/setup.sql: existe en la base
-- de datos y la usa app.js. No existen tablas "records" ni "hurto_records".
--
-- La columna es nullable: solo HUR-REG y CON-REG llevan folio.

ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS folio text;

-- Índice para buscar por folio (opcional pero recomendado).
CREATE INDEX IF NOT EXISTS form_submissions_folio_idx
  ON public.form_submissions (folio) WHERE folio IS NOT NULL;
