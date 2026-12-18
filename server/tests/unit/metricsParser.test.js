const { parseMetrics, parseTimestamp } = require('../../src/parsers/metricsParser');

const csv = (text) => Buffer.from(text);

describe('parseMetrics', () => {
  test('parses KubeTrim CSV columns', () => {
    const { samples, rejected } = parseMetrics(
      csv(`timestamp,namespace,workload,container,cpu_millicores,memory_mib
2026-12-01T00:00:00Z,shop,cart,api,120,300
2026-12-01T00:15:00Z,shop,cart,api,130.5,310`),
      'm.csv',
    );
    expect(rejected).toBe(0);
    expect(samples[1]).toMatchObject({
      namespace: 'shop',
      workload: 'cart',
      container: 'api',
      cpu: 130.5,
      memory: 310,
    });
  });

  test('converts Prometheus units (cores, bytes)', () => {
    const { samples } = parseMetrics(
      csv(`timestamp,namespace,workload,container,cpu_cores,memory_bytes
1764547200,shop,cart,api,0.25,268435456`),
      'm.csv',
    );
    expect(samples[0].cpu).toBe(250);
    expect(samples[0].memory).toBe(256);
    expect(samples[0].timestamp.toISOString()).toBe('2025-12-01T00:00:00.000Z');
  });

  test('accepts JSON arrays and { samples } objects', () => {
    const rows = [{ timestamp: '2026-12-01T00:00:00Z', workload: 'w', container: 'c', cpu_millicores: 5 }];
    expect(parseMetrics(csv(JSON.stringify(rows)), 'm.json').samples).toHaveLength(1);
    expect(parseMetrics(csv(JSON.stringify({ samples: rows })), 'm.json').samples[0].namespace).toBe('default');
  });

  test('skips a few bad rows with warnings', () => {
    const { samples, rejected, warnings } = parseMetrics(
      csv(`timestamp,workload,container,cpu_millicores
2026-12-01T00:00:00Z,w,c,10
2026-12-01T00:01:00Z,w,c,11
not-a-date,w,c,12`),
      'm.csv',
    );
    expect(samples).toHaveLength(2);
    expect(rejected).toBe(1);
    expect(warnings[0]).toMatch(/row 4: invalid or missing timestamp/);
  });

  test('rejects files where most rows are invalid', () => {
    expect(() =>
      parseMetrics(csv(`timestamp,workload,container,cpu_millicores\nx,w,c,1\ny,w,c,1\n2026-12-01,w,c,1`), 'm.csv'),
    ).toThrow(/2 of 3 rows are invalid/);
  });

  test('rejects negative and non-numeric usage', () => {
    const { rejected } = parseMetrics(
      csv(`timestamp,workload,container,cpu_millicores,memory_mib
2026-12-01T00:00:00Z,w,c,10,10
2026-12-01T00:00:00Z,w,c,10,10
2026-12-01T00:00:00Z,w,c,-5,10
2026-12-01T00:00:00Z,w,c,abc,10`),
      'm.csv',
    );
    expect(rejected).toBe(2);
  });

  test('reports malformed JSON clearly', () => {
    expect(() => parseMetrics(csv('[{oops'), 'm.json')).toThrow(/Invalid JSON in m\.json/);
  });
});

describe('parseTimestamp', () => {
  test('handles seconds, milliseconds and ISO strings', () => {
    const iso = '2026-12-01T00:00:00.000Z';
    expect(parseTimestamp(1796083200).toISOString()).toBe(iso);
    expect(parseTimestamp('1796083200000').toISOString()).toBe(iso);
    expect(parseTimestamp(iso).toISOString()).toBe(iso);
    expect(parseTimestamp('yesterday')).toBeNull();
  });
});
