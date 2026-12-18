
-- Route public booking and photo uploads through bo-api
-- so Turnstile verification cannot be bypassed.

-- Remove public service-request creation policies.
DROP POLICY IF EXISTS
  "Public can submit service requests"
  ON public.service_requests;

DROP POLICY IF EXISTS
  "customer_accounts_create_own_requests"
  ON public.service_requests;

-- Remove direct customer photo-update policies.
DROP POLICY IF EXISTS
  "customer_token_can_update_own_photos"
  ON public.service_requests;

-- Remove ALL known direct customer photo-upload policies.
DROP POLICY IF EXISTS
  "Customer can upload photos for own request"
  ON storage.objects;

DROP POLICY IF EXISTS
  "customers_upload_own_photos"
  ON storage.objects;

-- Prevent direct service-request creation.
REVOKE INSERT
  ON public.service_requests
  FROM anon, authenticated;

REVOKE INSERT (
  customer_name,
  phone,
  service,
  property_type,
  location,
  problem,
  latitude,
  longitude,
  reference,
  access_token
)
ON public.service_requests
FROM anon;

-- Prevent direct photo-path modification.
REVOKE UPDATE (photo_paths)
  ON public.service_requests
  FROM anon;

-- Prevent direct customer uploads to Supabase Storage.
REVOKE INSERT
  ON storage.objects
  FROM anon, authenticated;


-- Atomically attach multiple customer photos.
CREATE OR REPLACE FUNCTION public.bo_append_customer_photos(
  p_request_id uuid,
  p_access_token text,
  p_photo_paths text[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_photo_paths text[];
BEGIN

  -- Validate request credentials and photo paths.
  IF p_request_id IS NULL
     OR p_access_token IS NULL
     OR length(p_access_token) < 32
     OR p_photo_paths IS NULL
     OR cardinality(p_photo_paths) < 1
     OR cardinality(p_photo_paths) > 5
     OR EXISTS (
       SELECT 1
       FROM unnest(p_photo_paths) AS item(path)
       WHERE item.path IS NULL
         OR item.path !~ (
           '^' || p_request_id::text ||
           '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
         )
     )
     OR (
       SELECT COUNT(DISTINCT item.path)
       FROM unnest(p_photo_paths) AS item(path)
     ) <> cardinality(p_photo_paths)
  THEN
    RAISE EXCEPTION
      'Invalid customer photo attachment.'
      USING errcode = '22023';
  END IF;

  -- Lock the request to prevent concurrent upload conflicts.
  SELECT photo_paths
    INTO v_photo_paths
  FROM public.service_requests
  WHERE id = p_request_id
    AND access_token = p_access_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'Request not found or access denied.'
      USING errcode = '42501';
  END IF;

  v_photo_paths := COALESCE(
    v_photo_paths,
    '{}'::text[]
  );

  -- Enforce the five-photo limit.
  IF cardinality(v_photo_paths)
     + cardinality(p_photo_paths) > 5
  THEN
    RETURN false;
  END IF;

  -- Reject duplicate photo attachments.
  IF EXISTS (
    SELECT 1
    FROM unnest(p_photo_paths) AS item(path)
    WHERE item.path = ANY(v_photo_paths)
  )
  THEN
    RAISE EXCEPTION
      'Photo path is already attached.'
      USING errcode = '23505';
  END IF;

  -- Append photo paths atomically.
  UPDATE public.service_requests
  SET
    photo_paths = array_cat(
      v_photo_paths,
      p_photo_paths
    ),
    updated_at = now()
  WHERE id = p_request_id;

  RETURN true;

END;
$$;


-- Restrict execution to the trusted Edge Function role.
REVOKE ALL
  ON FUNCTION public.bo_append_customer_photos(
    uuid,
    text,
    text[]
  )
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
  ON FUNCTION public.bo_append_customer_photos(
    uuid,
    text,
    text[]
  )
  TO service_role;


-- Remove the previous single-photo function.
DROP FUNCTION IF EXISTS
  public.bo_append_customer_photo(
    uuid,
    text,
    text
  );
