# Database design

The app uses three data stores, each for the workload it is best at.

| Store         | Holds                                                      | Why this store                                                      |
| ------------- | ---------------------------------------------------------- | ------------------------------------------------------------------- |
| **MongoDB**   | users, conversations, notifications, sessions, daily stats | Flexible documents, rich queries, aggregation, transactions         |
| **Cassandra** | chat messages                                              | Very high write volume, always read "by conversation, newest first" |
| **Redis**     | online presence, token revocation, rate-limit counters     | In-memory, keys that expire on their own (TTL)                      |

## MongoDB collections

### Embed or reference?

| Data                        | Decision                          | Reason                                                                                         |
| --------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------- |
| Conversation → members      | **Reference** (array of user ids) | Users change (username, avatar); one source of truth. Joined with `$lookup` when listing.      |
| Conversation → last message | **Embed a copy** (`lastMessage`)  | Read on every list load, written once per message. Saves one Cassandra query per conversation. |
| Conversation → messages     | **Separate store** (Cassandra)    | Unbounded: embedding would hit the 16 MB document limit.                                       |
| Conversation → roles        | **Embed** (`owner`, `admins`)     | Small, always needed with the conversation, changes rarely.                                    |
| Notification → sender name  | **Embed a copy** (`senderName`)   | Notifications are a snapshot of a moment, so the name at that time is fine.                    |

### Indexes

Compound indexes follow the **ESR rule**: **E**quality fields first, then **S**ort, then **R**ange.

| Collection                         | Index                                            | Serves                                                            |
| ---------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------- |
| conversations                      | `{ members: 1, updatedAt: -1 }`                  | My conversations, most recent first (multikey index on the array) |
| conversations                      | `{ type: 1, members: 1 }`                        | Find an existing direct chat between two users                    |
| notifications                      | `{ recipient: 1, createdAt: -1 }`                | Notification list, newest first                                   |
| notifications                      | `{ recipient: 1, read: 1 }`                      | Unread badge count                                                |
| notifications                      | `{ recipient: 1, conversationId: 1, read: 1 }`   | Unread count per conversation, mark a conversation read           |
| notifications                      | `{ createdAt: 1 }` TTL, partial `{ read: true }` | Read notifications deleted after 30 days, unread ones kept        |
| users                              | `{ usernameLower: 1 }`                           | Case-insensitive prefix search                                    |
| refreshtokens, passwordresettokens | `{ expiresAt: 1 }` TTL                           | Expired tokens deleted automatically                              |

### Measured with `npm run db:explain`

50,000 notifications and 20,000 users, local Docker MongoDB 7:

| Query                   | Without index                         | With index                                    |
| ----------------------- | ------------------------------------- | --------------------------------------------- |
| Unread count            | COLLSCAN, 50,013 docs read, 32 ms     | IXSCAN, 3,333 docs, 7 ms                      |
| Latest 50 notifications | COLLSCAN, 50,013 docs read, 24 ms     | IXSCAN, **50** docs, 0 ms                     |
| User search             | `/term/i`: 12,061 keys checked, 12 ms | `^term` on `usernameLower`: **20** keys, 0 ms |

The point is not the milliseconds (tiny at this size) but the **docs examined**: without the index the work grows with the whole collection; with it, only with the result.

### Aggregation pipelines

- **Conversation list** (`conversation.service.ts`): `$match` → `$sort` → `$lookup` users → `$lookup` unread notifications with `$count` → `$addFields`. One round trip instead of 1 + N queries (the N+1 problem).
- **Admin stats** (`admin.service.ts`): `$facet` runs several pipelines (totals, signups per day, groups by size, most active groups) over one collection in one query.

### Pre-aggregation (bucket pattern)

`dailystats` keeps one document per day, updated with an atomic `$inc` / `$addToSet` upsert on every message. The dashboard reads ~14 small documents instead of counting millions of messages.

### Transactions

Deleting a group removes the conversation and its notifications in one MongoDB transaction (`common/transaction.ts`). Transactions need a replica set, so `docker-compose.yml` runs MongoDB as a single-node replica set (`rs0`).

Cassandra cannot take part in a MongoDB transaction. Messages are deleted after the commit; if that step fails, the leftover messages belong to a conversation that no longer exists, so no one can read them.

## Cassandra: `messages`

```sql
PRIMARY KEY (conversation_id, message_id)   -- partition key, clustering key
WITH CLUSTERING ORDER BY (message_id DESC)
```

- **Partition key `conversation_id`**: all messages of a conversation sit together on the same nodes, so loading a chat reads one partition.
- **Clustering key `message_id` (timeuuid)**: stored newest first, unique, and sortable by time, so it also works as the pagination cursor (`WHERE message_id < ?`).

## Scripts

| Command                            | Does                                                     |
| ---------------------------------- | -------------------------------------------------------- |
| `npm run db:migrate`               | One-off data migrations (safe to re-run)                 |
| `npm run db:sync-indexes`          | Create/drop indexes to match the schemas (a deploy step) |
| `npm run db:explain`               | The benchmark above                                      |
| `npm run db:make-admin -- <email>` | Give a user the platform admin role                      |
