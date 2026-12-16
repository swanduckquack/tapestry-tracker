import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { AmigurumiParserService } from '../../services/amigurumi-parser.service';
import { ModalShellComponent } from '../shared/modal-shell.component';

export interface ImportedAmigurumiPattern {
  name: string;
  patternText: string;
}

@Component({
  selector: 'app-amigurumi-import-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalShellComponent],
  template: `
    <app-modal-shell
      title="Import Amigurumi Pattern"
      subtitle="Paste text from any crochet blog or upload a PDF / TXT pattern"
      maxWidth="620px"
      (closed)="closed.emit()"
    >
      <div class="import-body">
        <div class="field-row">
          <label class="field-label" for="ami-import-name">Pattern Name</label>
          <input
            id="ami-import-name"
            type="text"
            class="text-input"
            [value]="name()"
            (input)="name.set($any($event.target).value)"
            placeholder="e.g. Winter Puppy, Capybara, Brushbuddy..."
          />
        </div>

        <div
          class="drop-zone"
          [class.dragging]="isDragging()"
          (dragover)="onDragOver($event)"
          (dragleave)="isDragging.set(false)"
          (drop)="onDrop($event)"
        >
          <div class="drop-text">
            @if (loadingFile()) {
              <span>Extracting text from {{ loadingFile() }}...</span>
            } @else {
              <span>Drop a <strong>.pdf</strong>, <strong>.txt</strong>, or <strong>.md</strong> pattern here, or</span>
              <label class="browse-link">
                browse files
                <input
                  type="file"
                  accept=".pdf,.txt,.md,text/plain,application/pdf"
                  hidden
                  (change)="onFileSelected($event)"
                />
              </label>
            }
          </div>
          @if (fileError(); as err) {
            <div class="error-text">{{ err }}</div>
          }
        </div>

        <div class="field-row">
          <div class="label-between">
            <label class="field-label" for="ami-import-text">Or Paste Pattern Text Directly</label>
            @if (patternText().trim().length > 0) {
              <button type="button" class="clear-btn" (click)="patternText.set('')">Clear</button>
            }
          </div>
          <textarea
            id="ami-import-text"
            class="pattern-area"
            spellcheck="false"
            [value]="patternText()"
            (input)="patternText.set($any($event.target).value)"
            placeholder="Paste straight from any crochet website — newsletters, links, and notes are automatically skipped!&#10;&#10;Example:&#10;Head:&#10;Use beige yarn&#10;Rnd 1: 6 sc in magic ring (6)&#10;Rnd 2: inc 6 times (12)&#10;Rnd 3: (sc, inc) x 6 (18)"
          ></textarea>
        </div>

        @if (patternText().trim().length > 0) {
          <div class="preview-box" [class.empty]="preview().parts.length === 0">
            @if (preview().parts.length > 0) {
              <div class="preview-title">
                Detected {{ preview().parts.length }}
                {{ preview().parts.length === 1 ? 'part' : 'parts' }} ·
                {{ totalRounds() }} rounds/rows
              </div>
              <div class="preview-chips">
                @for (p of preview().parts; track p.id) {
                  <span class="chip">
                    <i class="dot" [style.background]="p.defaultColor"></i>
                    {{ p.name }}
                    @if (p.quantity > 1) {
                      <strong>×{{ p.quantity }}</strong>
                    }
                    <em>({{ p.rounds.length }})</em>
                  </span>
                }
              </div>
            } @else {
              <div class="preview-title warn">
                No crochet rounds or rows detected yet — try pasting lines like "Rnd 1: 6 sc in magic ring (6)".
              </div>
            }
          </div>
        }

        <div class="footer-actions">
          <button type="button" class="btn secondary" (click)="closed.emit()">Cancel</button>
          <button
            type="button"
            class="btn primary"
            [disabled]="preview().parts.length === 0 || !!loadingFile()"
            (click)="submit()"
          >
            Import & Simulate 3D
          </button>
        </div>
      </div>
    </app-modal-shell>
  `,
  styles: `
    .import-body {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .field-row {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .label-between {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .field-label {
      font-size: 0.74rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #a89f94;
    }

    .text-input,
    .pattern-area {
      width: 100%;
      background: #141210;
      color: #f2ede7;
      border: 1px solid #3f3832;
      border-radius: 8px;
      padding: 9px 11px;
      font-size: 0.84rem;
    }

    .pattern-area {
      min-height: 190px;
      resize: vertical;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.76rem;
      line-height: 1.48;
    }

    .text-input:focus,
    .pattern-area:focus {
      outline: none;
      border-color: #c98a5b;
    }

    .drop-zone {
      border: 1px dashed #4a4139;
      background: #141210;
      border-radius: 10px;
      padding: 14px;
      text-align: center;
      font-size: 0.8rem;
      color: #a89f94;
      transition: border-color 0.15s, background 0.15s;
    }

    .drop-zone.dragging {
      border-color: #c98a5b;
      background: rgba(201, 138, 91, 0.1);
    }

    .drop-text {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      flex-wrap: wrap;
    }

    .browse-link,
    .clear-btn {
      color: #c98a5b;
      font-weight: 600;
      cursor: pointer;
      background: transparent;
      border: none;
      padding: 0;
      font-size: 0.78rem;
    }

    .browse-link:hover,
    .clear-btn:hover {
      color: #d9a679;
      text-decoration: underline;
    }

    .error-text {
      margin-top: 6px;
      font-size: 0.75rem;
      color: #e07a68;
    }

    .preview-box {
      background: rgba(143, 168, 137, 0.08);
      border: 1px solid rgba(143, 168, 137, 0.3);
      border-radius: 9px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }

    .preview-box.empty {
      background: rgba(201, 107, 107, 0.08);
      border-color: rgba(201, 107, 107, 0.3);
    }

    .preview-title {
      font-size: 0.78rem;
      font-weight: 600;
      color: #a8c7a2;
    }

    .preview-title.warn {
      color: #e5a3a3;
    }

    .preview-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }

    .chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: #1c1917;
      border: 1px solid #2e2925;
      border-radius: 999px;
      padding: 3px 8px;
      font-size: 0.72rem;
      color: #f2ede7;
    }

    .chip strong {
      color: #c98a5b;
    }

    .chip em {
      font-style: normal;
      color: #787067;
    }

    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.25);
    }

    .footer-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 4px;
    }

    .btn {
      border-radius: 8px;
      padding: 9px 15px;
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid transparent;
    }

    .btn.secondary {
      background: #24201d;
      border-color: #3f3832;
      color: #f2ede7;
    }

    .btn.secondary:hover {
      background: #2e2925;
    }

    .btn.primary {
      background: #c98a5b;
      color: #141210;
    }

    .btn.primary:hover:not(:disabled) {
      background: #d99b6c;
    }

    .btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
  `,
})
export class AmigurumiImportModalComponent {
  private readonly parser = inject(AmigurumiParserService);

  readonly closed = output<void>();
  readonly imported = output<ImportedAmigurumiPattern>();

  readonly name = signal<string>('');
  readonly patternText = signal<string>('');
  readonly isDragging = signal<boolean>(false);
  readonly loadingFile = signal<string | null>(null);
  readonly fileError = signal<string | null>(null);

  readonly preview = computed(() => this.parser.parsePattern(this.patternText()));
  readonly totalRounds = computed(() =>
    this.preview().parts.reduce((sum, p) => sum + p.rounds.length, 0),
  );

  onDragOver(ev: DragEvent): void {
    ev.preventDefault();
    this.isDragging.set(true);
  }

  onDrop(ev: DragEvent): void {
    ev.preventDefault();
    this.isDragging.set(false);
    const file = ev.dataTransfer?.files?.[0];
    if (file) void this.handleFile(file);
  }

  onFileSelected(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) void this.handleFile(file);
    input.value = '';
  }

  submit(): void {
    const text = this.patternText().trim();
    if (!text || this.preview().parts.length === 0) return;
    const finalName =
      this.name().trim() ||
      this.preview().parts[0]?.name ||
      'Imported Amigurumi';
    this.imported.emit({ name: finalName, patternText: text });
  }

  private async handleFile(file: File): Promise<void> {
    this.fileError.set(null);
    const baseName = file.name.replace(/\.(pdf|txt|md)$/i, '').replace(/[_-]+/g, ' ').trim();
    if (!this.name().trim() && baseName) {
      this.name.set(baseName);
    }

    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      this.loadingFile.set(file.name);
      try {
        const extracted = await this.extractPdfText(file);
        if (!extracted.trim()) {
          this.fileError.set('No selectable text found in this PDF (it may be a scanned image).');
        } else {
          this.patternText.set(extracted);
        }
      } catch (err) {
        this.fileError.set(
          err instanceof Error ? `Failed to read PDF: ${err.message}` : 'Failed to read PDF file.',
        );
      } finally {
        this.loadingFile.set(null);
      }
      return;
    }

    // Plain text / markdown file
    try {
      const text = await file.text();
      this.patternText.set(text);
    } catch {
      this.fileError.set('Could not read text file.');
    }
  }

  private async extractPdfText(file: File): Promise<string> {
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

    const buffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    const allLines: string[] = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      // Group text items into visual lines by Y coordinate
      const rows = new Map<number, { x: number; str: string }[]>();

      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const x = item.transform[4];
        const y = Math.round(item.transform[5] / 4) * 4;
        let arr = rows.get(y);
        if (!arr) {
          arr = [];
          rows.set(y, arr);
        }
        arr.push({ x, str: item.str });
      }

      const sortedYs = Array.from(rows.keys()).sort((a, b) => b - a);
      for (const y of sortedYs) {
        const line = rows
          .get(y)!
          .sort((a, b) => a.x - b.x)
          .map((t) => t.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (line) allLines.push(line);
      }
    }

    return allLines.join('\n');
  }
}
