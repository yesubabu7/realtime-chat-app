// Runs before each test file, before any app module is imported, so these
// values win over .env (dotenv never overrides variables that are already set).
// `??=` keeps values CI provides.
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL ??= 'silent';
process.env.MONGODB_URI ??= 'mongodb://localhost:27017/chatapp_test?directConnection=true';
process.env.CASSANDRA_KEYSPACE ??= 'chatapp_test';
// Redis logical database 1: dev data lives in database 0.
process.env.REDIS_URL ??= 'redis://localhost:6380/1';
process.env.CHANNEL_PREFIX ??= 'test.';
process.env.UPLOAD_DIR ??= 'uploads-test';
process.env.CLIENT_URL ??= 'http://localhost:5173';
process.env.REFRESH_REUSE_GRACE_MS ??= '300';
