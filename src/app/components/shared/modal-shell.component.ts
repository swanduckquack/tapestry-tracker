import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

@Component({
  selector: 'app-modal-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'closed.emit()',
  },
  template: `
    <div
      class="modal-backdrop"
      [style.z-index]="zIndex()"
      role="dialog"
      aria-modal="true"
      [attr.aria-label]="title()"
      (click)="closed.emit()"
    >
      <div
        class="modal-card"
        [style.max-width]="maxWidth()"
        (click)="$event.stopPropagation()"
      >
        <div class="modal-header">
          <div class="header-left">
            <h2>{{ title() }}</h2>
            @if (subtitle(); as sub) {
              <p class="subtitle">{{ sub }}</p>
            }
          </div>
          <div class="header-right">
            <ng-content select="[modalActions]" />
            <button type="button" class="close-x" (click)="closed.emit()" aria-label="Close">
              <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
                <path d="M4 4l8 8M12 4l-8 8" stroke-linecap="round" />
              </svg>
            </button>
          </div>
        </div>

        <div class="modal-body">
          <ng-content />
        </div>
      </div>
    </div>
  `,
  styles: `
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.7);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 14px;
    }

    .modal-card {
      background: #1c1917;
      border: 1px solid #2e2925;
      border-radius: 12px;
      width: 100%;
      max-height: 90dvh;
      display: flex;
      flex-direction: column;
      color: #f2ede7;
      box-shadow: 0 20px 44px rgba(0, 0, 0, 0.55);
      overflow: hidden;
    }

    .modal-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
      padding: 14px 18px;
      border-bottom: 1px solid #2e2925;
      flex-shrink: 0;
    }

    .header-left {
      min-width: 0;
    }

    .header-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }

    h2 {
      margin: 0;
      font-size: 1.02rem;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .subtitle {
      margin: 3px 0 0;
      font-size: 0.8rem;
      color: #a89f94;
    }

    .close-x {
      background: transparent;
      border: none;
      color: #a89f94;
      cursor: pointer;
      padding: 4px;
      border-radius: 6px;
      flex-shrink: 0;
    }

    .close-x:hover {
      background: #2e2925;
      color: #f2ede7;
    }

    .icon {
      width: 16px;
      height: 16px;
      display: block;
    }

    .modal-body {
      padding: 16px 18px 18px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
    }

    @media (max-width: 480px) {
      .modal-backdrop {
        padding: 10px;
      }

      .modal-header {
        padding: 12px 14px;
      }

      .modal-body {
        padding: 12px 14px 14px;
        gap: 12px;
      }
    }

    @media (max-height: 520px) and (orientation: landscape) {
      .modal-backdrop {
        padding: 8px;
      }

      .modal-card {
        max-height: 94dvh;
      }

      .modal-header {
        padding: 10px 14px;
      }

      .modal-body {
        padding: 10px 14px 12px;
        gap: 10px;
      }
    }
  `,
})
export class ModalShellComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  readonly maxWidth = input('480px');
  readonly zIndex = input(55);
  readonly closed = output<void>();
}
