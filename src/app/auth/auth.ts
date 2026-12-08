import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthResult, safeReturnUrl } from '../auth-flow.mjs';
import { AuthService } from '../auth.service';

export type AuthMode = 'sign-in' | 'sign-up' | 'forgot' | 'reset';

@Component({
  imports: [ReactiveFormsModule, RouterLink],
  selector: 'app-auth',
  styleUrl: './auth.css',
  templateUrl: './auth.html',
})
export class Auth {
  private fb = inject(FormBuilder);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  readonly auth = inject(AuthService);

  readonly mode = signal<AuthMode>(
    (this.route.snapshot.data['mode'] as AuthMode | undefined) ??
      (this.route.snapshot.data['register'] === true ? 'sign-up' : 'sign-in'),
  );
  readonly register = computed(() => this.mode() === 'sign-up');
  readonly error = signal('');
  readonly notice = signal('');
  readonly loading = signal(false);
  readonly confirmationEmail = signal('');

  readonly form = this.fb.nonNullable.group({
    name: [''],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  constructor() {
    this.syncValidators(this.mode());
  }

  private syncValidators(mode: AuthMode) {
    const { name, email, password } = this.form.controls;
    name.clearValidators();
    email.clearValidators();
    password.clearValidators();

    if (mode === 'sign-up') {
      name.addValidators(Validators.required);
    }
    if (mode === 'sign-in' || mode === 'sign-up' || mode === 'forgot') {
      email.addValidators([Validators.required, Validators.email]);
    }
    if (mode === 'sign-in' || mode === 'sign-up' || mode === 'reset') {
      password.addValidators([Validators.required, Validators.minLength(8)]);
    }

    name.updateValueAndValidity();
    email.updateValueAndValidity();
    password.updateValueAndValidity();
  }

  toggle() {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    const target = this.register() ? '/sign-in' : '/sign-up';
    void this.router.navigate([target], returnUrl ? { queryParams: { returnUrl } } : undefined);
  }

  goForgotPassword() {
    void this.router.navigate(['/forgot-password']);
  }

  backToSignIn() {
    this.confirmationEmail.set('');
    this.notice.set('');
    this.error.set('');
    this.mode.set('sign-in');
    this.syncValidators('sign-in');
    void this.router.navigate(['/sign-in']);
  }

  async submit() {
    if (this.loading()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set('Please fill in all required fields correctly.');
      return;
    }

    const { name, email, password } = this.form.getRawValue();
    this.loading.set(true);
    this.error.set('');
    this.notice.set('');

    try {
      const currentMode = this.mode();
      if (currentMode === 'forgot') {
        const message = await this.auth.requestPasswordReset(email);
        if (message) {
          this.error.set(message);
        } else {
          this.notice.set(`If an account exists for ${email}, a password reset link has been sent.`);
        }
        return;
      }

      if (currentMode === 'reset') {
        const message = await this.auth.updatePassword(password);
        if (message) {
          this.error.set(message);
        } else {
          this.notice.set('Password updated. You can now continue with your new password.');
          await this.router.navigate(['/']);
        }
        return;
      }

      const result: AuthResult = currentMode === 'sign-up'
        ? await this.auth.signUp(name, email, password)
        : await this.auth.signIn(email, password);
      if (result.kind === 'error') {
        this.error.set(result.message.toLowerCase().includes('rate limit')
          ? 'Too many attempts. Please wait a while and try again.' : result.message);
      } else if (result.kind === 'confirmation-required') {
        this.confirmationEmail.set(result.email || email);
      } else {
        const target = safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl'));
        await this.router.navigateByUrl(target);
      }
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Authentication failed. Please try again.');
    } finally {
      this.loading.set(false);
    }
  }
}
