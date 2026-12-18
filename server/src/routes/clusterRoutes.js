const { Router } = require('express');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const { manifestUpload, metricsUpload } = require('../middleware/upload');
const schemas = require('../validators/schemas');
const c = require('../controllers/clusterController');

const router = Router();
router.use(requireAuth);

const withId = validate(schemas.idParams, 'params');

router.get('/', c.list);
router.post('/', validate(schemas.createCluster), c.create);

router.get('/:id', withId, c.get);
router.patch('/:id', withId, validate(schemas.updateCluster), c.update);
router.delete('/:id', withId, c.remove);

router.post('/:id/manifests', withId, manifestUpload, c.uploadManifests);
router.post('/:id/metrics', withId, metricsUpload, c.uploadMetrics);
router.post('/:id/demo', withId, c.loadDemo);
router.get('/:id/workloads', withId, c.workloads);
router.get('/:id/usage', withId, validate(schemas.usageQuery, 'query'), c.usage);

router.post('/:id/analyses', withId, validate(schemas.analyze), c.analyze);
router.get('/:id/analyses', withId, c.listAnalyses);
router.get('/:id/analyses/latest', withId, c.getAnalysis);
router.get('/:id/analyses/:analysisId', validate(schemas.analysisParams, 'params'), c.getAnalysis);

router.post('/:id/simulate', withId, validate(schemas.simulate), c.simulate);
router.get('/:id/export', withId, validate(schemas.exportQuery, 'query'), c.exportPreview);
router.get('/:id/export/download', withId, validate(schemas.exportQuery, 'query'), c.exportDownload);

module.exports = router;
