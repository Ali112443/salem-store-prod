import { Component, computed, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StoreConfigService } from '../../store-config.service';
import {
  paymentMethodsSentence,
  STORE_CONTACT_EMAIL,
  storeWhatsappDisplay,
  storeWhatsappLink,
} from '../../store-contact';

@Component({
  selector: 'app-contact',
  imports: [RouterLink],
  templateUrl: './contact.html',
  styleUrl: './contact.css',
})
export class Contact implements OnInit {
  readonly storeConfig = inject(StoreConfigService);

  readonly whatsappNumber = computed(() =>
    storeWhatsappDisplay(this.storeConfig.config()?.whatsapp_number),
  );

  readonly whatsappLink = computed(() => {
    const storeName = this.storeConfig.storeName() || 'Dr. Salem Store';
    return storeWhatsappLink(
      this.storeConfig.config()?.whatsapp_number,
      `Hello ${storeName}, I have a question.`,
    );
  });

  readonly callLink = computed(() => `tel:${this.whatsappNumber()}`);

  readonly contactEmail = computed(
    () => (this.storeConfig.config()?.contact_email ?? '').trim() || STORE_CONTACT_EMAIL,
  );

  readonly paymentText = computed(() =>
    paymentMethodsSentence(this.storeConfig.config()?.payment_methods),
  );

  ngOnInit() {
    void this.storeConfig.load();
  }
}
