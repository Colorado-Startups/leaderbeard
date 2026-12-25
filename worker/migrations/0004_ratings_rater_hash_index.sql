-- SPDX-License-Identifier: Apache-2.0
-- Index verified_ratings by rater_hash so GET /api/ratings/mine lookups stay O(log N).

CREATE INDEX IF NOT EXISTS idx_verified_ratings_rater
  ON verified_ratings (rater_hash, verified_at DESC);
