#!/usr/bin/env node
/**
 * Generates the SQL import for import-data/salem-master-index.json (81 new products).
 *
 * Reads the JSON as DATA only and writes, without touching any database:
 *   supabase/migrations/20261213000300_import_master_index_products.sql
 *   supabase/migrations/20261213000400_import_master_index_nutrition.sql
 *   supabase/migrations/rollback/20261213000300_import_master_index_products_rollback.sql
 *   supabase/migrations/rollback/20261213000400_import_master_index_nutrition_rollback.sql
 *   import-data/salem-master-index.import-report.md   (what was imported, skipped, flagged and why)
 *
 * Rules (see the report for every product):
 *  - Products are inserted INACTIVE, image NULL (storefront shows the placeholder), description ''.
 *  - One product = one price. The live schema has no per-variant price, so a JSON product is imported
 *    only when it has exactly one size row with a valid price. Multi-size / conflicting prices are SKIPPED.
 *  - Size = the size label from the file, verbatim. Missing / "servings not stated" -> 'Standard'
 *    (existing convention for an unknown size), flagged.
 *  - Flavors -> products.colors (the existing variant axis). Slugs are turned into words
 *    ("cookies-cream" -> "Cookies Cream"); spelling is kept. No flavors / [null] / "unflavoured" -> 'Standard'.
 *    Variants (size x flavor, stock 0) are created by the existing products_sync_variants trigger.
 *  - Retailer "price_was" is NOT used as old_price (it would show a store discount that is not ours); flagged.
 *  - Retailer stock text ("in stock") is not our stock: variants start at 0.
 *  - Likely duplicates of live products, and products duplicated inside the file, are SKIPPED.
 *
 * Usage: node scripts/generate-master-index-import.mjs [path/to/salem-master-index.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = resolve(ROOT, process.argv[2] ?? 'import-data/salem-master-index.json');
const OUT_PRODUCTS = resolve(ROOT, 'supabase/migrations/20261213000300_import_master_index_products.sql');
const OUT_NUTRITION = resolve(ROOT, 'supabase/migrations/20261213000400_import_master_index_nutrition.sql');
const OUT_PRODUCTS_RB = resolve(ROOT, 'supabase/migrations/rollback/20261213000300_import_master_index_products_rollback.sql');
const OUT_NUTRITION_RB = resolve(ROOT, 'supabase/migrations/rollback/20261213000400_import_master_index_nutrition_rollback.sql');
const OUT_REPORT = resolve(ROOT, 'import-data/salem-master-index.import-report.md');

/** Must match SUPPLEMENT_CATEGORIES values in src/app/supplement-catalog.ts. */
const KNOWN_CATEGORIES = new Set(['protein', 'creatine', 'mass gainer', 'pre workout', 'carb', 'fat burner', 'vitamins', 'other']);
const NEUTRAL = 'Standard';

/**
 * Decisions taken after checking the live catalog (read-only) on 2026-12-13.
 * Live product ids are given so a reviewer can compare.
 */
const SKIP_LIVE_DUPLICATE = {
  'creatine_recovered.c08': 'Likely duplicate of live #61 "Nexus Creatine" (same brand, 100 servings).',
  'pre_workout.pw02': 'Sheet name "PRE Premium" equals live #102 "Pre premium".',
  'pre_workout.pw06': 'Likely duplicate of live #106 "Pure ganic citrulline" (30 servings) and inactive #26.',
  'creatine.c01': 'Likely duplicate of live #69 "Pureganic Creatine - 100 servings".',
  'protein.p06': 'Likely duplicate of live #33 "Npp protien isolate" (30 servings).',
};
const SKIP_INTERNAL_DUPLICATE = {
  'protein_retry.p08': 'Same product as protein.p20 (Yava Labs Whey CAMP + Creatine, 66 servings, strawberry) but a different price (5400 vs 4150).',
  'protein.p20': 'Same product as protein_retry.p08 (Yava Labs Whey CAMP + Creatine, 66 servings, strawberry) but a different price (4150 vs 5400).',
};
const FLAG_RELATED_LIVE = {
  'mass_gainer.g01': 'Related live product #89 "Mass tech 16surv" (different servings: 5 vs 16). Check it is not the same item.',
  'mass_gainer.g02': 'Related live product #89 "Mass tech 16surv" (different servings: 10 vs 16). Check it is not the same item.',
  'protein.p09': 'Same brand as live #30/#31 (Muscle Add protein), different product name/size. Check.',
  'protein_retry.p24': 'Same brand as live #35 "Protein pureganic". Protein Juice looks like a different product. Check.',
};
/** 'other' products whose name says vitamin go to the new Vitamins category. */
const VITAMIN_NAME = /vitamin/i;

const data = JSON.parse(readFileSync(SRC, 'utf8'));
if (!Array.isArray(data.products)) throw new Error('Unexpected file: products[] missing');

const sqlText = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sqlArray = (arr) => `array[${arr.map(sqlText).join(', ')}]::text[]`;

function flavorWord(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s || /^unflavou?red$/i.test(s)) return null;
  // Only slugs are reformatted; anything else is kept as written.
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)) return s;
  return s.split('-').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}

function toNutritionPanel(p) {
  const n = p.nutrition;
  const base = { importSource: 'salem-master-index', importKey: p.id, reviewed: false };
  if (Array.isArray(n)) {
    const rows = n
      .filter((e) => Array.isArray(e) && e.length >= 2 && String(e[0] ?? '').trim())
      .map((e) => ({ en: String(e[0]).trim(), ar: '', amount: String(e[1] ?? '').trim(), sub: false }));
    if (!rows.length) return null;
    return { ...base, status: 'partial', rows, source: p.source_page?.[0] ?? null };
  }
  if (!n || typeof n !== 'object') return null;
  const panel = {
    ...base,
    servingSize: n.serving_size ?? null,
    servingsPerContainer: n.servings_per_container != null ? String(n.servings_per_container) : null,
    source: typeof n.source === 'string' ? n.source : p.source_page?.[0] ?? null,
    note: n.note ?? null,
    rows: [],
  };
  if (Array.isArray(n.per_serving)) {
    panel.rows = n.per_serving
      .filter((r) => Array.isArray(r) && String(r[0] ?? '').trim())
      .map((r) => ({
        en: String(r[0]).trim(),
        ar: '',
        amount: r[1] == null ? '' : String(r[1]).trim(),
        dv: r[2] == null ? null : String(r[2]).trim(),
        sub: /^\s/.test(String(r[0])),
      }));
    panel.status = panel.rows.length ? 'full' : 'partial';
    if (n.per_100g) panel.per100g = n.per_100g;
    if (n.ingredients) panel.ingredients = n.ingredients;
    if (n.allergens) panel.allergens = n.allergens;
    if (n.pack) panel.pack = n.pack;
    if (n.other_pack) panel.otherPack = n.other_pack;
    if (n.label_flavour) panel.labelFlavour = n.label_flavour;
  } else if (typeof n.text === 'string') {
    // Text read off the label image: kept for review, not rendered (rows stay empty).
    panel.status = 'partial';
    panel.rawText = n.text;
  } else {
    panel.status = 'partial';
    panel.raw = n;
  }
  if (!panel.rows.length && !panel.rawText && !panel.raw) return null;
  return panel;
}

const imported = [];
const skipped = [];
const flagged = [];
const nutrition = [];
const flavorSet = new Set();

for (const p of data.products) {
  const reasons = [];
  const flags = [];
  const label = p.matched_name || p.sheet_name || p.id;

  if (p.status === 'not_found') reasons.push('Product not found by the preparer (no sizes, no price).');
  if (p.status === 'candidate_unconfirmed') reasons.push('Match is an unconfirmed candidate.');
  if (SKIP_LIVE_DUPLICATE[p.id]) reasons.push(SKIP_LIVE_DUPLICATE[p.id]);
  if (SKIP_INTERNAL_DUPLICATE[p.id]) reasons.push(SKIP_INTERNAL_DUPLICATE[p.id]);

  const sizes = Array.isArray(p.sizes) ? p.sizes : [];
  if (sizes.length === 0 && !reasons.length) reasons.push('No sizes / price in the file.');
  if (sizes.length > 1) {
    const detail = sizes.map((s) => `${s.label ?? '?'} = ${s.price ?? 'no price'} (${s.store ?? '?'})`).join('; ');
    reasons.push(`Several size/price rows (one price per product in this store): ${detail}.`);
  }
  const size = sizes[0];
  const price = size ? Number(size.price) : NaN;
  if (sizes.length === 1 && !(Number.isFinite(price) && price > 0)) reasons.push('Missing or invalid price.');

  let category = String(p.category ?? '').trim().toLowerCase().replace(/_/g, ' ');
  if (!KNOWN_CATEGORIES.has(category)) reasons.push(`Unknown category "${p.category}".`);

  const name = String(p.matched_name || p.sheet_name || '').replace(/\s+/g, ' ').trim();
  if (!name) reasons.push('No product name.');
  if (name.length > 160) reasons.push('Name longer than 160 characters.');

  if (reasons.length) {
    skipped.push({ id: p.id, name: label, reasons });
    continue;
  }

  if (category === 'other' && VITAMIN_NAME.test(name)) {
    category = 'vitamins';
    flags.push('Category changed from "other" to "vitamins" because the name says vitamin.');
  }

  let sizeLabel = String(size.label ?? '').replace(/\s+/g, ' ').trim();
  if (!sizeLabel || /not stated/i.test(sizeLabel)) {
    flags.push(`Size not stated in the file ("${size.label ?? ''}"): stored as "${NEUTRAL}". Set the real size.`);
    sizeLabel = NEUTRAL;
  }
  if (sizeLabel.length > 40) {
    skipped.push({ id: p.id, name: label, reasons: [`Size label longer than 40 characters: "${sizeLabel}".`] });
    continue;
  }

  const flavors = [];
  for (const raw of Array.isArray(p.flavours) ? p.flavours : []) {
    const f = flavorWord(raw);
    if (!f) continue;
    if (f.length > 60) { flags.push(`Flavor longer than 60 characters dropped: "${f}".`); continue; }
    if (!flavors.some((x) => x.toLowerCase() === f.toLowerCase())) flavors.push(f);
  }
  const typos = flavors.filter((f) => /peantu|toffey/i.test(f));
  if (typos.length) flags.push(`Flavor spelling kept as in the file, looks like a typo: ${typos.join(', ')}.`);
  flavors.forEach((f) => flavorSet.add(f));

  if (p.status !== 'matched') flags.push(`Source status "${p.status}": match recovered by the preparer, check name and price.`);
  if (size.price_was != null) flags.push(`Retailer "was" price ${size.price_was} not used as old_price.`);
  if (size.store) flags.push(`Price ${price} is the price read at ${size.store} on ${size.read_at ?? data.price_read_at}; confirm it is your selling price.`);
  if (FLAG_RELATED_LIVE[p.id]) flags.push(FLAG_RELATED_LIVE[p.id]);
  if (Array.isArray(p.gaps) && p.gaps.length) flags.push(`Notes from the file: ${p.gaps.map((g) => String(g).replace(/\s+/g, ' ').trim()).join(' | ')}`);

  const row = {
    key: p.id,
    name,
    category,
    price: Math.round(price * 100) / 100,
    size: sizeLabel,
    colors: flavors.length ? flavors : [NEUTRAL],
  };
  imported.push(row);
  if (flags.length) flagged.push({ id: p.id, name, flags });

  const panel = toNutritionPanel(p);
  if (panel) nutrition.push({ name, panel });
  else if (!Array.isArray(p.nutrition) || p.nutrition.length) flagged.push({ id: p.id, name, flags: ['Nutrition could not be converted.'] });
}

// Safety: names must be unique inside the import (they are the idempotency key).
const seenNames = new Set();
for (const r of imported) {
  const k = r.name.toLowerCase();
  if (seenNames.has(k)) throw new Error(`Duplicate product name inside the import: ${r.name}`);
  seenNames.add(k);
}

const variantCount = imported.reduce((sum, r) => sum + r.colors.length, 0);
const N = imported.length;
const header = (title) => `-- ${title}
-- GENERATED by scripts/generate-master-index-import.mjs from import-data/salem-master-index.json
-- (schema_version ${data.schema_version}, generated_at ${data.generated_at}, prices read ${data.price_read_at}, currency ${data.currency}).
-- Do not edit by hand: change the generator and run it again.
`;

// ---------- Products ----------
const valuesSql = imported
  .map((r) => `  (${sqlText(r.key)}, ${sqlText(r.name)}, ${sqlText(r.category)}, ${r.price.toFixed(2)}, ${sqlArray([r.size])}, ${sqlArray(r.colors)})`)
  .join(',\n');

const productsSql = `${header('Import of new products from the master index — products and their size x flavor variants.')}--
-- Inserts ${N} products, ALL INACTIVE, image NULL (storefront placeholder), description ''.
-- Variants are created by the existing trigger products_sync_variants: one per size x flavor
-- (${variantCount} in total), stock 0. Nothing is visible in the storefront until you activate a product.
--
-- Idempotent: a product is inserted only if no product with the same name (case-insensitive) exists,
-- so running the file twice inserts nothing the second time.
-- Run AFTER 20261213000200_variant_flavor_support.sql, after a backup.
-- Rollback: rollback/20261213000300_import_master_index_products_rollback.sql
-- Report of imported / skipped / flagged products: import-data/salem-master-index.import-report.md

begin;

create temp table _master_import (
  import_key text primary key,
  name       text not null,
  category   text not null,
  price      numeric(12,2) not null,
  sizes      text[] not null,
  colors     text[] not null
) on commit drop;

create temp table _master_inserted (id bigint primary key) on commit drop;

insert into _master_import (import_key, name, category, price, sizes, colors) values
${valuesSql};

do $$
declare
  v_expected integer := ${N};
  v_rows integer;
  v_inserted integer;
  v_clash integer;
begin
  select count(*) into v_rows from _master_import;
  if v_rows <> v_expected then
    raise exception 'Import list has % rows, expected %', v_rows, v_expected;
  end if;

  -- Never touch a live product: names that already exist are skipped, and reported here.
  select count(*) into v_clash
  from _master_import m
  join public.products p on lower(trim(p.name)) = lower(trim(m.name));
  if v_clash > 0 then
    raise notice '% import names already exist in products and will be skipped (expected 0 on the first run).', v_clash;
  end if;

  with ins as (
    insert into public.products (name, category, price, old_price, image, badge, description, sizes, colors, active)
    select m.name, m.category, m.price, null, null, null, '', m.sizes, m.colors, false
    from _master_import m
    where not exists (
      select 1 from public.products p where lower(trim(p.name)) = lower(trim(m.name))
    )
    order by m.import_key
    returning id
  )
  insert into _master_inserted (id) select id from ins;
  get diagnostics v_inserted = row_count;
  raise notice 'Inserted % new inactive products (expected % on the first run, 0 on a re-run).', v_inserted, v_expected;

  -- Every imported name must now exist exactly once.
  if exists (
    select 1 from _master_import m
    where (select count(*) from public.products p where lower(trim(p.name)) = lower(trim(m.name))) <> 1
  ) then
    raise exception 'After import, some names are missing or present more than once. Nothing was changed.';
  end if;

  -- The trigger must have created exactly one variant per size x flavor for every product inserted now.
  if exists (
    select 1
    from _master_inserted i
    join public.products p on p.id = i.id
    join _master_import m on lower(trim(p.name)) = lower(trim(m.name))
    where (select count(*) from public.product_variants v where v.product_id = p.id and v.active)
          <> cardinality(m.sizes) * cardinality(m.colors)
  ) then
    raise exception 'Variant count does not match size x flavor for some imported products. Nothing was changed.';
  end if;
end
$$;

-- Verification 1: imported products (all should be active = false), with their variant counts.
select p.id, p.name, p.category, p.price, p.sizes, p.colors, p.active,
       (select count(*) from public.product_variants v where v.product_id = p.id) as variants
from public.products p
join _master_import m on lower(trim(p.name)) = lower(trim(m.name))
order by p.category, p.name;

-- Verification 2: totals (expected: ${N} products, ${variantCount} variants, 0 active).
select count(*) as imported_products,
       count(*) filter (where p.active) as imported_active,
       (select count(*) from public.product_variants v
          join public.products p2 on p2.id = v.product_id
          join _master_import m2 on lower(trim(p2.name)) = lower(trim(m2.name))) as imported_variants
from public.products p
join _master_import m on lower(trim(p.name)) = lower(trim(m.name));

commit;

-- Verification 3: products per category, all products (after commit).
select category, count(*) filter (where active) as active, count(*) as total
from public.products group by category order by category;
`;

const namesList = imported.map((r) => `    ${sqlText(r.name)}`).join(',\n');

const productsRollbackSql = `-- Rollback for 20261213000300_import_master_index_products.sql
-- GENERATED by scripts/generate-master-index-import.mjs.
-- Deletes ONLY the imported products that are still INACTIVE, with their variants and nutrition rows.
-- An imported product that was activated, or that appears in an order, is NOT deleted:
-- the existing triggers block deleting ordered products/variants and the whole rollback stops.

begin;

create temp table _master_import_names (name text primary key) on commit drop;
insert into _master_import_names (name) values
${imported.map((r) => `  (${sqlText(r.name)})`).join(',\n')};

create temp table _master_import_ids on commit drop as
select p.id
from public.products p
join _master_import_names n on lower(trim(p.name)) = lower(trim(n.name))
where p.active = false;

-- Before
select count(*) as products_to_delete from _master_import_ids;

do $$
begin
  if to_regclass('public.product_nutrition') is not null then
    delete from public.product_nutrition where product_id in (select id from _master_import_ids);
  end if;
end
$$;

-- Bundle items would be removed silently (ON DELETE CASCADE), so stop instead if any bundle uses them.
do $$
begin
  if exists (select 1 from public.spider_store_bundle_items b where b.product_id in (select id from _master_import_ids)) then
    raise exception 'Some imported products are used in bundles. Remove them from the bundles first. Nothing was deleted.';
  end if;
end
$$;

delete from public.product_variants where product_id in (select id from _master_import_ids);
delete from public.products where id in (select id from _master_import_ids);

-- After: imported names still present (only activated ones should remain).
select p.id, p.name, p.active
from public.products p
join _master_import_names n on lower(trim(p.name)) = lower(trim(n.name))
order by p.name;

commit;
`;

// ---------- Nutrition ----------
const TAG = '$nut$';
const nutritionValues = nutrition
  .map(({ name, panel }) => {
    const json = JSON.stringify(panel);
    if (json.includes(TAG)) throw new Error(`Dollar-quote tag found in nutrition for ${name}`);
    return `  (${sqlText(name)}, ${TAG}${json}${TAG}::jsonb)`;
  })
  .join(',\n');

const nutritionSql = `${header('Import of new products from the master index — nutrition panels.')}--
-- Adds a row in public.product_nutrition for ${nutrition.length} of the imported products (the others have no
-- nutrition data in the file). Same shape as the existing panels (servingSize, rows[{en, ar, amount, sub}], ...).
-- Arabic text is not in the file, so "ar" is empty. Panels read from label text only keep it in "rawText"
-- and have no rows, so the product page renders nothing for them until someone fills the rows in.
-- Every panel carries reviewed = false and importKey.
--
-- Idempotent: on conflict (product_id) do nothing, so an existing panel is never overwritten.
-- Run AFTER 20261213000300_import_master_index_products.sql.
-- Rollback: rollback/20261213000400_import_master_index_nutrition_rollback.sql

begin;

do $$
begin
  if to_regclass('public.product_nutrition') is null then
    raise exception 'public.product_nutrition does not exist. Run nutrition-facts.sql first (it creates the table).';
  end if;
end
$$;

create temp table _master_nutrition (name text primary key, data jsonb not null) on commit drop;

insert into _master_nutrition (name, data) values
${nutritionValues};

do $$
declare
  v_missing integer;
  v_inserted integer;
begin
  select count(*) into v_missing
  from _master_nutrition n
  where not exists (select 1 from public.products p where lower(trim(p.name)) = lower(trim(n.name)));
  if v_missing > 0 then
    raise exception '% nutrition rows have no matching product. Run the products import first.', v_missing;
  end if;

  insert into public.product_nutrition (product_id, data)
  select p.id, n.data
  from _master_nutrition n
  join public.products p on lower(trim(p.name)) = lower(trim(n.name))
  on conflict (product_id) do nothing;
  get diagnostics v_inserted = row_count;
  raise notice 'Inserted % nutrition panels (expected ${nutrition.length} on the first run, 0 on a re-run).', v_inserted;
end
$$;

-- Verification: imported panels, rows per panel.
select p.id, p.name, pn.data->>'status' as status, jsonb_array_length(pn.data->'rows') as rows,
       (pn.data ? 'rawText') as has_label_text
from public.product_nutrition pn
join public.products p on p.id = pn.product_id
join _master_nutrition n on lower(trim(p.name)) = lower(trim(n.name))
order by p.name;

commit;
`;

const nutritionRollbackSql = `-- Rollback for 20261213000400_import_master_index_nutrition.sql
-- GENERATED by scripts/generate-master-index-import.mjs.
-- Deletes only the nutrition panels written by that import (marked importSource = 'salem-master-index').

begin;

select count(*) as panels_to_delete
from public.product_nutrition
where data->>'importSource' = 'salem-master-index';

delete from public.product_nutrition
where data->>'importSource' = 'salem-master-index';

select count(*) as panels_left_from_import
from public.product_nutrition
where data->>'importSource' = 'salem-master-index';

commit;
`;

// ---------- Report ----------
const catCount = {};
imported.forEach((r) => { catCount[r.category] = (catCount[r.category] ?? 0) + 1; });
const report = `# Master index import report

Generated by \`scripts/generate-master-index-import.mjs\` from \`import-data/salem-master-index.json\`.
Nothing has been run against the database.

## Counts

| | |
|---|---|
| Products in file | ${data.products.length} |
| Imported (inactive) | ${N} |
| Skipped | ${skipped.length} |
| Imported with flags to review | ${new Set(flagged.map((f) => f.id)).size} |
| Variants created by the trigger (size x flavor) | ${variantCount} |
| Distinct flavors (after slug -> words) | ${flavorSet.size} |
| Nutrition panels | ${nutrition.length} (${nutrition.filter((x) => x.panel.rows.length).length} with rows, ${nutrition.filter((x) => !x.panel.rows.length).length} label text only) |

Imported per category: ${Object.entries(catCount).map(([k, v]) => `${k} ${v}`).join(', ')}.

## Skipped (${skipped.length})

${skipped.map((s) => `- **${s.id}** — ${s.name}\n${s.reasons.map((r) => `  - ${r}`).join('\n')}`).join('\n')}

## Imported products

| key | name | category | price | size | flavors |
|---|---|---|---|---|---|
${imported.map((r) => `| ${r.key} | ${r.name.replace(/\|/g, '/')} | ${r.category} | ${r.price} | ${r.size} | ${r.colors.join(', ')} |`).join('\n')}

## Flags to review (${flagged.length})

${flagged.map((f) => `- **${f.id}** — ${f.name}\n${f.flags.map((x) => `  - ${x.replace(/\s+/g, ' ')}`).join('\n')}`).join('\n')}
`;

writeFileSync(OUT_PRODUCTS, productsSql);
writeFileSync(OUT_PRODUCTS_RB, productsRollbackSql);
writeFileSync(OUT_NUTRITION, nutritionSql);
writeFileSync(OUT_NUTRITION_RB, nutritionRollbackSql);
writeFileSync(OUT_REPORT, report);

console.log(JSON.stringify({
  inFile: data.products.length,
  imported: N,
  skipped: skipped.length,
  flaggedProducts: new Set(flagged.map((f) => f.id)).size,
  variants: variantCount,
  flavors: flavorSet.size,
  nutrition: nutrition.length,
  categories: catCount,
}, null, 2));
