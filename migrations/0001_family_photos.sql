-- Optional private photo paths for family and user profile images.
-- The file bytes live in a private Vercel Blob store; this database stores only the pathname.
ALTER TABLE families ADD COLUMN IF NOT EXISTS photo_path text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_path text;
