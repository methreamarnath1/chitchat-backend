const path = require('path');
const multer = require('multer');
const config = require('../config');
const AppError = require('../utils/AppError');
const { IMAGE_TYPES, ALL_TYPES, baseMime } = require('../utils/files');

// Files are held in memory just long enough to be validated and sent to storage
// (Cloudinary or local disk). Nothing is written before validation passes.
const storage = multer.memoryStorage();

// Accept a file only when its MIME type is on the allow-list and its extension matches.
// Recorded audio sometimes arrives without an extension, so that one case is allowed.
function fileFilterFor(allowedMap) {
  return (req, file, cb) => {
    const mime = baseMime(file.mimetype);
    const ext = path.extname(file.originalname || '').toLowerCase();
    const allowedExts = allowedMap[mime];
    const extOk = allowedExts && (allowedExts.includes(ext) || (ext === '' && mime.startsWith('audio/')));
    if (!allowedExts || !extOk) return cb(new AppError(415, 'Unsupported file type'));
    file.mimetype = mime; // drop ";codecs=opus" and similar parameters
    cb(null, true);
  };
}

// Chat attachments: images, documents, voice messages, videos. Field name: "file".
// multer allows the largest kind; the per-kind limit is enforced in the message service.
const messageUpload = multer({
  storage,
  limits: { fileSize: config.upload.maxVideoBytes, files: 1 },
  fileFilter: fileFilterFor(ALL_TYPES),
}).single('file');

// Profile and group images. Field name: "image".
const imageUpload = multer({
  storage,
  limits: { fileSize: config.upload.maxImageBytes, files: 1 },
  fileFilter: fileFilterFor(IMAGE_TYPES),
}).single('image');

// Status updates: one image or video. Field name: "file".
const statusUpload = multer({
  storage,
  limits: { fileSize: config.upload.maxVideoBytes, files: 1 },
  fileFilter: fileFilterFor({ ...IMAGE_TYPES, ...require('../utils/files').VIDEO_TYPES }),
}).single('file');

module.exports = { messageUpload, imageUpload, statusUpload };
