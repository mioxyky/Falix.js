import test from 'node:test';
import assert from 'node:assert/strict';
import { observe } from '../src/update-policy.js';

test('attend une heure et reporte le délai à chaque nouveau commit', () => {
  const delay = 3600000;
  let result = observe({ installed:'a' }, 'b', 1000, delay);
  assert.equal(result.available, false);
  result = observe(result.state, 'c', 2000, delay);
  result = observe(result.state, 'c', 2000 + delay - 1, delay);
  assert.equal(result.available, false);
  result = observe(result.state, 'c', 2000 + delay, delay);
  assert.equal(result.available, true);
  result = observe(result.state, 'a', 2000 + delay, delay);
  assert.equal(result.available, false);
  assert.equal(result.state.candidate, null);
});
