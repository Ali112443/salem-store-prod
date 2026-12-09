-- ============================================================================
-- DR. Salem Store — Egyptian Shipping Areas Optional Bootstrap (Idempotent)
-- ============================================================================
-- Optional bootstrap script (NOT part of the mandatory white-label baseline).
-- Run in the Supabase SQL Editor AFTER:
--   1. supabase/baseline/00_baseline.sql
--   2. supabase/baseline/01_supplements.sql
--
-- Inserts all 27 Egyptian governorates into public.spider_store_shipping_areas,
-- with Gharbia split into TWO entries (Tanta and El Mahalla El Kubra) = 28 rows.
--
-- IMPORTANT — OWNER ACTION REQUIRED BEFORE CHECKOUT OPENS:
--   Every row is inserted with delivery_fee = 0.00 and active = false so zero
--   invented shipping fees go live automatically.
--   The store owner MUST sign into /admin/settings ("Delivery Areas & Fees") to
--   set the real delivery_fee for each served area and toggle active = true
--   (or edit the VALUES below before running this file).
--   Note: activating an area while leaving delivery_fee = 0.00 charges FREE
--   delivery (0.00); spider_store_settings.shipping_fee is only used when an
--   active area's delivery_fee is NULL.
--
-- Language note:
--   Display names below are in English to match the English checkout UI
--   (<html lang="en">), with canonical Arabic names listed alongside each row
--   (and mapped automatically in the Arabic WhatsApp order message).
--
-- Idempotency:
--   Uses ON CONFLICT (code) DO NOTHING so re-running this script never
--   overwrites delivery fees, names, or active states configured later.
-- ============================================================================

begin;

insert into public.spider_store_shipping_areas (code, name, delivery_fee, active)
values
  ('cairo',              'Cairo',                         0.00, false), -- القاهرة
  ('giza',               'Giza',                          0.00, false), -- الجيزة
  ('alexandria',         'Alexandria',                    0.00, false), -- الإسكندرية
  ('qalyubia',           'Qalyubia',                      0.00, false), -- القليوبية
  ('port-said',          'Port Said',                     0.00, false), -- بورسعيد
  ('suez',               'Suez',                          0.00, false), -- السويس
  ('ismailia',           'Ismailia',                      0.00, false), -- الإسماعيلية
  ('dakahlia',           'Dakahlia',                      0.00, false), -- الدقهلية
  ('sharqia',            'Sharqia',                       0.00, false), -- الشرقية
  ('gharbia-tanta',      'Gharbia - Tanta',               0.00, false), -- الغربية - طنطا
  ('gharbia-el-mahalla', 'Gharbia - El Mahalla El Kubra', 0.00, false), -- الغربية - المحلة الكبرى
  ('monufia',            'Monufia',                       0.00, false), -- المنوفية
  ('kafr-el-sheikh',     'Kafr El Sheikh',                0.00, false), -- كفر الشيخ
  ('beheira',            'Beheira',                       0.00, false), -- البحيرة
  ('damietta',           'Damietta',                      0.00, false), -- دمياط
  ('fayoum',             'Fayoum',                        0.00, false), -- الفيوم
  ('beni-suef',          'Beni Suef',                     0.00, false), -- بني سويف
  ('minya',              'Minya',                         0.00, false), -- المنيا
  ('assiut',             'Assiut',                        0.00, false), -- أسيوط
  ('sohag',              'Sohag',                         0.00, false), -- سوهاج
  ('qena',               'Qena',                          0.00, false), -- قنا
  ('luxor',              'Luxor',                         0.00, false), -- الأقصر
  ('aswan',              'Aswan',                         0.00, false), -- أسوان
  ('red-sea',            'Red Sea',                       0.00, false), -- البحر الأحمر
  ('new-valley',         'New Valley',                    0.00, false), -- الوادي الجديد
  ('matrouh',            'Matrouh',                       0.00, false), -- مطروح
  ('north-sinai',        'North Sinai',                   0.00, false), -- شمال سيناء
  ('south-sinai',        'South Sinai',                   0.00, false)  -- جنوب سيناء
on conflict (code) do nothing;

commit;
