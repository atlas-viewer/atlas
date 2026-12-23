import React, { ReactNode } from 'react';
import type { Projection } from '../../../types';
import { type ResizeConstraint, useResizeWorldItem } from '../hooks/use-resize-world-item';
import { HTMLPortal } from './HTMLPortal';

type ResizeWorldItemProps = JSX.IntrinsicElements['worldObject'] & {
  handleSize?: number;
  resizable?: boolean;
  rotation?: number;
  onSave: (pos: Projection) => void;
  children?: ReactNode;
  maintainAspectRatio?: boolean;
  aspectRatio?: number;
  disableCardinalControls?: boolean;
  constrain?: ResizeConstraint;
  highlight?: Pick<JSX.IntrinsicElements['box'], 'style' | 'interactive'> & {
    onClick: (e: Pick<MouseEvent, 'preventDefault' | 'stopPropagation'>) => void;
    onContextMenu: (e: Pick<MouseEvent, 'preventDefault'>) => void;
  };
};

const handles = [
  ['north-west', 0, 0, 'nwse-resize'],
  ['north-east', 100, 0, 'nesw-resize'],
  ['south-east', 100, 100, 'nwse-resize'],
  ['south-west', 0, 100, 'nesw-resize'],
  ['north', 50, 0, 'ns-resize'],
  ['south', 50, 100, 'ns-resize'],
  ['east', 100, 50, 'ew-resize'],
  ['west', 0, 50, 'ew-resize'],
] as const;

export function ResizeWorldItem({
  handleSize: _handleSize,
  resizable,
  onSave,
  children,
  maintainAspectRatio,
  aspectRatio,
  disableCardinalControls,
  constrain,
  highlight,
  ...props
}: ResizeWorldItemProps) {
  const handleSize = typeof _handleSize === 'undefined' ? (maintainAspectRatio ? 10 : 8) : _handleSize;
  const { portalRef, mode, getHandleProps, isEditing } = useResizeWorldItem(
    {
      x: props.x || 0,
      y: props.y || 0,
      width: props.width,
      height: props.height,
      maintainAspectRatio,
      aspectRatio,
      constrain,
    },
    onSave
  );
  const editing = mode === 'sketch' && resizable;
  const pointerEvents = isEditing ? 'none' : 'auto';
  const target = { x: 0, y: 0, height: props.height, width: props.width };
  const style = highlight?.style;
  const customOutline =
    style?.border || style?.outline || style?.boxShadow || style?.borderWidth || style?.outlineWidth;
  return (
    <world-object {...props}>
      {children}
      {highlight && !editing && <box {...highlight} target={target} />}
      {editing && (
        <HTMLPortal ref={portalRef} {...highlight} target={target} relative interactive={false}>
          <div
            {...getHandleProps('translate')}
            onClick={highlight?.onClick}
            onContextMenu={highlight?.onContextMenu}
            style={{
              position: 'absolute',
              inset: 0,
              touchAction: 'none',
              cursor: 'move',
              pointerEvents,
              boxShadow: customOutline ? undefined : 'inset 0 0 0 1.5px #fff, 0 0 0 1px #17292370',
              background: highlight ? undefined : 'rgba(255,255,255,.06)',
            }}
          />
          {handles.map(([direction, x, y, cursor]) => {
            const edge = x === 50 || y === 50;
            if (edge && (maintainAspectRatio || disableCardinalControls)) return null;
            return (
              <div
                key={direction}
                title={direction}
                {...getHandleProps(direction)}
                style={{
                  position: 'absolute',
                  display: 'grid',
                  placeItems: 'center',
                  left: x + '%',
                  top: y + '%',
                  transform: 'translate(-50%, -50%)',
                  width: Math.max(18, handleSize),
                  height: Math.max(18, handleSize),
                  touchAction: 'none',
                  cursor,
                  pointerEvents,
                  zIndex: edge ? 1 : 2,
                }}
              >
                <div
                  style={{
                    width: x === 50 ? handleSize * 1.5 : handleSize,
                    height: y === 50 ? handleSize * 1.5 : handleSize,
                    background: '#fff',
                    boxShadow: '0 0 0 1px #17292380,0 1px 3px #17292345',
                    borderRadius: maintainAspectRatio || disableCardinalControls ? '50%' : 2,
                  }}
                />
              </div>
            );
          })}
        </HTMLPortal>
      )}
    </world-object>
  );
}
