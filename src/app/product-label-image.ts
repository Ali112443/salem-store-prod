/**
 * Optional second product image: the back-of-pack nutrition label.
 *
 * Key = the product name exactly as it appears in the catalog, lowercased and
 * trimmed (same rule as supplement-facts.ts). Value = an image URL or a path
 * under public/, e.g. '/images/labels/lipo-6-black-ultra.jpg'.
 *
 * Only put a label photo here when it is that exact product's panel. When a
 * product has no entry, every surface falls back to the front image only:
 * no hover swap, no label badge, no second thumbnail.
 */
export const LABEL_IMAGES: Record<string, string> = {
  'azgard creatine': '/images/labels/azgard-creatine.jpg',
  'badass creatine': '/images/labels/badass-creatine.jpg',
  'black spider fat burner 100 capsule': '/images/labels/black-spider-fat-burner-100-capsule.jpg',
  'carb novogen 50surv': '/images/labels/carb-novogen-50surv.jpg',
  'crea-x creatine - 60 servings': '/images/labels/crea-x-creatine-60-servings.jpg',
  'crea-x creatine - 90 servings': '/images/labels/crea-x-creatine-90-servings.jpg',
  'creapower creatine - 30 servings': '/images/labels/creapower-creatine-30-servings.jpg',
  'creapower creatine - 80 servings': '/images/labels/creapower-creatine-80-servings.jpg',
  'dragon pharma creatine - 133 servings': '/images/labels/dragon-pharma-creatine-133-servings.jpg',
  'dragon pharma creatine - 200 servings': '/images/labels/dragon-pharma-creatine-200-servings.jpg',
  'dragon xtreme whey blend': '/images/labels/dragon-xtreme-whey-blend.jpg',
  'dy pre workout': '/images/labels/dy-pre-workout.jpg',
  'evolve pre': '/images/labels/evolve-pre.jpg',
  'evolve whey protein concentrate': '/images/labels/evolve-whey-protein-concentrate.jpg',
  'farah secrets creatine': '/images/labels/farah-secrets-creatine.jpg',
  'marvelous creatine': '/images/labels/marvelous-creatine.jpg',
  'muscle add protien isolate': '/images/labels/muscle-add-protien-isolate.jpg',
  'nexus creatine': '/images/labels/nexus-creatine.jpg',
  'novogen carb 25surv': '/images/labels/novogen-carb-25surv.jpg',
  'novogen isolate': '/images/labels/novogen-isolate.jpg',
  'novogen mass gainer 2.7 kilo': '/images/labels/novogen-mass-gainer-2-7-kilo.jpg',
  'novogen mass gainer 5.4 kilo': '/images/labels/novogen-mass-gainer-5-4-kilo.jpg',
  'nutrex creatine': '/images/labels/nutrex-creatine.jpg',
  'oneraw creatine - 100 servings': '/images/labels/oneraw-creatine-100-servings.jpg',
  'platinum creatine': '/images/labels/platinum-creatine.jpg',
  'pre ganic': '/images/labels/pre-ganic.jpg',
  'premium whey protein concentrate': '/images/labels/premium-whey-protein-concentrate.jpg',
  'protein pureganic': '/images/labels/protein-pureganic.jpg',
  'protien novogen': '/images/labels/protien-novogen.jpg',
  'pure ganic citrulline': '/images/labels/pure-ganic-citrulline.jpg',
  'pureganic carb 30surv': '/images/labels/pureganic-carb-30surv.jpg',
  'pureganic creatine - 100 servings': '/images/labels/pureganic-creatine-100-servings.jpg',
  'pureganic creatine - 30 servings': '/images/labels/pureganic-creatine-30-servings.jpg',
  'pureganic creatine - 60 servings': '/images/labels/pureganic-creatine-60-servings.jpg',
  'pureganic creatine creapure - 60 servings': '/images/labels/pureganic-creatine-creapure-60-servings.jpg',
  'pureganic mass gainer 5.440 kilo': '/images/labels/pureganic-mass-gainer-5-440-kilo.jpg',
  'red rex creatine - 30 servings': '/images/labels/red-rex-creatine-30-servings.jpg',
  'rule one creatine': '/images/labels/rule-one-creatine.jpg',
  'strong muscles': '/images/labels/strong-muscles.jpg',
  'tractor carb 72surv': '/images/labels/tractor-carb-72surv.jpg',
  'tractor citrulline 80surv': '/images/labels/tractor-citrulline-80surv.jpg',
  'tractor nutration creatine - 160 servings': '/images/labels/tractor-nutration-creatine-160-servings.jpg',
  'tractor nutration creatine - 40 servings': '/images/labels/tractor-nutration-creatine-40-servings.jpg',
  'tractor nutration creatine - 80 servings': '/images/labels/tractor-nutration-creatine-80-servings.jpg',
  'tractor pre workout 60surv': '/images/labels/tractor-pre-workout-60surv.jpg',
};

export function labelImageKey(name: string | null | undefined): string {
  return (name ?? '').trim().toLowerCase();
}

export function labelImageFor(name: string | null | undefined): string {
  const key = labelImageKey(name);
  if (!key) return '';
  return (LABEL_IMAGES[key] ?? '').trim();
}
