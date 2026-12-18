const { patchFile, patchManifests } = require('../../src/engine/yamlPatcher');
const { parseManifests } = require('../../src/parsers/manifestParser');

const SOURCE = `# Top-level comment
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: shop
spec:
  replicas: 2
  template:
    spec:
      containers:
        - name: app
          image: nginx
          resources:
            requests:
              cpu: "1"     # set at launch
              memory: 2Gi
---
apiVersion: v1
kind: Service
metadata: {name: web, namespace: shop}
---
kind: Pod
metadata:
  name: lonely
spec:
  containers:
  - name: c
    image: busybox
`;

const rec = (requests, limits = { cpu: null, memory: null }) => ({ recommended: { requests, limits } });

describe('patchFile', () => {
  test('updates values and keeps comments', () => {
    const { content, changes } = patchFile(SOURCE, [
      {
        key: 'shop/web',
        docIndex: 0,
        containersPath: ['spec', 'template', 'spec', 'containers'],
        containers: [{ index: 0, name: 'app', ...rec({ cpu: 250, memory: 512 }, { cpu: null, memory: 640 }) }],
      },
    ]);
    expect(content).toContain('# Top-level comment');
    expect(content).toContain('# set at launch');
    expect(content).toMatch(/cpu: "?250m"?/);
    expect(content).toContain('memory: 512Mi');
    const deployment = require('yaml').parseAllDocuments(content)[0].toJS();
    expect(deployment.spec.template.spec.containers[0].resources.limits).toEqual({ memory: '640Mi' });
    expect(changes).toEqual([
      { workload: 'shop/web', container: 'app', field: 'requests.cpu', from: '1', to: '250m' },
      { workload: 'shop/web', container: 'app', field: 'requests.memory', from: '2Gi', to: '512Mi' },
      { workload: 'shop/web', container: 'app', field: 'limits.memory', from: null, to: '640Mi' },
    ]);
  });

  test('copies untouched documents byte-for-byte (minimal diff)', () => {
    const { content } = patchFile(SOURCE, [
      {
        key: 'shop/web',
        docIndex: 0,
        containersPath: ['spec', 'template', 'spec', 'containers'],
        containers: [{ index: 0, name: 'app', ...rec({ cpu: 250, memory: null }) }],
      },
    ]);
    // The flow-style Service and the 2-space-indented Pod list would be reformatted if re-serialised.
    expect(content).toContain('metadata: {name: web, namespace: shop}');
    expect(content).toContain('  containers:\n  - name: c\n    image: busybox\n');
  });

  test('creates a resources block where none existed', () => {
    const { content } = patchFile(SOURCE, [
      {
        key: 'default/lonely',
        docIndex: 2,
        containersPath: ['spec', 'containers'],
        containers: [{ index: 0, name: 'c', ...rec({ cpu: 10, memory: 32 }) }],
      },
    ]);
    const YAML = require('yaml');
    const pod = YAML.parseAllDocuments(content)[2].toJS();
    expect(pod.spec.containers[0].resources).toEqual({ requests: { cpu: '10m', memory: '32Mi' } });
  });

  test('returns the source unchanged when values already match', () => {
    const { content, changes } = patchFile(SOURCE, [
      {
        key: 'shop/web',
        docIndex: 0,
        containersPath: ['spec', 'template', 'spec', 'containers'],
        containers: [{ index: 0, name: 'app', ...rec({ cpu: 1000, memory: 2048 }) }],
      },
    ]);
    expect(changes).toHaveLength(0);
    expect(content).toBe(SOURCE);
  });
});

describe('patchManifests', () => {
  test('patched output re-parses to the recommended values', () => {
    const files = [{ filename: 'app.yaml', content: SOURCE }];
    const { workloads } = parseManifests(files);
    const results = [
      {
        key: 'shop/web',
        status: 'oversized',
        containers: [{ index: 0, name: 'app', status: 'oversized', ...rec({ cpu: 300, memory: 768 }) }],
      },
      { key: 'default/lonely', status: 'no-data', containers: [] },
    ];
    const [out] = patchManifests(files, workloads, results);
    const reparsed = parseManifests([{ filename: 'app.yaml', content: out.patched }]).workloads;
    expect(reparsed.find((w) => w.key === 'shop/web').containers[0].requests).toEqual({ cpu: 300, memory: 768 });
    expect(out.changes).toHaveLength(2);
  });

  test('status filter limits what gets patched', () => {
    const files = [{ filename: 'app.yaml', content: SOURCE }];
    const { workloads } = parseManifests(files);
    const results = [
      {
        key: 'shop/web',
        status: 'oversized',
        containers: [{ index: 0, name: 'app', status: 'oversized', ...rec({ cpu: 300, memory: 768 }) }],
      },
    ];
    const [out] = patchManifests(files, workloads, results, { statuses: ['at-risk'] });
    expect(out.changes).toHaveLength(0);
    expect(out.patched).toBe(SOURCE);
  });
});
