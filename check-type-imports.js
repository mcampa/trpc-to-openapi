const fs = require('fs');
const path = require('path');
const { builtinModules } = require('module');

const packageJson = require('./package.json');

// Every package a published type declaration imports must be one that users
// of this package have: a dependency, a peer dependency, a Node built-in, or
// the framework an adapter is for (users of that adapter install it). Anything
// else fails to resolve in their type check, or silently becomes `any`.
const FRAMEWORKS = ['express', 'fastify', 'hono', 'koa', 'next'];
const allowed = new Set([
  ...Object.keys(packageJson.dependencies ?? {}),
  ...Object.keys(packageJson.peerDependencies ?? {}),
  ...FRAMEWORKS,
  ...builtinModules,
]);

const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(['"])([^'"]+)\1/g;

const packageName = (specifier) => {
  const parts = specifier.replace(/^node:/, '').split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
};

const declarationFiles = (directoryPath) =>
  fs.readdirSync(directoryPath, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directoryPath, entry.name);
    if (entry.isDirectory()) {
      return declarationFiles(entryPath);
    }
    return /\.d\.(m|c)?ts$/.test(entry.name) ? [entryPath] : [];
  });

const problems = [];
for (const directory of ['dist/cjs', 'dist/esm']) {
  for (const filePath of declarationFiles(path.join(__dirname, directory))) {
    for (const [, , specifier] of fs.readFileSync(filePath, 'utf8').matchAll(SPECIFIER)) {
      if (!specifier.startsWith('.') && !allowed.has(packageName(specifier))) {
        problems.push(`${path.relative(__dirname, filePath)}: imports '${specifier}'`);
      }
    }
  }
}

if (problems.length > 0) {
  console.error(
    'Published type declarations import packages that are not dependencies or peer dependencies:',
  );
  for (const problem of problems) {
    console.error(`  ${problem}`);
  }
  process.exit(1);
}
console.log('Published type declarations only import declared packages.');
