import { build } from 'esbuild';
import { chmod, mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const shebang = '#!/usr/bin/env node';
const cjsInterop = [
  "import { createRequire as __fbeCreateRequire } from 'node:module';",
  'const require = __fbeCreateRequire(import.meta.url);',
].join('\n');
const executableInterop = `${shebang}\n${cjsInterop}`;

const claudeBridge = 'claude-bridge.mjs';
const claudeEntry = resolve(rootDir, 'src/claude/index.ts');

const externalClaudeBridge = {
  name: 'external-claude-bridge',
  setup(build) {
    build.onResolve({ filter: /^\.\.\/claude\/index\.js$/ }, () => ({
      path: `./${claudeBridge}`,
      external: true,
    }));
  },
};

const bundles = [
  {
    entryPoint: resolve(rootDir, 'src/mcp/server.ts'),
    outfile: resolve(rootDir, 'plugin/bin/mcp-server.mjs'),
    executable: true,
    banner: executableInterop,
    plugins: [externalClaudeBridge],
  },
  {
    entryPoint: resolve(rootDir, 'src/cli/main.ts'),
    outfile: resolve(rootDir, 'plugin/bin/cli.mjs'),
    executable: true,
    banner: executableInterop,
    plugins: [externalClaudeBridge],
  },
  {
    entryPoint: claudeEntry,
    outfile: resolve(rootDir, 'plugin/bin', claudeBridge),
    executable: false,
    banner: cjsInterop,
  },
  {
    // The SDK is a dependency of src/claude only, so the tsc output cannot resolve it from dist.
    entryPoint: claudeEntry,
    outfile: resolve(rootDir, 'dist/claude/index.js'),
    executable: false,
    banner: cjsInterop,
  },
  {
    entryPoint: resolve(rootDir, 'src/hooks/check-commit-guard.ts'),
    outfile: resolve(rootDir, 'plugin/hooks/check-commit-guard.mjs'),
    executable: true,
    banner: shebang,
  },
  {
    entryPoint: resolve(rootDir, 'src/hooks/route-context.ts'),
    outfile: resolve(rootDir, 'plugin/hooks/route-context.mjs'),
    executable: true,
    banner: shebang,
  },
];

for (const item of bundles) {
  await mkdir(dirname(item.outfile), { recursive: true });
  // tsc may have left a source map that no longer matches.
  await rm(`${item.outfile}.map`, { force: true });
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

console.log(`Built ${bundles.length} bundles.`);
