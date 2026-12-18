/**
 * Full API workflow against a real MongoDB 7 (mongodb-memory-server downloads it on first run).
 * Covers auth, ownership, uploads, the analysis pipeline, and cross-checks MongoDB's
 * $percentile results against the reference JS implementation.
 */
process.env.NODE_ENV = 'test';

const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const createApp = require('../../src/app');
const { connectDb, disconnectDb } = require('../../src/config/db');
const Metric = require('../../src/models/Metric');
const { summarise } = require('../../src/utils/stats');
const { demoManifestFiles, generateSamples, samplesToCsv } = require('../../src/seed/demoGenerator');

let mongo;
let app;

/**
 * By default a throwaway MongoDB 7 is started with mongodb-memory-server (downloaded on first run).
 * Set TEST_MONGO_URI (e.g. mongodb://127.0.0.1:27017) to use an existing server instead; a uniquely
 * named database is created and dropped afterwards.
 */
beforeAll(async () => {
  let uri;
  if (process.env.TEST_MONGO_URI) {
    const base = process.env.TEST_MONGO_URI.replace(/\/+$/, '');
    uri = `${base}/kubetrim_test_${Date.now()}`;
  } else {
    mongo = await MongoMemoryServer.create();
    uri = mongo.getUri();
  }
  await connectDb(uri); // also creates the time-series collection
  app = createApp();
});

afterAll(async () => {
  if (process.env.TEST_MONGO_URI && mongoose.connection.db) await mongoose.connection.db.dropDatabase();
  await disconnectDb();
  if (mongo) await mongo.stop();
});

async function registerUser(email = `user${Date.now()}${Math.random()}@test.dev`) {
  const res = await request(app).post('/api/auth/register').send({ name: 'Tester', email, password: 'password123' });
  expect(res.status).toBe(201);
  return { token: res.body.token, email };
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });

async function createCluster(token, body = { name: `c-${Math.random().toString(36).slice(2, 8)}`, provider: 'aws' }) {
  const res = await request(app).post('/api/clusters').set(auth(token)).send(body);
  expect(res.status).toBe(201);
  return res.body.cluster;
}

describe('auth', () => {
  test('register, login and fetch the profile', async () => {
    const { token, email } = await registerUser();
    const login = await request(app).post('/api/auth/login').send({ email, password: 'password123' });
    expect(login.status).toBe(200);
    expect(login.body.user.passwordHash).toBeUndefined();

    const me = await request(app).get('/api/auth/me').set(auth(token));
    expect(me.body.user.email).toBe(email);
  });

  test('duplicate email -> 409, wrong password -> 401 with a generic message', async () => {
    const { email } = await registerUser();
    const dup = await request(app).post('/api/auth/register').send({ name: 'Tester', email, password: 'password123' });
    expect(dup.status).toBe(409);

    const bad = await request(app).post('/api/auth/login').send({ email, password: 'wrong-password' });
    expect(bad.status).toBe(401);
    expect(bad.body.error.message).toBe('Incorrect email or password');
  });
});

describe('clusters', () => {
  test('names are unique per owner, and other users cannot see a cluster', async () => {
    const alice = await registerUser();
    const bob = await registerUser();
    const cluster = await createCluster(alice.token, { name: 'prod', provider: 'gcp' });

    const dup = await request(app).post('/api/clusters').set(auth(alice.token)).send({ name: 'prod' });
    expect(dup.status).toBe(409);

    // Bob may use the same name, and gets 404 (not 403) on Alice's cluster.
    await createCluster(bob.token, { name: 'prod' });
    const peek = await request(app).get(`/api/clusters/${cluster._id}`).set(auth(bob.token));
    expect(peek.status).toBe(404);
  });

  test('analysis requires data first', async () => {
    const { token } = await registerUser();
    const cluster = await createCluster(token);
    const res = await request(app).post(`/api/clusters/${cluster._id}/analyses`).set(auth(token)).send({});
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/Upload manifests/);
  });
});

describe('uploads', () => {
  test('manifests: valid files are stored, invalid YAML and wrong types are rejected', async () => {
    const { token } = await registerUser();
    const cluster = await createCluster(token);
    const url = `/api/clusters/${cluster._id}/manifests`;

    let req = request(app).post(url).set(auth(token));
    for (const f of demoManifestFiles()) req = req.attach('files', Buffer.from(f.content), f.filename);
    const ok = await req;
    expect(ok.status).toBe(201);
    expect(ok.body.workloads).toBe(10);

    const broken = await request(app)
      .post(url)
      .set(auth(token))
      .attach('files', Buffer.from('kind: [oops'), 'bad.yaml');
    expect(broken.status).toBe(400);
    expect(broken.body.error.message).toMatch(/Invalid YAML in bad\.yaml/);

    const wrongType = await request(app).post(url).set(auth(token)).attach('files', Buffer.from('x'), 'notes.txt');
    expect(wrongType.status).toBe(400);

    // The failed uploads must not have wiped the good data.
    const list = await request(app).get(`/api/clusters/${cluster._id}/workloads`).set(auth(token));
    expect(list.body.workloads).toHaveLength(10);
  });

  test('metrics: CSV upload replaces previous samples', async () => {
    const { token } = await registerUser();
    const cluster = await createCluster(token);
    const csv = samplesToCsv(generateSamples({ days: 1, end: new Date('2026-12-01T00:00:00Z') }));

    const first = await request(app)
      .post(`/api/clusters/${cluster._id}/metrics`)
      .set(auth(token))
      .attach('file', Buffer.from(csv), 'm.csv');
    expect(first.status).toBe(201);
    const again = await request(app)
      .post(`/api/clusters/${cluster._id}/metrics`)
      .set(auth(token))
      .attach('file', Buffer.from(csv), 'm.csv');
    expect(again.body.samples).toBe(first.body.samples);

    const stored = await Metric.countDocuments({ 'meta.cluster': new mongoose.Types.ObjectId(cluster._id) });
    expect(stored).toBe(first.body.samples);
  });

  test('metrics: mostly-invalid files are rejected with row details', async () => {
    const { token } = await registerUser();
    const cluster = await createCluster(token);
    const res = await request(app)
      .post(`/api/clusters/${cluster._id}/metrics`)
      .set(auth(token))
      .attach('file', Buffer.from('timestamp,workload,container,cpu_millicores\nnope,w,c,1\n'), 'm.csv');
    expect(res.status).toBe(422);
    expect(res.body.error.details.errors[0]).toMatch(/row 2/);
  });
});

describe('analysis workflow on the demo data', () => {
  let token;
  let cluster;
  let analysis;

  beforeAll(async () => {
    ({ token } = await registerUser());
    cluster = await createCluster(token, { name: 'demo', provider: 'aws' });
    const demo = await request(app).post(`/api/clusters/${cluster._id}/demo`).set(auth(token));
    expect(demo.status).toBe(201);
    const res = await request(app).post(`/api/clusters/${cluster._id}/analyses`).set(auth(token)).send({});
    expect(res.status).toBe(201);
    analysis = res.body.analysis;
  });

  test('produces the expected statuses and savings', () => {
    const status = Object.fromEntries(analysis.results.map((r) => [r.key, r.status]));
    expect(status['shop/checkout']).toBe('at-risk');
    expect(status['data/redis']).toBe('oversized');
    expect(status['data/report-builder']).toBe('no-data');
    expect(analysis.totals.savingsPercent).toBeGreaterThan(25);
    expect(analysis.unmatchedSeries).toEqual([]);
  });

  test('MongoDB $percentile agrees with the reference implementation', async () => {
    const raw = await Metric.find({
      'meta.cluster': new mongoose.Types.ObjectId(cluster._id),
      'meta.workload': 'cart-api',
    }).lean();
    const reference = summarise(raw.map((m) => m.cpu));
    const fromDb = analysis.results.find((r) => r.key === 'shop/cart-api').containers[0].usage.cpu;

    // Approximate percentiles: allow 3% relative error.
    for (const p of ['p50', 'p95', 'p99']) {
      expect(Math.abs(fromDb[p] - reference[p]) / reference[p]).toBeLessThan(0.03);
    }
    expect(fromDb.max).toBe(reference.max);
  });

  test('latest analysis and history endpoints', async () => {
    const latest = await request(app).get(`/api/clusters/${cluster._id}/analyses/latest`).set(auth(token));
    expect(latest.body.analysis._id).toBe(analysis._id);
    const history = await request(app).get(`/api/clusters/${cluster._id}/analyses`).set(auth(token));
    expect(history.body.analyses).toHaveLength(1);
    expect(history.body.analyses[0].results).toBeUndefined(); // list stays light
  });

  test('usage series is bucketed per container', async () => {
    const res = await request(app)
      .get(`/api/clusters/${cluster._id}/usage?workload=shop/storefront&bucket=day`)
      .set(auth(token));
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.series).sort()).toEqual(['envoy', 'web']);
    expect(res.body.series.web.length).toBeGreaterThanOrEqual(7);

    const missing = await request(app).get(`/api/clusters/${cluster._id}/usage?workload=shop/nope`).set(auth(token));
    expect(missing.status).toBe(404);
  });

  test('simulation compares node types and rejects unknown ones', async () => {
    const res = await request(app).post(`/api/clusters/${cluster._id}/simulate`).set(auth(token)).send({});
    expect(res.status).toBe(200);
    const { best, rows } = res.body.simulation;
    expect(rows).toHaveLength(5);
    expect(best.recommended.monthlyCost).toBeLessThan(best.current.monthlyCost);

    const bad = await request(app)
      .post(`/api/clusters/${cluster._id}/simulate`)
      .set(auth(token))
      .send({ nodeTypes: ['x9.huge'] });
    expect(bad.status).toBe(400);
  });

  test('export preview and download', async () => {
    const preview = await request(app).get(`/api/clusters/${cluster._id}/export`).set(auth(token));
    expect(preview.status).toBe(200);
    expect(preview.body.totalChanges).toBeGreaterThan(10);

    const onlyRisky = await request(app).get(`/api/clusters/${cluster._id}/export?statuses=at-risk`).set(auth(token));
    expect(onlyRisky.body.totalChanges).toBeLessThan(preview.body.totalChanges);

    const download = await request(app).get(`/api/clusters/${cluster._id}/export/download`).set(auth(token));
    expect(download.headers['content-disposition']).toMatch(/demo-rightsized\.yaml/);
    expect(download.text).toContain('rightsized by KubeTrim');
  });

  test('deleting a cluster removes its metrics', async () => {
    const res = await request(app).delete(`/api/clusters/${cluster._id}`).set(auth(token));
    expect(res.status).toBe(204);
    const left = await Metric.countDocuments({ 'meta.cluster': new mongoose.Types.ObjectId(cluster._id) });
    expect(left).toBe(0);
  });
});
