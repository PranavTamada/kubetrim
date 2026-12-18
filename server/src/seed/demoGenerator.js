/**
 * Generates a realistic demo cluster: manifests (as YAML text, with comments) plus 7 days of
 * per-container usage samples. Output is deterministic for a given seed and end time, so tests
 * can rely on it.
 *
 * The workloads are chosen to cover every recommendation outcome:
 *   oversized (storefront, redis, ingress, fluent-bit), at risk (checkout, grafana),
 *   no requests (etl-worker), right-sized (payments-api), no data (report-builder CronJob).
 */

const DEMO_MANIFESTS = {
  'shop.yaml': `# Shop namespace: customer-facing services
apiVersion: apps/v1
kind: Deployment
metadata:
  name: storefront
  namespace: shop
spec:
  replicas: 4
  template:
    spec:
      containers:
        - name: web
          image: ghcr.io/acme/storefront:3.2.1
          resources:
            requests:
              cpu: "1"        # "just to be safe" (set at launch, never revisited)
              memory: 2Gi
            limits:
              memory: 2Gi
        - name: envoy
          image: envoyproxy/envoy:v1.31
          resources:
            requests:
              cpu: 500m
              memory: 512Mi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cart-api
  namespace: shop
spec:
  replicas: 3
  template:
    spec:
      containers:
        - name: api
          image: ghcr.io/acme/cart-api:1.9.0
          resources:
            requests:
              cpu: 500m
              memory: 1Gi
            limits:
              memory: 1Gi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout
  namespace: shop
spec:
  replicas: 2
  template:
    spec:
      containers:
        - name: api
          image: ghcr.io/acme/checkout:2.4.0
          resources:
            requests:
              cpu: 250m
              memory: 256Mi
            limits:
              cpu: 500m
              memory: 512Mi   # pods restart every couple of days... nobody knows why
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: payments-api
  namespace: shop
spec:
  replicas: 2
  template:
    spec:
      containers:
        - name: api
          image: ghcr.io/acme/payments:5.0.2
          resources:
            requests:
              cpu: 200m
              memory: 512Mi
            limits:
              memory: 768Mi
---
apiVersion: v1
kind: Service
metadata:
  name: storefront
  namespace: shop
spec:
  selector:
    app: storefront
  ports:
    - port: 80
`,
  'data.yaml': `# Data namespace: stateful and batch workloads
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: redis
  namespace: data
spec:
  replicas: 1
  template:
    spec:
      containers:
        - name: redis
          image: redis:7.4
          resources:
            requests:
              cpu: "2"
              memory: 8Gi
            limits:
              memory: 8Gi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: etl-worker
  namespace: data
spec:
  replicas: 2
  template:
    spec:
      containers:
        - name: worker
          image: ghcr.io/acme/etl:0.12.0
          # TODO: add resources
---
apiVersion: batch/v1
kind: CronJob
metadata:
  name: report-builder
  namespace: data
spec:
  schedule: "0 2 * * 1"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: builder
              image: ghcr.io/acme/reports:1.1.0
              resources:
                requests:
                  cpu: "1"
                  memory: 2Gi
`,
  'platform.yaml': `# Platform namespace + node agents
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ingress-nginx
  namespace: platform
spec:
  replicas: 2
  template:
    spec:
      containers:
        - name: controller
          image: registry.k8s.io/ingress-nginx/controller:v1.11.2
          resources:
            requests:
              cpu: 500m
              memory: 512Mi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: grafana
  namespace: platform
spec:
  replicas: 1
  template:
    spec:
      containers:
        - name: grafana
          image: grafana/grafana:11.2.0
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              memory: 256Mi
---
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: fluent-bit
  namespace: kube-system
spec:
  template:
    spec:
      containers:
        - name: fluent-bit
          image: fluent/fluent-bit:3.1
          resources:
            requests:
              cpu: 100m
              memory: 200Mi
            limits:
              memory: 400Mi
`,
};

/**
 * Usage profiles: CPU in millicores, memory in MiB.
 *   cpu: diurnal curve between base and peak, plus noise and occasional spikes
 *   memory: steady level with noise, or a "leak" sawtooth that resets (restart) every `period` hours
 */
const USAGE_PROFILES = [
  {
    namespace: 'shop',
    workload: 'storefront',
    container: 'web',
    pods: 4,
    cpu: { base: 80, peak: 230 },
    memory: { level: 310 },
  },
  {
    namespace: 'shop',
    workload: 'storefront',
    container: 'envoy',
    pods: 4,
    cpu: { base: 12, peak: 35 },
    memory: { level: 58 },
  },
  {
    namespace: 'shop',
    workload: 'cart-api',
    container: 'api',
    pods: 3,
    cpu: { base: 110, peak: 290 },
    memory: { level: 430 },
  },
  {
    namespace: 'shop',
    workload: 'checkout',
    container: 'api',
    pods: 2,
    cpu: { base: 220, peak: 470 },
    memory: { leakFrom: 260, leakTo: 495, period: 44 },
  },
  {
    namespace: 'shop',
    workload: 'payments-api',
    container: 'api',
    pods: 2,
    cpu: { base: 120, peak: 150 },
    memory: { level: 360 },
  },
  {
    namespace: 'data',
    workload: 'redis',
    container: 'redis',
    pods: 1,
    cpu: { base: 40, peak: 90 },
    memory: { level: 1150 },
  },
  {
    namespace: 'data',
    workload: 'etl-worker',
    container: 'worker',
    pods: 2,
    cpu: { base: 150, peak: 820 },
    memory: { level: 1400 },
  },
  {
    namespace: 'platform',
    workload: 'ingress-nginx',
    container: 'controller',
    pods: 2,
    cpu: { base: 120, peak: 340 },
    memory: { level: 175 },
  },
  {
    namespace: 'platform',
    workload: 'grafana',
    container: 'grafana',
    pods: 1,
    cpu: { base: 110, peak: 160 },
    memory: { level: 205 },
  },
  {
    namespace: 'kube-system',
    workload: 'fluent-bit',
    container: 'fluent-bit',
    pods: 3,
    cpu: { base: 20, peak: 38 },
    memory: { level: 88 },
  },
];

/** Small, fast, seedable PRNG (mulberry32) so demo data is reproducible. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateSamples({ days = 7, intervalMinutes = 15, end = new Date(), seed = 42 } = {}) {
  const rand = mulberry32(seed);
  const noise = (scale) => (rand() - 0.5) * 2 * scale;
  const stepMs = intervalMinutes * 60 * 1000;
  const endMs = Math.floor(end.getTime() / stepMs) * stepMs;
  const points = Math.floor((days * 24 * 60) / intervalMinutes);
  const samples = [];

  for (const profile of USAGE_PROFILES) {
    for (let pod = 0; pod < profile.pods; pod += 1) {
      const podName = `${profile.workload}-${(pod * 7919 + 1000).toString(36)}`;
      const podOffsetHours = pod * 3.1; // pods restart at different times
      for (let i = 0; i < points; i += 1) {
        const t = endMs - (points - 1 - i) * stepMs;
        const hourOfDay = (t / 3.6e6 + 5.5) % 24; // IST, so the daily peak lands in the evening
        const daily = Math.max(0, Math.sin(((hourOfDay - 8) / 24) * 2 * Math.PI));

        let cpu = profile.cpu.base + (profile.cpu.peak - profile.cpu.base) * daily;
        cpu *= 1 + noise(0.08);
        if (rand() < 0.004) cpu *= 1.5; // rare spike

        let memory;
        if (profile.memory.leakFrom) {
          const { leakFrom, leakTo, period } = profile.memory;
          const hours = t / 3.6e6 + podOffsetHours;
          const phase = (hours % period) / period;
          memory = leakFrom + (leakTo - leakFrom) * phase + noise(4);
        } else {
          memory = profile.memory.level * (1 + noise(0.04));
        }

        samples.push({
          timestamp: new Date(t),
          namespace: profile.namespace,
          workload: profile.workload,
          container: profile.container,
          pod: podName,
          cpu: Math.max(0, Math.round(cpu * 10) / 10),
          memory: Math.max(0, Math.round(memory * 10) / 10),
        });
      }
    }
  }
  return samples;
}

function demoManifestFiles() {
  return Object.entries(DEMO_MANIFESTS).map(([filename, content]) => ({ filename, content }));
}

/** CSV export of demo samples, handy for trying the upload flow by hand. */
function samplesToCsv(samples) {
  const header = 'timestamp,namespace,workload,container,pod,cpu_millicores,memory_mib';
  const lines = samples.map((s) =>
    [s.timestamp.toISOString(), s.namespace, s.workload, s.container, s.pod, s.cpu, s.memory].join(','),
  );
  return [header, ...lines].join('\n');
}

module.exports = { demoManifestFiles, generateSamples, samplesToCsv, mulberry32, USAGE_PROFILES };
