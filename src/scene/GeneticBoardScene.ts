import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  CODON_LIST,
  CODON_MAP,
  CodonEntry,
  FilterMode,
  matchesFilter,
  Nucleotide,
  NUCLEOTIDE_COLORS,
  NUCLEOTIDES,
} from '../data/geneticCode';
import {
  createAxisLabelTexture,
  createBrushedMetalTexture,
  createFooterLegendTexture,
  createHeaderPlaqueTexture,
  createKeycapFaceTexture,
  createLabWallTexture,
  createNucleotideBlockTexture,
  createWallDropShadowTexture,
} from './textures';

export interface BoardCallbacks {
  onSelectCodon: (codon: string) => void;
  onHoverCodon: (codon: string | null) => void;
  onWebGLContextLost?: () => void;
}

interface KeycapRig {
  entry: CodonEntry;
  group: THREE.Group;
  capMesh: THREE.Mesh;
  capMat: THREE.MeshPhysicalMaterial;
  faceMat: THREE.MeshStandardMaterial;
  ledMat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  dimColor: THREE.Color;
  currentZ: number;
  velocityZ: number;
  targetZ: number;
  currentGlow: number;
  targetGlow: number;
  currentDim: number;
  targetDim: number;
  worldX: number;
  worldY: number;
}

interface AxisBlockRig {
  group: THREE.Group;
  bodyMat: THREE.MeshPhysicalMaterial;
  faceMat: THREE.MeshStandardMaterial;
  ledMat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  currentZ: number;
  targetZ: number;
  currentGlow: number;
  targetGlow: number;
}

// Reusable scratch math objects (zero GC in render loop)
const _mouse = new THREE.Vector2();
const _tmpColor = new THREE.Color();
const _whiteColor = new THREE.Color('#FFFFFF');
const _selectGlowColor = new THREE.Color('#38BDF8');
const _synonymGlowColor = new THREE.Color('#FDE047');
const _hoverGlowColor = new THREE.Color('#E0F2FE');
const _defaultCamPos = new THREE.Vector3(0, 0.25, 22.8);
const _defaultTarget = new THREE.Vector3(0, 0.25, 0);

// Layout constants (right-handed, board in XY plane facing +Z)
const KEY_W = 2.42;
const KEY_H = 0.51;
const KEY_D = 0.28;
const SUB_GAP_Y = 0.075;
const CELL_PAD = 0.14;
const MAJOR_CELL_W = KEY_W + CELL_PAD; // 2.56
const MAJOR_CELL_H = 4 * KEY_H + 3 * SUB_GAP_Y + CELL_PAD; // 2.405
const MAJOR_GAP_X = 0.18;
const MAJOR_GAP_Y = 0.18;
const GRID_W = 4 * MAJOR_CELL_W + 3 * MAJOR_GAP_X; // 10.78
const GRID_H = 4 * MAJOR_CELL_H + 3 * MAJOR_GAP_Y; // 10.16

const KEY_REST_Z = 0.18;
const KEY_HOVER_Z = 0.215;
const KEY_PRESS_Z = 0.065;
const KEY_SYNONYM_Z = 0.205;
const KEY_DIM_Z = 0.125;

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w / 2;
  const hh = h / 2;
  const radius = Math.min(r, hw, hh);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + radius, -hh);
  shape.lineTo(hw - radius, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + radius);
  shape.lineTo(hw, hh - radius);
  shape.quadraticCurveTo(hw, hh, hw - radius, hh);
  shape.lineTo(-hw + radius, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - radius);
  shape.lineTo(-hw, -hh + radius);
  shape.quadraticCurveTo(-hw, -hh, -hw + radius, -hh);
  return shape;
}

/**
 * Creates a planar rounded rectangle geometry with normalized 0..1 UVs for crisp CanvasTextures.
 */
function createNormalizedRoundedPlate(w: number, h: number, r: number): THREE.ShapeGeometry {
  const shape = createRoundedRectShape(w, h, r);
  const geo = new THREE.ShapeGeometry(shape, 8);
  const pos = geo.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uvs[i * 2] = (x + w / 2) / w;
    uvs[i * 2 + 1] = (y + h / 2) / h;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

export function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param) ?? '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export class GeneticBoardScene {
  private container: HTMLElement;
  private callbacks: BoardCallbacks;
  private isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();

  private boardGroup = new THREE.Group();
  private keysMap = new Map<string, KeycapRig>();
  private clickableMeshes: THREE.Object3D[] = [];

  private nu1Blocks = new Map<Nucleotide, AxisBlockRig>();
  private nu2Blocks = new Map<Nucleotide, AxisBlockRig>();
  // Keyed by `${rowMajor}-${subRow}` (16 blocks along right axis)
  private nu3Blocks = new Map<string, AxisBlockRig>();

  // Subtle glowing crosshair coordinate guide rails on the recessed backplate
  private rowGuideMesh!: THREE.Mesh;
  private colGuideMesh!: THREE.Mesh;
  private subRowGuideMesh!: THREE.Mesh;
  private rowGuideMat!: THREE.MeshBasicMaterial;
  private colGuideMat!: THREE.MeshBasicMaterial;
  private subRowGuideMat!: THREE.MeshBasicMaterial;

  // Interactive state
  private selectedCodon: string = 'AUG';
  private hoveredCodon: string | null = null;
  private filterMode: FilterMode = 'all';

  // Smooth camera transition state
  private camTransitionActive = false;
  private camTargetPos = _defaultCamPos.clone();
  private camTargetLook = _defaultTarget.clone();

  // On-demand render & software WebGL frame pacing state
  private frameId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private disposed = false;
  private lastTickTime = performance.now();

  // Pointer drag vs click tracking
  private pointerDownX = 0;
  private pointerDownY = 0;
  private lastHoverRaycast = 0;

  // Track disposable resources
  private disposables: Array<{ dispose: () => void }> = [];

  // Bound event listeners
  private handleResizeBound: () => void;
  private handlePointerMoveBound: (e: PointerEvent) => void;
  private handlePointerDownBound: (e: PointerEvent) => void;
  private handlePointerUpBound: (e: PointerEvent) => void;
  private handlePointerLeaveBound: () => void;
  private handleContextLostBound: (e: Event) => void;
  private handleContextRestoredBound: () => void;

  constructor(container: HTMLElement, callbacks: BoardCallbacks, initialCodon = 'AUG') {
    this.container = container;
    this.callbacks = callbacks;
    this.selectedCodon = CODON_MAP[initialCodon] ? initialCodon : 'AUG';
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    // 1. Renderer setup with modern color pipeline & software-WebGL guard
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2.5),
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.outline = 'none';
    this.container.appendChild(this.renderer.domElement);

    // 2. Scene & Studio RoomEnvironment reflections
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#F1F5F9');
    this.scene.fog = new THREE.Fog('#F1F5F9', 30, 72);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = envTarget.texture;
    this.disposables.push(envTarget);
    roomEnv.dispose();
    pmremGenerator.dispose();

    // 3. Camera & OrbitControls
    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 120);
    this.computeDefaultCamera(width, height);
    this.camera.position.copy(_defaultCamPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(_defaultTarget);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.075;
    this.controls.minDistance = 6.5;
    this.controls.maxDistance = 36;
    this.controls.minAzimuthAngle = -Math.PI * 0.34;
    this.controls.maxAzimuthAngle = Math.PI * 0.34;
    this.controls.minPolarAngle = Math.PI * 0.24;
    this.controls.maxPolarAngle = Math.PI * 0.76;
    this.controls.panSpeed = 0.75;
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomSpeed = 0.9;
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.camTransitionActive = false;
    });
    this.controls.addEventListener('change', () => {
      this.requestRender();
    });

    // 4. Lighting, Lab Wall & Composite 3D Wall-Mounted Genetic Code Board
    this.setupLighting();
    this.buildLabWall();
    this.buildBoardModel();
    this.scene.add(this.boardGroup);

    // Center board nicely slightly above the bottom control bar
    this.boardGroup.position.set(0, -0.35, 0);

    // Initialize visual targets for initial selected codon
    this.recomputeVisualTargets();

    // Pre-warm shaders on hardware GPUs
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind events
    this.handleResizeBound = this.handleResize.bind(this);
    this.handlePointerMoveBound = this.handlePointerMove.bind(this);
    this.handlePointerDownBound = this.handlePointerDown.bind(this);
    this.handlePointerUpBound = this.handlePointerUp.bind(this);
    this.handlePointerLeaveBound = this.handlePointerLeave.bind(this);
    this.handleContextLostBound = (e: Event) => {
      e.preventDefault();
      this.callbacks.onWebGLContextLost?.();
    };
    this.handleContextRestoredBound = () => {
      this.requestRender();
    };

    window.addEventListener('resize', this.handleResizeBound);
    const dom = this.renderer.domElement;
    dom.addEventListener('pointermove', this.handlePointerMoveBound);
    dom.addEventListener('pointerdown', this.handlePointerDownBound);
    dom.addEventListener('pointerup', this.handlePointerUpBound);
    dom.addEventListener('pointerleave', this.handlePointerLeaveBound);
    dom.addEventListener('webglcontextlost', this.handleContextLostBound);
    dom.addEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.requestRender();
  }

  public getIsSoftwareGl(): boolean {
    return this.isSoftwareGl;
  }

  private computeDefaultCamera(width: number, height: number): void {
    const aspect = width / Math.max(height, 1);
    const boardTotalW = 15.2;
    const boardTotalH = 14.4;
    const fovRad = THREE.MathUtils.degToRad(38);
    // Closer, larger framing so the 3D wall board fills ~91% of viewport height crisply
    const distV = (boardTotalH * 0.525) / Math.tan(fovRad / 2);
    const distH = (boardTotalW * 0.51) / (Math.tan(fovRad / 2) * aspect);
    const dist = Math.max(distV, distH, 20.6);

    const shiftX = aspect > 1.52 ? 0.65 : 0;
    const shiftY = -0.02;

    _defaultTarget.set(shiftX, shiftY, 0);
    _defaultCamPos.set(shiftX, shiftY, dist);
  }

  private setupLighting(): void {
    // Calibrated hemisphere fill so colors stay deep & rich instead of washed out
    const hemi = new THREE.HemisphereLight('#F8FAFC', '#94A3B8', 0.68);
    hemi.position.set(0, 20, 10);
    this.scene.add(hemi);

    // Warm overhead directional studio key light casting crisp soft shadows beneath every key
    const keyLight = new THREE.DirectionalLight('#FFFBF0', 1.6);
    keyLight.position.set(3.0, 11.8, 13.0);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 36;
    const d = 11.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    keyLight.shadow.radius = 3.0;
    this.scene.add(keyLight);

    // Subtle cool rim/side accent to sculpt rounded keycap bevels and brushed frame
    const fillLight = new THREE.DirectionalLight('#DBEAFE', 0.5);
    fillLight.position.set(-10.5, -5.0, 8.5);
    this.scene.add(fillLight);

    // Subtle studio overhead softbox strip (skipped on software WebGL)
    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight('#FFFFFF', 1.65, 14, 2.4);
      softbox.position.set(0, 11.4, 7.2);
      softbox.lookAt(0, 0.5, 0);
      this.scene.add(softbox);
    }
  }

  private buildLabWall(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const wallTex = createLabWallTexture(maxAniso);
    this.disposables.push(wallTex);

    const wallGeo = new THREE.PlaneGeometry(96, 64);
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      color: '#FFFFFF',
      roughness: 0.92,
      metalness: 0.0,
    });
    const wallMesh = new THREE.Mesh(wallGeo, wallMat);
    wallMesh.position.set(0, 0, -0.78);
    wallMesh.receiveShadow = true;
    this.scene.add(wallMesh);
    this.disposables.push(wallGeo, wallMat);
  }

  private buildBoardModel(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // Coordinate anchor calculations
    const gridTop = GRID_H / 2;
    const gridBottom = -GRID_H / 2;
    const gridLeft = -GRID_W / 2;
    const gridRight = GRID_W / 2;

    const nu1W = 0.78;
    const nu1X = gridLeft - 0.16 - nu1W / 2; // -5.94
    const nu1TitleW = 0.72;
    const nu1TitleX = nu1X - nu1W / 2 - 0.14 - nu1TitleW / 2; // -6.83

    const nu3W = 0.62;
    const nu3X = gridRight + 0.16 + nu3W / 2; // +5.86
    const nu3TitleW = 0.72;
    const nu3TitleX = nu3X + nu3W / 2 + 0.14 + nu3TitleW / 2; // +6.67

    const nu2H = 0.64;
    const nu2Y = gridTop + 0.16 + nu2H / 2; // +5.56
    const nu2TitleH = 0.52;
    const nu2TitleY = nu2Y + nu2H / 2 + 0.12 + nu2TitleH / 2; // +6.26

    const headerH = 0.88;
    const headerY = nu2TitleY + nu2TitleH / 2 + 0.18 + headerH / 2; // +7.14

    const footerH = 0.64;
    const footerY = gridBottom - 0.22 - footerH / 2; // -5.62

    const boardW = 16.0;
    const topEdge = headerY + headerH / 2 + 0.56; // +8.14
    const bottomEdge = footerY - footerH / 2 - 0.50; // -6.44
    const boardH = topEdge - bottomEdge; // 14.58
    const boardCenterY = (topEdge + bottomEdge) / 2; // +0.85

    // --- Part 1: Soft Baked Wall Drop Shadow Plane (always visible, realistic depth on wall) ---
    const shadowTex = createWallDropShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(boardW + 2.4, boardH + 2.4);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.set(0.08, boardCenterY - 0.22, -0.75);
    this.boardGroup.add(shadowMesh);
    this.disposables.push(shadowTex, shadowGeo, shadowMat);

    // --- Part 2: Rear Wall Mounting Standoffs (4 cylindrical stainless barrels connecting wall to frame) ---
    const standoffGeo = new THREE.CylinderGeometry(0.18, 0.2, 0.34, 24);
    standoffGeo.rotateX(Math.PI / 2);
    const chromeMat = new THREE.MeshPhysicalMaterial({
      color: '#E2E8F0',
      metalness: 0.92,
      roughness: 0.18,
      clearcoat: 0.3,
    });
    const darkBoltMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      metalness: 0.85,
      roughness: 0.35,
    });
    this.disposables.push(standoffGeo, chromeMat, darkBoltMat);

    const boltOffsetX = boardW / 2 - 0.44;
    const boltTopY = topEdge - 0.42;
    const boltBottomY = bottomEdge + 0.42;
    const cornerCoords: Array<[number, number]> = [
      [-boltOffsetX, boltTopY],
      [boltOffsetX, boltTopY],
      [-boltOffsetX, boltBottomY],
      [boltOffsetX, boltBottomY],
    ];

    // --- Part 3: Main Beveled Brushed-Anodized Outer Chassis (ExtrudeGeometry with smooth bevels) ---
    const brushedTex = createBrushedMetalTexture(maxAniso);
    const frameShape = createRoundedRectShape(boardW, boardH, 0.38);
    const frameGeo = new THREE.ExtrudeGeometry(frameShape, {
      depth: 0.36,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.08,
      bevelSegments: 4,
      curveSegments: 12,
    });
    const frameMat = new THREE.MeshPhysicalMaterial({
      map: brushedTex,
      color: '#17202E',
      metalness: 0.78,
      roughness: 0.34,
      clearcoat: 0.2,
      clearcoatRoughness: 0.32,
    });
    const frameMesh = new THREE.Mesh(frameGeo, frameMat);
    frameMesh.position.set(0, boardCenterY, -0.42);
    frameMesh.castShadow = true;
    frameMesh.receiveShadow = true;
    this.boardGroup.add(frameMesh);
    this.disposables.push(brushedTex, frameGeo, frameMat);

    // --- Part 4: Machined Silver Aluminum Inner Trim Ring (high-contrast metallic bezel accent) ---
    const outerTrimShape = createRoundedRectShape(boardW - 0.38, boardH - 0.38, 0.28);
    const innerHole = new THREE.Path();
    const hw = (boardW - 0.56) / 2;
    const hh = (boardH - 0.56) / 2;
    const hr = 0.22;
    innerHole.moveTo(-hw + hr, -hh);
    innerHole.lineTo(hw - hr, -hh);
    innerHole.quadraticCurveTo(hw, -hh, hw, -hh + hr);
    innerHole.lineTo(hw, hh - hr);
    innerHole.quadraticCurveTo(hw, hh, hw - hr, hh);
    innerHole.lineTo(-hw + hr, hh);
    innerHole.quadraticCurveTo(-hw, hh, -hw, hh - hr);
    innerHole.lineTo(-hw, -hh + hr);
    innerHole.quadraticCurveTo(-hw, -hh, -hw + hr, -hh);
    outerTrimShape.holes.push(innerHole);

    const trimGeo = new THREE.ExtrudeGeometry(outerTrimShape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2,
      curveSegments: 10,
    });
    const trimMat = new THREE.MeshPhysicalMaterial({
      color: '#CBD5E1',
      metalness: 0.9,
      roughness: 0.22,
      clearcoat: 0.25,
    });
    const trimMesh = new THREE.Mesh(trimGeo, trimMat);
    trimMesh.position.set(0, boardCenterY, 0.01);
    trimMesh.castShadow = true;
    trimMesh.receiveShadow = true;
    this.boardGroup.add(trimMesh);
    this.disposables.push(trimGeo, trimMat);

    // --- Part 5: 4 Machined Wall-Mounting Corner Bolts (composite washer + collar + hex socket screw) ---
    const washerGeo = new THREE.CylinderGeometry(0.24, 0.25, 0.035, 24);
    washerGeo.rotateX(Math.PI / 2);
    const capGeo = new THREE.CylinderGeometry(0.16, 0.175, 0.11, 24);
    capGeo.rotateX(Math.PI / 2);
    const hexSocketGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.03, 6);
    hexSocketGeo.rotateX(Math.PI / 2);
    this.disposables.push(washerGeo, capGeo, hexSocketGeo);

    for (const [bx, by] of cornerCoords) {
      // Rear spacer between wall and chassis
      const rearSpacer = new THREE.Mesh(standoffGeo, darkBoltMat);
      rearSpacer.position.set(bx, by, -0.61);
      this.boardGroup.add(rearSpacer);

      // Front machined bolt assembly
      const boltGroup = new THREE.Group();
      boltGroup.position.set(bx, by, 0.02);

      const washer = new THREE.Mesh(washerGeo, darkBoltMat);
      washer.position.z = 0.018;
      boltGroup.add(washer);

      const cap = new THREE.Mesh(capGeo, chromeMat);
      cap.position.z = 0.085;
      cap.castShadow = true;
      boltGroup.add(cap);

      const hexSocket = new THREE.Mesh(hexSocketGeo, darkBoltMat);
      hexSocket.position.z = 0.135;
      boltGroup.add(hexSocket);

      this.boardGroup.add(boltGroup);
    }

    // --- Part 6: Recessed Dark Matte Switch Well Backplate ---
    const wellGeo = createNormalizedRoundedPlate(boardW - 0.62, boardH - 0.62, 0.18);
    const wellMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      roughness: 0.82,
      metalness: 0.18,
    });
    const wellMesh = new THREE.Mesh(wellGeo, wellMat);
    wellMesh.position.set(0, boardCenterY, 0.025);
    wellMesh.receiveShadow = true;
    this.boardGroup.add(wellMesh);
    this.disposables.push(wellGeo, wellMat);

    // --- Part 7: 4x4 Major Cell Grid Divider Ribs & Recessed Cell Wells ---
    const ribMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      metalness: 0.65,
      roughness: 0.38,
    });
    const cellWellMat = new THREE.MeshStandardMaterial({
      color: '#0B1120',
      roughness: 0.88,
      metalness: 0.12,
    });
    const cellWellGeo = createNormalizedRoundedPlate(MAJOR_CELL_W, MAJOR_CELL_H, 0.12);
    this.disposables.push(ribMat, cellWellMat, cellWellGeo);

    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const cx = this.getMajorColX(c);
        const cy = this.getMajorRowY(r);
        const cellMesh = new THREE.Mesh(cellWellGeo, cellWellMat);
        cellMesh.position.set(cx, cy, 0.032);
        cellMesh.receiveShadow = true;
        this.boardGroup.add(cellMesh);
      }
    }

    // Vertical & horizontal brushed divider ribs between the 4x4 major blocks
    const vRibGeo = new THREE.BoxGeometry(0.055, GRID_H + 0.06, 0.06);
    const hRibGeo = new THREE.BoxGeometry(GRID_W + 0.06, 0.055, 0.06);
    this.disposables.push(vRibGeo, hRibGeo);

    for (let i = 1; i < 4; i++) {
      const rx = gridLeft + i * MAJOR_CELL_W + (i - 0.5) * MAJOR_GAP_X;
      const vRib = new THREE.Mesh(vRibGeo, ribMat);
      vRib.position.set(rx, 0, 0.05);
      this.boardGroup.add(vRib);

      const ry = gridTop - i * MAJOR_CELL_H - (i - 0.5) * MAJOR_GAP_Y;
      const hRib = new THREE.Mesh(hRibGeo, ribMat);
      hRib.position.set(0, ry, 0.05);
      this.boardGroup.add(hRib);
    }

    // --- Part 8: Engraved Top Title Plaque & Bottom Legend Plaque ---
    const headerW = 14.2;
    const headerFaceW = headerW - 0.08;
    const headerFaceH = headerH - 0.08;
    const headerTex = createHeaderPlaqueTexture(headerFaceW, headerFaceH, maxAniso);
    const headerBodyGeo = new RoundedBoxGeometry(headerW, headerH, 0.12, 3, 0.03);
    const headerBodyMat = new THREE.MeshPhysicalMaterial({
      color: '#1E293B',
      metalness: 0.72,
      roughness: 0.34,
    });
    const headerBody = new THREE.Mesh(headerBodyGeo, headerBodyMat);
    headerBody.position.set(0, headerY, 0.08);
    headerBody.castShadow = true;
    this.boardGroup.add(headerBody);

    const headerFaceGeo = createNormalizedRoundedPlate(headerFaceW, headerFaceH, 0.05);
    const headerFaceMat = new THREE.MeshStandardMaterial({
      map: headerTex,
      roughness: 0.62,
      metalness: 0.04,
      envMapIntensity: 0.22,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const headerFace = new THREE.Mesh(headerFaceGeo, headerFaceMat);
    headerFace.position.set(0, headerY, 0.142);
    this.boardGroup.add(headerFace);
    this.disposables.push(headerTex, headerBodyGeo, headerBodyMat, headerFaceGeo, headerFaceMat);

    const footerW = 14.2;
    const footerTex = createFooterLegendTexture(footerW, footerH, maxAniso);
    const footerFaceGeo = createNormalizedRoundedPlate(footerW, footerH, 0.08);
    const footerFaceMat = new THREE.MeshStandardMaterial({
      map: footerTex,
      roughness: 0.64,
      metalness: 0.04,
      envMapIntensity: 0.22,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const footerFace = new THREE.Mesh(footerFaceGeo, footerFaceMat);
    footerFace.position.set(0, footerY, 0.06);
    this.boardGroup.add(footerFace);
    this.disposables.push(footerTex, footerFaceGeo, footerFaceMat);

    // --- Part 9: 3 Axis Title Plaques (Nu thứ nhất | Nu thứ hai | Nu thứ ba) ---
    const axisBackingMat = new THREE.MeshPhysicalMaterial({
      color: '#1E293B',
      metalness: 0.65,
      roughness: 0.36,
    });
    this.disposables.push(axisBackingMat);

    const addAxisTitle = (
      label: string,
      orientation: 'horizontal' | 'vertical-left' | 'vertical-right',
      w: number,
      h: number,
      x: number,
      y: number,
    ) => {
      const bodyGeo = new RoundedBoxGeometry(w, h, 0.12, 3, 0.03);
      const bodyMesh = new THREE.Mesh(bodyGeo, axisBackingMat);
      bodyMesh.position.set(x, y, 0.085);
      bodyMesh.castShadow = true;
      this.boardGroup.add(bodyMesh);

      const faceW = w - 0.04;
      const faceH = h - 0.04;
      const tex = createAxisLabelTexture(label, orientation, faceW, faceH, maxAniso);
      const geo = createNormalizedRoundedPlate(faceW, faceH, 0.05);
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.64,
        metalness: 0.0,
        envMapIntensity: 0.2,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, 0.147);
      this.boardGroup.add(mesh);
      this.disposables.push(bodyGeo, tex, geo, mat);
    };

    addAxisTitle('Nu thứ nhất', 'vertical-left', nu1TitleW, GRID_H, nu1TitleX, 0);
    addAxisTitle('Nu thứ hai', 'horizontal', GRID_W, nu2TitleH, 0, nu2TitleY);
    addAxisTitle('Nu thứ ba', 'vertical-right', nu3TitleW, GRID_H, nu3TitleX, 0);

    // --- Part 10: Smart Coordinate Crosshair Guide Rails (subtle LED trace on hover/select) ---
    this.rowGuideMat = new THREE.MeshBasicMaterial({
      color: '#2DD4BF',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.colGuideMat = new THREE.MeshBasicMaterial({
      color: '#A78BFA',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.subRowGuideMat = new THREE.MeshBasicMaterial({
      color: '#FBBF24',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });

    const rowGuideGeo = new THREE.PlaneGeometry(GRID_W + 0.34, MAJOR_CELL_H + 0.08);
    const colGuideGeo = new THREE.PlaneGeometry(MAJOR_CELL_W + 0.08, GRID_H + 0.34);
    const subRowGuideGeo = new THREE.PlaneGeometry(GRID_W + 0.34, KEY_H + 0.06);

    this.rowGuideMesh = new THREE.Mesh(rowGuideGeo, this.rowGuideMat);
    this.rowGuideMesh.position.set(0, 0, 0.036);
    this.boardGroup.add(this.rowGuideMesh);

    this.colGuideMesh = new THREE.Mesh(colGuideGeo, this.colGuideMat);
    this.colGuideMesh.position.set(0, 0, 0.037);
    this.boardGroup.add(this.colGuideMesh);

    this.subRowGuideMesh = new THREE.Mesh(subRowGuideGeo, this.subRowGuideMat);
    this.subRowGuideMesh.position.set(0, 0, 0.038);
    this.boardGroup.add(this.subRowGuideMesh);

    this.disposables.push(
      this.rowGuideMat,
      this.colGuideMat,
      this.subRowGuideMat,
      rowGuideGeo,
      colGuideGeo,
      subRowGuideGeo,
    );

    // --- Part 11: 3D Raised Nucleotide Coordinate Blocks (Nu1, Nu2, Nu3) ---
    const largeNuTextures: Record<Nucleotide, THREE.CanvasTexture> = {
      U: createNucleotideBlockTexture('U', 'large', maxAniso),
      C: createNucleotideBlockTexture('C', 'large', maxAniso),
      A: createNucleotideBlockTexture('A', 'large', maxAniso),
      G: createNucleotideBlockTexture('G', 'large', maxAniso),
    };
    const compactNuTextures: Record<Nucleotide, THREE.CanvasTexture> = {
      U: createNucleotideBlockTexture('U', 'compact', maxAniso),
      C: createNucleotideBlockTexture('C', 'compact', maxAniso),
      A: createNucleotideBlockTexture('A', 'compact', maxAniso),
      G: createNucleotideBlockTexture('G', 'compact', maxAniso),
    };
    Object.values(largeNuTextures).forEach((t) => this.disposables.push(t));
    Object.values(compactNuTextures).forEach((t) => this.disposables.push(t));

    const buildAxisBlock = (
      base: Nucleotide,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      faceTex: THREE.CanvasTexture,
    ): AxisBlockRig => {
      const palette = NUCLEOTIDE_COLORS[base];
      const baseColor = new THREE.Color(palette.hex);

      const group = new THREE.Group();
      group.position.set(x, y, 0.14);

      // LED glow collar seated slightly behind block
      const ledGeo = new RoundedBoxGeometry(w + 0.08, h + 0.08, 0.06, 2, 0.03);
      const ledMat = new THREE.MeshStandardMaterial({
        color: palette.hex,
        emissive: palette.hex,
        emissiveIntensity: 0.08,
        roughness: 0.3,
        metalness: 0.1,
      });
      const ledMesh = new THREE.Mesh(ledGeo, ledMat);
      ledMesh.position.set(x, y, 0.055);
      this.boardGroup.add(ledMesh);

      const bodyGeo = new RoundedBoxGeometry(w, h, d, 3, 0.045);
      const bodyMat = new THREE.MeshPhysicalMaterial({
        color: baseColor.clone(),
        emissive: baseColor.clone(),
        emissiveIntensity: 0.04,
        roughness: 0.36,
        metalness: 0.08,
        clearcoat: 0.2,
        clearcoatRoughness: 0.35,
      });
      const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      group.add(bodyMesh);

      // Square-ish centered letter plate so letter never stretches on tall/wide blocks
      const plateSize = Math.min(w - 0.06, h - 0.06, 0.68);
      const faceGeo = createNormalizedRoundedPlate(plateSize, plateSize, 0.06);
      const faceMat = new THREE.MeshStandardMaterial({
        map: faceTex,
        emissive: baseColor.clone(),
        emissiveIntensity: 0.04,
        roughness: 0.64,
        metalness: 0.0,
        envMapIntensity: 0.22,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const faceMesh = new THREE.Mesh(faceGeo, faceMat);
      faceMesh.position.z = d / 2 + 0.002;
      group.add(faceMesh);

      this.boardGroup.add(group);
      this.disposables.push(ledGeo, ledMat, bodyGeo, bodyMat, faceGeo, faceMat);

      return {
        group,
        bodyMat,
        faceMat,
        ledMat,
        baseColor,
        currentZ: 0.14,
        targetZ: 0.14,
        currentGlow: 0,
        targetGlow: 0,
      };
    };

    // Left Axis: 4 Nu1 blocks
    NUCLEOTIDES.forEach((base, rowIdx) => {
      const rig = buildAxisBlock(
        base,
        nu1W,
        MAJOR_CELL_H - 0.06,
        0.22,
        nu1X,
        this.getMajorRowY(rowIdx),
        largeNuTextures[base],
      );
      this.nu1Blocks.set(base, rig);
    });

    // Top Axis: 4 Nu2 blocks
    NUCLEOTIDES.forEach((base, colIdx) => {
      const rig = buildAxisBlock(
        base,
        MAJOR_CELL_W - 0.06,
        nu2H,
        0.22,
        this.getMajorColX(colIdx),
        nu2Y,
        largeNuTextures[base],
      );
      this.nu2Blocks.set(base, rig);
    });

    // Right Axis: 16 Nu3 blocks (4 per major row, aligned precisely to every codon sub-row!)
    for (let r = 0; r < 4; r++) {
      NUCLEOTIDES.forEach((base, subIdx) => {
        const rig = buildAxisBlock(
          base,
          nu3W,
          KEY_H,
          0.22,
          nu3X,
          this.getKeyY(r, subIdx),
          compactNuTextures[base],
        );
        this.nu3Blocks.set(`${r}-${subIdx}`, rig);
      });
    }

    // --- Part 12: 64 Interactive Mechanical 3D Keycaps ---
    const sharedKeyBodyGeo = new RoundedBoxGeometry(KEY_W, KEY_H, KEY_D, 4, 0.052);
    const sharedKeyFaceGeo = createNormalizedRoundedPlate(KEY_W - 0.06, KEY_H - 0.05, 0.045);
    const sharedLedCollarGeo = new RoundedBoxGeometry(KEY_W + 0.075, KEY_H + 0.068, 0.06, 2, 0.035);
    this.disposables.push(sharedKeyBodyGeo, sharedKeyFaceGeo, sharedLedCollarGeo);

    for (const entry of CODON_LIST) {
      const x = this.getMajorColX(entry.colMajor);
      const y = this.getKeyY(entry.rowMajor, entry.subRow);
      const baseColor = new THREE.Color(entry.keyColor);
      const dimColor = baseColor.clone().multiplyScalar(0.28);

      // Recessed LED underglow ring seated in the switch socket
      const ledMat = new THREE.MeshStandardMaterial({
        color: '#0F172A',
        emissive: '#000000',
        emissiveIntensity: 0,
        roughness: 0.35,
        metalness: 0.15,
      });
      const ledCollar = new THREE.Mesh(sharedLedCollarGeo, ledMat);
      ledCollar.position.set(x, y, 0.052);
      this.boardGroup.add(ledCollar);

      // Mechanical Keycap moving assembly
      const keyGroup = new THREE.Group();
      keyGroup.position.set(x, y, KEY_REST_Z);

      const capMat = new THREE.MeshPhysicalMaterial({
        color: baseColor.clone(),
        roughness: 0.36,
        metalness: 0.04,
        clearcoat: 0.24,
        clearcoatRoughness: 0.35,
        envMapIntensity: 0.72,
        emissive: '#000000',
        emissiveIntensity: 0,
      });
      const capMesh = new THREE.Mesh(sharedKeyBodyGeo, capMat);
      capMesh.castShadow = true;
      capMesh.receiveShadow = true;
      capMesh.userData.codon = entry.codon;
      keyGroup.add(capMesh);

      const faceTex = createKeycapFaceTexture(entry, KEY_W - 0.06, KEY_H - 0.05, maxAniso);
      const faceMat = new THREE.MeshStandardMaterial({
        map: faceTex,
        color: '#FFFFFF',
        roughness: 0.66,
        metalness: 0.0,
        envMapIntensity: 0.2,
        emissive: '#000000',
        emissiveIntensity: 0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const faceMesh = new THREE.Mesh(sharedKeyFaceGeo, faceMat);
      faceMesh.position.z = KEY_D / 2 + 0.002;
      faceMesh.userData.codon = entry.codon;
      keyGroup.add(faceMesh);

      this.boardGroup.add(keyGroup);
      this.clickableMeshes.push(capMesh, faceMesh);
      this.disposables.push(ledMat, capMat, faceTex, faceMat);

      this.keysMap.set(entry.codon, {
        entry,
        group: keyGroup,
        capMesh,
        capMat,
        faceMat,
        ledMat,
        baseColor,
        dimColor,
        currentZ: KEY_REST_Z,
        velocityZ: 0,
        targetZ: KEY_REST_Z,
        currentGlow: 0,
        targetGlow: 0,
        currentDim: 0,
        targetDim: 0,
        worldX: x,
        worldY: y,
      });
    }
  }

  private getMajorColX(colMajor: number): number {
    return -GRID_W / 2 + MAJOR_CELL_W / 2 + colMajor * (MAJOR_CELL_W + MAJOR_GAP_X);
  }

  private getMajorRowY(rowMajor: number): number {
    return GRID_H / 2 - MAJOR_CELL_H / 2 - rowMajor * (MAJOR_CELL_H + MAJOR_GAP_Y);
  }

  private getKeyY(rowMajor: number, subRow: number): number {
    const cellCenterY = this.getMajorRowY(rowMajor);
    const totalKeysH = 4 * KEY_H + 3 * SUB_GAP_Y;
    const topKeyCenterY = cellCenterY + totalKeysH / 2 - KEY_H / 2;
    return topKeyCenterY - subRow * (KEY_H + SUB_GAP_Y);
  }

  // --- Public API called from React UI ---

  public setSelectedCodon(codon: string, focusPulse = false): void {
    if (!CODON_MAP[codon]) return;
    this.selectedCodon = codon;
    const rig = this.keysMap.get(codon);
    if (rig) {
      // Give an immediate crisp downward mechanical impulse on key press
      rig.velocityZ = -3.4;
      if (focusPulse) {
        rig.currentZ = Math.min(rig.currentZ, KEY_REST_Z - 0.03);
      }
    }
    this.recomputeVisualTargets();
    this.requestRender();
  }

  public setFilterMode(mode: FilterMode): void {
    if (this.filterMode === mode) return;
    this.filterMode = mode;
    this.recomputeVisualTargets();
    this.requestRender();
  }

  public resetCameraToFront(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.computeDefaultCamera(width, height);
    this.camTargetPos.copy(_defaultCamPos);
    this.camTargetLook.copy(_defaultTarget);
    this.camTransitionActive = true;
    this.requestRender();
  }

  private recomputeVisualTargets(): void {
    const selectedEntry = CODON_MAP[this.selectedCodon];
    const activeCoordEntry = this.hoveredCodon
      ? CODON_MAP[this.hoveredCodon]
      : selectedEntry;

    // 1. Update all 64 mechanical keycaps
    for (const rig of this.keysMap.values()) {
      const isSelected = rig.entry.codon === this.selectedCodon;
      const isHovered = rig.entry.codon === this.hoveredCodon;
      const isSynonym =
        !isSelected &&
        selectedEntry != null &&
        selectedEntry.synonyms.includes(rig.entry.codon);
      const passesFilter = matchesFilter(rig.entry, this.filterMode);

      if (isSelected) {
        rig.targetZ = KEY_PRESS_Z;
        rig.targetGlow = 1.0;
        rig.targetDim = 0.0;
      } else if (isHovered && passesFilter) {
        rig.targetZ = KEY_HOVER_Z;
        rig.targetGlow = 0.65;
        rig.targetDim = 0.0;
      } else if (isSynonym && passesFilter) {
        rig.targetZ = KEY_SYNONYM_Z;
        rig.targetGlow = 0.55;
        rig.targetDim = 0.0;
      } else if (!passesFilter) {
        rig.targetZ = KEY_DIM_Z;
        rig.targetGlow = 0.0;
        rig.targetDim = 1.0;
      } else {
        rig.targetZ = KEY_REST_Z;
        rig.targetGlow = 0.0;
        rig.targetDim = 0.0;
      }
    }

    // 2. Update 3 Nucleotide coordinate axes (Nu1 Left, Nu2 Top, Nu3 Right)
    for (const [base, rig] of this.nu1Blocks.entries()) {
      const active = activeCoordEntry?.first === base;
      rig.targetZ = active ? 0.225 : 0.14;
      rig.targetGlow = active ? 1.0 : 0.0;
    }

    for (const [base, rig] of this.nu2Blocks.entries()) {
      const active = activeCoordEntry?.second === base;
      rig.targetZ = active ? 0.225 : 0.14;
      rig.targetGlow = active ? 1.0 : 0.0;
    }

    for (const [key, rig] of this.nu3Blocks.entries()) {
      const activeKey = activeCoordEntry
        ? `${activeCoordEntry.rowMajor}-${activeCoordEntry.subRow}`
        : '';
      const active = key === activeKey;
      rig.targetZ = active ? 0.225 : 0.14;
      rig.targetGlow = active ? 1.0 : 0.0;
    }

    // 3. Position subtle glowing coordinate guide rails along hovered/selected row, col & sub-row
    if (activeCoordEntry) {
      const isHoverActive = this.hoveredCodon != null;
      const opacityBoost = isHoverActive ? 0.2 : 0.11;

      this.rowGuideMesh.position.y = this.getMajorRowY(activeCoordEntry.rowMajor);
      this.rowGuideMat.color.set(NUCLEOTIDE_COLORS[activeCoordEntry.first].hex);
      this.rowGuideMat.opacity = opacityBoost * 0.75;

      this.colGuideMesh.position.x = this.getMajorColX(activeCoordEntry.colMajor);
      this.colGuideMat.color.set(NUCLEOTIDE_COLORS[activeCoordEntry.second].hex);
      this.colGuideMat.opacity = opacityBoost * 0.75;

      this.subRowGuideMesh.position.y = this.getKeyY(
        activeCoordEntry.rowMajor,
        activeCoordEntry.subRow,
      );
      this.subRowGuideMat.color.set(NUCLEOTIDE_COLORS[activeCoordEntry.third].hex);
      this.subRowGuideMat.opacity = opacityBoost * 1.15;
    }
  }

  // --- Raycasting & Pointer Events ---

  private pickCodonAt(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    _mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(_mouse, this.camera);
    const hits = this.raycaster.intersectObjects(this.clickableMeshes, false);
    if (hits.length > 0) {
      const codon = hits[0].object.userData.codon as string | undefined;
      if (codon && CODON_MAP[codon]) return codon;
    }
    return null;
  }

  private handlePointerMove(e: PointerEvent): void {
    // Throttle pointermove raycasting slightly (~45Hz) to avoid frame jitter
    const now = performance.now();
    if (now - this.lastHoverRaycast < 22) return;
    this.lastHoverRaycast = now;

    const hit = this.pickCodonAt(e.clientX, e.clientY);
    if (hit !== this.hoveredCodon) {
      this.hoveredCodon = hit;
      this.renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
      this.recomputeVisualTargets();
      this.callbacks.onHoverCodon(hit);
      this.requestRender();
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    if (!this.hoveredCodon) {
      this.renderer.domElement.style.cursor = 'grabbing';
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    const dx = e.clientX - this.pointerDownX;
    const dy = e.clientY - this.pointerDownY;
    const dist = Math.hypot(dx, dy);

    this.renderer.domElement.style.cursor = this.hoveredCodon ? 'pointer' : 'grab';

    // Only treat as a mechanical key click if the user did not drag to orbit
    if (dist < 6) {
      const hit = this.pickCodonAt(e.clientX, e.clientY);
      if (hit) {
        this.setSelectedCodon(hit);
        this.callbacks.onSelectCodon(hit);
      }
    }
  }

  private handlePointerLeave(): void {
    if (this.hoveredCodon !== null) {
      this.hoveredCodon = null;
      this.renderer.domElement.style.cursor = 'grab';
      this.recomputeVisualTargets();
      this.callbacks.onHoverCodon(null);
      this.requestRender();
    }
  }

  private handleResize(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2.5),
    );
    this.requestRender();
  }

  // --- Frame Stepping & Coalesced On-Demand Rendering ---

  private stepAnimations(dt: number): boolean {
    let stillAnimating = false;
    const clampedDt = Math.min(dt, 0.05);
    const selectedEntry = CODON_MAP[this.selectedCodon];

    // 1. Step camera smooth reset damping
    if (this.camTransitionActive) {
      const factor = 1 - Math.exp(-8.5 * clampedDt);
      this.camera.position.lerp(this.camTargetPos, factor);
      this.controls.target.lerp(this.camTargetLook, factor);
      if (
        this.camera.position.distanceToSquared(this.camTargetPos) < 0.0004 &&
        this.controls.target.distanceToSquared(this.camTargetLook) < 0.0004
      ) {
        this.camera.position.copy(this.camTargetPos);
        this.controls.target.copy(this.camTargetLook);
        this.camTransitionActive = false;
      } else {
        stillAnimating = true;
      }
    }

    // 2. Step OrbitControls damping (returns true when camera moved)
    if (this.controls.update()) {
      stillAnimating = true;
    }

    // 3. Step 64 keycap mechanical springs & LED glow/dim transitions
    const stiffness = 240;
    const damping = 24;
    const smoothLerp = 1 - Math.exp(-14 * clampedDt);

    for (const rig of this.keysMap.values()) {
      // Second-order spring kinematics along Z for physical tactile bounce
      const disp = rig.targetZ - rig.currentZ;
      if (Math.abs(disp) > 0.0004 || Math.abs(rig.velocityZ) > 0.002) {
        const accel = disp * stiffness - rig.velocityZ * damping;
        rig.velocityZ += accel * clampedDt;
        rig.currentZ += rig.velocityZ * clampedDt;
        rig.group.position.z = rig.currentZ;
        stillAnimating = true;
      } else if (rig.currentZ !== rig.targetZ) {
        rig.currentZ = rig.targetZ;
        rig.velocityZ = 0;
        rig.group.position.z = rig.targetZ;
      }

      // Smooth LED glow & filter dim interpolation
      let matChanged = false;
      if (Math.abs(rig.targetGlow - rig.currentGlow) > 0.003) {
        rig.currentGlow += (rig.targetGlow - rig.currentGlow) * smoothLerp;
        matChanged = true;
        stillAnimating = true;
      } else if (rig.currentGlow !== rig.targetGlow) {
        rig.currentGlow = rig.targetGlow;
        matChanged = true;
      }

      if (Math.abs(rig.targetDim - rig.currentDim) > 0.003) {
        rig.currentDim += (rig.targetDim - rig.currentDim) * smoothLerp;
        matChanged = true;
        stillAnimating = true;
      } else if (rig.currentDim !== rig.targetDim) {
        rig.currentDim = rig.targetDim;
        matChanged = true;
      }

      if (matChanged) {
        const isSelected = rig.entry.codon === this.selectedCodon;
        const isSynonym =
          !isSelected &&
          selectedEntry != null &&
          selectedEntry.synonyms.includes(rig.entry.codon);

        // Keycap body dimming when filtered out
        _tmpColor.copy(rig.baseColor).lerp(rig.dimColor, rig.currentDim * 0.85);
        rig.capMat.color.copy(_tmpColor);

        // Face texture tint for dimming vs vibrant active state
        const faceBright = 1 - rig.currentDim * 0.64;
        rig.faceMat.color.setRGB(faceBright, faceBright, faceBright);

        // LED halo collar & subtle surface emissive feedback
        if (isSelected) {
          rig.ledMat.color.copy(_selectGlowColor);
          rig.ledMat.emissive.copy(_selectGlowColor);
          rig.ledMat.emissiveIntensity = rig.currentGlow * 2.1;
          rig.capMat.emissive.copy(_selectGlowColor);
          rig.capMat.emissiveIntensity = rig.currentGlow * 0.14;
          rig.faceMat.emissive.copy(_whiteColor);
          rig.faceMat.emissiveIntensity = rig.currentGlow * 0.08;
        } else if (isSynonym && rig.currentGlow > 0.05) {
          rig.ledMat.color.copy(_synonymGlowColor);
          rig.ledMat.emissive.copy(_synonymGlowColor);
          rig.ledMat.emissiveIntensity = rig.currentGlow * 1.65;
          rig.capMat.emissive.copy(_synonymGlowColor);
          rig.capMat.emissiveIntensity = rig.currentGlow * 0.12;
          rig.faceMat.emissive.copy(_synonymGlowColor);
          rig.faceMat.emissiveIntensity = rig.currentGlow * 0.06;
        } else if (rig.currentGlow > 0.01) {
          rig.ledMat.color.copy(_hoverGlowColor);
          rig.ledMat.emissive.copy(_hoverGlowColor);
          rig.ledMat.emissiveIntensity = rig.currentGlow * 1.45;
          rig.capMat.emissive.copy(_hoverGlowColor);
          rig.capMat.emissiveIntensity = rig.currentGlow * 0.1;
          rig.faceMat.emissive.copy(_whiteColor);
          rig.faceMat.emissiveIntensity = rig.currentGlow * 0.05;
        } else {
          rig.ledMat.color.set('#1E293B');
          rig.ledMat.emissive.set('#000000');
          rig.ledMat.emissiveIntensity = 0;
          rig.capMat.emissiveIntensity = 0;
          rig.faceMat.emissiveIntensity = 0;
        }
      }
    }

    // 4. Step Nucleotide Coordinate Axis Blocks (Nu1, Nu2, Nu3)
    const stepAxisMap = (map: Map<string, AxisBlockRig>) => {
      for (const rig of map.values()) {
        if (Math.abs(rig.targetZ - rig.currentZ) > 0.0005) {
          rig.currentZ += (rig.targetZ - rig.currentZ) * smoothLerp;
          rig.group.position.z = rig.currentZ;
          stillAnimating = true;
        } else if (rig.currentZ !== rig.targetZ) {
          rig.currentZ = rig.targetZ;
          rig.group.position.z = rig.targetZ;
        }

        if (Math.abs(rig.targetGlow - rig.currentGlow) > 0.004) {
          rig.currentGlow += (rig.targetGlow - rig.currentGlow) * smoothLerp;
          rig.bodyMat.emissiveIntensity = 0.04 + rig.currentGlow * 0.42;
          rig.faceMat.emissiveIntensity = 0.03 + rig.currentGlow * 0.25;
          rig.ledMat.emissiveIntensity = 0.08 + rig.currentGlow * 2.1;
          stillAnimating = true;
        } else if (rig.currentGlow !== rig.targetGlow) {
          rig.currentGlow = rig.targetGlow;
          rig.bodyMat.emissiveIntensity = 0.04 + rig.currentGlow * 0.42;
          rig.faceMat.emissiveIntensity = 0.03 + rig.currentGlow * 0.25;
          rig.ledMat.emissiveIntensity = 0.08 + rig.currentGlow * 2.1;
        }
      }
    };

    stepAxisMap(this.nu1Blocks as Map<string, AxisBlockRig>);
    stepAxisMap(this.nu2Blocks as Map<string, AxisBlockRig>);
    stepAxisMap(this.nu3Blocks);

    return stillAnimating;
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private requestRender(): void {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = requestAnimationFrame((now) => {
      if (this.disposed) return;
      this.renderDirty = false;
      const dt = Math.max((now - this.lastTickTime) / 1000, 0.001);
      this.lastTickTime = now;

      const needsMoreFrames = this.stepAnimations(dt);
      this.renderer.render(this.scene, this.camera);

      const done = () => {
        if (this.disposed) return;
        this.renderBusy = false;
        if (this.renderDirty || needsMoreFrames) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResizeBound);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.handlePointerMoveBound);
    dom.removeEventListener('pointerdown', this.handlePointerDownBound);
    dom.removeEventListener('pointerup', this.handlePointerUpBound);
    dom.removeEventListener('pointerleave', this.handlePointerLeaveBound);
    dom.removeEventListener('webglcontextlost', this.handleContextLostBound);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.controls.dispose();
    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables = [];

    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
