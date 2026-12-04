import { Level } from '../runtime/util/logging.js';
import { SDK } from '../sdk.js';

describe('SDK user-agent prefix', () => {
  test('uses the SDK user-agent when no options are provided', async () => {
    const sdk = new SDK();

    expect(sdk.getAddressOptions('localhost:1')['grpc.primary_user_agent']).toMatch(
      /^nebius-js-sdk\//,
    );
    await sdk.close();
  });

  test.each([undefined, '', ' \t '])(
    'warns and uses the SDK user-agent for a missing or blank prefix %j',
    async (userAgentPrefix) => {
      const log = jest.fn();
      const sdk = new SDK({ userAgentPrefix, logger: { log } });

      expect(log).toHaveBeenCalledWith(
        Level.WARN,
        'Set SDKOptions.userAgentPrefix to a non-empty string to identify your application.',
        {},
        'nebius.sdk',
        -1,
      );
      expect(sdk.getAddressOptions('localhost:1')['grpc.primary_user_agent']).toMatch(
        /^nebius-js-sdk\//,
      );
      await sdk.close();
    },
  );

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
  ])('warns and omits a malformed prefix %j', async (userAgentPrefix) => {
    const log = jest.fn();
    const sdk = new SDK({ userAgentPrefix, logger: { log } });

    expect(log).toHaveBeenCalledWith(
      Level.WARN,
      expect.stringContaining('SDKOptions.userAgentPrefix has an invalid User-Agent format'),
      {},
      'nebius.sdk',
      -1,
    );
    expect(sdk.getAddressOptions('localhost:1')['grpc.primary_user_agent']).toMatch(
      /^nebius-js-sdk\//,
    );
    await sdk.close();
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
    const log = jest.fn();
    const sdk = new SDK({ userAgentPrefix, logger: { log } });

    const expected = `${userAgentPrefix} nebius-js-sdk/`;
    const header = sdk.getAddressOptions('localhost:1')['grpc.primary_user_agent'];
    expect(header?.slice(0, expected.length)).toBe(expected);
    expect(log).not.toHaveBeenCalledWith(
      Level.WARN,
      expect.stringContaining('SDKOptions.userAgentPrefix'),
      {},
      'nebius.sdk',
      -1,
    );
    await sdk.close();
  });
});
