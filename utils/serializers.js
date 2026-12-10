const presence = require('../services/presence');

const lastSeenFor = (u) => (u.privacy?.showLastSeen === false ? null : u.lastSeen || null);

// Online flag and last-seen, respecting the user's privacy setting.
const presenceView = (u) => {
  const online = presence.isOnline(u._id);
  return { online, lastSeen: online ? null : lastSeenFor(u) };
};

const publicUser = (u, extra = {}) => ({
  id: String(u._id),
  name: u.name,
  profileImage: u.profileImage || '',
  statusMessage: u.statusMessage || '',
  ...extra,
});

const selfUser = (u) => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  phone: u.phone || '',
  profileImage: u.profileImage || '',
  statusMessage: u.statusMessage || '',
  role: u.role,
  notificationPreferences: {
    messages: u.notificationPreferences?.messages !== false,
    groupMessages: u.notificationPreferences?.groupMessages !== false,
  },
  privacy: { showLastSeen: u.privacy?.showLastSeen !== false },
  preferences: { theme: u.preferences?.theme || 'system' },
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
});

const serializeMessage = (m) => {
  const isPopulated = m.senderId && m.senderId.name !== undefined;
  return {
    id: String(m._id),
    conversationId: String(m.conversationId),
    sender: isPopulated ? publicUser(m.senderId) : { id: String(m.senderId) },
    messageType: m.messageType,
    content: m.deleted ? '' : m.content || '',
    deleted: !!m.deleted,
    edited: !!m.editedAt && !m.deleted,
    editedAt: m.deleted ? null : m.editedAt || null,
    deletedAt: m.deleted ? m.deletedAt || null : null,
    media: m.deleted || ['text', 'call'].includes(m.messageType)
      ? null
      : {
          url: m.mediaUrl,
          name: m.mediaName,
          size: m.mediaSize,
          mimeType: m.mediaMimeType,
          ...(['audio', 'video'].includes(m.messageType) ? { duration: m.mediaDuration || 0 } : {}),
          ...(m.messageType === 'gif' ? { previewUrl: m.mediaPreviewUrl || m.mediaUrl } : {}),
        },
    call: !m.deleted && m.messageType === 'call' && m.call
      ? {
          callId: String(m.call.callId),
          callType: m.call.callType,
          status: m.call.status,
          duration: m.call.duration || 0,
          isGroup: !!m.call.isGroup,
        }
      : null,
    status: m.status,
    deliveredTo: (m.deliveredTo || []).map(String),
    readBy: (m.readBy || []).map(String),
    clientMessageId: m.clientMessageId || null,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
};

const serializeConversation = (c, viewerId) => {
  const viewer = String(viewerId);
  const participants = (c.participants || [])
    .filter((p) => p && p._id)
    .map((p) => publicUser(p, presenceView(p)));
  const isGroup = c.type === 'group';
  const other = isGroup ? null : participants.find((p) => p.id !== viewer) || null;
  const last = c.lastMessage && c.lastMessage._id ? c.lastMessage : null;

  return {
    id: String(c._id),
    type: c.type,
    name: isGroup ? c.groupName || '' : other?.name ?? '',
    description: isGroup ? c.groupDescription || '' : '',
    image: isGroup ? c.groupImage || '' : other?.profileImage ?? '',
    participants,
    otherUser: other,
    admins: (c.admins || []).map(String),
    createdBy: c.createdBy ? String(c.createdBy) : null,
    lastMessage: last
      ? {
          id: String(last._id),
          content: last.deleted ? '' : last.content || '',
          deleted: !!last.deleted,
          messageType: last.messageType,
          senderId: String(last.senderId),
          status: last.status,
          createdAt: last.createdAt,
        }
      : null,
    lastMessageAt: c.lastMessageAt || null,
    unreadCount: Number(c.unreadCounts?.[viewer] ?? 0),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
};

const serializeStatus = (st, viewerId, { withViewers = false } = {}) => {
  const viewer = String(viewerId);
  const isOwner = String(st.userId?._id || st.userId) === viewer;
  const hasMedia = st.type !== 'text';
  return {
    id: String(st._id),
    userId: String(st.userId?._id || st.userId),
    type: st.type,
    content: st.content || '',
    backgroundColor: st.type === 'text' ? st.backgroundColor : null,
    media: hasMedia
      ? {
          url: `/api/statuses/${st._id}/media`,
          name: st.mediaName,
          size: st.mediaSize,
          mimeType: st.mediaMimeType,
          ...(st.type === 'video' ? { duration: st.mediaDuration || 0 } : {}),
        }
      : null,
    viewed: isOwner ? null : (st.viewers || []).some((v) => String(v.userId) === viewer),
    viewCount: isOwner ? (st.viewers || []).length : null,
    ...(withViewers && isOwner
      ? { viewers: (st.viewers || []).map((v) => ({ userId: String(v.userId?._id || v.userId), viewedAt: v.viewedAt })) }
      : {}),
    createdAt: st.createdAt,
    expiresAt: st.expiresAt,
  };
};

const serializeCall = (c) => ({
  id: String(c._id),
  conversationId: String(c.conversationId),
  type: c.type,
  status: c.status,
  endReason: c.endReason || '',
  caller: c.callerId && c.callerId.name !== undefined ? publicUser(c.callerId) : { id: String(c.callerId) },
  callee: c.calleeId && c.calleeId.name !== undefined ? publicUser(c.calleeId) : { id: String(c.calleeId) },
  startedAt: c.createdAt,
  answeredAt: c.answeredAt || null,
  endedAt: c.endedAt || null,
  duration: c.duration || 0,
});

const serializeNotification = (n) => ({
  id: String(n._id),
  conversationId: String(n.conversationId),
  messageId: n.messageId ? String(n.messageId) : null,
  type: n.type,
  content: n.content,
  isRead: n.isRead,
  createdAt: n.createdAt,
});

module.exports = {
  presenceView,
  publicUser,
  selfUser,
  serializeMessage,
  serializeConversation,
  serializeNotification,
  serializeStatus,
  serializeCall,
};
