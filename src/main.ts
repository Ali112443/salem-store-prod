import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/pages/app.config/app.config';
import { getRuntimeConfigError, loadRuntimeConfig } from './app/runtime-config';
import { environment } from './environments/environment';

const PROD_UNAVAILABLE_MESSAGE = 'The store is temporarily unavailable. Please try again later.';

function showFatalError(title: string, publicMessage: string) {
  const container = document.createElement('main');
  container.style.cssText =
    'max-width:560px;margin:4rem auto;padding:1.5rem;font-family:sans-serif;border:1px solid #d64f58;border-radius:6px;';
  const heading = document.createElement('h1');
  heading.textContent = title;
  const body = document.createElement('p');
  body.textContent = publicMessage;
  container.append(heading, body);
  document.body.replaceChildren(container);
}

loadRuntimeConfig()
  .then((config) => {
    if (!config) {
      const detail = getRuntimeConfigError() ?? 'Store configuration is missing.';
      console.error('Store runtime configuration error:', detail);
      showFatalError(
        environment.production ? 'Store Unavailable' : 'Store Configuration Required',
        environment.production ? PROD_UNAVAILABLE_MESSAGE : detail,
      );
      return;
    }
    return bootstrapApplication(App, appConfig).catch((err) => {
      console.error('Application bootstrap error:', err);
      const detail = err instanceof Error ? err.message : String(err ?? 'Unknown bootstrap error');
      showFatalError(
        environment.production ? 'Store Unavailable' : 'Application Startup Error',
        environment.production ? PROD_UNAVAILABLE_MESSAGE : detail,
      );
    });
  })
  .catch((err) => {
    console.error('Fatal startup error:', err);
    const detail = err instanceof Error ? err.message : String(err ?? 'Unknown startup error');
    showFatalError(
      environment.production ? 'Store Unavailable' : 'Application Startup Error',
      environment.production ? PROD_UNAVAILABLE_MESSAGE : detail,
    );
  });
