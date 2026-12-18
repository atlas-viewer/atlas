import React, { useEffect, useRef } from 'react';
import type { AtlasCamera } from '../../src/atlas';
import { Icon, type SymbolName } from './icons';

export function Tool({ name, label, onClick }: { name: SymbolName; label: string; onClick: () => void }) {
  return (
    <button aria-label={label} title={label} onClick={onClick}>
      <Icon name={name} />
    </button>
  );
}

type ZoomProps = {
  camera?: AtlasCamera;
  compact?: boolean;
  showScale?: boolean;
  onReset?: () => void;
};

export function ZoomControls({ camera, compact = false, showScale = !compact, onReset }: ZoomProps) {
  const zoom = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    if (!camera || !showScale) return;
    function update({ zoomPercent }: ReturnType<AtlasCamera['read']>) {
      if (zoom.current) zoom.current.value = Math.round(zoomPercent) + '%';
    }
    update(camera.read());
    return camera.subscribe(update);
  }, [camera, showScale]);
  const step = compact ? 1.7 : 1.4;
  const magnify = (factor: number) => camera?.zoomBy(factor, { duration: compact ? 400 : 320 });
  function home() {
    onReset?.();
    camera?.home({ duration: compact ? 400 : 600 });
  }
  return (
    <div className={compact ? 'lens' : 'tools'}>
      <Tool name="minus" label="Zoom out" onClick={() => magnify(1 / step)} />
      {showScale && (
        <output ref={zoom} title="Image scale in CSS pixels">
          —
        </output>
      )}
      <Tool name="plus" label="Zoom in" onClick={() => magnify(step)} />
      {compact ? (
        <Tool name="fit" label="Reset zoom" onClick={home} />
      ) : (
        <button className="reset" title="Reset zoom (0)" onClick={home}>
          <Icon name="fit" />
          Reset zoom
        </button>
      )}
    </div>
  );
}

type DialProps = {
  label: string;
  icon?: SymbolName;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
  unit?: '°' | '%';
};
export function Dial({ label, icon, min, max, value, onChange, unit = '°' }: DialProps) {
  return (
    <label className="dial">
      {icon ? <Icon name={icon} /> : label}
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
      />
      <output>
        {value}
        {unit}
      </output>
    </label>
  );
}
