import { IMDSBearer } from '../runtime/token/imds.js';

function fetchToken(response: Response) {
  return new IMDSBearer('http://metadata.example/token', {
    fetch: async () => response,
  }).fetchToken();
}

test.each([undefined, null, 1234, '', 'invalid', '2030-02-30T00:00:00Z'])(
  'IMDS rejects invalid expires_at (%p)',
  async (expires_at) => {
    await expect(fetchToken(Response.json({ access_token: 'token', expires_at }))).rejects.toThrow(
      'expires_at',
    );
  },
);

test.each([
  '2030-01-01T00:00:00.123',
  '2030-01-01T00:00:00.123Z',
  '2030-01-01T02:00:00.123+02:00',
  '2030-01-01T02:00:00.123+0200',
])('IMDS uses UTC unless the timestamp specifies an offset (%s)', async (expires_at) => {
  const token = await fetchToken(Response.json({ access_token: 'token', expires_at }));
  expect(token.expiration?.toISOString()).toBe('2030-01-01T00:00:00.123Z');
});

test('IMDS accepts exactly 64 KiB split across UTF-8 chunks', async () => {
  const payload = Buffer.from(
    JSON.stringify({ access_token: 'tøken', expires_at: '2030-01-01T00:00:00Z' }),
  );
  const split = payload.indexOf('ø') + 1;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(payload.subarray(0, split));
      controller.enqueue(payload.subarray(split));
      controller.enqueue(Buffer.alloc(65536 - payload.length, 32));
      controller.close();
    },
  });
  expect((await fetchToken(new Response(body))).token).toBe('tøken');
});

test('IMDS cancels a streamed response as soon as it exceeds 64 KiB', async () => {
  const cancel = jest.fn();
  const payload = Buffer.from(
    JSON.stringify({ access_token: 'tøken', expires_at: '2030-01-01T00:00:00Z' }),
  );
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(payload);
      controller.enqueue(Buffer.alloc(65537 - payload.length, 32));
    },
    cancel,
  });
  await expect(fetchToken(new Response(body))).rejects.toThrow('65536');
  expect(cancel).toHaveBeenCalledTimes(1);
});

test('IMDS does not include the response body in JSON errors', async () => {
  await expect(fetchToken(new Response('secret-token'))).rejects.toThrow(
    /^IMDS response is not valid JSON\.$/,
  );
});
