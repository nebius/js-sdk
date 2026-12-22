const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const sdk = require('../package.json');
const dir = mkdtempSync(join(tmpdir(), 'nebius-sdk-consumer-'));

function run(...args) {
  execFileSync(process.execPath, args, { cwd: dir, stdio: 'inherit' });
}

try {
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, 'pack', '--ignore-scripts', '--silent', '--pack-destination', dir],
    { stdio: 'inherit' },
  );
  const [archive] = readdirSync(dir);

  // Test the same direct versions as the SDK suite. Nested installs keep undeclared
  // dependencies out of the SDK's module search path.
  const versions = {};
  for (const name of Object.keys(sdk.dependencies)) {
    versions[name] = require(`../node_modules/${name}/package.json`).version;
  }
  const consumer = {
    private: true,
    dependencies: { [sdk.name]: `file:${archive}` },
    devDependencies: { '@types/node': process.versions.node.split('.')[0], typescript: '7' },
    overrides: { [sdk.name]: versions },
  };
  writeFileSync(join(dir, 'package.json'), JSON.stringify(consumer));
  run(process.env.npm_execpath, 'install', '--install-strategy=nested', '--no-fund', '--no-audit');
  const { packages } = require(join(dir, 'package-lock.json'));
  for (const [name, version] of Object.entries(versions)) {
    assert.equal(packages[`node_modules/${sdk.name}/node_modules/${name}`].version, version, name);
  }

  copyFileSync('test/consumer/tsconfig.json', join(dir, 'tsconfig.json'));
  for (const ext of ['cts', 'mts']) {
    copyFileSync('test/consumer/index.ts', join(dir, `index.${ext}`));
  }
  for (const tsc of [require.resolve('typescript/bin/tsc'), 'node_modules/typescript/bin/tsc']) {
    run(tsc, '--version');
    run(tsc, '-p', '.');
    run('index.cjs');
    run('index.mjs');
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
