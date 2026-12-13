-- Product descriptions for imported products (ids 111-174), written by the owner.
-- 50 products: texts used exactly as written (only quotes escaped). Matched by catalogue key -> product id.
-- Not in this file (no text yet, they stay without description): 111, 112, 113, 114, 127, 146, 147, 148, 149, 150, 151, 152, 153, 154.
--
-- * One transaction. Updates ONLY products.description. No price, stock, image or active flag is touched.
-- * Every id is checked against its exact current name; any mismatch stops the script and changes nothing.
-- * Only EMPTY descriptions are filled: a description written by hand in Admin is never overwritten
--   (on 2026-12-13 this applies to #166, which already has a description and is skipped).
-- Rollback: rollback/20261213000800_set_product_descriptions_rollback.sql

begin;

create temp table _descriptions (
  id bigint primary key,
  expected_name text not null,
  description text not null
) on commit drop;

insert into _descriptions (id, expected_name, description) values
  (115, 'Pyramids Nutrition Creatine Monohydrate 100%',
   'Pyramids Nutrition Creatine Monohydrate is a micronised creatine powder with a 3 g scoop, sold in a 150 g tub. The pack text lists about 100 servings while the listing says 50.'),
  (116, 'SAN Nutrition Performance Creatine 300 g / 60 servings',
   'SAN Nutrition Performance Creatine is built on CreaSolv creatine monohydrate, 5 g per serving. The 300 g tub holds 60 servings and comes as one pack.'),
  (117, 'Muscle Show Creatine Monohydrate 300 g / 60 servings',
   'Muscle Show Creatine Monohydrate is a 300 g tub holding 60 servings of plain creatine monohydrate. Sold as one unflavoured pack, with no other sizes listed.'),
  (118, 'EVOLVE, Creatine + All You Need, 252g, 40 Servings',
   'EVOLVE Creatine + All You Need is a creatine product in a 252 g tub, 40 servings to the pack. The name covers the brand''s all-in-one creatine mix.'),
  (119, 'EVOLVE, Crea-GOAT, Creatine Gummies, 540g, 30 Servings',
   'EVOLVE Crea-GOAT takes creatine out of the powder tub and into gummies, 540 g with 30 servings. Two flavours, cola and green apple, chewed rather than mixed into a drink.'),
  (120, 'William Bonac, Crea Legend, 500g, 100 Servings',
   'William Bonac Crea Legend is creatine monohydrate in a 500 g tub with 100 servings. It is the brand''s plain creatine, sold as one pack.'),
  (121, 'Muscle Seeds Creatine Monohydrate 100 serv 500g',
   'Muscle Seeds Creatine Monohydrate is a 500 g tub of plain creatine monohydrate with 100 servings inside. One size only, and it is an unflavoured powder you mix yourself.'),
  (122, 'Skeleton Nutrition, Creatine Monohydrate, 300g, 100 Serving',
   'Skeleton Nutrition Creatine Monohydrate gives 100 servings from a 300 g tub, which makes each serving a small scoop. Plain unflavoured powder, sold as a single pack.'),
  (123, 'BigMan, Creatine Monohydrate, 500g, 166 Servings',
   'BigMan Creatine Monohydrate is an unflavoured creatine powder in a 500 g tub with 166 servings in the pack. It is sold as one tub, one size.'),
  (124, 'BigMan, Creatine Monohydrate, 90g, 30 Servings',
   'BigMan Creatine Monohydrate in the small 90 g tub, 30 servings to the pack. Same plain unflavoured powder as the bigger 500 g tub, just a smaller size.'),
  (125, 'Nutriversum, Creatine Monohydrate, 500g, 147 Servings',
   'Nutriversum Creatine Monohydrate is a 500 g tub of plain creatine monohydrate with 147 servings inside. Unflavoured powder, sold as one tub, with no other sizes listed.'),
  (126, 'Superior 14, 100% Creatine Monohydrate, 300g, 60 servings',
   'Superior 14 100% Creatine Monohydrate is an unflavoured creatine powder, 300 g with 60 servings to the tub. Plain monohydrate, sold as a single pack with no other sizes listed.'),
  (128, 'MuscleTech Mass Tech Extreme 2000, 2.72 kg / 5 servings',
   'MuscleTech Mass Tech Extreme 2000 is a mass gainer in a 2.72 kg tub that holds 5 servings. The 5.4 kg tub doubles that to 10 servings.'),
  (129, 'MuscleTech Mass Tech Extreme 2000, 5.4 kg / 10 servings',
   'MuscleTech Mass Tech Extreme 2000 comes in a 5.4 kg tub with 10 servings to the pack. It is the same gainer as the 2.72 kg tub, which holds 5.'),
  (130, 'BigMan Furiux Mass 3 kg',
   'BigMan Furiux Mass is a mass gainer in a 3 kg tub, with 529 kcal per serving. Servings per tub and flavours are not stated on the listing.'),
  (131, 'Dragon Pharma Xtreme Mass Gainer 3 kg',
   'Dragon Pharma Xtreme Mass Gainer comes in a 3 kg tub, sold as one pack. Servings per pack and flavours are not stated on the listing.'),
  (132, 'Dragon Griffin Mass Gainer 2.72 kg / 19 servings',
   'Dragon Griffin Mass Gainer is a 2.72 kg tub with 19 servings, each one 530 kcal with 40 g protein, 87 g carbs and 2 g fat. Four flavours: banana strawberry, chocolate milk, strawberry and vanilla.'),
  (133, 'Dragon Griffin Mass Gainer 6 kg',
   'Dragon Griffin Mass Gainer comes in a 6 kg tub. It is the same gainer as the 2.72 kg pack, which lists 19 servings and four flavours.'),
  (134, 'Unlimited Pharma Mass Gainer 4 kg / 28 servings',
   'Unlimited Pharma Mass Gainer is a 4 kg tub with 28 servings. Each serving lists 530 kcal and 40 g of protein, in strawberry, chocolate or mango.'),
  (135, 'Azgard Nutrition Hulk Mass Extreme 4.54 kg / 30 servings',
   'Azgard Nutrition Hulk Mass Extreme is a mass gainer in a 4.54 kg tub with 30 servings. Sold as one pack, and flavours are not stated on the listing.'),
  (136, 'Red Rex Big Mass 5.4 kg / 16 servings',
   'Red Rex Big Mass is a mass gainer in a 5.4 kg tub with 16 servings to the pack. Sold as one size only, and flavours are not stated on the listing.'),
  (137, 'UPI Pharma Mass Gainer 5 kg / 30 servings',
   'UPI Pharma Mass Gainer is a 5 kg tub with 30 servings. Each serving lists 660 kcal, 60 g of protein, 85 g of carbs and 5 g of BCAAs.'),
  (138, 'Yava Labs Multivitamin, 60 capsules / 30 servings',
   'Yava Labs Multivitamin is a daily multivitamin in capsule form. One bottle holds 60 capsules, 30 servings to the pack.'),
  (139, 'MuscleTech Platinum Multivitamin, 90 tablets / 30 servings',
   'MuscleTech Platinum Multivitamin is a multivitamin in tablet form. One bottle holds 90 tablets, three to a serving, which covers 30 servings.'),
  (140, 'Organic Nation Vitamin Nation, 30 tablets / 30 servings',
   'Organic Nation Vitamin Nation is a multivitamin in tablets. The pack holds 30 tablets, one for each of the 30 servings.'),
  (141, 'Marvelous Nutrition Vitamin Complex, 60 capsules',
   'Marvelous Nutrition Vitamin Complex is a multivitamin in capsules. The pack holds 60 capsules, sold as one bottle, with the serving count not stated on the listing.'),
  (142, 'Muscle Seeds Alpha Man Multivitamin, 60 tablets',
   'Muscle Seeds Alpha Man is a multivitamin for men, sold as a single pack. The pack holds 60 tablets, with the serving count not stated on the listing.'),
  (143, 'Skeleton Nutrition Zinc Gluconate, 30 tablets / 30 servings',
   'Skeleton Nutrition Zinc Gluconate is a zinc supplement in tablets. The pack holds 30 tablets, covering 30 servings, so one tablet a serving.'),
  (144, 'Nutrex Research EAA + Hydration, 390 g / 30 servings',
   'Nutrex Research EAA + Hydration is an amino acid powder with electrolytes, 390 g for 30 servings. Sold as one tub, mixed into water.'),
  (145, 'Muscle Seeds Amino-Seed, 300 tablets / 50 servings',
   'Muscle Seeds Amino-Seed is an amino acid product in tablet form. One pack holds 300 tablets, which covers 50 servings.'),
  (155, 'FA Nutrition Gold Whey Protein Isolate 2 kg / 66 servings',
   'FA Nutrition Gold Whey Protein Isolate is a 2 kg tub with 66 servings. Each serving lists 25 g of whey isolate, with 0 g sugar and 0 g fat.'),
  (156, 'Ultimate Professional Whey 1 kg',
   'Ultimate Professional Whey is a whey protein powder in a 1 kg tub. The listing does not state the serving count or the flavours, so check the label before ordering.'),
  (157, 'Skeleton Nutrition Whey Protein (strawberry)',
   'Skeleton Nutrition Whey Protein is a strawberry whey powder sold as a single tub. The listing does not state the pack weight, serving count or other flavours.'),
  (158, 'Dragon Gold 100% Isolate',
   'Dragon Gold 100% Isolate is a whey protein isolate from Dragon Pharma, sold as a single tub. The listing does not state the pack weight, servings or flavour.'),
  (159, 'Dragon Hydra Whey Protein Blend 1 kg',
   'Dragon Hydra Whey is a whey protein blend in a 1 kg tub, flavoured toffee. It is a blend rather than a pure isolate, in toffee flavour and one size.'),
  (160, 'Pure Ganic Protein Juice',
   'Pure Ganic Protein Juice is a protein drink mix sold as a single pack. It comes in five fruit flavours: pineapple, blue raspberry, mango colada, peach orange and strawberry watermelon.'),
  (161, 'William Bonac Core Hydrolysate',
   'William Bonac Core Hydrolysate is a hydrolysed protein powder in a 1.8 kg tub, with 60 servings to the pack. It comes in chocolate, strawberry and vanilla.'),
  (162, 'Red Rex Beef Protein Isolate',
   'Red Rex Beef Protein Isolate is a beef-based protein powder, 60 servings in a 1.8 kg tub. Available in vanilla, chocolate and chocolate peanut butter.'),
  (163, 'Farah Secrets Iso Secret Whey',
   'Farah Secrets Iso Secret Whey is a whey protein isolate, 77 servings from the 2.3 kg tub. Four flavours: chocolate, cookies and cream, strawberry and vanilla.'),
  (164, 'Red Rex All-in Isolate',
   'Red Rex All-in Isolate is a whey protein isolate sold in a 1 kg tub with 30 servings. The flavours are chocolate, cookies and cream, strawberry and vanilla.'),
  (165, 'Muscle Add Whey Add',
   'Muscle Add Whey Add is a whey protein powder in a 2.1 kg tub, 60 servings to the pack. Flavours: chocolate ice cream, strawberry milkshake and vanilla ice cream.'),
  (166, 'MuscleTech NitroTech Whey',
   'MuscleTech NitroTech Whey is a whey protein powder in a 1.81 kg tub. Five flavours: vanilla cream, strawberry, milk chocolate, cookies and cream and cappuccino.'),
  (167, 'Nutrex 100% Whey 900g',
   'Nutrex 100% Whey is a whey protein powder in a 900 g tub with 26 servings. It comes in chocolate, cookies and cream and vanilla.'),
  (168, 'Nutrex IsoFit 1 kg',
   'Nutrex IsoFit is a whey protein isolate in a 1 kg tub with 30 servings. Five flavours: banana foster, cookies and cream, strawberries and cream, chocolate shake and vanilla bean ice cream.'),
  (169, 'Nutrex IsoFit 2.3 kg',
   'Nutrex IsoFit comes in a 2.3 kg tub, giving 70 servings. The same five flavours as the smaller pack: bananas foster, cookies and cream, chocolate shake, vanilla bean ice cream and strawberries and cream.'),
  (170, 'Yava Labs Elite Whey',
   'Yava Labs Elite Whey is a 2 kg whey protein powder with 66 servings. The flavours are strawberry ice cream, cookies with cream, chocolate caramel toffee and vanilla ice cream.'),
  (171, 'ZooMad Labs Moonstruck Whey',
   'ZooMad Labs Moonstruck Whey is a whey protein powder in a 1 kg tub, 33 servings to the pack. Three flavours: choco latte, cookies and dream, and vanilla cake.'),
  (172, 'Azgard Whey',
   'Azgard Whey is a whey protein powder from Azgard Nutrition, sold as a single tub. The listing does not state the pack weight, serving count or flavour.'),
  (173, 'Azgard 100% Whey Isolate',
   'Azgard 100% Whey Isolate is a 2.27 kg whey isolate with 70 servings. The flavours here are less usual: raspberry yogurt, banana, chocolate peanut butter and strawberry yogurt.'),
  (174, 'Muscle Seeds Whey Protein',
   'Muscle Seeds Whey Protein is a whey protein powder in a 1 kg tub. The listing does not state the serving count or the flavour.');

do $$
declare
  v_listed integer;
  v_problems text;
  v_kept text;
  v_updated integer;
begin
  select count(*) into v_listed from _descriptions;
  if v_listed <> 50 then
    raise exception 'Expected 50 descriptions, found %. Nothing was changed.', v_listed;
  end if;

  -- Every id must exist, be one of the imported products, and carry exactly the expected name.
  select string_agg(format('#%s expected "%s", found %s', d.id, d.expected_name,
           coalesce('"' || p.name || '"', 'no product')), E'\n' order by d.id)
  into v_problems
  from _descriptions d
  left join public.products p on p.id = d.id
  where p.id is null or d.id not between 111 and 174 or p.name <> d.expected_name;
  if v_problems is not null then
    raise exception E'Id/name check failed, nothing was changed:\n%', v_problems;
  end if;

  -- Report descriptions that already exist: they are kept as they are.
  select string_agg('#' || d.id, ', ' order by d.id) into v_kept
  from _descriptions d join public.products p on p.id = d.id
  where coalesce(trim(p.description), '') <> '';
  if v_kept is not null then
    raise notice 'Already have a description, left unchanged: %', v_kept;
  end if;

  update public.products p
  set description = d.description
  from _descriptions d
  where p.id = d.id
    and coalesce(trim(p.description), '') = '';
  get diagnostics v_updated = row_count;
  raise notice 'Set % descriptions.', v_updated;
end
$$;

-- Verification 1: the listed products and whether they now carry this file's text
-- (expected: matches = true for all except any that already had a description, e.g. #166).
select p.id, p.name, (p.description = d.description) as matches, p.active
from _descriptions d join public.products p on p.id = d.id
order by p.id;

-- Verification 2: how many of the 64 imported products now have a description (expected 50 on the first run:
-- 49 from this file + #166 already filled).
select count(*) filter (where coalesce(trim(description), '') <> '') as with_description,
       count(*) filter (where coalesce(trim(description), '') = '') as without_description
from public.products
where id between 111 and 174;

-- Verification 3: which of the 64 still have no description (expected: 111, 112, 113, 114, 127, 146, 147, 148, 149, 150, 151, 152, 153, 154).
select id, name
from public.products
where id between 111 and 174 and coalesce(trim(description), '') = ''
order by id;

-- Verification 4: nothing else changed (expected: imported_active unchanged, all variants stock 5).
select (select count(*) from public.products where id between 111 and 174 and active) as imported_active,
       (select count(*) from public.product_variants where product_id between 111 and 174 and stock = 5) as variants_stock_5;

commit;
