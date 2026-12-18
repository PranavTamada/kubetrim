/**
 * Creates a demo user and a cluster loaded with the demo dataset, then runs one analysis.
 *
 *   npm run seed
 *   -> log in with demo@kubetrim.dev / demo12345
 */
const env = require('../src/config/env');
const { connectDb, disconnectDb } = require('../src/config/db');
const User = require('../src/models/User');
const Cluster = require('../src/models/Cluster');
const clusterService = require('../src/services/clusterService');
const ingestService = require('../src/services/ingestService');
const analysisService = require('../src/services/analysisService');

const DEMO_EMAIL = 'demo@kubetrim.dev';
const DEMO_PASSWORD = 'demo12345';

async function main() {
  await connectDb(env.mongoUri);

  let user = await User.findOne({ email: DEMO_EMAIL });
  if (!user) {
    user = await User.create({
      name: 'Demo User',
      email: DEMO_EMAIL,
      passwordHash: await User.hashPassword(DEMO_PASSWORD),
    });
  }

  const existing = await Cluster.findOne({ owner: user._id, name: 'acme-prod' });
  if (existing) await clusterService.remove(user._id, existing._id);

  const cluster = await clusterService.create(user._id, { name: 'acme-prod', provider: 'aws' });
  const { manifests, metrics } = await ingestService.loadDemo(cluster);
  const analysis = await analysisService.analyze(cluster);

  console.log(`Seeded cluster "acme-prod": ${manifests.workloads} workloads, ${metrics.samples} samples`);
  console.log(
    `Analysis: $${analysis.totals.currentMonthly}/mo -> $${analysis.totals.recommendedMonthly}/mo ` +
      `(${analysis.totals.savingsPercent}% saved)`,
  );
  console.log(`Log in with ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  await disconnectDb();
}

main().catch(async (err) => {
  console.error(err);
  await disconnectDb();
  process.exit(1);
});
