-- SPDX-License-Identifier: Apache-2.0
-- Add nullable mentored-hours column, explicit proof_unit, and per-unit standing store so switching units never erases purged standings.

ALTER TABLE proof_submissions
  ADD COLUMN amount_hours REAL CHECK (amount_hours IS NULL OR amount_hours >= 0);

ALTER TABLE proof_submissions
  ADD COLUMN proof_unit TEXT NOT NULL DEFAULT 'usd' CHECK (proof_unit IN ('usd', 'hours'));

CREATE TABLE IF NOT EXISTS proof_unit_standings (
  target_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  proof_unit TEXT NOT NULL CHECK (proof_unit IN ('usd', 'hours')),
  cycle_year INTEGER NOT NULL,
  display_range TEXT NOT NULL,
  growth_pct REAL,
  percentile INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (target_id, proof_unit)
);

INSERT OR IGNORE INTO proof_unit_standings (
  target_id, proof_unit, cycle_year, display_range, growth_pct, percentile, updated_at
)
SELECT
  target_id,
  'usd',
  proof_cycle_year,
  proof_display_range,
  proof_growth_pct,
  proof_percentile,
  updated_at
FROM entity_aggregates
WHERE proof_verified = 1
  AND proof_cycle_year IS NOT NULL
  AND proof_display_range IS NOT NULL
  AND proof_percentile IS NOT NULL
  AND proof_display_range NOT LIKE '% hrs';
