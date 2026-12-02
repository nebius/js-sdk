import { SDK } from '../sdk.js';

describe('SDK user-agent prefix', () => {
  const error = 'SDKOptions.userAgentPrefix must be a non-empty string';

  test('rejects a missing prefix at runtime', () => {
    // @ts-expect-error Test a JavaScript caller without the required field.
    expect(() => new SDK({ insecure: true })).toThrow(new TypeError(error));
  });

  test.each(['', ' \t '])('rejects a blank prefix %j', (userAgentPrefix) => {
    expect(() => new SDK({ userAgentPrefix })).toThrow(new TypeError(error));
  });

  test('sends the trimmed application prefix before the SDK user-agent', async () => {
    const sdk = new SDK({ userAgentPrefix: ' \texample-application/1.0\t ' });

    expect(sdk.getAddressOptions('localhost:1')['grpc.primary_user_agent']).toMatch(
      /^example-application\/1\.0 nebius-js-sdk\//,
    );
    await sdk.close();
  });
});
