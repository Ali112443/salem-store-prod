#!/usr/bin/env node
/**
 * DR. Salem Store — Offline Products & Bundles CSV Validator + SQL Generator
 * ============================================================================
 * Dependency-free Node.js script (uses only built-in node:fs, node:path).
 * - Never makes network calls and never connects to any Supabase project.
 * - Treats `image_url` strictly as REFERENCE ONLY (never fetched or emitted).
 * - Validates every product, variant size, image file, and bundle against the
 *   exact CHECK constraints and triggers in:
 *     supabase/baseline/00_baseline.sql
 *     supabase/baseline/01_supplements.sql
 * - Produces reviewable, idempotent, single-transaction SQL in:
 *     supabase/bootstrap/import-products.generated.sql
 *   ONLY when 100% of validations succeed and `--dry-run` is not set.
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';

const ALLOWED_CATEGORIES = new Set([
  'protein',
  'creatine',
  'mass gainer',
  'pre workout',
  'carb',
  'fat burner',
  'vitamins',
  'other',
]);

const CATEGORY_SUGGESTIONS = new Map([
  ['protein', 'protein'],
  ['creatine', 'creatine'],
  ['mass gainer', 'mass gainer'],
  ['mass-gainer', 'mass gainer'],
  ['pre workout', 'pre workout'],
  ['pre-workout', 'pre workout'],
  ['preworkout', 'pre workout'],
  ['carb', 'carb'],
  ['carbs', 'carb'],
  ['carbohydrate', 'carb'],
  ['carbohydrates', 'carb'],
  ['fat burner', 'fat burner'],
  ['fat-burner', 'fat burner'],
  ['fatburner', 'fat burner'],
  ['fat burners', 'fat burner'],
  ['vitamins', 'vitamins'],
  ['vitamin', 'vitamins'],
  ['multivitamin', 'vitamins'],
  ['other', 'other'],
  ['accessories', 'other'],
  ['accessory', 'other'],
]);

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);
const OVERSIZED_BYTES_THRESHOLD = 500 * 1024; // 500 KiB (512,000 bytes)
const KNOWN_BRANDS = ['Pureganic', 'Tractor', 'Strong Muscle', 'Evolve'];

function printUsage() {
  console.log(`
Usage:
  node scripts/import-products.mjs [options]

Options:
  --csv <path>               Products CSV path (default: data/products.csv)
  --bundles-csv <path>       Optional separate bundles CSV
  --bundle-items-csv <path>  Optional separate bundle items CSV
  --images-dir <path>        Optional source images folder for exact image_filename verification
  --staging-dir <path>       Git-ignored staging folder for web-safe image copies (default: staging-images)
  --mapping-out <path>       CSV mapping original_filename -> safe_filename (default: data/image-mapping.csv)
  --out <path>               Generated SQL output path (default: supabase/bootstrap/import-products.generated.sql)
  --supabase-url <https-url> Client project URL for product-images bucket links (or env SUPABASE_URL)
  --expect-counts <P,B,I>    Expected counts: products,bundles,images (default: 28,5,33; or "none")
  --dry-run                  Validate and print full report without writing SQL or copying staged files
  --help                     Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    csv: 'data/products.csv',
    bundlesCsv: '',
    bundleItemsCsv: '',
    imagesDir: '',
    stagingDir: 'staging-images',
    mappingOut: 'data/image-mapping.csv',
    out: 'supabase/bootstrap/import-products.generated.sql',
    supabaseUrl: process.env.SUPABASE_URL || '',
    expectCounts: '28,5,33',
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--csv' && argv[i + 1]) {
      opts.csv = argv[++i];
    } else if (arg === '--bundles-csv' && argv[i + 1]) {
      opts.bundlesCsv = argv[++i];
    } else if (arg === '--bundle-items-csv' && argv[i + 1]) {
      opts.bundleItemsCsv = argv[++i];
    } else if (arg === '--images-dir' && argv[i + 1]) {
      opts.imagesDir = argv[++i];
    } else if (arg === '--staging-dir' && argv[i + 1]) {
      opts.stagingDir = argv[++i];
    } else if (arg === '--mapping-out' && argv[i + 1]) {
      opts.mappingOut = argv[++i];
    } else if (arg === '--out' && argv[i + 1]) {
      opts.out = argv[++i];
    } else if (arg === '--supabase-url' && argv[i + 1]) {
      opts.supabaseUrl = argv[++i];
    } else if (arg === '--expect-counts' && argv[i + 1]) {
      opts.expectCounts = argv[++i];
    } else {
      throw new Error(`Unknown or incomplete CLI option: ${arg}`);
    }
  }
  return opts;
}

/**
 * RFC-4180 compliant CSV parser (handles UTF-8 BOM, quoted newlines, escaped "").
 */
export function parseCsv(rawText) {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unclosed double-quoted field at end of file.');
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Strip trailing completely empty lines
  while (rows.length > 0 && rows[rows.length - 1].every((cell) => cell === '')) {
    rows.pop();
  }
  if (rows.length === 0) {
    throw new Error('CSV file is empty.');
  }

  const headers = rows[0].map((h) => h.trim());
  const records = [];
  for (let r = 1; r < rows.length; r += 1) {
    const cells = rows[r];
    if (cells.every((c) => c.trim() === '')) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c += 1) {
      obj[headers[c]] = cells[c] ?? '';
    }
    records.push({ csvLine: r + 1, data: obj });
  }
  return { headers, records };
}

function csvEscape(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Dollar-quotes a SQL text literal using a tag guaranteed not to appear in `val`.
 */
export function sqlQuote(val) {
  if (val === null || val === undefined) return 'null';
  const str = String(val);
  let tag = 'q';
  let idx = 0;
  while (str.includes(`$${tag}$`)) {
    idx += 1;
    tag = `q${idx}`;
  }
  return `$${tag}$${str}$${tag}$`;
}

export function sqlTextArray(items) {
  if (!items.length) return `'{}'::text[]`;
  return `array[${items.map((item) => sqlQuote(item)).join(', ')}]::text[]`;
}

function inspectFilenameSafety(filename) {
  const flags = [];
  if (/\s/.test(filename)) flags.push('spaces');
  if (/[A-Z]/.test(filename)) flags.push('uppercase');
  if (/[^\x20-\x7E]/.test(filename)) flags.push('non-ascii');

  const ext = extname(filename).toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(ext)) {
    flags.push(`unusual-extension(${ext || 'none'})`);
  }
  const stem = filename.slice(0, filename.length - ext.length);
  if (/\.(png|jpg|jpeg|webp|avif|txt|gif|bmp)$/i.test(stem)) {
    flags.push('double-extension');
  }
  if (/[^a-z0-9._-]/.test(filename)) {
    if (!flags.includes('spaces') && !flags.includes('uppercase') && !flags.includes('non-ascii')) {
      flags.push('special-chars');
    }
  }
  return flags;
}

function makeWebSafeFilename(originalName, usedSafeNames) {
  const rawExt = extname(originalName).toLowerCase();
  const normalizedExt = rawExt === '.jpeg' ? '.jpg' : ALLOWED_IMAGE_EXTS.has(rawExt) ? rawExt : rawExt || '.bin';
  let stem = originalName.slice(0, originalName.length - rawExt.length);
  // Strip accidental repeated extension like logo.png.jpeg -> logo
  stem = stem.replace(/\.(png|jpg|jpeg|webp|avif|txt)$/i, '');
  let slug = stem
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug) slug = 'image';

  let candidate = `${slug}${normalizedExt}`;
  let counter = 2;
  while (usedSafeNames.has(candidate) && usedSafeNames.get(candidate) !== originalName) {
    candidate = `${slug}-${counter}${normalizedExt}`;
    counter += 1;
  }
  usedSafeNames.set(candidate, originalName);
  return candidate;
}

function validateSupabaseBaseUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return { ok: false, origin: '', error: 'SUPABASE_URL / --supabase-url is required when building product-images bucket URLs.' };
  if (/\s/.test(trimmed)) return { ok: false, origin: '', error: 'SUPABASE_URL must not contain whitespace.' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname.includes('.')) {
      return { ok: false, origin: '', error: 'SUPABASE_URL must be an https:// project URL (for example https://<project-ref>.supabase.co).' };
    }
    return { ok: true, origin: parsed.origin, error: null };
  } catch {
    return { ok: false, origin: '', error: 'SUPABASE_URL is not a valid URL.' };
  }
}

function isValidDbImageValue(val) {
  if (val === null || val === '') return true;
  const trimmed = String(val).trim();
  if (trimmed.length < 1 || trimmed.length > 2048) return false;
  if (/^https:\/\/\S+$/.test(trimmed)) return true;
  return (
    !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(trimmed) &&
    !trimmed.startsWith('//') &&
    /^[A-Za-z0-9/_.-]+$/.test(trimmed)
  );
}

function parseMoney(raw, label) {
  const text = String(raw ?? '').trim();
  if (!text) return { present: false, value: null, error: null };
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    return { present: true, value: null, error: `${label} "${text}" must be a positive number with at most 2 decimal places.` };
  }
  const num = Number(text);
  if (!Number.isFinite(num) || num <= 0 || num >= 10_000_000_000) {
    return { present: true, value: null, error: `${label} "${text}" must be > 0 and fit numeric(12,2).` };
  }
  return { present: true, value: Number(num.toFixed(2)), error: null };
}

function parseNumericSizes(rawSizes) {
  const text = String(rawSizes ?? '').trim();
  if (!text) {
    return { sizes: [], error: 'Missing package scoop size(s). Every product needs at least one numeric scoop count (e.g. 30 or 30,60).' };
  }
  const parts = text.split(/[|,;]/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) {
    return { sizes: [], error: 'Missing package scoop size(s).' };
  }
  const seen = new Set();
  const sizes = [];
  const bad = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part) || Number(part) < 1 || part.length > 40) {
      bad.push(part);
    } else if (!seen.has(part)) {
      seen.add(part);
      sizes.push(part);
    }
  }
  if (bad.length > 0) {
    return {
      sizes: [],
      error: `Non-numeric scoop size(s): ${bad.map((b) => `"${b}"`).join(', ')}. Use plain numeric scoop counts only (e.g. "30" or "30,60").`,
    };
  }
  return { sizes, error: null };
}

/**
 * Parses optional per-size stock column (`stock` or `size_stocks`):
 * - Single integer ("15") when product has 1 size
 * - Keyed pairs ("30:15,60:10") when product has 1+ sizes
 */
function parsePerSizeStock(rawStock, sizes) {
  const text = String(rawStock ?? '').trim();
  if (!text) return { map: null, error: null };

  const map = new Map();
  if (/^\d+$/.test(text)) {
    if (sizes.length !== 1) {
      return {
        map: null,
        error: `Single stock value "${text}" is ambiguous for multi-size product (${sizes.join(', ')}). Use "size:stock" pairs like "${sizes.map((s) => `${s}:10`).join(',')}".`,
      };
    }
    map.set(sizes[0], Number(text));
    return { map, error: null };
  }

  const pairs = text.split(/[,;|]/).map((p) => p.trim()).filter(Boolean);
  for (const pair of pairs) {
    const [k, v] = pair.split(':').map((s) => s.trim());
    if (!k || v === undefined || !/^\d+$/.test(v)) {
      return { map: null, error: `Invalid per-size stock entry "${pair}". Expected "size:integer" (e.g. "30:15,60:10").` };
    }
    if (!sizes.includes(k)) {
      return { map: null, error: `Per-size stock key "${k}" is not among declared sizes (${sizes.join(', ')}).` };
    }
    map.set(k, Number(v));
  }
  return { map, error: null };
}

/**
 * Parses optional per-size image column (`size_images`): "30:file30.jpg,60:file60.jpg"
 */
function parsePerSizeImages(rawSizeImages, sizes) {
  const text = String(rawSizeImages ?? '').trim();
  if (!text) return { map: null, error: null };

  const map = new Map();
  const pairs = text.split(/[,;|]/).map((p) => p.trim()).filter(Boolean);
  for (const pair of pairs) {
    const colonIdx = pair.indexOf(':');
    if (colonIdx <= 0) {
      return { map: null, error: `Invalid per-size image entry "${pair}". Expected "size:filename_or_https_url".` };
    }
    const sizeKey = pair.slice(0, colonIdx).trim();
    const imgVal = pair.slice(colonIdx + 1).trim();
    if (!sizes.includes(sizeKey)) {
      return { map: null, error: `Per-size image key "${sizeKey}" is not among declared sizes (${sizes.join(', ')}).` };
    }
    if (!imgVal) {
      return { map: null, error: `Empty image target for size "${sizeKey}".` };
    }
    map.set(sizeKey, imgVal);
  }
  return { map, error: null };
}

/**
 * Parses inline structured `bundle_items` cell:
 *   "Product Name|category|size|quantity;Product Name 2|category|size|quantity"
 */
function parseInlineBundleItems(rawSpec) {
  const text = String(rawSpec ?? '').trim();
  if (!text) return { items: [], error: null };
  const entries = text.split(';').map((e) => e.trim()).filter(Boolean);
  const items = [];
  for (const entry of entries) {
    const parts = entry.split('|').map((p) => p.trim());
    if (parts.length < 2 || parts.length > 4) {
      return {
        items: [],
        error: `Malformed bundle_items entry "${entry}". Expected "product_name|category|size|quantity".`,
      };
    }
    const [productName, category = '', size = '', qtyRaw = '1'] = parts;
    if (!productName) {
      return { items: [], error: `Empty product_name in bundle_items entry "${entry}".` };
    }
    if (!/^\d+$/.test(qtyRaw) || Number(qtyRaw) < 1 || Number(qtyRaw) > 20) {
      return { items: [], error: `Invalid bundle item quantity "${qtyRaw}" in "${entry}" (must be integer 1..20).` };
    }
    items.push({
      productName,
      category: category.toLowerCase(),
      size,
      quantity: Number(qtyRaw),
    });
  }
  return { items, error: null };
}

/**
 * Diagnostic-only parser for free-text `Bundle of: ...` in `size_or_flavour`
 * so dry-run on the raw spreadsheet can report item resolution & price warnings
 * without guessing SQL values.
 */
function inspectFreeTextBundleSpec(bundleName, sizeOrFlavour, rawProductRows) {
  const spec = String(sizeOrFlavour ?? '').trim();
  if (!spec.toLowerCase().startsWith('bundle of:')) {
    return { inspected: false, resolved: [], unresolved: ['No "Bundle of:" specification found'] };
  }
  const body = spec.slice('bundle of:'.length).trim();
  const clauses = body.split(';').map((c) => c.trim()).filter(Boolean);
  const leadingQtyMatch = String(bundleName).trim().match(/^(\d+)\s+/);
  const impliedQty = clauses.length === 1 && leadingQtyMatch ? Number(leadingQtyMatch[1]) : 1;

  const resolved = [];
  const unresolved = [];

  for (const clause of clauses) {
    const parenIdx = clause.indexOf('(');
    const rawProdName = (parenIdx > 0 ? clause.slice(0, parenIdx) : clause).trim();
    const parenText = parenIdx > 0 ? clause.slice(parenIdx + 1).replace(/\)$/, '').trim() : '';
    const servingMatch = parenText.match(/(\d+)\s*(?:serving|servings|scoop|scoops|surv)/i) || rawProdName.match(/(\d+)\s*surv/i);
    const extractedSize = servingMatch ? servingMatch[1] : '';

    const candidates = rawProductRows.filter(
      (p) => p.name.toLowerCase() === rawProdName.toLowerCase(),
    );
    if (candidates.length === 0) {
      unresolved.push(`"${clause}" -> no product named "${rawProdName}"`);
      continue;
    }
    let matched = candidates[0];
    if (candidates.length > 1) {
      const bySize = extractedSize
        ? candidates.filter((c) => c.rawNumericSizeHint === extractedSize)
        : [];
      if (bySize.length === 1) {
        matched = bySize[0];
      } else {
        unresolved.push(
          `"${clause}" -> matches ${candidates.length} rows named "${rawProdName}" with different prices (${candidates.map((c) => `row ${c.rowRef}: ${c.rawSizeText} @ ${c.price}`).join('; ')})`,
        );
        continue;
      }
    }
    resolved.push({
      clause,
      productName: matched.name,
      price: matched.price ?? 0,
      sizeHint: extractedSize || matched.rawNumericSizeHint || '',
      impliedQty,
      qtyAmbiguous: clauses.length === 1 && impliedQty > 1,
    });
  }

  return { inspected: true, resolved, unresolved };
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[ERROR] ${err.message}`);
    printUsage();
    process.exit(1);
  }

  if (opts.help) {
    printUsage();
    process.exit(0);
  }

  const csvPath = resolve(process.cwd(), opts.csv);
  if (!existsSync(csvPath)) {
    console.error(`[FATAL] Products CSV not found: ${csvPath}`);
    process.exit(1);
  }

  const mainCsv = parseCsv(readFileSync(csvPath, 'utf8'));
  const headersSet = new Set(mainCsv.headers);

  console.log('========================================================================');
  console.log('DR. Salem Store — Products & Bundles Import Validator');
  console.log('========================================================================');
  console.log(`CSV file       : ${opts.csv} (${mainCsv.records.length} data rows)`);
  console.log(`Columns (${String(mainCsv.headers.length).padStart(2, ' ')})   : ${mainCsv.headers.join(', ')}`);
  if (opts.imagesDir) {
    console.log(`Images folder  : ${opts.imagesDir}`);
  }
  console.log(`Mode           : ${opts.dryRun ? 'DRY-RUN (validation & diagnostics only; no SQL written)' : 'GENERATE SQL'}`);

  if (headersSet.has('image_url')) {
    console.log('[INFO] Column "image_url" present — treated strictly as REFERENCE ONLY (ignored).');
  }

  const errors = [];
  const warnings = [];

  // Split main CSV into product records vs inline bundle records
  const rawProductRecords = [];
  const rawInlineBundleRecords = [];
  for (const rec of mainCsv.records) {
    const catRaw = String(rec.data.category ?? '').trim();
    if (catRaw.toLowerCase() === 'bundle') {
      rawInlineBundleRecords.push(rec);
    } else {
      rawProductRecords.push(rec);
    }
  }

  // Optional separate bundles CSV & bundle-items CSV
  let externalBundleRecords = [];
  if (opts.bundlesCsv) {
    const bPath = resolve(process.cwd(), opts.bundlesCsv);
    if (!existsSync(bPath)) {
      errors.push(`[FILE] Bundles CSV not found: ${opts.bundlesCsv}`);
    } else {
      externalBundleRecords = parseCsv(readFileSync(bPath, 'utf8')).records;
    }
  }

  let externalBundleItemRecords = [];
  if (opts.bundleItemsCsv) {
    const biPath = resolve(process.cwd(), opts.bundleItemsCsv);
    if (!existsSync(biPath)) {
      errors.push(`[FILE] Bundle items CSV not found: ${opts.bundleItemsCsv}`);
    } else {
      externalBundleItemRecords = parseCsv(readFileSync(biPath, 'utf8')).records;
    }
  }

  const allBundleRecords = externalBundleRecords.length > 0 ? externalBundleRecords : rawInlineBundleRecords;

  // Check image folder if provided
  const usesImageFilenames =
    headersSet.has('image_filename') ||
    allBundleRecords.some((r) => 'image_filename' in r.data && String(r.data.image_filename).trim() !== '');

  let folderFiles = [];
  const folderFileSet = new Set();
  const folderLowerMap = new Map();
  const folderFileSizes = new Map();

  if (opts.imagesDir) {
    const imgDirPath = resolve(process.cwd(), opts.imagesDir);
    if (!existsSync(imgDirPath)) {
      errors.push(`[IMAGES] Images folder does not exist: ${opts.imagesDir}`);
    } else {
      const entries = readdirSync(imgDirPath, { withFileTypes: true }).filter((e) => e.isFile());
      folderFiles = entries.map((e) => e.name).sort();
      for (const fname of folderFiles) {
        folderFileSet.add(fname);
        const lower = fname.toLowerCase();
        if (!folderLowerMap.has(lower)) folderLowerMap.set(lower, []);
        folderLowerMap.get(lower).push(fname);
        folderFileSizes.set(fname, statSync(join(imgDirPath, fname)).size);
      }
    }
  } else if (usesImageFilenames) {
    warnings.push('CSV uses "image_filename" column, but --images-dir was not passed; disk existence check skipped.');
  }

  // Count target verification (default: 28 products, 5 bundles, 33 images)
  if (opts.expectCounts && opts.expectCounts.toLowerCase() !== 'none') {
    const [expProd, expBund, expImg] = opts.expectCounts.split(',').map((n) => Number(n.trim()));
    if (Number.isFinite(expProd) && rawProductRecords.length !== expProd) {
      errors.push(
        `[COUNTS] Expected ${expProd} products, but found ${rawProductRecords.length} product row(s) in ${opts.csv}.`,
      );
    }
    if (Number.isFinite(expBund) && allBundleRecords.length !== expBund) {
      errors.push(
        `[COUNTS] Expected ${expBund} bundles, but found ${allBundleRecords.length} bundle row(s).`,
      );
    }
    if (opts.imagesDir && Number.isFinite(expImg) && folderFiles.length < expImg) {
      errors.push(
        `[COUNTS] Expected at least ${expImg} image files in ${opts.imagesDir}, but found ${folderFiles.length} file(s).`,
      );
    }
  }

  // Validate SUPABASE_URL when image_filename is used
  let supabaseOrigin = '';
  if (usesImageFilenames) {
    const supCheck = validateSupabaseBaseUrl(opts.supabaseUrl);
    if (supCheck.ok) {
      supabaseOrigin = supCheck.origin;
    } else if (!opts.dryRun) {
      errors.push(`[CONFIG] ${supCheck.error}`);
    } else {
      warnings.push(`${supCheck.error} (Dry-run using placeholder https://<project-ref>.supabase.co for URL constraint preview.)`);
      supabaseOrigin = 'https://projectref.supabase.co';
    }
  }

  // Track image mappings, duplicates, missing, orphans, unsafe names, oversized
  const usedSafeNames = new Map();
  const referencedFilenames = new Map(); // filename -> first row label
  const imageMappingRows = [];
  const missingImages = [];
  const caseMismatchImages = [];
  const duplicateImageRefs = [];

  function registerAndResolveImageFilename(rawFilename, sourceType, rowLabel) {
    const fname = String(rawFilename ?? '').trim();
    if (!fname) {
      errors.push(`${rowLabel}: Missing image_filename.`);
      return { safeName: '', publicUrl: null };
    }
    if (fname.includes('/') || fname.includes('\\')) {
      errors.push(`${rowLabel}: image_filename "${fname}" must be a direct file name in one folder (no subdirectories).`);
    }

    if (referencedFilenames.has(fname)) {
      const firstRef = referencedFilenames.get(fname);
      duplicateImageRefs.push(`"${fname}" used by both ${firstRef} and ${rowLabel}`);
      errors.push(`${rowLabel}: Duplicate image_filename "${fname}" (already referenced by ${firstRef}).`);
    } else {
      referencedFilenames.set(fname, rowLabel);
    }

    const flags = inspectFilenameSafety(fname);
    const safeName = makeWebSafeFilename(fname, usedSafeNames);
    let existsExact = false;
    let sizeBytes = 0;

    if (opts.imagesDir) {
      if (folderFileSet.has(fname)) {
        existsExact = true;
        sizeBytes = folderFileSizes.get(fname) ?? 0;
      } else {
        const ciMatches = folderLowerMap.get(fname.toLowerCase()) ?? [];
        if (ciMatches.length > 0) {
          caseMismatchImages.push(`${rowLabel}: sheet has "${fname}" vs folder "${ciMatches.join(', ')}"`);
          errors.push(`${rowLabel}: Case-sensitive filename mismatch for "${fname}" (folder has "${ciMatches.join(', ')}").`);
        } else {
          missingImages.push(`${rowLabel}: "${fname}"`);
          errors.push(`${rowLabel}: Referenced image_filename "${fname}" does not exist in ${opts.imagesDir}.`);
        }
      }
    }

    imageMappingRows.push({
      sourceType,
      rowRef: rowLabel,
      originalFilename: fname,
      safeFilename: safeName,
      existsExact,
      sizeBytes,
      over500Kb: sizeBytes > OVERSIZED_BYTES_THRESHOLD,
      flags,
    });

    const publicUrl = `${supabaseOrigin}/storage/v1/object/public/product-images/${safeName}`;
    if (!isValidDbImageValue(publicUrl)) {
      errors.push(`${rowLabel}: Constructed bucket URL "${publicUrl}" violates products/bundles image CHECK constraint.`);
    }
    return { safeName, publicUrl };
  }

  // Validate product rows
  const parsedProducts = [];
  const seenNameCategory = new Map(); // "lowername||lowercat" -> array of row summaries
  const hasNumericStockCol = headersSet.has('stock') || headersSet.has('size_stocks');
  const hasPerSizeImageCol = headersSet.has('size_images');
  const brandAuditMissing = [];
  const brandCounts = new Map();

  for (const rec of rawProductRecords) {
    const d = rec.data;
    const rowIdTag = d.row ? `sheet row ${d.row} (CSV line ${rec.csvLine})` : `CSV line ${rec.csvLine}`;
    const name = String(d.name ?? d.product_name ?? '').trim();
    const rawCategory = String(d.category ?? '').trim();
    const rawPrice = d.price ?? d.price_egp ?? '';
    const rawOldPrice = d.old_price ?? d.old_price_egp ?? '';
    const description = String(d.description ?? d.short_description ?? '').trim();
    const badgeRaw = String(d.badge ?? '').trim();
    const rawSizes = d.sizes ?? d.servings_or_scoops ?? '';
    const rawBrand = String(d.brand ?? '').trim();

    if (rawBrand) {
      brandCounts.set(rawBrand, (brandCounts.get(rawBrand) ?? 0) + 1);
      const brandTokens = [rawBrand.toLowerCase(), rawBrand.toLowerCase().replace(/\s+/g, '')];
      // Also check base first word for "Tractor Nutration" -> "tractor"
      const firstWord = rawBrand.split(/\s+/)[0].toLowerCase();
      const nameLower = name.toLowerCase();
      const nameCollapsed = nameLower.replace(/\s+/g, '');
      const hasExactOrBase =
        brandTokens.some((t) => nameLower.includes(t) || nameCollapsed.includes(t)) ||
        (firstWord.length >= 4 && nameLower.includes(firstWord));
      if (!hasExactOrBase) {
        brandAuditMissing.push(`${rowIdTag}: product_name "${name}" does NOT contain brand "${rawBrand}"`);
      }
    } else {
      const matchedKnown = KNOWN_BRANDS.some((b) =>
        name.toLowerCase().replace(/\s+/g, '').includes(b.toLowerCase().replace(/\s+/g, '')),
      );
      if (!matchedKnown) {
        brandAuditMissing.push(`${rowIdTag}: product_name "${name}" does not contain a recognized brand name`);
      }
    }

    // 1. Name check: length(trim(name)) between 1 and 160
    if (name.length < 1 || name.length > 160) {
      errors.push(`${rowIdTag}: Product name length (${name.length}) must be between 1 and 160 characters.`);
    }

    // 2. Category check: strictly one of the 5 lowercase canonical categories
    if (!ALLOWED_CATEGORIES.has(rawCategory)) {
      const suggestion = CATEGORY_SUGGESTIONS.get(rawCategory.toLowerCase());
      const hint = suggestion
        ? ` (did you mean lowercase "${suggestion}"?)`
        : ` (unmapped category; allowed lowercase values: ${[...ALLOWED_CATEGORIES].join(', ')})`;
      errors.push(`${rowIdTag} ("${name}"): Invalid category "${rawCategory}"${hint}.`);
    }

    // 3. Price & old_price checks
    const priceRes = parseMoney(rawPrice, 'price');
    if (!priceRes.present) {
      errors.push(`${rowIdTag} ("${name}"): Missing price.`);
    } else if (priceRes.error) {
      errors.push(`${rowIdTag} ("${name}"): ${priceRes.error}`);
    }

    const oldPriceRes = parseMoney(rawOldPrice, 'old_price');
    if (oldPriceRes.error) {
      errors.push(`${rowIdTag} ("${name}"): ${oldPriceRes.error}`);
    } else if (
      oldPriceRes.present &&
      priceRes.value !== null &&
      oldPriceRes.value !== null &&
      oldPriceRes.value <= priceRes.value
    ) {
      errors.push(
        `${rowIdTag} ("${name}"): old_price (${oldPriceRes.value}) must be strictly greater than price (${priceRes.value}).`,
      );
    }

    // 4. Description length check (<= 2000)
    if (description.length > 2000) {
      errors.push(`${rowIdTag} ("${name}"): Description length (${description.length}) exceeds 2000 characters.`);
    }

    // 5. Sizes check (numeric scoop counts)
    const sizesRes = parseNumericSizes(rawSizes);
    if (sizesRes.error) {
      errors.push(`${rowIdTag} ("${name}"): ${sizesRes.error}`);
    }

    // 6. Image resolution
    let imageSqlVal = null;
    if ('image_filename' in d && String(d.image_filename ?? '').trim() !== '') {
      const resolvedImg = registerAndResolveImageFilename(d.image_filename, 'product', `${rowIdTag} ("${name}")`);
      imageSqlVal = resolvedImg.publicUrl;
    } else if ('image_filename' in d && !('image' in d)) {
      errors.push(`${rowIdTag} ("${name}"): Empty image_filename.`);
    } else {
      const directImg = String(d.image ?? '').trim();
      if (directImg) {
        if (!/^https:\/\/\S+$/.test(directImg) || directImg.length > 2048) {
          errors.push(`${rowIdTag} ("${name}"): image "${directImg}" must be an https:// URL (max 2048 chars) or empty.`);
        } else {
          imageSqlVal = directImg;
        }
      }
    }

    // 7. Optional per-size stock & per-size image
    let stockMap = null;
    if (hasNumericStockCol && sizesRes.sizes.length > 0) {
      const rawStk = d.size_stocks ?? d.stock ?? '';
      const stkRes = parsePerSizeStock(rawStk, sizesRes.sizes);
      if (stkRes.error) {
        errors.push(`${rowIdTag} ("${name}"): ${stkRes.error}`);
      } else {
        stockMap = stkRes.map;
      }
    }

    let sizeImageMap = null;
    if (hasPerSizeImageCol && sizesRes.sizes.length > 0) {
      const siRes = parsePerSizeImages(d.size_images ?? '', sizesRes.sizes);
      if (siRes.error) {
        errors.push(`${rowIdTag} ("${name}"): ${siRes.error}`);
      } else if (siRes.map) {
        sizeImageMap = new Map();
        for (const [sz, target] of siRes.map.entries()) {
          if (/^https:\/\/\S+$/.test(target)) {
            sizeImageMap.set(sz, target);
          } else {
            const r = registerAndResolveImageFilename(target, 'variant', `${rowIdTag} ("${name}" size ${sz})`);
            sizeImageMap.set(sz, r.publicUrl);
          }
        }
      }
    }

    const activeRaw = String(d.active ?? 'true').trim().toLowerCase();
    const active = activeRaw !== 'false' && activeRaw !== '0' && activeRaw !== 'no';
    const badge =
      badgeRaw ||
      (oldPriceRes.value !== null && priceRes.value !== null && oldPriceRes.value > priceRes.value
        ? 'Offer'
        : null);

    const hintMatch = String(rawSizes).match(/(\d+)/);
    const entry = {
      rowRef: rowIdTag,
      name,
      category: rawCategory,
      normalizedCategoryHint: CATEGORY_SUGGESTIONS.get(rawCategory.toLowerCase()) || rawCategory.toLowerCase(),
      price: priceRes.value,
      oldPrice: oldPriceRes.value,
      description,
      badge,
      image: imageSqlVal,
      sizes: sizesRes.sizes,
      rawSizeText: String(rawSizes ?? '').trim(),
      rawNumericSizeHint: hintMatch ? hintMatch[1] : '',
      stockMap,
      sizeImageMap,
      active,
    };
    parsedProducts.push(entry);

    const dupKey = `${name.toLowerCase()}||${entry.normalizedCategoryHint}`;
    if (!seenNameCategory.has(dupKey)) seenNameCategory.set(dupKey, []);
    seenNameCategory.get(dupKey).push(entry);
  }

  // Flag duplicate (name, category) rows within the same CSV!
  const duplicateProductGroups = [];
  for (const [, group] of seenNameCategory.entries()) {
    if (group.length > 1) {
      const summary = `"${group[0].name}" (${group[0].category}) appears ${group.length} times with separate prices/sizes: ${group
        .map((g) => `${g.rowRef} [${g.rawSizeText || 'no size'} @ ${g.price ?? '?'}]`)
        .join('; ')}`;
      duplicateProductGroups.push(summary);
      errors.push(
        `[DUPLICATE_PRODUCT_KEY] ${summary}. public.products has one price per (name, category) row; either give each size tub a distinct product name or merge same-priced sizes into one row.`,
      );
    }
  }

  if (!hasNumericStockCol) {
    warnings.push(
      'No numeric stock column ("stock" or "size_stocks") found in sheet. Variants created by sync_product_variants start at stock = 0 (available = false) and are UNAVAILABLE to customers until stock is entered (do not confuse boolean in_stock=Yes/No with numeric stock).',
    );
  }

  // Group external bundle items by bundle_name (case-insensitive)
  const extItemsByBundle = new Map();
  for (const biRec of externalBundleItemRecords) {
    const bd = biRec.data;
    const biLabel = `bundle-items CSV line ${biRec.csvLine}`;
    const bName = String(bd.bundle_name ?? '').trim();
    const pName = String(bd.product_name ?? '').trim();
    const pCat = String(bd.category ?? '').trim().toLowerCase();
    const pSize = String(bd.size ?? '').trim();
    const qtyRaw = String(bd.quantity ?? '1').trim();
    const sortRaw = String(bd.sort_order ?? '').trim();

    if (!bName || !pName) {
      errors.push(`${biLabel}: bundle_name and product_name are required.`);
      continue;
    }
    if (pSize && (!/^\d+$/.test(pSize) || pSize.length > 40)) {
      errors.push(`${biLabel}: bundle item size "${pSize}" must be empty or a numeric scoop count.`);
      continue;
    }
    if (!/^\d+$/.test(qtyRaw) || Number(qtyRaw) < 1 || Number(qtyRaw) > 20) {
      errors.push(`${biLabel}: quantity "${qtyRaw}" must be an integer between 1 and 20.`);
      continue;
    }
    const key = bName.toLowerCase();
    if (!extItemsByBundle.has(key)) extItemsByBundle.set(key, []);
    extItemsByBundle.get(key).push({
      lineLabel: biLabel,
      productName: pName,
      category: pCat,
      size: pSize,
      quantity: Number(qtyRaw),
      sortOrder: sortRaw && /^-?\d+$/.test(sortRaw) ? Number(sortRaw) : null,
    });
  }

  // Validate bundle rows
  const parsedBundles = [];
  const seenBundleNames = new Set();
  const freeTextBundleDiagnostics = [];

  for (let bIdx = 0; bIdx < allBundleRecords.length; bIdx += 1) {
    const rec = allBundleRecords[bIdx];
    const d = rec.data;
    const rowIdTag = d.row ? `sheet row ${d.row} (CSV line ${rec.csvLine})` : `bundle CSV line ${rec.csvLine}`;
    const name = String(d.name ?? d.product_name ?? '').trim();
    const description = String(d.description ?? d.short_description ?? '').trim();
    const rawPrice = d.price ?? d.price_egp ?? '';
    const sortRaw = String(d.sort_order ?? String((bIdx + 1) * 10)).trim();
    const activeRaw = String(d.active ?? 'true').trim().toLowerCase();
    const active = activeRaw !== 'false' && activeRaw !== '0' && activeRaw !== 'no';

    if (name.length < 1 || name.length > 160) {
      errors.push(`${rowIdTag}: Bundle name length (${name.length}) must be between 1 and 160 characters.`);
    }
    if (seenBundleNames.has(name.toLowerCase())) {
      errors.push(`${rowIdTag}: Duplicate bundle name "${name}" in input.`);
    }
    seenBundleNames.add(name.toLowerCase());

    if (description.length > 2000) {
      errors.push(`${rowIdTag} ("${name}"): Bundle description length (${description.length}) exceeds 2000 characters.`);
    }

    const priceRes = parseMoney(rawPrice, 'bundle price');
    if (!priceRes.present) {
      errors.push(`${rowIdTag} ("${name}"): Missing bundle price.`);
    } else if (priceRes.error) {
      errors.push(`${rowIdTag} ("${name}"): ${priceRes.error}`);
    }

    let sortOrder = (bIdx + 1) * 10;
    if (!/^-?\d+$/.test(sortRaw)) {
      errors.push(`${rowIdTag} ("${name}"): sort_order "${sortRaw}" must be an integer.`);
    } else {
      sortOrder = Number(sortRaw);
      if (sortOrder < -10000 || sortOrder > 100000) {
        errors.push(`${rowIdTag} ("${name}"): sort_order (${sortOrder}) must be between -10000 and 100000.`);
      }
    }

    let imageSqlVal = null;
    if ('image_filename' in d && String(d.image_filename ?? '').trim() !== '') {
      const resolvedImg = registerAndResolveImageFilename(d.image_filename, 'bundle', `${rowIdTag} (bundle "${name}")`);
      imageSqlVal = resolvedImg.publicUrl;
    } else if ('image' in d && String(d.image ?? '').trim() !== '') {
      const directImg = String(d.image).trim();
      if (!isValidDbImageValue(directImg) || !/^https:\/\/\S+$/.test(directImg)) {
        errors.push(`${rowIdTag} (bundle "${name}"): image "${directImg}" must be a valid https:// URL.`);
      } else {
        imageSqlVal = directImg;
      }
    }

    // Resolve bundle items from --bundle-items-csv or inline bundle_items column
    let candidateItems = extItemsByBundle.get(name.toLowerCase()) ?? [];
    if (!candidateItems.length && 'bundle_items' in d && String(d.bundle_items ?? '').trim() !== '') {
      const inlineRes = parseInlineBundleItems(d.bundle_items);
      if (inlineRes.error) {
        errors.push(`${rowIdTag} (bundle "${name}"): ${inlineRes.error}`);
      } else {
        candidateItems = inlineRes.items.map((it, idx) => ({
          ...it,
          lineLabel: rowIdTag,
          sortOrder: idx + 1,
        }));
      }
    }

    if (!candidateItems.length) {
      // Inspect free-text size_or_flavour for diagnostic report without guessing SQL
      const diag = inspectFreeTextBundleSpec(name, d.size_or_flavour, parsedProducts);
      freeTextBundleDiagnostics.push({ rowIdTag, name, price: priceRes.value, diag });
      if (diag.inspected && priceRes.value !== null && diag.resolved.length > 0 && diag.unresolved.length === 0) {
        const estSum = diag.resolved.reduce((acc, r) => acc + r.price * r.impliedQty, 0);
        if (priceRes.value > estSum) {
          warnings.push(
            `${rowIdTag} (bundle "${name}"): Bundle price (${priceRes.value}) is higher than the sum of its detected item(s) (${estSum}).`,
          );
        }
      }
      errors.push(
        `${rowIdTag} (bundle "${name}"): Missing structured bundle items. Provide --bundle-items-csv (bundle_name,product_name,category,size,quantity) or a "bundle_items" column so product, size, and quantity are resolved without guessing.`,
      );
      continue;
    }

    // Validate each structured bundle item against parsedProducts
    const resolvedItems = [];
    const seenItemKeys = new Set();
    let itemsRegularSum = 0;

    for (let i = 0; i < candidateItems.length; i += 1) {
      const item = candidateItems[i];
      const matches = parsedProducts.filter((p) => {
        if (p.name.toLowerCase() !== item.productName.toLowerCase()) return false;
        if (item.category && p.category.toLowerCase() !== item.category.toLowerCase()) return false;
        return true;
      });

      if (matches.length === 0) {
        errors.push(
          `${rowIdTag} (bundle "${name}"): Unresolved bundle item "${item.productName}"${item.category ? ` [category="${item.category}"]` : ''} — product not found in products sheet.`,
        );
        continue;
      }
      if (matches.length > 1) {
        errors.push(
          `${rowIdTag} (bundle "${name}"): Ambiguous bundle item "${item.productName}" matches ${matches.length} product rows; specify unique product_name + category.`,
        );
        continue;
      }

      const targetProd = matches[0];
      if (item.size && !targetProd.sizes.includes(item.size)) {
        errors.push(
          `${rowIdTag} (bundle "${name}"): Bundle item "${targetProd.name}" requests size "${item.size}", which is not in product sizes (${targetProd.sizes.join(', ') || 'none'}).`,
        );
        continue;
      }

      const uniqKey = `${targetProd.name.toLowerCase()}||${targetProd.category}||${item.size || 'NULL'}`;
      if (seenItemKeys.has(uniqKey)) {
        errors.push(
          `${rowIdTag} (bundle "${name}"): Duplicate bundle item (${targetProd.name}, size=${item.size || 'any'}) violates spider_store_bundle_items_bundle_product_variant_uidx.`,
        );
        continue;
      }
      seenItemKeys.add(uniqKey);

      itemsRegularSum += (targetProd.price ?? 0) * item.quantity;
      resolvedItems.push({
        productName: targetProd.name,
        productCategory: targetProd.category,
        size: item.size || null,
        quantity: item.quantity,
        sortOrder: item.sortOrder ?? i + 1,
      });
    }

    if (priceRes.value !== null && resolvedItems.length === candidateItems.length && itemsRegularSum > 0) {
      if (priceRes.value > itemsRegularSum) {
        warnings.push(
          `${rowIdTag} (bundle "${name}"): Bundle price (${priceRes.value}) is higher than the sum of its included items (${itemsRegularSum}).`,
        );
      }
    }

    parsedBundles.push({
      rowRef: rowIdTag,
      name,
      description,
      image: imageSqlVal,
      price: priceRes.value,
      active,
      sortOrder,
      items: resolvedItems,
    });
  }

  // Check for orphan / unreferenced files, unsafe names, and oversized files in --images-dir
  const orphanFiles = [];
  const folderUnsafeFiles = [];
  const oversizedFiles = [];

  if (opts.imagesDir && folderFiles.length > 0) {
    for (const fname of folderFiles) {
      const sz = folderFileSizes.get(fname) ?? 0;
      const flags = inspectFilenameSafety(fname);
      if (flags.length > 0) {
        folderUnsafeFiles.push({ fname, flags, sz });
      }
      if (sz > OVERSIZED_BYTES_THRESHOLD) {
        oversizedFiles.push({ fname, sz });
      }
      if (!referencedFilenames.has(fname)) {
        orphanFiles.push({ fname, sz });
        imageMappingRows.push({
          sourceType: 'folder_orphan',
          rowRef: opts.imagesDir,
          originalFilename: fname,
          safeFilename: makeWebSafeFilename(fname, usedSafeNames),
          existsExact: true,
          sizeBytes: sz,
          over500Kb: sz > OVERSIZED_BYTES_THRESHOLD,
          flags,
        });
      }
    }
    if (opts.expectCounts && opts.expectCounts.toLowerCase() !== 'none') {
      const [, , expImg] = opts.expectCounts.split(',').map((n) => Number(n.trim()));
      const exactMatched = imageMappingRows.filter((m) => m.sourceType !== 'folder_orphan' && m.existsExact).length;
      if (Number.isFinite(expImg) && exactMatched !== expImg) {
        errors.push(
          `[COUNTS] Expected ${expImg} matched image_filename files in ${opts.imagesDir}, but matched ${exactMatched}.`,
        );
      }
    }
    if (orphanFiles.length > 0) {
      warnings.push(
        `Found ${orphanFiles.length} unreferenced extra file(s) in ${opts.imagesDir} (ignored and NOT staged): ${orphanFiles
          .slice(0, 5)
          .map((o) => `"${o.fname}"`)
          .join(', ')}${orphanFiles.length > 5 ? ` ... (+${orphanFiles.length - 5} more)` : ''}.`,
      );
    }
  }

  // Print structured diagnostic summary
  console.log('\n--- Summary Counts ---');
  console.log(`Products in sheet : ${rawProductRecords.length}`);
  if (brandCounts.size > 0) {
    console.log(
      `Brands breakdown  : ${[...brandCounts.entries()].map(([b, n]) => `${b}: ${n}`).join(', ')}`,
    );
  }
  console.log(`Bundles in sheet  : ${allBundleRecords.length}`);
  if (opts.imagesDir) {
    const csvImgRows = imageMappingRows.filter((m) => m.sourceType !== 'folder_orphan');
    console.log(`Files in folder   : ${folderFiles.length}`);
    console.log(`Exact matches     : ${csvImgRows.filter((m) => m.existsExact).length} / ${csvImgRows.length}`);
    console.log(`Missing files     : ${missingImages.length}`);
    console.log(`Orphan files      : ${orphanFiles.length}`);
    console.log(`Unsafe file names : ${folderUnsafeFiles.length} in folder, ${csvImgRows.filter((m) => m.flags.length > 0).length} in CSV`);
    console.log(`Images > 500 KiB  : ${oversizedFiles.length}`);
  }

  if (oversizedFiles.length > 0) {
    console.log('\n--- Oversized Files (> 500 KiB) ---');
    for (const ov of oversizedFiles) {
      console.log(`  - ${ov.fname}: ${(ov.sz / 1024).toFixed(1)} KiB (${ov.sz} bytes) — convert copy to WebP (quality 82, max 1200px) before upload; keep original untouched.`);
    }
  }

  if (folderUnsafeFiles.length > 0) {
    console.log('\n--- Unsafe File Names in Folder ---');
    for (const uf of folderUnsafeFiles) {
      console.log(`  - "${uf.fname}" [${uf.flags.join(', ')}]`);
    }
  }

  if (brandAuditMissing.length > 0) {
    console.log('\n--- Product Names Missing Explicit Brand Name ---');
    for (const bm of brandAuditMissing) {
      console.log(`  - ${bm}`);
    }
  }

  if (freeTextBundleDiagnostics.length > 0) {
    console.log('\n--- Free-Text Bundle Item Inspection (Diagnostic Only) ---');
    for (const fb of freeTextBundleDiagnostics) {
      if (fb.diag.unresolved.length > 0) {
        console.log(`  - ${fb.rowIdTag} ("${fb.name}"): UNRESOLVED -> ${fb.diag.unresolved.join(' | ')}`);
      } else {
        const detail = fb.diag.resolved
          .map((r) => `${r.impliedQty}x ${r.productName} (${r.sizeHint || '?'} scoops @ ${r.price})${r.qtyAmbiguous ? ' [qty inferred from title!]' : ''}`)
          .join(' + ');
        console.log(`  - ${fb.rowIdTag} ("${fb.name}", price ${fb.price}): detected ${detail}`);
      }
    }
  }

  if (warnings.length > 0) {
    console.log(`\n--- Warnings (${warnings.length}) ---`);
    for (const w of warnings) {
      console.log(`  [WARN] ${w}`);
    }
  }

  // Write image mapping CSV (git-ignored data/image-mapping.csv by default) so unsafe -> web-safe mappings are always reviewable
  if (imageMappingRows.length > 0 && opts.mappingOut) {
    const mapPath = resolve(process.cwd(), opts.mappingOut);
    mkdirSync(resolve(mapPath, '..'), { recursive: true });
    const csvLines = [
      'source_type,row_ref,original_filename,safe_filename,exists_exact,size_bytes,over_500kb,flags',
      ...imageMappingRows.map((m) =>
        [
          m.sourceType,
          m.rowRef,
          m.originalFilename,
          m.safeFilename,
          m.existsExact ? 'true' : 'false',
          m.sizeBytes,
          m.over500Kb ? 'true' : 'false',
          m.flags.join('|'),
        ]
          .map(csvEscape)
          .join(','),
      ),
    ];
    writeFileSync(mapPath, `${csvLines.join('\n')}\n`, 'utf8');
    console.log(`\n[OK] Wrote image filename mapping CSV: ${opts.mappingOut}`);
  }

  if (errors.length > 0) {
    console.log(`\n--- Validation Errors (${errors.length}) ---`);
    for (const err of errors) {
      console.log(`  [ERR] ${err}`);
    }
    console.log('\n[ABORTED] Validation failed. No SQL file was generated.');
    process.exit(1);
  }

  if (opts.dryRun) {
    console.log('\n[PASS] Dry-run validation succeeded with 0 errors. (No SQL or staged copies written in --dry-run mode.)');
    process.exit(0);
  }

  // Copy matched images to git-ignored staging folder using web-safe filenames (never move/modify originals!)
  if (opts.imagesDir && imageMappingRows.length > 0) {
    const srcDir = resolve(process.cwd(), opts.imagesDir);
    const stageDir = resolve(process.cwd(), opts.stagingDir);
    mkdirSync(stageDir, { recursive: true });
    for (const m of imageMappingRows) {
      if (m.sourceType === 'folder_orphan') continue;
      copyFileSync(join(srcDir, m.originalFilename), join(stageDir, m.safeFilename));
    }
    console.log(`[OK] Copied ${imageMappingRows.length} image(s) to staging folder: ${opts.stagingDir}`);
  }

  // Generate reviewable, idempotent, single-transaction SQL
  const sqlLines = [];
  sqlLines.push('-- ============================================================================');
  sqlLines.push('-- DR. Salem Store — Generated Products & Bundles Import (Review Before Running)');
  sqlLines.push('-- ============================================================================');
  sqlLines.push(`-- Source CSV     : ${basename(csvPath)}`);
  sqlLines.push(`-- Products count : ${parsedProducts.length}`);
  sqlLines.push(`-- Bundles count  : ${parsedBundles.length}`);
  sqlLines.push('--');
  sqlLines.push('-- Run in the Supabase SQL Editor AFTER:');
  sqlLines.push('--   1. supabase/baseline/00_baseline.sql');
  sqlLines.push('--   2. supabase/baseline/01_supplements.sql');
  sqlLines.push('--   3. Uploading staged images into the public `product-images` Storage bucket');
  sqlLines.push('--');
  sqlLines.push('-- Guarantees:');
  sqlLines.push('--   - Single atomic transaction (BEGIN ... COMMIT)');
  sqlLines.push('--   - Normal INSERT statements so sync_product_variants & log_admin_audit run');
  sqlLines.push("--   - Variants receive the neutral 'Standard' color automatically");
  sqlLines.push('--   - Idempotent: skips existing (name, category) products and existing bundles');
  sqlLines.push('--   - Resolves bundle item product_id & variant_id dynamically inside SQL');
  sqlLines.push('-- ============================================================================');
  sqlLines.push('');
  sqlLines.push('begin;');
  sqlLines.push('');
  sqlLines.push('-- ============================================================================');
  sqlLines.push('-- 1. PRODUCTS');
  sqlLines.push('-- ============================================================================');

  for (const prod of parsedProducts) {
    const qName = sqlQuote(prod.name);
    const qCat = sqlQuote(prod.category);
    const qDesc = sqlQuote(prod.description);
    const qImg = prod.image !== null ? sqlQuote(prod.image) : 'null';
    const qBadge = prod.badge !== null ? sqlQuote(prod.badge) : 'null';
    const qPrice = prod.price.toFixed(2);
    const qOldPrice = prod.oldPrice !== null ? prod.oldPrice.toFixed(2) : 'null';
    const qSizes = sqlTextArray(prod.sizes);
    const qActive = prod.active ? 'true' : 'false';

    sqlLines.push('');
    sqlLines.push(`-- Product: ${prod.name.replace(/[\r\n]+/g, ' ')} (${prod.category})`);
    sqlLines.push('do $$');
    sqlLines.push('begin');
    sqlLines.push('  if exists (');
    sqlLines.push('    select 1 from public.products p');
    sqlLines.push(`    where lower(trim(p.name)) = lower(trim(${qName}))`);
    sqlLines.push(`      and lower(trim(p.category)) = lower(trim(${qCat}))`);
    sqlLines.push('  ) then');
    sqlLines.push(`    raise notice 'Skipping existing product: % (%)', ${qName}, ${qCat};`);
    sqlLines.push('  end if;');
    sqlLines.push('end $$;');

    sqlLines.push('insert into public.products (');
    sqlLines.push('  name, category, price, old_price, image, badge, description, colors, sizes, active');
    sqlLines.push(')');
    sqlLines.push('select');
    sqlLines.push(`  ${qName},`);
    sqlLines.push(`  ${qCat},`);
    sqlLines.push(`  ${qPrice},`);
    sqlLines.push(`  ${qOldPrice},`);
    sqlLines.push(`  ${qImg},`);
    sqlLines.push(`  ${qBadge},`);
    sqlLines.push(`  ${qDesc},`);
    sqlLines.push(`  array['Standard']::text[],`);
    sqlLines.push(`  ${qSizes},`);
    sqlLines.push(`  ${qActive}`);
    sqlLines.push('where not exists (');
    sqlLines.push('  select 1 from public.products p');
    sqlLines.push(`  where lower(trim(p.name)) = lower(trim(${qName}))`);
    sqlLines.push(`    and lower(trim(p.category)) = lower(trim(${qCat}))`);
    sqlLines.push(');');

    if (prod.stockMap && prod.stockMap.size > 0) {
      for (const [sz, stk] of prod.stockMap.entries()) {
        if (stk > 0) {
          sqlLines.push('update public.product_variants pv');
          sqlLines.push(`set stock = ${stk}, updated_at = now()`);
          sqlLines.push('from public.products p');
          sqlLines.push('where pv.product_id = p.id');
          sqlLines.push(`  and lower(trim(p.name)) = lower(trim(${qName}))`);
          sqlLines.push(`  and lower(trim(p.category)) = lower(trim(${qCat}))`);
          sqlLines.push(`  and pv.size = ${sqlQuote(sz)}`);
          sqlLines.push(`  and pv.color = 'Standard'`);
          sqlLines.push('  and pv.stock = 0;');
        }
      }
    }

    if (prod.sizeImageMap && prod.sizeImageMap.size > 0) {
      for (const [sz, sImg] of prod.sizeImageMap.entries()) {
        sqlLines.push('update public.product_variants pv');
        sqlLines.push(`set image = ${sqlQuote(sImg)}, updated_at = now()`);
        sqlLines.push('from public.products p');
        sqlLines.push('where pv.product_id = p.id');
        sqlLines.push(`  and lower(trim(p.name)) = lower(trim(${qName}))`);
        sqlLines.push(`  and lower(trim(p.category)) = lower(trim(${qCat}))`);
        sqlLines.push(`  and pv.size = ${sqlQuote(sz)}`);
        sqlLines.push(`  and pv.color = 'Standard'`);
        sqlLines.push('  and pv.image is null;');
      }
    }
  }

  if (parsedBundles.length > 0) {
    sqlLines.push('');
    sqlLines.push('-- ============================================================================');
    sqlLines.push('-- 2. BUNDLES & BUNDLE ITEMS (Dynamic product_id & variant_id Resolution)');
    sqlLines.push('-- ============================================================================');

    for (const bundle of parsedBundles) {
      const qBName = sqlQuote(bundle.name);
      const qBDesc = sqlQuote(bundle.description);
      const qBImg = bundle.image !== null ? sqlQuote(bundle.image) : 'null';
      const qBPrice = bundle.price.toFixed(2);
      const qBActive = bundle.active ? 'true' : 'false';

      sqlLines.push('');
      sqlLines.push(`-- Bundle: ${bundle.name.replace(/[\r\n]+/g, ' ')}`);
      sqlLines.push('do $$');
      sqlLines.push('begin');
      sqlLines.push('  if exists (');
      sqlLines.push('    select 1 from public.spider_store_bundles b');
      sqlLines.push(`    where lower(trim(b.name)) = lower(trim(${qBName}))`);
      sqlLines.push('  ) then');
      sqlLines.push(`    raise notice 'Skipping existing bundle: %', ${qBName};`);
      sqlLines.push('  end if;');
      sqlLines.push('end $$;');

      sqlLines.push('insert into public.spider_store_bundles (');
      sqlLines.push('  name, description, image, price, active, sort_order');
      sqlLines.push(')');
      sqlLines.push('select');
      sqlLines.push(`  ${qBName},`);
      sqlLines.push(`  ${qBDesc},`);
      sqlLines.push(`  ${qBImg},`);
      sqlLines.push(`  ${qBPrice},`);
      sqlLines.push(`  ${qBActive},`);
      sqlLines.push(`  ${bundle.sortOrder}`);
      sqlLines.push('where not exists (');
      sqlLines.push('  select 1 from public.spider_store_bundles b');
      sqlLines.push(`  where lower(trim(b.name)) = lower(trim(${qBName}))`);
      sqlLines.push(');');

      for (const item of bundle.items) {
        const qPName = sqlQuote(item.productName);
        const qPCat = sqlQuote(item.productCategory);
        const qPSize = item.size !== null ? sqlQuote(item.size) : null;

        // Guard inside SQL transaction ensuring target product (and variant when size is set) resolves unambiguously
        sqlLines.push('do $$');
        sqlLines.push('declare');
        sqlLines.push('  v_pid bigint;');
        sqlLines.push('  v_vid bigint;');
        sqlLines.push('begin');
        sqlLines.push('  select p.id into strict v_pid');
        sqlLines.push('  from public.products p');
        sqlLines.push(`  where lower(trim(p.name)) = lower(trim(${qPName}))`);
        sqlLines.push(`    and lower(trim(p.category)) = lower(trim(${qPCat}));`);
        if (qPSize !== null) {
          sqlLines.push('  select pv.id into strict v_vid');
          sqlLines.push('  from public.product_variants pv');
          sqlLines.push('  where pv.product_id = v_pid');
          sqlLines.push(`    and pv.size = ${qPSize}`);
          sqlLines.push(`    and pv.color = 'Standard';`);
        }
        sqlLines.push('end $$;');

        sqlLines.push('insert into public.spider_store_bundle_items (');
        sqlLines.push('  bundle_id, product_id, variant_id, quantity, sort_order');
        sqlLines.push(')');
        sqlLines.push('select');
        sqlLines.push('  b.id,');
        sqlLines.push('  p.id,');
        sqlLines.push(qPSize !== null ? '  pv.id,' : '  null::bigint,');
        sqlLines.push(`  ${item.quantity},`);
        sqlLines.push(`  ${item.sortOrder}`);
        sqlLines.push('from public.spider_store_bundles b');
        sqlLines.push('join public.products p');
        sqlLines.push(`  on lower(trim(p.name)) = lower(trim(${qPName}))`);
        sqlLines.push(` and lower(trim(p.category)) = lower(trim(${qPCat}))`);
        if (qPSize !== null) {
          sqlLines.push('join public.product_variants pv');
          sqlLines.push('  on pv.product_id = p.id');
          sqlLines.push(` and pv.size = ${qPSize}`);
          sqlLines.push(` and pv.color = 'Standard'`);
        }
        sqlLines.push(`where lower(trim(b.name)) = lower(trim(${qBName}))`);
        sqlLines.push('  and not exists (');
        sqlLines.push('    select 1 from public.spider_store_bundle_items bi');
        sqlLines.push('    where bi.bundle_id = b.id');
        sqlLines.push('      and bi.product_id = p.id');
        sqlLines.push(
          qPSize !== null
            ? '      and coalesce(bi.variant_id, 0) = coalesce(pv.id, 0)'
            : '      and coalesce(bi.variant_id, 0) = 0',
        );
        sqlLines.push('  );');
      }
    }
  }

  sqlLines.push('');
  sqlLines.push('commit;');
  sqlLines.push('');

  const outPath = resolve(process.cwd(), opts.out);
  mkdirSync(resolve(outPath, '..'), { recursive: true });
  writeFileSync(outPath, sqlLines.join('\n'), 'utf8');
  console.log(`\n[SUCCESS] Generated reviewable SQL file: ${opts.out}`);
}

const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (invokedDirectly) {
  main();
}
