const fs = require('fs');
const path = require('path');
const config = require('../config');

const IMAGE_TYPES = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
};

const DOCUMENT_TYPES = {
  'application/pdf': ['.pdf'],
  'text/plain': ['.txt'],
  'application/msword': ['.doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.ms-excel': ['.xls'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.ms-powerpoint': ['.ppt'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
};

// Voice messages. Browsers record webm/opus (Chrome, Firefox) or mp4/aac (Safari).
const AUDIO_TYPES = {
  'audio/webm': ['.webm'],
  'audio/ogg': ['.ogg', '.oga', '.opus'],
  'audio/mpeg': ['.mp3'],
  'audio/mp4': ['.m4a', '.mp4'],
  'audio/x-m4a': ['.m4a'],
  'audio/aac': ['.aac'],
  'audio/wav': ['.wav'],
  'audio/x-wav': ['.wav'],
};

const VIDEO_TYPES = {
  'video/mp4': ['.mp4'],
  'video/webm': ['.webm'],
  'video/quicktime': ['.mov'],
};

const ALL_TYPES = { ...IMAGE_TYPES, ...DOCUMENT_TYPES, ...AUDIO_TYPES, ...VIDEO_TYPES };

// "audio/webm;codecs=opus" -> "audio/webm"
const baseMime = (mimetype) => String(mimetype || '').split(';')[0].trim().toLowerCase();

// image | audio | video | file
function kindOf(mimetype) {
  const m = baseMime(mimetype);
  if (IMAGE_TYPES[m]) return 'image';
  if (AUDIO_TYPES[m]) return 'audio';
  if (VIDEO_TYPES[m]) return 'video';
  return 'file';
}

const LIMITS = () => ({
  image: config.upload.maxImageBytes,
  audio: config.upload.maxAudioBytes,
  video: config.upload.maxVideoBytes,
  file: config.upload.maxDocumentBytes,
});

const LIMIT_MESSAGES = {
  image: 'Images must be 5 MB or smaller',
  audio: 'Voice messages must be 10 MB or smaller',
  video: 'Videos must be 50 MB or smaller',
  file: 'Documents must be 20 MB or smaller',
};

const removeFile = (filePath) => {
  if (filePath) fs.unlink(filePath, () => {});
};

module.exports = {
  IMAGE_TYPES,
  DOCUMENT_TYPES,
  AUDIO_TYPES,
  VIDEO_TYPES,
  ALL_TYPES,
  baseMime,
  kindOf,
  LIMITS,
  LIMIT_MESSAGES,
  removeFile,
  path,
};
