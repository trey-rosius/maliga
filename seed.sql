-- ============================================================================
-- Attesta Local / Preview Seed Data (Idempotent — safe to re-run)
-- Run locally:   aws amplifygen3 local backend seed
-- Run in cloud:  aws amplifygen3 backend seed --env preview
-- ============================================================================

-- 1. Regional Commodity Benchmarks (Douala & Yaoundé, XAF)
insert into public.commodity_benchmarks (
  region, commodity_key, display_name_en, display_name_fr, min_price_xaf, max_price_xaf
) values
  ('Douala',  'rice_50kg',         '50kg Parboiled Rice Bag',       'Sac de riz étuvé 50 kg',            23000, 28500),
  ('Douala',  'cooking_oil_5l',    '5L Refined Vegetable Oil',      'Bidon d''huile végétale 5 L',        6000,  8200),
  ('Douala',  'milk_tin_400g',     '400g Powdered Milk Tin',        'Boîte de lait en poudre 400 g',      2400,  3400),
  ('Douala',  'sugar_1kg',         '1kg Granulated Sugar',          'Sucre cristallisé 1 kg',              800,  1150),
  ('Douala',  'spaghetti_carton',  'Spaghetti Carton (20x500g)',    'Carton de spaghetti (20x500 g)',     8500, 11500),
  ('Douala',  'beans_50kg',        '50kg Red Beans Sack',           'Sac de haricots rouges 50 kg',      36000, 48000),
  ('Douala',  'soap_carton',       'Hygiene & Laundry Soap Carton', 'Carton de savon de ménage',         10500, 14500),
  ('Douala',  'tomato_paste_tray', 'Tomato Paste Tray (24x400g)',   'Plateau de tomate concentrée',      12000, 16000),
  ('Douala',  'maize_flour_25kg',  '25kg Maize Flour Sack',         'Sac de farine de maïs 25 kg',       11500, 15500),
  ('Douala',  'school_kit_unit',   'Primary School Supply Kit',     'Kit scolaire primaire',              5500,  9500),

  ('Yaoundé', 'rice_50kg',         '50kg Parboiled Rice Bag',       'Sac de riz étuvé 50 kg',            24000, 29500),
  ('Yaoundé', 'cooking_oil_5l',    '5L Refined Vegetable Oil',      'Bidon d''huile végétale 5 L',        6200,  8500),
  ('Yaoundé', 'milk_tin_400g',     '400g Powdered Milk Tin',        'Boîte de lait en poudre 400 g',      2500,  3500),
  ('Yaoundé', 'sugar_1kg',         '1kg Granulated Sugar',          'Sucre cristallisé 1 kg',              850,  1200),
  ('Yaoundé', 'spaghetti_carton',  'Spaghetti Carton (20x500g)',    'Carton de spaghetti (20x500 g)',     9000, 12000),
  ('Yaoundé', 'beans_50kg',        '50kg Red Beans Sack',           'Sac de haricots rouges 50 kg',      35000, 47000),
  ('Yaoundé', 'soap_carton',       'Hygiene & Laundry Soap Carton', 'Carton de savon de ménage',         11000, 15000),
  ('Yaoundé', 'tomato_paste_tray', 'Tomato Paste Tray (24x400g)',   'Plateau de tomate concentrée',      12500, 16500),
  ('Yaoundé', 'maize_flour_25kg',  '25kg Maize Flour Sack',         'Sac de farine de maïs 25 kg',       11000, 15000),
  ('Yaoundé', 'school_kit_unit',   'Primary School Supply Kit',     'Kit scolaire primaire',              5500,  9500)
on conflict (region, commodity_key) do update set
  display_name_en = excluded.display_name_en,
  display_name_fr = excluded.display_name_fr,
  min_price_xaf   = excluded.min_price_xaf,
  max_price_xaf   = excluded.max_price_xaf,
  updated_at      = now();

-- 2. Pilot Grassroots Organizations (Public directory — NO street addresses or phone numbers)
insert into public.organizations (
  id, slug, name, org_type, region_public, vetting_status, beneficiary_count,
  responsiveness_rating, responsiveness_note, responsiveness_rated_at
) values
  (
    '11111111-1111-4111-8111-111111111101',
    'foyer-espoir-bonaberi',
    'Foyer Espoir de Bonabéri',
    'CHILDRENS_HOME',
    'Douala, Littoral',
    'VERIFIED',
    42,
    4.9,
    'Consistently uploads clear rice/oil photos & market receipts within 24 hours of funding.',
    now() - interval '2 days'
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'maison-des-anges-yaounde',
    'Maison des Anges de Yaoundé',
    'CHILDRENS_HOME',
    'Yaoundé, Centre',
    'VERIFIED',
    58,
    4.8,
    'Prompt WhatsApp coordination and crisp Mokolo market receipts.',
    now() - interval '1 day'
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    'cantine-solidaire-new-bell',
    'Cantine Solidaire de New Bell',
    'COMMUNITY_KITCHEN',
    'Douala, Littoral',
    'VERIFIED',
    95,
    4.6,
    'Reliable weekly staple reporting and wholesale supplier invoices.',
    now() - interval '3 days'
  ),
  (
    '11111111-1111-4111-8111-111111111104',
    'centre-lumiere-bafoussam',
    'Centre Lumière de Bafoussam',
    'SCHOOL_PROGRAM',
    'Bafoussam, Ouest',
    'PENDING',
    64,
    null,
    null,
    null
  )
on conflict (id) do update set
  responsiveness_rating = coalesce(public.organizations.responsiveness_rating, excluded.responsiveness_rating),
  responsiveness_note = coalesce(public.organizations.responsiveness_note, excluded.responsiveness_note),
  responsiveness_rated_at = coalesce(public.organizations.responsiveness_rated_at, excluded.responsiveness_rated_at);

-- 3. Private Director Contacts (Admin & matching ORG_STAFF ONLY — never exposed to anon)
insert into public.organization_private_contacts (
  organization_id, director_name_private, director_phone_private, director_email_private, street_address_private
) values
  (
    '11111111-1111-4111-8111-111111111101',
    'Mère Clarisse Ndoumbe',
    '+237 6 77 00 01 01',
    'direction@foyer-espoir-pilot.example',
    'Quartier Sodiko, Lot 14, Bonabéri, Douala (Private)'
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'Jean-Paul Mvondo',
    '+237 6 99 00 02 02',
    'coordination@maison-anges-pilot.example',
    'Quartier Bastos-Nkol-Eton, Rue 18, Yaoundé (Private)'
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    'Amina Kouam',
    '+237 6 55 00 03 03',
    'contact@cantine-newbell-pilot.example',
    'Carrefour Anatole, Bloc B, New Bell, Douala (Private)'
  ),
  (
    '11111111-1111-4111-8111-111111111104',
    'Samuel Fotso',
    '+237 6 70 00 04 04',
    'admin@centre-lumiere-pilot.example',
    'Quartier Djeleng IV, Bafoussam (Private)'
  )
on conflict (organization_id) do nothing;

-- 3b. Direct Non-Custodial Payout Rails (Authenticated Donors for VERIFIED orgs, Staff & Admin ONLY)
insert into public.organization_payout_rails (
  organization_id, momo_provider, momo_number, momo_account_name,
  bank_name, bank_account_holder, bank_account_number, bank_swift_code, payment_instructions
) values
  (
    '11111111-1111-4111-8111-111111111101',
    'MTN_MOMO',
    '+237 6 77 10 42 01',
    'FOYER ESPOIR DE BONABERI',
    'Afriland First Bank',
    'Association Foyer Espoir Bonabéri',
    '10005-00001-04582910001-42',
    'CCEICMCX',
    'Mention "Attesta Pantry" in Mobile Money or bank transfer reference.'
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'ORANGE_MONEY',
    '+237 6 99 20 58 02',
    'MAISON DES ANGES YAOUNDE',
    'UBA Cameroon',
    'Fondation Maison des Anges',
    '10033-05201-11029384712-18',
    'UNAFCMCX',
    'Orange Money preferred for amounts under 250,000 XAF; bank RIB for CSR grants.'
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    'BOTH',
    '+237 6 55 30 95 03',
    'CANTINE SOLIDAIRE NEW BELL',
    'Société Générale Cameroun',
    'Cantine Solidaire New Bell',
    '10003-00100-02004819201-67',
    'SGCMCMCX',
    'MTN MoMo or Orange Money accepted; direct wholesale payment at Marché Mboppi also welcome.'
  )
on conflict (organization_id) do nothing;

-- 4. Sample Need Requests across Pilot Organizations
insert into public.need_requests (
  id, organization_id, title_en, title_fr, category, expected_items,
  target_amount_xaf, target_amount_usd, estimated_meals, status
) values
  (
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'Monthly Rice & Cooking Oil Pantry Restock',
    'Réapprovisionnement mensuel en riz et huile végétale',
    'FOOD_SUPPLIES',
    '[{"item":"rice_50kg","qty":4},{"item":"cooking_oil_5l","qty":4},{"item":"spaghetti_carton","qty":2}]'::jsonb,
    148000,
    246.67,
    1200,
    'VERIFIED'
  ),
  (
    '22222222-2222-4222-8222-222222222202',
    '11111111-1111-4111-8111-111111111102',
    'Powdered Milk & Breakfast Essentials',
    'Lait en poudre et essentiels du petit-déjeuner',
    'NUTRITION',
    '[{"item":"milk_tin_400g","qty":24},{"item":"sugar_1kg","qty":20},{"item":"rice_50kg","qty":1}]'::jsonb,
    118000,
    196.67,
    960,
    'VERIFIED'
  ),
  (
    '22222222-2222-4222-8222-222222222203',
    '11111111-1111-4111-8111-111111111103',
    'Community Kitchen Weekly Staple & Hygiene Delivery',
    'Livraison hebdomadaire de denrées et savon (Cantine)',
    'FOOD_SUPPLIES',
    '[{"item":"rice_50kg","qty":3},{"item":"beans_50kg","qty":1},{"item":"cooking_oil_5l","qty":4},{"item":"soap_carton","qty":2}]'::jsonb,
    175000,
    291.67,
    1450,
    'FUNDED'
  ),
  (
    '22222222-2222-4222-8222-222222222204',
    '11111111-1111-4111-8111-111111111102',
    'Red Beans, Maize Flour & Tomato Paste Restock',
    'Réserve de haricots rouges, farine de maïs et tomate',
    'FOOD_SUPPLIES',
    '[{"item":"beans_50kg","qty":2},{"item":"maize_flour_25kg","qty":3},{"item":"tomato_paste_tray","qty":2}]'::jsonb,
    164000,
    273.33,
    1350,
    'OPEN'
  ),
  (
    '22222222-2222-4222-8222-222222222205',
    '11111111-1111-4111-8111-111111111101',
    'Primary School Supply Kits (Term 2)',
    'Kits de fournitures scolaires primaires (Trimestre 2)',
    'EDUCATION',
    '[{"item":"school_kit_unit","qty":16}]'::jsonb,
    112000,
    186.67,
    0,
    'OPEN'
  )
on conflict (id) do nothing;

-- 5. Sample Non-Custodial Funding Pledges (External rails only — Attesta holds $0)
insert into public.funding_pledges (
  id, need_request_id, donor_user_id, donor_org_name, donor_type,
  amount_xaf, amount_usd, payment_rail, external_ref_id, is_public_donor,
  attestation_code, visibility_mode, public_alias
) values
  (
    '33333333-3333-4333-8333-333333333301',
    '22222222-2222-4222-8222-222222222201',
    null,
    'Private Individual Supporter (London)',
    'INDIVIDUAL',
    148000,
    246.67,
    'MOBILE_MONEY',
    'OM-CM-2026-884192',
    false,
    'ATT-DOUA-2026',
    'ANONYMOUS',
    null
  ),
  (
    '33333333-3333-4333-8333-333333333302',
    '22222222-2222-4222-8222-222222222202',
    null,
    'Littoral Solar CSR Fund',
    'CSR',
    118000,
    196.67,
    'BANK_TRANSFER',
    'AFRILAND-VIR-2026-44109',
    true,
    'ATT-YAO1-2026',
    'PUBLIC',
    null
  ),
  (
    '33333333-3333-4333-8333-333333333303',
    '22222222-2222-4222-8222-222222222203',
    null,
    'Private Community Contributors',
    'DIASPORA_GROUP',
    175000,
    291.67,
    'DIRECT_SUPPLIER',
    'SUPP-MCH-2026-99021',
    false,
    'ATT-CLB1-2026',
    'ALIAS',
    'Douala Running Crew'
  )
on conflict (id) do update set
  attestation_code = excluded.attestation_code,
  visibility_mode = excluded.visibility_mode,
  public_alias = excluded.public_alias,
  is_public_donor = excluded.is_public_donor;

-- 6. Sample Verified Demo Delivery Proofs (flagged is_demo = true to separate from live pilot runs)
insert into public.delivery_proofs (
  id, need_request_id, organization_id, submitted_by,
  raw_supply_s3_key, raw_receipt_s3_key,
  sanitized_supply_s3_key, sanitized_receipt_s3_key,
  supply_sha256, receipt_sha256,
  audit_status, safeguarding_status, exif_stripped,
  duplicate_max_similarity, extracted_receipt, visual_match_score,
  price_variance_flags, ai_reasoning_en, ai_reasoning_fr,
  certificate_hash, is_demo, verified_at
) values
  (
    '44444444-4444-4444-8444-444444444401',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'seed-pilot-staff',
    'private/raw/seed-4444444401/supply.jpg',
    'private/raw/seed-4444444401/receipt.jpg',
    'public/sanitized/seed-4444444401/supply.webp',
    'public/sanitized/seed-4444444401/receipt.webp',
    'a3f1e9c2b84d7012a9e3f45c6d7e8f90123456789abcdef0123456789abc0001',
    'b4e2d8f1c95e6123b8f4e56d7e8f9a0123456789abcdef0123456789abcd0002',
    'VERIFIED',
    'CLEAN',
    true,
    0.1842,
    '{
      "vendor_name": "Établissements Mbarga & Fils — Marché Mboppi",
      "receipt_date": "2026-11-28",
      "currency": "XAF",
      "is_handwritten": true,
      "legibility_score": 0.91,
      "grand_total_xaf": 146500,
      "line_items": [
        {"raw_text": "4 sacs riz 50kg", "matched_commodity_key": "rice_50kg", "quantity": 4, "unit_price_xaf": 25500, "total_xaf": 102000},
        {"raw_text": "4 bidons huile 5L", "matched_commodity_key": "cooking_oil_5l", "quantity": 4, "unit_price_xaf": 6800, "total_xaf": 27200},
        {"raw_text": "2 cartons spaghetti", "matched_commodity_key": "spaghetti_carton", "quantity": 2, "unit_price_xaf": 8650, "total_xaf": 17300}
      ]
    }'::jsonb,
    0.94,
    '[]'::jsonb,
    'Photographed pantry delivery clearly shows 4x 50kg rice bags, 4x 5L cooking oil jerrycans, and 2 spaghetti cartons matching the Marché Mboppi handwritten receipt. All unit prices fall within Douala benchmarks and no faces or GPS metadata are present.',
    'La photo de livraison montre clairement 4 sacs de riz de 50 kg, 4 bidons d''huile de 5 L et 2 cartons de spaghetti correspondant au reçu manuscrit du marché Mboppi. Tous les prix unitaires respectent les repères de Douala et aucun visage ni donnée GPS n''est présent.',
    '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a01',
    true,
    now() - interval '3 days'
  ),
  (
    '44444444-4444-4444-8444-444444444402',
    '22222222-2222-4222-8222-222222222202',
    '11111111-1111-4111-8111-111111111102',
    'seed-pilot-staff',
    'private/raw/seed-4444444402/supply.jpg',
    'private/raw/seed-4444444402/receipt.jpg',
    'public/sanitized/seed-4444444402/supply.webp',
    'public/sanitized/seed-4444444402/receipt.webp',
    'c5d3f7a2e06f7234c9a5f67e8f9a0b123456789abcdef0123456789abcde0003',
    'd6e4a8b3f17a8345d0b6a78f9a0b1c23456789abcdef0123456789abcdef0004',
    'VERIFIED',
    'REDACTED_FACES',
    true,
    0.2105,
    '{
      "vendor_name": "Alimentation Centrale Mokolo",
      "receipt_date": "2026-12-02",
      "currency": "XAF",
      "is_handwritten": false,
      "legibility_score": 0.96,
      "grand_total_xaf": 116800,
      "line_items": [
        {"raw_text": "24 boites lait 400g", "matched_commodity_key": "milk_tin_400g", "quantity": 24, "unit_price_xaf": 2950, "total_xaf": 70800},
        {"raw_text": "20kg sucre", "matched_commodity_key": "sugar_1kg", "quantity": 20, "unit_price_xaf": 975, "total_xaf": 19500},
        {"raw_text": "1 sac riz 50kg", "matched_commodity_key": "rice_50kg", "quantity": 1, "unit_price_xaf": 26500, "total_xaf": 26500}
      ]
    }'::jsonb,
    0.92,
    '[]'::jsonb,
    'Delivered powdered milk tins, sugar packs, and rice bag match the printed Mokolo receipt within Yaoundé market ranges. One adult staff face detected in background was automatically blurred server-side and vendor phone number was redacted.',
    'Les boîtes de lait en poudre, paquets de sucre et sac de riz livrés correspondent au reçu imprimé de Mokolo dans les fourchettes de Yaoundé. Un visage d''adulte détecté à l''arrière-plan a été flouté automatiquement côté serveur et le numéro du vendeur a été masqué.',
    '4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf02',
    true,
    now() - interval '1 day'
  )
on conflict (id) do update set
  sanitized_supply_s3_key = excluded.sanitized_supply_s3_key,
  sanitized_receipt_s3_key = excluded.sanitized_receipt_s3_key,
  supply_sha256 = excluded.supply_sha256,
  receipt_sha256 = excluded.receipt_sha256,
  certificate_hash = excluded.certificate_hash;
