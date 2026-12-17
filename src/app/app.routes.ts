import { Routes } from '@angular/router';
import { adminGuard, authGuard } from './auth.guard';

const loadAuth = () => import('./auth/auth').then((module) => module.Auth);

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./pages/home/home').then((module) => module.Home),
  },
  { path: 'home', redirectTo: '', pathMatch: 'full' },
  {
    path: 'products',
    loadComponent: () =>
      import('./pages/products-grid/products-grid').then((module) => module.default),
  },
  {
    path: 'product/:id',
    loadComponent: () =>
      import('./pages/product-detail/product-detail').then((module) => module.ProductDetail),
  },
  {
    path: 'bundles/:id',
    loadComponent: () =>
      import('./pages/bundle-detail/bundle-detail').then((module) => module.BundleDetail),
  },
  {
    path: 'wishlist',
    loadComponent: () => import('./pages/my-wishlist/my-wishlist').then((module) => module.default),
  },
  {
    path: 'cart',
    loadComponent: () => import('./pages/cart/cart').then((module) => module.Cart),
  },
  {
    path: 'checkout',
    canActivate: [authGuard],
    loadComponent: () => import('./checkout/checkout').then((module) => module.Checkout),
  },
  {
    path: 'profile',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/my-profile/my-profile').then((module) => module.default),
  },
  {
    path: 'orders',
    canActivate: [authGuard],
    loadComponent: () => import('./orders/orders').then((module) => module.Orders),
  },
  { path: 'sign-in', loadComponent: loadAuth, data: { register: false, mode: 'sign-in' } },
  { path: 'sign-up', loadComponent: loadAuth, data: { register: true, mode: 'sign-up' } },
  { path: 'forgot-password', loadComponent: loadAuth, data: { mode: 'forgot' } },
  { path: 'reset-password', loadComponent: loadAuth, data: { mode: 'reset' } },
{
  path: 'admin',
  canActivate: [adminGuard],
  loadComponent: () =>
    import('./admin/admin-products/admin-products').then((m) => m.AdminProducts),
},
  {
    path: 'admin/statistics',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./admin/admin-statistics/admin-statistics').then((m) => m.AdminStatistics),
  },
  {
    path: 'admin/settings',
    canActivate: [adminGuard],
    loadComponent: () => import('./admin/admin-settings/admin-settings').then((m) => m.AdminSettings),
  },


  {
    path: 'contact',
    loadComponent: () => import('./pages/contact/contact').then((module) => module.Contact),
  },
  {
    path: 'faqs',
    loadComponent: () => import('./pages/faqs/faqs').then((module) => module.Faqs),
  },
  {
    path: 'shipping-policy',
    loadComponent: () =>
      import('./pages/shipping-policy/shipping-policy').then((module) => module.ShippingPolicy),
  },
  {
    path: 'returns-policy',
    loadComponent: () =>
      import('./pages/returns-policy/returns-policy').then((module) => module.ReturnsPolicy),
  },

  { path: '**', redirectTo: '' },
];

