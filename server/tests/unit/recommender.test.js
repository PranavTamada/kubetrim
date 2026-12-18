const { recommendContainer, recommendWorkload } = require('../../src/engine/recommender');
const { monthlyCost } = require('../../src/engine/costModel');
const { percentile, summarise } = require('../../src/utils/stats');

const container = (requests = {}, limits = {}) => ({
  name: 'app',
  index: 0,
  requests: { cpu: null, memory: null, ...requests },
  limits: { cpu: null, memory: null, ...limits },
});

const usage = (cpu, memory, extra = {}) => ({ cpu, memory, samples: 672, spanHours: 168, ...extra });
const stats = (p50, p95, p99, max) => ({ p50, p95, p99, max });

describe('percentile helpers', () => {
  test('match the linear-interpolation definition', () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(values, 0.5)).toBeCloseTo(5.5);
    expect(percentile(values, 0.95)).toBeCloseTo(9.55);
    expect(percentile([42], 0.99)).toBe(42);
    expect(summarise([])).toBeNull();
  });
});

describe('recommendContainer', () => {
  test('sizes CPU from p95 and memory from p99 with headroom', () => {
    const r = recommendContainer(
      container({ cpu: 1000, memory: 2048 }),
      usage(stats(80, 200, 220, 260), stats(300, 320, 330, 350)),
    );
    expect(r.recommended.requests.cpu).toBe(230); // 200 * 1.15 = 230
    expect(r.recommended.requests.memory).toBe(400); // 330 * 1.2 = 396 -> rounded up to 8Mi steps
    expect(r.recommended.limits.memory).toBe(440); // 350 * 1.25 = 437.5 -> 440
    expect(r.flags).toEqual(expect.arrayContaining(['OVER_PROVISIONED_CPU', 'OVER_PROVISIONED_MEMORY']));
    expect(r.status).toBe('oversized');
    expect(r.confidence).toBe('high');
  });

  test('flags OOM risk when the memory peak approaches the limit', () => {
    const r = recommendContainer(
      container({ cpu: 250, memory: 256 }, { memory: 512 }),
      usage(stats(100, 150, 160, 180), stats(400, 480, 490, 495)),
    );
    expect(r.flags).toContain('OOM_RISK');
    expect(r.flags).toContain('UNDER_PROVISIONED_MEMORY');
    expect(r.status).toBe('at-risk');
    expect(r.recommended.limits.memory).toBeGreaterThan(495);
  });

  test('risk outranks oversizing in the overall status', () => {
    const r = recommendContainer(
      container({ cpu: 2000, memory: 256 }, { memory: 300 }),
      usage(stats(50, 60, 70, 80), stats(250, 280, 290, 295)),
    );
    expect(r.flags).toEqual(expect.arrayContaining(['OVER_PROVISIONED_CPU', 'OOM_RISK']));
    expect(r.status).toBe('at-risk');
  });

  test('flags CPU throttling only when a CPU limit exists, and never adds a CPU limit', () => {
    const withLimit = recommendContainer(container({ cpu: 250 }, { cpu: 500 }), usage(stats(300, 440, 470, 480), null));
    expect(withLimit.flags).toContain('CPU_THROTTLING_RISK');
    expect(withLimit.recommended.limits.cpu).toBe(580); // 480 * 1.2 = 576 -> 580

    const noLimit = recommendContainer(container({ cpu: 250 }), usage(stats(300, 440, 470, 480), null));
    expect(noLimit.flags).not.toContain('CPU_THROTTLING_RISK');
    expect(noLimit.recommended.limits.cpu).toBeNull();
  });

  test('small absolute differences are not worth flagging', () => {
    // 60m request vs ~23m recommended: ratio is big but the saving is only ~37m.
    const r = recommendContainer(
      container({ cpu: 60, memory: 64 }, { memory: 128 }),
      usage(stats(10, 20, 22, 25), stats(40, 45, 46, 50)),
    );
    expect(r.flags).not.toContain('OVER_PROVISIONED_CPU');
    expect(r.flags).not.toContain('OVER_PROVISIONED_MEMORY');
    expect(r.status).toBe('right-sized');
  });

  test('missing requests are reported as unset', () => {
    const r = recommendContainer(container(), usage(stats(100, 200, 250, 300), stats(500, 600, 650, 700)));
    expect(r.flags).toEqual(expect.arrayContaining(['NO_CPU_REQUEST', 'NO_MEMORY_REQUEST', 'NO_MEMORY_LIMIT']));
    expect(r.status).toBe('unset');
    expect(r.recommended.requests.cpu).toBe(230);
  });

  test('applies minimums for nearly idle containers', () => {
    const r = recommendContainer(container({ cpu: 100, memory: 128 }), usage(stats(0.5, 1, 1, 2), stats(5, 6, 6, 7)));
    expect(r.recommended.requests.cpu).toBe(10);
    expect(r.recommended.requests.memory).toBe(32);
  });

  test('without usage data nothing changes', () => {
    const c = container({ cpu: 500, memory: 512 });
    const r = recommendContainer(c, null);
    expect(r.status).toBe('no-data');
    expect(r.recommended).toEqual(r.current);
    expect(r.confidence).toBe('none');
  });

  test('little data lowers confidence', () => {
    const r = recommendContainer(
      container({ cpu: 500 }),
      usage(stats(10, 20, 30, 40), null, { samples: 12, spanHours: 3 }),
    );
    expect(r.confidence).toBe('low');
    expect(r.flags).toContain('LOW_CONFIDENCE');
  });

  test('custom headroom is respected', () => {
    const r = recommendContainer(container({ cpu: 1000 }), usage(stats(50, 100, 110, 120), null), { cpuHeadroom: 1.5 });
    expect(r.recommended.requests.cpu).toBe(150);
  });
});

describe('recommendWorkload', () => {
  const prices = { cpuCoreHour: 0.0316, memoryGibHour: 0.0042 };

  test('multiplies costs by replicas and takes the worst container status', () => {
    const workload = {
      key: 'shop/web',
      namespace: 'shop',
      name: 'web',
      kind: 'Deployment',
      replicas: 3,
      containers: [
        { ...container({ cpu: 1000, memory: 1024 }), name: 'app', index: 0 },
        { ...container({ cpu: 100, memory: 128 }, { memory: 128 }), name: 'sidecar', index: 1 },
      ],
    };
    const usageMap = new Map([
      ['app', usage(stats(50, 100, 110, 120), stats(200, 220, 230, 240))],
      ['sidecar', usage(stats(50, 60, 70, 80), stats(110, 120, 125, 127))],
    ]);
    const r = recommendWorkload(workload, usageMap, prices);
    expect(r.status).toBe('at-risk'); // the sidecar is at its memory limit
    const expectedCurrent =
      (monthlyCost({ cpu: 1000, memory: 1024 }, prices) + monthlyCost({ cpu: 100, memory: 128 }, prices)) * 3;
    expect(r.monthlyCost.current).toBeCloseTo(expectedCurrent, 1);
    expect(r.monthlyCost.savings).toBeGreaterThan(0);
  });
});

describe('monthlyCost', () => {
  test('1 core + 1 GiB for a month', () => {
    expect(monthlyCost({ cpu: 1000, memory: 1024 }, { cpuCoreHour: 0.03, memoryGibHour: 0.004 })).toBeCloseTo(
      0.034 * 730,
    );
  });

  test('unset requests cost nothing', () => {
    expect(monthlyCost({ cpu: null, memory: null }, { cpuCoreHour: 1, memoryGibHour: 1 })).toBe(0);
  });
});
