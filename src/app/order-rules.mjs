export function variantIsAvailable(variants, size, color) {
  return variants.some((variant) => variant.active && variant.size === size &&
    variant.color === color && (variant.stock === null ? variant.available : variant.stock > 0));
}

export function variantQuantityLimit(variants, size, color) {
  const variant = variants.find((item) => item.active && item.size === size && item.color === color);
  if (!variant) return 0;
  return Math.min(20, variant.stock ?? (variant.available ? 20 : 0));
}

export function variantOptionHasAvailability(variants, key, value) {
  return variants.some((variant) => variant.active && variant[key] === value &&
    (variant.stock === null ? variant.available : variant.stock > 0));
}

export function orderProgressIndex(status) {
  return ({ Processing: 1, Shipped: 2, Delivered: 3, Cancelled: -1 })[status] ?? 0;
}

export function canShipOrder(paymentMethod, paymentStatus) {
  if (paymentMethod === 'cash_on_delivery') return paymentStatus === 'pending' || paymentStatus === 'confirmed';
  return (paymentMethod === 'instapay' || paymentMethod === 'vodafone_cash') && paymentStatus === 'confirmed';
}

export function canCancelAndRestoreStock(status) {
  return status === 'Processing';
}
