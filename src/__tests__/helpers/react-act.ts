import React from 'react';
import { act as legacyAct } from 'react-dom/test-utils';
import { afterAll, beforeAll } from 'vitest';

// React 19 exposes act directly; React 17/18 use the test-utils implementation.
export const act = (React as typeof React & { act?: typeof legacyAct }).act || legacyAct;

export function setupActEnvironment() {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  let previous: boolean | undefined;
  beforeAll(() => {
    previous = environment.IS_REACT_ACT_ENVIRONMENT;
    environment.IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterAll(() => {
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  });
}

export function renderInAct<T extends unknown[]>(render: (...args: T) => void, ...args: T) {
  act(() => render(...args));
}

export async function flushRender() {
  await act(async () => {});
}
