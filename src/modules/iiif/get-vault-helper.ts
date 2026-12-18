import { type AtlasImageServiceLoader, getImageServiceLoader } from './image-service-loader';
import { createThumbnailHelper } from '@iiif/helpers/thumbnail';
import type { Vault } from '@iiif/helpers/vault';

function getGlobal(): any {
  return globalThis;
}

function getGlobalVault() {
  const g = getGlobal();

  // Found a vault.
  if (typeof g['IIIF_VAULT'] !== 'undefined') {
    return g['IIIF_VAULT'];
  }

  if (typeof g.IIIFVault === 'undefined') {
    throw new Error('Vault not found');
  }

  g['IIIF_VAULT'] = new g.IIIFVault.Vault();

  return g['IIIF_VAULT'];
}

const moduleState: {
  vault: Vault;
  loader: AtlasImageServiceLoader;
  helper: any;
} = {} as any;

export function getVaultHelper() {
  if (!moduleState.helper) {
    moduleState.vault = getGlobalVault();
    moduleState.loader = getImageServiceLoader();
    moduleState.helper = createThumbnailHelper(moduleState.vault as any, { imageServiceLoader: moduleState.loader });
  }
  return moduleState;
}
