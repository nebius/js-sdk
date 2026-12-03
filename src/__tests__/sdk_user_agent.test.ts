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

  test.each([
    'Example-Application',
    'example.application/1.0',
    'example_application',
    'example--application',
    '-example-application',
    'example-application-',
    'éxample-application',
  ])('rejects an invalid application name %j', (userAgentPrefix) => {
    expect(() => new SDK({ userAgentPrefix })).toThrow(
      new TypeError('SDKOptions.userAgentPrefix must start with an application name in kebab-case'),
    );
  });

  test.each(['\x00', '\r', '\n', '\x7f'])(
    'rejects an invalid control character %j',
    (character) => {
      const userAgentPrefix = `example-application${character} example-library`;
      expect(() => new SDK({ userAgentPrefix })).toThrow(
        new TypeError(
          'SDKOptions.userAgentPrefix contains a character that is invalid in an HTTP header',
        ),
      );
    },
  );

  test('sends the trimmed application and library identifiers before the SDK user-agent', async () => {
    const sdk = new SDK({
      userAgentPrefix: ' \texample-application/1.0\texample-library/2.0\t ',
    });

    expect(sdk.getAddressOptions('localhost:1')['grpc.primary_user_agent']).toMatch(
      /^example-application\/1\.0\texample-library\/2\.0 nebius-js-sdk\//,
    );
    await sdk.close();
  });
});
