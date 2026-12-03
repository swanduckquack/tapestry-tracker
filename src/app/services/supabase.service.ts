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

  /** True when the deployed app has Supabase environment variables configured. */
  readonly isAvailable = signal(false);
  /** Currently signed-in Supabase user, or null for Local-Only guests. */
  readonly user = signal<User | null>(null);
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
      });

      this.client.auth.onAuthStateChange((_event, session) => {
        this.user.set(session?.user ?? null);
      });
    }
  }

  getClient(): SupabaseClient | null {
    return this.client;
  }

  getUserId(): string | null {
    return this.user()?.id ?? null;
  }

  async signIn(email: string, password: string): Promise<AuthResult> {
    if (!this.client) return { error: 'Cloud sync is not configured.' };
    const { data, error } = await this.client.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) return { error: error.message };
    this.user.set(data.user ?? null);
    return { error: null };
  }

  async signUp(email: string, password: string): Promise<AuthResult> {
    if (!this.client) return { error: 'Cloud sync is not configured.' };
    const { data, error } = await this.client.auth.signUp({
      email: email.trim(),
      password,
    });
    if (error) return { error: error.message };
    if (data.session?.user) {
      this.user.set(data.session.user);
      return { error: null, needsConfirmation: false };
    }
    return { error: null, needsConfirmation: true };
  }

  async signOut(): Promise<void> {
    if (!this.client) return;
    await this.client.auth.signOut();
    this.user.set(null);
  }

  private normalizeUrl(raw: string): string {
    return raw.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
  }
}
