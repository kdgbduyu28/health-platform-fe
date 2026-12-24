// Builds the apps under test into e2e/.build, pointed at nothing real, and
// refuses a build that still names the live project.
//
//   npm run test:e2e:build

import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildEnv, ports } from './env.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);

/// The live project's host, from the default in the source, so this check
/// follows the project if it moves.
const config = readFileSync(path.join(root, 'packages/shared/src/config/supabase_config.ts'), 'utf8');
const liveHosts = [...config.matchAll(/https:\/\/([a-z0-9-]+\.(?:supabase\.co|pages\.dev))/g)].map((m) => m[1]);
if (!liveHosts.some((h) => h.endsWith('.supabase.co'))) {
  throw new Error('e2e/build.mjs: could not find the live Supabase host in supabase_config.ts to check builds against.');
}

// Nothing EXPO_PUBLIC_ from the shell, and no .env file: only buildEnv.
const inherited = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('EXPO_PUBLIC_')));
const env = { ...inherited, ...buildEnv, EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', CI: '1' };

for (const app of Object.keys(ports)) {
  const out = path.join(here, '.build', app);
  console.log(`==> building ${app} for the browser tests`);
  // --clear: a cached bundle could carry another build's settings.
  const built = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', out, '--clear'], {
    cwd: path.join(root, 'apps', app),
    env,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  if (built.status !== 0) process.exit(built.status ?? 1);

  const files = readdirSync(out, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(js|html)$/.test(f));
  if (!files.some((f) => f.endsWith('.js'))) throw new Error(`No JavaScript in ${out}.`);
  const code = files.map((f) => readFileSync(path.join(out, f), 'utf8'));
  const named = liveHosts.filter((h) => code.some((c) => c.includes(h)));
  if (named.length > 0) throw new Error(`The ${app} test build names a live host (${named.join(', ')}). Not usable for tests.`);
  if (!code.some((c) => c.includes(buildEnv.EXPO_PUBLIC_SUPABASE_URL))) {
    throw new Error(`The ${app} test build does not use the test Supabase address.`);
  }
}
