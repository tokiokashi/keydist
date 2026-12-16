import assert from 'node:assert/strict';
import test from 'node:test';
import { TEXT_COMPARISON_TEXT_COUNT } from './extract.ts';
import { TEXT_COMPARISON_TEXTS } from './texts.ts';

test('先に求める段の数が、並べるテキストの本数と一致する', () => {
  assert.equal(TEXT_COMPARISON_TEXT_COUNT, TEXT_COMPARISON_TEXTS.length);
});
