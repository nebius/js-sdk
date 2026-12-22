import assert from 'node:assert/strict';

import { SDK } from '@nebius/js-sdk';
import { DiskService, ListDisksRequest } from '@nebius/js-sdk/api/nebius/compute/v1';
import { BinaryReader, BinaryWriter, dayjs, Long, wkt } from '@nebius/js-sdk/runtime/protos';
import { Token } from '@nebius/js-sdk/runtime/token';
import { TokenCache } from '@nebius/js-sdk/runtime/token/file_cache/token_cache';

async function main() {
  const sdk = new SDK({ credentials: null, userAgentPrefix: 'sdk-consumer/1.0' });
  try {
    const service = new DiskService(sdk);
    assert.equal(typeof service.list, 'function');
    const pageSize = Long.fromString('9007199254740993');
    const request = ListDisksRequest.create({ parentId: 'folder', pageSize });
    const bytes = ListDisksRequest.encode(request, new BinaryWriter()).finish();
    const decoded = ListDisksRequest.decode(new BinaryReader(bytes));
    assert.equal(decoded.pageSize.toString(), '9007199254740993');
    assert.equal(decoded.parentId, 'folder');

    const duration = wkt['.google.protobuf.Duration'];
    assert.equal(duration.toJSON(dayjs.duration(1500, 'milliseconds')), '1.5s');

    const cache = new TokenCache({ cacheFile: './cache.yaml' });
    await cache.set('test', new Token('example'));
    assert.equal((await cache.get('test'))?.token, 'example');
    await cache.remove('test');
  } finally {
    await sdk.close();
  }
}

void main();
