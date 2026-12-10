import type { Preset, PresetArgs } from './_types';
import { canvasPreset } from './canvas-preset';

export type PresetFactory = (config: PresetArgs & Record<string, any>) => Preset;

export const presetRegistry: Record<string, PresetFactory> = {
  'canvas-preset': canvasPreset,
};

export function registerPreset(name: string, factory: PresetFactory) {
  presetRegistry[name] = factory;
}

export function getPreset(name: string | PresetFactory): PresetFactory {
  if (typeof name === 'function') {
    return name;
  }
  return presetRegistry[name] || presetRegistry['default-preset'] || canvasPreset;
}
