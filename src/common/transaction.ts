import mongoose, { ClientSession } from 'mongoose';

// Runs several MongoDB writes as one unit: either all of them are saved or
// none are. mongoose's connection.transaction() also retries the whole
// function on transient errors (e.g. a write conflict with another request).
//
// Every query inside must pass `{ session }`, or it runs outside the
// transaction. Transactions need a replica set (see docker-compose.yml).
export const withTransaction = <T>(work: (session: ClientSession) => Promise<T>) =>
  mongoose.connection.transaction(work);
