/**
 * The glow on the target under the crosshair (`./session` TARGET_TRACKING_ADAPTATION, a browser addition with no original).
 *
 * The body is not touched: each mesh the body built (`../bodyView` `BodyView.meshes`) is given shells, children of it on
 * its own geometry and, for a skinned one, its own skeleton, so they take every pose with it. The halo is the body's back
 * faces pushed out along its normals, in layers that thin outward; a faint wash lies over the body itself. The shells
 * test depth, so a wall hides the glow as it hides the target, and write none.
 *
 * They wear the light overlays' own mark (`../effectLights` `userData.effectLightPass`): "a second draw of a surface, not a
 * surface". The lights, the character shadows, the marks and the bounds then pass them over, as they do those overlays.
 */
import { BackSide, FrontSide, Mesh, SkinnedMesh, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import { normalLocal, positionLocal, uniform } from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { releaseRenderObjects } from '../renderRelease';

/** The stick lab's "on the ring" green, brighter (`../stickLab/mode` `COLOURS.on`). */
const GLOW_COLOUR = 0x6dff8c;
/** The halo's layers, the innermost first: how far each stands off the body, in screen pixels, and how solid it is. */
const HALO = [{ px: 2, opacity: 0.85 }, { px: 4.5, opacity: 0.35 }, { px: 8, opacity: 0.18 }] as const;
const WASH_OPACITY = 0.22;
/** The most a layer may stand off the body, world units (25 cm): close up, a halo and not a balloon. */
const MAX_THICKNESS = 2.5;
/** How long the glow takes to come on and to go off, seconds. */
const ON_S = 0.08, OFF_S = 0.18;
/** After the world and the light overlays (`../effectLights`, 10). */
const RENDER_ORDER = 11;
export const GLOW_NAME = 'target-glow';

export interface GlowBody {
  /** The body's node, for how far away it stands. */
  group: Object3D;
  /** The meshes the body built (`../bodyView` `BodyView.meshes`): not the weapon in its hands. */
  meshes: readonly Mesh[];
}

export class TargetGlow {
  private readonly level_ = uniform(0);
  /** World units a screen pixel at the target. */
  private readonly pixel = uniform(0);
  private readonly materials: MeshBasicNodeMaterial[];
  private body: Object3D | null = null;
  private shells: Mesh[] = [];
  private readonly at = new Vector3();
  private readonly eye = new Vector3();

  constructor() {
    this.materials = [
      ...HALO.map(({ px, opacity }) => {
        const m = this.material(opacity);
        m.side = BackSide;
        m.positionNode = positionLocal.add(normalLocal.mul(this.pixel.mul(px).min(MAX_THICKNESS)));
        return m;
      }),
      this.material(WASH_OPACITY),
    ];
  }

  private material(opacity: number): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial();
    m.name = GLOW_NAME;
    m.color.setHex(GLOW_COLOUR);
    m.opacityNode = this.level_.mul(opacity);
    m.transparent = true;
    m.depthWrite = false;
    m.depthTest = true;
    m.side = FrontSide;
    m.fog = false;
    m.toneMapped = false;
    // The wash lies on the body's own faces: drawn at their depth, a little toward the eye.
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -1;
    return m;
  }

  /** How bright it is now, 0..1. */
  level(): number { return this.level_.value; }

  /** A screen pixel at the target, world units: what the layers' widths are measured in. */
  thickness(): number { return this.pixel.value; }

  /**
   * One drawn frame, before the draw: `body` the target's (null: none, and the shells come off), `on` whether the crosshair
   * is on it, the camera the frame is drawn with and the view's height in pixels.
   */
  frame(dt: number, body: GlowBody | null, on: boolean, camera: PerspectiveCamera, height: number): void {
    if ((body?.group ?? null) !== this.body) {
      this.detach();
      if (body) this.attach(body);
    }
    if (!body) return;
    const step = Math.max(0, dt) / (on ? ON_S : OFF_S);
    this.level_.value = on ? Math.min(1, this.level_.value + step) : Math.max(0, this.level_.value - step);
    const far = body.group.getWorldPosition(this.at).distanceTo(camera.getWorldPosition(this.eye));
    this.pixel.value = (2 * far * Math.tan((camera.getEffectiveFOV() * Math.PI) / 360)) / Math.max(1, height);
    for (const s of this.shells) s.visible = this.level_.value > 0;
  }

  dispose(): void {
    this.detach();
    for (const m of this.materials) m.dispose();
  }

  private attach(body: GlowBody): void {
    this.body = body.group;
    for (const src of body.meshes) {
      if (!src.geometry.getAttribute('normal')) continue;
      for (const material of this.materials) {
        const shell = shellOf(src, material);
        src.add(shell);
        this.shells.push(shell);
      }
    }
  }

  private detach(): void {
    for (const s of this.shells) { s.removeFromParent(); releaseRenderObjects(s); }   // the geometry is the body's, never freed here
    this.shells = [];
    this.body = null;
    this.level_.value = 0;
  }
}

/** A second draw of `src` in `material`, at `src`'s own place and pose. */
function shellOf(src: Mesh, material: MeshBasicNodeMaterial): Mesh {
  let shell: Mesh;
  if (src instanceof SkinnedMesh) {
    const s = new SkinnedMesh(src.geometry, material);
    s.bindMode = src.bindMode;
    s.bind(src.skeleton, src.bindMatrix);
    shell = s;
  } else shell = new Mesh(src.geometry, material);
  shell.name = GLOW_NAME;
  shell.userData['effectLightPass'] = true;
  shell.renderOrder = RENDER_ORDER;
  shell.frustumCulled = false;                                  // one body's few draws, only while it glows
  shell.visible = false;
  shell.raycast = () => {};
  return shell;
}
