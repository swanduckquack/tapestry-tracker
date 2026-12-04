import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ProjectStoreService } from '../../services/project-store.service';
import { SupabaseService } from '../../services/supabase.service';
import { ModalShellComponent } from '../shared/modal-shell.component';

@Component({
  selector: 'app-auth-sync-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ModalShellComponent],
  template: `
    <app-modal-shell
      title="Cloud Sync"
      [subtitle]="supabase.user() ? 'Synced across your devices' : 'Optional — local storage works without an account'"
      maxWidth="400px"
      [zIndex]="50"
      (closed)="closed.emit()"
    >
      @if (!supabase.isAvailable()) {
        <div class="note-box">
          Running in local-only mode. Your tapestries and sessions are saved on this device.
        </div>
      } @else if (supabase.user(); as user) {
        <div class="account-box">
          <div class="account-meta">
            <span class="account-email">{{ user.email }}</span>
            <span class="status-label">{{ store.syncStatus() }}</span>
          </div>
          <button
            type="button"
            class="secondary-btn"
            [disabled]="busy()"
            (click)="onSignOut()"
          >
            Sign Out
          </button>
        </div>
        @if (store.syncError()) {
          <div class="error-box">Sync error: {{ store.syncError() }}</div>
        }
        <div class="hint">
          Each account keeps its own cloud projects. Signing out returns to your local-only workspace on this device.
        </div>
      } @else {
        <div class="segmented" role="tablist">
          <button
            type="button"
            class="seg-btn"
            [class.active]="mode() === 'signin'"
            (click)="switchMode('signin')"
          >
            Sign In
          </button>
          <button
            type="button"
            class="seg-btn"
            [class.active]="mode() === 'signup'"
            (click)="switchMode('signup')"
          >
            Create Account
          </button>
        </div>

        <form class="auth-form" (ngSubmit)="onSubmit()">
          <label>
            <span>Email</span>
            <input
              type="email"
              name="email"
              class="text-input"
              autocomplete="email"
              required
              [(ngModel)]="email"
              placeholder="you@example.com"
            />
          </label>

          <label>
            <span>Password</span>
            <input
              type="password"
              name="password"
              class="text-input"
              [autocomplete]="mode() === 'signup' ? 'new-password' : 'current-password'"
              required
              minlength="6"
              [(ngModel)]="password"
              placeholder="At least 6 characters"
            />
          </label>

          @if (errorMsg()) {
            <div class="error-box">{{ errorMsg() }}</div>
          }

          @if (infoMsg()) {
            <div class="info-box">{{ infoMsg() }}</div>
          }

          <button type="submit" class="primary-btn" [disabled]="busy() || !email.trim() || password.length < 6">
            {{ busy() ? 'Working…' : mode() === 'signin' ? 'Sign In' : 'Create Account' }}
          </button>
        </form>
      }
    </app-modal-shell>
  `,
  styles: `
    .segmented {
      display: grid;
      grid-template-columns: 1fr 1fr;
      background: #141210;
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 2px;
      gap: 2px;
    }

    .seg-btn {
      background: transparent;
      border: none;
      color: #a89f94;
      font-size: 0.78rem;
      font-weight: 600;
      padding: 6px 10px;
      border-radius: 6px;
      cursor: pointer;
    }

    .seg-btn.active {
      background: #2e2925;
      color: #f2ede7;
    }

    .auth-form {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    label {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 0.78rem;
      color: #a89f94;
    }

    .text-input {
      background: #141210;
      color: #f2ede7;
      border: 1px solid #2e2925;
      border-radius: 7px;
      padding: 8px 10px;
      font-size: 0.85rem;
    }

    .primary-btn {
      background: #f2ede7;
      color: #100e0d;
      border: none;
      border-radius: 8px;
      padding: 9px 14px;
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
      margin-top: 2px;
    }

    .primary-btn:disabled {
      opacity: 0.45;
      cursor: default;
    }

    .secondary-btn {
      background: #24201d;
      color: #e7e1da;
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 7px 12px;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      flex-shrink: 0;
    }

    .secondary-btn:hover:not(:disabled) {
      background: #2e2925;
    }

    .account-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 9px;
      padding: 10px 12px;
    }

    .account-meta {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }

    .account-email {
      font-size: 0.84rem;
      font-weight: 600;
      color: #f2ede7;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .status-label {
      font-size: 0.72rem;
      font-family: ui-monospace, monospace;
      color: #8fa889;
      text-transform: capitalize;
    }

    .hint,
    .note-box {
      font-size: 0.78rem;
      color: #a89f94;
      line-height: 1.45;
    }

    .note-box {
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 10px 12px;
    }

    .info-box {
      background: rgba(201, 138, 91, 0.13);
      border: 1px solid rgba(201, 138, 91, 0.36);
      color: #d9a679;
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 0.8rem;
    }

    .error-box {
      background: rgba(201, 107, 107, 0.13);
      border: 1px solid rgba(201, 107, 107, 0.4);
      color: #e09191;
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 0.8rem;
    }
  `,
})
export class AuthSyncModalComponent {
  readonly supabase = inject(SupabaseService);
  readonly store = inject(ProjectStoreService);
  readonly closed = output<void>();

  readonly mode = signal<'signin' | 'signup'>('signin');
  readonly busy = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly infoMsg = signal<string | null>(null);

  email = '';
  password = '';

  switchMode(next: 'signin' | 'signup'): void {
    this.mode.set(next);
    this.errorMsg.set(null);
    this.infoMsg.set(null);
  }

  async onSubmit(): Promise<void> {
    if (this.busy() || !this.email.trim() || this.password.length < 6) return;
    this.busy.set(true);
    this.errorMsg.set(null);
    this.infoMsg.set(null);

    try {
      if (this.mode() === 'signin') {
        const res = await this.supabase.signIn(this.email, this.password);
        if (res.error) {
          this.errorMsg.set(res.error);
        } else {
          this.closed.emit();
        }
      } else {
        const res = await this.supabase.signUp(this.email, this.password);
        if (res.error) {
          this.errorMsg.set(res.error);
        } else if (res.needsConfirmation) {
          this.infoMsg.set('Account created — check your email to confirm, then sign in.');
        } else {
          this.closed.emit();
        }
      }
    } finally {
      this.busy.set(false);
    }
  }

  async onSignOut(): Promise<void> {
    this.busy.set(true);
    try {
      await this.supabase.signOut();
    } finally {
      this.busy.set(false);
    }
  }
}
