-- Distributed fixed-window API throttling.
-- HMAC digests are stored instead of raw IP addresses or account identifiers.
CREATE TABLE IF NOT EXISTS api_rate_limits (
  key_hash text PRIMARY KEY,
  hit_count integer NOT NULL DEFAULT 0 CHECK (hit_count >= 0),
  window_started_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS api_rate_limits_expires_idx
  ON api_rate_limits (expires_at);
