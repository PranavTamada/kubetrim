const { parseManifests } = require('../../src/parsers/manifestParser');
const { demoManifestFiles } = require('../../src/seed/demoGenerator');

const file = (content, filename = 'test.yaml') => [{ filename, content }];

describe('parseManifests', () => {
  test('parses the demo manifests and ignores non-workload kinds', () => {
    const { workloads, warnings } = parseManifests(demoManifestFiles());
    expect(workloads).toHaveLength(10);
    expect(workloads.map((w) => w.kind)).not.toContain('Service');
    expect(warnings).toEqual([]);
  });

  test('reads requests and limits in internal units', () => {
    const { workloads } = parseManifests(demoManifestFiles());
    const storefront = workloads.find((w) => w.key === 'shop/storefront');
    expect(storefront.replicas).toBe(4);
    expect(storefront.containers[0]).toMatchObject({
      name: 'web',
      requests: { cpu: 1000, memory: 2048 },
      limits: { cpu: null, memory: 2048 },
    });
  });

  test('finds containers at the right path for each kind', () => {
    const { workloads } = parseManifests(demoManifestFiles());
    const cron = workloads.find((w) => w.kind === 'CronJob');
    expect(cron.source.containersPath).toEqual(['spec', 'jobTemplate', 'spec', 'template', 'spec', 'containers']);
    const ds = workloads.find((w) => w.kind === 'DaemonSet');
    expect(ds.isDaemonSet).toBe(true);
  });

  test('defaults namespace to "default" and replicas to 1', () => {
    const { workloads } = parseManifests(
      file(`kind: Deployment
metadata: { name: api }
spec:
  template:
    spec:
      containers: [{ name: app, image: x }]
`),
    );
    expect(workloads[0]).toMatchObject({ key: 'default/api', replicas: 1 });
    expect(workloads[0].containers[0].requests).toEqual({ cpu: null, memory: null });
  });

  test('supports kind: List', () => {
    const { workloads } = parseManifests(
      file(`kind: List
items:
  - kind: Pod
    metadata: { name: a }
    spec: { containers: [{ name: c, image: x }] }
`),
    );
    expect(workloads[0].source.containersPath).toEqual(['items', 0, 'spec', 'containers']);
  });

  test('invalid quantities become warnings, not crashes', () => {
    const { workloads, warnings } = parseManifests(
      file(`kind: Pod
metadata: { name: p }
spec:
  containers:
    - name: c
      resources: { requests: { cpu: lots, memory: 1Gi } }
`),
    );
    expect(workloads[0].containers[0].requests).toEqual({ cpu: null, memory: 1024 });
    expect(warnings[0]).toMatch(/requests\.cpu/);
  });

  test('reports YAML syntax errors with the file name and line', () => {
    expect(() => parseManifests(file('kind: Pod\nmetadata:\n  name: [unclosed\n', 'broken.yaml'))).toThrow(
      /Invalid YAML in broken\.yaml/,
    );
  });

  test('rejects uploads with nothing to size', () => {
    expect(() => parseManifests(file('kind: Service\nmetadata: { name: s }\n'))).toThrow(/No sizable workloads/);
  });

  test('warns on duplicate workloads across files', () => {
    const doc = 'kind: Pod\nmetadata: { name: p }\nspec: { containers: [{ name: c }] }\n';
    const { workloads, warnings } = parseManifests([
      { filename: 'a.yaml', content: doc },
      { filename: 'b.yaml', content: doc },
    ]);
    expect(workloads).toHaveLength(1);
    expect(warnings[0]).toMatch(/Duplicate workload/);
  });
});
