import type { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { MONGO_START_TIMEOUT_MS, startMongoServer, stopMongoServer, testConnectOptions } from '../setup/mongo';

const CONNECTED = 1;
const DISCONNECTED = 0;

describe('database connection', () => {
  let server: MongoMemoryServer | undefined;

  beforeAll(async () => {
    server = await startMongoServer();
  }, MONGO_START_TIMEOUT_MS);

  afterEach(async () => {
    await disconnectDatabase();
  });

  afterAll(async () => {
    await stopMongoServer(server);
  });

  it('connects to a running MongoDB and the connection is ready', async () => {
    await connectDatabase(server!.getUri(), testConnectOptions);

    expect(mongoose.connection.readyState).toBe(CONNECTED);
    await expect(mongoose.connection.db!.admin().ping()).resolves.toEqual({ ok: 1 });
  });

  it('closes the connection on disconnectDatabase', async () => {
    await connectDatabase(server!.getUri(), testConnectOptions);

    await disconnectDatabase();

    expect(mongoose.connection.readyState).toBe(DISCONNECTED);
  });

  it('can be called when there is no connection', async () => {
    await expect(disconnectDatabase()).resolves.toBeUndefined();
  });

  it('rejects when the database cannot be reached', async () => {
    // Port 1 is not served by MongoDB; a short selection timeout keeps the test fast.
    const options = { ...testConnectOptions, serverSelectionTimeoutMS: 500 };

    await expect(connectDatabase('mongodb://127.0.0.1:1/movie-reviews-test', options)).rejects.toThrow();
    expect(mongoose.connection.readyState).toBe(DISCONNECTED);
  });
});
