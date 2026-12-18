const multer = require('multer');
const ApiError = require('../utils/ApiError');

const MB = 1024 * 1024;

function fileFilter(allowed) {
  return (_req, file, cb) => {
    if (allowed.test(file.originalname)) return cb(null, true);
    return cb(ApiError.badRequest(`Unsupported file type: ${file.originalname}`));
  };
}

// Files are parsed straight from memory; nothing is written to disk.
const manifestUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * MB, files: 20 },
  fileFilter: fileFilter(/\.(ya?ml)$/i),
}).array('files', 20);

const metricsUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 40 * MB, files: 1 },
  fileFilter: fileFilter(/\.(csv|json)$/i),
}).single('file');

module.exports = { manifestUpload, metricsUpload };
