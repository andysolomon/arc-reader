// Loads the app's TypeScript into Node for a bridge: imports resolve from apps/web, the way Vite resolves them.
import { existsSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function loadTypeScript(root) {
  const app = pathToFileURL(join(root, 'apps/web/package.json')).href;
  // Vite's own esbuild: Node strips types but does not compile parameter properties.
  const esbuild = createRequire(createRequire(app).resolve('vite'))('esbuild');
  registerHooks({
    resolve(specifier, context, next) {
      const relative = specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('file:');
      // The bridge's own bare imports come from the app's packages.
      const inCode = context.parentURL && ['/apps/', '/packages/', '/node_modules/'].some((part) => context.parentURL.includes(part));
      const parentURL = !relative && !inCode ? app : context.parentURL;
      if (relative && parentURL && !parentURL.includes('/node_modules/')) {
        const url = new URL(specifier, parentURL);
        const path = fileURLToPath(url);
        for (const ext of ['', '.ts', '.tsx', '/index.ts']) if (existsSync(path + ext) && (ext || /\.[cm]?[jt]sx?$/.test(path))) return { url: pathToFileURL(path + ext).href, shortCircuit: true };
      }
      return next(specifier, { ...context, parentURL });
    },
    load(url, context, next) {
      if (url.startsWith('file:') && /\.tsx?$/.test(new URL(url).pathname) && !url.includes('/node_modules/')) {
        const { code: source } = esbuild.transformSync(readFileSync(fileURLToPath(url), 'utf8'), { loader: url.endsWith('x') ? 'tsx' : 'ts', format: 'esm', target: 'node22' });
        return { format: 'module', source, shortCircuit: true };
      }
      return next(url, context);
    },
  });
}
