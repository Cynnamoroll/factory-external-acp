import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function canonicalTempDir(prefix: string): Promise<string> {
  const rawTmp = tmpdir();
  const tmpRoot = await realpath(rawTmp).catch(() => rawTmp);
  return mkdtemp(join(tmpRoot, prefix));
}
