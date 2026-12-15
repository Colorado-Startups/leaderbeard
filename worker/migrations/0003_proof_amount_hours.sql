-- SPDX-License-Identifier: Apache-2.0
-- Add nullable mentored-hours column for # metrics alongside amount_usd in private Proof vault.

ALTER TABLE proof_submissions
  ADD COLUMN amount_hours REAL CHECK (amount_hours IS NULL OR amount_hours >= 0);
