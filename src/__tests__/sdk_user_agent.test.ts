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
    '.example-application',
    'example..application',
    'example.application.',
    'example--application',
    'éxample-application',
    'example-application/',
    'example-application/1/2',
    'example-application/1.0+build',
    'example-application example-library/v1/2',
    'example-application (prod) (test)',
    'example-application ()',
    'example-application (prod;)',
    'example-application (prod;  region/eu-west1)',
    'example-application ((prod))',
    'example-application (region=eu-west1)',
    'example-application (prod',
    'example-application(prod)',
    'example-application  example-library',
    'example-application\texample-library',
    'example-application\r\nexample-library',
    'example-application\n',
    ' example-application',
    'example-application ',
  ])('rejects a malformed prefix %j', (userAgentPrefix) => {
    expect(() => new SDK({ userAgentPrefix })).toThrow(
      'SDKOptions.userAgentPrefix has an invalid User-Agent format',
    );
  });

  test.each([
    'just-a-lib',
    'lib-with/v1.0-abc42',
    'lib (with; comments)',
    'sub-user (with-comment) lib',
    'cloud-shell.backend/1.0 (prod.eu; region/eu-west1) wrapper.module/2.0',
    'example-application/1.0 (prod; region/eu-west1) example-library/2.0',
    'example-application (prod;region/eu-west1) example-library (test) other-library/2.0-rc1',
  ])('sends the prefix %j before the SDK user-agent', async (userAgentPrefix) => {
    const sdk = new SDK({ userAgentPrefix });

    const expected = `${userAgentPrefix} nebius-js-sdk/`;
    const header = sdk.getAddressOptions('localhost:1')['grpc.primary_user_agent'];
    expect(header?.slice(0, expected.length)).toBe(expected);
    await sdk.close();
  });
});
