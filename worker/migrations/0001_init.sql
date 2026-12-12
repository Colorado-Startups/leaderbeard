-- SPDX-License-Identifier: Apache-2.0
-- Initial D1 schema for Leaderbeard demo worker: directory, ratings, tokens, private proof vault, aggregates.

CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  website TEXT NOT NULL UNIQUE,
  region TEXT NOT NULL,
  cohort TEXT NOT NULL,
  sector TEXT NOT NULL,
  description TEXT NOT NULL,
  sources_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verified_ratings (
  id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  rater_hash TEXT NOT NULL,
  score REAL NOT NULL CHECK (score >= 1.0 AND score <= 5.0),
  criteria_json TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (target_id, rater_hash)
);

CREATE INDEX IF NOT EXISTS idx_verified_ratings_target
  ON verified_ratings (target_id, verified_at);

CREATE TABLE IF NOT EXISTS rating_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  target_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  rater_hash TEXT NOT NULL,
  score REAL NOT NULL CHECK (score >= 1.0 AND score <= 5.0),
  criteria_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rating_tokens_expires
  ON rating_tokens (expires_at);

CREATE TABLE IF NOT EXISTS proof_submissions (
  id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  cycle_year INTEGER NOT NULL,
  amount_usd REAL NOT NULL CHECK (amount_usd >= 0),
  growth_pct REAL,
  private_notes TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL,
  published_at TEXT,
  purge_after TEXT,
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_proof_submissions_purge
  ON proof_submissions (purge_after, published_at);

CREATE INDEX IF NOT EXISTS idx_proof_submissions_target
  ON proof_submissions (target_id, cycle_year);

CREATE TABLE IF NOT EXISTS entity_aggregates (
  target_id TEXT PRIMARY KEY REFERENCES entities(id) ON DELETE CASCADE,
  ratings_count INTEGER NOT NULL DEFAULT 0,
  weighted_score REAL,
  bayesian_score REAL,
  tier_id TEXT,
  tier_label TEXT,
  tier_tone TEXT,
  criteria_averages_json TEXT,
  proof_cycle_year INTEGER,
  proof_display_range TEXT,
  proof_growth_pct REAL,
  proof_percentile INTEGER,
  proof_verified INTEGER NOT NULL DEFAULT 0 CHECK (proof_verified IN (0, 1)),
  quadrant_id TEXT NOT NULL DEFAULT 'directory-only',
  visibility_status TEXT NOT NULL DEFAULT 'collecting',
  updated_at TEXT NOT NULL
);
