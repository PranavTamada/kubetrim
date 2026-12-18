const { packWorkloads, compareNodeTypes } = require('../../src/engine/binpack');

const node = (name, cpu, memory, hourly = 0.1) => ({ name, cpu, memory, hourly, allocatable: { cpu, memory } });

/** A workload whose current and recommended requests are given explicitly. */
const w = (key, replicas, current, recommended = current, extra = {}) => ({
  key,
  replicas,
  isDaemonSet: false,
  containers: [{ current: { requests: current }, recommended: { requests: recommended } }],
  ...extra,
});

describe('packWorkloads (2-D first-fit decreasing)', () => {
  test('packs a perfect fit into the minimum number of nodes', () => {
    // 4 pods of 500m/1Gi fit exactly in one 2000m/4Gi node.
    const result = packWorkloads([w('a/x', 4, { cpu: 500, memory: 1024 })], 'current', node('n', 2000, 4096));
    expect(result.nodeCount).toBe(1);
    expect(result.lowerBound).toBe(1);
    expect(result.feasible).toBe(true);
  });

  test('respects BOTH dimensions', () => {
    // CPU alone would fit 4 pods per node, but memory only fits 2.
    const result = packWorkloads([w('a/x', 4, { cpu: 500, memory: 2048 })], 'current', node('n', 2000, 4096));
    expect(result.nodeCount).toBe(2);
  });

  test('sorting large items first beats naive first-fit', () => {
    // Items 0.6 and 0.4 of a node, arriving small-first: FFD still pairs them perfectly.
    const workloads = [w('a/small', 2, { cpu: 400, memory: 100 }), w('a/big', 2, { cpu: 600, memory: 100 })];
    const result = packWorkloads(workloads, 'current', node('n', 1000, 10000));
    expect(result.nodeCount).toBe(2);
    expect(result.nodeCount).toBe(result.lowerBound);
  });

  test('pods larger than a node are reported, not silently dropped', () => {
    const result = packWorkloads(
      [w('db/redis', 1, { cpu: 2000, memory: 8192 }), w('a/x', 2, { cpu: 100, memory: 100 })],
      'current',
      node('small', 1840, 6963),
    );
    expect(result.feasible).toBe(false);
    expect(result.unschedulable).toEqual(['db/redis']);
    expect(result.nodeCount).toBe(1);
    expect(result.lowerBound).toBe(1); // the impossible pod does not inflate the bound
  });

  test('DaemonSets are subtracted from every node', () => {
    const ds = w('kube-system/agent', 1, { cpu: 500, memory: 512 }, undefined, { isDaemonSet: true });
    // Without the DaemonSet, 3 pods of 500m fit one 2000m node; with it, only 3 fit (1500m left).
    const pods = w('a/x', 4, { cpu: 500, memory: 128 });
    expect(packWorkloads([pods], 'current', node('n', 2000, 8192)).nodeCount).toBe(1);
    const withDs = packWorkloads([pods, ds], 'current', node('n', 2000, 8192));
    expect(withDs.nodeCount).toBe(2);
    expect(withDs.nodes[0].cpuUsed).toBe(2000);
  });

  test('a DaemonSet bigger than the node makes the node type infeasible', () => {
    const ds = w('kube-system/agent', 1, { cpu: 3000, memory: 100 }, undefined, { isDaemonSet: true });
    const result = packWorkloads([ds], 'current', node('n', 2000, 8192));
    expect(result.feasible).toBe(false);
    expect(result.reason).toMatch(/DaemonSet/);
  });

  test('unset requests count as zero, like the scheduler', () => {
    const result = packWorkloads([w('a/x', 10, { cpu: null, memory: null })], 'current', node('n', 1000, 1000));
    expect(result.nodeCount).toBe(1);
  });
});

describe('compareNodeTypes', () => {
  test('picks the cheapest feasible layout per scenario', () => {
    const workloads = [w('a/x', 6, { cpu: 1000, memory: 1024 }, { cpu: 250, memory: 512 })];
    const types = [node('small', 2000, 8192, 0.1), node('large', 8000, 32768, 0.4)];
    const { rows, best } = compareNodeTypes(workloads, types);
    expect(rows).toHaveLength(2);
    expect(rows[0].current.nodeCount).toBe(3);
    expect(rows[0].recommended.nodeCount).toBe(1);
    expect(best.recommended.nodeType).toBe('small');
    expect(best.recommended.monthlyCost).toBeLessThan(best.current.monthlyCost);
  });

  test('returns null for a scenario when no node type is feasible', () => {
    const { best } = compareNodeTypes([w('a/x', 1, { cpu: 5000, memory: 100 })], [node('small', 2000, 8192)]);
    expect(best.current).toBeNull();
    expect(best.recommended).toBeNull();
  });
});

describe('packWorkloads edge cases', () => {
  test('a workload with zero replicas contributes no pods', () => {
    // 0 replicas -> 0 items -> 0 nodes opened; nodeCount is floored at 1, lowerBound = max(1, ceil(0)) = 1.
    const result = packWorkloads([w('a/x', 0, { cpu: 500, memory: 1024 })], 'current', node('n', 2000, 4096));
    expect(result.feasible).toBe(true);
    expect(result.nodeCount).toBe(1);
    expect(result.lowerBound).toBe(1);
    expect(result.nodes).toEqual([]);
    expect(result.unschedulable).toEqual([]);
    expect(result.requestedUtilization).toEqual({ cpu: 0, memory: 0 });
  });

  test('a zero-replica workload larger than the node is not reported as unschedulable', () => {
    const result = packWorkloads(
      [w('a/huge', 0, { cpu: 5000, memory: 9999 }), w('a/x', 1, { cpu: 500, memory: 1024 })],
      'current',
      node('n', 2000, 4096),
    );
    expect(result.feasible).toBe(true);
    expect(result.unschedulable).toEqual([]);
    expect(result.nodeCount).toBe(1);
  });

  test('an empty workload list still costs one node', () => {
    // nodeCount = max(0, 1) = 1; monthlyCost = 1 * 0.1 $/h * 730 h = 73.
    const result = packWorkloads([], 'current', node('n', 2000, 4096, 0.1));
    expect(result.feasible).toBe(true);
    expect(result.nodeCount).toBe(1);
    expect(result.lowerBound).toBe(1);
    expect(result.monthlyCost).toBe(73);
    expect(result.nodes).toEqual([]);
  });

  test('a pod exactly the size of a node fits (boundary is inclusive)', () => {
    const result = packWorkloads([w('a/x', 1, { cpu: 2000, memory: 4096 })], 'current', node('n', 2000, 4096));
    expect(result.feasible).toBe(true);
    expect(result.nodeCount).toBe(1);
    expect(result.lowerBound).toBe(1);
    expect(result.nodes).toEqual([{ index: 0, cpuUsed: 2000, memoryUsed: 4096, podCount: 1 }]);
    expect(result.requestedUtilization).toEqual({ cpu: 100, memory: 100 });
  });

  test('a pod one unit over the node in either dimension is unschedulable', () => {
    const overCpu = packWorkloads([w('a/x', 1, { cpu: 2001, memory: 4096 })], 'current', node('n', 2000, 4096));
    expect(overCpu.feasible).toBe(false);
    expect(overCpu.unschedulable).toEqual(['a/x']);
    expect(overCpu.nodes).toEqual([]);
    const overMem = packWorkloads([w('a/x', 1, { cpu: 2000, memory: 4097 })], 'current', node('n', 2000, 4096));
    expect(overMem.feasible).toBe(false);
    expect(overMem.unschedulable).toEqual(['a/x']);
  });

  test('a pod exactly filling what the DaemonSet leaves fits; one unit more does not', () => {
    // capacity = 2000-500 = 1500m, 4096-1024 = 3072Mi.
    const ds = w('kube-system/agent', 1, { cpu: 500, memory: 1024 }, undefined, { isDaemonSet: true });
    const fits = packWorkloads([ds, w('a/x', 1, { cpu: 1500, memory: 3072 })], 'current', node('n', 2000, 4096));
    expect(fits.feasible).toBe(true);
    expect(fits.nodeCount).toBe(1);
    expect(fits.nodes).toEqual([{ index: 0, cpuUsed: 2000, memoryUsed: 4096, podCount: 1 }]);
    expect(fits.requestedUtilization).toEqual({ cpu: 100, memory: 100 });

    const over = packWorkloads([ds, w('a/x', 1, { cpu: 1501, memory: 3072 })], 'current', node('n', 2000, 4096));
    expect(over.feasible).toBe(false);
    expect(over.unschedulable).toEqual(['a/x']);
  });

  test('a DaemonSet exactly equal to the node in one dimension leaves zero capacity', () => {
    // capacity.cpu = 2000 - 2000 = 0 -> infeasible even though memory has room.
    const ds = w('kube-system/agent', 1, { cpu: 2000, memory: 100 }, undefined, { isDaemonSet: true });
    const result = packWorkloads([ds, w('a/x', 1, { cpu: 100, memory: 100 })], 'current', node('n', 2000, 8192));
    expect(result.feasible).toBe(false);
    expect(result.reason).toMatch(/DaemonSet/);
    expect(result.nodeCount).toBeNull();
    expect(result.lowerBound).toBeNull();
    expect(result.monthlyCost).toBeNull();
    expect(result.unschedulable).toEqual(['a/x']);
  });

  test('CPU-heavy and memory-heavy pods pair up across dimensions', () => {
    // a/mem 500/3584 -> share 0.875; a/cpu 1500/512 -> share 0.75. Sorted: mem, mem, cpu, cpu.
    // mem#0 -> n0; mem#1 -> n1 (memory); cpu#0 -> n0 (2000/4096); cpu#1 -> n1 (2000/4096).
    const workloads = [w('a/cpu', 2, { cpu: 1500, memory: 512 }), w('a/mem', 2, { cpu: 500, memory: 3584 })];
    const result = packWorkloads(workloads, 'current', node('n', 2000, 4096));
    expect(result.feasible).toBe(true);
    expect(result.nodeCount).toBe(2);
    expect(result.lowerBound).toBe(2);
    expect(result.nodes).toEqual([
      { index: 0, cpuUsed: 2000, memoryUsed: 4096, podCount: 2 },
      { index: 1, cpuUsed: 2000, memoryUsed: 4096, podCount: 2 },
    ]);
  });

  test('reports the gap when first-fit decreasing is not optimal', () => {
    // CPU sizes 500,400,400,300,200,200 on 1000m nodes; optimal is {500,300,200} + {400,400,200}.
    // FFD: n0 = 500+400, n1 = 400+300+200, n2 = 200 -> 3 nodes vs lowerBound ceil(2000/1000) = 2.
    const workloads = [
      w('a/b', 2, { cpu: 200, memory: 1 }),
      w('a/c', 1, { cpu: 300, memory: 1 }),
      w('a/d', 2, { cpu: 400, memory: 1 }),
      w('a/e', 1, { cpu: 500, memory: 1 }),
    ];
    const result = packWorkloads(workloads, 'current', node('n', 1000, 10000));
    expect(result.feasible).toBe(true);
    expect(result.nodeCount).toBe(3);
    expect(result.lowerBound).toBe(2);
    expect(result.nodes).toEqual([
      { index: 0, cpuUsed: 900, memoryUsed: 2, podCount: 2 },
      { index: 1, cpuUsed: 900, memoryUsed: 3, podCount: 3 },
      { index: 2, cpuUsed: 200, memoryUsed: 1, podCount: 1 },
    ]);
  });

  test('a pod is the sum of all its containers', () => {
    // 300/1000 + 200/1048 = 500/2048 per pod; 2 fit per 1000m/4096Mi node -> 3 pods need 2 nodes.
    const containers = [
      { current: { requests: { cpu: 300, memory: 1000 } }, recommended: { requests: { cpu: 300, memory: 1000 } } },
      { current: { requests: { cpu: 200, memory: 1048 } }, recommended: { requests: { cpu: 200, memory: 1048 } } },
    ];
    const result = packWorkloads([w('a/multi', 3, {}, undefined, { containers })], 'current', node('n', 1000, 4096));
    expect(result.nodeCount).toBe(2);
    expect(result.nodes).toEqual([
      { index: 0, cpuUsed: 1000, memoryUsed: 4096, podCount: 2 },
      { index: 1, cpuUsed: 500, memoryUsed: 2048, podCount: 1 },
    ]);
  });

  test('an oversized workload is listed once but every replica is counted in the reason', () => {
    const result = packWorkloads([w('db/big', 3, { cpu: 3000, memory: 100 })], 'current', node('n', 2000, 4096));
    expect(result.feasible).toBe(false);
    expect(result.unschedulable).toEqual(['db/big']);
    expect(result.reason).toBe('3 pod(s) are larger than one node');
    expect(result.nodeCount).toBe(1);
  });
});
