import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { createPolygonEditor } from '../../src/polygon-editor';

import { shapes } from './fuji';
import { Icon } from './icons';

export type Editor = ReturnType<typeof createPolygonEditor>;
type Shape = (typeof shapes)[number][0];

export function PolygonTools({ editor }: { editor: Editor }) {
  const { helper, refresh } = editor;
  const { tool, canUndo, canRedo, open, count, selected } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const [menu, setMenu] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu) return;
    function outside(e: PointerEvent) {
      if (!bar.current?.contains(e.target as Node)) setMenu(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenu(false);
        toggle.current?.focus();
      }
    }
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [menu]);
  function run(action: () => void) {
    setMenu(false);
    action();
    refresh();
  }
  function start(kind: Shape) {
    setMenu(false);
    editor.startShape(kind, 'draft');
  }
  const finish = open && ((tool === 'line' && count >= 2) || ((tool === 'pen' || tool === 'pencil') && count >= 3));
  const instruction =
    tool === 'hand'
      ? 'Drag to pan'
      : tool === 'pen' && open
      ? 'Place points · Click the first to close'
      : tool === 'pencil'
      ? 'Drag to draw freehand'
      : tool === 'lineBox'
      ? 'Place two corners, then set the width'
      : tool === 'line'
      ? 'Place two endpoints'
      : tool === 'stamp' || tool === 'box'
      ? 'Drag to size the shape'
      : '';
  return (
    <div className="polygon-tools" ref={bar}>
      <div className="polygon-bar" role="group" aria-label="Polygon tools">
        {(['pointer', 'hand'] as const).map((mode) => (
          <button
            key={mode}
            aria-label={mode === 'hand' ? 'Pan' : 'Select'}
            title={mode === 'hand' ? 'Pan' : 'Select'}
            aria-pressed={tool === mode}
            onClick={() => run(() => helper.tools.setTool(mode, true))}
          >
            <Icon name={mode} />
          </button>
        ))}
        <i />
        <button ref={toggle} aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <Icon name="plus" size={16} />
          New shape
        </button>
        {finish && (
          <button
            className="finish"
            onClick={() => {
              setMenu(false);
              editor.finishShape();
            }}
          >
            Finish
          </button>
        )}
        <i />
        {selected > 0 && tool === 'pointer' && (
          <button
            aria-label="Delete selection"
            title="Delete selection"
            onClick={() =>
              run(() => {
                helper.key.down('Delete');
                helper.key.up('Delete');
              })
            }
          >
            <Icon name="trash" />
          </button>
        )}
        <button aria-label="Undo" title="Undo" disabled={!canUndo} onClick={() => run(helper.history.undo)}>
          <Icon name="undo" />
        </button>
        <button aria-label="Redo" title="Redo" disabled={!canRedo} onClick={() => run(helper.history.redo)}>
          <Icon name="redo" />
        </button>
        <button
          aria-label="Restore Mount Fuji"
          title="Restore Mount Fuji"
          onClick={() => {
            setMenu(false);
            editor.resetShape();
          }}
        >
          <Icon name="restore" />
        </button>
      </div>
      {menu ? (
        <div className="polygon-menu" role="group" aria-label="Start from scratch">
          <strong>Start from scratch</strong>
          {shapes.map(([kind, icon, label]) => (
            <button key={kind} onClick={() => start(kind)}>
              <Icon name={icon} size={17} />
              {label}
            </button>
          ))}
        </div>
      ) : (
        instruction && <span className="polygon-tip">{instruction}</span>
      )}
    </div>
  );
}
