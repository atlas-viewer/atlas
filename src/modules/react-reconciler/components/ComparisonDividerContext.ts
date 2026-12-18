import { createContext } from 'react';
import type { ComparisonDividerProps } from './ComparisonDivider';

export const DividerContext = createContext<((id: string, props?: ComparisonDividerProps) => void) | null>(null);
