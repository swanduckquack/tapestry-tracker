import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AssemblyProp,
  AssemblySelection,
  AssemblyTransform,
  GizmoMode,
} from '../../models/amigurumi-assembly.model';
import { RenderMode, StitchGraph, StitchKind, StitchNode } from '../../models/amigurumi.model';
import { AmigurumiAssemblyService } from '../../services/amigurumi-assembly.service';
import { CameraCommandType } from '../../services/voice-control.service';

export interface PartTrackProgress {
  completedRounds: number; // 0..roundCount (when === roundCount, piece is finished)
  stitchInRound: number; // 0..stitchesInCurrentRound
}

@Component({
  selector: 'app-amigurumi-viewport',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="viewport-wrap">
      <div #canvasHost class="canvas-host"></div>

      @if (modalTransform(); as mt) {
        <div class="modal-hud">
          <strong>{{ mt.mode === 'translate' ? 'GRAB' : 'ROTATE' }}</strong>
          @if (mt.items.length > 1) {
            <span class="axis-tag">{{ mt.items.length }} pcs</span>
          }
          @if (axisLock() !== 'all') {
            <span class="axis-tag">{{ axisLock().toUpperCase() }}</span>
          }
          <span>Move mouse · X/Y/Z axis · Click confirm · Right-click / Esc cancel</span>
        </div>
      }

      <div class="viewport-controls" role="group" aria-label="3D Camera controls">
        <div class="vp-group">
          <button
            type="button"
            class="vp-btn"
            [class.accent]="isOrtho()"
            (click)="toggleProjection()"
            title="Toggle Orthographic / Perspective view (5)"
          >
            {{ isOrtho() ? 'Ortho' : 'Persp' }}
          </button>
          <button
            type="button"
            class="vp-btn"
            [class.accent]="trackpadMode()"
            (click)="trackpadMode.set(!trackpadMode())"
            title="Scroll: Zoom (recommended on Windows & mice — drag to orbit, Shift+drag or Right-drag to pan, scroll/pinch to zoom). 2F Orbit (best on macOS trackpads without scroll axis-lock)."
          >
            {{ trackpadMode() ? '2F Orbit' : 'Scroll: Zoom' }}
          </button>
        </div>
        <div class="vp-group">
          <button type="button" class="vp-btn" (click)="orbitBy(Math.PI / 4, 0)" title="Rotate left (Numpad 4)">↺</button>
          <button type="button" class="vp-btn" (click)="orbitBy(-Math.PI / 4, 0)" title="Rotate right (Numpad 6)">↻</button>
          <button type="button" class="vp-btn" (click)="zoomBy(1.35)" title="Zoom out (-)">−</button>
          <button type="button" class="vp-btn" (click)="zoomBy(0.74)" title="Zoom in (+)">+</button>
        </div>
        <div class="vp-group">
          <button type="button" class="vp-btn accent" (click)="focusActiveOrSelected()" title="Focus selected / current round (F or .)">
            Focus
          </button>
          <button type="button" class="vp-btn" (click)="setViewPreset('top')" title="Top view (7)">
            Top
          </button>
          <button type="button" class="vp-btn" (click)="setViewPreset('front')" title="Front view (1)">
            Front
          </button>
          <button type="button" class="vp-btn" (click)="setViewPreset('side')" title="Side view (3)">
            Side
          </button>
          <button type="button" class="vp-btn" (click)="setViewPreset('bottom')" title="Bottom view (Ctrl+7)">
            Bottom
          </button>
          <button type="button" class="vp-btn" (click)="resetCamera()" title="Fit entire piece (Home)">
            Fit
          </button>
        </div>
      </div>

      <div class="viewport-hint">
        @if (trackpadMode()) {
          Drag / 2-finger orbit · Shift+drag pan · Pinch zoom · 1/3/7 views · F focus
        } @else {
          Drag / Alt+drag orbit · Right-drag / Shift+drag pan · Scroll / Pinch zoom · 1/3/7 views
        }
        @if (axisLock() !== 'all') {
          · Axis: {{ axisLock().toUpperCase() }}
        }
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      height: 100%;
      min-height: 0;
      min-width: 0;
    }

    .viewport-wrap {
      position: relative;
      width: 100%;
      height: 100%;
      border-radius: 12px;
      overflow: hidden;
      background: radial-gradient(circle at 50% 32%, #2a2420 0%, #141210 78%);
      border: 1px solid #2e2925;
    }

    .canvas-host {
      width: 100%;
      height: 100%;
      cursor: grab;
    }

    .canvas-host:active {
      cursor: grabbing;
    }

    .viewport-controls {
      position: absolute;
      bottom: 12px;
      right: 12px;
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
      justify-content: flex-end;
      z-index: 5;
    }

    .vp-group {
      display: inline-flex;
      background: rgba(24, 21, 19, 0.88);
      backdrop-filter: blur(8px);
      border: 1px solid #3f3832;
      border-radius: 8px;
      padding: 2px;
      gap: 2px;
    }

    .vp-btn {
      background: transparent;
      border: none;
      color: #d6cfc7;
      border-radius: 6px;
      padding: 5px 8px;
      font-size: 0.73rem;
      font-weight: 500;
      cursor: pointer;
    }

    .vp-btn:hover {
      background: #2e2925;
      color: #f2ede7;
    }

    .vp-btn.accent {
      color: #e6b47c;
    }

    .modal-hud {
      position: absolute;
      top: 12px;
      left: 50%;
      transform: translateX(-50%);
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: rgba(20, 18, 16, 0.92);
      backdrop-filter: blur(8px);
      border: 1px solid rgba(201, 138, 91, 0.65);
      border-radius: 999px;
      padding: 6px 14px;
      font-size: 0.74rem;
      color: #f2ede7;
      z-index: 10;
      pointer-events: none;
      white-space: nowrap;
    }

    .modal-hud strong {
      color: #e6b47c;
      letter-spacing: 0.04em;
    }

    .axis-tag {
      background: rgba(201, 138, 91, 0.22);
      border: 1px solid rgba(201, 138, 91, 0.5);
      border-radius: 4px;
      padding: 1px 6px;
      font-family: ui-monospace, monospace;
      font-weight: 700;
      color: #ffd18c;
    }

    .viewport-hint {
      position: absolute;
      bottom: 14px;
      left: 14px;
      font-size: 0.72rem;
      color: rgba(168, 159, 148, 0.75);
      pointer-events: none;
      user-select: none;
    }
  `,
})
export class AmigurumiViewportComponent implements AfterViewInit {
  readonly Math = Math;
  readonly graphs = input.required<StitchGraph[]>();
  readonly renderMode = input<RenderMode>('stitches');
  readonly showDuplicates = input<boolean>(false);
  readonly showGhostPreview = input<boolean>(true);
  readonly trackingMode = input<boolean>(true);
  readonly progressByPart = input<Record<string, PartTrackProgress>>({});
  readonly autoFrameKey = input<string>('');
  readonly cameraCommand = input<{ action: CameraCommandType; seq: number } | null>(null);
  readonly assemblyMode = input<boolean>(false);
  readonly assemblyTransforms = input<AssemblyTransform[]>([]);
  readonly assemblyProps = input<AssemblyProp[]>([]);
  readonly selectedAssembly = input<AssemblySelection | null>(null);
  readonly selectedAssemblies = input<AssemblySelection[]>([]);
  readonly gizmoMode = input<GizmoMode>('translate');
  readonly axisLock = input<'all' | 'x' | 'y' | 'z' | 'yz' | 'xz' | 'xy'>('all');
  readonly mirrorPairs = input<boolean>(true);
  readonly modalAction = input<{ action: 'grab' | 'rotate' | 'confirm' | 'cancel'; seq: number } | null>(null);
  readonly trackpadMode = signal<boolean>(false);
  readonly isOrtho = signal<boolean>(false);
  readonly modalTransform = signal<{
    mode: 'translate' | 'rotate';
    pivot: THREE.Vector3;
    pivotScreen: { x: number; y: number };
    startMouse: { x: number; y: number };
    items: {
      obj: THREE.Object3D;
      twinObj: THREE.Object3D | null;
      startPos: THREE.Vector3;
      startRot: THREE.Euler;
      startQuat: THREE.Quaternion;
      twinStartPos: THREE.Vector3 | null;
      twinStartRot: THREE.Euler | null;
    }[];
  } | null>(null);
  readonly partClicked = output<string>();
  readonly assemblySelected = output<{ selection: AssemblySelection | null; additive: boolean }>();
  readonly assemblyTransformChanged = output<{
    instanceId: string;
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    rz: number;
  }>();
  readonly propTransformChanged = output<{ propId: string; x: number; y: number; z: number }>();

  private readonly canvasHost = viewChild.required<ElementRef<HTMLDivElement>>('canvasHost');
  private readonly destroyRef = inject(DestroyRef);
  private readonly assemblySvc = inject(AmigurumiAssemblyService);

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private perspCamera: THREE.PerspectiveCamera | null = null;
  private orthoCamera: THREE.OrthographicCamera | null = null;
  private camera: THREE.PerspectiveCamera | THREE.OrthographicCamera | null = null;
  private controls: OrbitControls | null = null;
  private transformControls: TransformControls | null = null;
  private assemblyObjects = new Map<string, THREE.Object3D>();
  private assemblySelectionHelpers: THREE.Object3D[] = [];
  private isDraggingGizmo = false;
  private contentGroup: THREE.Group | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private animFrameId = 0;
  private lastAutoFrameKey = '';
  private lastCamCmdSeq = 0;
  private lastModalSeq = 0;
  private lastPointerClient = { x: 0, y: 0 };
  private sceneRadius = 10;
  private sceneCenter = new THREE.Vector3(0, 4, 0);
  private activeFocusPoint = new THREE.Vector3(0, 4, 0);
  private activeFocusFacing = new THREE.Vector3(0.45, 0, 0.89);
  private activeFocusRadius = 3;
  private cameraAnim: {
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endTarget: THREE.Vector3;
    startTime: number;
    durationMs: number;
  } | null = null;
  private wheelOrbitVel = { theta: 0, phi: 0 };

  // Shared procedural crochet textures (created once, reused across rebuilds)
  private stitchColorTex: THREE.CanvasTexture | null = null;
  private stitchNormalTex: THREE.CanvasTexture | null = null;
  private fuzzyNormalTex: THREE.CanvasTexture | null = null;
  private stitchHeightTex: THREE.CanvasTexture | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;

  private pointerDownPos = { x: 0, y: 0 };
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();

  constructor() {
    // Fast, zero-rebuild effect for gizmo mode & Blender Z-up axis-lock changes
    effect(() => {
      const gMode = this.gizmoMode();
      const lock = this.axisLock();
      if (this.transformControls) {
        this.transformControls.setMode(gMode);
        // Blender Z-up mapping: Blender X = world X, Blender Y = world Z (depth), Blender Z = world Y (up)
        this.transformControls.showX = lock === 'all' || lock.includes('x');
        this.transformControls.showY = lock === 'all' || lock.includes('z');
        this.transformControls.showZ = lock === 'all' || lock.includes('y');
      }
      if (this.modalTransform()) {
        this.applyModalMouseDelta(this.lastPointerClient.x, this.lastPointerClient.y);
      }
    });

    effect(() => {
      const graphs = this.graphs();
      const mode = this.renderMode();
      const showDupes = this.showDuplicates();
      const ghost = this.showGhostPreview();
      const tracking = this.trackingMode();
      const progress = this.progressByPart();
      const frameKey = this.autoFrameKey();
      const isAssembly = this.assemblyMode();
      const transforms = this.assemblyTransforms();
      const props = this.assemblyProps();
      const sel = this.selectedAssembly();
      const multiSel = this.selectedAssemblies();

      if (!this.scene || !this.contentGroup) return;

      if (!this.isDraggingGizmo && !this.modalTransform()) {
        if (isAssembly) {
          this.rebuildAssemblyScene(
            graphs,
            transforms,
            props,
            mode,
            ghost,
            tracking,
            progress,
            sel,
            multiSel,
          );
        } else {
          this.transformControls?.detach();
          this.assemblyObjects.clear();
          this.assemblySelectionHelpers = [];
          this.rebuildScene(graphs, mode, showDupes, ghost, tracking, progress);
        }
      }

      if (frameKey !== this.lastAutoFrameKey) {
        this.lastAutoFrameKey = frameKey;
        this.resetCamera(false);
      }
    });

    effect(() => {
      const cmd = this.cameraCommand();
      if (!cmd || cmd.seq === this.lastCamCmdSeq) return;
      this.lastCamCmdSeq = cmd.seq;
      this.applyCameraCommand(cmd.action);
    });

    effect(() => {
      const ma = this.modalAction();
      if (!ma || ma.seq === this.lastModalSeq) return;
      this.lastModalSeq = ma.seq;
      if (ma.action === 'grab') {
        this.startModalTransform('translate');
      } else if (ma.action === 'rotate') {
        this.startModalTransform('rotate');
      } else if (ma.action === 'confirm') {
        this.finishModalTransform(true);
      } else if (ma.action === 'cancel') {
        this.finishModalTransform(false);
      }
    });

    this.destroyRef.onDestroy(() => {
      cancelAnimationFrame(this.animFrameId);
      this.resizeObserver?.disconnect();
      this.transformControls?.detach();
      this.transformControls?.dispose();
      this.controls?.dispose();
      this.clearContentGroup();
      this.stitchColorTex?.dispose();
      this.stitchNormalTex?.dispose();
      this.fuzzyNormalTex?.dispose();
      this.stitchHeightTex?.dispose();
      this.envRT?.dispose();
      this.renderer?.dispose();
    });
  }

  ngAfterViewInit(): void {
    const host = this.canvasHost().nativeElement;
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return;
    }

    const scene = new THREE.Scene();
    this.scene = scene;

    const perspCamera = new THREE.PerspectiveCamera(40, width / height, 0.1, 600);
    perspCamera.position.set(16, 14, 24);
    const aspect = width / Math.max(1, height);
    const orthoCamera = new THREE.OrthographicCamera(-12 * aspect, 12 * aspect, 12, -12, -400, 600);
    orthoCamera.position.copy(perspCamera.position);
    this.perspCamera = perspCamera;
    this.orthoCamera = orthoCamera;
    this.camera = perspCamera;
    const camera = perspCamera;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    host.appendChild(renderer.domElement);
    this.renderer = renderer;

    // Subtle studio environment map for natural 3D light falloff
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = this.envRT.texture;
    scene.environmentIntensity = 0.35;
    roomEnv.dispose();
    pmrem.dispose();

    // Click-to-select a piece (distinguish click from orbit drag)
    renderer.domElement.addEventListener('pointerdown', (ev) => {
      this.pointerDownPos = { x: ev.clientX, y: ev.clientY };
    });
    renderer.domElement.addEventListener('pointerup', (ev) => {
      const dist = Math.hypot(
        ev.clientX - this.pointerDownPos.x,
        ev.clientY - this.pointerDownPos.y,
      );
      if (dist < 6) {
        this.handleCanvasClick(ev);
      }
    });

    // Double-click any point on the piece to smoothly focus the orbit camera there
    renderer.domElement.addEventListener('dblclick', (ev) => {
      this.focusCameraOnClick(ev);
    });

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.rotateSpeed = 0.85;
    controls.panSpeed = 1.15;
    controls.zoomSpeed = 1.15;
    controls.enableZoom = false; // Handled by our Blender + Trackpad wheel gesture handler
    controls.screenSpacePanning = true;
    // Blender mouse mapping: Middle-drag orbits (Left-drag also orbits on empty space), Right-drag pans
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.ROTATE,
      RIGHT: THREE.MOUSE.PAN,
    };
    controls.maxDistance = 260;
    controls.minDistance = 2.0;
    controls.minPolarAngle = 0.05;
    controls.maxPolarAngle = Math.PI - 0.05;
    controls.addEventListener('start', () => {
      this.cameraAnim = null;
    });
    // Blender Auto-Perspective: dragging to orbit from an orthographic preset returns smoothly to Perspective
    let lastOrbitButton = -1;
    renderer.domElement.addEventListener('pointerdown', (ev) => {
      lastOrbitButton = ev.button;
    });
    controls.addEventListener('change', () => {
      if (
        this.isOrtho() &&
        !this.cameraAnim &&
        !this.isDraggingGizmo &&
        (lastOrbitButton === 0 || lastOrbitButton === 1)
      ) {
        const curPos = this.camera?.position;
        const tgt = controls.target;
        if (curPos) {
          const d = curPos.clone().sub(tgt).normalize();
          const isAxisAligned =
            Math.abs(d.x) > 0.996 || Math.abs(d.y) > 0.996 || Math.abs(d.z) > 0.996;
          if (!isAxisAligned) {
            this.setProjection(false);
          }
        }
      }
    });
    this.controls = controls;

    // Blender modifier mouse chords (Shift+MMB / Shift+Alt+LMB = Pan, Ctrl+MMB / Ctrl+Alt+LMB = Zoom)
    // and intuitive laptop trackpad gestures (2-finger orbit, Shift+2-finger pan, Pinch zoom)
    this.attachBlenderAndTrackpadGestures(renderer.domElement);

    // 3D TransformControls gizmo for interactive Assembly Mode
    const tControls = new TransformControls(camera, renderer.domElement);
    tControls.setSize(0.75);
    tControls.addEventListener('dragging-changed', (ev) => {
      const dragging = Boolean(ev.value);
      this.isDraggingGizmo = dragging;
      if (this.controls) {
        this.controls.enabled = !dragging;
      }
      if (!dragging) {
        this.emitActiveGizmoTransform();
      }
    });
    tControls.addEventListener('objectChange', () => {
      if (this.isDraggingGizmo) {
        this.emitActiveGizmoTransform();
      }
    });
    const tHelper = tControls.getHelper();
    // Swap Three.js gizmo Green (world Y) and Blue (world Z) handle colors to match Blender Z-up
    // (Red = X left/right, Green = Y front/back, Blue = Z up/down)
    tHelper.traverse((child) => {
      const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (!mat || !mat.color) return;
      const hex = mat.color.getHex();
      if (hex === 0x00ff00 || (mat.color.g > 0.7 && mat.color.r < 0.25 && mat.color.b < 0.25)) {
        mat.color.setHex(0x3b82f6); // Vertical Z-axis = Blender Blue
      } else if (hex === 0x0000ff || (mat.color.b > 0.7 && mat.color.r < 0.25 && mat.color.g < 0.25)) {
        mat.color.setHex(0x4ade80); // Depth Y-axis = Blender Green
      }
    });
    scene.add(tHelper);
    this.transformControls = tControls;

    // Side-raking 3-point studio lighting (NOT front camera-flash!) so white yarn
    // gets real warm highlight-to-shadow 3D modeling across every single stitch
    const hemi = new THREE.HemisphereLight(0xfff5e8, 0x1a1512, 0.28);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff0dc, 1.85);
    keyLight.position.set(-24, 22, 10);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 120;
    keyLight.shadow.camera.left = -28;
    keyLight.shadow.camera.right = 28;
    keyLight.shadow.camera.top = 48;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.radius = 3.5;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x7c98c2, 0.34);
    fillLight.position.set(22, 8, 12);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xf2bc85, 0.95);
    rimLight.position.set(12, 18, -24);
    scene.add(rimLight);

    // Shadow-catching studio tabletop + subtle non-intrusive grid below the bottom cap
    const floorGeom = new THREE.PlaneGeometry(140, 140);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.42 });
    const floor = new THREE.Mesh(floorGeom, floorMat);
    floor.rotation.x = -Math.PI * 0.5;
    floor.position.y = -0.24;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(80, 40, 0x3b342e, 0x221e1b);
    grid.position.y = -0.25;
    const gridMat = grid.material as THREE.Material;
    gridMat.transparent = true;
    gridMat.opacity = 0.35;
    gridMat.depthWrite = false;
    scene.add(grid);

    const contentGroup = new THREE.Group();
    scene.add(contentGroup);
    this.contentGroup = contentGroup;

    // Build procedural crochet textures (albedo + height displacement + tangent-space normal maps)
    const textures = this.createCrochetTextures();
    this.stitchColorTex = textures.colorTex;
    this.stitchNormalTex = textures.normalTex;
    this.fuzzyNormalTex = textures.fuzzyNormalTex;
    this.stitchHeightTex = textures.heightTex;

    this.resizeObserver = new ResizeObserver(() => {
      if (!this.renderer || !this.perspCamera || !this.orthoCamera) return;
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      const asp = w / h;
      this.perspCamera.aspect = asp;
      this.perspCamera.updateProjectionMatrix();
      const halfH = (this.orthoCamera.top - this.orthoCamera.bottom) * 0.5 || 12;
      this.orthoCamera.left = -halfH * asp;
      this.orthoCamera.right = halfH * asp;
      this.orthoCamera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });
    this.resizeObserver.observe(host);

    if (this.assemblyMode()) {
      this.rebuildAssemblyScene(
        this.graphs(),
        this.assemblyTransforms(),
        this.assemblyProps(),
        this.renderMode(),
        this.showGhostPreview(),
        this.trackingMode(),
        this.progressByPart(),
        this.selectedAssembly(),
        this.selectedAssemblies(),
      );
    } else {
      this.rebuildScene(
        this.graphs(),
        this.renderMode(),
        this.showDuplicates(),
        this.showGhostPreview(),
        this.trackingMode(),
        this.progressByPart(),
      );
    }
    this.lastAutoFrameKey = this.autoFrameKey();
    this.resetCamera();

    const animate = () => {
      this.animFrameId = requestAnimationFrame(animate);
      if (this.cameraAnim && this.camera && this.controls) {
        const elapsed = performance.now() - this.cameraAnim.startTime;
        const t = Math.min(1, elapsed / this.cameraAnim.durationMs);
        const ease = 1 - Math.pow(1 - t, 3);
        this.camera.position.lerpVectors(this.cameraAnim.startPos, this.cameraAnim.endPos, ease);
        this.controls.target.lerpVectors(
          this.cameraAnim.startTarget,
          this.cameraAnim.endTarget,
          ease,
        );
        if (t >= 1) this.cameraAnim = null;
      } else if (
        this.camera &&
        this.controls &&
        (Math.abs(this.wheelOrbitVel.theta) > 1e-5 || Math.abs(this.wheelOrbitVel.phi) > 1e-5)
      ) {
        // Smooth damped 2-finger trackpad orbit (auto-returns to Perspective like Blender)
        if (this.isOrtho()) this.setProjection(false);
        const offset = this.camera.position.clone().sub(this.controls.target);
        const sph = new THREE.Spherical().setFromVector3(offset);
        sph.theta += this.wheelOrbitVel.theta;
        sph.phi = Math.max(0.06, Math.min(Math.PI - 0.06, sph.phi + this.wheelOrbitVel.phi));
        offset.setFromSpherical(sph);
        this.camera.position.copy(this.controls.target).add(offset);
        this.wheelOrbitVel.theta *= 0.72;
        this.wheelOrbitVel.phi *= 0.72;
      }
      this.controls?.update();
      if (this.camera) {
        this.renderer?.render(scene, this.camera);
      }
    };
    animate();
  }

  applyCameraCommand(action: CameraCommandType): void {
    switch (action) {
      case 'toggle_ortho':
        this.toggleProjection();
        break;
      case 'row_focus':
        this.focusActiveOrSelected();
        break;
      case 'zoom_in':
        this.zoomBy(0.62);
        break;
      case 'zoom_out':
        this.zoomBy(1.6);
        break;
      case 'rotate_left':
        this.orbitBy(Math.PI / 4, 0);
        break;
      case 'rotate_right':
        this.orbitBy(-Math.PI / 4, 0);
        break;
      case 'tilt_up':
        this.orbitBy(0, -Math.PI / 7);
        break;
      case 'tilt_down':
        this.orbitBy(0, Math.PI / 7);
        break;
      case 'flip':
        this.orbitBy(Math.PI, 0);
        break;
      case 'focus':
        this.focusActiveOrSelected();
        break;
      case 'top':
      case 'front':
      case 'back':
      case 'side':
      case 'left':
      case 'bottom':
        this.setViewPreset(action);
        break;
      case 'reset':
        this.resetCamera(true);
        break;
    }
  }

  toggleProjection(): void {
    this.setProjection(!this.isOrtho());
  }

  private setProjection(ortho: boolean, explicitHalfH?: number): void {
    if (!this.perspCamera || !this.orthoCamera || !this.controls || !this.renderer) return;
    const w = Math.max(1, this.renderer.domElement.clientWidth);
    const h = Math.max(1, this.renderer.domElement.clientHeight);
    const asp = w / h;
    const target = this.controls.target.clone();

    if (ortho) {
      const srcCam = this.camera ?? this.perspCamera;
      const dist = Math.max(2.2, srcCam.position.distanceTo(target));
      const halfH =
        explicitHalfH ?? dist * Math.tan(((this.perspCamera.fov * Math.PI) / 180) * 0.5);
      this.orthoCamera.left = -halfH * asp;
      this.orthoCamera.right = halfH * asp;
      this.orthoCamera.top = halfH;
      this.orthoCamera.bottom = -halfH;
      this.orthoCamera.zoom = 1;
      this.orthoCamera.position.copy(srcCam.position);
      this.orthoCamera.quaternion.copy(srcCam.quaternion);
      this.orthoCamera.updateProjectionMatrix();

      this.camera = this.orthoCamera;
      this.controls.object = this.orthoCamera;
      if (this.transformControls) this.transformControls.camera = this.orthoCamera;
      this.isOrtho.set(true);
      this.controls.update();
      return;
    }

    if (!this.isOrtho()) return;
    // Orthographic -> Perspective: preserve perceived framing size seamlessly
    const visibleHalfH =
      (this.orthoCamera.top - this.orthoCamera.bottom) / (2 * Math.max(0.05, this.orthoCamera.zoom));
    const equivDist = Math.max(
      2.2,
      Math.min(240, visibleHalfH / Math.tan(((this.perspCamera.fov * Math.PI) / 180) * 0.5)),
    );
    const dir = this.orthoCamera.position.clone().sub(target);
    if (dir.lengthSq() < 1e-6) dir.set(0.5, 0.35, 0.8);
    dir.normalize();
    this.perspCamera.position.copy(target).addScaledVector(dir, equivDist);
    this.perspCamera.lookAt(target);
    this.perspCamera.aspect = asp;
    this.perspCamera.updateProjectionMatrix();

    this.camera = this.perspCamera;
    this.controls.object = this.perspCamera;
    if (this.transformControls) this.transformControls.camera = this.perspCamera;
    this.isOrtho.set(false);
    this.controls.update();
  }

  private getWorldPerPixel(referencePoint?: THREE.Vector3): number {
    if (!this.camera || !this.controls || !this.renderer) return 0.02;
    const h = Math.max(1, this.renderer.domElement.clientHeight);
    if (this.isOrtho() && this.orthoCamera) {
      return (this.orthoCamera.top - this.orthoCamera.bottom) / (Math.max(0.05, this.orthoCamera.zoom) * h);
    }
    const pCam = this.perspCamera!;
    const dist = Math.max(2, pCam.position.distanceTo(referencePoint ?? this.controls.target));
    const fovRad = (pCam.fov * Math.PI) / 180;
    return (2 * dist * Math.tan(fovRad * 0.5)) / h;
  }

  focusActiveOrSelected(): void {
    // Focus views stay Perspective (just like Blender Numpad . / Focus Selected!)
    this.setProjection(false);
    if (this.assemblyMode()) {
      const sel = this.selectedAssembly();
      if (sel) {
        const obj = this.assemblyObjects.get(`${sel.kind}:${sel.id}`);
        if (obj && this.camera && this.controls) {
          const box = new THREE.Box3().setFromObject(obj);
          const sphere = new THREE.Sphere();
          box.getBoundingSphere(sphere);
          const dist = Math.max(5.5, sphere.radius * 3.2);
          const dir = this.camera.position.clone().sub(this.controls.target);
          if (dir.lengthSq() < 1e-4) dir.set(0.45, 0.35, 0.82);
          dir.normalize();
          this.animateCameraTo(sphere.center.clone().addScaledVector(dir, dist), sphere.center, 260);
          return;
        }
      }
    }
    this.focusActiveRound();
  }

  orbitBy(deltaAzimuthRad: number, deltaPolarRad: number): void {
    if (!this.camera || !this.controls) return;
    if (this.isOrtho()) this.setProjection(false);
    const baseTarget = this.cameraAnim ? this.cameraAnim.endTarget.clone() : this.controls.target.clone();
    const basePos = this.cameraAnim ? this.cameraAnim.endPos.clone() : this.camera.position.clone();
    const offset = basePos.sub(baseTarget);
    const sph = new THREE.Spherical().setFromVector3(offset);
    sph.theta += deltaAzimuthRad;
    sph.phi = Math.max(0.08, Math.min(Math.PI - 0.08, sph.phi + deltaPolarRad));
    offset.setFromSpherical(sph);
    const endPos = baseTarget.clone().add(offset);
    this.animateCameraTo(endPos, baseTarget, 240);
  }

  zoomBy(factor: number): void {
    if (!this.camera || !this.controls) return;
    if (this.isOrtho() && this.orthoCamera) {
      this.orthoCamera.zoom = Math.max(0.12, Math.min(18, this.orthoCamera.zoom / factor));
      this.orthoCamera.updateProjectionMatrix();
      this.controls.update();
      return;
    }
    const baseTarget = this.cameraAnim ? this.cameraAnim.endTarget.clone() : this.controls.target.clone();
    const basePos = this.cameraAnim ? this.cameraAnim.endPos.clone() : this.camera.position.clone();
    const offset = basePos.sub(baseTarget);
    const curDist = offset.length() || 10;
    const nextDist = Math.max(2.2, Math.min(240, curDist * factor));
    offset.normalize().multiplyScalar(nextDist);
    const endPos = baseTarget.clone().add(offset);
    this.animateCameraTo(endPos, baseTarget, 220);
  }

  focusActiveRound(): void {
    if (!this.camera || !this.controls) return;
    // Frame the current working row slightly below viewport center by aiming
    // the camera target slightly above the active rim, from a clean ~32° top-down angle
    // facing right toward the active stitch!
    const dist = Math.max(6.2, this.activeFocusRadius * 3.8);
    const target = this.activeFocusPoint.clone();
    target.y += Math.max(0.55, this.activeFocusRadius * 0.35);

    const horizDir = this.activeFocusFacing.clone();
    horizDir.y = 0;
    if (horizDir.lengthSq() < 1e-4) {
      horizDir.set(0.45, 0, 0.89);
    }
    horizDir.normalize();

    const elevRad = (32 * Math.PI) / 180;
    const horizDist = dist * Math.cos(elevRad);
    const vertDist = dist * Math.sin(elevRad);

    const endPos = new THREE.Vector3(
      target.x + horizDir.x * horizDist,
      target.y + vertDist,
      target.z + horizDir.z * horizDist,
    );
    this.animateCameraTo(endPos, target, 280);
  }

  setViewPreset(preset: 'top' | 'front' | 'back' | 'side' | 'left' | 'bottom'): void {
    if (!this.camera || !this.controls) return;
    const target = this.sceneCenter.clone();
    const dist = Math.max(12, this.sceneRadius * 2.5);
    const orthoHalfH = Math.max(4.5, this.sceneRadius * 1.25);
    // Switch to true Orthographic projection for all axis preset views (just like Blender 1/3/7!)
    this.setProjection(true, orthoHalfH);
    const endPos = target.clone();
    if (preset === 'top') {
      endPos.add(new THREE.Vector3(0, dist, 0.02));
    } else if (preset === 'bottom') {
      endPos.add(new THREE.Vector3(0, -dist, 0.02));
    } else if (preset === 'side') {
      endPos.add(new THREE.Vector3(dist, 0, 0));
    } else if (preset === 'left') {
      endPos.add(new THREE.Vector3(-dist, 0, 0));
    } else if (preset === 'back') {
      endPos.add(new THREE.Vector3(0, 0, -dist));
    } else {
      endPos.add(new THREE.Vector3(0, 0, dist));
    }
    this.animateCameraTo(endPos, target, 240);
  }

  private attachBlenderAndTrackpadGestures(dom: HTMLElement): void {
    // 1. Wheel / Trackpad gestures:
    //    - Pinch-to-zoom (ctrlKey) -> smooth Zoom
    //    - Shift + 2-finger scroll -> smooth Pan
    //    - Trackpad mode 2-finger scroll -> smooth Orbit (discrete mouse wheel zooms in Mouse mode)
    const onWheel = (ev: WheelEvent) => {
      if (!this.camera || !this.controls) return;
      ev.preventDefault();
      this.cameraAnim = null;

      // Shift + scroll/2-finger -> screen-space Pan
      if (ev.shiftKey && !ev.ctrlKey) {
        this.panCameraByPixels(ev.deltaX * 0.9, ev.deltaY * 0.9);
        return;
      }

      // Pinch-to-zoom (ctrlKey) OR standard Scroll: Zoom mode (recommended on Windows trackpads & mice)
      if (ev.ctrlKey || !this.trackpadMode()) {
        const delta = Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : ev.deltaX;
        const zoomFactor = Math.exp(delta * (ev.ctrlKey ? 0.0085 : 0.0018));
        if (this.isOrtho() && this.orthoCamera) {
          this.orthoCamera.zoom = Math.max(0.12, Math.min(18, this.orthoCamera.zoom / zoomFactor));
          this.orthoCamera.updateProjectionMatrix();
          this.controls.update();
          return;
        }
        const offset = this.camera.position.clone().sub(this.controls.target);
        const nextDist = Math.max(2.0, Math.min(260, offset.length() * zoomFactor));
        offset.normalize().multiplyScalar(nextDist);
        this.camera.position.copy(this.controls.target).add(offset);
        this.controls.update();
        return;
      }

      // Opt-in 2F Orbit mode (for macOS trackpads without OS scroll-axis rail lock)
      this.wheelOrbitVel.theta -= ev.deltaX * 0.0028;
      this.wheelOrbitVel.phi -= ev.deltaY * 0.0028;
    };

    // 2. Blender Emulate-3-Button-Mouse & Trackpad drags:
    //    - Alt+LMB drag -> Free 360° Orbit anywhere (even over gizmo/pieces)
    //    - Shift+LMB drag (>5px) / Shift+MMB / Shift+Alt+LMB -> Pan (Shift+Click still multi-selects)
    //    - Ctrl+MMB / Ctrl+Alt+LMB -> Smooth drag-zoom
    let chordMode: 'none' | 'orbit' | 'pan' | 'zoom' = 'none';
    let pendingShiftPan: { x: number; y: number } | null = null;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (ev: PointerEvent) => {
      // Blender modal Grab/Rotate: Left-click confirms, Right-click cancels!
      if (this.modalTransform()) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.button === 2) {
          this.finishModalTransform(false);
        } else if (ev.button === 0) {
          this.finishModalTransform(true);
        }
        return;
      }

      // Shift + Left-drag -> Pan once moved > 5px (keeps Shift+Click multi-select working)
      if (ev.button === 0 && ev.shiftKey && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
        pendingShiftPan = { x: ev.clientX, y: ev.clientY };
        lastX = ev.clientX;
        lastY = ev.clientY;
        return;
      }

      const isMiddle = ev.button === 1;
      const isAltLeft = ev.button === 0 && ev.altKey;
      if (!isMiddle && !isAltLeft) return;

      if (ev.shiftKey) {
        chordMode = 'pan';
      } else if (ev.ctrlKey || ev.metaKey) {
        chordMode = 'zoom';
      } else if (isAltLeft) {
        chordMode = 'orbit';
      } else {
        return;
      }

      ev.preventDefault();
      ev.stopPropagation();
      this.cameraAnim = null;
      lastX = ev.clientX;
      lastY = ev.clientY;
      if (this.controls) this.controls.enabled = false;
    };

    const onContextMenu = (ev: MouseEvent) => {
      if (this.modalTransform()) {
        ev.preventDefault();
        this.finishModalTransform(false);
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      this.lastPointerClient = { x: ev.clientX, y: ev.clientY };

      if (this.modalTransform()) {
        this.applyModalMouseDelta(ev.clientX, ev.clientY);
        return;
      }

      if (pendingShiftPan && chordMode === 'none') {
        const moved = Math.hypot(ev.clientX - pendingShiftPan.x, ev.clientY - pendingShiftPan.y);
        if (moved > 5) {
          chordMode = 'pan';
          pendingShiftPan = null;
          this.cameraAnim = null;
          if (this.controls) this.controls.enabled = false;
        }
      }

      if (chordMode === 'none' || !this.camera || !this.controls) return;
      const dx = ev.clientX - lastX;
      const dy = ev.clientY - lastY;
      lastX = ev.clientX;
      lastY = ev.clientY;

      if (chordMode === 'orbit') {
        if (this.isOrtho()) this.setProjection(false);
        const offset = this.camera.position.clone().sub(this.controls.target);
        const sph = new THREE.Spherical().setFromVector3(offset);
        sph.theta -= dx * 0.0075;
        sph.phi = Math.max(0.06, Math.min(Math.PI - 0.06, sph.phi - dy * 0.0075));
        offset.setFromSpherical(sph);
        this.camera.position.copy(this.controls.target).add(offset);
        this.controls.update();
      } else if (chordMode === 'pan') {
        this.panCameraByPixels(-dx, -dy);
      } else if (chordMode === 'zoom') {
        const factor = Math.exp(dy * 0.008);
        if (this.isOrtho() && this.orthoCamera) {
          this.orthoCamera.zoom = Math.max(0.12, Math.min(18, this.orthoCamera.zoom / factor));
          this.orthoCamera.updateProjectionMatrix();
          this.controls.update();
        } else {
          const offset = this.camera.position.clone().sub(this.controls.target);
          const nextDist = Math.max(2.0, Math.min(260, offset.length() * factor));
          offset.normalize().multiplyScalar(nextDist);
          this.camera.position.copy(this.controls.target).add(offset);
          this.controls.update();
        }
      }
    };

    const onPointerUp = () => {
      pendingShiftPan = null;
      if (chordMode !== 'none') {
        chordMode = 'none';
        if (this.controls && !this.isDraggingGizmo && !this.modalTransform()) {
          this.controls.enabled = true;
        }
      }
    };

    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('pointerdown', onPointerDown, true);
    dom.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    this.destroyRef.onDestroy(() => {
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('pointerdown', onPointerDown, true);
      dom.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    });
  }

  private panCameraByPixels(dx: number, dy: number): void {
    if (!this.camera || !this.controls || !this.renderer) return;
    const worldPerPx = this.getWorldPerPixel();

    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);

    const delta = new THREE.Vector3()
      .addScaledVector(right, dx * worldPerPx)
      .addScaledVector(up, -dy * worldPerPx);

    this.camera.position.add(delta);
    this.controls.target.add(delta);
    this.controls.update();
  }

  resetCamera(smooth = true): void {
    if (!this.camera || !this.controls) return;
    this.setProjection(false);
    const dist = Math.max(7, this.sceneRadius * 2.35);
    const target = this.sceneCenter.clone();
    const endPos = new THREE.Vector3(
      target.x + dist * 0.52,
      target.y + dist * 0.36,
      target.z + dist * 0.82,
    );
    if (smooth) {
      this.animateCameraTo(endPos, target, 280);
    } else {
      this.cameraAnim = null;
      this.controls.target.copy(target);
      this.camera.position.copy(endPos);
      this.camera.lookAt(target);
      this.controls.update();
    }
  }

  private animateCameraTo(endPos: THREE.Vector3, endTarget: THREE.Vector3, durationMs: number): void {
    if (!this.camera || !this.controls) return;
    this.cameraAnim = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      startTime: performance.now(),
      durationMs,
    };
  }

  private focusCameraOnClick(ev: MouseEvent): void {
    if (!this.renderer || !this.camera || !this.controls || !this.contentGroup) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.contentGroup.children, true);
    if (hits.length > 0) {
      const hitPt = hits[0].point;
      const offset = this.camera.position.clone().sub(this.controls.target);
      this.controls.target.copy(hitPt);
      this.camera.position.copy(hitPt).add(offset);
      this.controls.update();
    }
  }

  private startModalTransform(mode: 'translate' | 'rotate'): void {
    if (!this.assemblyMode() || !this.camera || !this.renderer) return;
    const selections =
      this.selectedAssemblies().length > 0
        ? this.selectedAssemblies()
        : this.selectedAssembly()
          ? [this.selectedAssembly()!]
          : [];
    if (selections.length === 0) return;

    // If already in a modal transform, restore first before switching mode (e.g. G -> R)
    if (this.modalTransform()) {
      this.finishModalTransform(false);
    }

    const selectedKeySet = new Set(selections.map((s) => `${s.kind}:${s.id}`));
    const items: NonNullable<ReturnType<typeof this.modalTransform>>['items'] = [];
    const pivot = new THREE.Vector3();

    for (const sel of selections) {
      const obj = this.assemblyObjects.get(`${sel.kind}:${sel.id}`);
      if (!obj) continue;

      let twinObj: THREE.Object3D | null = null;
      if (this.mirrorPairs()) {
        if (sel.kind === 'part') {
          const transforms = this.assemblyTransforms();
          const tr = transforms.find((t) => t.instanceId === sel.id);
          if (tr) {
            const twinCopy = tr.copyIndex % 2 === 0 ? tr.copyIndex + 1 : tr.copyIndex - 1;
            const twin = transforms.find((t) => t.partId === tr.partId && t.copyIndex === twinCopy);
            if (twin && !selectedKeySet.has(`part:${twin.instanceId}`)) {
              twinObj = this.assemblyObjects.get(`part:${twin.instanceId}`) ?? null;
            }
          }
        } else {
          const prop = this.assemblyProps().find((p) => p.id === sel.id);
          if (prop?.pairId && !selectedKeySet.has(`prop:${prop.pairId}`)) {
            twinObj = this.assemblyObjects.get(`prop:${prop.pairId}`) ?? null;
          }
        }
      }

      pivot.add(obj.position);
      items.push({
        obj,
        twinObj,
        startPos: obj.position.clone(),
        startRot: obj.rotation.clone(),
        startQuat: obj.quaternion.clone(),
        twinStartPos: twinObj ? twinObj.position.clone() : null,
        twinStartRot: twinObj ? twinObj.rotation.clone() : null,
      });
    }

    if (items.length === 0) return;
    pivot.divideScalar(items.length);

    const rect = this.renderer.domElement.getBoundingClientRect();
    const projected = pivot.clone().project(this.camera);
    const pivotScreen = {
      x: rect.left + (projected.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-projected.y * 0.5 + 0.5) * rect.height,
    };

    this.transformControls?.detach();
    if (this.controls) this.controls.enabled = false;
    this.cameraAnim = null;

    this.modalTransform.set({
      mode,
      pivot,
      pivotScreen,
      startMouse: { ...this.lastPointerClient },
      items,
    });
  }

  private applyModalMouseDelta(clientX: number, clientY: number): void {
    const mt = this.modalTransform();
    if (!mt || !this.camera || !this.renderer) return;

    const lock = this.axisLock();
    const dx = clientX - mt.startMouse.x;
    const dy = clientY - mt.startMouse.y;

    if (mt.mode === 'translate') {
      const worldPerPx = this.getWorldPerPixel(mt.pivot);

      const camRight = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
      const camUp = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
      const delta = new THREE.Vector3()
        .addScaledVector(camRight, dx * worldPerPx)
        .addScaledVector(camUp, -dy * worldPerPx);

      // Blender Z-up axis lock: Blender X = world X, Blender Y = world Z (depth), Blender Z = world Y (up)
      if (lock !== 'all') {
        if (!lock.includes('x')) delta.x = 0;
        if (!lock.includes('z')) delta.y = 0;
        if (!lock.includes('y')) delta.z = 0;
      }

      for (const it of mt.items) {
        it.obj.position.copy(it.startPos).add(delta);
        if (it.twinObj) {
          it.twinObj.position.set(-it.obj.position.x, it.obj.position.y, it.obj.position.z);
        }
      }
      return;
    }

    // Modal Rotate around shared median pivot (just like Blender R on multi-select!)
    const startAng = Math.atan2(
      mt.startMouse.y - mt.pivotScreen.y,
      mt.startMouse.x - mt.pivotScreen.x,
    );
    const curAng = Math.atan2(clientY - mt.pivotScreen.y, clientX - mt.pivotScreen.x);
    let dAngle = -(curAng - startAng);
    if (Math.hypot(mt.startMouse.x - mt.pivotScreen.x, mt.startMouse.y - mt.pivotScreen.y) < 8) {
      dAngle = dx * 0.015;
    }

    // Blender Z-up rotation axis: X = (1,0,0), Y (depth) = (0,0,1), Z (up) = (0,1,0)
    const qDelta = new THREE.Quaternion();
    if (lock === 'x') {
      qDelta.setFromAxisAngle(new THREE.Vector3(1, 0, 0), dAngle);
    } else if (lock === 'y') {
      qDelta.setFromAxisAngle(new THREE.Vector3(0, 0, 1), dAngle);
    } else if (lock === 'z') {
      qDelta.setFromAxisAngle(new THREE.Vector3(0, 1, 0), dAngle);
    } else {
      const camForward = new THREE.Vector3();
      this.camera.getWorldDirection(camForward);
      qDelta.setFromAxisAngle(camForward.normalize(), -dAngle);
    }

    for (const it of mt.items) {
      const rel = it.startPos.clone().sub(mt.pivot).applyQuaternion(qDelta);
      it.obj.position.copy(mt.pivot).add(rel);
      it.obj.quaternion.copy(qDelta).multiply(it.startQuat);
      it.obj.rotation.setFromQuaternion(it.obj.quaternion);

      if (it.twinObj) {
        it.twinObj.position.set(-it.obj.position.x, it.obj.position.y, it.obj.position.z);
        it.twinObj.rotation.set(it.obj.rotation.x, -it.obj.rotation.y, -it.obj.rotation.z);
      }
    }
  }

  private finishModalTransform(confirm: boolean): void {
    const mt = this.modalTransform();
    if (!mt) return;

    if (!confirm) {
      for (const it of mt.items) {
        it.obj.position.copy(it.startPos);
        it.obj.rotation.copy(it.startRot);
        if (it.twinObj && it.twinStartPos && it.twinStartRot) {
          it.twinObj.position.copy(it.twinStartPos);
          it.twinObj.rotation.copy(it.twinStartRot);
        }
      }
    }

    const items = mt.items;
    this.modalTransform.set(null);
    if (this.controls) this.controls.enabled = true;
    if (items.length === 1) {
      this.transformControls?.attach(items[0].obj);
    }

    if (confirm) {
      for (const it of items) {
        this.emitTransformForObject(it.obj);
      }
    }
  }

  private emitActiveGizmoTransform(): void {
    const obj = this.transformControls?.object;
    if (!obj) return;
    this.emitTransformForObject(obj);
  }

  private emitTransformForObject(obj: THREE.Object3D): void {
    const round2 = (v: number) => Math.round(v * 100) / 100;
    if (obj.userData['assemblyInstanceId']) {
      // Subtract pivot offset so saved (x, y, z) stays consistent with base layout coordinates
      const pOff = (obj.userData['pivotOffset'] as THREE.Vector3 | undefined) ?? new THREE.Vector3();
      this.assemblyTransformChanged.emit({
        instanceId: obj.userData['assemblyInstanceId'] as string,
        x: round2(obj.position.x - pOff.x),
        y: round2(obj.position.y - pOff.y),
        z: round2(obj.position.z - pOff.z),
        rx: round2(obj.rotation.x),
        ry: round2(obj.rotation.y),
        rz: round2(obj.rotation.z),
      });
    } else if (obj.userData['propId']) {
      this.propTransformChanged.emit({
        propId: obj.userData['propId'] as string,
        x: round2(obj.position.x),
        y: round2(obj.position.y),
        z: round2(obj.position.z),
      });
    }
  }

  private handleCanvasClick(ev: PointerEvent): void {
    if (!this.renderer || !this.camera || !this.contentGroup || this.isDraggingGizmo || this.modalTransform()) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.contentGroup.children, true);

    if (this.assemblyMode()) {
      const additive = ev.shiftKey;
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          if (obj.userData?.['assemblyInstanceId']) {
            this.assemblySelected.emit({
              selection: {
                kind: 'part',
                id: obj.userData['assemblyInstanceId'] as string,
              },
              additive,
            });
            return;
          }
          if (obj.userData?.['propId']) {
            this.assemblySelected.emit({
              selection: {
                kind: 'prop',
                id: obj.userData['propId'] as string,
              },
              additive,
            });
            return;
          }
          obj = obj.parent;
        }
      }
      if (!additive) {
        this.assemblySelected.emit({ selection: null, additive: false });
      }
      return;
    }

    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        if (obj.userData?.['partId']) {
          this.partClicked.emit(obj.userData['partId'] as string);
          return;
        }
        obj = obj.parent;
      }
    }
  }

  private clearContentGroup(): void {
    if (!this.contentGroup) return;
    while (this.contentGroup.children.length > 0) {
      const child = this.contentGroup.children[0];
      this.contentGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => m.dispose());
        } else if (mat) {
          mat.dispose();
        }
      });
    }
  }

  private rebuildScene(
    graphs: StitchGraph[],
    mode: RenderMode,
    showDuplicates: boolean,
    showGhostPreview: boolean,
    trackingMode: boolean,
    progressByPart: Record<string, PartTrackProgress>,
  ): void {
    if (!this.contentGroup) return;
    this.clearContentGroup();

    const items: { graph: StitchGraph; copyIndex: number }[] = [];
    for (const g of graphs) {
      const copies = showDuplicates ? g.quantity : 1;
      for (let c = 0; c < copies; c++) {
        items.push({ graph: g, copyIndex: c });
      }
    }
    if (items.length === 0) return;

    // Smart tabletop layout: single piece centered at origin;
    // multiple pieces arranged in a balanced 1- or 2-row showcase
    const cols = items.length <= 3 ? items.length : Math.ceil(items.length / 2);
    const spacingX = 3.6;
    const spacingZ = 4.2;

    const rows: { graph: StitchGraph; copyIndex: number }[][] = [];
    for (let i = 0; i < items.length; i += cols) {
      rows.push(items.slice(i, i + cols));
    }

    const overallBox = new THREE.Box3();
    let cursorZ = -((rows.length - 1) * spacingZ) * 0.5;

    for (const rowItems of rows) {
      const widths = rowItems.map((it) => Math.max(2.6, it.graph.bounds.width));
      const rowWidth =
        widths.reduce((a, b) => a + b, 0) + spacingX * Math.max(0, rowItems.length - 1);
      let cursorX = -rowWidth * 0.5;
      let maxDepth = 0;

      for (let idx = 0; idx < rowItems.length; idx++) {
        const { graph } = rowItems[idx];
        const offsetX = rowItems.length === 1 ? 0 : cursorX + widths[idx] * 0.5;
        cursorX += widths[idx] + spacingX;
        maxDepth = Math.max(maxDepth, graph.bounds.depth);

        const prog = trackingMode
          ? (progressByPart[graph.partId] ?? { completedRounds: 0, stitchInRound: 0 })
          : undefined;
        const pieceGroup = this.buildPieceObject(graph, mode, showGhostPreview, prog);
        pieceGroup.userData['partId'] = graph.partId;
        pieceGroup.position.set(offsetX, 0, cursorZ);
        this.contentGroup.add(pieceGroup);
        overallBox.expandByObject(pieceGroup);

        // Track the active working round's 3D center & active stitch facing direction for "Focus"
        if (idx === 0 || items.length === 1) {
          const focusRoundIdx = prog
            ? Math.min(graph.roundCount - 1, prog.completedRounds)
            : Math.floor(graph.roundCount * 0.5);
          const focusNodes = graph.nodes.filter((n) => n.roundIndex === focusRoundIdx);
          if (focusNodes.length > 0) {
            let fx = 0;
            let fy = 0;
            let fz = 0;
            for (const fn of focusNodes) {
              fx += fn.x;
              fy += fn.y;
              fz += fn.z;
            }
            const cxLocal = fx / focusNodes.length;
            const czLocal = fz / focusNodes.length;
            this.activeFocusPoint.set(cxLocal + offsetX, fy / focusNodes.length, czLocal + cursorZ);
            this.activeFocusRadius = Math.max(2.0, graph.bounds.width * 0.65);

            // Compute facing vector pointing toward the active stitch so Focus faces your working edge
            const sortedFocus =
              graph.mode === 'round' && focusNodes.length >= 2
                ? [...focusNodes].sort((a, b) => {
                    const angA = (Math.atan2(a.z - czLocal, a.x - cxLocal) + Math.PI * 2) % (Math.PI * 2);
                    const angB = (Math.atan2(b.z - czLocal, b.x - cxLocal) + Math.PI * 2) % (Math.PI * 2);
                    return angA - angB;
                  })
                : focusNodes;
            const stIdx = Math.min(sortedFocus.length - 1, Math.max(0, prog?.stitchInRound ?? 0));
            const stNode = sortedFocus[stIdx];
            const dirX = stNode.x - cxLocal;
            const dirZ = stNode.z - czLocal;
            if (Math.hypot(dirX, dirZ) > 0.05) {
              this.activeFocusFacing.set(dirX, 0, dirZ).normalize();
            } else {
              this.activeFocusFacing.set(0.45, 0, 0.89);
            }
          }
        }
      }

      cursorZ += Math.max(spacingZ, maxDepth + 2.4);
    }

    if (!overallBox.isEmpty()) {
      const sphere = new THREE.Sphere();
      overallBox.getBoundingSphere(sphere);
      this.sceneCenter.copy(sphere.center);
      this.sceneRadius = Math.max(2.8, sphere.radius);
    }
  }

  private disposeObject3D(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).geometry) {
        (obj as THREE.Mesh).geometry.dispose();
      }
      const mat = (obj as THREE.Mesh).material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m.dispose());
      } else if (mat) {
        mat.dispose();
      }
    });
  }

  private rebuildAssemblyScene(
    graphs: StitchGraph[],
    transforms: AssemblyTransform[],
    props: AssemblyProp[],
    mode: RenderMode,
    showGhostPreview: boolean,
    trackingMode: boolean,
    progressByPart: Record<string, PartTrackProgress>,
    selected: AssemblySelection | null,
    multiSelected: AssemblySelection[] = [],
  ): void {
    if (!this.contentGroup) return;

    // Clear old selection helpers without rebuilding piece geometry
    for (const h of this.assemblySelectionHelpers) {
      this.contentGroup.remove(h);
      this.disposeObject3D(h);
    }
    this.assemblySelectionHelpers = [];

    // If we just switched from Track Piece mode, clear non-assembly content first
    if (this.assemblyObjects.size === 0 && this.contentGroup.children.length > 0) {
      this.clearContentGroup();
    }

    const graphByPartId = new Map(graphs.map((g) => [g.partId, g]));
    const activeKeys = new Set<string>();
    const overallBox = new THREE.Box3();

    for (const tr of transforms) {
      if (!tr.visible) continue;
      const baseGraph = graphByPartId.get(tr.partId);
      if (!baseGraph) continue;

      const key = `part:${tr.instanceId}`;
      activeKeys.add(key);

      const prog = trackingMode
        ? (progressByPart[baseGraph.partId] ?? { completedRounds: 0, stitchInRound: 0 })
        : undefined;
      const firstNode = baseGraph.nodes[0];
      const geomSig = `${baseGraph.partId}|${baseGraph.nodes.length}|${baseGraph.yarnStyle}|${firstNode ? `${firstNode.color}:${firstNode.x.toFixed(2)},${firstNode.y.toFixed(2)}` : ''}|${mode}|${showGhostPreview}|${trackingMode}|${prog ? `${prog.completedRounds}:${prog.stitchInRound}` : 'full'}|${tr.flatten.toFixed(3)}|${tr.curve.toFixed(3)}`;

      let pieceGroup = this.assemblyObjects.get(key);
      if (!pieceGroup || pieceGroup.userData['geomSig'] !== geomSig) {
        if (pieceGroup) {
          if (this.transformControls?.object === pieceGroup) {
            this.transformControls.detach();
          }
          this.contentGroup.remove(pieceGroup);
          this.disposeObject3D(pieceGroup);
        }

        const modGraph = this.assemblySvc.applyShapeModifiers(baseGraph, tr.flatten, tr.curve);
        const useLightSurface = modGraph.nodes.length > 4000;
        const innerGroup = this.buildPieceObject(
          modGraph,
          mode,
          showGhostPreview,
          prog,
          useLightSurface,
        );

        // Always center the object's origin & gizmo pivot on its true 3D geometry center!
        const localBox = new THREE.Box3().setFromObject(innerGroup);
        const localCenter = new THREE.Vector3();
        if (!localBox.isEmpty()) {
          localBox.getCenter(localCenter);
          innerGroup.position.sub(localCenter);
        }

        pieceGroup = new THREE.Group();
        pieceGroup.add(innerGroup);
        pieceGroup.userData['assemblyInstanceId'] = tr.instanceId;
        pieceGroup.userData['partId'] = tr.partId;
        pieceGroup.userData['pivotOffset'] = localCenter.clone();
        pieceGroup.userData['geomSig'] = geomSig;

        this.contentGroup.add(pieceGroup);
        this.assemblyObjects.set(key, pieceGroup);
      }

      const pivotOffset = (pieceGroup.userData['pivotOffset'] as THREE.Vector3 | undefined) ?? new THREE.Vector3();
      pieceGroup.position.set(tr.x + pivotOffset.x, tr.y + pivotOffset.y, tr.z + pivotOffset.z);
      pieceGroup.rotation.set(tr.rx, tr.ry, tr.rz);
      overallBox.expandByObject(pieceGroup);
    }

    // Render / reuse accessory props (glossy Safety Eyes & fluffy Pom Poms)
    for (const prop of props) {
      if (!prop.visible) continue;
      const key = `prop:${prop.id}`;
      activeKeys.add(key);
      const propSig = `${prop.kind}|${prop.color}|${prop.radius}`;
      let propObj = this.assemblyObjects.get(key);
      if (!propObj || propObj.userData['geomSig'] !== propSig) {
        if (propObj) {
          if (this.transformControls?.object === propObj) {
            this.transformControls.detach();
          }
          this.contentGroup.remove(propObj);
          this.disposeObject3D(propObj);
        }
        propObj = this.buildPropObject(prop);
        propObj.userData['propId'] = prop.id;
        propObj.userData['geomSig'] = propSig;
        this.contentGroup.add(propObj);
        this.assemblyObjects.set(key, propObj);
      }
      propObj.position.set(prop.x, prop.y, prop.z);
      overallBox.expandByObject(propObj);
    }

    // Remove hidden or deleted pieces/props
    for (const [key, obj] of Array.from(this.assemblyObjects.entries())) {
      if (!activeKeys.has(key)) {
        if (this.transformControls?.object === obj) {
          this.transformControls.detach();
        }
        this.contentGroup.remove(obj);
        this.disposeObject3D(obj);
        this.assemblyObjects.delete(key);
      }
    }

    if (!overallBox.isEmpty()) {
      const sphere = new THREE.Sphere();
      overallBox.getBoundingSphere(sphere);
      this.sceneCenter.copy(sphere.center);
      this.sceneRadius = Math.max(4, sphere.radius);
      this.activeFocusPoint.copy(sphere.center);
      this.activeFocusRadius = Math.max(3, sphere.radius * 0.65);
    }

    // Highlight multi-selected items with subtle warm selection box helpers
    const activeList =
      multiSelected.length > 0 ? multiSelected : selected ? [selected] : [];
    if (activeList.length > 1) {
      for (const item of activeList) {
        const obj = this.assemblyObjects.get(`${item.kind}:${item.id}`);
        if (obj) {
          const helper = new THREE.BoxHelper(obj, 0xe6a15c);
          this.contentGroup.add(helper);
          this.assemblySelectionHelpers.push(helper);
        }
      }
    }

    // Attach 3D TransformControls gizmo when a single piece/prop is selected
    if (activeList.length === 1 && this.transformControls) {
      const only = activeList[0];
      const targetObj = this.assemblyObjects.get(`${only.kind}:${only.id}`);
      if (targetObj && this.transformControls.object !== targetObj) {
        this.transformControls.attach(targetObj);
      }
    } else if (this.transformControls?.object) {
      this.transformControls.detach();
    }
  }

  private buildPropObject(prop: AssemblyProp): THREE.Object3D {
    const geom = new THREE.SphereGeometry(prop.radius, 20, 16);
    if (prop.kind === 'eye') {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(prop.color),
        roughness: 0.08,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.castShadow = true;
      return mesh;
    }

    // Fluffy yarn pom-pom
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(prop.color),
      normalMap: this.fuzzyNormalTex,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughness: 0.96,
      sheen: 0.95,
      sheenRoughness: 0.62,
      sheenColor: new THREE.Color(0xfff7ec),
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildPieceObject(
    graph: StitchGraph,
    mode: RenderMode,
    showGhostPreview: boolean,
    progress?: PartTrackProgress,
    preferLightUvSurface = false,
  ): THREE.Group {
    const group = new THREE.Group();
    if (graph.nodes.length === 0) return group;

    const completedRounds = progress ? Math.min(graph.roundCount, progress.completedRounds) : graph.roundCount;
    const isTrackingInProgress = progress !== undefined && completedRounds < graph.roundCount;
    const activeRoundIdx = completedRounds; // 0-indexed round currently being crocheted

    if (mode === 'graph') {
      group.add(this.createGraphOverlay(graph, isTrackingInProgress ? activeRoundIdx : graph.roundCount));
      return group;
    }

    const useYarnTexture = mode === 'stitches';
    const use3DLoops = useYarnTexture && !preferLightUvSurface;

    if (!isTrackingInProgress) {
      // Full finished piece: in Crochet mode render 100% pure connected yarn (zero solid inner core!)
      if (use3DLoops) {
        const loops = this.createConnectedYarnMesh(graph, graph.roundCount, 0);
        if (loops) group.add(loops);
      } else {
        const mesh = this.createUvCrochetMesh(graph, 0, graph.roundCount - 1, useYarnTexture, false, false);
        if (mesh) group.add(mesh);
      }
      return group;
    }

    // 1. Completed rounds + partial active round:
    //    In Crochet mode, pure connected 3D yarn strands render everything (no solid core slab).
    //    In Smooth mode (or ultra-dense fallback), render the smooth UV surface mesh.
    const stitchInRound = progress?.stitchInRound ?? 0;
    if (use3DLoops) {
      const loops = this.createConnectedYarnMesh(graph, completedRounds, stitchInRound);
      if (loops) group.add(loops);
    } else {
      if (completedRounds > 0) {
        const doneMesh = this.createUvCrochetMesh(
          graph,
          0,
          Math.min(graph.roundCount - 1, completedRounds - 1),
          useYarnTexture,
          false,
          false,
        );
        if (doneMesh) group.add(doneMesh);
      }
      if (stitchInRound > 0 && activeRoundIdx > 0 && activeRoundIdx < graph.roundCount) {
        const partialMesh = this.createPartialActiveRoundMesh(
          graph,
          activeRoundIdx - 1,
          activeRoundIdx,
          stitchInRound,
          useYarnTexture,
          false,
        );
        if (partialMesh) group.add(partialMesh);
      }
    }

    // 4. Delicate stitch-marker ring at the working edge
    const activeBand = this.createActiveRoundHighlight(
      graph,
      activeRoundIdx,
      stitchInRound,
    );
    if (activeBand) group.add(activeBand);

    // 5. Upcoming rounds ghost silhouette so user sees final shape
    if (showGhostPreview && activeRoundIdx < graph.roundCount) {
      const ghostStart = Math.max(0, activeRoundIdx - 1);
      const ghostMesh = this.createUvCrochetMesh(
        graph,
        ghostStart,
        graph.roundCount - 1,
        false,
        true,
        false,
      );
      if (ghostMesh) {
        group.add(ghostMesh);
      } else if (graph.roundCount === 1 && graph.nodes.length >= 2) {
        // 1-row spiked pieces (like 3-toed Claws): show subtle ghost contour of the full piece
        const pts = graph.nodes.map((n) => new THREE.Vector3(n.x, n.y, n.z));
        const gGeom = new THREE.BufferGeometry().setFromPoints(pts);
        const gMat = new THREE.LineBasicMaterial({
          color: 0xa89f94,
          transparent: true,
          opacity: 0.45,
        });
        group.add(new THREE.Line(gGeom, gMat));
      }
    }

    return group;
  }

  /**
   * Builds a smooth, subdivided, seam-free mesh for rounds [minRound..maxRound].
   * When isInnerCore is true, insets slightly and darkens subtly to act as the
   * solid plush backing behind real 3D instanced crochet yarn loops.
   */
  private createUvCrochetMesh(
    graph: StitchGraph,
    minRound: number,
    maxRound: number,
    useYarnTexture: boolean,
    isGhost: boolean,
    isInnerCore = false,
  ): THREE.Mesh | null {
    const geom =
      graph.mode === 'round'
        ? this.buildSmoothRoundGeometry(graph, minRound, maxRound, isInnerCore ? -0.07 : 0)
        : this.buildFlatRowGeometry(graph, minRound, maxRound);

    if (!geom) return null;

    if (isGhost) {
      const ghostMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.14,
        roughness: 0.9,
        depthWrite: false,
        side: THREE.FrontSide,
      });
      return new THREE.Mesh(geom, ghostMat);
    }

    const mat = isInnerCore
      ? new THREE.MeshStandardMaterial({
          vertexColors: true,
          color: new THREE.Color(0xe6e2dd),
          roughness: 0.96,
          metalness: 0.0,
          side: THREE.DoubleSide,
        })
      : this.createYarnMaterial(graph.yarnStyle === 'fuzzy', useYarnTexture);

    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private createYarnMaterial(isFuzzy: boolean, useYarnTexture: boolean): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      map: useYarnTexture ? this.stitchColorTex : null,
      normalMap: useYarnTexture ? (isFuzzy ? this.fuzzyNormalTex : this.stitchNormalTex) : null,
      normalScale: new THREE.Vector2(isFuzzy ? 1.55 : 1.9, isFuzzy ? 1.55 : 1.9),
      displacementMap: useYarnTexture ? this.stitchHeightTex : null,
      displacementScale: useYarnTexture ? (isFuzzy ? 0.14 : 0.11) : 0,
      displacementBias: useYarnTexture ? -0.05 : 0,
      roughness: isFuzzy ? 0.96 : 0.86,
      metalness: 0.0,
      sheen: isFuzzy ? 0.88 : 0.42,
      sheenRoughness: isFuzzy ? 0.64 : 0.76,
      sheenColor: new THREE.Color(isFuzzy ? 0xfff6eb : 0xf2e8dc),
      side: THREE.DoubleSide,
    });
  }

  /**
   * Renders true graph-connected 3D crocheted yarn strands into a single merged mesh:
   * 1. Continuous braided top-chain strands flowing seamlessly around every worked round
   *    (zero disconnected macaroni ends sticking out).
   * 2. Real parent-to-child interlocking V/X stitch legs physically connecting each stitch
   *    to its exact parent(s) in the round below (so increases split 1->2, decreases merge
   *    2->1, and flares/domes stay smoothly connected with zero floating gaps).
   */
  private createConnectedYarnMesh(
    graph: StitchGraph,
    completedRounds: number,
    stitchInRound: number,
  ): THREE.Mesh | null {
    const roundsMap = this.groupNodesByRound(graph.nodes);

    const sortRound = (nodes: StitchNode[]) => {
      if (graph.mode !== 'round' || nodes.length < 2) return nodes;
      let cx = 0;
      let cz = 0;
      for (const n of nodes) {
        cx += n.x;
        cz += n.z;
      }
      cx /= nodes.length;
      cz /= nodes.length;
      return [...nodes].sort((a, b) => {
        const angA = (Math.atan2(a.z - cz, a.x - cx) + Math.PI * 2) % (Math.PI * 2);
        const angB = (Math.atan2(b.z - cz, b.x - cx) + Math.PI * 2) % (Math.PI * 2);
        return angA - angB;
      });
    };

    const sortedRounds = new Map<number, StitchNode[]>();
    const roundInfo = new Map<number, { cx: number; cy: number; cz: number; radius: number }>();
    const nodeById = new Map<number, StitchNode>();
    for (const [rIdx, list] of roundsMap.entries()) {
      const sorted = sortRound(list);
      sortedRounds.set(rIdx, sorted);
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (const n of sorted) {
        nodeById.set(n.id, n);
        cx += n.x;
        cy += n.y;
        cz += n.z;
      }
      cx /= sorted.length;
      cy /= sorted.length;
      cz /= sorted.length;
      const radius =
        sorted.reduce((s, n) => s + Math.hypot(n.x - cx, n.z - cz), 0) / sorted.length;
      roundInfo.set(rIdx, { cx, cy, cz, radius });
    }

    // Compute smooth surface frame (pos, tangent, up, normal, stepDist) for every node
    interface NodeFrame {
      node: StitchNode;
      pos: THREE.Vector3;
      tangent: THREE.Vector3;
      up: THREE.Vector3;
      normal: THREE.Vector3;
      stepDist: number;
    }
    const frames = new Map<number, NodeFrame>();

    let totalWorked = 0;
    for (let rIdx = 0; rIdx < graph.roundCount; rIdx++) {
      if (rIdx > completedRounds) break;
      const list = sortedRounds.get(rIdx);
      if (!list || list.length === 0) continue;

      const limit = rIdx < completedRounds ? list.length : Math.min(list.length, stitchInRound);
      totalWorked += limit;

      const curInfo = roundInfo.get(rIdx)!;
      const prevInfo = roundInfo.get(rIdx - 1);
      const nextInfo = roundInfo.get(rIdx + 1);

      let dr = 0;
      let dy = 0.92;
      if (prevInfo && nextInfo) {
        dr = (nextInfo.radius - prevInfo.radius) * 0.5;
        dy = (nextInfo.cy - prevInfo.cy) * 0.5;
      } else if (nextInfo) {
        dr = nextInfo.radius - curInfo.radius;
        dy = nextInfo.cy - curInfo.cy;
      } else if (prevInfo) {
        dr = curInfo.radius - prevInfo.radius;
        dy = curInfo.cy - prevInfo.cy;
      }

      for (let i = 0; i < list.length; i++) {
        const n = list[i];
        let orthoTangent: THREE.Vector3;
        let orthoUp: THREE.Vector3;
        let normal: THREE.Vector3;
        let stepDist: number;

        if (graph.mode === 'round') {
          const rx = n.x - curInfo.cx;
          const rz = n.z - curInfo.cz;
          const rLen = Math.hypot(rx, rz) || 1;
          const radX = rx / rLen;
          const radZ = rz / rLen;

          orthoTangent = new THREE.Vector3(-radZ, 0, radX).normalize();
          orthoUp = new THREE.Vector3(radX * dr, dy, radZ * dr).normalize();
          normal = new THREE.Vector3().crossVectors(orthoTangent, orthoUp).normalize();
          if (normal.x * radX + normal.z * radZ < 0) {
            normal.negate();
            orthoTangent.negate();
          }
          stepDist = (2 * Math.PI * Math.max(0.3, curInfo.radius)) / Math.max(1, list.length);
        } else {
          const prevN = list[Math.max(0, i - 1)];
          const nextN = list[Math.min(list.length - 1, i + 1)];
          orthoTangent = new THREE.Vector3(
            nextN.x - prevN.x,
            nextN.y - prevN.y,
            nextN.z - prevN.z,
          );
          if (orthoTangent.lengthSq() < 1e-6) orthoTangent.set(1, 0, 0);
          orthoTangent.normalize();
          normal = new THREE.Vector3(n.nx, n.ny, n.nz);
          if (normal.lengthSq() < 1e-4) normal.set(0, 0, 1);
          normal.normalize();
          orthoUp = new THREE.Vector3().crossVectors(normal, orthoTangent).normalize();
          stepDist =
            list.length > 1
              ? Math.hypot(nextN.x - n.x, nextN.y - n.y, nextN.z - n.z)
              : 1.0;
        }

        frames.set(n.id, {
          node: n,
          pos: new THREE.Vector3(n.x, n.y, n.z),
          tangent: orthoTangent,
          up: orthoUp,
          normal,
          stepDist: Math.max(0.42, Math.min(1.3, stepDist)),
        });
      }
    }

    // Smooth each worked closed round gently (2 Laplacian passes) so spring-physics buckling
    // on rapid flares/rims never produces jagged sawtooth peaks or seam steps
    if (graph.mode === 'round') {
      for (const [rIdx, list] of sortedRounds.entries()) {
        if (rIdx > completedRounds) continue;
        const len = list.length;
        if (len < 4 || !frames.has(list[0].id)) continue;
        for (let pass = 0; pass < 2; pass++) {
          const nextPos = list.map((n, i) => {
            const fPrev = frames.get(list[(i - 1 + len) % len].id);
            const fCur = frames.get(n.id);
            const fNext = frames.get(list[(i + 1) % len].id);
            if (!fPrev || !fCur || !fNext) return null;
            return new THREE.Vector3(
              fCur.pos.x * 0.56 + (fPrev.pos.x + fNext.pos.x) * 0.22,
              fCur.pos.y * 0.5 + (fPrev.pos.y + fNext.pos.y) * 0.25,
              fCur.pos.z * 0.56 + (fPrev.pos.z + fNext.pos.z) * 0.22,
            );
          });
          for (let i = 0; i < len; i++) {
            const f = frames.get(list[i].id);
            const np = nextPos[i];
            if (f && np) f.pos.copy(np);
          }
        }
      }
    }

    if (totalWorked === 0) return null;

    const isFuzzy = graph.yarnStyle === 'fuzzy';
    // Adaptive tube detail for 60 FPS across small amigurumi & large general crochet pieces
    const radialSegs = totalWorked <= 350 ? 6 : totalWorked <= 750 ? 5 : 4;
    const chainSteps = totalWorked > 450 ? 2 : 3;

    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const tmpColor = new THREE.Color();

    const getStitchColor = (n: StitchNode): THREE.Color => {
      const tone = 0.94 + ((n.id * 31) % 9) * 0.013;
      return tmpColor.set(n.color).multiplyScalar(tone).clone();
    };

    const findNearestParent = (child: StitchNode, prevList: StitchNode[]): StitchNode => {
      let best = prevList[0];
      let bestD2 = Infinity;
      for (const cand of prevList) {
        const dx = cand.x - child.x;
        const dy = cand.y - child.y;
        const dz = cand.z - child.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = cand;
        }
      }
      return best;
    };

    // Pass 1: Continuous plump braided top-chain strands flowing smoothly around every worked round/row
    for (let rIdx = 0; rIdx < graph.roundCount; rIdx++) {
      if (rIdx > completedRounds) break;
      const list = sortedRounds.get(rIdx);
      if (!list || list.length === 0) continue;

      const limit = rIdx < completedRounds ? list.length : Math.min(list.length, stitchInRound);
      if (limit < 2) continue;

      const closed = graph.mode === 'round' && limit === list.length && limit >= 3;
      const segCount = closed ? limit : limit - 1;
      const frontPts: THREE.Vector3[] = [];
      const backPts: THREE.Vector3[] = [];
      const frontCols: THREE.Color[] = [];
      const backCols: THREE.Color[] = [];

      let avgStep = 0;
      for (let i = 0; i < limit; i++) {
        avgStep += frames.get(list[i].id)!.stepDist;
      }
      avgStep = Math.max(0.45, Math.min(1.15, avgStep / limit));

      for (let i = 0; i < segCount; i++) {
        const fA = frames.get(list[i].id)!;
        const fB = frames.get(list[(i + 1) % limit].id)!;
        const cA = getStitchColor(fA.node);
        const cB = getStitchColor(fB.node);
        // Smooth arc per stitch (adaptive 2-3 steps for 60 FPS on large bodies)
        for (let s = 0; s < chainSteps; s++) {
          const t = s / chainSteps;
          const p = fA.pos.clone().lerp(fB.pos, t);
          const nrm = fA.normal.clone().lerp(fB.normal, t).normalize();
          const up = fA.up.clone().lerp(fB.up, t).normalize();
          const wave = Math.sin(t * Math.PI);
          const col = cA.clone().lerp(cB, t);

          frontPts.push(
            p.clone().addScaledVector(nrm, 0.015 + wave * 0.035).addScaledVector(up, 0.015 + wave * 0.025),
          );
          backPts.push(
            p.clone().addScaledVector(nrm, -0.045 + (1 - wave) * 0.03).addScaledVector(up, -0.01 - wave * 0.02),
          );
          frontCols.push(col);
          backCols.push(col);
        }
      }
      if (!closed) {
        const fLast = frames.get(list[limit - 1].id)!;
        const colLast = getStitchColor(fLast.node);
        frontPts.push(fLast.pos.clone().addScaledVector(fLast.normal, 0.02));
        backPts.push(fLast.pos.clone().addScaledVector(fLast.normal, -0.05));
        frontCols.push(colLast);
        backCols.push(colLast);
      }

      const chainRadius = avgStep * (isFuzzy ? 0.215 : 0.18);
      this.appendTubeAlongPoints(frontPts, frontCols, chainRadius, radialSegs, closed, positions, normals, colors, indices);
      this.appendTubeAlongPoints(backPts, backCols, chainRadius * 0.9, radialSegs, closed, positions, normals, colors, indices);
    }

    // Pass 2: Plump, tight parent-to-child interlocking yarn loops + stitch-head wrap
    //         Distinguishes sc (tight/dense), hdc (mid-wrap), dc/tr/puff (taller/airier), slst (low), ch (chain-only)
    for (let rIdx = 0; rIdx < graph.roundCount; rIdx++) {
      if (rIdx > completedRounds) break;
      const list = sortedRounds.get(rIdx);
      if (!list || list.length === 0) continue;

      const limit = rIdx < completedRounds ? list.length : Math.min(list.length, stitchInRound);
      if (limit <= 0) continue;

      const prevList = rIdx > 0 ? sortedRounds.get(rIdx - 1) : undefined;
      const curInfo = roundInfo.get(rIdx)!;

      // Closed magic-ring center loop on Round 0 so there is no gaping hole at the bottom
      if (rIdx === 0 && graph.mode === 'round' && list.length >= 3 && list.length <= 16) {
        const mrPts: THREE.Vector3[] = [];
        const mrCols: THREE.Color[] = [];
        const mrCol = getStitchColor(list[0]);
        const mrR = Math.max(0.14, curInfo.radius * 0.28);
        const mrSegs = 8;
        for (let k = 0; k < mrSegs; k++) {
          const ang = (k / mrSegs) * Math.PI * 2;
          mrPts.push(
            new THREE.Vector3(
              curInfo.cx + Math.cos(ang) * mrR,
              curInfo.cy - 0.05,
              curInfo.cz + Math.sin(ang) * mrR,
            ),
          );
          mrCols.push(mrCol);
        }
        const centerR = Math.max(0.12, Math.min(0.24, curInfo.radius * 0.24));
        this.appendTubeAlongPoints(mrPts, mrCols, centerR, radialSegs, true, positions, normals, colors, indices);
      }

      for (let i = 0; i < limit; i++) {
        const n = list[i];
        if (n.kind === 'ch') continue; // Chains are rendered cleanly by the continuous braided chain pass

        const fC = frames.get(n.id)!;
        const col = getStitchColor(n);
        const localCell = Math.max(0.45, Math.min(1.15, fC.stepDist));
        const isTall = n.kind === 'dc' || n.kind === 'tr';
        const isHdc = n.kind === 'hdc';
        const isSlst = n.kind === 'slst';

        // Auto-scaled plump yarn gauge: tight & cozy for sc/inc/dec, slightly airier for dc/tr
        const radiusFactor = isTall
          ? isFuzzy ? 0.205 : 0.175
          : isHdc
            ? isFuzzy ? 0.23 : 0.195
            : isSlst
              ? isFuzzy ? 0.19 : 0.165
              : isFuzzy ? 0.255 : 0.215;
        const legR = localCell * radiusFactor;
        const halfW = localCell * (isTall ? 0.22 : 0.29);
        const archOut = isTall ? 0.14 : isFuzzy ? 0.105 : 0.085;

        if (rIdx === 0 || !prevList || prevList.length === 0) {
          // Magic ring / foundation: two plump V-legs radiating from the tight magic-ring center
          if (graph.mode === 'round' && list.length <= 16) {
            const center = new THREE.Vector3(curInfo.cx, curInfo.cy - 0.05, curInfo.cz);
            const mid = center.clone().lerp(fC.pos, 0.52).addScaledVector(fC.normal, archOut * 0.7);
            const legA = [
              center.clone().addScaledVector(fC.tangent, -halfW * 0.3),
              mid.clone().addScaledVector(fC.tangent, -halfW * 0.65),
              fC.pos.clone().addScaledVector(fC.tangent, halfW * 0.25),
            ];
            const legB = [
              center.clone().addScaledVector(fC.tangent, halfW * 0.3),
              mid.clone().addScaledVector(fC.tangent, halfW * 0.65),
              fC.pos.clone().addScaledVector(fC.tangent, -halfW * 0.25),
            ];
            this.appendTubeAlongPoints(legA, [col, col, col], legR * 0.92, radialSegs, false, positions, normals, colors, indices);
            this.appendTubeAlongPoints(legB, [col, col, col], legR * 0.92, radialSegs, false, positions, normals, colors, indices);
          }
          continue;
        }

        // Resolve actual parent frame(s) in round/row r-1
        const resolvedParents: NodeFrame[] = [];
        for (const pid of n.parents) {
          const pNode = nodeById.get(pid);
          if (pNode && pNode.roundIndex === rIdx - 1) {
            const pf = frames.get(pNode.id);
            if (pf) resolvedParents.push(pf);
          }
        }
        if (resolvedParents.length === 0) {
          const nearest = findNearestParent(n, prevList);
          const pf = frames.get(nearest.id);
          if (pf) resolvedParents.push(pf);
        }
        if (resolvedParents.length === 0) continue;

        const pLeftFrame = resolvedParents[0];
        const pRightFrame = resolvedParents.length >= 2 ? resolvedParents[1] : resolvedParents[0];
        const sameParent = pLeftFrame.node.id === pRightFrame.node.id;
        const pHalfW = sameParent ? Math.min(0.32, pLeftFrame.stepDist * 0.27) : 0;

        const startL = pLeftFrame.pos
          .clone()
          .addScaledVector(pLeftFrame.tangent, -pHalfW)
          .addScaledVector(pLeftFrame.normal, -0.02);
        const startR = pRightFrame.pos
          .clone()
          .addScaledVector(pRightFrame.tangent, pHalfW)
          .addScaledVector(pRightFrame.normal, -0.02);

        const endL = fC.pos
          .clone()
          .addScaledVector(fC.tangent, halfW * 0.58)
          .addScaledVector(fC.normal, -0.01);
        const endR = fC.pos
          .clone()
          .addScaledVector(fC.tangent, -halfW * 0.58)
          .addScaledVector(fC.normal, -0.01);

        const midNormL = pLeftFrame.normal.clone().add(fC.normal).normalize();
        const midNormR = pRightFrame.normal.clone().add(fC.normal).normalize();

        // Left crossing leg
        const legL = [
          startL,
          startL.clone().lerp(endL, 0.34).addScaledVector(midNormL, archOut * 0.72).addScaledVector(fC.tangent, -halfW * 0.25),
          startL.clone().lerp(endL, 0.68).addScaledVector(midNormL, archOut * 0.62).addScaledVector(fC.tangent, halfW * 0.14),
          endL,
        ];
        // Right crossing leg (weaves slightly in front for authentic X/V stitch relief)
        const legR_pts = [
          startR,
          startR.clone().lerp(endR, 0.34).addScaledVector(midNormR, archOut * 1.05).addScaledVector(fC.tangent, halfW * 0.25),
          startR.clone().lerp(endR, 0.68).addScaledVector(midNormR, archOut * 0.92).addScaledVector(fC.tangent, -halfW * 0.14),
          endR,
        ];

        const legCols = [col, col, col, col];
        this.appendTubeAlongPoints(legL, legCols, legR * 0.94, radialSegs, false, positions, normals, colors, indices);
        this.appendTubeAlongPoints(legR_pts, legCols, legR, radialSegs, false, positions, normals, colors, indices);

        // Stitch-head / neck yarn-over wrap tucked right behind the crossing legs
        // (locks the two legs together like real crochet and closes the stitch cell naturally)
        if (!isSlst) {
          const parentMid = pLeftFrame.pos.clone().lerp(pRightFrame.pos, 0.5);
          const wrapT = isTall || isHdc ? 0.54 : 0.62;
          const wrapCenter = parentMid.clone().lerp(fC.pos, wrapT);
          const wrapW = localCell * (isTall ? 0.34 : 0.44);
          const wrapPts = [
            wrapCenter.clone().addScaledVector(fC.tangent, -wrapW).addScaledVector(fC.normal, -0.05),
            wrapCenter.clone().addScaledVector(fC.normal, -0.015),
            wrapCenter.clone().addScaledVector(fC.tangent, wrapW).addScaledVector(fC.normal, -0.05),
          ];
          this.appendTubeAlongPoints(wrapPts, [col, col, col], legR * 0.88, radialSegs, false, positions, normals, colors, indices);
        }
      }
    }

    if (positions.length === 0) return null;

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geom.setIndex(indices);

    const mat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: isFuzzy ? 0.95 : 0.85,
      metalness: 0.0,
      sheen: isFuzzy ? 0.9 : 0.45,
      sheenRoughness: isFuzzy ? 0.65 : 0.76,
      sheenColor: new THREE.Color(isFuzzy ? 0xfff5e8 : 0xf2e8dc),
    });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /**
   * Fast parallel-transported tube builder that appends a smooth yarn strand
   * directly into shared BufferGeometry arrays (zero intermediate TubeGeometry allocations).
   */
  private appendTubeAlongPoints(
    pts: THREE.Vector3[],
    cols: THREE.Color[],
    radius: number,
    radialSegs: number,
    closed: boolean,
    positions: number[],
    normals: number[],
    colors: number[],
    indices: number[],
  ): void {
    const count = pts.length;
    if (count < 2) return;

    const baseVertex = positions.length / 3;
    const tangents: THREE.Vector3[] = [];
    const frameNormals: THREE.Vector3[] = [];
    const rotQuat = new THREE.Quaternion();

    for (let i = 0; i < count; i++) {
      const pPrev = i > 0 ? pts[i - 1] : closed ? pts[count - 1] : pts[0];
      const pNext = i < count - 1 ? pts[i + 1] : closed ? pts[0] : pts[count - 1];
      const t = new THREE.Vector3().subVectors(pNext, pPrev);
      if (t.lengthSq() < 1e-8) t.set(0, 1, 0);
      else t.normalize();
      tangents.push(t);

      if (i === 0) {
        const up = Math.abs(t.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        frameNormals.push(new THREE.Vector3().crossVectors(t, up).normalize());
      } else {
        rotQuat.setFromUnitVectors(tangents[i - 1], t);
        frameNormals.push(frameNormals[i - 1].clone().applyQuaternion(rotQuat).normalize());
      }
    }

    // Unwind holonomy twist on closed loops so the closing seam never pinches into a sharp bowtie
    if (closed && count >= 3) {
      rotQuat.setFromUnitVectors(tangents[count - 1], tangents[0]);
      const endNormalAtStart = frameNormals[count - 1].clone().applyQuaternion(rotQuat).normalize();
      const b0 = new THREE.Vector3().crossVectors(tangents[0], frameNormals[0]).normalize();
      const twist = Math.atan2(endNormalAtStart.dot(b0), endNormalAtStart.dot(frameNormals[0]));
      if (Math.abs(twist) > 1e-4) {
        const q = new THREE.Quaternion();
        for (let i = 1; i < count; i++) {
          q.setFromAxisAngle(tangents[i], (-twist * i) / count);
          frameNormals[i].applyQuaternion(q).normalize();
        }
      }
    }

    const binormal = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const tangent = tangents[i];
      const normal = frameNormals[i];
      binormal.crossVectors(tangent, normal).normalize();

      const p = pts[i];
      const c = cols[i] ?? cols[0];
      // Taper open strand ends slightly so they tuck cleanly into adjacent loops
      const endTaper = !closed && (i === 0 || i === count - 1) ? 0.72 : 1.0;
      const r = radius * endTaper;

      for (let s = 0; s < radialSegs; s++) {
        const ang = (s / radialSegs) * Math.PI * 2;
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        const nx = normal.x * cos + binormal.x * sin;
        const ny = normal.y * cos + binormal.y * sin;
        const nz = normal.z * cos + binormal.z * sin;
        positions.push(p.x + nx * r, p.y + ny * r, p.z + nz * r);
        normals.push(nx, ny, nz);
        colors.push(c.r, c.g, c.b);
      }
    }

    const ringCount = closed ? count : count - 1;
    for (let i = 0; i < ringCount; i++) {
      const a = baseVertex + i * radialSegs;
      const b = baseVertex + ((i + 1) % count) * radialSegs;
      for (let s = 0; s < radialSegs; s++) {
        const sNext = (s + 1) % radialSegs;
        const v00 = a + s;
        const v01 = a + sNext;
        const v10 = b + s;
        const v11 = b + sNext;
        indices.push(v00, v10, v01);
        indices.push(v01, v10, v11);
      }
    }
  }

  /**
   * Builds the partial arc of the active round from stitch 0 up to stitchInRound,
   * so every +1 Stitch visibly raises a new stitch ledge around the rim!
   */
  private createPartialActiveRoundMesh(
    graph: StitchGraph,
    prevRoundIdx: number,
    activeRoundIdx: number,
    stitchInRound: number,
    useYarnTexture: boolean,
    isInnerCore = false,
  ): THREE.Mesh | null {
    if (graph.mode !== 'round') return null;

    const roundsMap = this.groupNodesByRound(graph.nodes);
    const prevNodes = roundsMap.get(prevRoundIdx);
    const curNodes = roundsMap.get(activeRoundIdx);
    if (!prevNodes || !curNodes || prevNodes.length < 2 || curNodes.length < 2) return null;

    const totalStitches = curNodes.length;
    const fraction = Math.max(0, Math.min(1, stitchInRound / totalStitches));
    if (fraction <= 0) return null;

    const segs = 64;
    const activeSegs = Math.max(1, Math.round(segs * fraction));
    const vSteps = 2; // vertical subdivision for displacement relief

    const sortRing = (nodes: StitchNode[]) => {
      let cx = 0;
      let cz = 0;
      for (const n of nodes) {
        cx += n.x;
        cz += n.z;
      }
      cx /= nodes.length;
      cz /= nodes.length;
      return [...nodes].sort((a, b) => {
        const angA = (Math.atan2(a.z - cz, a.x - cx) + Math.PI * 2) % (Math.PI * 2);
        const angB = (Math.atan2(b.z - cz, b.x - cx) + Math.PI * 2) % (Math.PI * 2);
        return angA - angB;
      });
    };

    const sortedPrev = sortRing(prevNodes);
    const sortedCur = sortRing(curNodes);
    const curveA = new THREE.CatmullRomCurve3(
      sortedPrev.map((n) => new THREE.Vector3(n.x, n.y, n.z)),
      true,
      'centripetal',
      0.5,
    );
    const curveB = new THREE.CatmullRomCurve3(
      sortedCur.map((n) => new THREE.Vector3(n.x, n.y, n.z)),
      true,
      'centripetal',
      0.5,
    );

    const cols = activeSegs + 1;
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    for (let vi = 0; vi <= vSteps; vi++) {
      const vf = vi / vSteps;
      for (let s = 0; s <= activeSegs; s++) {
        const t = (s % segs) / segs;
        const pA = curveA.getPointAt(t);
        const pB = curveB.getPointAt(t);
        const p = pA.clone().lerp(pB, vf);
        const cA = new THREE.Color(sortedPrev[Math.floor(t * sortedPrev.length) % sortedPrev.length].color);
        const cB = new THREE.Color(sortedCur[Math.floor(t * sortedCur.length) % sortedCur.length].color);
        const c = cA.lerp(cB, vf);

        positions.push(p.x, p.y, p.z);
        uvs.push((s / segs) * totalStitches, prevRoundIdx + vf);
        colors.push(c.r, c.g, c.b);
      }
    }

    for (let vi = 0; vi < vSteps; vi++) {
      const rowA = vi * cols;
      const rowB = (vi + 1) * cols;
      for (let s = 0; s < activeSegs; s++) {
        const a0 = rowA + s;
        const a1 = rowA + s + 1;
        const b0 = rowB + s;
        const b1 = rowB + s + 1;
        indices.push(a0, b0, a1);
        indices.push(a1, b0, b1);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();

    const mat = isInnerCore
      ? new THREE.MeshStandardMaterial({
          vertexColors: true,
          color: new THREE.Color(0xdad2c9),
          roughness: 0.96,
          metalness: 0.0,
          side: THREE.DoubleSide,
        })
      : this.createYarnMaterial(graph.yarnStyle === 'fuzzy', useYarnTexture);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildSmoothRoundGeometry(
    graph: StitchGraph,
    minRound: number,
    maxRound: number,
    radialOffset = 0,
  ): THREE.BufferGeometry | null {
    const roundsMap = this.groupNodesByRound(graph.nodes);
    const roundIndices = Array.from(roundsMap.keys())
      .filter((r) => r >= minRound && r <= maxRound)
      .sort((a, b) => a - b);

    // 1-round pieces: small magic-ring nubs (<= 12 sts, like paws) render as a cozy rounded nub,
    // while large 1-round rings (> 12 sts, like frills/brims/collars) render as a thin yarn ring — NEVER a giant sphere!
    if (roundIndices.length === 1) {
      const ring = roundsMap.get(roundIndices[0])!;
      if (ring.length >= 3) {
        let cx = 0;
        let cy = 0;
        let cz = 0;
        for (const n of ring) {
          cx += n.x;
          cy += n.y;
          cz += n.z;
        }
        cx /= ring.length;
        cy /= ring.length;
        cz /= ring.length;
        const avgR =
          ring.reduce((s, n) => s + Math.hypot(n.x - cx, n.z - cz), 0) / ring.length;
        let geom: THREE.BufferGeometry;
        if (ring.length <= 12) {
          geom = new THREE.SphereGeometry(Math.max(0.35, avgR + radialOffset * 0.5), 16, 12);
          geom.scale(1, 0.72, 1);
          geom.translate(cx, cy + 0.12, cz);
        } else {
          geom = new THREE.TorusGeometry(Math.max(0.45, avgR + radialOffset * 0.5), 0.32, 8, 64);
          geom.rotateX(Math.PI / 2);
          geom.translate(cx, cy, cz);
        }
        const c = new THREE.Color(ring[0].color);
        const vCount = geom.getAttribute('position').count;
        const cols = new Float32Array(vCount * 3);
        for (let i = 0; i < vCount; i++) {
          cols[i * 3] = c.r;
          cols[i * 3 + 1] = c.g;
          cols[i * 3 + 2] = c.b;
        }
        geom.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        return geom;
      }
      return null;
    }

    if (roundIndices.length < 2) return null;

    const segs = 64; // High radial resolution for smooth 3D yarn displacement relief
    const rings: {
      roundIdx: number;
      stitchCount: number;
      pts: THREE.Vector3[];
      colors: THREE.Color[];
    }[] = [];

    for (const rIdx of roundIndices) {
      const nodes = roundsMap.get(rIdx)!;
      if (nodes.length < 2) continue;

      // Sort ring control points by polar angle around ring center so consecutive rings
      // never twist against each other (eliminates corkscrew spiral artifact).
      let cx = 0;
      let cz = 0;
      for (const n of nodes) {
        cx += n.x;
        cz += n.z;
      }
      cx /= nodes.length;
      cz /= nodes.length;

      const sortedNodes = [...nodes].sort((a, b) => {
        const angA = (Math.atan2(a.z - cz, a.x - cx) + Math.PI * 2) % (Math.PI * 2);
        const angB = (Math.atan2(b.z - cz, b.x - cx) + Math.PI * 2) % (Math.PI * 2);
        return angA - angB;
      });

      const ctrlPts = sortedNodes.map((n) => new THREE.Vector3(n.x, n.y, n.z));
      const curve = new THREE.CatmullRomCurve3(ctrlPts, true, 'centripetal', 0.5);
      const pts: THREE.Vector3[] = [];
      const cols: THREE.Color[] = [];

      for (let s = 0; s <= segs; s++) {
        const t = (s % segs) / segs;
        const pt = curve.getPointAt(t);
        if (radialOffset !== 0) {
          const rx = pt.x - cx;
          const rz = pt.z - cz;
          const rLen = Math.hypot(rx, rz);
          if (rLen > 1e-4) {
            pt.x += (rx / rLen) * radialOffset;
            pt.z += (rz / rLen) * radialOffset;
          }
        }
        pts.push(pt);
        const srcIdx = Math.floor(t * sortedNodes.length) % sortedNodes.length;
        cols.push(new THREE.Color(sortedNodes[srcIdx].color));
      }

      rings.push({ roundIdx: rIdx, stitchCount: sortedNodes.length, pts, colors: cols });
    }

    if (rings.length < 2) return null;

    // Subdivide each round band vertically (2 steps per round) so displacementMap
    // sculpts real 3D yarn loops without any sharp accordion pinch
    const subRings: {
      vCoord: number;
      stitchCount: number;
      pts: THREE.Vector3[];
      colors: THREE.Color[];
    }[] = [];

    for (let ri = 0; ri < rings.length; ri++) {
      const cur = rings[ri];
      subRings.push({
        vCoord: cur.roundIdx,
        stitchCount: cur.stitchCount,
        pts: cur.pts,
        colors: cur.colors,
      });
      if (ri < rings.length - 1) {
        const next = rings[ri + 1];
        const midPts: THREE.Vector3[] = [];
        const midCols: THREE.Color[] = [];
        for (let s = 0; s <= segs; s++) {
          midPts.push(cur.pts[s].clone().lerp(next.pts[s], 0.5));
          midCols.push(cur.colors[s].clone().lerp(next.colors[s], 0.5));
        }
        subRings.push({
          vCoord: cur.roundIdx + 0.5,
          stitchCount: (cur.stitchCount + next.stitchCount) * 0.5,
          pts: midPts,
          colors: midCols,
        });
      }
    }

    const colsPerRing = segs + 1;
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    for (let ri = 0; ri < subRings.length; ri++) {
      const ring = subRings[ri];
      for (let s = 0; s < colsPerRing; s++) {
        const p = ring.pts[s];
        const c = ring.colors[s];
        positions.push(p.x, p.y, p.z);
        uvs.push((s / segs) * ring.stitchCount, ring.vCoord);
        colors.push(c.r, c.g, c.b);
      }
    }

    // Outward-facing winding: (b0 - a0) x (a1 - a0) points radially OUTWARD
    for (let ri = 0; ri < subRings.length - 1; ri++) {
      const rowA = ri * colsPerRing;
      const rowB = (ri + 1) * colsPerRing;
      for (let s = 0; s < segs; s++) {
        const a0 = rowA + s;
        const a1 = rowA + s + 1;
        const b0 = rowB + s;
        const b1 = rowB + s + 1;
        indices.push(a0, b0, a1);
        indices.push(a1, b0, b1);
      }
    }

    // Smooth closed bottom cap (magic ring at round 0)
    if (rings[0].roundIdx === 0) {
      const r0 = rings[0];
      const center = new THREE.Vector3();
      for (let s = 0; s < segs; s++) center.add(r0.pts[s]);
      center.divideScalar(segs);
      center.y -= 0.2;

      const centerIdx = positions.length / 3;
      const c0 = r0.colors[0];
      positions.push(center.x, center.y, center.z);
      uvs.push(r0.stitchCount * 0.5, -0.5);
      colors.push(c0.r, c0.g, c0.b);

      for (let s = 0; s < segs; s++) {
        indices.push(centerIdx, s, s + 1);
      }
    }

    // Smooth closed top cap (when final round is closed/small)
    const lastRing = rings[rings.length - 1];
    const prevRing = rings[rings.length - 2];
    const isFinalRound = lastRing.roundIdx === graph.roundCount - 1;
    if (isFinalRound && (lastRing.stitchCount <= 8 || lastRing.stitchCount < prevRing.stitchCount)) {
      const center = new THREE.Vector3();
      for (let s = 0; s < segs; s++) center.add(lastRing.pts[s]);
      center.divideScalar(segs);
      center.y += 0.2;

      const centerIdx = positions.length / 3;
      const cLast = lastRing.colors[0];
      positions.push(center.x, center.y, center.z);
      uvs.push(lastRing.stitchCount * 0.5, lastRing.roundIdx + 0.5);
      colors.push(cLast.r, cLast.g, cLast.b);

      const base = (subRings.length - 1) * colsPerRing;
      for (let s = 0; s < segs; s++) {
        indices.push(centerIdx, base + s + 1, base + s);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  private buildFlatRowGeometry(
    graph: StitchGraph,
    minRound: number,
    maxRound: number,
  ): THREE.BufferGeometry | null {
    const positions = new Float32Array(graph.nodes.length * 3);
    const uvs = new Float32Array(graph.nodes.length * 2);
    const colors = new Float32Array(graph.nodes.length * 3);
    const tmpColor = new THREE.Color();

    for (let i = 0; i < graph.nodes.length; i++) {
      const n = graph.nodes[i];
      positions[i * 3] = n.x;
      positions[i * 3 + 1] = n.y;
      positions[i * 3 + 2] = n.z;
      uvs[i * 2] = n.stitchInRound;
      uvs[i * 2 + 1] = n.roundIndex;
      tmpColor.set(n.color);
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }

    const indices: number[] = [];
    for (const [ia, ib, ic] of graph.triangles) {
      const a = graph.nodes[ia];
      const b = graph.nodes[ib];
      const c = graph.nodes[ic];
      const minR = Math.min(a.roundIndex, b.roundIndex, c.roundIndex);
      const maxR = Math.max(a.roundIndex, b.roundIndex, c.roundIndex);
      if (maxR < minRound || minR > maxRound) continue;
      indices.push(ia, ib, ic);
    }

    if (indices.length === 0) return null;

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  private createActiveRoundHighlight(
    graph: StitchGraph,
    activeRoundIdx: number,
    stitchInRound: number,
  ): THREE.Group | null {
    const ring = graph.nodes.filter((n) => n.roundIndex === activeRoundIdx);
    if (ring.length === 0) return null;

    // Sort ring nodes by polar angle so stitchInRound matches the exact stepped edge of partialMesh
    let sorted = ring;
    if (graph.mode === 'round' && ring.length >= 2) {
      let cx = 0;
      let cz = 0;
      for (const n of ring) {
        cx += n.x;
        cz += n.z;
      }
      cx /= ring.length;
      cz /= ring.length;
      sorted = [...ring].sort((a, b) => {
        const angA = (Math.atan2(a.z - cz, a.x - cx) + Math.PI * 2) % (Math.PI * 2);
        const angB = (Math.atan2(b.z - cz, b.x - cx) + Math.PI * 2) % (Math.PI * 2);
        return angA - angB;
      });
    }

    const group = new THREE.Group();

    // Delicate stitch-marker ring positioned right at the working stitch step
    const clampedIdx = Math.min(sorted.length - 1, Math.max(0, stitchInRound));
    const curNode = sorted[clampedIdx];
    const markerGeom = new THREE.TorusGeometry(0.14, 0.026, 8, 20);
    const markerMat = new THREE.MeshStandardMaterial({
      color: 0xd99b66,
      emissive: 0xc98a5b,
      emissiveIntensity: 0.5,
      roughness: 0.35,
    });
    const marker = new THREE.Mesh(markerGeom, markerMat);
    marker.position.set(
      curNode.x + curNode.nx * 0.14,
      curNode.y + curNode.ny * 0.14,
      curNode.z + curNode.nz * 0.14,
    );
    marker.lookAt(
      curNode.x + curNode.nx * 1.2,
      curNode.y + curNode.ny * 1.2,
      curNode.z + curNode.nz * 1.2,
    );
    group.add(marker);

    return group;
  }

  private createGraphOverlay(graph: StitchGraph, highlightRoundIdx: number): THREE.Group {
    const group = new THREE.Group();

    const linePositions: number[] = [];
    for (const e of graph.edges) {
      if (e.kind !== 'horizontal' && e.kind !== 'vertical') continue;
      const a = graph.nodes[e.a];
      const b = graph.nodes[e.b];
      linePositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }

    if (linePositions.length > 0) {
      const lineGeom = new THREE.BufferGeometry();
      lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
      const lineMat = new THREE.LineBasicMaterial({
        color: 0x787067,
        transparent: true,
        opacity: 0.72,
      });
      group.add(new THREE.LineSegments(lineGeom, lineMat));
    }

    const nodeGeom = new THREE.SphereGeometry(0.22, 10, 8);
    const nodeMat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.08 });
    const inst = new THREE.InstancedMesh(nodeGeom, nodeMat, graph.nodes.length);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < graph.nodes.length; i++) {
      const n = graph.nodes[i];
      dummy.position.set(n.x, n.y, n.z);
      dummy.scale.setScalar(n.roundIndex === highlightRoundIdx ? 1.45 : 1.0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      color.set(
        n.roundIndex === highlightRoundIdx
          ? '#ffd18c'
          : this.stitchKindColor(n.kind, n.loop),
      );
      inst.setColorAt(i, color);
    }

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);

    return group;
  }

  private groupNodesByRound(nodes: StitchNode[]): Map<number, StitchNode[]> {
    const map = new Map<number, StitchNode[]>();
    for (const n of nodes) {
      let arr = map.get(n.roundIndex);
      if (!arr) {
        arr = [];
        map.set(n.roundIndex, arr);
      }
      arr.push(n);
    }
    return map;
  }

  /**
   * Generates a 256x256 tileable 3D yarn-strand heightfield for a realistic
   * interlocking amigurumi single-crochet stitch (plump cylindrical twisted-ply
   * yarn cords weaving over/under each other), then derives both an AO-shaded
   * albedo texture and tangent-space normal maps.
   */
  private createCrochetTextures(): {
    colorTex: THREE.CanvasTexture;
    normalTex: THREE.CanvasTexture;
    fuzzyNormalTex: THREE.CanvasTexture;
    heightTex: THREE.CanvasTexture;
  } {
    const size = 256;
    const height = new Float32Array(size * size);
    const fuzzyHeight = new Float32Array(size * size);

    // Subtle woven under-base so zero harsh background gaps show through
    height.fill(0.14);

    // Helper: stamp a cylindrical, twisted 3-ply yarn cord along a cubic Bezier curve
    // with seamless toroidal wrapping in X and Y.
    const paintStrand = (
      buf: Float32Array,
      p0: [number, number],
      p1: [number, number],
      p2: [number, number],
      p3: [number, number],
      radius: number,
      zStart: number,
      zEnd: number,
      plyFreq: number,
      plyAmp: number,
    ) => {
      const steps = 90;
      let arcLen = 0;
      let prevX = p0[0] * size;
      let prevY = p0[1] * size;
      const radPx = radius * size;
      const radCeil = Math.ceil(radPx) + 1;

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const mt = 1 - t;
        const bx =
          (mt * mt * mt * p0[0] +
            3 * mt * mt * t * p1[0] +
            3 * mt * t * t * p2[0] +
            t * t * t * p3[0]) *
          size;
        const by =
          (mt * mt * mt * p0[1] +
            3 * mt * mt * t * p1[1] +
            3 * mt * t * t * p2[1] +
            t * t * t * p3[1]) *
          size;

        // Tangent for helical ply twist direction
        const tx =
          3 * mt * mt * (p1[0] - p0[0]) +
          6 * mt * t * (p2[0] - p1[0]) +
          3 * t * t * (p3[0] - p2[0]);
        const ty =
          3 * mt * mt * (p1[1] - p0[1]) +
          6 * mt * t * (p2[1] - p1[1]) +
          3 * t * t * (p3[1] - p2[1]);
        const tLen = Math.hypot(tx, ty) || 1;
        const nx = -ty / tLen;
        const ny = tx / tLen;

        if (i > 0) {
          arcLen += Math.hypot(bx - prevX, by - prevY) / size;
        }
        prevX = bx;
        prevY = by;

        const baseZ = zStart + (zEnd - zStart) * t;
        const cx = Math.round(bx);
        const cy = Math.round(by);

        for (let oy = -radCeil; oy <= radCeil; oy++) {
          for (let ox = -radCeil; ox <= radCeil; ox++) {
            const dx = cx + ox - bx;
            const dy = cy + oy - by;
            const distSq = dx * dx + dy * dy;
            if (distSq >= radPx * radPx) continue;

            const normDist = Math.sqrt(distSq) / radPx;
            const cyl = Math.sqrt(Math.max(0, 1 - normDist * normDist));
            const signedAcross = (dx * nx + dy * ny) / radPx;
            const ply = Math.sin(arcLen * plyFreq + signedAcross * 2.6) * plyAmp;
            const hVal = baseZ + cyl * (0.46 + ply);

            const wx = ((cx + ox) % size + size) % size;
            const wy = ((cy + oy) % size + size) % size;
            const idx = wy * size + wx;
            if (hVal > buf[idx]) {
              buf[idx] = hVal;
            }
          }
        }
      }
    };

    // Real interlocking amigurumi single-crochet ("yarn-under X / plump loop") architecture:
    // 1. Back tucked post (sits behind the crossing legs)
    paintStrand(height, [0.02, 0.45], [0.22, 0.32], [0.78, 0.32], [0.98, 0.45], 0.16, 0.16, 0.18, 28, 0.08);
    // 2. Lower-left tucked foot wrapping from stitch below
    paintStrand(height, [0.16, 1.02], [0.20, 0.72], [0.34, 0.56], [0.46, 0.32], 0.175, 0.22, 0.40, 34, 0.10);
    // 3. Lower-right tucked foot
    paintStrand(height, [0.84, 1.02], [0.80, 0.72], [0.66, 0.56], [0.54, 0.32], 0.175, 0.24, 0.42, 34, 0.10);
    // 4. Front-left plump leg (curves inward cleanly, hugging center)
    paintStrand(height, [0.22, 0.94], [0.28, 0.68], [0.44, 0.46], [0.66, 0.20], 0.185, 0.34, 0.52, 36, 0.11);
    // 5. Front-right crossing leg (crosses snugly over left leg like yarn-under amigurumi sc)
    paintStrand(height, [0.78, 0.94], [0.70, 0.66], [0.52, 0.48], [0.32, 0.20], 0.185, 0.38, 0.54, 36, 0.11);
    // 6. Plump horizontal top collar / chain head binding the stitch cleanly across the top
    paintStrand(height, [-0.04, 0.14], [0.26, 0.06], [0.74, 0.20], [1.04, 0.14], 0.165, 0.42, 0.46, 32, 0.10);

    // Create fuzzy variant: softer yarn cords + plush fiber halo micro-texture
    for (let i = 0; i < size * size; i++) {
      const x = i % size;
      const y = (i / size) | 0;
      // Softly blend with deterministic plush fiber grain
      const fiber =
        (Math.sin(x * 0.73 + y * 0.41) * Math.cos(x * 0.37 - y * 0.89) +
          Math.sin((x + y) * 1.37) * 0.5) *
        0.045;
      fuzzyHeight[i] = height[i] * 0.82 + 0.14 + fiber;
    }

    // Derive tactile AO-shaded albedo + grayscale displacement heightmap from heightfield
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    const cctx = colorCanvas.getContext('2d')!;
    const cimg = cctx.createImageData(size, size);
    const cdata = cimg.data;

    const heightCanvas = document.createElement('canvas');
    heightCanvas.width = size;
    heightCanvas.height = size;
    const hctx = heightCanvas.getContext('2d')!;
    const himg = hctx.createImageData(size, size);
    const hdata = himg.data;

    for (let i = 0; i < size * size; i++) {
      const h = Math.max(0, Math.min(1, height[i]));
      const ao = 0.68 + 0.32 * Math.pow(h, 0.65);
      const r = Math.min(255, Math.round(ao * 255));
      const g = Math.min(255, Math.round((ao * 0.994) * 255));
      const b = Math.min(255, Math.round((ao * 0.982) * 255));
      const p = i * 4;
      cdata[p] = r;
      cdata[p + 1] = g;
      cdata[p + 2] = b;
      cdata[p + 3] = 255;

      const hv = Math.round(h * 255);
      hdata[p] = hv;
      hdata[p + 1] = hv;
      hdata[p + 2] = hv;
      hdata[p + 3] = 255;
    }
    cctx.putImageData(cimg, 0, 0);
    hctx.putImageData(himg, 0, 0);

    const wrap = (canvas: HTMLCanvasElement, isColor: boolean) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    };

    return {
      colorTex: wrap(colorCanvas, true),
      normalTex: wrap(this.heightBufferToNormalCanvas(height, size, 5.4), false),
      fuzzyNormalTex: wrap(this.heightBufferToNormalCanvas(fuzzyHeight, size, 4.2), false),
      heightTex: wrap(heightCanvas, false),
    };
  }

  private heightBufferToNormalCanvas(
    buf: Float32Array,
    size: number,
    strength: number,
  ): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = size;
    out.height = size;
    const octx = out.getContext('2d')!;
    const oimg = octx.createImageData(size, size);
    const odata = oimg.data;

    const sample = (x: number, y: number) => {
      const wx = ((x % size) + size) % size;
      const wy = ((y % size) + size) % size;
      return buf[wy * size + wx];
    };

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // 3x3 Sobel filter for smooth, artifact-free 3D yarn normals
        const tl = sample(x - 1, y - 1);
        const t = sample(x, y - 1);
        const tr = sample(x + 1, y - 1);
        const l = sample(x - 1, y);
        const r = sample(x + 1, y);
        const bl = sample(x - 1, y + 1);
        const b = sample(x, y + 1);
        const br = sample(x + 1, y + 1);

        const dx = ((tr + 2 * r + br) - (tl + 2 * l + bl)) * 0.25 * strength;
        const dy = ((bl + 2 * b + br) - (tl + 2 * t + tr)) * 0.25 * strength;
        const nz = 1.0;
        const len = Math.hypot(-dx, -dy, nz);

        const idx = (y * size + x) * 4;
        odata[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
        odata[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
        odata[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
        odata[idx + 3] = 255;
      }
    }

    octx.putImageData(oimg, 0, 0);
    return out;
  }

  private stitchKindColor(kind: StitchKind, loop: StitchNode['loop']): string {
    if (loop === 'blo' || loop === 'flo') return '#e6c667';
    if (kind === 'inc' || kind === 'inc3') return '#7ec485';
    if (kind === 'dec' || kind === 'dec3') return '#e07a68';
    if (kind === 'ch') return '#87b2db';
    return '#f2ede7';
  }
}
