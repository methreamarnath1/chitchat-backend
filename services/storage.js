// One place that knows where files live. Cloudinary when configured, local disk otherwise.
//
// access = 'public'  -> avatars and group pictures: stored as normal public assets, the URL is saved.
// access = 'private' -> chat media and statuses: stored as Cloudinary "authenticated" assets. They can only
//                       be reached through a signed URL, which the API issues after a membership check
//                       (GET /api/media/:messageId redirects to it).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const logger = require('../utils/logger');
const AppError = require('../utils/AppError');

const cfg = config.cloudinary;
let cloudinary = null;

if (cfg.enabled) {
  cloudinary = require('cloudinary').v2;
  if (!cfg.url) {
    cloudinary.config({ cloud_name: cfg.cloudName, api_key: cfg.apiKey, api_secret: cfg.apiSecret });
  }
  cloudinary.config({ secure: true });
  logger.info('Storage: Cloudinary');
} else {
  logger.warn('Storage: local disk (set CLOUDINARY_* in .env to use Cloudinary)');
}

const provider = () => (cfg.enabled ? 'cloudinary' : 'local');

// Cloudinary calls audio a "video" resource, and anything that is not media "raw".
const resourceTypeFor = (kind) => (kind === 'image' ? 'image' : kind === 'audio' || kind === 'video' ? 'video' : 'raw');

const randomName = () => crypto.randomBytes(16).toString('hex');
const extOf = (file) => path.extname(file.originalname || '').toLowerCase();

function uploadToCloudinary(buffer, options) {
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream(options, (err, result) => (err ? reject(err) : resolve(result))).end(buffer);
  });
}

// Saves an uploaded multer file (memory storage). folder: 'messages' | 'images' | 'statuses'.
// Returns what must be kept on the record: { provider, url, name, publicId, resourceType, format }.
async function save(file, { folder, kind, access = 'private' }) {
  const id = randomName();

  if (cfg.enabled) {
    const resourceType = resourceTypeFor(kind);
    // Raw files keep their extension inside the public id, otherwise downloads lose their type.
    const publicId = `${cfg.folder}/${folder}/${id}${resourceType === 'raw' ? extOf(file) : ''}`;
    try {
      const result = await uploadToCloudinary(file.buffer, {
        public_id: publicId,
        resource_type: resourceType,
        type: access === 'public' ? 'upload' : 'authenticated',
        overwrite: false,
      });
      return {
        provider: 'cloudinary',
        url: access === 'public' ? result.secure_url : '',
        name: '',
        publicId: result.public_id,
        resourceType,
        format: result.format || '',
      };
    } catch (err) {
      logger.error(`Cloudinary upload failed: ${err.message}`);
      throw new AppError(502, 'File storage is unavailable right now. Try again later.');
    }
  }

  const dir = path.join(config.uploadDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${id}${extOf(file)}`;
  await fs.promises.writeFile(path.join(dir, name), file.buffer);
  return {
    provider: 'local',
    url: access === 'public' ? `/uploads/${folder}/${name}` : '',
    name,
    publicId: '',
    resourceType: '',
    format: '',
  };
}

// Signed delivery URL for a private Cloudinary asset.
function signedUrl(storage, { download = false } = {}) {
  const opts = {
    resource_type: storage.resourceType,
    type: 'authenticated',
    sign_url: true,
    secure: true,
  };
  if (storage.resourceType !== 'raw' && storage.format) opts.format = storage.format;
  if (download) opts.flags = 'attachment';
  return cloudinary.url(storage.publicId, opts);
}

function localPath(folder, name) {
  return path.join(config.uploadDir, folder, path.basename(name));
}

// Best-effort delete. Never throws: a failed cleanup must not fail a request.
async function remove(storage, folder) {
  try {
    if (!storage) return;
    if (storage.provider === 'cloudinary' && cloudinary && storage.publicId) {
      await cloudinary.uploader.destroy(storage.publicId, {
        resource_type: storage.resourceType || 'image',
        type: storage.access === 'public' ? 'upload' : 'authenticated',
        invalidate: true,
      });
    } else if (storage.provider === 'local' && storage.name) {
      await fs.promises.unlink(localPath(folder, storage.name)).catch(() => {});
    }
  } catch (err) {
    logger.warn(`Storage cleanup failed: ${err.message}`);
  }
}

// Public pictures (avatars, group images) keep { url, publicId } on the owner document.
// This removes the previous one, whichever store it came from.
async function removePublicImage(url, publicId) {
  if (publicId) return remove({ provider: 'cloudinary', publicId, resourceType: 'image', access: 'public' });
  if (typeof url === 'string' && url.startsWith('/uploads/images/')) {
    return remove({ provider: 'local', name: path.basename(url) }, 'images');
  }
  return undefined;
}

module.exports = { provider, enabled: cfg.enabled, save, signedUrl, localPath, remove, removePublicImage, resourceTypeFor };
