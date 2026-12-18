import { DnaFactory, type Strand } from '../utility/precise-dna';
import { Box, type BoxStyle } from '../objects/box';
import { SingleImage } from '../spacial-content/single-image';
import { TiledImage } from '../spacial-content/tiled-image';
import { isWarpedImage, WarpedImage } from '../spacial-content/warped-image';
import type { SpacialContent } from '../spacial-content/spacial-content';
import type { Projection } from '../types';
import {
  bounds,
  contains,
  corners,
  fromDna,
  identity,
  intersects,
  inverse,
  localTransform,
  mapPoint,
  multiply,
  rectFromStrand,
  type Matrix,
} from '../core/container-geometry';
import { WorldObject } from './world-object';
import type { Paint, Paintable, PaintSelectionOptions } from './paint';
import type { CompositionContext as PaintContext } from '../modules/comparison/geometry';

const origins = {
  center: [0.5, 0.5],
  'top-left': [0, 0],
  'top-right': [1, 0],
  'bottom-left': [0, 1],
  'bottom-right': [1, 1],
} as const;

export type ContainerProps = {
  id?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  scale?: number;
  /** Clockwise degrees, around transformOrigin (local origin by default). */
  rotation?: number;
  transformOrigin?: { x: number; y: number } | keyof typeof origins;
  /** Clip in local coordinates; does not reposition or resize children. */
  crop?: Projection;
  /** Clip children to the authored width and height. Default: false. */
  clip?: boolean;
  visible?: boolean;
  /** Opacity multiplies through descendants; other box styles paint the container itself. */
  style?: BoxStyle;
};

/** Supported container children, including WarpedImage through TiledImage. */
export type ContainerChild = Box | SingleImage | TiledImage | AtlasContainer;
type Child = ContainerChild;
type Clip = { rect: Projection; transform: Matrix };

function hasVisibleTile(points: Strand) {
  for (let i = 0; i < points.length; i += 5) if (points[i]) return true;
  return false;
}

function childBounds(child: Child): Projection | undefined {
  if (child instanceof WarpedImage) return child.getWarpBounds();
  if (child instanceof TiledImage) {
    // Ordinary tile points describe a grid or viewport window. Use the full image extent.
    const width = child.display.width * child.display.scale;
    const height = child.display.height * child.display.scale;
    const crop = child.cropData;
    if (!crop) return { x: 0, y: 0, width, height };
    const x = Math.max(0, -crop.x);
    const y = Math.max(0, -crop.y);
    const right = Math.min(crop.width, width - crop.x);
    const bottom = Math.min(crop.height, height - crop.y);
    return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
  }
  return child.points[0] ? rectFromStrand(child.points) : undefined;
}

/** A composable scene node. Children always use local coordinates. */
export class AtlasContainer extends WorldObject {
  readonly isContainer = true;
  private containerProps: ContainerProps = {};
  private background = new Box();
  private paintsBackground = false;
  private localBounds: Projection = { x: 0, y: 0, width: 0, height: 0 };
  private parentContainer?: AtlasContainer;
  private batchDepth = 0;
  private boundsDirty = true;

  constructor(props: ContainerProps = {}) {
    super();
    this.applyProps(props);
  }

  static createWithProps(props: ContainerProps) {
    return new AtlasContainer(props);
  }
  get x() {
    return this.containerProps.x ?? 0;
  }
  get y() {
    return this.containerProps.y ?? 0;
  }
  get width() {
    this.refreshBounds();
    return this.containerProps.width ?? this.localBounds.width;
  }
  get height() {
    this.refreshBounds();
    return this.containerProps.height ?? this.localBounds.height;
  }
  get visible() {
    return this.containerProps.visible !== false && this.points[0] !== 0;
  }
  // The world-space AABB already includes our rotation.
  selectionRotation() {
    return 0;
  }
  get localMatrix(): Matrix {
    let origin = this.containerProps.transformOrigin ?? { x: 0, y: 0 };
    if (typeof origin === 'string') {
      this.refreshBounds();
      const [fx, fy] = origins[origin];
      origin = {
        x: (this.containerProps.width === undefined ? this.localBounds.x : 0) + this.width * fx,
        y: (this.containerProps.height === undefined ? this.localBounds.y : 0) + this.height * fy,
      };
    }
    return localTransform(this.x, this.y, this.scale, this.rotation, origin);
  }

  applyProps(props: ContainerProps) {
    for (const key of ['x', 'y', 'width', 'height', 'scale', 'rotation'] as const) {
      const value = props[key];
      if (
        value !== undefined &&
        (!Number.isFinite(value) ||
          ((key === 'width' || key === 'height') && value < 0) ||
          (key === 'scale' && value <= 0))
      ) {
        throw new Error(`Invalid container ${key}: ${value}`);
      }
    }
    if (
      props.crop &&
      (!Object.values(props.crop).every(Number.isFinite) || props.crop.width < 0 || props.crop.height < 0)
    )
      throw new Error('Invalid container crop');
    const origin = props.transformOrigin;
    if (typeof origin === 'string' ? !Object.hasOwn(origins, origin) : origin && !(Number.isFinite(origin.x) && Number.isFinite(origin.y)))
      throw new Error('Invalid container transformOrigin');
    if (
      props.style?.opacity !== undefined &&
      (!Number.isFinite(props.style.opacity) || props.style.opacity < 0 || props.style.opacity > 1)
    )
      throw new Error('Invalid container opacity');
    this.containerProps = {
      ...props,
      crop: props.crop ? { ...props.crop } : undefined,
      transformOrigin: typeof origin === 'object' ? { ...origin } : origin,
      style: props.style ? { ...props.style } : undefined,
    };
    this.id = props.id ?? this.id;
    this.scale = props.scale ?? 1;
    this.paintsBackground = !!props.style && Object.keys(props.style).some((key) => key !== 'opacity');
    this.rotation = props.rotation ?? 0;
    this.invalidateGeometry();
  }

  /** Patch authored properties from imperative code. applyProps remains a full React-style replacement. */
  update(props: Partial<ContainerProps>) {
    this.applyProps({ ...this.containerProps, ...props });
  }

  translate(x: number, y: number) {
    this.update({ x: this.x + x, y: this.y + y });
  }
  atScale(factor: number) {
    this.update({ scale: this.scale * factor });
  }
  transform(op: Strand) {
    const matrix = multiply(fromDna(op), this.localMatrix);
    const scale = Math.hypot(matrix[0], matrix[1]);
    if (Math.abs(matrix[0] - matrix[3]) > 1e-6 || Math.abs(matrix[1] + matrix[2]) > 1e-6)
      throw new Error('Containers support translation, rotation and positive uniform scale');
    this.update({
      x: matrix[4],
      y: matrix[5],
      scale,
      rotation: (Math.atan2(matrix[1], matrix[0]) * 180) / Math.PI,
      transformOrigin: { x: 0, y: 0 },
    });
  }

  /** Refresh this container and its ancestors after a child changes its geometry. */
  invalidateGeometry() {
    this.boundsDirty = true;
    if (this.batchDepth) return;

    this.__revision++;
    this.invalidateLayerSelection();
    this.refreshBounds();
    const owner = this.__owner.value;
    if (owner instanceof AtlasContainer) owner.invalidateGeometry();
    if (this.__world) {
      this.__world.needsRecalculate = true;
      this.__world.triggerRepaint();
    }
  }

  private assertSupportedChild(child: unknown): asserts child is Child {
    if (
      (isWarpedImage(child) && !(child instanceof WarpedImage)) ||
      !(
        child instanceof AtlasContainer ||
        child instanceof Box ||
        child instanceof SingleImage ||
        child instanceof TiledImage
      )
    ) {
      throw new TypeError(
        'AtlasContainer supports only Box, SingleImage, TiledImage (including WarpedImage), and AtlasContainer children; legacy WorldObjects and other warped images are unsupported'
      );
    }
  }

  appendChild(child: Paintable | WorldObject) {
    this.assertSupportedChild(child);
    if (child === this || (child instanceof AtlasContainer && child.hasDescendant(this)))
      throw new Error('A container cannot contain itself or an ancestor');
    if (child instanceof AtlasContainer && child.parentContainer && child.parentContainer !== this)
      child.parentContainer.removeChild(child);
    if (child instanceof WorldObject) child.__world?.detachWorldObject(child);
    const oldOwner = child.__owner.value;
    if (oldOwner && oldOwner !== this) {
      if (oldOwner instanceof AtlasContainer) oldOwner.removeChild(child);
      else {
        const oldIndex = oldOwner.layers.indexOf(child as Paintable);
        if (oldIndex !== -1) oldOwner.layers.splice(oldIndex, 1);
        oldOwner.invalidateLayerSelection();
        child.__owner.value = undefined;
      }
    }
    const children = this.layers as unknown as Child[];
    const index = oldOwner === this ? children.indexOf(child) : -1;
    if (index !== -1) children.splice(index, 1);
    children.push(child);
    child.__owner.value = this;
    if (child instanceof AtlasContainer) child.parentContainer = this;
    this.invalidateGeometry();
  }
  addLayers(children: Paintable[]) {
    this.batch(() => {
      for (const child of children) this.appendChild(child);
    });
  }
  private hasDescendant(candidate: AtlasContainer): boolean {
    return (this.layers as unknown as Child[]).some(
      (child) => child === candidate || (child instanceof AtlasContainer && child.hasDescendant(candidate))
    );
  }
  removeChild(child: Paintable | WorldObject) {
    const children = this.layers as unknown as Child[];
    const index = children.indexOf(child as Child);
    if (index === -1) return;
    children.splice(index, 1);
    if (child.__owner.value === this) child.__owner.value = undefined;
    if (child instanceof AtlasContainer) child.parentContainer = undefined;
    this.invalidateGeometry();
  }
  insertBefore(child: Paintable | WorldObject, before: Paintable | WorldObject) {
    this.assertSupportedChild(child);
    this.assertSupportedChild(before);
    if (child === before) return;
    if (!(this.layers as unknown as Child[]).includes(before))
      throw new Error('Container insertion target is not a child');
    this.appendChild(child);
    const children = this.layers as unknown as Child[];
    children.pop();
    children.splice(children.indexOf(before), 0, child);
    this.invalidateGeometry();
  }
  hideInstance() {
    this.update({ visible: false });
  }

  /** Coalesce geometry work when adding or updating many children. */
  batch(update: () => void) {
    this.batchDepth++;
    try {
      update();
    } finally {
      this.batchDepth--;
      if (!this.batchDepth) {
        this.invalidateGeometry();
      }
    }
  }

  refreshBounds() {
    if (!this.boundsDirty) return;
    this.boundsDirty = false;
    const p = this.containerProps;
    let left = 0,
      top = 0,
      right = p.width ?? 0,
      bottom = p.height ?? 0;
    for (const child of this.layers as unknown as Child[]) {
      if (child instanceof AtlasContainer) child.refreshBounds();
      const rect = childBounds(child);
      if (!rect) continue;
      left = Math.min(left, rect.x);
      top = Math.min(top, rect.y);
      right = Math.max(right, rect.x + rect.width);
      bottom = Math.max(bottom, rect.y + rect.height);
    }
    this.localBounds = { x: left, y: top, width: right - left, height: bottom - top };
    const clip = this.clipRect();
    const effective = clip ?? this.localBounds;
    const projected = bounds(corners(effective, this.localMatrix));
    this.points.set([
      p.visible === false ? 0 : 1,
      projected.x,
      projected.y,
      projected.x + projected.width,
      projected.y + projected.height,
    ]);
    this.worldPoints.set(this.points);
    const style = p.style ? { ...p.style, opacity: 1 } : {};
    this.background.__owner.value = undefined;
    this.background.applyProps({ target: { x: 0, y: 0, width: this.width, height: this.height }, style });
    this.background.__owner.value = this;
    this.boundsDirty = false;
  }
  frameBounds(): Projection {
    this.refreshBounds();
    return {...(this.clipRect() ?? this.localBounds)};
  }

  clipRect(): Projection | undefined {
    return (
      this.containerProps.crop ??
      (this.containerProps.clip ? { x: 0, y: 0, width: this.width, height: this.height } : undefined)
    );
  }

  getAllPointsAt(target: Strand, aggregate?: Strand, scaleFactor = 1, options?: PaintSelectionOptions): Paint[] {
    this.refreshBounds();
    const result: Paint[] = [];
    const camera = fromDna(aggregate);
    // Siblings share the same inherited clip chain for this traversal.
    const projected = new Map<Clip[], PaintContext['clips']>();
    this.visit(target, identity, [], 1, (child, localTarget, matrix, clips, opacity) => {
      if (child instanceof Box) {
        if (options?.includeAnnotations === false) return;
        // Opacity is inherited. Keep the frame for hit testing without emitting a transparent paint.
        const owner = child.__owner.value;
        if (owner instanceof AtlasContainer && child === owner.background && !owner.paintsBackground) return;
      }
      const localScale = scaleFactor * Math.hypot(matrix[0], matrix[1]);
      const paints = child.getAllPointsAt(localTarget, undefined, localScale);
      if (!paints.length) return;
      let polygons = projected.get(clips);
      if (!polygons) {
        polygons = clips.map((clip) => corners(clip.rect, multiply(camera, clip.transform)));
        projected.set(clips, polygons);
      }
      for (const paint of paints) {
        if (child instanceof WarpedImage && !hasVisibleTile(paint[1])) continue;
        const context: PaintContext = {
          transform: multiply(camera, multiply(matrix, fromDna(paint[2]))),
          clips: polygons,
          opacity,
        };
        result.push([paint[0], paint[1], undefined, { ...paint[3], composition: context }]);
      }
    });
    return result;
  }

  private visit(
    target: Strand,
    parent: Matrix,
    clips: Clip[],
    opacity: number,
    cb: (child: SpacialContent, target: Strand, matrix: Matrix, clips: Clip[], opacity: number) => void
  ) {
    if (!this.visible) return;
    const matrix = multiply(parent, this.localMatrix);
    const localTarget = bounds(corners(rectFromStrand(target), inverse(matrix)));
    const clip = this.clipRect();
    if (clip) {
      if (!intersects(clip, localTarget)) return;
      const right = Math.min(localTarget.x + localTarget.width, clip.x + clip.width);
      const bottom = Math.min(localTarget.y + localTarget.height, clip.y + clip.height);
      localTarget.x = Math.max(localTarget.x, clip.x);
      localTarget.y = Math.max(localTarget.y, clip.y);
      localTarget.width = right - localTarget.x;
      localTarget.height = bottom - localTarget.y;
    }
    const ownClips = clip ? [...clips, { rect: clip, transform: matrix }] : clips;
    const alpha = opacity * (this.containerProps.style?.opacity ?? 1);
    if (!alpha) return;
    const localStrand = DnaFactory.projection(localTarget);
    if (this.containerProps.style && intersects({ x: 0, y: 0, width: this.width, height: this.height }, localTarget))
      cb(this.background, localStrand, matrix, ownClips, alpha);
    for (const child of this.layers as unknown as Child[]) {
      const rect = childBounds(child);
      if (!rect || !intersects(rect, localTarget)) continue;
      if (child instanceof AtlasContainer) {
        child.visit(target, matrix, ownClips, alpha, cb);
      } else {
        cb(child, localStrand, matrix, ownClips, alpha);
      }
    }
  }

  containsPoint(x: number, y: number): boolean {
    if (!this.visible || this.containerProps.style?.opacity === 0) return false;
    this.refreshBounds();
    const local = mapPoint(inverse(this.localMatrix), x, y);
    return contains(this.clipRect() ?? this.localBounds, local[0], local[1]);
  }

  getObjectsAt(target: Strand, all = false): Paintable[] {
    this.refreshBounds();
    const hits: Paintable[] = [];
    const x = target[1],
      y = target[2];
    this.visit(target, identity, [], 1, (child, _localTarget, matrix, clips) => {
      if (child === this.background) return;
      const owner = child.__owner.value;
      const hit =
        owner instanceof AtlasContainer && child === owner.background ? (owner as unknown as Paintable) : child;
      if (
        clips.some((clip) => {
          const p = mapPoint(inverse(clip.transform), x, y);
          return !contains(clip.rect, p[0], p[1]);
        })
      )
        return;
      const point = mapPoint(inverse(matrix), x, y);
      if (child instanceof WarpedImage) {
        if (!child.containsWarpPoint(point[0], point[1])) return;
      } else {
        const rect = childBounds(child as Child);
        if (!rect || !contains(rect, point[0], point[1])) return;
      }

      if (all) {
        const ancestors: Paintable[] = [];
        let owner = hit.__owner.value;
        while (owner && owner !== this) {
          ancestors.unshift(owner as unknown as Paintable);
          owner = owner.__owner.value;
        }
        for (const ancestor of ancestors) if (!hits.includes(ancestor)) hits.push(ancestor);
      }
      if (!hits.includes(hit)) hits.push(hit);
    });
    return hits;
  }
  getScheduledUpdates(target: Strand, scaleFactor: number) {
    this.refreshBounds();
    const updates: Array<() => void | Promise<void>> = [];
    this.visit(target, identity, [], 1, (child, localTarget, matrix) =>
      updates.push(...child.getScheduledUpdates(localTarget, scaleFactor * Math.hypot(matrix[0], matrix[1])))
    );
    return updates;
  }
}
