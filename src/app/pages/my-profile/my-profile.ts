import { Component, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StoreService } from '../../store.service';
import { AuthService } from '../../auth.service';
import { StoreConfigService } from '../../store-config.service';
@Component({
  imports: [RouterLink],
  selector: 'app-my-profile',
  templateUrl: './my-profile.html',
  styleUrl: './my-profile.css',
})
export default class MyProfile implements OnInit {
  readonly store = inject(StoreService);
  readonly auth = inject(AuthService);
  readonly storeConfig = inject(StoreConfigService);

  ngOnInit() {
    if (this.auth.isLoggedIn()) void this.store.loadOrders();
  }
}
