-- SPDX-License-Identifier: Apache-2.0
-- Sanitized Colorado ecosystem demo seed data (zero personal emails, zero real private financials).

INSERT OR IGNORE INTO entities (id, name, website, region, cohort, sector, description, sources_json, created_at) VALUES
  (
    'alpine-compute',
    'Alpine Compute Systems',
    'https://alpinecompute.example',
    'Front Range',
    'Seed and Pre-Seed',
    'Clean Compute',
    'Builds liquid-cooled compute nodes in Colorado.',
    '["https://alpinecompute.example/about"]',
    '2026-11-01T00:00:00.000Z'
  ),
  (
    'boulder-photonics',
    'Boulder Photonics Lab',
    'https://boulderphotonics.example',
    'Boulder Valley',
    'Growth Stage',
    'Optics',
    'Manufactures precision optical interconnects in Boulder.',
    '["https://boulderphotonics.example/company"]',
    '2026-11-01T00:00:00.000Z'
  ),
  (
    'canyon-robotics',
    'Canyon Robotics',
    'https://canyonrobotics.example',
    'Western Slope',
    'Seed and Pre-Seed',
    'Robotics',
    'Automates orchard inspection across western Colorado.',
    '["https://canyonrobotics.example/mission"]',
    '2026-11-01T00:00:00.000Z'
  ),
  (
    'clear-creek-bio',
    'Clear Creek Bio',
    'https://clearcreekbio.example',
    'Boulder Valley',
    'Growth Stage',
    'Biotech',
    'Develops rapid waterborne pathogen diagnostics.',
    '["https://clearcreekbio.example/science"]',
    '2026-11-01T00:00:00.000Z'
  ),
  (
    'front-range-grid',
    'Front Range Grid',
    'https://frontrangegrid.example',
    'Front Range',
    'Growth Stage',
    'Energy',
    'Operates community microgrid balancing software.',
    '["https://frontrangegrid.example/overview"]',
    '2026-11-01T00:00:00.000Z'
  ),
  (
    'mesa-water-tech',
    'Mesa Water Tech',
    'https://mesawatertech.example',
    'Western Slope',
    'Civic and Ecosystem',
    'Water Systems',
    'Tracks agricultural watershed efficiency for rural districts.',
    '["https://mesawatertech.example/impact"]',
    '2026-11-01T00:00:00.000Z'
  ),
  (
    'pikes-peak-cloud',
    'Pikes Peak Cloud',
    'https://pikespeakcloud.example',
    'Pikes Peak',
    'Seed and Pre-Seed',
    'Infrastructure',
    'Runs resilient edge storage for mountain municipalities.',
    '["https://pikespeakcloud.example/platform"]',
    '2026-11-01T00:00:00.000Z'
  ),
  (
    'poudre-valley-ai',
    'Poudre Valley AI',
    'https://poudrevalleyai.example',
    'Northern Colorado',
    'Civic and Ecosystem',
    'Applied AI',
    'Builds open civic permitting assistants in northern Colorado.',
    '["https://poudrevalleyai.example/open-source"]',
    '2026-11-01T00:00:00.000Z'
  );

-- Demo verified ratings (synthetic SHA-256 rater hashes, zero PII).
-- alpine-compute: 7 ratings at 4.80 -> Peak Backer / Basecamp Ally public
INSERT OR IGNORE INTO verified_ratings (id, target_id, rater_hash, score, criteria_json, verified_at, created_at) VALUES
  ('vr-ac-1', 'alpine-compute', 'demo-hash-ac-1', 4.8, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":4}', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'),
  ('vr-ac-2', 'alpine-compute', 'demo-hash-ac-2', 4.9, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":4}', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('vr-ac-3', 'alpine-compute', 'demo-hash-ac-3', 4.7, '{"product_innovation":5,"customer_traction":4,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":5}', '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z'),
  ('vr-ac-4', 'alpine-compute', 'demo-hash-ac-4', 4.8, '{"product_innovation":5,"customer_traction":5,"founder_grit":4,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":4}', '2026-12-04T00:00:00.000Z', '2026-12-04T00:00:00.000Z'),
  ('vr-ac-5', 'alpine-compute', 'demo-hash-ac-5', 4.8, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":4,"team_culture":5,"market_ambition":4,"momentum":5}', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
  ('vr-ac-6', 'alpine-compute', 'demo-hash-ac-6', 4.7, '{"product_innovation":5,"customer_traction":4,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":5}', '2026-12-06T00:00:00.000Z', '2026-12-06T00:00:00.000Z'),
  ('vr-ac-7', 'alpine-compute', 'demo-hash-ac-7', 4.9, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":4,"momentum":5}', '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');

-- boulder-photonics: 6 ratings at 4.70 -> Basecamp Ally public
INSERT OR IGNORE INTO verified_ratings (id, target_id, rater_hash, score, criteria_json, verified_at, created_at) VALUES
  ('vr-bp-1', 'boulder-photonics', 'demo-hash-bp-1', 4.7, '{"product_innovation":5,"customer_traction":5,"founder_grit":4,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":5}', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'),
  ('vr-bp-2', 'boulder-photonics', 'demo-hash-bp-2', 4.6, '{"product_innovation":5,"customer_traction":4,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":4}', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('vr-bp-3', 'boulder-photonics', 'demo-hash-bp-3', 4.8, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":4,"team_culture":5,"market_ambition":5,"momentum":4}', '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z'),
  ('vr-bp-4', 'boulder-photonics', 'demo-hash-bp-4', 4.7, '{"product_innovation":5,"customer_traction":5,"founder_grit":4,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":5}', '2026-12-04T00:00:00.000Z', '2026-12-04T00:00:00.000Z'),
  ('vr-bp-5', 'boulder-photonics', 'demo-hash-bp-5', 4.7, '{"product_innovation":5,"customer_traction":5,"founder_grit":4,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":5}', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
  ('vr-bp-6', 'boulder-photonics', 'demo-hash-bp-6', 4.8, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":4,"team_culture":5,"market_ambition":5,"momentum":4}', '2026-12-06T00:00:00.000Z', '2026-12-06T00:00:00.000Z');

-- canyon-robotics: 5 ratings at 3.50 -> Trail Partner public
INSERT OR IGNORE INTO verified_ratings (id, target_id, rater_hash, score, criteria_json, verified_at, created_at) VALUES
  ('vr-cr-1', 'canyon-robotics', 'demo-hash-cr-1', 3.5, '{"product_innovation":4,"customer_traction":3,"founder_grit":4,"colorado_impact":4,"team_culture":3,"market_ambition":3,"momentum":3}', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'),
  ('vr-cr-2', 'canyon-robotics', 'demo-hash-cr-2', 3.4, '{"product_innovation":4,"customer_traction":3,"founder_grit":3,"colorado_impact":4,"team_culture":3,"market_ambition":3,"momentum":4}', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('vr-cr-3', 'canyon-robotics', 'demo-hash-cr-3', 3.6, '{"product_innovation":4,"customer_traction":4,"founder_grit":3,"colorado_impact":4,"team_culture":3,"market_ambition":3,"momentum":4}', '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z'),
  ('vr-cr-4', 'canyon-robotics', 'demo-hash-cr-4', 3.5, '{"product_innovation":4,"customer_traction":3,"founder_grit":4,"colorado_impact":4,"team_culture":3,"market_ambition":3,"momentum":3}', '2026-12-04T00:00:00.000Z', '2026-12-04T00:00:00.000Z'),
  ('vr-cr-5', 'canyon-robotics', 'demo-hash-cr-5', 3.5, '{"product_innovation":4,"customer_traction":3,"founder_grit":4,"colorado_impact":4,"team_culture":3,"market_ambition":3,"momentum":3}', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z');

-- clear-creek-bio: 3 ratings -> collecting (3/5 quorum)
INSERT OR IGNORE INTO verified_ratings (id, target_id, rater_hash, score, criteria_json, verified_at, created_at) VALUES
  ('vr-ccb-1', 'clear-creek-bio', 'demo-hash-ccb-1', 4.5, '{"product_innovation":5,"customer_traction":4,"founder_grit":5,"colorado_impact":4,"team_culture":4,"market_ambition":5,"momentum":4}', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'),
  ('vr-ccb-2', 'clear-creek-bio', 'demo-hash-ccb-2', 4.4, '{"product_innovation":4,"customer_traction":4,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":4}', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('vr-ccb-3', 'clear-creek-bio', 'demo-hash-ccb-3', 4.6, '{"product_innovation":5,"customer_traction":4,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":4}', '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z');

-- front-range-grid: 10 ratings at 1.40 -> Bayesian score ~2.00 (Rocky Path / caution tier, member-gated in top-public mode)
INSERT OR IGNORE INTO verified_ratings (id, target_id, rater_hash, score, criteria_json, verified_at, created_at) VALUES
  ('vr-frg-1', 'front-range-grid', 'demo-hash-frg-1', 1.4, '{"product_innovation":2,"customer_traction":1,"founder_grit":1,"colorado_impact":2,"team_culture":1,"market_ambition":2,"momentum":1}', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'),
  ('vr-frg-2', 'front-range-grid', 'demo-hash-frg-2', 1.3, '{"product_innovation":1,"customer_traction":1,"founder_grit":2,"colorado_impact":1,"team_culture":1,"market_ambition":2,"momentum":1}', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'),
  ('vr-frg-3', 'front-range-grid', 'demo-hash-frg-3', 1.5, '{"product_innovation":2,"customer_traction":1,"founder_grit":1,"colorado_impact":2,"team_culture":1,"market_ambition":2,"momentum":1}', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('vr-frg-4', 'front-range-grid', 'demo-hash-frg-4', 1.4, '{"product_innovation":2,"customer_traction":1,"founder_grit":1,"colorado_impact":2,"team_culture":1,"market_ambition":2,"momentum":1}', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('vr-frg-5', 'front-range-grid', 'demo-hash-frg-5', 1.2, '{"product_innovation":1,"customer_traction":1,"founder_grit":1,"colorado_impact":2,"team_culture":1,"market_ambition":1,"momentum":1}', '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z'),
  ('vr-frg-6', 'front-range-grid', 'demo-hash-frg-6', 1.5, '{"product_innovation":2,"customer_traction":1,"founder_grit":2,"colorado_impact":1,"team_culture":1,"market_ambition":2,"momentum":1}', '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z'),
  ('vr-frg-7', 'front-range-grid', 'demo-hash-frg-7', 1.4, '{"product_innovation":2,"customer_traction":1,"founder_grit":1,"colorado_impact":2,"team_culture":1,"market_ambition":2,"momentum":1}', '2026-12-04T00:00:00.000Z', '2026-12-04T00:00:00.000Z'),
  ('vr-frg-8', 'front-range-grid', 'demo-hash-frg-8', 1.3, '{"product_innovation":1,"customer_traction":1,"founder_grit":2,"colorado_impact":1,"team_culture":1,"market_ambition":2,"momentum":1}', '2026-12-04T00:00:00.000Z', '2026-12-04T00:00:00.000Z'),
  ('vr-frg-9', 'front-range-grid', 'demo-hash-frg-9', 1.4, '{"product_innovation":2,"customer_traction":1,"founder_grit":1,"colorado_impact":2,"team_culture":1,"market_ambition":2,"momentum":1}', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
  ('vr-frg-10', 'front-range-grid', 'demo-hash-frg-10', 1.4, '{"product_innovation":2,"customer_traction":1,"founder_grit":1,"colorado_impact":2,"team_culture":1,"market_ambition":2,"momentum":1}', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z');

-- mesa-water-tech: 8 ratings at 4.80 -> Basecamp Ally public
INSERT OR IGNORE INTO verified_ratings (id, target_id, rater_hash, score, criteria_json, verified_at, created_at) VALUES
  ('vr-mwt-1', 'mesa-water-tech', 'demo-hash-mwt-1', 4.8, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":4}', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'),
  ('vr-mwt-2', 'mesa-water-tech', 'demo-hash-mwt-2', 4.7, '{"product_innovation":5,"customer_traction":4,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":5}', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('vr-mwt-3', 'mesa-water-tech', 'demo-hash-mwt-3', 4.9, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":4}', '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z'),
  ('vr-mwt-4', 'mesa-water-tech', 'demo-hash-mwt-4', 4.8, '{"product_innovation":5,"customer_traction":5,"founder_grit":4,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":4}', '2026-12-04T00:00:00.000Z', '2026-12-04T00:00:00.000Z'),
  ('vr-mwt-5', 'mesa-water-tech', 'demo-hash-mwt-5', 4.8, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":4,"team_culture":5,"market_ambition":4,"momentum":5}', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
  ('vr-mwt-6', 'mesa-water-tech', 'demo-hash-mwt-6', 4.7, '{"product_innovation":5,"customer_traction":4,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":5}', '2026-12-06T00:00:00.000Z', '2026-12-06T00:00:00.000Z'),
  ('vr-mwt-7', 'mesa-water-tech', 'demo-hash-mwt-7', 4.9, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":4,"momentum":5}', '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z'),
  ('vr-mwt-8', 'mesa-water-tech', 'demo-hash-mwt-8', 4.8, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":4}', '2026-12-08T00:00:00.000Z', '2026-12-08T00:00:00.000Z');

-- pikes-peak-cloud: 2 ratings -> collecting (2/5 quorum)
INSERT OR IGNORE INTO verified_ratings (id, target_id, rater_hash, score, criteria_json, verified_at, created_at) VALUES
  ('vr-ppc-1', 'pikes-peak-cloud', 'demo-hash-ppc-1', 4.3, '{"product_innovation":4,"customer_traction":4,"founder_grit":5,"colorado_impact":4,"team_culture":4,"market_ambition":5,"momentum":4}', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'),
  ('vr-ppc-2', 'pikes-peak-cloud', 'demo-hash-ppc-2', 4.5, '{"product_innovation":5,"customer_traction":4,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":4,"momentum":4}', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z');

-- poudre-valley-ai: 15 ratings at 4.90 -> Bayesian score ~4.18 -> Basecamp Ally (or 25 ratings -> 4.35 -> Peak Backer)
INSERT OR IGNORE INTO verified_ratings (id, target_id, rater_hash, score, criteria_json, verified_at, created_at) VALUES
  ('vr-pva-1', 'poudre-valley-ai', 'demo-hash-pva-1', 4.9, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":4}', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'),
  ('vr-pva-2', 'poudre-valley-ai', 'demo-hash-pva-2', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
  ('vr-pva-3', 'poudre-valley-ai', 'demo-hash-pva-3', 4.9, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":4,"momentum":5}', '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z'),
  ('vr-pva-4', 'poudre-valley-ai', 'demo-hash-pva-4', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-04T00:00:00.000Z', '2026-12-04T00:00:00.000Z'),
  ('vr-pva-5', 'poudre-valley-ai', 'demo-hash-pva-5', 4.9, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":4,"market_ambition":5,"momentum":5}', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
  ('vr-pva-6', 'poudre-valley-ai', 'demo-hash-pva-6', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-06T00:00:00.000Z', '2026-12-06T00:00:00.000Z'),
  ('vr-pva-7', 'poudre-valley-ai', 'demo-hash-pva-7', 4.9, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":4}', '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z'),
  ('vr-pva-8', 'poudre-valley-ai', 'demo-hash-pva-8', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-08T00:00:00.000Z', '2026-12-08T00:00:00.000Z'),
  ('vr-pva-9', 'poudre-valley-ai', 'demo-hash-pva-9', 4.9, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":4,"momentum":5}', '2026-12-08T00:00:00.000Z', '2026-12-08T00:00:00.000Z'),
  ('vr-pva-10', 'poudre-valley-ai', 'demo-hash-pva-10', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-09T00:00:00.000Z', '2026-12-09T00:00:00.000Z'),
  ('vr-pva-11', 'poudre-valley-ai', 'demo-hash-pva-11', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-09T00:00:00.000Z', '2026-12-09T00:00:00.000Z'),
  ('vr-pva-12', 'poudre-valley-ai', 'demo-hash-pva-12', 4.9, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":4}', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z'),
  ('vr-pva-13', 'poudre-valley-ai', 'demo-hash-pva-13', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z'),
  ('vr-pva-14', 'poudre-valley-ai', 'demo-hash-pva-14', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z'),
  ('vr-pva-15', 'poudre-valley-ai', 'demo-hash-pva-15', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z'),
  ('vr-pva-16', 'poudre-valley-ai', 'demo-hash-pva-16', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z'),
  ('vr-pva-17', 'poudre-valley-ai', 'demo-hash-pva-17', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z'),
  ('vr-pva-18', 'poudre-valley-ai', 'demo-hash-pva-18', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z'),
  ('vr-pva-19', 'poudre-valley-ai', 'demo-hash-pva-19', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z'),
  ('vr-pva-20', 'poudre-valley-ai', 'demo-hash-pva-20', 5.0, '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":5,"market_ambition":5,"momentum":5}', '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z');

-- Private Proof ($) vault demo rows (published 2026-12-01, purge_after 90d = 2027-03-01).
-- Raw amount_usd and private_notes stay private and never appear in public endpoints.
INSERT OR IGNORE INTO proof_submissions (id, target_id, cycle_year, amount_usd, growth_pct, private_notes, submitted_at, published_at, purge_after, verified) VALUES
  ('ps-ac-2026', 'alpine-compute', 2026, 4200000, 185, 'Private demo intake ledger row for Alpine Compute.', '2026-11-15T00:00:00.000Z', '2026-12-01T00:00:00.000Z', '2027-03-01T00:00:00.000Z', 1),
  ('ps-bp-2026', 'boulder-photonics', 2026, 18500000, 110, 'Private demo intake ledger row for Boulder Photonics.', '2026-11-16T00:00:00.000Z', '2026-12-01T00:00:00.000Z', '2027-03-01T00:00:00.000Z', 1),
  ('ps-cr-2026', 'canyon-robotics', 2026, 650000, 140, 'Private demo intake ledger row for Canyon Robotics.', '2026-11-17T00:00:00.000Z', '2026-12-01T00:00:00.000Z', '2027-03-01T00:00:00.000Z', 1),
  ('ps-frg-2026', 'front-range-grid', 2026, 820000, 45, 'Private demo intake ledger row for Front Range Grid.', '2026-11-18T00:00:00.000Z', '2026-12-01T00:00:00.000Z', '2027-03-01T00:00:00.000Z', 1),
  ('ps-mwt-2026', 'mesa-water-tech', 2026, 145000, 25, 'Private demo intake ledger row for Mesa Water Tech.', '2026-11-19T00:00:00.000Z', '2026-12-01T00:00:00.000Z', '2027-03-01T00:00:00.000Z', 1);

-- Initial materialized public aggregates matching src/scoring.ts + src/proof.ts projections.
INSERT OR IGNORE INTO entity_aggregates (
  target_id, ratings_count, weighted_score, bayesian_score, tier_id, tier_label, tier_tone,
  criteria_averages_json, proof_cycle_year, proof_display_range, proof_growth_pct, proof_percentile,
  proof_verified, quadrant_id, visibility_status, updated_at
) VALUES
  (
    'alpine-compute', 7, 4.8, 3.741, 'basecamp-ally', 'Basecamp Ally', 'positive',
    '{"product_innovation":5,"customer_traction":4.714,"founder_grit":4.857,"colorado_impact":4.857,"team_culture":4.571,"market_ambition":4.714,"momentum":4.571}',
    2026, '$1M to $10M', 185, 100, 1, 'community-champions', 'public', '2026-12-07T00:00:00.000Z'
  ),
  (
    'boulder-photonics', 6, 4.717, 3.644, 'basecamp-ally', 'Basecamp Ally', 'positive',
    '{"product_innovation":5,"customer_traction":4.833,"founder_grit":4.333,"colorado_impact":4.667,"team_culture":4.333,"market_ambition":5,"momentum":4.5}',
    2026, '$10M to $100M', 110, 50, 1, 'community-champions', 'public', '2026-12-06T00:00:00.000Z'
  ),
  (
    'canyon-robotics', 5, 3.5, 3.167, 'trail-partner', 'Trail Partner', 'neutral',
    '{"product_innovation":4,"customer_traction":3.2,"founder_grit":3.6,"colorado_impact":4,"team_culture":3,"market_ambition":3,"momentum":3.4}',
    2026, '$200K to $1M', 140, 75, 1, 'high-proof-building-karma', 'public', '2026-12-05T00:00:00.000Z'
  ),
  (
    'clear-creek-bio', 3, NULL, NULL, NULL, NULL, NULL,
    NULL, NULL, NULL, NULL, NULL, 0, 'directory-only', 'collecting', '2026-12-03T00:00:00.000Z'
  ),
  (
    'front-range-grid', 10, NULL, NULL, NULL, NULL, NULL,
    NULL, 2026, '$200K to $1M', 45, 25, 1, 'directory-only', 'gated-caution', '2026-12-05T00:00:00.000Z'
  ),
  (
    'mesa-water-tech', 8, 4.8, 3.8, 'basecamp-ally', 'Basecamp Ally', 'positive',
    '{"product_innovation":5,"customer_traction":4.75,"founder_grit":4.875,"colorado_impact":4.875,"team_culture":4.5,"market_ambition":4.75,"momentum":4.5}',
    2026, '$10K to $200K', 25, 0, 1, 'beloved-emerging', 'public', '2026-12-08T00:00:00.000Z'
  ),
  (
    'pikes-peak-cloud', 2, NULL, NULL, NULL, NULL, NULL,
    NULL, NULL, NULL, NULL, NULL, 0, 'directory-only', 'collecting', '2026-12-02T00:00:00.000Z'
  ),
  (
    'poudre-valley-ai', 20, 4.97, 4.313, 'peak-backer', 'Peak Backer', 'positive',
    '{"product_innovation":5,"customer_traction":5,"founder_grit":5,"colorado_impact":5,"team_culture":4.95,"market_ambition":4.9,"momentum":4.85}',
    NULL, NULL, NULL, NULL, 0, 'beloved-emerging', 'public', '2026-12-11T00:00:00.000Z'
  );
