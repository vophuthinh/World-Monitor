import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { inlineScriptHashes } from '../server/app';

it('hashes only inline scripts for the CSP', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'csp-')), 'index.html');
  writeFileSync(file, '<script>a()</script><script type="module" src="/x.js"></script>');
  const hash = createHash('sha256').update('a()').digest('base64');
  expect(inlineScriptHashes(file)).toEqual([`'sha256-${hash}'`]);
});
