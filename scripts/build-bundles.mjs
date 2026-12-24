import { build } from 'esbuild';
import { chmod, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const cjsInteropBanner = [
  '#!/usr/bin/env node',
  "import { createRequire as __fbeCreateRequire } from 'node:module';",
  'const require = __fbeCreateRequire(import.meta.url);',
].join('\n');

const bridgeInteropBanner = [
  "import { createRequire as __fbeCreateRequire } from 'node:module';",
  'const require = __fbeCreateRequire(import.meta.url);',
].join('\n');

const externalClaudeBridge = {
  name: 'external-claude-bridge',
  setup(build) {
    build.onResolve({ filter: /^\.\.\/claude\/index\.js$/ }, () => ({
      path: './claude-bridge.mjs',
      external: true,
    }));
  },
};

const bundles = [
  {
    entryPoint: resolve(rootDir, 'src/mcp/server.ts'),
    outfile: resolve(rootDir, 'plugin/bin/mcp-server.mjs'),
    executable: true,
    banner: cjsInteropBanner,
    plugins: [externalClaudeBridge],
  },
  {
    entryPoint: resolve(rootDir, 'src/cli/main.ts'),
    outfile: resolve(rootDir, 'plugin/bin/cli.mjs'),
    executable: true,
    banner: cjsInteropBanner,
    plugins: [externalClaudeBridge],
  },
  {
    entryPoint: resolve(rootDir, 'src/claude/index.ts'),
    outfile: resolve(rootDir, 'plugin/bin/claude-bridge.mjs'),
    executable: false,
    banner: bridgeInteropBanner,
  },
  {
    entryPoint: resolve(rootDir, 'src/hooks/check-commit-guard.ts'),
    outfile: resolve(rootDir, 'plugin/hooks/check-commit-guard.mjs'),
    executable: true,
    banner: '#!/usr/bin/env node',
  },
  {
    entryPoint: resolve(rootDir, 'src/hooks/route-context.ts'),
    outfile: resolve(rootDir, 'plugin/hooks/route-context.mjs'),
    executable: true,
    banner: '#!/usr/bin/env node',
  },
];

for (const item of bundles) {
  await mkdir(dirname(item.outfile), { recursive: true });
  await build({
    entryPoints: [item.entryPoint],
    outfile: item.outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    banner: {
      js: item.banner,
    },
    plugins: item.plugins,
    sourcemap: false,
    minify: false,
  });
  if (item.executable) {
    await chmod(item.outfile, 0o755);
  }
}

console.log(`Built ${bundles.length} self-contained bundle(s).`);
