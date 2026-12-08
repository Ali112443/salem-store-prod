import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Header } from './layout/header/header';
import { Footer } from './pages/footer/footer';
import { isDemoMode } from './runtime-config';
import { StoreConfigService } from './store-config.service';

const DEMO_DISMISSED_KEY = 'spider_demo_banner_dismissed';

@Component({
  imports: [RouterOutlet, Header, Footer],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
  host: {
    '[class.has-demo-banner]': 'demoBannerVisible()',
  },
})
export class App implements OnInit {
  readonly storeConfig = inject(StoreConfigService);
  readonly demoBannerVisible = signal(this.computeInitialDemoBanner());

  ngOnInit() {
    void this.storeConfig.load();
  }

  dismissDemoBanner() {
    this.demoBannerVisible.set(false);
    try {
      sessionStorage.setItem(DEMO_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage quota/privacy restrictions.
    }
  }

  private computeInitialDemoBanner(): boolean {
    if (!isDemoMode()) return false;
    try {
      return sessionStorage.getItem(DEMO_DISMISSED_KEY) !== '1';
    } catch {
      return true;
    }
  }
}
