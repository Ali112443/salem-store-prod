# Nutrition facts — DR. Salem storefront

Two parts, in this order.

## 1. The SQL (run it first)

`nutrition-facts.sql` — run in Supabase → SQL Editor → New query → paste → Run.

What it does:
- creates `public.product_nutrition` (`product_id` → `products.id`, `data jsonb`), with a public read policy so the storefront can select it
- fills it for every product whose name matches a name in the sheet
- upserts, so running it twice changes nothing
- reads `public.products` only; price, stock, variants, images and orders are untouched

Read the three result sets it prints at the end:
1. `products_with_nutrition` — how many rows now have a panel
2. `unmatched_name` — sheet names the database spells differently; those products get nothing until the name matches
3. the list of products still without a panel

## 2. The patch

Unzip over the repo root (paths mirror the repo), then:

```bash
cd salem-store-prod
git status                      # expect 4 files: 1 new, 3 modified
npx ng build                    # or: npm run typecheck
git add -A
git commit -m "nutrition facts on the product page"
git push
```

Files:
- `src/app/nutrition.service.ts` — new; reads one product's panel, caches it, returns `null` when the table or row is missing
- `src/app/pages/product-detail/product-detail.ts` — loads the panel when the product id changes
- `src/app/pages/product-detail/product-detail.html` — renders the panel under the existing supplement-facts card
- `src/app/pages/product-detail/product-detail-facts.css` — styles for the panel

The existing card (category, package size, servings) stays as it was. A product with no panel row renders nothing extra: no empty table, no placeholder.

## What I could not do here

- I did not run `ng build` or `npm run typecheck`: this environment has no checkout of the repo and no `node_modules`.
- I did not run the SQL against your database, so the name matching is untested. That is what check 2 above is for: if it lists names, send them over and the SQL gets the corrected keys.
