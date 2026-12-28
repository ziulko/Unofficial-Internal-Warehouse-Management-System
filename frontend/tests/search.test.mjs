import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesSearch } from '../src/lib/search.ts';

test('all query words must match, regardless of order or case', () => {
  assert.equal(matchesSearch(' WKRĘT  GK ', 'Płyta GK i wkręty do drewna'), true);
  assert.equal(matchesSearch('GK beton', 'Płyta GK i wkręty do drewna'), false);
});

test('empty query matches and whitespace separates tokens', () => {
  assert.equal(matchesSearch('', ''), true);
  assert.equal(matchesSearch(' \t\n ', 'cement'), true);
  assert.equal(matchesSearch('cement\t25\nkg', 'Cement portlandzki 25 kg'), true);
});

test('substring matching preserves Polish characters', () => {
  assert.equal(matchesSearch('ŁÓDŹ', 'Magazyn Łódź'), true);
  assert.equal(matchesSearch('lodz', 'Magazyn Łódź'), false);
  assert.equal(matchesSearch('25', 'SKU-1250'), true);
});
