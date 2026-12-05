// Lets `node --test` load the app's TypeScript the way Metro does: relative imports without an
// extension ("./portals") resolve to the .ts file. Node itself strips the types (Node 22.18+).
// Used by `npm test`; the app code under test must not import React Native.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      const relative = specifier.startsWith('./') || specifier.startsWith('../');
      if (error?.code !== 'ERR_MODULE_NOT_FOUND' || !relative || /\.[cm]?[jt]sx?$/.test(specifier)) throw error;
      for (const ending of ['.ts', '.tsx', '/index.ts']) {
        try {
          return next(specifier + ending, context);
        } catch {
          // try the next ending
        }
      }
      throw error;
    }
  },
});
