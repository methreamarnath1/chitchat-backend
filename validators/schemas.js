const { z } = require('zod');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const email = z
  .string()
  .trim()
  .email('Enter a valid email address')
  .max(120)
  .transform((v) => v.toLowerCase());

const { normalizePhone } = require('../utils/phone');

const PHONE_HELP = 'Enter a valid phone number with country code, for example +919876543210';

// Accepts "+91 98765 43210", or a local number plus countryCode, and turns it into E.164.
const phoneInput = z.string().trim().min(1, 'Phone number is required').max(30);
const countryCode = z.string().trim().max(6).optional();

const withPhone = (shape, { required = true } = {}) =>
  z
    .object({ ...shape, phone: required ? phoneInput : phoneInput.optional(), countryCode })
    .superRefine((v, ctx) => {
      if (v.phone !== undefined && !normalizePhone(v.phone, v.countryCode)) {
        ctx.addIssue({ code: 'custom', path: ['phone'], message: PHONE_HELP });
      }
    })
    .transform(({ countryCode: cc, ...rest }) => ({
      ...rest,
      ...(rest.phone !== undefined ? { phone: normalizePhone(rest.phone, cc) } : {}),
    }));

const mediaUrl = z.string().trim().url().max(1000).startsWith('https://', 'Must be an https URL');

const schemas = {
  register: withPhone({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(50),
    email,
    password: z.string().min(8, 'Password must be at least 8 characters').max(100),
  }),

  // Sign in with an email address or a phone number. "email" still works for older clients.
  login: z
    .object({
      identifier: z.string().trim().min(1).max(120).optional(),
      email: z.string().trim().min(1).max(120).optional(),
      countryCode,
      password: z.string().min(1, 'Password is required'),
    })
    .refine((v) => v.identifier || v.email, { path: ['identifier'], message: 'Email or phone number is required' }),

  profile: withPhone(
    {
      name: z.string().trim().min(2).max(50).optional(),
      statusMessage: z.string().trim().max(140).optional(),
    },
    { required: false }
  ),

  preferences: z.object({ theme: z.enum(['light', 'dark', 'system']) }),

  privacy: z
    .object({ showLastSeen: z.boolean().optional() })
    .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one privacy setting' }),

  notificationPreferences: z
    .object({
      messages: z.boolean().optional(),
      groupMessages: z.boolean().optional(),
    })
    .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one preference' }),

  userIdBody: z.object({ userId: objectId }),

  // Contacts and new private chats can be targeted by user id or by phone number.
  userRef: z
    .object({ userId: objectId.optional(), phone: phoneInput.optional(), countryCode })
    .refine((v) => v.userId || v.phone, { path: ['userId'], message: 'Provide userId or phone' })
    .superRefine((v, ctx) => {
      if (!v.userId && !normalizePhone(v.phone, v.countryCode)) {
        ctx.addIssue({ code: 'custom', path: ['phone'], message: PHONE_HELP });
      }
    })
    .transform((v) => ({ userId: v.userId, phone: v.phone ? normalizePhone(v.phone, v.countryCode) : undefined })),

  // Contact sync: which of these phone numbers have a ChitChat account?
  contactMatch: z.object({
    phones: z.array(z.string().trim().min(1).max(30)).min(1).max(500),
    countryCode,
  }),

  userSearch: z.object({ q: z.string().trim().min(2, 'Search needs at least 2 characters').max(60) }),

  // JSON text/GIF messages and multipart (file) messages share this schema.
  // Multipart sends every field as a string, so numbers are coerced.
  sendMessage: z
    .object({
      content: z.string().max(4000).optional().default(''),
      clientMessageId: z.string().max(100).optional(),
      messageType: z.enum(['text', 'gif']).optional(),
      gifUrl: mediaUrl.optional(),
      gifPreviewUrl: mediaUrl.optional(),
      gifTitle: z.string().trim().max(200).optional(),
      duration: z.coerce.number().min(0).max(3600).optional(),
    })
    .refine((v) => v.messageType !== 'gif' || v.gifUrl, { path: ['gifUrl'], message: 'gifUrl is required for a GIF' }),

  editMessage: z.object({ content: z.string().max(4000) }),
  deleteMessageQuery: z.object({ scope: z.enum(['me', 'everyone']).default('me') }),

  gifQuery: z.object({
    q: z.string().trim().min(1, 'Search text is required').max(60),
    limit: z.coerce.number().int().min(1).max(50).default(24),
    offset: z.coerce.number().int().min(0).max(4999).default(0),
  }),

  gifTrending: z.object({
    limit: z.coerce.number().int().min(1).max(50).default(24),
    offset: z.coerce.number().int().min(0).max(4999).default(0),
  }),

  createStatus: z.object({
    type: z.enum(['text', 'image', 'video']).optional(),
    content: z.string().trim().max(700).optional().default(''),
    backgroundColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #128C7E')
      .optional(),
    duration: z.coerce.number().min(0).max(300).optional(),
    hiddenFrom: z
      .preprocess((v) => (typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : v), z.array(objectId).max(200))
      .optional(),
  }),

  callHistoryQuery: z.object({
    limit: z.coerce.number().int().min(1).max(100).default(30),
    before: objectId.optional(),
  }),

  messagesQuery: z.object({
    before: objectId.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  }),

  createGroup: z.object({
    name: z.string().trim().min(1, 'Group name is required').max(60),
    description: z.string().trim().max(250).optional(),
    participantIds: z.array(objectId).min(1, 'Select at least one participant').max(99),
  }),

  updateGroup: z.object({
    name: z.string().trim().min(1).max(60).optional(),
    description: z.string().trim().max(250).optional(),
  }),

  addMembers: z.object({
    userIds: z.array(objectId).min(1).max(99),
  }),

  adminStatus: z.object({ isActive: z.boolean() }),

  adminUsersQuery: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().max(60).optional(),
  }),

  notificationsQuery: z.object({
    unreadOnly: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => v === 'true'),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }),
};

module.exports = schemas;
