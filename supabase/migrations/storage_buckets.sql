-- MIGRACIÓN: Buckets de Storage para fotos de hurtos y consumos
-- Ejecutar en Supabase → SQL Editor DESPUÉS de new_modules.sql
-- Añadido: DROP POLICY IF EXISTS para poder re-ejecutar el script.
-- NOTA DE SEGURIDAD: cualquier usuario autenticado puede SUBIR a ambos buckets
-- (las políticas de INSERT no restringen por rol ni por carpeta). Inspector puede
-- leer fotos-hurtos pero no fotos-averias.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('fotos-hurtos', 'fotos-hurtos', false, 5242880, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('fotos-averias', 'fotos-averias', false, 5242880, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "hurtos_upload" ON storage.objects;
CREATE POLICY "hurtos_upload" ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'fotos-hurtos');

DROP POLICY IF EXISTS "hurtos_read" ON storage.objects;
CREATE POLICY "hurtos_read" ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'fotos-hurtos'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.active
        AND p.role IN ('admin','cecom','coordinator','supervisor','inspector')
    )
  );

DROP POLICY IF EXISTS "averias_upload" ON storage.objects;
CREATE POLICY "averias_upload" ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'fotos-averias');

DROP POLICY IF EXISTS "averias_read" ON storage.objects;
CREATE POLICY "averias_read" ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'fotos-averias'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.active
        AND p.role IN ('admin','cecom','coordinator','supervisor')
    )
  );
