import { Component, computed, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ShippingArea, StoreConfigService } from '../../store-config.service';
import { paymentMethodsSentence, storeWhatsappLink } from '../../store-contact';

/** How long delivery takes. Ali: 3 to 7 days (8 Dec 2026). */
const DELIVERY_TIME = '3 to 7 days';

@Component({
  selector: 'app-shipping-policy',
  imports: [RouterLink],
  templateUrl: './shipping-policy.html',
  styleUrl: './shipping-policy.css',
})
export class ShippingPolicy implements OnInit {
  readonly storeConfig = inject(StoreConfigService);
  readonly deliveryTime = DELIVERY_TIME;

  readonly activeAreas = computed(() => this.storeConfig.areas().filter((area) => area.active));
  readonly currency = computed(() => this.storeConfig.currencyCode());

  readonly whatsappLink = computed(() => {
    const storeName = this.storeConfig.storeName() || 'Dr. Salem Store';
    return storeWhatsappLink(
      this.storeConfig.config()?.whatsapp_number,
      `Hello ${storeName}, I have a question about delivery.`,
    );
  });

  readonly paymentText = computed(() =>
    paymentMethodsSentence(this.storeConfig.config()?.payment_methods),
  );

  readonly freeShippingText = computed(() => {
    const threshold = Number(this.storeConfig.config()?.free_shipping_threshold ?? 0);
    if (!(threshold > 0)) return '';
    return `${this.currency()} ${threshold.toLocaleString('en-US')}`;
  });

  areaLabel(area: ShippingArea): string {
    return (area.name ?? '').trim() || area.code;
  }

  areaFee(area: ShippingArea): string {
    const fee = area.delivery_fee ?? this.storeConfig.config()?.shipping_fee ?? null;
    if (fee == null) return 'Ask us';
    const amount = Number(fee);
    if (!(amount > 0)) return 'Free';
    return `${this.currency()} ${amount.toLocaleString('en-US')}`;
  }

  ngOnInit() {
    void this.storeConfig.load();
  }
}
