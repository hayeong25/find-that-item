CREATE TABLE yes24_request_budget (
    credential_hash text PRIMARY KEY,
    day_start date NOT NULL,
    daily_count integer NOT NULL CHECK (daily_count BETWEEN 0 AND 20000),
    recent_requests timestamptz[] NOT NULL DEFAULT '{}',
    blocked_until timestamptz NOT NULL DEFAULT '-infinity'
);
