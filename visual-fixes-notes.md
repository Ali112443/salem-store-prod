# DR. Salem Store: visual fixes and the WhatsApp redirect

Patch built against the current default branch of `Ali112443/salem-store-prod`
(files read on 8 Dec 2026, around 18:20 EET).

## Apply

```
git checkout -b visual-fixes
git apply visual-fixes.patch
npm run build
```

The patch changes CSS and one TypeScript file. It was checked with
`git apply --check` against the current files, but I could not run `ng build`
(I have no write access to the repo), so the build is the first thing to run.

## What it changes

1. **Duplicate Checkout button on mobile**
   `src/app/pages/cart/cart.css` and `src/app/checkout/checkout.css`: under
   880px the button inside the summary card is hidden, so the sticky bottom
   bar is the only one. The same rule covers "Place order" on the checkout page.

2. **Light mode header and footer**
   `src/styles.css`: the light theme header and footer tokens become light
   (white header, cream footer, dark text). The dark theme is untouched.
   `src/app/layout/header/header.css`: the header, the category bar and the
   header search box use those tokens instead of hardcoded `#000000` and white.
   `src/app/pages/footer/footer.css`: brand name, link hover and gold accents
   use tokens (gold-700 in light, for contrast).

3. **Grey seam under the hero in light mode**
   `src/styles.css` and `src/app/pages/home/home.css`: new `--hero-edge` token.
   In light mode the hero now fades to black instead of fading black into the
   cream page, which is what produced the grey band.

4. **Card titles cut mid-word**
   `src/app/pages/home/home.css`: `.card-title` goes from 2 lines to 3 and gets
   `overflow-wrap: break-word`. Names like "Tractor Nutrition Citrulline
   Malate - 80 Scoops" now show in full instead of ending in "Malat...".

5. **Heavy images**
   Copy `brand-logo-128.png` over `public/brand/logo.png` (512px, 136 KB
   becomes 128px, 11.7 KB) and `brand-splash-logo.png` over
   `public/brand/splash-logo.png` (959px, 888 KB becomes 157 KB). Same file
   names, so no code change. WebP would take the splash to about 45 KB if he
   wants to change the path in `src/app/supplement-catalog.ts`.

6. **WhatsApp after placing an order**
   `src/app/checkout/checkout.ts`: new constant at the top of the file,
   `const STORE_WHATSAPP_NUMBER = '201019113718';`. Once the order is saved the
   browser goes straight to `wa.me` with the order details already typed out.
   Nothing is added before that step. The order confirmation panel stays as the
   fallback for when the number is empty. On a desktop it opens WhatsApp Web.

## The casing, which is not in the patch

The header shows "Dr. Salem Store" because that is the store name in the admin
settings, while the hero artwork, `index.html` and the manifest all say
"DR. Salem Store". The artwork is an image and cannot be edited, so the fix is
one field in the admin: store name, change it to "DR. Salem Store". No code
change needed.

## The struck-through old price

I could not reproduce cream on white. On the live site the old price computes
to `#5c5952` on a white card in light mode, measured in the browser, on both
the catalog cards and the product page. If it still looks cream, it is most
likely a cached stylesheet.

## Screenshots

In `shots/`. Every BEFORE is the live site as it is now. Every AFTER is the
same page with only the patch CSS injected in the browser, nothing deployed.
