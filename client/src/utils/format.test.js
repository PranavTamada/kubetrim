import { describe, expect, test } from 'vitest';
import { delta, fmtCpu, fmtMem, fmtUsd } from './format';

describe('format helpers', () => {
  test('cpu', () => {
    expect(fmtCpu(250)).toBe('250m');
    expect(fmtCpu(2000)).toBe('2 cores');
    expect(fmtCpu(1500)).toBe('1.50 cores');
    expect(fmtCpu(null)).toBe('—');
  });

  test('memory', () => {
    expect(fmtMem(512)).toBe('512 Mi');
    expect(fmtMem(2048)).toBe('2 Gi');
  });

  test('money keeps the sign readable', () => {
    expect(fmtUsd(1234.5)).toBe('$1,235');
    expect(fmtUsd(-15.85, 2)).toBe('−$15.85');
  });

  test('delta', () => {
    expect(delta(1000, 250)).toBe(-75);
    expect(delta(null, 250)).toBeNull();
  });
});
