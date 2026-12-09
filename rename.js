const fs = require('fs');
const path = require('path');

const baseDirectoryPath = path.join(__dirname, 'dist/esm');

// The ESM build is emitted as `.js` and `.d.ts`. Node and TypeScript only read
// it as ESM with the `.mjs` and `.d.mts` extensions, so rename each file and
// point its relative imports at the renamed files. TypeScript resolves an
// import of `./x.mjs` to the declaration file `./x.d.mts`.
const RENAMES = [
  { from: '.d.ts', to: '.d.mts' },
  { from: '.js', to: '.mjs' },
];

// Function to append .mjs to relative module imports and then rename the file
function modifyFileExtensions(filePath, rename) {
  const data = fs.readFileSync(filePath, 'utf8');
  const modifiedData = data.replace(/from\s+['"]((?:\.\/|\.\.\/)[^'"]+)['"]/g, (match, p1) => {
    // Skip modification if the import statement already ends with .mjs or is a URL
    if (p1.endsWith('.mjs') || p1.startsWith('http:') || p1.startsWith('https:')) {
      return match;
    }
    // Check if the path refers to a directory's index file
    const fullPath = path.resolve(path.dirname(filePath), p1);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isDirectory()) {
      return `from '${p1}/index.mjs'`;
    }
    return `from '${p1}.mjs'`;
  });

  fs.writeFileSync(filePath, modifiedData, 'utf8');

  const newFilePath = filePath.slice(0, -rename.from.length) + rename.to;
  fs.renameSync(filePath, newFilePath);
}

// Recursive function to process all .js and .d.ts files in a directory
function processDirectory(directoryPath) {
  for (const entry of fs.readdirSync(directoryPath, { withFileTypes: true })) {
    const fullPath = path.join(directoryPath, entry.name);
    if (entry.isDirectory()) {
      processDirectory(fullPath);
      continue;
    }
    const rename = entry.isFile() && RENAMES.find(({ from }) => entry.name.endsWith(from));
    if (rename) {
      modifyFileExtensions(fullPath, rename);
    }
  }
}

// Start the processing with the base directory
processDirectory(baseDirectoryPath);
