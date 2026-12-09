const fs = require('fs');
const AppError = require('../utils/AppError');
const storage = require('./storage');

// Sends a stored file to an already-authorised caller.
//  - Cloudinary: redirect to a short-lived-by-design signed URL (the asset is not publicly reachable).
//  - Local disk: stream the file with safe headers.
// `record` needs: storage {provider,name,publicId,resourceType,format}, mediaName, mediaMimeType, inline.
function deliver(res, { storage: st, legacyName, folder, name, mimeType, inline }) {
  const provider = st?.provider || (legacyName ? 'local' : null);

  if (provider === 'cloudinary') {
    res.setHeader('Cache-Control', 'private, no-store');
    return res.redirect(302, storage.signedUrl(st, { download: !inline }));
  }

  const fileName = st?.name || legacyName;
  if (provider !== 'local' || !fileName) throw new AppError(404, 'Media not found');
  const filePath = storage.localPath(folder, fileName);
  if (!fs.existsSync(filePath)) throw new AppError(404, 'Media not found');

  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name || 'file')}`
  );
  res.setHeader('Cache-Control', 'private, max-age=3600');
  // sendFile supports Range requests, which audio and video players need for seeking.
  return res.sendFile(require('path').resolve(filePath));
}

module.exports = { deliver };
