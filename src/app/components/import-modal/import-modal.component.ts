import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { PdfParseProgress, TapestryProject } from '../../models/tapestry.model';
import { PdfParserService } from '../../services/pdf-parser.service';
import { ModalShellComponent } from '../shared/modal-shell.component';

@Component({
  selector: 'app-import-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalShellComponent],
  template: `
    <app-modal-shell
      title="Import Pixel Stitch PDF"
      subtitle="Extracts the grid, stitch colors, and symbols directly in your browser."
      maxWidth="480px"
      [zIndex]="50"
      (closed)="closed.emit()"
    >
      @if (progress(); as prog) {
        <div class="progress-box">
          <div class="progress-msg">{{ prog.message }}</div>
          @if (prog.totalPages > 0) {
            <div class="progress-track">
              <div
                class="progress-fill"
                [style.width.%]="(prog.currentPage / prog.totalPages) * 100"
              ></div>
            </div>
            <div class="progress-sub">
              Page {{ prog.currentPage }} of {{ prog.totalPages }}
            </div>
          }
        </div>
      } @else {
        <label
          class="dropzone"
          [class.dragging]="isDragging()"
          (dragover)="onDragOver($event)"
          (dragleave)="isDragging.set(false)"
          (drop)="onDrop($event)"
        >
          <input type="file" accept="application/pdf,.pdf" hidden (change)="onFileSelected($event)" />
          <svg class="drop-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M12 16V4m0 0l-4 4m4-4l4 4" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" stroke-linecap="round" />
          </svg>
          <div class="drop-title">Drop your Pixel Stitch PDF here</div>
          <div class="drop-sub">or click to browse from your device</div>
        </label>
      }

      @if (errorMsg()) {
        <div class="error-box">{{ errorMsg() }}</div>
      }

      <div class="divider"><span>or</span></div>

      <button
        type="button"
        class="sample-btn"
        [disabled]="!!progress()"
        (click)="loadSample()"
      >
        Load Sample Tapestry (48 × 36)
      </button>
    </app-modal-shell>
  `,
  styles: `
    .dropzone {
      border: 1.5px dashed #443c35;
      border-radius: 10px;
      padding: 28px 20px;
      text-align: center;
      cursor: pointer;
      background: #24201d;
      transition: border-color 0.15s ease, background 0.15s ease;
    }

    .dropzone:hover,
    .dropzone.dragging {
      border-color: #f2ede7;
      background: #2e2925;
    }

    .drop-icon {
      width: 28px;
      height: 28px;
      color: #a89f94;
      margin-bottom: 8px;
    }

    .drop-title {
      font-weight: 600;
      font-size: 0.92rem;
    }

    .drop-sub {
      font-size: 0.8rem;
      color: #a89f94;
      margin-top: 3px;
    }

    .progress-box {
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 10px;
      padding: 16px;
      text-align: center;
    }

    .progress-msg {
      font-weight: 500;
      font-size: 0.88rem;
      margin-bottom: 10px;
    }

    .progress-track {
      height: 6px;
      background: #2e2925;
      border-radius: 999px;
      overflow: hidden;
    }

    .progress-fill {
      height: 100%;
      background: #f2ede7;
      transition: width 0.15s ease;
    }

    .progress-sub {
      margin-top: 8px;
      font-size: 0.78rem;
      color: #a89f94;
    }

    .error-box {
      background: rgba(239, 68, 68, 0.12);
      border: 1px solid #7f1d1d;
      color: #fca5a5;
      border-radius: 8px;
      padding: 10px 12px;
      font-size: 0.82rem;
    }

    .divider {
      display: flex;
      align-items: center;
      gap: 10px;
      color: #787067;
      font-size: 0.78rem;
    }

    .divider::before,
    .divider::after {
      content: '';
      flex: 1;
      height: 1px;
      background: #2e2925;
    }

    .sample-btn {
      background: #24201d;
      color: #f2ede7;
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 9px 14px;
      font-size: 0.85rem;
      font-weight: 500;
      cursor: pointer;
    }

    .sample-btn:hover:not(:disabled) {
      background: #2e2925;
    }
  `,
})
export class ImportModalComponent {
  private readonly parser = inject(PdfParserService);

  readonly closed = output<void>();
  readonly imported = output<TapestryProject>();

  readonly isDragging = signal(false);
  readonly progress = signal<PdfParseProgress | null>(null);
  readonly errorMsg = signal<string | null>(null);

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(true);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) this.processFile(file);
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) this.processFile(file);
  }

  loadSample(): void {
    this.imported.emit(this.parser.createSampleProject());
    this.closed.emit();
  }

  private async processFile(file: File): Promise<void> {
    this.errorMsg.set(null);
    try {
      const project = await this.parser.parsePixelStitchPdf(file, (prog) => {
        this.progress.set(prog);
      });
      this.progress.set(null);
      this.imported.emit(project);
      this.closed.emit();
    } catch (err) {
      this.progress.set(null);
      this.errorMsg.set(err instanceof Error ? err.message : 'Failed to parse PDF.');
    }
  }
}
