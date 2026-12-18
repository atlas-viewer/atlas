/// <reference types="vite/client" />

declare module 'prettier' {
  const prettier: { format(source: string, options: Record<string, unknown>): string };
  export default prettier;
}

declare module 'virtual:atlas-listings' {
  export const runners: Record<string,()=>Promise<{default:string}>>;
  export const listings: typeof import('./listings').listings;
}
