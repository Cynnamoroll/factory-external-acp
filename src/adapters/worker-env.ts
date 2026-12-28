const inherited = [
  'HOME', 'PATH', 'USER', 'SHELL', 'LANG',
  'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS',
  'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'TMPDIR',
  'CARGO_HOME', 'RUSTUP_HOME', 'GOPATH', 'VIRTUAL_ENV',
  'PNPM_HOME', 'PKG_CONFIG_PATH',
];

// Use the user's launcher and guarded PATH without inheriting API-key overrides.
export function vettedEnv(provider: string, cwd: string, extraEnv?: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { PWD: cwd };
  for (const key of provider === 'claude' ? [...inherited, 'CLAUDE_CONFIG_DIR'] : inherited) {
    env[key] = extraEnv && Object.hasOwn(extraEnv, key) ? extraEnv[key] : process.env[key];
  }
  return env;
}
