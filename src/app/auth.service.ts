import { Injectable, computed, inject, signal } from '@angular/core';
import type { User } from '@supabase/auth-js';
import { SupabaseService } from './supabase.service';
import { Router } from '@angular/router';
import { AuthResult, profileResult, signupResult } from './auth-flow.mjs';
type Role = 'admin' | 'customer';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private supabase = inject(SupabaseService).client;
private router = inject(Router);
  readonly user = signal<User | null>(null);
  readonly role = signal<Role | null>(null);
  readonly profileError = signal('');
  readonly roleLoading = signal(false);
  readonly isLoggedIn = computed(() => this.user() !== null);
  readonly isAdmin = computed(() => this.role() === 'admin');

  // الـ guards بتستنى الـ promise ده، عشان الـ refresh ميطردكش قبل ما الـ session تتقرا
  readonly ready: Promise<void>;
  private inFlightProfileUserId: string | null = null;
  private inFlightProfilePromise: Promise<void> | null = null;

  constructor() {
    this.ready = this.init();
    this.supabase.auth.onAuthStateChange((event, session) => {
      // setTimeout عشان متنادش Supabase تاني من جوه الـ callback مباشرةً
      setTimeout(() => {
        void this.applyUser(session?.user ?? null);
        if (event === 'PASSWORD_RECOVERY') {
          void this.router.navigate(['/reset-password']);
        }
      }, 0);
    });
  }

  private async init() {
    try {
      const { data, error } = await this.supabase.auth.getSession();
      if (error) throw error;
      await this.applyUser(data.session?.user ?? null);
    } catch (error) {
      this.user.set(null);
      this.role.set(null);
      this.profileError.set(error instanceof Error ? error.message : 'Could not restore your session. Please sign in again.');
    }
  }

  private async applyUser(user: User | null) {
    if (user && this.user()?.id === user.id) {
      if (this.inFlightProfilePromise && this.inFlightProfileUserId === user.id) {
        return this.inFlightProfilePromise;
      }
      if (!this.roleLoading() && (this.role() || this.profileError())) return;
    }
    this.user.set(user);
    this.profileError.set('');
    if (!user) {
      this.inFlightProfileUserId = null;
      this.inFlightProfilePromise = null;
      this.role.set(null);
      this.roleLoading.set(false);
      return;
    }
    this.role.set(null);
    this.roleLoading.set(true);
    this.inFlightProfileUserId = user.id;
    const req = (async () => {
      try {
        const result = await this.supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
        const profile = profileResult(result);
        this.role.set(profile.role);
        this.profileError.set(profile.error ?? '');
      } catch (error) {
        this.role.set(null);
        this.profileError.set(error instanceof Error ? error.message : 'Could not load your account profile.');
      } finally {
        this.roleLoading.set(false);
        if (this.inFlightProfileUserId === user.id) {
          this.inFlightProfileUserId = null;
          this.inFlightProfilePromise = null;
        }
      }
    })();
    this.inFlightProfilePromise = req;
    return req;
  }

  private friendlyAuthError(error: { message?: string; status?: number } | null | undefined, mode: 'sign-in' | 'sign-up' | 'reset'): string {
    const msg = (error?.message ?? '').toLowerCase();
    if (error?.status === 429 || msg.includes('rate limit') || msg.includes('too many requests')) {
      return 'Too many attempts. Please wait a moment and try again.';
    }
    if (mode === 'sign-in') {
      if (msg.includes('invalid login credentials') || msg.includes('email not confirmed') || msg.includes('user not found')) {
        return 'Invalid email or password, or your email is not confirmed yet.';
      }
      return 'Unable to sign in right now. Please try again.';
    }
    if (mode === 'sign-up') {
      if (msg.includes('already registered') || msg.includes('already exists')) {
        return 'Unable to create an account with this email. Try signing in or resetting your password.';
      }
      if (msg.includes('password')) {
        return error?.message || 'Password does not meet security requirements.';
      }
      return 'Unable to create your account right now. Please try again.';
    }
    if (msg.includes('password')) {
      return error?.message || 'Password does not meet security requirements.';
    }
    return 'Unable to process your request right now. Please try again.';
  }

  /** بترجّع رسالة الخطأ لو فشل، أو null لو نجح */
  async signUp(name: string, email: string, password: string): Promise<AuthResult> {
    try {
      const { data, error } = await this.supabase.auth.signUp({
        email,
        password,
        options: { data: { name } },
      });
      if (error) return { kind: 'error', message: this.friendlyAuthError(error, 'sign-up') };
      const result = signupResult(data, error);
      if (result.kind === 'authenticated' && data?.user) {
        await this.applyUser(data.user);
        if (this.profileError()) {
          await this.supabase.auth.signOut();
          return { kind: 'error', message: this.profileError() };
        }
      }
      return result;
    } catch {
      return { kind: 'error', message: 'Could not create your account. Please try again.' };
    }
  }

  async signIn(email: string, password: string): Promise<AuthResult> {
    try {
      const { data, error } = await this.supabase.auth.signInWithPassword({ email, password });
      if (error) return { kind: 'error', message: this.friendlyAuthError(error, 'sign-in') };
      if (!data.user || !data.session) return { kind: 'error', message: 'Sign-in did not return an authenticated session.' };
      await this.applyUser(data.user);
      if (this.profileError()) {
        const message = this.profileError();
        await this.supabase.auth.signOut();
        return { kind: 'error', message };
      }
      return { kind: 'authenticated' };
    } catch {
      return { kind: 'error', message: 'Could not sign in. Please try again.' };
    }
  }

  async requestPasswordReset(email: string): Promise<string | null> {
    try {
      const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/reset-password` : undefined;
      const { error } = await this.supabase.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
      if (error && (error.status === 429 || error.message.toLowerCase().includes('rate limit'))) {
        return this.friendlyAuthError(error, 'reset');
      }
      return null;
    } catch {
      return null;
    }
  }

  async updatePassword(newPassword: string): Promise<string | null> {
    try {
      const { error } = await this.supabase.auth.updateUser({ password: newPassword });
      return error ? this.friendlyAuthError(error, 'reset') : null;
    } catch {
      return 'Could not update password. Please try again.';
    }
  }

async signOut() {
  await this.supabase.auth.signOut();
  this.router.navigate(['/']);
}
}
