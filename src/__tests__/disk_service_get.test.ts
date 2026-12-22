import { credentials, Metadata } from '@grpc/grpc-js';
import Long from 'long';

import { ResourceMetadata } from '../api/nebius/common/v1/index.js';
import {
  Disk,
  DiskServiceBaseClient as DiskServiceClient,
  DiskServiceServer,
  DiskServiceServiceDescription as DiskServiceService,
  GetDiskRequest,
} from '../api/nebius/compute/v1/index.js';
import { partialServiceImplementation, startServer } from '../test/grpc.js';

describe('DiskService gRPC mock - get', () => {
  test('get returns mocked disk', async () => {
    const { server, address } = await startServer((server) => {
      const impl = partialServiceImplementation<DiskServiceServer>({
        get: (call, callback) => {
          const req: GetDiskRequest = call.request;
          const disk: Disk = Disk.create({
            metadata: ResourceMetadata.create({
              id: req.id,
              name: 'MockDisk',
              parentId: '',
              resourceVersion: Long.ZERO,
              labels: {},
            }),
            spec: undefined,
            status: undefined,
          });
          callback(null, disk);
        },
      });

      server.addService(DiskServiceService, impl);
    });

    const client = new DiskServiceClient(address, credentials.createInsecure());

    const response = await new Promise<Disk>((resolve, reject) => {
      client.get(
        GetDiskRequest.create({ id: 'foo-bar' }),
        new Metadata(),
        {
          deadline: Date.now() + 5000,
        },
        (err, res) => {
          if (err) return reject(err);
          resolve(res);
        },
      );
    });

    expect(response.metadata?.id).toBe('foo-bar');
    expect(response.metadata?.name).toBe('MockDisk');

    await new Promise<void>((resolve) => server.tryShutdown(() => resolve()));
  });
});
