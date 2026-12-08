import { Injectable } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { getRuntimeConfig } from './runtime-config';

@Injectable({ providedIn: 'root' })
export class SupabaseService {
  readonly client: SupabaseClient;

  constructor() {
    const config = getRuntimeConfig();
    this.client = createClient(config.supabaseUrl, config.supabasePublishableKey);
  }
}