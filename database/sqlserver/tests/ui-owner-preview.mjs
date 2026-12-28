// Change ownership only in the isolated database for a read-only browser preview.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { sql } from './http-client.mjs';
const state = new URL('../../../artifacts/ui-owner-preview.json', import.meta.url);
if (process.argv[2] === 'prepare') {
  const owner = Number(sql('SELECT user_id FROM iam.company_owner')),
    preview = Number(sql("SELECT id FROM iam.users WHERE username='__ui_preview_admin'"));
  assert.ok(owner && preview);
  assert.notEqual(owner, preview);
  mkdirSync(new URL('../../../artifacts/', import.meta.url), { recursive: true });
  writeFileSync(state, JSON.stringify({ owner, preview }));
  sql(`UPDATE iam.company_owner SET user_id=${preview};`);
  console.log('Synthetic owner preview prepared in isolated database.');
} else if (process.argv[2] === 'cleanup') {
  const { owner, preview } = JSON.parse(readFileSync(state, 'utf8'));
  assert.ok(Number.isInteger(owner) && Number.isInteger(preview));
  sql(`UPDATE iam.company_owner SET user_id=${owner} WHERE user_id=${preview};`);
  assert.equal(Number(sql('SELECT user_id FROM iam.company_owner')), owner);
  console.log('Original isolated owner restored.');
} else {
  throw Error('Expected prepare or cleanup');
}
