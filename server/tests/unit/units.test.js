const { parseCpu, parseMemory, formatCpu, formatMemory, QuantityError } = require('../../src/utils/units');

describe('parseCpu', () => {
  test.each([
    ['500m', 500],
    ['2', 2000],
    ['0.25', 250],
    ['.5', 500],
    [1, 1000],
    ['1500m', 1500],
    ['250000u', 250],
    ['1e3m', 1000],
  ])('%p -> %p millicores', (input, expected) => {
    expect(parseCpu(input)).toBeCloseTo(expected);
  });

  test('empty values are "unset", not zero', () => {
    expect(parseCpu(undefined)).toBeNull();
    expect(parseCpu('')).toBeNull();
  });

  test.each(['abc', '5Gi', '-1', '1 core'])('rejects %p', (input) => {
    expect(() => parseCpu(input)).toThrow(QuantityError);
  });
});

describe('parseMemory', () => {
  test.each([
    ['128Mi', 128],
    ['1Gi', 1024],
    ['512Ki', 0.5],
    ['1073741824', 1024],
    ['1G', 1e9 / 1024 ** 2],
    ['500M', 5e8 / 1024 ** 2],
    ['1.5Gi', 1536],
  ])('%p -> %p MiB', (input, expected) => {
    expect(parseMemory(input)).toBeCloseTo(expected);
  });

  test('rejects unknown suffixes', () => {
    expect(() => parseMemory('1GB')).toThrow(QuantityError);
  });
});

describe('formatting', () => {
  test('cpu uses whole cores when possible', () => {
    expect(formatCpu(2000)).toBe('2');
    expect(formatCpu(250)).toBe('250m');
    expect(formatCpu(249.2)).toBe('250m'); // rounds up, never down
  });

  test('memory uses Gi when exact, otherwise Mi rounded up', () => {
    expect(formatMemory(2048)).toBe('2Gi');
    expect(formatMemory(300.1)).toBe('301Mi');
  });

  test('parse -> format round trip', () => {
    for (const q of ['250m', '2', '1500m']) expect(formatCpu(parseCpu(q))).toBe(q);
    for (const q of ['128Mi', '4Gi', '1536Mi']) expect(formatMemory(parseMemory(q))).toBe(q);
  });
});
