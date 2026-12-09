import { Component, computed, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StoreConfigService } from '../../store-config.service';
import { storeWhatsappLink } from '../../store-contact';

/** How long a customer has to ask for a return or an exchange. Ali: 2 days (8 Dec 2026). */
const RETURN_WINDOW = '2 days';

@Component({
  selector: 'app-returns-policy',
  imports: [RouterLink],
  templateUrl: './returns-policy.html',
  styleUrl: './returns-policy.css',
})
export class ReturnsPolicy implements OnInit {
  readonly storeConfig = inject(StoreConfigService);
  readonly returnWindow = RETURN_WINDOW;

  readonly whatsappLink = computed(() => {
    const storeName = this.storeConfig.storeName() || 'Dr. Salem Store';
    return storeWhatsappLink(
      this.storeConfig.config()?.whatsapp_number,
      `Hello ${storeName}, I would like to return or exchange an item.`,
    );
  });

  ngOnInit() {
    void this.storeConfig.load();
  }
}
