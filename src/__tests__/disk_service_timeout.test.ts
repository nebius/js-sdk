import { credentials, Metadata, status } from '@grpc/grpc-js';

import {
  DiskServiceBaseClient as DiskServiceClient,
  DiskServiceServer,
  DiskServiceServiceDescription as DiskServiceService,
  GetDiskRequest,
} from '../api/nebius/compute/v1/index.js';
import { partialServiceImplementation, startServer } from '../test/grpc.js';

describe('DiskService timeout', () => {
  test('deadline exceeded', async () => {
    const { server, address } = await startServer((server) => {
      const impl = partialServiceImplementation<DiskServiceServer>({
        get: (call, callback) => {
          // Delay longer than client deadline
          setTimeout(() => {
            callback(null as any, undefined as any);
          }, 200);
        },
      });
      server.addService(DiskServiceService, impl);
    });

    const client = new DiskServiceClient(address, credentials.createInsecure());

    await expect(
      new Promise((resolve, reject) => {
        client.get(
          { id: 'foo' } as GetDiskRequest,
          new Metadata(),
          { deadline: new Date(Date.now() + 50) },
          (err, _res) => {
            if (err) return reject(err);
            resolve(_res);
          },
        );
      }),
    ).rejects.toMatchObject({ code: status.DEADLINE_EXCEEDED });

    await new Promise<void>((resolve) => server.tryShutdown(() => resolve()));
  });
});
