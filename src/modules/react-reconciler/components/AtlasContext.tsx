import React from 'react';
import { Preset } from '../presets/_types';
import { RectReadOnly } from '../../../utility/use-measure';

export const AtlasContext = React.createContext<Preset | null>(null);
AtlasContext.displayName = 'Atlas';

export const BoundsContext = React.createContext<RectReadOnly | null>(null);
BoundsContext.displayName = 'Bounds';

export const OverlayContentContext = React.createContext<((id: string, content?: React.ReactElement) => void) | null>(
  null
);
