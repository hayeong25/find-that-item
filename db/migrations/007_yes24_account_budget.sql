ALTER TABLE yes24_request_budget RENAME COLUMN credential_hash TO budget_key;

-- Preserve usage while moving from credential-specific counters to one account allowance.
WITH current_day AS (SELECT (statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date AS today),
merged AS (
    SELECT
        current_day.today,
        LEAST(20000, COALESCE(SUM(b.daily_count) FILTER (WHERE b.day_start = current_day.today), 0))::integer AS requests,
        COALESCE(MAX(b.blocked_until), '-infinity') AS blocked_until
    FROM current_day CROSS JOIN yes24_request_budget b
    GROUP BY current_day.today
), recent AS (
    SELECT ARRAY(
        SELECT stamp FROM yes24_request_budget b CROSS JOIN unnest(b.recent_requests) AS stamp
        WHERE stamp > statement_timestamp() - interval '1 second'
        ORDER BY stamp DESC LIMIT 10
    ) AS stamps
)
INSERT INTO yes24_request_budget (budget_key, day_start, daily_count, recent_requests, blocked_until)
SELECT 'yes24-account', today, requests, recent.stamps, blocked_until FROM merged CROSS JOIN recent;

DELETE FROM yes24_request_budget WHERE budget_key <> 'yes24-account';
