import { computed, Injectable, signal } from '@angular/core';
import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
import { environment } from '../../environments/environment';

export interface AuthResult {
  error: string | null;
  needsConfirmation?: boolean;
}

@Injectable({ providedIn: 'root' })
export class SupabaseService {
  private client: SupabaseClient | null = null;
  private explicitSignOut = false;

  /** True when the deployed app has Supabase environment variables configured. */
  readonly isAvailable = signal(false);
  /** True once the initial getSession() check has completed. */
  readonly authReady = signal(false);
  /** Currently signed-in Supabase user, or null for Local-Only guests. */
  readonly user = signal<User | null>(null);
  /**
   * Non-null when a previously signed-in session dropped unexpectedly (e.g. expired token
   * after sleep/offline). Keeps the user's workspace intact and prompts them to sign back in.
   */
  readonly sessionExpired = signal<{ userId: string; email: string } | null>(null);
  /** True only when cloud backend is available AND the user is signed in. */
  readonly isConfigured = computed(() => this.isAvailable() && this.user() !== null);

  constructor() {
    const url = this.normalizeUrl(environment.supabaseUrl || '');
    const key = (environment.supabaseAnonKey || '').trim();
    if (url && key) {
      this.client = createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        },
      });
      this.isAvailable.set(true);

      this.client.auth.getSession().then(({ data }) => {
        this.user.set(data.session?.user ?? null);
        this.authReady.set(true);
      });

      this.client.auth.onAuthStateChange((event, session) => {
        const prev = this.user();
        const next = session?.user ?? null;

        if (next) {
          this.explicitSignOut = false;
          this.sessionExpired.set(null);
          this.user.set(next);
          this.authReady.set(true);
          return;
        }

        // Session became null
        if (prev && !this.explicitSignOut && event === 'SIGNED_OUT') {
          this.sessionExpired.set({
            userId: prev.id,
            email: prev.email ?? 'your account',
          });
        }
        this.explicitSignOut = false;
        this.user.set(null);
        this.authReady.set(true);
      });

      // Proactively refresh token when tab regains focus after sleep/lock
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && this.client && this.user()) {
            void this.client.auth.getSession();
          }
        });
      }
    } else {
      this.authReady.set(true);
    }
  }

  getClient(): SupabaseClient | null {
    return this.client;
  }

  getUserId(): string | null {
    return this.user()?.id ?? null;
  }

  /** Attempts to refresh the active JWT session once. Returns true if a valid session exists. */
  async refreshSession(): Promise<boolean> {
    if (!this.client) return false;
    const { data, error } = await this.client.auth.refreshSession();
    if (error || !data.session?.user) {
      const prev = this.user();
      if (prev) {
        this.sessionExpired.set({
          userId: prev.id,
          email: prev.email ?? 'your account',
        });
        this.user.set(null);
      }
      return false;
    }
    this.sessionExpired.set(null);
    this.user.set(data.session.user);
    return true;
  }

  async signIn(email: string, password: string): Promise<AuthResult> {
    if (!this.client) return { error: 'Cloud sync is not configured.' };
    this.explicitSignOut = false;
    const { data, error } = await this.client.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) return { error: error.message };
    this.sessionExpired.set(null);
    this.user.set(data.user ?? null);
    return { error: null };
  }

  async signUp(email: string, password: string): Promise<AuthResult> {
    if (!this.client) return { error: 'Cloud sync is not configured.' };
    this.explicitSignOut = false;
    const { data, error } = await this.client.auth.signUp({
      email: email.trim(),
      password,
    });
    if (error) return { error: error.message };
    if (data.session?.user) {
      this.sessionExpired.set(null);
      this.user.set(data.session.user);
      return { error: null, needsConfirmation: false };
    }
    return { error: null, needsConfirmation: true };
  }

  async signOut(): Promise<void> {
    if (!this.client) return;
    this.explicitSignOut = true;
    this.sessionExpired.set(null);
    await this.client.auth.signOut();
    this.user.set(null);
  }

  private normalizeUrl(raw: string): string {
    return raw.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
  }
}
