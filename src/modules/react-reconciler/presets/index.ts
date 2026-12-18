import { canvasPreset, type CanvasPresetName, type CanvasPresetOptions } from './canvas-preset';
import { defaultPreset, type DefaultPresetName, type DefaultPresetOptions } from './default-preset';
import { presetRegistry, registerPreset } from './registry';
import { staticPreset, type StaticPresetName, type StaticPresetOptions } from './static-preset';
import type { Preset } from './_types';

let registered = false;
export function registerDefaultPresets() {
  if (registered) return;
  registered = true;
  registerPreset('default-preset', defaultPreset);
  registerPreset('static-preset', staticPreset);
  registerPreset('canvas-preset', canvasPreset);
}
registerDefaultPresets();

export const presets = presetRegistry as { [key in PresetNames]: (options: any) => Preset };

export type PresetNames = DefaultPresetName | StaticPresetName | CanvasPresetName;

export type Presets =
  | readonly [DefaultPresetName, DefaultPresetOptions]
  | readonly [StaticPresetName, StaticPresetOptions]
  | readonly [CanvasPresetName, CanvasPresetOptions];
