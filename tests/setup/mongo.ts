import * as os from 'node:os';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { ConnectOptions } from 'mongoose';

// Used by integration tests only; production code connects without options (server.ts).
//
// Why runtimeAdapters: Jest blocks the MongoDB driver's dynamic import('os'). The driver swallows
// that rejection and sends empty client metadata, and mongod then refuses the connection with
// "Missing required sub-document 'driver'". Passing the module explicitly avoids the dynamic
// import. See docs/features/01-project-skeleton.md, Plan review finding 12.
// The option is marked @experimental by the driver; a driver update may require a change here.
export const testConnectOptions: ConnectOptions = { runtimeAdapters: { os } };

// The first run downloads the mongod binary (about 77 MB) into node_modules/.cache, which takes
// longer than Jest's 5 s default. Used as the timeout of the beforeAll hook that starts the server.
export const MONGO_START_TIMEOUT_MS = 120_000;

export const startMongoServer = (): Promise<MongoMemoryServer> => MongoMemoryServer.create();

export const stopMongoServer = async (server: MongoMemoryServer | undefined): Promise<void> => {
  await server?.stop();
};
