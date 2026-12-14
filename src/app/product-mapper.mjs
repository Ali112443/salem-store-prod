export function mapProductRow(row, variants) {
  return {
    id: Number(row.id), name: row.name ?? '', category: row.category ?? '', price: Number(row.price),
    oldPrice: row.old_price == null ? undefined : Number(row.old_price), rating: Number(row.rating ?? 0),
    reviews: Number(row.reviews ?? 0), image: row.image || '/images/product-placeholder.svg',
    badge: row.badge ?? undefined, description: row.description ?? '', colors: row.colors ?? [], sizes: row.sizes ?? [],
    variants, stock: variants.filter((variant) => variant.available).length,
    active: row.active === true, createdAt: row.created_at ?? null,
    sortPriority: Number.isFinite(Number(row.sort_priority)) ? Number(row.sort_priority) : 0,
  };
}
