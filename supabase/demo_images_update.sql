-- ============================================================================
-- Spider Store — Demo Product Images Update Script (MANUAL APPLY ONLY)
-- Generated on branch: performance-tuning
--
-- خطوات التطبيق (Arabic Steps):
-- 1. ارفع صور WebP الجديدة من مجلد demo-assets/images/ إلى bucket باسم
--    `product-images` في لوحة Supabase Storage (أو من لوحة Admin -> Products).
-- 2. استبدل `REPLACE_WITH_PROJECT_REF` أدناه بـ Project Ref الخاص بمشروعك
--    (مثال لـ staging: impwuikkkzjagpqmnuhp).
-- 3. شغّل هذا الملف في Supabase SQL Editor لتحديث روابط صور المنتجات العشرة.
-- 4. راجع قائمة الصور القديمة المعلّقة في أسفل الملف واحذف ما تريد يدوياً من
--    Supabase Dashboard -> Storage -> product-images.
-- ============================================================================

begin;

-- Replace REPLACE_WITH_PROJECT_REF with your Supabase project ref before running:
update public.products
set image = 'https://REPLACE_WITH_PROJECT_REF.supabase.co/storage/v1/object/public/product-images/boxy-pique-polo-shirt.webp'
where id = 39 and name = 'Boxy Pique Polo Shirt';

update public.products
set image = 'https://REPLACE_WITH_PROJECT_REF.supabase.co/storage/v1/object/public/product-images/seamless-raglan-training-tee.webp'
where id = 40 and name = 'Seamless Raglan Training Tee';

update public.products
set image = 'https://REPLACE_WITH_PROJECT_REF.supabase.co/storage/v1/object/public/product-images/thermal-waffle-henley.webp'
where id = 41 and name = 'Thermal Waffle Henley Long-Sleeve';

update public.products
set image = 'https://REPLACE_WITH_PROJECT_REF.supabase.co/storage/v1/object/public/product-images/heavyweight-full-zip-hoodie.webp'
where id = 42 and name = 'Heavyweight Full-Zip Hoodie';

update public.products
set image = 'https://REPLACE_WITH_PROJECT_REF.supabase.co/storage/v1/object/public/product-images/mock-neck-studio-crewneck.webp'
where id = 43 and name = 'Mock-Neck Studio Crewneck';

update public.products
set image = 'https://REPLACE_WITH_PROJECT_REF.supabase.co/storage/v1/object/public/product-images/dual-layer-running-shorts.webp'
where id = 44 and name = 'Dual-Layer 5-Inch Running Shorts';

update public.products
set image = 'https://REPLACE_WITH_PROJECT_REF.supabase.co/storage/v1/object/public/product-images/utility-ripstop-cargo-pants.webp'
where id = 45 and name = 'Utility Ripstop Cargo Pants';

update public.products
set image = 'https://REPLACE_WITH_PROJECT_REF.supabase.co/storage/v1/object/public/product-images/wide-leg-tailored-track-pants.webp'
where id = 46 and name = 'Wide-Leg Tailored Track Pants';

update public.products
set image = 'https://REPLACE_WITH_PROJECT_REF.supabase.co/storage/v1/object/public/product-images/insulated-quilted-gilet.webp'
where id = 47 and name = 'Insulated Quilted Training Gilet';

update public.products
set image = 'https://REPLACE_WITH_PROJECT_REF.supabase.co/storage/v1/object/public/product-images/structured-6-panel-cap.webp'
where id = 48 and name = 'Structured 6-Panel Performance Cap';

commit;

-- ============================================================================
-- CANDIDATE TEST PRODUCTS WITH EXISTING STORAGE IMAGES (NOT MODIFIED AUTOMATICALLY)
-- Because product names were left as [PUT PRODUCT NAMES HERE], these two products
-- were NOT guessed or modified. Review them and uncomment ONLY if you want to
-- deactivate them or replace their images:
--
--   Product id=1  | name='iiiiiii'          | image=.../c9453e4f-248f-46a5-836d-9b86e97df4c2.jpg (267.8 KB, JPEG)
--   Product id=38 | name='iron basic shirt' | image=.../456f4510-2f1f-4bf7-a8ba-fecc233e2659.jpg (60.2 KB, JPEG)
--
-- Example to deactivate or reset image (uncomment only after confirming):
--   update public.products set active = false where id in (1, 38);
--   -- or replace image with '/images/product-placeholder.svg'
--
-- ============================================================================
-- OLD STORAGE OBJECTS TO DELETE MANUALLY (Supabase Dashboard -> Storage -> product-images)
-- Do NOT delete until no active product references them:
--
--   1. product-images/c9453e4f-248f-46a5-836d-9b86e97df4c2.jpg  (274,190 bytes / 267.8 KB, uploaded 2026-11-30)
--   2. product-images/456f4510-2f1f-4bf7-a8ba-fecc233e2659.jpg  (61,674 bytes / 60.2 KB, uploaded 2026-12-01)
-- ============================================================================
