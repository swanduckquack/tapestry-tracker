import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { PdfParseProgress, TapestryProject } from '../../models/tapestry.model';
import { PdfParserService } from '../../services/pdf-parser.service';
import { ModalShellComponent } from '../shared/modal-shell.component';
import { ImageImportPanelComponent } from './image-import-panel.component';

@Component({
  selector: 'app-import-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalShellComponent, ImageImportPanelComponent],
  template: `
    <app-modal-shell
      title="New Pattern"
      [subtitle]="tab() === 'image' ? 'Convert a PNG or image into a trackable grid' : 'Extract grid & colors from a Pixel Stitch PDF'"
      [maxWidth]="tab() === 'image' ? '880px' : '460px'"
      [zIndex]="50"
      (closed)="closed.emit()"
    >
      <div class="tab-bar" role="tablist">
        <button
          type="button"
          class="tab-btn"
          [class.active]="tab() === 'image'"
          (click)="tab.set('image')"
        >
          Image (PNG)
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="tab() === 'pdf'"
          (click)="tab.set('pdf')"
        >
          Pixel Stitch PDF
        </button>
      </div>

      @if (tab() === 'image') {
        <app-image-import-panel
          (imported)="onImageImported($event)"
          (replaced)="closed.emit()"
        />
      } @else {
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
      }
    </app-modal-shell>
  `,
  styles: `
    .tab-bar {
      display: grid;
      grid-template-columns: 1fr 1fr;
      background: #141210;
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 2px;
      gap: 2px;
    }

    .tab-btn {
      background: transparent;
      border: none;
      color: #a89f94;
      font-size: 0.78rem;
      font-weight: 600;
      padding: 6px 10px;
      border-radius: 6px;
      cursor: pointer;
    }

    .tab-btn.active {
      background: #2e2925;
      color: #f2ede7;
    }

    .dropzone {
      border: 1.5px dashed #443c35;
      border-radius: 10px;
      padding: 28px 20px;
      text-align: center;
      cursor: pointer;
      background: #24201d;
      display: block;
      transition: border-color 0.15s ease, background 0.15s ease;
    }

    .dropzone:hover,
    .dropzone.dragging {
      border-color: #c98a5b;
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
      background: rgba(201, 107, 107, 0.13);
      border: 1px solid rgba(201, 107, 107, 0.4);
      color: #e09191;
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

  readonly tab = signal<'image' | 'pdf'>('image');
  readonly isDragging = signal(false);
  readonly progress = signal<PdfParseProgress | null>(null);
  readonly errorMsg = signal<string | null>(null);

  onImageImported(project: TapestryProject): void {
    this.imported.emit(project);
    this.closed.emit();
  }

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
