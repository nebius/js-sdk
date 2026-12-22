const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { dependencies } = require('../package.json');

const mode = process.argv[2];
if (!['earliest', 'locked', 'latest'].includes(mode)) {
  throw new Error('Usage: npm run test:dependencies -- earliest|locked|latest');
}

function npm(...args) {
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], { stdio: 'inherit' });
}

// Start from the same build tools in every mode. Only vary runtime dependencies.
npm('ci', '--include=dev');
const { minVersion, satisfies } = require('semver');
const names = Object.keys(dependencies);
if (mode === 'earliest') {
  npm(
    'install',
    '--no-save',
    '--no-audit',
    ...names.map((name) => `${name}@${minVersion(dependencies[name])}`),
  );
} else if (mode === 'latest') {
  npm('update', '--no-save', ...names);
}

for (const name of names) {
  const { version } = require(`../node_modules/${name}/package.json`);
  console.log(`${mode}: ${name}@${version}`);
  assert(
    satisfies(version, dependencies[name]),
    `${name}@${version} is outside ${dependencies[name]}`,
  );
  if (mode === 'earliest') assert.equal(version, minVersion(dependencies[name]).version, name);
}

npm('run', 'build');
npm('run', 'test:noserver', '--', '--runInBand');
npm('run', 'test:builds', '--', '--runInBand');
npm('run', 'test:consumer');
