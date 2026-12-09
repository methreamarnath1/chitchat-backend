// Shapes documents returned by Mongoose toJSON(): `id` instead of `_id`, no internal fields.
function transformDoc(doc, ret) {
  ret.id = String(ret._id);
  delete ret._id;
  delete ret.__v;
  delete ret.password;
  delete ret.storageName;
  delete ret.storage;
  delete ret.profileImagePublicId;
  delete ret.groupImagePublicId;
  return ret;
}

module.exports = { transformDoc };
