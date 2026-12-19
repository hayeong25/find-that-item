ALTER TABLE product_lists
  ADD COLUMN last_dispatch_finished_at TIMESTAMPTZ,
  ADD COLUMN pending_retention_seconds INTEGER CHECK (pending_retention_seconds > 0);

-- An existing cooldown bounds completion from above. When it extends beyond
-- the migration, use the migration time as the conservative starting point.
UPDATE product_lists
SET last_dispatch_finished_at = GREATEST(last_reserved_at, LEAST(next_request_at, statement_timestamp()))
WHERE last_reserved_at IS NOT NULL AND NOT dispatch_pending;
