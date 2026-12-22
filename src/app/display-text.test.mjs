import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDisplayText } from './display-text.ts';

test('display labels replace middle-dot variants without changing ordinary punctuation', () => {
  for (const mark of '·ㆍ・･∙⋅•‧․·') {
    assert.equal(formatDisplayText(`디지털 ${mark} 컴퓨터`), '디지털/컴퓨터');
  }
  assert.equal(formatDisplayText('WH-1000XM5 (USB-C), 3.5 mm'), 'WH-1000XM5 (USB-C), 3.5 mm');
});
