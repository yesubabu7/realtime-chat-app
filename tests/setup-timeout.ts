// Integration hooks start the whole app (and the first run creates the
// Cassandra keyspace), which takes longer than Jest's 5-second default.
jest.setTimeout(60_000);
