import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../services/supabase.service';
import { ModalShellComponent } from '../shared/modal-shell.component';

@Component({
  selector: 'app-auth-sync-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ModalShellComponent],
  template: `
    <app-modal-shell
      title="Supabase Sync"
      subtitle="Connect your personal Supabase project to sync tapestries & progress across devices."
      maxWidth="440px"
      [zIndex]="50"
      (closed)="closed.emit()"
    >
      <label>
        <span>Supabase Project URL</span>
        <input
          type="url"
          class="text-input"
          [(ngModel)]="supabaseUrl"
          placeholder="https://xxxxx.supabase.co"
        />
      </label>

      <label>
        <span>Publishable Key</span>
        <input
          type="password"
          class="text-input"
          [(ngModel)]="supabaseAnonKey"
          placeholder="sb_publishable_..."
        />
      </label>

      @if (savedMsg()) {
        <div class="info-box">{{ savedMsg() }}</div>
      }

      <div class="actions">
        <button type="button" class="primary-btn" (click)="saveConfig()">
          Save &amp; Connect
        </button>
        @if (supabase.isConfigured()) {
          <button type="button" class="secondary-btn" (click)="disconnect()">
            Use Local Only
          </button>
        }
      </div>
    </app-modal-shell>
  `,
  styles: `
    label {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 0.8rem;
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

    .actions {
      display: flex;
      gap: 8px;
      margin-top: 4px;
    }

    .primary-btn {
      flex: 1;
      background: #f2ede7;
      color: #100e0d;
      border: none;
      border-radius: 8px;
      padding: 9px 14px;
      font-size: 0.85rem;
      font-weight: 500;
      cursor: pointer;
    }

    .secondary-btn {
      background: #24201d;
      color: #e7e1da;
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 9px 14px;
      font-size: 0.85rem;
      font-weight: 500;
      cursor: pointer;
    }

    .info-box {
      background: rgba(201, 138, 91, 0.12);
      border: 1px solid #6b4a33;
      color: #d9a679;
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 0.8rem;
    }
  `,
})
export class AuthSyncModalComponent {
  readonly supabase = inject(SupabaseService);
  readonly closed = output<void>();

  supabaseUrl = this.supabase.loadConfig().url;
  supabaseAnonKey = this.supabase.loadConfig().anonKey;
  readonly savedMsg = signal<string | null>(null);

  saveConfig(): void {
    this.supabase.configure(this.supabaseUrl, this.supabaseAnonKey);
    this.savedMsg.set('Connected. Your projects will sync automatically.');
  }

  disconnect(): void {
    this.supabaseUrl = '';
    this.supabaseAnonKey = '';
    this.supabase.configure('', '');
    this.savedMsg.set('Switched to local-only mode.');
  }
}
