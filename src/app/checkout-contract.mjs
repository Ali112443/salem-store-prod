export function buildCreateOrderArgs(cart, shipping, paymentMethod, couponCode, idempotencyKey, bundleLines = []) {
  const items = cart.map(({ product, quantity, size, color }) => ({
    product_id: product.id,
    quantity,
    size,
    color,
  }));
  // Bundle lines carry only {bundle_id, quantity}: create_order prices them server-side.
  for (const line of Array.isArray(bundleLines) ? bundleLines : []) {
    items.push({ bundle_id: line.bundle_id, quantity: line.quantity });
  }
  const coupon = couponCode.trim().toUpperCase();
  return {
    p_items: items,
    p_shipping: shipping,
    p_payment_method: paymentMethod,
    p_coupon_code: coupon || null,
    p_idempotency_key: idempotencyKey,
  };
}

export function orderRecordFromRpc(data) {
  return Array.isArray(data) ? data[0] ?? null : data ?? null;
}

export function parseOutOfStockVariantId(error) {
  const match = String(error?.message ?? '').match(/OUT_OF_STOCK:([1-9]\d{0,18})(?=$|[\s.,;:!?])/i);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function formatCartVariantTag(size, color) {
  const s = String(size ?? '').trim();
  const c = String(color ?? '').trim();
  if (!c || c.toLowerCase() === 'standard') {
    return /^\d+$/.test(s) ? `${s} Scoops` : s;
  }
  return `${s}/${c}`;
}

export function applyOutOfStockToCart(cart, variantId, availableStock) {
  const safeCart = Array.isArray(cart) ? cart : [];
  const stock = Number.isFinite(Number(availableStock)) ? Math.max(0, Math.floor(Number(availableStock))) : 0;
  const affected = safeCart.find((entry) =>
    entry?.product?.variants?.some((variant) => variant.id === variantId),
  );
  const label = affected
    ? `${affected.product.name} (${formatCartVariantTag(affected.size, affected.color)})`
    : null;

  if (stock <= 0) {
    const nextCart = safeCart.filter(
      (entry) => !entry?.product?.variants?.some((variant) => variant.id === variantId),
    );
    return {
      cart: nextCart,
      message: label ? `Sorry, ${label} is out of stock.` : 'Sorry, one of the items in your cart is out of stock.',
    };
  }

  const nextCart = safeCart.map((entry) => {
    if (!entry?.product?.variants?.some((variant) => variant.id === variantId)) return entry;
    const updatedVariants = entry.product.variants.map((variant) =>
      variant.id === variantId ? { ...variant, stock, available: stock > 0 } : variant,
    );
    return {
      ...entry,
      quantity: Math.min(entry.quantity, stock),
      product: { ...entry.product, variants: updatedVariants },
    };
  });

  return {
    cart: nextCart,
    message: label
      ? `Only ${stock} left of ${label}. We updated your cart.`
      : `Only ${stock} left of one of the items in your cart. We updated your cart.`,
  };
}

export function isAvailabilityError(error) {
  if (parseOutOfStockVariantId(error) !== null) return true;
  const message = String(error?.message ?? '').toLowerCase();
  return (
    message.includes('bundle_unavailable') ||
    message.includes('variant unavailable') ||
    message.includes('product variant unavailable') ||
    message.includes('product unavailable') ||
    message.includes('inactive product') ||
    message.includes('insufficient')
  );
}

export function checkoutErrorMessage(error, cart = []) {
  const outOfStockId = parseOutOfStockVariantId(error);
  if (outOfStockId !== null) {
    const item = Array.isArray(cart)
      ? cart.find((entry) => entry?.product?.variants?.some((variant) => variant.id === outOfStockId))
      : undefined;
    if (item) {
      return `Sorry, ${item.product.name} (${formatCartVariantTag(item.size, item.color)}) is out of stock.`;
    }
    return 'Sorry, one of the items in your cart is out of stock.';
  }
  const message = String(error?.message ?? '').toLowerCase();
  const code = String(error?.code ?? '');
  const safeCart = Array.isArray(cart) ? cart : [];
  if (code === '28000' || message.includes('authentication required') || message.includes('jwt'))
    return 'Your session has expired. Sign in again to place this order.';
  if (message.includes('email confirmation required'))
    return 'Please confirm your email address before placing an order.';
  if (message.includes('too many pending orders'))
    return 'You have too many pending orders. Please complete or cancel an existing order first.';
  if (message.includes('order rate limit exceeded'))
    return 'You have placed too many orders recently. Please wait a moment and try again.';
  if (message.includes('outside allowed store limits'))
    return 'Your order total is outside the store’s allowed minimum or maximum limit.';
  if (message.includes('insufficient') || message.includes('stock'))
    return 'There is not enough stock for one or more selected items. Please review your cart and try again.';
  if (message.includes('variant unavailable') || message.includes('product variant unavailable')) {
    const unavailableVariantItem =
      safeCart.find((entry) => {
        const match = entry?.product?.variants?.find(
          (variant) => variant.size === entry.size && variant.color === entry.color,
        );
        return !match || !match.active;
      }) ?? (safeCart.length === 1 ? safeCart[0] : undefined);
    if (unavailableVariantItem) {
      return `Sorry, ${unavailableVariantItem.product.name} (${formatCartVariantTag(unavailableVariantItem.size, unavailableVariantItem.color)}) is no longer available.`;
    }
    return 'One of your selected package sizes is no longer available.';
  }
  if (message.includes('coupon minimum'))
    return 'Your order subtotal does not meet the minimum required for this coupon.';
  if (message.includes('usage limit'))
    return 'This coupon has reached its usage limit.';
  if (message.includes('coupon')) return 'That coupon is invalid, inactive, or expired.';
  if (message.includes('delivery area')) return 'This delivery area is unavailable. Choose another area.';
  if (message.includes('product unavailable') || message.includes('inactive product')) {
    const unavailableProductItem =
      safeCart.find((entry) => entry?.product && entry.product.active === false) ??
      (safeCart.length === 1 ? safeCart[0] : undefined);
    if (unavailableProductItem) {
      return `Sorry, ${unavailableProductItem.product.name} is no longer available.`;
    }
    return 'One of the products in your cart is no longer available.';
  }
  if (message.includes('payment method')) return 'That payment method is not currently configured by the store.';
  if (code === '23505' || message.includes('duplicate'))
    return 'This order request was already received. Check your orders before retrying.';
  return error?.message || 'Could not place the order. Please try again.';
}
