import type { Projection, SpacialSize } from './types';

export type ImageLayoutOptions = {
  direction?: 'horizontal' | 'vertical';
  gap?: number;
  align?: 'start' | 'center' | 'end';
  /** Use a grid with this many columns. Vertical grids fill down first. */
  columns?: number;
  x?: number;
  y?: number;
};

export function layoutImages(
  items: readonly SpacialSize[],
  { direction = 'horizontal', columns, align = 'start', gap = 0, x = 0, y = 0 }: ImageLayoutOptions = {}
) {
  if (columns !== undefined && (!Number.isInteger(columns) || columns < 1))
    throw new RangeError('Expected positive integer columns');
  if (!Number.isFinite(gap)) throw new RangeError('Expected a finite gap');
  const vertical = direction === 'vertical';
  const cols = columns ?? (vertical ? 1 : items.length);
  const rows = Math.ceil(items.length / cols);
  const widths: number[] = [],
    heights: number[] = [];
  const cells = items.map(({ width, height }, i) => {
    const col = vertical ? Math.floor(i / rows) : i % cols;
    const row = vertical ? i % rows : Math.floor(i / cols);
    widths[col] = Math.max(widths[col] ?? 0, width);
    heights[row] = Math.max(heights[row] ?? 0, height);
    return { row, col, width, height };
  });
  function offsets(sizes: number[], start: number) {
    return sizes.map((size) => {
      const offset = start;
      start += size + gap;
      return offset;
    });
  }
  const left = offsets(widths, x),
    top = offsets(heights, y);
  const fraction = align === 'start' ? 0 : align === 'end' ? 1 : 0.5;
  return cells.map(({ row, col, width, height }) => ({
    x: left[col] + (widths[col] - width) * fraction,
    y: top[row] + (heights[row] - height) * fraction,
  }));
}

export type ImageFitOptions = {
  width?: number;
  height?: number;
  /** Full uncropped image dimensions, in source pixels. */
  sourceWidth?: number;
  sourceHeight?: number;
  crop?: Projection;
  fit?: 'cover' | 'contain' | 'fill';
  /** Named anchor or fractions of the available space, from 0 to 1. */
  position?:
    | 'center'
    | 'top'
    | 'bottom'
    | 'left'
    | 'right'
    | 'top-left'
    | 'top-right'
    | 'bottom-left'
    | 'bottom-right'
    | { x: number; y: number };
};

export function needsImageSize(props: ImageFitOptions) {
  if (props.sourceWidth !== undefined && props.sourceHeight !== undefined) return false;
  return (
    props.width === undefined ||
    props.height === undefined ||
    !!props.crop ||
    props.fit === 'cover' ||
    props.fit === 'contain'
  );
}

/** Resolve the frame, painted rectangle and source pixels without renderer-specific clipping. */
export function fitImage(props: ImageFitOptions, intrinsic?: SpacialSize) {
  const { fit = 'fill', position = 'center', crop } = props;
  const display = {
    width: intrinsic?.width ?? props.sourceWidth ?? props.width!,
    height: intrinsic?.height ?? props.sourceHeight ?? props.height!,
  };
  const source = crop ? { ...crop } : { x: 0, y: 0, ...display };
  const width =
    props.width ?? (props.height === undefined ? source.width : (props.height * source.width) / source.height);
  const height = props.height ?? (width * source.height) / source.width;
  if (
    ![width, height, display.width, display.height, source.width, source.height].every(
      (n) => Number.isFinite(n) && n > 0
    )
  )
    throw new RangeError('Image width and height must be positive finite numbers');
  if (
    ![source.x, source.y].every((n) => Number.isFinite(n) && n >= 0) ||
    source.x + source.width > display.width ||
    source.y + source.height > display.height
  )
    throw new RangeError('Crop must lie within the source image');
  const anchor =
    typeof position === 'object'
      ? position
      : {
          x: position.includes('left') ? 0 : position.includes('right') ? 1 : 0.5,
          y: position.includes('top') ? 0 : position.includes('bottom') ? 1 : 0.5,
        };
  if (![anchor.x, anchor.y].every((n) => n >= 0 && n <= 1))
    throw new RangeError('Image position must be between 0 and 1');
  const target = { x: 0, y: 0, width, height };
  if (fit === 'cover') {
    const ratio = Math.max(width / source.width, height / source.height);
    source.x += (source.width - width / ratio) * anchor.x;
    source.y += (source.height - height / ratio) * anchor.y;
    source.width = width / ratio;
    source.height = height / ratio;
  } else if (fit === 'contain') {
    const ratio = Math.min(width / source.width, height / source.height);
    target.width = source.width * ratio;
    target.height = source.height * ratio;
    target.x = (width - target.width) * anchor.x;
    target.y = (height - target.height) * anchor.y;
  }
  return { width, height, target, display, source: crop || fit === 'cover' ? source : undefined };
}
