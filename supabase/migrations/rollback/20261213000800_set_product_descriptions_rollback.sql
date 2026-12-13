-- Rollback for 20261213000800_set_product_descriptions.sql
-- Clears a description ONLY where it still equals exactly the text that file set.
-- Descriptions edited afterwards in Admin, and #166's own description, are left alone.
-- Does not deactivate anything: if some of these products were activated, deactivate them first
-- (rollback of 20261213000600), because a live product with an empty description shows an empty text.

begin;

create temp table _descriptions (id bigint primary key, description text not null) on commit drop;
insert into _descriptions (id, description) values
  (115, 'Pyramids Nutrition Creatine Monohydrate is a micronised creatine powder with a 3 g scoop, sold in a 150 g tub. The pack text lists about 100 servings while the listing says 50.'),
  (116, 'SAN Nutrition Performance Creatine is built on CreaSolv creatine monohydrate, 5 g per serving. The 300 g tub holds 60 servings and comes as one pack.'),
  (117, 'Muscle Show Creatine Monohydrate is a 300 g tub holding 60 servings of plain creatine monohydrate. Sold as one unflavoured pack, with no other sizes listed.'),
  (118, 'EVOLVE Creatine + All You Need is a creatine product in a 252 g tub, 40 servings to the pack. The name covers the brand''s all-in-one creatine mix.'),
  (119, 'EVOLVE Crea-GOAT takes creatine out of the powder tub and into gummies, 540 g with 30 servings. Two flavours, cola and green apple, chewed rather than mixed into a drink.'),
  (120, 'William Bonac Crea Legend is creatine monohydrate in a 500 g tub with 100 servings. It is the brand''s plain creatine, sold as one pack.'),
  (121, 'Muscle Seeds Creatine Monohydrate is a 500 g tub of plain creatine monohydrate with 100 servings inside. One size only, and it is an unflavoured powder you mix yourself.'),
  (122, 'Skeleton Nutrition Creatine Monohydrate gives 100 servings from a 300 g tub, which makes each serving a small scoop. Plain unflavoured powder, sold as a single pack.'),
  (123, 'BigMan Creatine Monohydrate is an unflavoured creatine powder in a 500 g tub with 166 servings in the pack. It is sold as one tub, one size.'),
  (124, 'BigMan Creatine Monohydrate in the small 90 g tub, 30 servings to the pack. Same plain unflavoured powder as the bigger 500 g tub, just a smaller size.'),
  (125, 'Nutriversum Creatine Monohydrate is a 500 g tub of plain creatine monohydrate with 147 servings inside. Unflavoured powder, sold as one tub, with no other sizes listed.'),
  (126, 'Superior 14 100% Creatine Monohydrate is an unflavoured creatine powder, 300 g with 60 servings to the tub. Plain monohydrate, sold as a single pack with no other sizes listed.'),
  (128, 'MuscleTech Mass Tech Extreme 2000 is a mass gainer in a 2.72 kg tub that holds 5 servings. The 5.4 kg tub doubles that to 10 servings.'),
  (129, 'MuscleTech Mass Tech Extreme 2000 comes in a 5.4 kg tub with 10 servings to the pack. It is the same gainer as the 2.72 kg tub, which holds 5.'),
  (130, 'BigMan Furiux Mass is a mass gainer in a 3 kg tub, with 529 kcal per serving. Servings per tub and flavours are not stated on the listing.'),
  (131, 'Dragon Pharma Xtreme Mass Gainer comes in a 3 kg tub, sold as one pack. Servings per pack and flavours are not stated on the listing.'),
  (132, 'Dragon Griffin Mass Gainer is a 2.72 kg tub with 19 servings, each one 530 kcal with 40 g protein, 87 g carbs and 2 g fat. Four flavours: banana strawberry, chocolate milk, strawberry and vanilla.'),
  (133, 'Dragon Griffin Mass Gainer comes in a 6 kg tub. It is the same gainer as the 2.72 kg pack, which lists 19 servings and four flavours.'),
  (134, 'Unlimited Pharma Mass Gainer is a 4 kg tub with 28 servings. Each serving lists 530 kcal and 40 g of protein, in strawberry, chocolate or mango.'),
  (135, 'Azgard Nutrition Hulk Mass Extreme is a mass gainer in a 4.54 kg tub with 30 servings. Sold as one pack, and flavours are not stated on the listing.'),
  (136, 'Red Rex Big Mass is a mass gainer in a 5.4 kg tub with 16 servings to the pack. Sold as one size only, and flavours are not stated on the listing.'),
  (137, 'UPI Pharma Mass Gainer is a 5 kg tub with 30 servings. Each serving lists 660 kcal, 60 g of protein, 85 g of carbs and 5 g of BCAAs.'),
  (138, 'Yava Labs Multivitamin is a daily multivitamin in capsule form. One bottle holds 60 capsules, 30 servings to the pack.'),
  (139, 'MuscleTech Platinum Multivitamin is a multivitamin in tablet form. One bottle holds 90 tablets, three to a serving, which covers 30 servings.'),
  (140, 'Organic Nation Vitamin Nation is a multivitamin in tablets. The pack holds 30 tablets, one for each of the 30 servings.'),
  (141, 'Marvelous Nutrition Vitamin Complex is a multivitamin in capsules. The pack holds 60 capsules, sold as one bottle, with the serving count not stated on the listing.'),
  (142, 'Muscle Seeds Alpha Man is a multivitamin for men, sold as a single pack. The pack holds 60 tablets, with the serving count not stated on the listing.'),
  (143, 'Skeleton Nutrition Zinc Gluconate is a zinc supplement in tablets. The pack holds 30 tablets, covering 30 servings, so one tablet a serving.'),
  (144, 'Nutrex Research EAA + Hydration is an amino acid powder with electrolytes, 390 g for 30 servings. Sold as one tub, mixed into water.'),
  (145, 'Muscle Seeds Amino-Seed is an amino acid product in tablet form. One pack holds 300 tablets, which covers 50 servings.'),
  (155, 'FA Nutrition Gold Whey Protein Isolate is a 2 kg tub with 66 servings. Each serving lists 25 g of whey isolate, with 0 g sugar and 0 g fat.'),
  (156, 'Ultimate Professional Whey is a whey protein powder in a 1 kg tub. The listing does not state the serving count or the flavours, so check the label before ordering.'),
  (157, 'Skeleton Nutrition Whey Protein is a strawberry whey powder sold as a single tub. The listing does not state the pack weight, serving count or other flavours.'),
  (158, 'Dragon Gold 100% Isolate is a whey protein isolate from Dragon Pharma, sold as a single tub. The listing does not state the pack weight, servings or flavour.'),
  (159, 'Dragon Hydra Whey is a whey protein blend in a 1 kg tub, flavoured toffee. It is a blend rather than a pure isolate, in toffee flavour and one size.'),
  (160, 'Pure Ganic Protein Juice is a protein drink mix sold as a single pack. It comes in five fruit flavours: pineapple, blue raspberry, mango colada, peach orange and strawberry watermelon.'),
  (161, 'William Bonac Core Hydrolysate is a hydrolysed protein powder in a 1.8 kg tub, with 60 servings to the pack. It comes in chocolate, strawberry and vanilla.'),
  (162, 'Red Rex Beef Protein Isolate is a beef-based protein powder, 60 servings in a 1.8 kg tub. Available in vanilla, chocolate and chocolate peanut butter.'),
  (163, 'Farah Secrets Iso Secret Whey is a whey protein isolate, 77 servings from the 2.3 kg tub. Four flavours: chocolate, cookies and cream, strawberry and vanilla.'),
  (164, 'Red Rex All-in Isolate is a whey protein isolate sold in a 1 kg tub with 30 servings. The flavours are chocolate, cookies and cream, strawberry and vanilla.'),
  (165, 'Muscle Add Whey Add is a whey protein powder in a 2.1 kg tub, 60 servings to the pack. Flavours: chocolate ice cream, strawberry milkshake and vanilla ice cream.'),
  (166, 'MuscleTech NitroTech Whey is a whey protein powder in a 1.81 kg tub. Five flavours: vanilla cream, strawberry, milk chocolate, cookies and cream and cappuccino.'),
  (167, 'Nutrex 100% Whey is a whey protein powder in a 900 g tub with 26 servings. It comes in chocolate, cookies and cream and vanilla.'),
  (168, 'Nutrex IsoFit is a whey protein isolate in a 1 kg tub with 30 servings. Five flavours: banana foster, cookies and cream, strawberries and cream, chocolate shake and vanilla bean ice cream.'),
  (169, 'Nutrex IsoFit comes in a 2.3 kg tub, giving 70 servings. The same five flavours as the smaller pack: bananas foster, cookies and cream, chocolate shake, vanilla bean ice cream and strawberries and cream.'),
  (170, 'Yava Labs Elite Whey is a 2 kg whey protein powder with 66 servings. The flavours are strawberry ice cream, cookies with cream, chocolate caramel toffee and vanilla ice cream.'),
  (171, 'ZooMad Labs Moonstruck Whey is a whey protein powder in a 1 kg tub, 33 servings to the pack. Three flavours: choco latte, cookies and dream, and vanilla cake.'),
  (172, 'Azgard Whey is a whey protein powder from Azgard Nutrition, sold as a single tub. The listing does not state the pack weight, serving count or flavour.'),
  (173, 'Azgard 100% Whey Isolate is a 2.27 kg whey isolate with 70 servings. The flavours here are less usual: raspberry yogurt, banana, chocolate peanut butter and strawberry yogurt.'),
  (174, 'Muscle Seeds Whey Protein is a whey protein powder in a 1 kg tub. The listing does not state the serving count or the flavour.');

do $$
declare v_cleared integer;
begin
  update public.products p
  set description = ''
  from _descriptions d
  where p.id = d.id and p.description = d.description;
  get diagnostics v_cleared = row_count;
  raise notice 'Cleared % descriptions.', v_cleared;
end
$$;

-- Verification (expected 0 rows): no product still carries this file's text.
select p.id, p.name
from _descriptions d join public.products p on p.id = d.id and p.description = d.description;

commit;
