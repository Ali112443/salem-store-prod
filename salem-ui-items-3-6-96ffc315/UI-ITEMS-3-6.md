# تحسينات المتجر — بنود ٣ و٤ و٥ و٦

الملفات دي بتتنسخ فوق الريبو زي ما هي (نفس المسارات). مفيش مكتبات جديدة، ومفيش أي تغيير في المنتجات أو الأسعار أو المحتوى.

- **٣ quick add على كارت المنتج** — زرار دايرة صغير على صورة الكارت بيضيف أول مقاس متاح للسلة من غير ما تفتح صفحة المنتج، وبيتحول لعلامة صح خضرا لمدة ثانيتين، وزرار "Add to cart" اللي تحت بيقول "Added" في نفس اللحظة. فيه رسالة مخفية لقارئ الشاشة بتعلن الإضافة.
- **٤ بحث في الهيدر** — خانة البحث بقت ظاهرة على طول على الديسكتوب بدل أيقونة بتفتح وتقفل، وعلى الموبايل بقى فيه سطر بحث كامل تحت صف الهيدر (44px، خط 16px عشان iOS ما يعملش zoom). البحث بيروح على `/products?q=...` وبيحافظ على التصنيف المفتوح.
- **٥ فلتر وسورت ثابتين + عدد النتائج** — شريط الفلترة بيلزق فوق وهو بتعمل scroll، وجواه شيب بيعرض عدد النتائج وبيتحدث لحظيًا ("83 results") وبيكتب "Updating…" وقت التحميل. على الموبايل الشريط اتقصّر: صف تصنيفات واحد بيتسحب أفقي، وتحته البحث + العدد، وتحته السورت والسعر جنب بعض.
- **٦ جدول معلومات المكمل** — كارت "SUPPLEMENT FACTS" في صفحة المنتج، بيعرض من الداتا الموجودة أصلًا: التصنيف، حجم العلبة، وعدد الحصص (من عدد السكوبس). مفيش أي قيم تغذية مكتوبة بإيد، ولا سطر "not published yet".

## الملفات في الباكدج

| الملف | الحالة |
| --- | --- |
| `src/app/supplement-facts.ts` | جديد |
| `src/app/product-label-image.ts` | جديد (فيه ٢٥ صورة مربوطة) |
| `public/images/labels/*.jpg` | جديد (٢٥ صورة ملصق) |
| `src/app/layout/header/header.html` | معدّل |
| `src/app/layout/header/header.ts` | معدّل (سطر styleUrls) |
| `src/app/layout/header/header-ui.css` | جديد |
| `src/app/pages/home/home.html` | معدّل |
| `src/app/pages/home/home.ts` | معدّل (حالة الإضافة + styleUrls) |
| `src/app/pages/home/home-ui.css` | جديد |
| `src/app/pages/product-detail/product-detail.html` | معدّل |
| `src/app/pages/product-detail/product-detail.ts` | معدّل (صفوف الجدول + styleUrls) |
| `src/app/pages/product-detail/product-detail-facts.css` | جديد |

كل الـ CSS الجديد في ملفات منفصلة، فمفيش أي سطر اتعدّل جوه `styles.css` ولا `home.css` ولا `header.css` ولا `product-detail.css` ولا `angular.json`. يعني pass الريسبونسيف والباكدج دي مش بيتعارضوا، وأي ترتيب تركيب شغال.

## الصورة التانية: نوتريشن ليبل

**٤٥ منتج من ٨٣** فيهم صورة ملصق حقيقية متحققة، متحطّة في `public/images/labels/` ومربوطة في `src/app/product-label-image.ts`. الباقي (٣٨ منتج) لسه من غير صورة، وبيظهروا بصورة واحدة عادي.

المنتجات اللي عندها ملصق: dragon Xtreme whey blend، Evolve Whey Protein Concentrate، Muscle add protien isolate، Novogen isolate، Protein pureganic، Protien novogen، Azgard Creatine، Badass Creatine، Dragon Pharma Creatine - 133 servings، Dragon Pharma Creatine - 200 servings، Farah Secrets Creatine، Marvelous Creatine، Nexus Creatine، Platinum Creatine، Pureganic Creatine CreaPure - 60 servings، Rule One Creatine، Carb novogen 50surv، Novogen carb 25surv، Pureganic carb 30surv، Novogen mass gainer 2.7 kilo، Novogen mass gainer 5.4 kilo، Evolve pre، Tractor pre workout 60surv، Pure ganic citrulline، Black spider fat burner 100 capsule، Crea-X Creatine - 60 servings، Crea-X Creatine - 90 servings، CreaPower Creatine - 30 servings، CreaPower Creatine - 80 servings، DY pre workout، Nutrex Creatine، Premium Whey protein Concentrate، Pureganic Creatine - 100 servings، Pureganic Creatine - 30 servings، Pureganic Creatine - 60 servings، Pureganic Mass gainer 5.440 kilo، Red Rex Creatine - 30 servings، OneRaw Creatine - 100 servings، Pre ganic، Strong muscles، Tractor carb 72surv، Tractor citrulline 80surv، Tractor Nutration Creatine - 40 servings، Tractor Nutration Creatine - 80 servings، Tractor Nutration Creatine - 160 servings.

منتج "Lipo 6" سايبه من غير ملصق بالعمد: الملصق اللي معانا بتاع Lipo-6 Hers، والمتجر بيبيع Lipo-6 Black Ultra Concentrate (زي ما صورة المنتج بتاعته بتبيّن) — منتجين مختلفين.

داتا المتجر فيها ٣ أرقام غلط تستاهل تصليح: DY pre workout مكتوب ٣٠ سيرفينج والعلبة ٢٠، وPureganic Mass gainer مكتوب ٣٢ (ده عدد السكوبات، السيرفينج ١٦)، وOneRaw Creatine مكتوب ٥٠٠ جم بس العلبة الحقيقية ٣٠٠ جم (١٠٠ سيرفينج × ٣ جم).

كل منتج ممكن يكون له صورة تانية هي ضهر العلبة (النوتريشن ليبل):

- **الكارت في الكتالوج**: على الديسكتوب الصورة التانية بتظهر لما تقف بالماوس على الكارت. على الموبايل (مفيش hover) فيه زرار صغير "Label" تحت شمال الصورة بيفتحها وبيقفلها.
- **صفحة المنتج**: الصورة التانية بتدخل الجاليري كـ thumbnail تاني جنب صورة المنتج، والضغط على الصورة الكبيرة بيفتحها بحجم الشاشة (zoom) وبالضغط تاني بتقفل.
- **من غير صورة تانية**: المنتج بيفضل زي ما هو — صورة واحدة بس، مفيش زرار Label ومفيش thumbnail تاني.

### إزاي تضيف صورة

حطّ الصورة في `public/images/labels/` باسم إنجليزي صغير (مثال `lipo-6.jpg`)، وبعدين افتح `src/app/product-label-image.ts` وحط المسار جنب اسم المنتج زي ما هو في الكتالوج بالحروف الصغيرة:

```ts
export const LABEL_IMAGES: Record<string, string> = {
  'lipo 6': '/images/labels/lipo-6.jpg',
  'azgard creatine': 'https://example.com/azgard-creatine-label.jpg',
};
```

القيمة تنفع مسار جوه الريبو أو رابط صورة كامل. سيبها `''` لأي منتج لسه مرفعتلهوش صورة.

### أسماء المنتجات الـ 83 (مفاتيح جاهزة للنسخ)

```ts
export const LABEL_IMAGES: Record<string, string> = {
  'ahmed ali carb': '',
  'azgard creatine': '',
  'badass creatine': '',
  'black spider fat burner 100 capsule': '',
  'c4 pre workout': '',
  'carb novogen 50surv': '',
  'citrulline malate': '',
  'crea power citrulline': '',
  'crea-x creatine - 60 servings': '',
  'crea-x creatine - 90 servings': '',
  'creapower creatine - 30 servings': '',
  'creapower creatine - 50 servings': '',
  'creapower creatine - 80 servings': '',
  'dragon pharma creatine - 100 servings': '',
  'dragon pharma creatine - 133 servings': '',
  'dragon pharma creatine - 166 servings': '',
  'dragon pharma creatine - 200 servings': '',
  'dragon pharma creatine - 40 servings': '',
  'dragon pharma creatine - 40 servings (2)': '',
  'dragon pharma creatine - 50 servings': '',
  'dragon pharma creatine - 83 servings': '',
  'dragon xtreme whey blend': '',
  'dy creatine': '',
  'dy pre workout': '',
  'evolve pre': '',
  'evolve whey protein concentrate': '',
  'farah secrets creatine': '',
  'game gear pre workout': '',
  'game gear pre workout big size': '',
  'gold creatine': '',
  'lipo 6': '',
  'marvelous creatine': '',
  'mass muscle seed 2.290': '',
  'mass tech 16surv': '',
  'muscle add creatine - 120 servings': '',
  'muscle add creatine - 60 servings': '',
  'muscle add protein concentrate': '',
  'muscle add protien isolate': '',
  'nexus creatine': '',
  'novogen carb 25surv': '',
  'novogen isolate': '',
  'novogen mass gainer 2.7 kilo': '',
  'novogen mass gainer 5.4 kilo': '',
  'npp carb 30surv': '',
  'npp mass gainer 5.4': '',
  'npp protien isolate': '',
  'nutrex creatine': '',
  'oneraw creatine - 100 servings': '',
  'oneraw creatine - 50 servings': '',
  'platinum creatine': '',
  'pre ganic': '',
  'pre premium': '',
  'premium creatine': '',
  'premium whey protein concentrate': '',
  'protein pureganic': '',
  'protien novogen': '',
  'pure ganic citrulline': '',
  'pureganic carb 30surv': '',
  'pureganic creatine - 100 servings': '',
  'pureganic creatine - 30 servings': '',
  'pureganic creatine - 60 servings': '',
  'pureganic creatine creapure - 100 servings': '',
  'pureganic creatine creapure - 60 servings': '',
  'pureganic mass gainer 5.440 kilo': '',
  'red rex creatine - 30 servings': '',
  'red rex creatine - 60 servings': '',
  'rule one creatine': '',
  'strong muscles': '',
  'strongmuscles carb 25surv': '',
  'super muscle mass': '',
  'supplements tech mass gainer 4kilo': '',
  'tractor carb 72surv': '',
  'tractor citrulline': '',
  'tractor citrulline 80surv': '',
  'tractor nutration creatine - 160 servings': '',
  'tractor nutration creatine - 40 servings': '',
  'tractor nutration creatine - 80 servings': '',
  'tractor nutration creatine creapure - 180 servings': '',
  'tractor nutration creatine creapure - 60 servings': '',
  'tractor pre workout 60surv': '',
  'yava labs creatine': '',
  'zou protien - 25 servings': '',
  'zou protien - 50 servings': '',
};
```

## التركيب

```bash
# 1) فك الضغط فوق الريبو (نفس المسارات، بيستبدل 6 ملفات ويزوّد 4)
unzip -o salem-ui-items-3-6.zip -d .

# 2) تأكد إنه بيبني
npm install
npm run build

# 3) ارفع
git add src/app/supplement-facts.ts src/app/product-label-image.ts public/images/labels \
        src/app/layout/header/header.html src/app/layout/header/header.ts src/app/layout/header/header-ui.css \
        src/app/pages/home/home.html src/app/pages/home/home.ts src/app/pages/home/home-ui.css \
        src/app/pages/product-detail/product-detail.html src/app/pages/product-detail/product-detail.ts \
        src/app/pages/product-detail/product-detail-facts.css
git commit -m "storefront: quick add on product cards, header search, sticky filter bar with live count, supplement facts table"
git push origin main
```

## حاجات لازم تعرفها

- السكرين شوتس على 390px من غير pass الريسبونسيف، فالشكل بعد تركيب الاتنين ممكن يختلف شوية (الشبكة والخطوط).
- شريط الفلترة على الموبايل بيلزق في أول الشاشة بعرض الشاشة كله وبيغطي الهيدر بالكامل وهو بتعمل scroll في الكتالوج (مفيش أي حاجة بتبان من وراه)؛ أول ما تطلع لفوق الهيدر بيرجع. على الديسكتوب بيلزق تحت الهيدر عادي.
- حجم ستايل الكومبوننت: `home.css` + `home-ui.css` مع بعض لسه تحت حد الـ error (20kB)، بس ممكن تطلع warning 16kB لو الـ pass مش مركّب. الـ warning مش بيفشل البيلد.
