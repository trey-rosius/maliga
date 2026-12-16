-- Allow organizations to attach short notes and a sanitized area/issue photo
-- (e.g., leaking roof, broken borehole, facility repair, or custom "Other" need).
-- Strictly enforce that only sanitized public S3 keys (EXIF/GPS stripped & safeguarding checked)
-- can ever be referenced by need_requests.

alter table public.need_requests
  add column if not exists notes text,
  add column if not exists evidence_photo_s3_key text;

alter table public.need_requests
  drop constraint if exists need_requests_evidence_photo_s3_key_check;

alter table public.need_requests
  add constraint need_requests_evidence_photo_s3_key_check
  check (
    evidence_photo_s3_key is null
    or evidence_photo_s3_key like 'public/sanitized/needs/%'
  );
