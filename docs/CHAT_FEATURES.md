# Chat features (Phase 4): design notes

How edits, reactions, receipts, files and multi-server delivery work, and why.

## Message changes in Cassandra

New columns are added at startup with `ALTER TABLE ... ADD` (Cassandra has no
`ADD COLUMN IF NOT EXISTS`, so an "already exists" error is ignored). Old rows
simply have `null` in the new columns, so no data migration is needed.

| Feature    | Storage                                       | Why                                                                                                                                    |
| ---------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Edit       | `UPDATE text, edited_at` by full primary key  | Single-partition write, O(1)                                                                                                           |
| Delete     | Soft delete: `deleted = true`, content wiped  | Replies, pins and pagination cursors that point at the message keep working                                                            |
| Reactions  | `reactions map<text,text>` (userId → emoji)   | Each map entry is written on its own: two people reacting at the same moment never overwrite each other. No read-modify-write, no lock |
| Reply      | `reply_to_id/sender/text` copied at send time | Rendering a reply needs no second lookup; a quote shows what was said at the time                                                      |
| Attachment | `attachment_id` → Mongo `Upload` document     | Cassandra holds the chat log; file metadata (owner, size, keys) lives in Mongo and is loaded with one `$in` per page                   |

## Read receipts: high-water marks

Each conversation stores, per member, `readUpTo` and `deliveredUpTo` timestamps.
A message is "read by X" when `message.createdAt <= receipts[X].readUpTo`.

- One small record per member, not one per message per member.
  With 1,000 messages and 50 members, that's 50 values instead of 50,000 rows.
- Updated with MongoDB `$max`, which only moves the mark forward. A late
  "read" from another tab, or a message arriving out of order, can never move it back.
- Read implies delivered. Sending a message marks everything before it as read.
- The socket handler checks membership through the socket's rooms, not a DB
  query, because receipts fire for every message shown.

## Pins

A capped array (`pinned`, max 10) on the conversation. Admins and owners pin in
groups; either person can pin in direct chats. Deleting a message unpins it.

## File uploads

```
client ── multipart ──▶ multer (diskStorage, 10 MB, type allow-list)
                          │ temp file, never held in RAM
                          ▼
                 image? ──▶ worker thread pool (sharp): validate + 400px webp thumbnail
                          ▼
                 storage.saveFromPath()  (local disk now; S3 driver = same interface)
                          ▼
                 Upload document in Mongo  ──▶  { uploadId, url (signed), thumbnailUrl }
client ── message:send { attachmentId } ──▶ claimUpload(): owner + conversation + unused, atomically
```

- **Why a worker thread:** resizing an image is CPU work. On the main thread it
  blocks the event loop: every socket and HTTP request on the server waits.
  The pool keeps N threads alive (default 2) and queues jobs.
- **Content check:** the browser's mimetype can lie. Images are decoded by
  sharp, so a text file renamed `.png` is rejected. `limitInputPixels` stops
  "decompression bombs".
- **Signed URLs:** an `<img src>` cannot send a Bearer token, so private files
  use `/files/<key>?expires=…&sig=HMAC(key:expires)`, the same idea as S3
  presigned URLs. Constant-time signature compare; expiry is rounded to the hour
  so the browser can cache the image.
- **Safe serving:** non-images are served with `Content-Disposition: attachment`,
  so an uploaded HTML/SVG file never runs as a page on our origin. Storage keys are
  resolved and checked to stay inside the upload folder (no `../` path traversal).
- **Avatars** are public (`/files/public/avatars/...`), cropped to 256×256.

## Presence and last seen

Online state stays in Redis. When the user's _last_ socket disconnects,
`lastSeenAt` is written to Mongo and included in `user:offline`.

## Horizontal scaling: Socket.IO Redis adapter

```
            load balancer (sticky sessions for the HTTP long-polling fallback)
             ┌──────────────┴──────────────┐
        API server 1                   API server 2
        (Alice's socket)               (Bob's socket)
             └──── Redis pub/sub (adapter) ────┘
```

`io.to(room).emit()` on server 1 publishes on Redis; server 2 receives it and
delivers to its local sockets in that room. `fetchSockets()` (used for "is the
user still online in another tab?") also works across servers. The smoke test
runs two instances (ports 4000 and 4001) and checks that a message sent on one
reaches a socket on the other.

## REST and Socket.IO

Every action has a REST endpoint (documented in `/docs`) and, for the realtime
client, a socket event. Both call the same service function, so the rules
(ownership, roles, validation) live in one place.

| Socket event (client → server)                                    | REST                                                     |
| ----------------------------------------------------------------- | -------------------------------------------------------- |
| `message:send {conversationId, text?, replyToId?, attachmentId?}` | `POST /conversations/:id/messages`                       |
| `message:edit {conversationId, messageId, text}`                  | `PATCH /conversations/:id/messages/:messageId`           |
| `message:delete`                                                  | `DELETE /conversations/:id/messages/:messageId`          |
| `message:react {…, emoji \| null}`                                | `PUT …/messages/:messageId/reaction`                     |
| `message:read` / `message:delivered`                              | `POST …/messages/:messageId/receipt`                     |
| (none)                                                            | `POST/DELETE /conversations/:id/pins/:messageId`         |
| (none)                                                            | `POST /conversations/:id/attachments` (multipart `file`) |

Server → client: `message:new`, `message:updated`, `receipt:updated`,
`conversation:pins`, `user:offline {lastSeenAt}`.

## Lint note

`oxc/no-async-endpoint-handlers` is off: it assumes Express 4, where a rejected
promise from a handler is never caught. Express 5 forwards it to the error
middleware, which the smoke tests cover.
