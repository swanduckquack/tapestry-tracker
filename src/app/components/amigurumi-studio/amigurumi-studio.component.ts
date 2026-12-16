import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  AssemblyProp,
  AssemblySelection,
  AssemblyTransform,
  GizmoMode,
} from '../../models/amigurumi-assembly.model';
import {
  DEFAULT_SIMULATION_PARAMS,
  ParsedPart,
  ParsedRound,
  RenderMode,
  SimulationParams,
  StitchGraph,
  YarnStyle,
} from '../../models/amigurumi.model';
import { AmigurumiAssemblyService } from '../../services/amigurumi-assembly.service';
import { AmigurumiParserService } from '../../services/amigurumi-parser.service';
import { AmigurumiPhysicsService } from '../../services/amigurumi-physics.service';
import { AMIGURUMI_PRESETS } from '../../services/amigurumi-presets';
import { AmigurumiScalerService } from '../../services/amigurumi-scaler.service';
import { CameraCommandType, VoiceControlService } from '../../services/voice-control.service';
import {
  AmigurumiImportModalComponent,
  ImportedAmigurumiPattern,
} from './amigurumi-import-modal.component';
import {
  AmigurumiViewportComponent,
  PartTrackProgress,
} from './amigurumi-viewport.component';
import {
  SelectDropdownComponent,
  SelectDropdownOption,
} from '../shared/select-dropdown.component';

const STORAGE_KEY = 'amigurumi-studio-progress-v1';
const STATE_STORAGE_KEY = 'amigurumi-studio-state-v1';
const ASSEMBLY_STORAGE_KEY = 'amigurumi-studio-assembly-v1';
const PATTERNS_STORAGE_KEY = 'amigurumi-studio-patterns-v1';

interface SavedCustomPattern {
  id: string;
  name: string;
  patternText: string;
}

interface SavedStudioState {
  activePresetId: string;
  customPatternText?: string;
  patternScale: number;
  lengthScale: number;
  selectedPartId: string | null;
  renderMode: RenderMode;
  trackingView: boolean;
  assemblyMode?: boolean;
  showGhost: boolean;
  showDuplicates: boolean;
  colorOverrides: Record<string, string>;
  yarnStyleOverrides: Record<string, YarnStyle>;
}

type SidebarTab = 'assemble' | 'track' | 'pattern';

@Component({
  selector: 'app-amigurumi-studio',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:keydown)': 'onKeyDown($event)',
  },
  imports: [AmigurumiViewportComponent, AmigurumiImportModalComponent, SelectDropdownComponent],
  template: `
    <div class="studio-layout">
      <section class="stage-pane">
        <div class="stage-toolbar">
          <div class="part-pills" role="tablist" aria-label="Workspace mode and parts">
            <div class="segmented" role="group" aria-label="Studio mode">
              <button
                type="button"
                class="seg-btn"
                [class.active]="assemblyMode()"
                (click)="setAssemblyMode(true)"
              >
                Assemble 3D
              </button>
              <button
                type="button"
                class="seg-btn"
                [class.active]="!assemblyMode()"
                (click)="setAssemblyMode(false)"
              >
                Track Piece
              </button>
            </div>

            @if (assemblyMode()) {
              <div class="segmented" role="group" aria-label="3D Gizmo mode">
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="gizmoMode() === 'translate'"
                  (click)="gizmoMode.set('translate')"
                  title="Move pieces (G)"
                >
                  Move
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="gizmoMode() === 'rotate'"
                  (click)="gizmoMode.set('rotate')"
                  title="Rotate pieces (R)"
                >
                  Rotate
                </button>
              </div>
              <label class="mini-check" title="Moving or rotating a paired part (Ear/Arm/Leg/Eye) mirrors its twin">
                <input
                  type="checkbox"
                  [checked]="mirrorPairs()"
                  (change)="mirrorPairs.set($any($event.target).checked)"
                />
                <span>Mirror</span>
              </label>
              <button type="button" class="pill" (click)="runAutoPose()" title="Auto-stack pieces into assembled pose">
                Auto-Pose
              </button>
              <button type="button" class="pill" (click)="runExplode()" title="Lay all pieces separately on the floor">
                Explode
              </button>
            } @else {
              <button
                type="button"
                class="pill"
                [class.active]="selectedPartId() === null"
                (click)="selectPart(null)"
              >
                All ({{ parsed().parts.length }})
              </button>
              @for (part of parsed().parts; track part.id) {
                <button
                  type="button"
                  class="pill"
                  [class.active]="selectedPartId() === part.id"
                  (click)="selectPart(part.id)"
                >
                  <span
                    class="swatch-dot"
                    [style.background]="getPartColor(part.id, part.defaultColor)"
                  ></span>
                  <span>{{ part.name }}</span>
                  @if (part.quantity > 1) {
                    <span class="qty-badge">×{{ part.quantity }}</span>
                  }
                  <span class="pill-prog">
                    {{ getProgress(part.id).completedRounds }}/{{ part.rounds.length }}
                  </span>
                </button>
              }
            }
          </div>

          <div class="toolbar-right">
            <div class="segmented" role="group" aria-label="Render style">
              <button
                type="button"
                class="seg-btn"
                [class.active]="renderMode() === 'stitches'"
                (click)="renderMode.set('stitches')"
              >
                Crochet
              </button>
              <button
                type="button"
                class="seg-btn"
                [class.active]="renderMode() === 'plush'"
                (click)="renderMode.set('plush')"
              >
                Smooth
              </button>
              <button
                type="button"
                class="seg-btn"
                [class.active]="renderMode() === 'graph'"
                (click)="renderMode.set('graph')"
              >
                Graph
              </button>
            </div>

            <button
              type="button"
              class="preview-toggle"
              [class.active]="assemblyMode() ? !assemblyLiveProgress() : !trackingView()"
              (click)="
                assemblyMode()
                  ? assemblyLiveProgress.set(!assemblyLiveProgress())
                  : trackingView.set(!trackingView())
              "
              title="Toggle between live progress view and full finished preview"
            >
              {{ (assemblyMode() ? assemblyLiveProgress() : trackingView()) ? 'Live Progress' : 'Full Preview' }}
            </button>
          </div>
        </div>

        <div class="viewport-container">
          <app-amigurumi-viewport
            [graphs]="assemblyMode() ? simulatedGraphs() : visibleGraphs()"
            [renderMode]="renderMode()"
            [showDuplicates]="showDuplicates()"
            [showGhostPreview]="showGhost()"
            [trackingMode]="assemblyMode() ? assemblyLiveProgress() : trackingView()"
            [progressByPart]="progressMap()"
            [autoFrameKey]="autoFrameKey()"
            [cameraCommand]="cameraCommand()"
            [assemblyMode]="assemblyMode()"
            [assemblyTransforms]="assemblyTransforms()"
            [assemblyProps]="assemblyProps()"
            [selectedAssembly]="selectedAssembly()"
            [selectedAssemblies]="selectedAssemblies()"
            [gizmoMode]="gizmoMode()"
            [axisLock]="axisLock()"
            [mirrorPairs]="mirrorPairs()"
            [modalAction]="modalAction()"
            (partClicked)="selectPart($event)"
            (assemblySelected)="onViewportSelection($event)"
            (assemblyTransformChanged)="onGizmoTransformChanged($event)"
            (propTransformChanged)="onGizmoPropChanged($event)"
          />

          @if (renderMode() === 'graph') {
            <div class="graph-legend">
              <span><i class="dot sc"></i> sc</span>
              <span><i class="dot inc"></i> inc</span>
              <span><i class="dot dec"></i> dec</span>
              <span><i class="dot loop"></i> BLO/FLO</span>
              <span><i class="dot ch"></i> ch</span>
            </div>
          } @else if (trackingView()) {
            <div class="stage-badge">
              <span class="badge-dot"></span>
              @if (activePart(); as part) {
                @if (activeRound(); as round) {
                  <span>{{ part.name }} · {{ round.label }} ({{ activeProgress().stitchInRound }}/{{ round.actualCount }} sts)</span>
                } @else {
                  <span>{{ part.name }} · Complete ✓</span>
                }
              }
            </div>
          }
        </div>
      </section>

      <aside class="sidebar-pane">
        <div class="preset-bar">
          <app-select-dropdown
            class="preset-dropdown"
            [options]="patternDropdownOptions()"
            [value]="activePresetId()"
            ariaLabel="Select amigurumi pattern"
            actionLabel="Import Pattern"
            (valueChange)="loadPreset($event)"
            (renameOption)="renameCustomPattern($event)"
            (deleteOption)="deleteCustomPattern($event)"
            (actionClick)="showImportModal.set(true)"
          />

          <button
            type="button"
            class="source-chip"
            (click)="showImportModal.set(true)"
            title="Import a new amigurumi pattern (Paste, PDF, or TXT)"
          >
            + Import
          </button>

          @if (activePreset()?.sourceUrl; as url) {
            <a class="source-chip" [href]="url" target="_blank" rel="noopener noreferrer" title="Open original pattern">
              ↗
            </a>
          }
        </div>

        <div class="scale-bar">
          <div class="block-label-row">
            <span class="block-label">Same-Yarn Scale</span>
            <span class="hero-counter">
              ~{{ estimatedPartCm() }} cm · {{ Math.round(patternScale() * lengthScale() * 100) }}% yarn
            </span>
          </div>
          <div class="scale-controls">
            <div class="segmented" role="group" aria-label="Quick uniform scale presets">
              @for (s of scaleQuickValues; track s) {
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="Math.abs(patternScale() - s) < 0.01 && Math.abs(lengthScale() - s) < 0.01"
                  (click)="setUniformScale(s)"
                >
                  {{ s }}×
                </button>
              }
            </div>
            @if (isScaled()) {
              <button type="button" class="link-btn" (click)="copyScaledPattern()">
                {{ copiedScaled() ? 'Copied ✓' : 'Copy' }}
              </button>
            }
          </div>
          <label class="slider-row">
            <span>Width</span>
            <input
              type="range"
              min="0.3"
              max="2"
              step="0.05"
              [value]="patternScale()"
              (input)="setPatternScale(+$any($event.target).value)"
              aria-label="Width / thickness scale"
            />
            <span class="slider-val">{{ patternScale().toFixed(2) }}×</span>
          </label>
          <label class="slider-row">
            <span>Length</span>
            <input
              type="range"
              min="0.3"
              max="2.5"
              step="0.05"
              [value]="lengthScale()"
              (input)="setLengthScale(+$any($event.target).value)"
              aria-label="Overall length scale"
            />
            <span class="slider-val">{{ lengthScale().toFixed(2) }}×</span>
          </label>
        </div>

        <div class="sidebar-tabs" role="tablist">
          <button
            type="button"
            class="tab-btn"
            [class.active]="activeTab() === 'assemble'"
            (click)="setAssemblyMode(true)"
          >
            Assemble
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="activeTab() === 'track'"
            (click)="activeTab.set('track'); assemblyMode.set(false)"
          >
            Track
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="activeTab() === 'pattern'"
            (click)="activeTab.set('pattern')"
          >
            Pattern
          </button>
        </div>

        @if (activeTab() === 'assemble') {
          <div class="pattern-content">
            <div class="block-label-row">
              <span class="block-label">3D Assembly ({{ assemblyTransforms().length }} pcs)</span>
              <div class="hero-part">
                <button type="button" class="link-btn" (click)="addProp('eye')">+ Eye</button>
                <button type="button" class="link-btn" (click)="addProp('pompom')">+ Pom</button>
              </div>
            </div>

            @if (selectedAssemblies().length > 1) {
              <div class="hero-card">
                <div class="hero-top">
                  <span class="hero-part-name">{{ selectedAssemblies().length }} pieces selected</span>
                  <button type="button" class="mini-btn" (click)="clearAssemblySelection()">
                    Clear
                  </button>
                </div>
                <div class="syntax-hint">
                  Press <code>G</code> to grab & move together, <code>R</code> to rotate around center, <code>X/Y/Z</code> to lock axis, <code>Shift+Click</code> to add/remove.
                </div>
              </div>
            } @else if (selectedTransform(); as tr) {
              <div class="hero-card">
                <div class="hero-top">
                  <span class="hero-part-name">{{ tr.label }}</span>
                  <button type="button" class="mini-btn" (click)="clearAssemblySelection()">
                    Done
                  </button>
                </div>
                <div class="slider-grid">
                  <label class="slider-row">
                    <span>Pos X</span>
                    <input type="range" min="-35" max="35" step="0.2" [value]="tr.x" (input)="updateSelectedTransform('x', +$any($event.target).value)" />
                    <span class="slider-val">{{ tr.x.toFixed(1) }}</span>
                  </label>
                  <label class="slider-row">
                    <span>Pos Y</span>
                    <input type="range" min="-35" max="35" step="0.2" [value]="tr.z" (input)="updateSelectedTransform('z', +$any($event.target).value)" />
                    <span class="slider-val">{{ tr.z.toFixed(1) }}</span>
                  </label>
                  <label class="slider-row">
                    <span>Pos Z</span>
                    <input type="range" min="-15" max="55" step="0.2" [value]="tr.y" (input)="updateSelectedTransform('y', +$any($event.target).value)" />
                    <span class="slider-val">{{ tr.y.toFixed(1) }}</span>
                  </label>
                  <label class="slider-row">
                    <span>Rot X</span>
                    <input type="range" min="-180" max="180" step="5" [value]="Math.round((tr.rx * 180) / Math.PI)" (input)="updateSelectedTransform('rx', (+$any($event.target).value * Math.PI) / 180)" />
                    <span class="slider-val">{{ Math.round((tr.rx * 180) / Math.PI) }}°</span>
                  </label>
                  <label class="slider-row">
                    <span>Rot Y</span>
                    <input type="range" min="-180" max="180" step="5" [value]="Math.round((tr.rz * 180) / Math.PI)" (input)="updateSelectedTransform('rz', (+$any($event.target).value * Math.PI) / 180)" />
                    <span class="slider-val">{{ Math.round((tr.rz * 180) / Math.PI) }}°</span>
                  </label>
                  <label class="slider-row">
                    <span>Rot Z</span>
                    <input type="range" min="-180" max="180" step="5" [value]="Math.round((tr.ry * 180) / Math.PI)" (input)="updateSelectedTransform('ry', (+$any($event.target).value * Math.PI) / 180)" />
                    <span class="slider-val">{{ Math.round((tr.ry * 180) / Math.PI) }}°</span>
                  </label>
                  <label class="slider-row">
                    <span>Flatten</span>
                    <input type="range" min="0" max="0.85" step="0.05" [value]="tr.flatten" (input)="updateSelectedTransform('flatten', +$any($event.target).value)" />
                    <span class="slider-val">{{ Math.round(tr.flatten * 100) }}%</span>
                  </label>
                  <label class="slider-row">
                    <span>Wrap</span>
                    <input type="range" min="0" max="1" step="0.05" [value]="tr.curve" (input)="updateSelectedTransform('curve', +$any($event.target).value)" />
                    <span class="slider-val">{{ Math.round(tr.curve * 100) }}%</span>
                  </label>
                </div>
              </div>
            } @else if (selectedProp(); as pr) {
              <div class="hero-card">
                <div class="hero-top">
                  <span class="hero-part-name">{{ pr.label }}</span>
                  <button type="button" class="mini-btn danger" (click)="removeProp(pr.id)">
                    Remove
                  </button>
                </div>
                <div class="slider-grid">
                  <label class="slider-row">
                    <span>Size</span>
                    <input type="range" min="0.3" max="4" step="0.1" [value]="pr.radius" (input)="updateSelectedProp('radius', +$any($event.target).value)" />
                    <span class="slider-val">{{ pr.radius.toFixed(1) }}</span>
                  </label>
                  <label class="slider-row">
                    <span>Pos X</span>
                    <input type="range" min="-30" max="30" step="0.2" [value]="pr.x" (input)="updateSelectedProp('x', +$any($event.target).value)" />
                    <span class="slider-val">{{ pr.x.toFixed(1) }}</span>
                  </label>
                  <label class="slider-row">
                    <span>Pos Y</span>
                    <input type="range" min="-30" max="30" step="0.2" [value]="pr.z" (input)="updateSelectedProp('z', +$any($event.target).value)" />
                    <span class="slider-val">{{ pr.z.toFixed(1) }}</span>
                  </label>
                  <label class="slider-row">
                    <span>Pos Z</span>
                    <input type="range" min="-10" max="55" step="0.2" [value]="pr.y" (input)="updateSelectedProp('y', +$any($event.target).value)" />
                    <span class="slider-val">{{ pr.y.toFixed(1) }}</span>
                  </label>
                </div>
              </div>
            } @else {
              <div class="syntax-hint">
                Click any piece in 3D or below to move/rotate it with the 3D gizmo (<code>G</code> Move · <code>R</code> Rotate).
              </div>
            }

            <div class="parts-list">
              @for (tr of assemblyTransforms(); track tr.instanceId) {
                <div
                  class="part-card"
                  [class.active]="isAssemblySelected('part', tr.instanceId)"
                  (click)="selectAssemblyItem({ kind: 'part', id: tr.instanceId }, $event.shiftKey)"
                >
                  <span class="swatch-dot" [style.background]="getPartColorByPartId(tr.partId)"></span>
                  <div class="part-meta">
                    <div class="part-title">{{ tr.label }}</div>
                  </div>
                  <button
                    type="button"
                    class="mini-btn"
                    (click)="$event.stopPropagation(); toggleTransformVisible(tr.instanceId)"
                    [title]="tr.visible ? 'Hide piece' : 'Show piece'"
                  >
                    {{ tr.visible ? 'Hide' : 'Show' }}
                  </button>
                </div>
              }
              @for (pr of assemblyProps(); track pr.id) {
                <div
                  class="part-card"
                  [class.active]="isAssemblySelected('prop', pr.id)"
                  (click)="selectAssemblyItem({ kind: 'prop', id: pr.id }, $event.shiftKey)"
                >
                  <input
                    type="color"
                    class="color-input"
                    [value]="pr.color"
                    (click)="$event.stopPropagation()"
                    (input)="updatePropColor(pr.id, $any($event.target).value)"
                  />
                  <div class="part-meta">
                    <div class="part-title">{{ pr.label }}</div>
                  </div>
                  <button
                    type="button"
                    class="mini-btn"
                    (click)="$event.stopPropagation(); togglePropVisible(pr.id)"
                  >
                    {{ pr.visible ? 'Hide' : 'Show' }}
                  </button>
                </div>
              }
            </div>
          </div>
        } @else if (activeTab() === 'track') {
          @if (activePart(); as part) {
            <div class="tracker-content">
              <div class="hero-card">
                <div class="hero-top">
                  <div class="hero-part">
                    <span
                      class="swatch-dot lg"
                      [style.background]="getPartColor(part.id, part.defaultColor)"
                    ></span>
                    <span class="hero-part-name">{{ part.name }}</span>
                    @if (part.quantity > 1) {
                      <span class="qty-badge">make {{ part.quantity }}</span>
                    }
                  </div>
                  <span class="hero-counter">
                    {{ activeProgress().completedRounds }} / {{ part.rounds.length }}
                    {{ part.mode === 'row' ? 'rows' : 'rounds' }}
                  </span>
                </div>

                <div class="progress-track">
                  <div
                    class="progress-fill"
                    [style.width.%]="(activeProgress().completedRounds / Math.max(1, part.rounds.length)) * 100"
                  ></div>
                </div>

                @if (activeRound(); as round) {
                  <div class="round-heading">
                    <span class="round-badge">{{ round.label }}</span>
                    <span class="round-total">{{ round.actualCount }} sts</span>
                  </div>

                  <div class="round-instruction">{{ formatInstruction(round) }}</div>

                  @if (round.actualCount <= 40) {
                    <div class="stitch-strip" aria-label="Stitches in current round">
                      @for (st of expandedStitches(round); track $index) {
                        <button
                          type="button"
                          class="st-pill"
                          [class.done]="$index < activeProgress().stitchInRound"
                          [class.current]="$index === activeProgress().stitchInRound"
                          [class.inc]="st.kind === 'inc' || st.kind === 'inc3'"
                          [class.dec]="st.kind === 'dec' || st.kind === 'dec3'"
                          (click)="jumpToStitch(part.id, activeProgress().completedRounds, $index)"
                          [title]="'Stitch ' + ($index + 1) + ': ' + st.label"
                        >
                          {{ st.label }}
                        </button>
                      }
                    </div>
                  } @else {
                    <div class="stitch-bar-row">
                      <span>Stitch {{ activeProgress().stitchInRound }} of {{ round.actualCount }}</span>
                      <input
                        type="range"
                        min="0"
                        [max]="round.actualCount"
                        [value]="activeProgress().stitchInRound"
                        (input)="jumpToStitch(part.id, activeProgress().completedRounds, +$any($event.target).value)"
                      />
                    </div>
                  }

                  <div class="action-row">
                    <button
                      type="button"
                      class="act-btn primary"
                      (click)="advanceStitch()"
                      title="Advance 1 stitch (Space)"
                    >
                      +1 Stitch
                      <kbd>Space</kbd>
                    </button>
                    <button
                      type="button"
                      class="act-btn secondary"
                      (click)="completeCurrentRound()"
                      title="Complete entire round (Enter)"
                    >
                      Done Round
                      <kbd>Enter</kbd>
                    </button>
                  </div>

                  <div class="sub-actions">
                    <button
                      type="button"
                      class="mini-btn"
                      [disabled]="
                        undoStack().length === 0 &&
                        activeProgress().completedRounds === 0 &&
                        activeProgress().stitchInRound === 0
                      "
                      (click)="stepBack()"
                      title="Undo last action (Z)"
                    >
                      ← Undo
                    </button>
                    <label class="mini-check">
                      <input
                        type="checkbox"
                        [checked]="showGhost()"
                        (change)="showGhost.set($any($event.target).checked)"
                      />
                      <span>Ghost preview</span>
                    </label>
                    <button
                      type="button"
                      class="mini-btn danger"
                      (click)="resetPartProgress(part.id)"
                    >
                      Reset
                    </button>
                  </div>

                  @if (voice.listening()) {
                    <div class="syntax-hint">
                      🎙 Say <code>stitch</code>/<code>next</code>, <code>round</code>/<code>done</code>, <code>undo</code>, <code>focus</code>, <code>in</code>/<code>out</code>, <code>top view</code>
                      @if (voice.lastTranscript(); as heard) {
                        · Heard: "{{ heard }}"
                      }
                    </div>
                  }
                } @else {
                  <div class="done-banner">
                    <div class="done-title">{{ part.name }} Complete!</div>
                    <p>All {{ part.rounds.length }} {{ part.mode === 'row' ? 'rows' : 'rounds' }} finished.</p>
                    <button type="button" class="act-btn secondary" (click)="resetPartProgress(part.id)">
                      Start Over
                    </button>
                  </div>
                }
              </div>

              <div class="rounds-list-header">
                <span>All {{ part.mode === 'row' ? 'Rows' : 'Rounds' }}</span>
                <span class="hint-sm">Click any to jump</span>
              </div>

              <div class="rounds-list">
                @for (round of part.rounds; track $index) {
                  <button
                    type="button"
                    class="round-row"
                    [class.done]="$index < activeProgress().completedRounds"
                    [class.active]="$index === activeProgress().completedRounds"
                    (click)="jumpToRound(part.id, $index)"
                  >
                    <span class="rr-check">
                      @if ($index < activeProgress().completedRounds) {
                        ✓
                      } @else if ($index === activeProgress().completedRounds) {
                        ●
                      } @else {
                        ○
                      }
                    </span>
                    <span class="rr-label">{{ round.label }}</span>
                    <span class="rr-text">{{ formatInstruction(round) }}</span>
                    <span class="rr-count">{{ round.actualCount }}</span>
                  </button>
                }
              </div>
            </div>
          }
        } @else {
          <div class="pattern-content">
            <div class="section-block">
              <div class="block-label-row">
                <label class="block-label" for="pattern-textarea">Stitch Pattern</label>
                <label class="upload-btn">
                  Import .txt
                  <input type="file" accept=".txt,.md" hidden (change)="onFileSelected($event)" />
                </label>
              </div>
              <textarea
                id="pattern-textarea"
                class="pattern-textarea"
                spellcheck="false"
                [value]="patternText()"
                (input)="onPatternInput($any($event.target).value)"
                placeholder="# HEAD (color: #b8845a)&#10;R1: 6 sc in MR (6)&#10;R2: 6 inc (12)"
              ></textarea>
              <div class="syntax-hint">
                Supports <code># PART (make 4, fuzzy, color: #hex)</code>,
                <code>Round 1: 6 sc into magic ring</code>, <code>R4-45: 15 sc</code>, <code>Row 1-4</code>, <code>BLO/FLO</code>.
              </div>
            </div>

            <div class="section-block">
              <div class="block-label-row">
                <span class="block-label">Pieces & Yarn</span>
                <label class="mini-check">
                  <input
                    type="checkbox"
                    [checked]="showDuplicates()"
                    (change)="showDuplicates.set($any($event.target).checked)"
                  />
                  <span>Show ×copies in All</span>
                </label>
              </div>
              <div class="parts-list">
                @for (part of parsed().parts; track part.id) {
                  <div class="part-card" (click)="selectPart(part.id)">
                    <input
                      type="color"
                      class="color-input"
                      [value]="getPartColor(part.id, part.defaultColor)"
                      (click)="$event.stopPropagation()"
                      (input)="setPartColor(part.id, $any($event.target).value)"
                    />
                    <div class="part-meta">
                      <div class="part-title">{{ part.name }}</div>
                      <div class="part-sub">
                        {{ part.rounds.length }} {{ part.mode === 'row' ? 'rows' : 'rounds' }} ·
                        {{ countPartStitches(part.id) }} sts
                      </div>
                    </div>
                    <button
                      type="button"
                      class="yarn-tag"
                      [class.fuzzy]="getPartYarnStyle(part.id, part.yarnStyle) === 'fuzzy'"
                      (click)="$event.stopPropagation(); togglePartYarnStyle(part.id, part.yarnStyle)"
                    >
                      {{ getPartYarnStyle(part.id, part.yarnStyle) === 'fuzzy' ? 'Fuzzy' : 'Smooth' }}
                    </button>
                  </div>
                }
              </div>

              @if (parsed().warnings.length > 0) {
                <div class="warnings-box">
                  @for (warn of parsed().warnings.slice(0, 4); track warn) {
                    <div>⚠ {{ warn }}</div>
                  }
                </div>
              }
            </div>

            <div class="section-block">
              <div class="block-label-row">
                <span class="block-label">Simulation Shape</span>
                <button type="button" class="link-btn" (click)="resetPhysics()">Reset</button>
              </div>
              <div class="slider-grid">
                <label class="slider-row">
                  <span>Stuffing</span>
                  <input
                    type="range"
                    min="0"
                    max="1.4"
                    step="0.05"
                    [value]="simParams().stuffingPressure"
                    (input)="updateParam('stuffingPressure', +$any($event.target).value)"
                  />
                  <span class="slider-val">{{ simParams().stuffingPressure.toFixed(2) }}</span>
                </label>
                <label class="slider-row">
                  <span>Tension</span>
                  <input
                    type="range"
                    min="0.65"
                    max="1.35"
                    step="0.05"
                    [value]="simParams().tension"
                    (input)="updateParam('tension', +$any($event.target).value)"
                  />
                  <span class="slider-val">{{ simParams().tension.toFixed(2) }}</span>
                </label>
                <label class="slider-row">
                  <span>Stitch H</span>
                  <input
                    type="range"
                    min="0.65"
                    max="1.25"
                    step="0.03"
                    [value]="simParams().stitchHeight"
                    (input)="updateParam('stitchHeight', +$any($event.target).value)"
                  />
                  <span class="slider-val">{{ simParams().stitchHeight.toFixed(2) }}</span>
                </label>
              </div>
            </div>
          </div>
        }
      </aside>
    </div>

    @if (showImportModal()) {
      <app-amigurumi-import-modal
        (closed)="showImportModal.set(false)"
        (imported)="onPatternImported($event)"
      />
    }
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      height: 100%;
      min-height: 0;
      min-width: 0;
    }

    .studio-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(300px, 360px);
      gap: 12px;
      height: 100%;
      width: 100%;
      max-width: 100%;
      min-height: 0;
      min-width: 0;
      overflow: hidden;
    }

    .stage-pane,
    .tracker-content,
    .pattern-content,
    .section-block,
    .parts-list,
    .slider-grid,
    .scale-bar {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }

    .stage-pane { gap: 8px; min-height: 0; }
    .tracker-content { gap: 10px; flex: 1; min-height: 0; }
    .pattern-content { gap: 12px; flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; }
    .section-block, .parts-list, .slider-grid { gap: 6px; }

    .stage-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      background: #1c1917;
      border: 1px solid #2e2925;
      border-radius: 10px;
      padding: 7px 10px;
    }

    .part-pills {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #24201d;
      color: #a89f94;
      border: 1px solid #2e2925;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 0.75rem;
      font-weight: 500;
      cursor: pointer;
    }

    .pill:hover,
    .act-btn.secondary:hover,
    .source-chip:hover {
      background: #2e2925;
      color: #f2ede7;
    }

    .pill.active {
      background: rgba(201, 138, 91, 0.16);
      border-color: rgba(201, 138, 91, 0.52);
      color: #f2ede7;
    }

    .pill-prog {
      font-family: ui-monospace, monospace;
      font-size: 0.68rem;
      color: #787067;
    }

    .pill.active .pill-prog {
      color: #d9a679;
    }

    .swatch-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.28);
      flex-shrink: 0;
    }

    .swatch-dot.lg {
      width: 12px;
      height: 12px;
    }

    .qty-badge {
      font-size: 0.68rem;
      color: #c98a5b;
      font-weight: 600;
    }

    .toolbar-right {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .segmented {
      display: inline-flex;
      background: #141210;
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 2px;
    }

    .seg-btn {
      background: transparent;
      border: none;
      color: #a89f94;
      font-size: 0.74rem;
      font-weight: 500;
      padding: 4px 9px;
      border-radius: 6px;
      cursor: pointer;
    }

    .seg-btn.active {
      background: #2e2925;
      color: #f2ede7;
    }

    .preview-toggle {
      background: #24201d;
      border: 1px solid #3f3832;
      color: #f2ede7;
      border-radius: 8px;
      padding: 5px 10px;
      font-size: 0.73rem;
      font-weight: 500;
      cursor: pointer;
    }

    .preview-toggle.active {
      background: rgba(201, 138, 91, 0.18);
      border-color: rgba(201, 138, 91, 0.45);
      color: #f2ede7;
    }

    .viewport-container {
      position: relative;
      flex: 1;
      min-height: 0;
      min-width: 0;
    }

    .stage-badge {
      position: absolute;
      top: 12px;
      left: 12px;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      background: rgba(20, 18, 16, 0.84);
      backdrop-filter: blur(8px);
      border: 1px solid #3f3832;
      border-radius: 999px;
      padding: 5px 12px;
      font-size: 0.75rem;
      color: #f2ede7;
      font-weight: 500;
      pointer-events: none;
    }

    .badge-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #e6a15c;
      box-shadow: 0 0 8px #e6a15c;
    }

    .graph-legend {
      position: absolute;
      top: 12px;
      left: 12px;
      display: flex;
      gap: 10px;
      background: rgba(20, 18, 16, 0.86);
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 5px 10px;
      font-size: 0.72rem;
      color: #d6cfc7;
      pointer-events: none;
    }

    .graph-legend span { display: inline-flex; align-items: center; gap: 4px; }

    .sidebar-pane {
      display: flex;
      flex-direction: column;
      gap: 10px;
      background: #1c1917;
      border: 1px solid #2e2925;
      border-radius: 12px;
      padding: 12px;
      min-height: 0;
      min-width: 0;
      max-width: 100%;
      overflow: hidden;
    }

    .preset-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .preset-dropdown {
      flex: 1;
      min-width: 0;
    }

    .source-chip {
      background: #24201d;
      border: 1px solid #3f3832;
      border-radius: 8px;
      padding: 7px 9px;
      font-size: 0.74rem;
      color: #c98a5b;
      text-decoration: none;
      white-space: nowrap;
      font-weight: 500;
    }

    .scale-bar, .slider-grid, .part-card { background: #141210; border: 1px solid #2e2925; border-radius: 8px; }
    .scale-bar { gap: 5px; padding: 7px 9px; }
    .scale-controls, .block-label-row, .hero-top, .round-heading, .sub-actions, .rounds-list-header { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    input[type='range'] { width: 100%; accent-color: #c98a5b; }
    .sidebar-tabs { display: grid; grid-template-columns: repeat(3, 1fr); background: #141210; border: 1px solid #2e2925; border-radius: 8px; padding: 3px; gap: 3px; }

    .tab-btn {
      background: transparent;
      border: none;
      color: #a89f94;
      border-radius: 6px;
      padding: 6px 8px;
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
    }

    .tab-btn.active {
      background: #2e2925;
      color: #f2ede7;
    }

    .hero-card { gap: 10px; background: #141210; border: 1px solid #332d28; border-radius: 10px; padding: 12px; display: flex; flex-direction: column; }

    .hero-part { display: flex; align-items: center; gap: 7px; }

    .hero-part-name {
      font-size: 0.9rem;
      font-weight: 700;
      color: #f2ede7;
    }

    .hero-counter {
      font-family: ui-monospace, monospace;
      font-size: 0.74rem;
      color: #a89f94;
    }

    .progress-track {
      height: 5px;
      background: #24201d;
      border-radius: 999px;
      overflow: hidden;
    }

    .progress-fill {
      height: 100%;
      background: linear-gradient(90deg, #c98a5b, #e6b47c);
      transition: width 0.2s ease;
    }

    .round-badge {
      font-size: 0.8rem;
      font-weight: 700;
      color: #e6b47c;
      background: rgba(201, 138, 91, 0.14);
      border: 1px solid rgba(201, 138, 91, 0.35);
      border-radius: 6px;
      padding: 2px 8px;
    }

    .round-total {
      font-family: ui-monospace, monospace;
      font-size: 0.76rem;
      color: #a89f94;
    }

    .round-instruction {
      font-size: 0.88rem;
      color: #f2ede7;
      line-height: 1.45;
      font-weight: 500;
    }

    .stitch-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      max-height: 92px;
      overflow-y: auto;
    }

    .st-pill {
      background: #24201d;
      border: 1px solid #352f2a;
      color: #d6cfc7;
      border-radius: 5px;
      padding: 3px 6px;
      font-size: 0.68rem;
      font-family: ui-monospace, monospace;
      cursor: pointer;
    }

    .st-pill.inc {
      border-color: rgba(126, 196, 133, 0.35);
      color: #a5d8aa;
    }

    .st-pill.dec {
      border-color: rgba(224, 122, 104, 0.35);
      color: #eb9d8f;
    }

    .st-pill.done {
      opacity: 0.32;
      text-decoration: line-through;
    }

    .st-pill.current {
      background: #c98a5b;
      border-color: #f0c08b;
      color: #141210;
      font-weight: 700;
    }

    .stitch-bar-row { display: flex; flex-direction: column; gap: 4px; font-size: 0.76rem; color: #a89f94; }

    .action-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }

    .act-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      border-radius: 8px;
      padding: 10px 10px;
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid transparent;
    }

    .act-btn kbd {
      font-size: 0.64rem;
      opacity: 0.72;
      padding: 1px 4px;
      border-radius: 4px;
      background: rgba(0, 0, 0, 0.22);
      font-family: ui-monospace, monospace;
    }

    .act-btn.primary {
      background: #c98a5b;
      color: #141210;
    }

    .act-btn.primary:hover {
      background: #d99b6c;
    }

    .act-btn.secondary {
      background: #24201d;
      border-color: #3f3832;
      color: #f2ede7;
    }

    .mini-btn {
      background: transparent;
      border: none;
      color: #a89f94;
      font-size: 0.74rem;
      cursor: pointer;
      padding: 2px 4px;
    }

    .mini-btn:hover:not(:disabled) { color: #f2ede7; }
    .mini-btn:disabled { opacity: 0.35; cursor: default; }
    .mini-btn.danger:hover { color: #e07a68; }
    .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; }
    .dot.sc { background: #f2ede7; }
    .dot.inc { background: #7ec485; }
    .dot.dec { background: #e07a68; }
    .dot.loop { background: #e6c667; }
    .dot.ch { background: #87b2db; }

    .mini-check {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 0.73rem;
      color: #a89f94;
      cursor: pointer;
    }

    .mini-check input {
      accent-color: #c98a5b;
      margin: 0;
    }

    .done-banner {
      text-align: center;
      padding: 10px 6px;
    }

    .done-title {
      font-size: 0.96rem;
      font-weight: 700;
      color: #8fa889;
      margin-bottom: 4px;
    }

    .done-banner p {
      margin: 0 0 10px;
      font-size: 0.78rem;
      color: #a89f94;
    }

    .rounds-list-header { font-size: 0.72rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #a89f94; }

    .hint-sm {
      text-transform: none;
      letter-spacing: 0;
      color: #787067;
      font-weight: 400;
    }

    .rounds-list {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-right: 2px;
    }

    .round-row {
      display: grid;
      grid-template-columns: 16px 64px 1fr auto;
      align-items: center;
      gap: 6px;
      width: 100%;
      text-align: left;
      background: #141210;
      border: 1px solid #24201d;
      border-radius: 7px;
      padding: 6px 8px;
      color: #d6cfc7;
      font-size: 0.74rem;
      cursor: pointer;
    }

    .round-row:hover {
      border-color: #3f3832;
    }

    .round-row.done {
      opacity: 0.55;
    }

    .round-row.done .rr-check {
      color: #8fa889;
    }

    .round-row.active {
      border-color: rgba(201, 138, 91, 0.55);
      background: rgba(201, 138, 91, 0.1);
      color: #f2ede7;
    }

    .round-row.active .rr-check {
      color: #e6a15c;
    }

    .rr-label {
      font-weight: 600;
      white-space: nowrap;
    }

    .rr-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: #a89f94;
    }

    .round-row.active .rr-text {
      color: #f2ede7;
    }

    .rr-count {
      font-family: ui-monospace, monospace;
      font-size: 0.7rem;
      color: #787067;
    }

    .block-label { font-size: 0.72rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #a89f94; }

    .link-btn,
    .upload-btn {
      font-size: 0.73rem;
      color: #c98a5b;
      background: transparent;
      border: none;
      padding: 0;
      cursor: pointer;
      font-weight: 500;
    }

    .pattern-textarea {
      width: 100%;
      min-height: 190px;
      resize: vertical;
      background: #141210;
      color: #f2ede7;
      border: 1px solid #3f3832;
      border-radius: 8px;
      padding: 10px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.75rem;
      line-height: 1.48;
    }

    .pattern-textarea:focus {
      outline: none;
      border-color: #c98a5b;
    }

    .syntax-hint {
      font-size: 0.7rem;
      color: #787067;
      line-height: 1.4;
    }

    .syntax-hint code {
      color: #c98a5b;
      background: rgba(201, 138, 91, 0.09);
      padding: 1px 4px;
      border-radius: 4px;
      font-size: 0.68rem;
    }

    .part-card { display: flex; align-items: center; gap: 9px; padding: 7px 9px; cursor: pointer; }
    .slider-grid { padding: 8px 10px; }

    .color-input {
      width: 24px;
      height: 24px;
      padding: 0;
      border: 1px solid #3f3832;
      border-radius: 6px;
      background: transparent;
      cursor: pointer;
      flex-shrink: 0;
    }

    .part-meta {
      flex: 1;
      min-width: 0;
    }

    .part-title {
      font-size: 0.8rem;
      font-weight: 600;
      color: #f2ede7;
    }

    .part-sub {
      font-size: 0.71rem;
      color: #a89f94;
    }

    .yarn-tag {
      background: #24201d;
      color: #a89f94;
      border: 1px solid #3f3832;
      border-radius: 999px;
      padding: 3px 8px;
      font-size: 0.7rem;
      font-weight: 500;
      cursor: pointer;
    }

    .yarn-tag.fuzzy {
      background: rgba(212, 180, 131, 0.14);
      border-color: rgba(212, 180, 131, 0.4);
      color: #d4b483;
    }

    .slider-row {
      display: grid;
      grid-template-columns: 64px minmax(0, 1fr) 34px;
      align-items: center;
      gap: 8px;
      font-size: 0.75rem;
      color: #d6cfc7;
      min-width: 0;
    }

    .slider-row input[type='range'] {
      width: 100%;
      accent-color: #c98a5b;
    }

    .slider-val {
      font-family: ui-monospace, monospace;
      font-size: 0.72rem;
      color: #a89f94;
      text-align: right;
    }

    .warnings-box {
      background: rgba(201, 107, 107, 0.1);
      border: 1px solid rgba(201, 107, 107, 0.32);
      border-radius: 8px;
      padding: 7px 9px;
      font-size: 0.72rem;
      color: #e5a3a3;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    @media (max-width: 960px) {
      .studio-layout {
        grid-template-columns: 1fr;
        grid-template-rows: 48dvh 1fr;
      }
    }
  `,
})
export class AmigurumiStudioComponent {
  private readonly parser = inject(AmigurumiParserService);
  private readonly physics = inject(AmigurumiPhysicsService);
  private readonly scaler = inject(AmigurumiScalerService);
  private readonly assemblySvc = inject(AmigurumiAssemblyService);
  readonly voice = inject(VoiceControlService);
  private lastVoiceSeq = this.voice.lastCommand()?.seq ?? 0;

  readonly openImportSeq = input<number>(0);
  private lastImportSeq = 0;

  readonly Math = Math;
  readonly presets = AMIGURUMI_PRESETS;
  readonly scaleQuickValues = [0.5, 0.75, 1, 1.25, 1.5];

  readonly savedPatterns = signal<SavedCustomPattern[]>(this.loadSavedPatterns());
  readonly patternDropdownOptions = computed<SelectDropdownOption[]>(() => {
    const opts: SelectDropdownOption[] = [];
    for (const sp of this.savedPatterns()) {
      opts.push({
        value: sp.id,
        label: sp.name,
        group: 'My Imported Patterns',
        renamable: true,
        deletable: true,
      });
    }
    for (const preset of this.presets) {
      opts.push({
        value: preset.id,
        label: preset.name,
        group: 'Built-in Examples',
      });
    }
    if (this.activePresetId() === 'custom') {
      opts.push({ value: 'custom', label: 'Unsaved Custom' });
    }
    return opts;
  });
  readonly showImportModal = signal<boolean>(false);

  private readonly savedState = this.loadSavedState();

  readonly activePresetId = signal<string>(this.savedState?.activePresetId ?? AMIGURUMI_PRESETS[0].id);
  readonly patternText = signal<string>(this.resolveInitialPatternText(this.savedState));
  readonly patternScale = signal<number>(this.savedState?.patternScale ?? 1);
  readonly lengthScale = signal<number>(this.savedState?.lengthScale ?? this.savedState?.patternScale ?? 1);
  readonly copiedScaled = signal<boolean>(false);
  readonly activeTab = signal<SidebarTab>(this.savedState?.assemblyMode === false ? 'track' : 'assemble');
  readonly assemblyMode = signal<boolean>(this.savedState?.assemblyMode ?? true);
  readonly assemblyLiveProgress = signal<boolean>(false);
  readonly gizmoMode = signal<GizmoMode>('translate');
  readonly axisLock = signal<'all' | 'x' | 'y' | 'z' | 'yz' | 'xz' | 'xy'>('all');
  readonly mirrorPairs = signal<boolean>(true);
  readonly selectedAssemblies = signal<AssemblySelection[]>([]);
  readonly selectedAssembly = computed<AssemblySelection | null>(() => {
    const list = this.selectedAssemblies();
    return list.length > 0 ? list[list.length - 1] : null;
  });
  readonly assemblyTransforms = signal<AssemblyTransform[]>([]);
  readonly assemblyProps = signal<AssemblyProp[]>([]);
  readonly selectedPartId = signal<string | null>(this.savedState?.selectedPartId ?? null);
  readonly renderMode = signal<RenderMode>(this.savedState?.renderMode ?? 'stitches');
  readonly trackingView = signal<boolean>(this.savedState?.trackingView ?? true);
  readonly showGhost = signal<boolean>(this.savedState?.showGhost ?? true);
  readonly showDuplicates = signal<boolean>(this.savedState?.showDuplicates ?? false);
  readonly simParams = signal<SimulationParams>({ ...DEFAULT_SIMULATION_PARAMS });
  readonly colorOverrides = signal<Record<string, string>>(this.savedState?.colorOverrides ?? {});
  readonly yarnStyleOverrides = signal<Record<string, YarnStyle>>(
    this.savedState?.yarnStyleOverrides ?? {},
  );
  readonly progressMap = signal<Record<string, PartTrackProgress>>(this.loadSavedProgress());
  readonly undoStack = signal<{ partId: string; completedRounds: number; stitchInRound: number }[]>([]);
  readonly cameraCommand = signal<{
    action: CameraCommandType | 'back' | 'left' | 'toggle_ortho';
    seq: number;
  } | null>(null);
  readonly modalAction = signal<{ action: 'grab' | 'rotate' | 'confirm' | 'cancel'; seq: number } | null>(null);
  private camCmdSeq = 0;
  private modalActionSeq = 0;

  readonly isScaled = computed(
    () => Math.abs(this.patternScale() - 1) >= 0.01 || Math.abs(this.lengthScale() - 1) >= 0.01,
  );

  readonly activePreset = computed(
    () => this.presets.find((p) => p.id === this.activePresetId()) ?? null,
  );

  readonly isSavedCustomActive = computed(() =>
    this.savedPatterns().some((p) => p.id === this.activePresetId()),
  );

  readonly rawParsed = computed(() => this.parser.parsePattern(this.patternText()));

  readonly parsed = computed(() => {
    const base = this.rawParsed();
    const wScale = this.patternScale();
    const lScale = this.lengthScale();
    if (Math.abs(wScale - 1) < 0.005 && Math.abs(lScale - 1) < 0.005) return base;
    return {
      parts: base.parts.map((part) => this.scaler.scalePart(part, wScale, lScale)),
      warnings: base.warnings,
    };
  });

  readonly estimatedPartCm = computed(() => {
    const part = this.activePart();
    if (!part) return 0;
    // Brushbuddy's 47-round Pipsqueak body is ~38 cm (15 in); smooth worsted ~0.85 cm/round
    const cmPerRound = part.yarnStyle === 'fuzzy' ? 38 / 47 : 0.85;
    if (part.mode === 'row') {
      const maxSts = part.rounds.reduce((m, r) => Math.max(m, r.actualCount), 0);
      return Math.max(1, Math.round(maxSts * (part.yarnStyle === 'fuzzy' ? 0.75 : 0.65)));
    }
    return Math.max(1, Math.round(part.rounds.length * cmPerRound));
  });

  // The part currently being tracked in the sidebar (defaults to first part when "All" is selected)
  readonly activePart = computed<ParsedPart | null>(() => {
    const parts = this.parsed().parts;
    if (parts.length === 0) return null;
    const sel = this.selectedPartId();
    if (sel) {
      const found = parts.find((p) => p.id === sel);
      if (found) return found;
    }
    return parts[0];
  });

  readonly activeProgress = computed<PartTrackProgress>(() => {
    const part = this.activePart();
    if (!part) return { completedRounds: 0, stitchInRound: 0 };
    const raw = this.getProgress(part.id);
    const completedRounds = Math.min(raw.completedRounds, part.rounds.length);
    const round = part.rounds[completedRounds];
    const stitchInRound = round ? Math.min(raw.stitchInRound, Math.max(0, round.actualCount - 1)) : 0;
    return { completedRounds, stitchInRound };
  });

  readonly activeRound = computed<ParsedRound | null>(() => {
    const part = this.activePart();
    if (!part) return null;
    const idx = this.activeProgress().completedRounds;
    if (idx >= part.rounds.length) return null;
    return part.rounds[idx];
  });

  readonly simulatedGraphs = computed<StitchGraph[]>(() => {
    const pattern = this.parsed();
    const params = this.simParams();
    const colors = this.colorOverrides();
    const styles = this.yarnStyleOverrides();

    return pattern.parts.map((part) => {
      const overriddenPart = {
        ...part,
        defaultColor: colors[part.id] ?? part.defaultColor,
        yarnStyle: styles[part.id] ?? part.yarnStyle,
        rounds: part.rounds.map((r) => ({
          ...r,
          color: colors[part.id] ? (r.color === part.defaultColor ? colors[part.id] : r.color) : r.color,
          stitches: r.stitches.map((s) => ({
            ...s,
            color: colors[part.id] && s.color === part.defaultColor ? colors[part.id] : s.color,
          })),
        })),
      };
      const graph = this.parser.buildStitchGraph(overriddenPart);
      return this.physics.simulate(graph, params);
    });
  });

  readonly visibleGraphs = computed(() => {
    const all = this.simulatedGraphs();
    const sel = this.selectedPartId();
    if (!sel) return all;
    const match = all.filter((g) => g.partId === sel);
    return match.length > 0 ? match : all;
  });

  readonly autoFrameKey = computed(
    () =>
      `${this.activePresetId()}|${this.assemblyMode() ? 'asm' : 'trk'}|${this.selectedPartId() ?? 'all'}|${this.showDuplicates()}`,
  );

  readonly selectedTransform = computed(() => {
    const sel = this.selectedAssembly();
    if (!sel || sel.kind !== 'part') return null;
    return this.assemblyTransforms().find((t) => t.instanceId === sel.id) ?? null;
  });

  readonly selectedProp = computed(() => {
    const sel = this.selectedAssembly();
    if (!sel || sel.kind !== 'prop') return null;
    return this.assemblyProps().find((p) => p.id === sel.id) ?? null;
  });

  constructor() {
    // Focus on first piece on initial load if no saved selection exists
    if (!this.savedState) {
      const firstPart = this.parsed().parts[0];
      if (firstPart) {
        this.selectedPartId.set(firstPart.id);
      }
    }

    // Initialize assembly transforms & props (restoring saved pose for current preset if available)
    this.syncAssemblyWithGraphs(true);

    // Keep assembly part list synced when pattern text or scale changes
    effect(() => {
      const graphs = this.simulatedGraphs();
      if (graphs.length === 0) return;
      const existing = this.assemblyTransforms();
      const expectedIds = new Set<string>();
      for (const g of graphs) {
        for (let c = 0; c < Math.max(1, g.quantity); c++) {
          expectedIds.add(`${g.partId}::${c}`);
        }
      }
      const matches =
        existing.length === expectedIds.size &&
        existing.every((t) => expectedIds.has(t.instanceId));
      if (!matches) {
        this.syncAssemblyWithGraphs(false);
      }
    });

    // Persist assembly poses per preset
    effect(() => {
      const presetKey = this.activePresetId();
      const transforms = this.assemblyTransforms();
      const props = this.assemblyProps();
      if (transforms.length === 0) return;
      try {
        const raw = localStorage.getItem(ASSEMBLY_STORAGE_KEY);
        const all = raw ? JSON.parse(raw) : {};
        all[presetKey] = { transforms, props };
        localStorage.setItem(ASSEMBLY_STORAGE_KEY, JSON.stringify(all));
      } catch {
        // Ignore storage quota errors
      }
    });

    // Persist tracking progress to localStorage
    effect(() => {
      const data = this.progressMap();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch {
        // Ignore storage quota errors
      }
    });

    // Persist scale, length, preset, and viewer settings across refreshes
    effect(() => {
      const state: SavedStudioState = {
        activePresetId: this.activePresetId(),
        customPatternText: this.activePresetId() === 'custom' ? this.patternText() : undefined,
        patternScale: this.patternScale(),
        lengthScale: this.lengthScale(),
        selectedPartId: this.selectedPartId(),
        renderMode: this.renderMode(),
        trackingView: this.trackingView(),
        assemblyMode: this.assemblyMode(),
        showGhost: this.showGhost(),
        showDuplicates: this.showDuplicates(),
        colorOverrides: this.colorOverrides(),
        yarnStyleOverrides: this.yarnStyleOverrides(),
      };
      try {
        localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Ignore storage quota errors
      }
    });

    // React to topbar "+" Import button clicks
    effect(() => {
      const seq = this.openImportSeq();
      if (seq > 0 && seq !== this.lastImportSeq) {
        this.lastImportSeq = seq;
        this.showImportModal.set(true);
      }
    });

    // Persist saved custom patterns library
    effect(() => {
      const list = this.savedPatterns();
      try {
        localStorage.setItem(PATTERNS_STORAGE_KEY, JSON.stringify(list));
      } catch {
        // Ignore storage quota errors
      }
    });

    // React to hands-free voice commands
    effect(() => {
      const cmd = this.voice.lastCommand();
      if (!cmd || cmd.seq === this.lastVoiceSeq) return;
      this.lastVoiceSeq = cmd.seq;

      if (cmd.type === 'next_stitch') {
        this.advanceStitches(cmd.count);
      } else if (cmd.type === 'next_round') {
        this.completeCurrentRound();
      } else if (cmd.type === 'undo') {
        this.stepBack();
      } else if (cmd.type === 'camera' && cmd.cameraAction) {
        this.camCmdSeq++;
        this.cameraCommand.set({ action: cmd.cameraAction, seq: this.camCmdSeq });
      }
    });
  }

  loadPreset(presetId: string): void {
    const custom = this.savedPatterns().find((p) => p.id === presetId);
    const preset = this.presets.find((p) => p.id === presetId);
    const patternText = custom?.patternText ?? preset?.patternText;
    if (!patternText) return;

    this.activePresetId.set(presetId);
    this.patternText.set(patternText);
    this.patternScale.set(1);
    this.lengthScale.set(1);
    this.colorOverrides.set({});
    this.yarnStyleOverrides.set({});
    const first = this.parser.parsePattern(patternText).parts[0];
    this.selectedPartId.set(first ? first.id : null);
    this.clearAssemblySelection();
    this.syncAssemblyWithGraphs(true);
  }

  onPatternImported(ev: ImportedAmigurumiPattern): void {
    const id = `saved-${Date.now()}`;
    const entry: SavedCustomPattern = {
      id,
      name: ev.name,
      patternText: ev.patternText,
    };
    this.savedPatterns.update((list) => [entry, ...list]);
    this.showImportModal.set(false);
    this.loadPreset(id);
  }

  renameCustomPattern(ev: { value: string; name: string }): void {
    const trimmed = ev.name.trim();
    if (!trimmed) return;
    this.savedPatterns.update((list) =>
      list.map((p) => (p.id === ev.value ? { ...p, name: trimmed } : p)),
    );
  }

  deleteCustomPattern(id: string): void {
    this.savedPatterns.update((list) => list.filter((p) => p.id !== id));
    if (this.activePresetId() === id) {
      this.loadPreset(AMIGURUMI_PRESETS[0].id);
    }
  }

  onViewportSelection(ev: { selection: AssemblySelection | null; additive: boolean }): void {
    if (!ev.selection) {
      this.clearAssemblySelection();
      return;
    }
    this.selectAssemblyItem(ev.selection, ev.additive);
  }

  selectAssemblyItem(item: AssemblySelection, additive: boolean): void {
    if (!additive) {
      this.selectedAssemblies.set([item]);
      return;
    }
    this.selectedAssemblies.update((list) => {
      const exists = list.some((s) => s.kind === item.kind && s.id === item.id);
      if (exists) {
        return list.filter((s) => !(s.kind === item.kind && s.id === item.id));
      }
      return [...list, item];
    });
  }

  isAssemblySelected(kind: 'part' | 'prop', id: string): boolean {
    return this.selectedAssemblies().some((s) => s.kind === kind && s.id === id);
  }

  clearAssemblySelection(): void {
    this.selectedAssemblies.set([]);
  }

  selectAllAssembly(): void {
    const all: AssemblySelection[] = [
      ...this.assemblyTransforms()
        .filter((t) => t.visible)
        .map((t) => ({ kind: 'part' as const, id: t.instanceId })),
      ...this.assemblyProps()
        .filter((p) => p.visible)
        .map((p) => ({ kind: 'prop' as const, id: p.id })),
    ];
    this.selectedAssemblies.set(all);
  }

  setAssemblyMode(enabled: boolean): void {
    this.assemblyMode.set(enabled);
    this.activeTab.set(enabled ? 'assemble' : 'track');
    if (!enabled) {
      this.clearAssemblySelection();
    }
  }

  runAutoPose(): void {
    const { transforms, props } = this.assemblySvc.buildAutoPose(
      this.simulatedGraphs(),
      this.patternText(),
    );
    this.assemblyTransforms.set(transforms);
    this.assemblyProps.set(props);
    this.clearAssemblySelection();
  }

  runExplode(): void {
    this.assemblyTransforms.set(this.assemblySvc.buildExplodedLayout(this.simulatedGraphs()));
    this.clearAssemblySelection();
  }

  onGizmoTransformChanged(ev: {
    instanceId: string;
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    rz: number;
  }): void {
    const mirror = this.mirrorPairs();
    this.assemblyTransforms.update((list) => {
      const target = list.find((t) => t.instanceId === ev.instanceId);
      if (!target) return list;
      const twinId = mirror ? this.findMirrorTwinId(list, target) : null;
      return list.map((t) => {
        if (t.instanceId === ev.instanceId) {
          return { ...t, x: ev.x, y: ev.y, z: ev.z, rx: ev.rx, ry: ev.ry, rz: ev.rz };
        }
        if (twinId && t.instanceId === twinId) {
          return { ...t, x: -ev.x, y: ev.y, z: ev.z, rx: ev.rx, ry: -ev.ry, rz: -ev.rz };
        }
        return t;
      });
    });
  }

  onGizmoPropChanged(ev: { propId: string; x: number; y: number; z: number }): void {
    const mirror = this.mirrorPairs();
    this.assemblyProps.update((list) => {
      const target = list.find((p) => p.id === ev.propId);
      if (!target) return list;
      return list.map((p) => {
        if (p.id === ev.propId) return { ...p, x: ev.x, y: ev.y, z: ev.z };
        if (mirror && target.pairId && p.id === target.pairId) {
          return { ...p, x: -ev.x, y: ev.y, z: ev.z };
        }
        return p;
      });
    });
  }

  updateSelectedTransform<K extends 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz' | 'flatten' | 'curve'>(
    key: K,
    value: number,
  ): void {
    const tr = this.selectedTransform();
    if (!tr) return;
    const mirror = this.mirrorPairs();
    this.assemblyTransforms.update((list) => {
      const twinId = mirror ? this.findMirrorTwinId(list, tr) : null;
      return list.map((t) => {
        if (t.instanceId === tr.instanceId) return { ...t, [key]: value };
        if (twinId && t.instanceId === twinId) {
          const mirroredVal = key === 'x' || key === 'ry' || key === 'rz' ? -value : value;
          return { ...t, [key]: mirroredVal };
        }
        return t;
      });
    });
  }

  updateSelectedProp<K extends 'x' | 'y' | 'z' | 'radius'>(key: K, value: number): void {
    const pr = this.selectedProp();
    if (!pr) return;
    const mirror = this.mirrorPairs();
    this.assemblyProps.update((list) =>
      list.map((p) => {
        if (p.id === pr.id) return { ...p, [key]: value };
        if (mirror && pr.pairId && p.id === pr.pairId) {
          return { ...p, [key]: key === 'x' ? -value : value };
        }
        return p;
      }),
    );
  }

  updatePropColor(propId: string, color: string): void {
    this.assemblyProps.update((list) => list.map((p) => (p.id === propId ? { ...p, color } : p)));
  }

  toggleTransformVisible(instanceId: string): void {
    this.assemblyTransforms.update((list) =>
      list.map((t) => (t.instanceId === instanceId ? { ...t, visible: !t.visible } : t)),
    );
  }

  togglePropVisible(propId: string): void {
    this.assemblyProps.update((list) =>
      list.map((p) => (p.id === propId ? { ...p, visible: !p.visible } : p)),
    );
  }

  addProp(kind: 'eye' | 'pompom'): void {
    const id = `prop-${kind}-${Date.now()}`;
    const prop: AssemblyProp =
      kind === 'eye'
        ? { id, kind: 'eye', label: 'Safety Eye', x: 0, y: 12, z: 6, radius: 0.7, color: '#171618', visible: true }
        : { id, kind: 'pompom', label: 'Pom Pom', x: 0, y: 20, z: 0, radius: 1.6, color: '#e6c667', visible: true };
    this.assemblyProps.update((list) => [...list, prop]);
    this.selectedAssemblies.set([{ kind: 'prop', id }]);
  }

  removeProp(propId: string): void {
    this.assemblyProps.update((list) => list.filter((p) => p.id !== propId));
    this.selectedAssemblies.update((list) =>
      list.filter((s) => !(s.kind === 'prop' && s.id === propId)),
    );
  }

  getPartColorByPartId(partId: string): string {
    const part = this.parsed().parts.find((p) => p.id === partId);
    return part ? this.getPartColor(part.id, part.defaultColor) : '#f2ede7';
  }

  private findMirrorTwinId(list: AssemblyTransform[], target: AssemblyTransform): string | null {
    const siblings = list.filter((t) => t.partId === target.partId);
    if (siblings.length < 2) return null;
    const twinCopy = target.copyIndex % 2 === 0 ? target.copyIndex + 1 : target.copyIndex - 1;
    return siblings.find((s) => s.copyIndex === twinCopy)?.instanceId ?? null;
  }

  private syncAssemblyWithGraphs(tryRestoreSaved: boolean): void {
    const graphs = this.simulatedGraphs();
    if (graphs.length === 0) return;

    if (tryRestoreSaved) {
      try {
        const raw = localStorage.getItem(ASSEMBLY_STORAGE_KEY);
        const all = raw ? JSON.parse(raw) : null;
        const saved = all?.[this.activePresetId()] as
          | { transforms?: AssemblyTransform[]; props?: AssemblyProp[] }
          | undefined;
        if (saved?.transforms && saved.transforms.length > 0) {
          const validPartIds = new Set(graphs.map((g) => g.partId));
          const allValid = saved.transforms.every((t) => validPartIds.has(t.partId));
          if (allValid) {
            this.assemblyTransforms.set(saved.transforms);
            this.assemblyProps.set(saved.props ?? []);
            return;
          }
        }
      } catch {
        // Fallback to auto-pose
      }
    }

    const { transforms, props } = this.assemblySvc.buildAutoPose(graphs, this.patternText());
    this.assemblyTransforms.set(transforms);
    this.assemblyProps.set(props);
  }

  setUniformScale(scale: number): void {
    const s = Math.max(0.3, Math.min(2, Math.round(scale * 20) / 20));
    this.patternScale.set(s);
    this.lengthScale.set(s);
    this.copiedScaled.set(false);
  }

  setPatternScale(scale: number): void {
    this.patternScale.set(Math.max(0.3, Math.min(2, Math.round(scale * 20) / 20)));
    this.copiedScaled.set(false);
  }

  setLengthScale(scale: number): void {
    this.lengthScale.set(Math.max(0.3, Math.min(2.5, Math.round(scale * 20) / 20)));
    this.copiedScaled.set(false);
  }

  copyScaledPattern(): void {
    const text = this.scaler.formatPatternText(this.parsed().parts);
    navigator.clipboard?.writeText(text).catch(() => {});
    this.copiedScaled.set(true);
    setTimeout(() => this.copiedScaled.set(false), 2000);
  }

  onPatternInput(value: string): void {
    this.activePresetId.set('custom');
    this.patternText.set(value);
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        this.activePresetId.set('custom');
        this.patternText.set(reader.result);
        this.colorOverrides.set({});
        this.yarnStyleOverrides.set({});
        const first = this.parser.parsePattern(reader.result).parts[0];
        this.selectedPartId.set(first ? first.id : null);
      }
    };
    reader.readAsText(file);
    input.value = '';
  }

  selectPart(partId: string | null): void {
    this.selectedPartId.set(partId);
  }

  getProgress(partId: string): PartTrackProgress {
    return this.progressMap()[partId] ?? { completedRounds: 0, stitchInRound: 0 };
  }

  advanceStitch(): void {
    this.advanceStitches(1);
  }

  advanceStitches(count: number): void {
    const part = this.activePart();
    if (!part || count <= 0) return;
    this.trackingView.set(true);
    let { completedRounds, stitchInRound } = this.activeProgress();
    let remaining = count;

    while (remaining > 0 && completedRounds < part.rounds.length) {
      const roundTotal = Math.max(1, part.rounds[completedRounds].actualCount);
      const leftInRound = roundTotal - stitchInRound;
      if (remaining >= leftInRound) {
        remaining -= leftInRound;
        completedRounds++;
        stitchInRound = 0;
      } else {
        stitchInRound += remaining;
        remaining = 0;
      }
    }

    this.pushUndo(part.id, this.activeProgress());
    this.setProgress(part.id, completedRounds, stitchInRound);
  }

  completeCurrentRound(): void {
    const part = this.activePart();
    if (!part) return;
    this.trackingView.set(true);
    const cur = this.activeProgress();
    if (cur.completedRounds >= part.rounds.length) return;
    this.pushUndo(part.id, cur);
    this.setProgress(part.id, cur.completedRounds + 1, 0);
  }

  stepBack(): void {
    const stack = this.undoStack();
    if (stack.length > 0) {
      const prev = stack[stack.length - 1];
      this.undoStack.set(stack.slice(0, -1));
      this.trackingView.set(true);
      this.setProgress(prev.partId, prev.completedRounds, prev.stitchInRound);
      return;
    }

    // Fallback when stack is empty (e.g. right after page refresh)
    const part = this.activePart();
    if (!part) return;
    const cur = this.activeProgress();
    if (cur.stitchInRound > 0) {
      this.setProgress(part.id, cur.completedRounds, cur.stitchInRound - 1);
    } else if (cur.completedRounds > 0) {
      const prevRound = part.rounds[cur.completedRounds - 1];
      this.setProgress(part.id, cur.completedRounds - 1, Math.max(0, prevRound.actualCount - 1));
    }
  }

  jumpToRound(partId: string, roundIndex: number): void {
    this.trackingView.set(true);
    this.pushUndo(partId, this.getProgress(partId));
    this.setProgress(partId, roundIndex, 0);
  }

  jumpToStitch(partId: string, roundIndex: number, stitchIndex: number): void {
    this.trackingView.set(true);
    this.pushUndo(partId, this.getProgress(partId));
    this.setProgress(partId, roundIndex, stitchIndex);
  }

  resetPartProgress(partId: string): void {
    this.pushUndo(partId, this.getProgress(partId));
    this.setProgress(partId, 0, 0);
  }

  private pushUndo(partId: string, snap: PartTrackProgress): void {
    this.undoStack.update((stack) => {
      const next = [...stack, { partId, completedRounds: snap.completedRounds, stitchInRound: snap.stitchInRound }];
      return next.length > 50 ? next.slice(next.length - 50) : next;
    });
  }

  formatInstruction(round: ParsedRound): string {
    return round.rawText
      .replace(/^(?:rounds?|rows?|r|foundation)\s*\d*(?:\s*[-–—to]+\s*\d+)?\s*[:.]\s*/i, '')
      .replace(/\[color\s*:\s*[^\]]+\]/gi, '')
      .trim();
  }

  expandedStitches(round: ParsedRound): { kind: string; label: string }[] {
    const out: { kind: string; label: string }[] = [];
    for (const op of round.stitches) {
      const count = op.kind === 'inc' ? 2 : op.kind === 'inc3' ? 3 : 1;
      const prefix = op.loop !== 'both' ? `${op.loop.toUpperCase()} ` : '';
      for (let i = 0; i < count; i++) {
        out.push({ kind: op.kind, label: `${prefix}${op.kind}` });
      }
    }
    return out;
  }

  updateParam<K extends keyof SimulationParams>(key: K, value: number): void {
    this.simParams.update((prev) => ({ ...prev, [key]: value }));
  }

  resetPhysics(): void {
    this.simParams.set({ ...DEFAULT_SIMULATION_PARAMS });
  }

  getPartColor(partId: string, fallback: string): string {
    return this.colorOverrides()[partId] ?? fallback;
  }

  setPartColor(partId: string, hex: string): void {
    this.colorOverrides.update((prev) => ({ ...prev, [partId]: hex }));
  }

  getPartYarnStyle(partId: string, fallback: YarnStyle): YarnStyle {
    return this.yarnStyleOverrides()[partId] ?? fallback;
  }

  togglePartYarnStyle(partId: string, fallback: YarnStyle): void {
    const cur = this.getPartYarnStyle(partId, fallback);
    const next: YarnStyle = cur === 'fuzzy' ? 'smooth' : 'fuzzy';
    this.yarnStyleOverrides.update((prev) => ({ ...prev, [partId]: next }));
  }

  countPartStitches(partId: string): number {
    const graph = this.simulatedGraphs().find((g) => g.partId === partId);
    return graph ? graph.nodes.length : 0;
  }

  onKeyDown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    const key = event.key.toLowerCase();
    const sendCam = (action: CameraCommandType | 'back' | 'left' | 'toggle_ortho') => {
      event.preventDefault();
      this.camCmdSeq++;
      this.cameraCommand.set({ action, seq: this.camCmdSeq });
    };

    // Universal Blender camera hotkeys (work in both Assemble 3D and Track modes)
    if (key === '5' || event.code === 'Numpad5') {
      sendCam('toggle_ortho');
      return;
    }
    if (key === '1' || event.code === 'Numpad1') {
      sendCam(event.ctrlKey ? 'back' : 'front');
      return;
    }
    if (key === '3' || event.code === 'Numpad3') {
      sendCam(event.ctrlKey ? 'left' : 'side');
      return;
    }
    if (key === '7' || event.code === 'Numpad7') {
      sendCam(event.ctrlKey ? 'bottom' : 'top');
      return;
    }
    if (key === '4' || event.code === 'Numpad4') {
      sendCam('rotate_left');
      return;
    }
    if (key === '6' || event.code === 'Numpad6') {
      sendCam('rotate_right');
      return;
    }
    if (key === '8' || event.code === 'Numpad8') {
      sendCam('tilt_up');
      return;
    }
    if (key === '2' || event.code === 'Numpad2') {
      sendCam('tilt_down');
      return;
    }
    if (key === '.' || key === 'f' || event.code === 'NumpadDecimal') {
      sendCam('focus');
      return;
    }
    if (key === 'home' || key === '0' || event.code === 'Numpad0') {
      sendCam('reset');
      return;
    }
    if (key === '=' || key === '+' || event.code === 'NumpadAdd') {
      sendCam('zoom_in');
      return;
    }
    if (key === '-' || event.code === 'NumpadSubtract') {
      sendCam('zoom_out');
      return;
    }

    if (this.assemblyMode()) {
      // A = Select All; Alt+A = Deselect All
      if (key === 'a') {
        event.preventDefault();
        if (event.altKey) {
          this.clearAssemblySelection();
        } else {
          this.selectAllAssembly();
        }
        return;
      }

      // Alt+G: reset selected pieces position; Alt+R: reset rotation
      if (event.altKey && key === 'g') {
        event.preventDefault();
        const ids = new Set(
          this.selectedAssemblies()
            .filter((s) => s.kind === 'part')
            .map((s) => s.id),
        );
        if (ids.size > 0) {
          this.assemblyTransforms.update((list) =>
            list.map((t) => (ids.has(t.instanceId) ? { ...t, x: 0, y: 0, z: 0 } : t)),
          );
        }
        return;
      }
      if (event.altKey && key === 'r') {
        event.preventDefault();
        const ids = new Set(
          this.selectedAssemblies()
            .filter((s) => s.kind === 'part')
            .map((s) => s.id),
        );
        if (ids.size > 0) {
          this.assemblyTransforms.update((list) =>
            list.map((t) => (ids.has(t.instanceId) ? { ...t, rx: 0, ry: 0, rz: 0 } : t)),
          );
        }
        return;
      }
      // Alt+H: unhide all; H: hide selected
      if (event.altKey && key === 'h') {
        event.preventDefault();
        this.assemblyTransforms.update((list) => list.map((t) => ({ ...t, visible: true })));
        this.assemblyProps.update((list) => list.map((p) => ({ ...p, visible: true })));
        return;
      }
      if (key === 'h') {
        const sels = this.selectedAssemblies();
        if (sels.length > 0) {
          event.preventDefault();
          for (const sel of sels) {
            if (sel.kind === 'part') this.toggleTransformVisible(sel.id);
            else this.togglePropVisible(sel.id);
          }
          this.clearAssemblySelection();
        }
        return;
      }

      // G = Modal Grab (follows mouse, click confirm, right-click/Esc cancel)
      // R = Modal Rotate (rotates with mouse, click confirm, right-click/Esc cancel)
      if (key === 'g') {
        event.preventDefault();
        this.gizmoMode.set('translate');
        this.axisLock.set('all');
        if (this.selectedAssemblies().length > 0) {
          this.modalActionSeq++;
          this.modalAction.set({ action: 'grab', seq: this.modalActionSeq });
        }
      } else if (key === 'r') {
        event.preventDefault();
        this.gizmoMode.set('rotate');
        this.axisLock.set('all');
        if (this.selectedAssemblies().length > 0) {
          this.modalActionSeq++;
          this.modalAction.set({ action: 'rotate', seq: this.modalActionSeq });
        }
      } else if (key === 'enter') {
        event.preventDefault();
        this.modalActionSeq++;
        this.modalAction.set({ action: 'confirm', seq: this.modalActionSeq });
      } else if (key === 'x' || key === 'y' || key === 'z') {
        // Blender axis lock (X/Y/Z) or plane lock (Shift+X/Y/Z)
        const desired = event.shiftKey
          ? key === 'x'
            ? 'yz'
            : key === 'y'
              ? 'xz'
              : 'xy'
          : key;
        this.axisLock.set(this.axisLock() === desired ? 'all' : desired);
      } else if (event.key === 'Escape') {
        this.axisLock.set('all');
        this.modalActionSeq++;
        this.modalAction.set({ action: 'cancel', seq: this.modalActionSeq });
        this.clearAssemblySelection();
      }
      return;
    }

    if (this.activeTab() !== 'track') return;

    if (event.code === 'Space') {
      event.preventDefault();
      this.advanceStitch();
    } else if (event.code === 'Enter') {
      event.preventDefault();
      this.completeCurrentRound();
    } else if (event.key === 'z' || event.key === 'Z') {
      event.preventDefault();
      this.stepBack();
    }
  }

  private setProgress(partId: string, completedRounds: number, stitchInRound: number): void {
    this.progressMap.update((prev) => ({
      ...prev,
      [partId]: { completedRounds, stitchInRound },
    }));
  }

  private loadSavedProgress(): Record<string, PartTrackProgress> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private loadSavedState(): SavedStudioState | null {
    try {
      const raw = localStorage.getItem(STATE_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<SavedStudioState> | null;
      if (!parsed || typeof parsed !== 'object') return null;
      const validPreset =
        parsed.activePresetId === 'custom' ||
        this.presets.some((p) => p.id === parsed.activePresetId) ||
        this.savedPatterns().some((p) => p.id === parsed.activePresetId);
      return {
        activePresetId: validPreset && parsed.activePresetId ? parsed.activePresetId : AMIGURUMI_PRESETS[0].id,
        customPatternText: typeof parsed.customPatternText === 'string' ? parsed.customPatternText : undefined,
        patternScale:
          typeof parsed.patternScale === 'number' && Number.isFinite(parsed.patternScale)
            ? Math.max(0.3, Math.min(2, parsed.patternScale))
            : 1,
        lengthScale:
          typeof parsed.lengthScale === 'number' && Number.isFinite(parsed.lengthScale)
            ? Math.max(0.3, Math.min(2.5, parsed.lengthScale))
            : 1,
        selectedPartId: typeof parsed.selectedPartId === 'string' ? parsed.selectedPartId : null,
        renderMode:
          parsed.renderMode === 'stitches' || parsed.renderMode === 'plush' || parsed.renderMode === 'graph'
            ? parsed.renderMode
            : 'stitches',
        trackingView: typeof parsed.trackingView === 'boolean' ? parsed.trackingView : true,
        assemblyMode: typeof parsed.assemblyMode === 'boolean' ? parsed.assemblyMode : true,
        showGhost: typeof parsed.showGhost === 'boolean' ? parsed.showGhost : true,
        showDuplicates: typeof parsed.showDuplicates === 'boolean' ? parsed.showDuplicates : false,
        colorOverrides:
          parsed.colorOverrides && typeof parsed.colorOverrides === 'object' ? parsed.colorOverrides : {},
        yarnStyleOverrides:
          parsed.yarnStyleOverrides && typeof parsed.yarnStyleOverrides === 'object'
            ? parsed.yarnStyleOverrides
            : {},
      };
    } catch {
      return null;
    }
  }

  private loadSavedPatterns(): SavedCustomPattern[] {
    try {
      const raw = localStorage.getItem(PATTERNS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private resolveInitialPatternText(state: SavedStudioState | null): string {
    if (state?.activePresetId === 'custom' && state.customPatternText) {
      return state.customPatternText;
    }
    const saved = this.savedPatterns().find((p) => p.id === state?.activePresetId);
    if (saved) return saved.patternText;
    const preset = this.presets.find((p) => p.id === state?.activePresetId) ?? AMIGURUMI_PRESETS[0];
    return preset.patternText;
  }
}
