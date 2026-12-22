import { Server, ServerCredentials, type UntypedServiceImplementation } from '@grpc/grpc-js';

/**
 * Keeps implemented RPCs type-checked while allowing grpc-js to provide its
 * default UNIMPLEMENTED handler for every omitted RPC.
 */
export function partialServiceImplementation<T extends UntypedServiceImplementation>(
  implementation: Partial<T>,
): UntypedServiceImplementation {
  return implementation as UntypedServiceImplementation;
}

// Before grpc-js 1.10, binding a port did not start the server.
const needsStart = require('semver').lt(require('@grpc/grpc-js/package.json').version, '1.10.0');

/** Runs a mock service on an ephemeral loopback port. */
export function startServer(
  addImpl: (server: Server) => void,
): Promise<{ server: Server; address: string }> {
  return new Promise((resolve, reject) => {
    const server = new Server();
    addImpl(server);
    server.bindAsync('127.0.0.1:0', ServerCredentials.createInsecure(), (err, port) => {
      if (err) return reject(err);
      if (needsStart) server.start();
      resolve({ server, address: `127.0.0.1:${port}` });
    });
  });
}
