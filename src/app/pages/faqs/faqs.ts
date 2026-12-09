import { Component, computed, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StoreConfigService } from '../../store-config.service';
import { paymentMethodsSentence, storeWhatsappLink } from '../../store-contact';

/** Delivery window shown on the shipping policy page: Ali said 3 to 7 days (8 Dec 2026). */
const DELIVERY_TIME = '3 to 7 days';

@Component({
  selector: 'app-faqs',
  imports: [RouterLink],
  templateUrl: './faqs.html',
  styleUrl: './faqs.css',
})
export class Faqs implements OnInit {
  readonly storeConfig = inject(StoreConfigService);
  readonly deliveryTime = DELIVERY_TIME;

  readonly whatsappLink = computed(() => {
    const storeName = this.storeConfig.storeName() || 'Dr. Salem Store';
    return storeWhatsappLink(
      this.storeConfig.config()?.whatsapp_number,
      `Hello ${storeName}, I have a question.`,
    );
  });

  readonly paymentText = computed(() =>
    paymentMethodsSentence(this.storeConfig.config()?.payment_methods),
  );

  readonly cashOnDelivery = computed(() =>
    (this.storeConfig.config()?.payment_methods ?? []).includes('cash_on_delivery'),
  );

  readonly freeShippingText = computed(() => {
    const threshold = Number(this.storeConfig.config()?.free_shipping_threshold ?? 0);
    if (!(threshold > 0)) return '';
    return `${this.storeConfig.currencyCode()} ${threshold.toLocaleString('en-US')}`;
  });

  readonly activeAreaCount = computed(
    () => this.storeConfig.areas().filter((area) => area.active).length,
  );

  ngOnInit() {
    void this.storeConfig.load();
  }
}
