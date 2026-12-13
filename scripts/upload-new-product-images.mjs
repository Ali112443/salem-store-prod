#!/usr/bin/env node
/**
 * Upload the images of the 64 products imported from the master index, then write the SQL
 * that points the products (and their flavor variants) at the uploaded images.
 *
 * DEFAULT IS A DRY RUN: nothing is uploaded and nothing is written. Pass --upload to upload.
 *
 *   Dry run (safe, default):
 *     node --env-file=.env.local scripts/upload-new-product-images.mjs
 *   Real run (uploads, then writes the SQL + rollback; never touches the database itself):
 *     node --env-file=.env.local scripts/upload-new-product-images.mjs --upload
 *
 * Environment (never hardcoded, never printed):
 *   SUPABASE_URL               https://<project-ref>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY  service role / secret key (needed for --upload; optional for the dry run,
 *                              where it is only used to LIST the bucket and report already-uploaded files)
 *
 * Options:
 *   --images-dir <path>  folder with the .webp files (default: the extracted catalogue folder)
 *   --upload             really upload (otherwise dry run)
 *
 * What it uploads: only the images the SQL will reference, i.e. for each product
 *   - its main image: a front shot in the product's first flavor, else an unflavored front shot,
 *     else the first front shot, else the first non-nutrition image (nutrition panels are never main);
 *   - for flavored products, the front shot of each flavor, which becomes that flavor variant's image.
 * Back shots, nutrition-facts panels and "other" images have no database field yet and are NOT uploaded.
 *
 * Storage convention (same as the existing products): public bucket "product-images", files at the bucket
 * root, products.image / product_variants.image hold the full public URL
 *   https://<project-ref>.supabase.co/storage/v1/object/public/product-images/<file>
 * File names are kept as in the catalogue (already lowercase / web-safe).
 *
 * Already uploaded: a file whose name already exists in the bucket with the same size is skipped.
 * The same name with a different size is a conflict: the run stops before uploading anything.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const BUCKET = 'product-images';
const MAX_BYTES = 5 * 1024 * 1024; // bucket file_size_limit
const SQL_OUT = resolve(ROOT, 'supabase/migrations/20261213000500_set_new_product_images.sql');
const SQL_RB_OUT = resolve(ROOT, 'supabase/migrations/rollback/20261213000500_set_new_product_images_rollback.sql');
const INDEX = resolve(ROOT, 'import-data/salem-master-index.json');
const DEFAULT_IMAGES_DIR = 'import-data/images/salem-master-catalogue-00bd48c4/images';

/**
 * The 64 imported products, by explicit live id (checked read-only on 2026-12-13).
 * The SQL re-checks every id against its name and aborts on any mismatch.
 */
const PRODUCTS = [
  { id: 111, key: "carb.cb01", name: "Muscle Seeds Carbo Seed 1.5 kg / 45 servings", flavors: [] },
  { id: 112, key: "carb.cb02", name: "Dragon Anabolic Drakoo Carb 2 kg / 84 servings", flavors: [] },
  { id: 113, key: "carb.cb03", name: "Ultimate Supplement Carbo Release 2 kg", flavors: [] },
  { id: 114, key: "carb.cb04", name: "Muscle Add Carb Add 1.5 kg / 30 servings", flavors: [] },
  { id: 115, key: "creatine_recovered.c09", name: "Pyramids Nutrition Creatine Monohydrate 100%", flavors: [] },
  { id: 116, key: "creatine_recovered.c17", name: "SAN Nutrition Performance Creatine 300 g / 60 servings", flavors: [] },
  { id: 117, key: "creatine_recovered.c18", name: "Muscle Show Creatine Monohydrate 300 g / 60 servings", flavors: [] },
  { id: 118, key: "creatine.c04", name: "EVOLVE, Creatine + All You Need, 252g, 40 Servings", flavors: [] },
  { id: 119, key: "creatine.c05", name: "EVOLVE, Crea-GOAT, Creatine Gummies, 540g, 30 Servings", flavors: ["Cola","Green Apple"] },
  { id: 120, key: "creatine.c06", name: "William Bonac, Crea Legend, 500g, 100 Servings", flavors: [] },
  { id: 121, key: "creatine.c07", name: "Muscle Seeds Creatine Monohydrate 100 serv 500g", flavors: [] },
  { id: 122, key: "creatine.c10", name: "Skeleton Nutrition, Creatine Monohydrate, 300g, 100 Serving", flavors: [] },
  { id: 123, key: "creatine.c11", name: "BigMan, Creatine Monohydrate, 500g, 166 Servings", flavors: [] },
  { id: 124, key: "creatine.c12", name: "BigMan, Creatine Monohydrate, 90g, 30 Servings", flavors: [] },
  { id: 125, key: "creatine.c14", name: "Nutriversum, Creatine Monohydrate, 500g, 147 Servings", flavors: [] },
  { id: 126, key: "creatine.c16", name: "Superior 14, 100% Creatine Monohydrate, 300g, 60 servings", flavors: [] },
  { id: 127, key: "fat_burner.f02", name: "Dragon Pharma Hyper Volve 210 g / 30 servings", flavors: ["Strawberry","Watermelon"] },
  { id: 128, key: "mass_gainer.g01", name: "MuscleTech Mass Tech Extreme 2000, 2.72 kg / 5 servings", flavors: [] },
  { id: 129, key: "mass_gainer.g02", name: "MuscleTech Mass Tech Extreme 2000, 5.4 kg / 10 servings", flavors: [] },
  { id: 130, key: "mass_gainer.g03", name: "BigMan Furiux Mass 3 kg", flavors: [] },
  { id: 131, key: "mass_gainer.g04", name: "Dragon Pharma Xtreme Mass Gainer 3 kg", flavors: [] },
  { id: 132, key: "mass_gainer.g05", name: "Dragon Griffin Mass Gainer 2.72 kg / 19 servings", flavors: ["Banana Strawberry","Chocolate Milk","Strawberry","Vanilla"] },
  { id: 133, key: "mass_gainer.g06", name: "Dragon Griffin Mass Gainer 6 kg", flavors: [] },
  { id: 134, key: "mass_gainer.g07", name: "Unlimited Pharma Mass Gainer 4 kg / 28 servings", flavors: ["Strawberry","Chocolate","Mango"] },
  { id: 135, key: "mass_gainer.g08", name: "Azgard Nutrition Hulk Mass Extreme 4.54 kg / 30 servings", flavors: [] },
  { id: 136, key: "mass_gainer.g09", name: "Red Rex Big Mass 5.4 kg / 16 servings", flavors: [] },
  { id: 137, key: "mass_gainer.g10", name: "UPI Pharma Mass Gainer 5 kg / 30 servings", flavors: [] },
  { id: 138, key: "other.o01", name: "Yava Labs Multivitamin, 60 capsules / 30 servings", flavors: [] },
  { id: 139, key: "other.o02", name: "MuscleTech Platinum Multivitamin, 90 tablets / 30 servings", flavors: [] },
  { id: 140, key: "other.o03", name: "Organic Nation Vitamin Nation, 30 tablets / 30 servings", flavors: [] },
  { id: 141, key: "other.o04", name: "Marvelous Nutrition Vitamin Complex, 60 capsules", flavors: [] },
  { id: 142, key: "other.o05", name: "Muscle Seeds Alpha Man Multivitamin, 60 tablets", flavors: [] },
  { id: 143, key: "other.o06", name: "Skeleton Nutrition Zinc Gluconate, 30 tablets / 30 servings", flavors: [] },
  { id: 144, key: "other.o07", name: "Nutrex Research EAA + Hydration, 390 g / 30 servings", flavors: [] },
  { id: 145, key: "other.o08", name: "Muscle Seeds Amino-Seed, 300 tablets / 50 servings", flavors: [] },
  { id: 146, key: "pre_workout.pw01", name: "Max Muscle The Storm Pre-Workout 480 g / 30 servings", flavors: [] },
  { id: 147, key: "pre_workout.pw03", name: "Redcon1 Total War 30 servings", flavors: [] },
  { id: 148, key: "pre_workout.pw04", name: "Dragon Anabolic Crazy Pump 380 g / 40 servings", flavors: ["Cola","Lemon Mint","Strawberry","Watermelon"] },
  { id: 149, key: "pre_workout.pw05", name: "JNX The Curse! Pre-Workout 250 g / 50 servings", flavors: [] },
  { id: 150, key: "pre_workout.pw07", name: "Farah Secret Citrulline Malate 300 g / 100 servings", flavors: [] },
  { id: 151, key: "pre_workout.pw08", name: "NEXUS Citrulyte Citrulline Malate + Electrolytes 150 g / 30 servings", flavors: [] },
  { id: 152, key: "pre_workout.pw09", name: "Max Muscle Citrulline Malate 3000 mg, 60 tablets / 30 servings", flavors: [] },
  { id: 153, key: "pre_workout.pw10", name: "Muscle Dose Citrulline Malate 2:1 175 g / 50 servings", flavors: ["Blue Raspberry","Cola","Cotton Candy","Fruit Punch","Green Apple","Mango","Orange","Pina Colada","Pineapple","Strawberry"] },
  { id: 154, key: "pre_workout.pw11", name: "Dragon Pharma Citrulline Malate 75 servings", flavors: [] },
  { id: 155, key: "protein_recovered.p04", name: "FA Nutrition Gold Whey Protein Isolate 2 kg / 66 servings", flavors: [] },
  { id: 156, key: "protein_recovered.p18", name: "Ultimate Professional Whey 1 kg", flavors: [] },
  { id: 157, key: "protein_retry.p17", name: "Skeleton Nutrition Whey Protein (strawberry)", flavors: ["Strawberry"] },
  { id: 158, key: "protein_retry.p22", name: "Dragon Gold 100% Isolate", flavors: [] },
  { id: 159, key: "protein_retry.p23", name: "Dragon Hydra Whey Protein Blend 1 kg", flavors: ["Toffey"] },
  { id: 160, key: "protein_retry.p24", name: "Pure Ganic Protein Juice", flavors: ["Pineapple","Blue Raspberry","Mango Colada","Peach Orange","Strawberry Watermelon"] },
  { id: 161, key: "protein.p02", name: "William Bonac Core Hydrolysate", flavors: ["Chocolate","Strawberry","Vanilla"] },
  { id: 162, key: "protein.p03", name: "Red Rex Beef Protein Isolate", flavors: ["Vanilla","Chocolate","Chocolate Peantu Butter"] },
  { id: 163, key: "protein.p05", name: "Farah Secrets Iso Secret Whey", flavors: ["Chocolate","Cookies Cream","Strawberry","Vanilla"] },
  { id: 164, key: "protein.p07", name: "Red Rex All-in Isolate", flavors: ["Chocolate","Cookies Cream","Strawberry","Vanilla"] },
  { id: 165, key: "protein.p09", name: "Muscle Add Whey Add", flavors: ["Chocolate Ice Cream","Strawberry Milkshake","Vanilla Ice Cream"] },
  { id: 166, key: "protein.p10", name: "MuscleTech NitroTech Whey", flavors: ["Vanilla Cream","Strawberry","Milk Chocolate","Cookies Cream","Cappuccino"] },
  { id: 167, key: "protein.p12", name: "Nutrex 100% Whey 900g", flavors: ["Chocolate","Cookies Cream","Vanilla"] },
  { id: 168, key: "protein.p13", name: "Nutrex IsoFit 1 kg", flavors: ["Banana Foster","Cookies Cream","Strawberries Cream","Chocolate Shake","Vanilla Bean Ice Cream"] },
  { id: 169, key: "protein.p14", name: "Nutrex IsoFit 2.3 kg", flavors: ["Bananas Foster","Cookies Cream","Chocolate Shake","Vanilla Bean Ice Cream","Strawberries Cream"] },
  { id: 170, key: "protein.p19", name: "Yava Labs Elite Whey", flavors: ["Strawberry Ice Cream","Cookies With Cream","Chocolate Caramel Toffee","Vanilla Ice Cream"] },
  { id: 171, key: "protein.p21", name: "ZooMad Labs Moonstruck Whey", flavors: ["Choco Latte","Cookies And Dream","Vanilla Cake"] },
  { id: 172, key: "protein.p26", name: "Azgard Whey", flavors: [] },
  { id: 173, key: "protein.p27", name: "Azgard 100% Whey Isolate", flavors: ["Raspberry Yogurt","Banana","Chocolate Peanut Butter","Strawberry Yogurt"] },
  { id: 174, key: "protein.p28", name: "Muscle Seeds Whey Protein", flavors: [] },
];

// ---------- args / env ----------
const args = process.argv.slice(2);
const upload = args.includes('--upload');
const dirArg = args.indexOf('--images-dir');
const imagesDir = resolve(ROOT, dirArg >= 0 && args[dirArg + 1] ? args[dirArg + 1] : DEFAULT_IMAGES_DIR);
const unknown = args.filter((a, i) => !['--upload', '--images-dir', '--dry-run'].includes(a) && args[i - 1] !== '--images-dir');
if (unknown.length) fail(`Unknown argument(s): ${unknown.join(' ')}`);

const supabaseUrl = String(process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
if (serviceKey && keyIsPublic(serviceKey)) {
  fail('SUPABASE_SERVICE_ROLE_KEY holds a PUBLIC key (publishable / anon). Storage rejects uploads with it.\n' +
    '        Use the secret key: Supabase dashboard -> Project Settings -> API Keys -> secret key (sb_secret_...) or the legacy service_role key.');
}

/** True for publishable / anon keys. Only the key's prefix or role claim is inspected; the key is never printed. */
function keyIsPublic(key) {
  if (key.startsWith('sb_publishable_')) return true;
  const parts = key.split('.');
  if (parts.length === 3) {
    try { return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role === 'anon'; } catch { return false; }
  }
  return false;
}

function fail(msg) {
  console.error(`\n[ERROR] ${msg}`);
  process.exit(1);
}

function projectOrigin() {
  if (!supabaseUrl) return null;
  let u;
  try { u = new URL(supabaseUrl); } catch { fail('SUPABASE_URL is not a valid URL.'); }
  if (u.protocol !== 'https:') fail('SUPABASE_URL must start with https://');
  return u.origin;
}

// ---------- plan ----------
const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const index = JSON.parse(readFileSync(INDEX, 'utf8'));
const byKey = new Map(index.products.map((p) => [p.id, p]));
if (!existsSync(imagesDir)) fail(`Images folder not found: ${imagesDir}`);
const onDisk = new Set(readdirSync(imagesDir));

const plan = []; // { id, name, main: file|null, variants: [{ flavor, file }], notes: [] }
const files = new Map(); // file -> { bytes, usedBy: [] }
const problems = [];

for (const prod of PRODUCTS) {
  const src = byKey.get(prod.key);
  if (!src) { problems.push(`#${prod.id}: key ${prod.key} not found in the JSON.`); continue; }
  const imgs = (src.images ?? []).map((i) => ({ ...i, file: basename(i.file) }));
  const fronts = imgs.filter((i) => i.kind === 'front');
  const flavorSlugs = prod.flavors.map(slug);
  const main =
    fronts.find((i) => flavorSlugs.length && slug(i.flavour) === flavorSlugs[0]) ??
    fronts.find((i) => !i.flavour || i.flavour === 'std') ??
    fronts[0] ??
    imgs.find((i) => i.kind !== 'nutrition-facts') ??
    null;

  const variants = [];
  const notes = [];
  for (const flavor of prod.flavors) {
    const hit = fronts.find((i) => slug(i.flavour) === slug(flavor));
    if (hit) variants.push({ flavor, file: hit.file });
    else notes.push(`no picture for flavor "${flavor}" (variant falls back to the main image)`);
  }
  if (!main) notes.push('NO IMAGE in the catalogue: product stays without image');

  for (const f of [main?.file, ...variants.map((v) => v.file)].filter(Boolean)) {
    if (!onDisk.has(f)) { problems.push(`#${prod.id}: file missing on disk: ${f}`); continue; }
    if (!/^[a-z0-9._-]+\.webp$/.test(f)) { problems.push(`#${prod.id}: file name not web-safe: ${f}`); continue; }
    const bytes = statSync(join(imagesDir, f)).size;
    if (bytes > MAX_BYTES) problems.push(`#${prod.id}: ${f} is ${bytes} bytes, over the bucket limit`);
    const head = readFileSync(join(imagesDir, f)).subarray(0, 12);
    if (head.toString('latin1', 0, 4) !== 'RIFF' || head.toString('latin1', 8, 12) !== 'WEBP') problems.push(`#${prod.id}: ${f} is not a WebP file`);
    if (!files.has(f)) files.set(f, { bytes, usedBy: [] });
    files.get(f).usedBy.push(prod.id);
  }
  plan.push({ id: prod.id, name: prod.name, main: main?.file ?? null, variants, notes });
}
if (problems.length) fail(`Plan has problems:\n  - ${problems.join('\n  - ')}`);

// ---------- bucket state ----------
async function makeClient() {
  const { createClient } = await import('@supabase/supabase-js');
  return createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function listBucket(client) {
  const existing = new Map();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.storage.from(BUCKET).list('', { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) fail(`Could not list bucket "${BUCKET}": ${error.message}`);
    for (const o of data ?? []) existing.set(o.name, Number(o.metadata?.size ?? -1));
    if (!data || data.length < 1000) break;
  }
  return existing;
}

// ---------- SQL ----------
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

function writeSql(origin) {
  const url = (f) => `${origin}/storage/v1/object/public/${BUCKET}/${f}`;
  const withMain = plan.filter((p) => p.main);
  const variantRows = plan.flatMap((p) => p.variants.map((v) => ({ id: p.id, flavor: v.flavor, file: v.file })));
  for (const f of files.keys()) if (!/^https:\/\/\S+$/.test(url(f)) || url(f).length > 2048) fail(`Bad URL for ${f}`);

  const sql = `-- Set images for the products imported from the master index.
-- GENERATED by scripts/upload-new-product-images.mjs after uploading ${files.size} files to the "${BUCKET}" bucket.
-- Do not edit by hand: re-run the script.
--
-- * products.image          -> main image, for ${withMain.length} products (by explicit id)
-- * product_variants.image  -> per-flavor picture, for ${variantRows.length} flavor variants
-- Only empty image fields are filled: an image set by hand in Admin is never overwritten.
-- Aborts and changes nothing if an id does not exist, has a different name, or a flavor variant is missing.
-- Does NOT activate anything.
-- Rollback: rollback/20261213000500_set_new_product_images_rollback.sql

begin;

create temp table _img_product (id bigint primary key, expected_name text not null, image text not null) on commit drop;
insert into _img_product (id, expected_name, image) values
${withMain.map((p) => `  (${p.id}, ${q(p.name)}, ${q(url(p.main))})`).join(',\n')};

create temp table _img_variant (product_id bigint not null, color text not null, image text not null, primary key (product_id, color)) on commit drop;
${variantRows.length ? `insert into _img_variant (product_id, color, image) values\n${variantRows.map((v) => `  (${v.id}, ${q(v.flavor)}, ${q(url(v.file))})`).join(',\n')};` : '-- (no flavor variant images)'}

do $$
declare
  v_bad integer;
  v_products integer;
  v_variants integer;
begin
  -- 1. Every id must exist with exactly the expected name.
  select count(*) into v_bad
  from _img_product i
  left join public.products p on p.id = i.id
  where p.id is null or lower(trim(p.name)) <> lower(trim(i.expected_name));
  if v_bad > 0 then
    raise exception '% product id(s) missing or with a different name. Nothing was changed.', v_bad;
  end if;

  -- 2. Every flavor variant must exist (one size per imported product, so product + flavor is one row).
  select count(*) into v_bad
  from _img_variant i
  where (select count(*) from public.product_variants v where v.product_id = i.product_id and v.color = i.color) <> 1;
  if v_bad > 0 then
    raise exception '% flavor variant(s) missing or ambiguous. Nothing was changed.', v_bad;
  end if;

  -- 3. Report (not an error) images already set by hand: they are kept.
  select count(*) into v_bad
  from _img_product i join public.products p on p.id = i.id
  where p.image is not null and p.image <> i.image;
  if v_bad > 0 then
    raise notice '% product(s) already have a different image and are left unchanged.', v_bad;
  end if;

  update public.products p
  set image = i.image
  from _img_product i
  where p.id = i.id and p.image is null;
  get diagnostics v_products = row_count;

  update public.product_variants v
  set image = i.image, updated_at = now()
  from _img_variant i
  where v.product_id = i.product_id and v.color = i.color and v.image is null;
  get diagnostics v_variants = row_count;

  raise notice 'Set % product images and % variant images.', v_products, v_variants;
end
$$;

-- Verification 1: every listed product and its image (expected: image_matches = true for all).
select p.id, p.name, p.active, (p.image = i.image) as image_matches
from _img_product i join public.products p on p.id = i.id
order by p.id;

-- Verification 2: flavor variants (expected: image_matches = true for all).
select v.product_id, v.color, v.size, (v.image = i.image) as image_matches
from _img_variant i join public.product_variants v on v.product_id = i.product_id and v.color = i.color
order by v.product_id, v.color;

-- Verification 3: totals (expected ${withMain.length} products, ${variantRows.length} variants, 0 activated).
select
  (select count(*) from _img_product i join public.products p on p.id = i.id and p.image = i.image) as products_with_new_image,
  (select count(*) from _img_variant i join public.product_variants v on v.product_id = i.product_id and v.color = i.color and v.image = i.image) as variants_with_new_image,
  (select count(*) from _img_product i join public.products p on p.id = i.id and p.active) as active_now;

commit;
`;

  const rollback = `-- Rollback for 20261213000500_set_new_product_images.sql
-- GENERATED by scripts/upload-new-product-images.mjs.
-- Clears ONLY the image values that file set (exact URL match). Images changed afterwards in Admin are kept.
-- The uploaded files stay in the bucket (harmless); delete them in the Storage UI if you want.

begin;

update public.product_variants set image = null, updated_at = now()
where image in (
${variantRows.length ? variantRows.map((v) => `  ${q(url(v.file))}`).join(',\n') : "  ''"}
)
and product_id in (${[...new Set(variantRows.map((v) => v.id))].join(', ') || 'null'});

update public.products set image = null
where (id, image) in (
${withMain.map((p) => `  (${p.id}::bigint, ${q(url(p.main))})`).join(',\n')}
);

-- Verification: expected 0 rows.
select id, name, image from public.products
where id in (${withMain.map((p) => p.id).join(', ')}) and image like '%/${BUCKET}/%' and image in (
${withMain.map((p) => `  ${q(url(p.main))}`).join(',\n')}
);

commit;
`;
  writeFileSync(SQL_OUT, sql);
  writeFileSync(SQL_RB_OUT, rollback);
}

// ---------- run ----------
const totalBytes = [...files.values()].reduce((s, f) => s + f.bytes, 0);
console.log(`Mode          : ${upload ? 'UPLOAD' : 'DRY RUN (nothing is uploaded or written)'}`);
console.log(`Images folder : ${imagesDir}`);
console.log(`Bucket        : ${BUCKET}`);
console.log(`SUPABASE_URL  : ${supabaseUrl ? 'set' : 'not set'} · service key: ${serviceKey ? 'set (not shown)' : 'not set'}`);
console.log(`Products      : ${plan.length} · with main image ${plan.filter((p) => p.main).length} · flavor variant images ${plan.reduce((s, p) => s + p.variants.length, 0)}`);
console.log(`Files to use  : ${files.size} (${(totalBytes / 1024 / 1024).toFixed(1)} MB)\n`);

let existing = null;
if (supabaseUrl && serviceKey) {
  projectOrigin();
  existing = await listBucket(await makeClient());
} else if (upload) {
  fail('--upload needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment (see the header of this file).');
}

const toUpload = [];
const skipped = [];
const conflicts = [];
for (const [f, info] of files) {
  if (!existing || !existing.has(f)) toUpload.push(f);
  else if (existing.get(f) === info.bytes) skipped.push(f);
  else conflicts.push(`${f} (bucket ${existing.get(f)} bytes, local ${info.bytes} bytes)`);
}

for (const p of plan) {
  console.log(`#${p.id} ${p.name}`);
  console.log(`    products.image   <- ${p.main ?? '(none)'}`);
  for (const v of p.variants) console.log(`    variant "${v.flavor}" <- ${v.file}`);
  for (const n of p.notes) console.log(`    ! ${n}`);
}
console.log(`\nWould upload : ${toUpload.length}${existing ? '' : ' (bucket not checked: no credentials, so already-uploaded files are not detected)'}`);
console.log(`Already there: ${skipped.length}`);
if (conflicts.length) fail(`Same name already in the bucket with a different size (nothing uploaded):\n  - ${conflicts.join('\n  - ')}`);

if (!upload) {
  console.log('\nDry run finished. Nothing was uploaded and no SQL was written.');
  console.log('Database fields that --upload would prepare (in a SQL file you run yourself):');
  console.log(`  products.image for ${plan.filter((p) => p.main).length} products, product_variants.image for ${plan.reduce((s, p) => s + p.variants.length, 0)} flavor variants.`);
  // No process.exit() here: on Windows, exiting while the bucket listing's connection is closing crashes Node.
} else {
  const client = await makeClient();
  let done = 0;
  const failed = [];
  for (const f of toUpload) {
    const body = readFileSync(join(imagesDir, f));
    const { error } = await client.storage.from(BUCKET).upload(f, body, { contentType: 'image/webp', upsert: false });
    if (error) failed.push(`${f}: ${error.message}`);
    else done += 1;
    process.stdout.write(`\rUploaded ${done}/${toUpload.length}`);
  }
  console.log('');
  if (failed.length) fail(`${failed.length} upload(s) failed; no SQL written. Re-run to retry (uploaded files are skipped):\n  - ${failed.join('\n  - ')}`);

  writeSql(projectOrigin());
  console.log(`\nUploaded ${done}, skipped ${skipped.length}.`);
  console.log(`Wrote ${SQL_OUT}`);
  console.log(`Wrote ${SQL_RB_OUT}`);
  console.log('Review the SQL, then run it yourself. Nothing was changed in the database.');
}
