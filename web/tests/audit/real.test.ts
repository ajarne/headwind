import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { audit } from './check';

const real = existsSync(new URL('../../public/data/index.json', import.meta.url));

/** Only run against local licensed forecasts. Keep their contents out of test logs and public builds. */
test.skipIf(!real)('headlines, spoken setups and route verdicts agree with licensed forecasts', { timeout: 3_600_000 }, () => {
  const { complaints, sentences, ...counts } = audit('data');
  console.log(counts);
  const all = process.env.HEADWIND_AUDIT_TEXT === '1';
  if (all || complaints.length) {
    const list = join(mkdtempSync(join(tmpdir(), 'headwind-audit-')), 'report.txt');
    writeFileSync(list, [JSON.stringify(counts), ...complaints, '', ...(all ? sentences : [])].join('\n'), { mode: 0o600 });
    console.log(`Private diagnostics in ${list}. Delete them after review.`);
  }
  expect(complaints.length).toBe(0);
});
