import { z, ZodType } from 'zod';
import * as authSchemas from '../modules/auth/auth.schemas';
import * as conversationSchemas from '../modules/conversations/conversation.schemas';
import {
  editMessageSchema,
  listMessagesQuery,
  reactSchema,
  receiptSchema,
  sendMessageSchema,
} from '../modules/messages/message.schemas';

// The OpenAPI spec is built from the SAME Zod schemas that validate requests,
// so the docs cannot drift away from what the API actually accepts.
const jsonSchema = (schema: ZodType) =>
  z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });

const body = (schema: ZodType) => ({
  required: true,
  content: { 'application/json': { schema: jsonSchema(schema) } },
});

const queryParams = (schema: z.ZodObject) => {
  const json = jsonSchema(schema) as { properties?: Record<string, object>; required?: string[] };
  return Object.entries(json.properties ?? {}).map(([name, s]) => ({
    name,
    in: 'query',
    required: json.required?.includes(name) ?? false,
    schema: s,
  }));
};

const pathParam = (name: string, description = 'MongoDB ObjectId') => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: { type: 'string' },
});

const ok = (description: string) => ({ description });

const fileUpload = (field: string) => ({
  required: true,
  content: {
    'multipart/form-data': {
      schema: {
        type: 'object',
        required: [field],
        properties: { [field]: { type: 'string', format: 'binary' } },
      },
    },
  },
});

const msgParams = [pathParam('conversationId'), pathParam('messageId', 'Message timeuuid')];
const errors = {
  400: { $ref: '#/components/responses/ValidationError' },
  401: { $ref: '#/components/responses/Unauthorized' },
};
const secured = [{ bearerAuth: [] }];

const op = (
  tag: string,
  summary: string,
  extra: Record<string, unknown> = {},
  responses: Record<string, unknown> = { 200: ok('OK') },
) => ({
  tags: [tag],
  summary,
  security: secured,
  responses: { ...responses, ...errors },
  ...extra,
});

const publicOp = (
  tag: string,
  summary: string,
  extra: Record<string, unknown>,
  responses: Record<string, unknown>,
) => ({
  tags: [tag],
  summary,
  responses: { ...responses, 400: errors[400] },
  ...extra,
});

export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'Realtime Chat API',
    version: '1.0.0',
    description:
      'REST API of the chat app. Real-time events (messages, typing, presence) use Socket.IO on the same host.\n\n' +
      '**Auth:** call `/auth/login`, copy `accessToken`, click **Authorize** and paste it. ' +
      'The refresh token is set as an httpOnly cookie and used by `/auth/refresh`.',
  },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    responses: {
      ValidationError: {
        description: 'Invalid input',
        content: {
          'application/json': {
            example: {
              error: 'Validation failed',
              details: [{ field: 'email', message: 'Invalid email address' }],
            },
          },
        },
      },
      Unauthorized: {
        description: 'Missing, invalid, expired or revoked access token',
        content: { 'application/json': { example: { error: 'Invalid or expired token' } } },
      },
    },
  },
  paths: {
    '/auth/register': {
      post: publicOp(
        'Auth',
        'Create an account',
        { requestBody: body(authSchemas.registerSchema) },
        {
          201: ok('Access token in the body, refresh token in an httpOnly cookie'),
          409: ok('Username or email already taken'),
          429: ok('Too many attempts'),
        },
      ),
    },
    '/auth/login': {
      post: publicOp(
        'Auth',
        'Log in',
        { requestBody: body(authSchemas.loginSchema) },
        {
          200: ok('Access token in the body, refresh token in an httpOnly cookie'),
          401: ok('Invalid credentials'),
          429: ok('Too many attempts'),
        },
      ),
    },
    '/auth/refresh': {
      post: publicOp(
        'Auth',
        'Get a new access token using the refresh cookie (rotates the cookie)',
        {},
        {
          200: ok('New access token'),
          401: ok('No valid session'),
          409: ok('Another tab refreshed at the same moment: retry'),
        },
      ),
    },
    '/auth/logout': {
      post: publicOp('Auth', 'Log out this device', {}, { 204: ok('Logged out') }),
    },
    '/auth/logout-all': {
      post: op('Auth', 'Log out every device', {}, { 204: ok('Logged out everywhere') }),
    },
    '/auth/forgot-password': {
      post: publicOp(
        'Auth',
        'Email a password reset link',
        { requestBody: body(authSchemas.forgotPasswordSchema) },
        {
          200: ok('Same answer whether or not the email exists'),
        },
      ),
    },
    '/auth/reset-password': {
      post: publicOp(
        'Auth',
        'Set a new password with a reset token',
        { requestBody: body(authSchemas.resetPasswordSchema) },
        {
          200: ok('Password changed, all sessions ended'),
        },
      ),
    },
    '/auth/me': { get: op('Auth', 'Current user profile') },
    '/auth/users': {
      get: op('Users', 'Search users by username', {
        parameters: queryParams(authSchemas.searchUsersQuery),
      }),
    },
    '/auth/sessions': { get: op('Auth', 'List active sessions (devices)') },
    '/auth/sessions/{sessionId}': {
      delete: op(
        'Auth',
        'Log out one device',
        { parameters: [pathParam('sessionId', 'Session id (UUID)')] },
        {
          204: ok('Session ended'),
        },
      ),
    },
    '/conversations': {
      get: op('Conversations', 'List my conversations, most recent first'),
      post: op(
        'Conversations',
        'Create a direct chat or a group',
        {
          requestBody: body(conversationSchemas.createConversationSchema),
        },
        { 201: ok('Created'), 200: ok('Direct chat already existed') },
      ),
    },
    '/conversations/{id}': {
      patch: op('Groups', 'Rename a group (admin+)', {
        parameters: [pathParam('id')],
        requestBody: body(conversationSchemas.renameSchema),
      }),
      delete: op(
        'Groups',
        'Delete a group (owner)',
        { parameters: [pathParam('id')] },
        { 204: ok('Deleted') },
      ),
    },
    '/conversations/{id}/members': {
      post: op('Groups', 'Add members (admin+)', {
        parameters: [pathParam('id')],
        requestBody: body(conversationSchemas.addMembersSchema),
      }),
    },
    '/conversations/{id}/members/{userId}': {
      delete: op('Groups', 'Remove a member, or leave the group (your own id)', {
        parameters: [pathParam('id'), pathParam('userId')],
      }),
    },
    '/conversations/{id}/members/{userId}/role': {
      patch: op('Groups', 'Promote to admin or demote to member (owner)', {
        parameters: [pathParam('id'), pathParam('userId')],
        requestBody: body(conversationSchemas.setRoleSchema),
      }),
    },
    '/conversations/{id}/transfer-ownership': {
      post: op('Groups', 'Hand the group to another member (owner)', {
        parameters: [pathParam('id')],
        requestBody: body(conversationSchemas.transferSchema),
      }),
    },
    '/conversations/{conversationId}/messages': {
      get: op('Messages', 'Message history, newest first (cursor pagination)', {
        parameters: [pathParam('conversationId'), ...queryParams(listMessagesQuery)],
      }),
      post: op(
        'Messages',
        'Send a message (text, reply, attachment)',
        { parameters: [pathParam('conversationId')], requestBody: body(sendMessageSchema) },
        { 201: ok('Created message') },
      ),
    },
    '/conversations/{conversationId}/messages/{messageId}': {
      patch: op('Messages', 'Edit your message', {
        parameters: msgParams,
        requestBody: body(editMessageSchema),
      }),
      delete: op(
        'Messages',
        'Delete a message (yours, or any as group admin)',
        { parameters: msgParams },
        { 204: ok('Deleted') },
      ),
    },
    '/conversations/{conversationId}/messages/{messageId}/reaction': {
      put: op('Messages', 'Set or remove (emoji: null) your reaction', {
        parameters: msgParams,
        requestBody: body(reactSchema),
      }),
    },
    '/conversations/{conversationId}/messages/{messageId}/receipt': {
      post: op(
        'Messages',
        'Mark messages up to this one as read or delivered',
        { parameters: msgParams, requestBody: body(receiptSchema) },
        { 204: ok('Recorded') },
      ),
    },
    '/conversations/{conversationId}/pins/{messageId}': {
      post: op('Messages', 'Pin a message (admins in groups)', { parameters: msgParams }),
      delete: op('Messages', 'Unpin a message', { parameters: msgParams }),
    },
    '/conversations/{conversationId}/attachments': {
      post: op(
        'Messages',
        'Upload a file, then send a message with its attachmentId',
        { parameters: [pathParam('conversationId')], requestBody: fileUpload('file') },
        { 201: ok('Attachment with signed URL'), 413: ok('File too large') },
      ),
    },
    '/users/me': {
      get: op('Users', 'Your profile'),
      patch: op('Users', 'Update your bio', {
        requestBody: body(z.object({ bio: z.string().max(200).optional() })),
      }),
    },
    '/users/me/avatar': {
      post: op(
        'Users',
        'Upload an avatar (cropped to 256x256)',
        { requestBody: fileUpload('avatar') },
        { 201: ok('Avatar URL') },
      ),
    },
    '/users/{id}': {
      get: op('Users', 'Public profile: avatar, bio, online, last seen', {
        parameters: [pathParam('id')],
      }),
    },
    '/notifications': { get: op('Notifications', 'Latest 50 notifications') },
    '/notifications/unread-count': { get: op('Notifications', 'Unread notification count') },
    '/notifications/read-all': { put: op('Notifications', 'Mark all as read') },
    '/notifications/read-conversation/{conversationId}': {
      put: op('Notifications', "Mark a conversation's notifications as read", {
        parameters: [pathParam('conversationId')],
      }),
    },
    '/notifications/{id}/read': {
      put: op('Notifications', 'Mark one notification as read', { parameters: [pathParam('id')] }),
    },
    '/admin/stats': {
      get: op(
        'Admin',
        'Dashboard numbers (platform admin only)',
        {},
        {
          200: ok('Users, conversations, messages per day, online now'),
          403: ok('Not an admin'),
        },
      ),
    },
    '/health': {
      get: { tags: ['Ops'], summary: 'Liveness: the process is up', responses: { 200: ok('OK') } },
    },
    '/ready': {
      get: {
        tags: ['Ops'],
        summary: 'Readiness: every dependency (Mongo, Redis, Cassandra, RabbitMQ) answers',
        responses: { 200: ok('Ready'), 503: ok('A dependency is down') },
      },
    },
  },
};
