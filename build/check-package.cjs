'use strict';
// Stops the build when a script the page imports is missing from the package. The packaging tool leaves
// out folders called "examples", which is where three.js keeps some of its modules.
const path = require('node:path');
const asar = require('@electron/asar');

module.exports = async ({ appOutDir }) => {
  const file = path.join(appOutDir, 'resources', 'app.asar');
  const packed = new Set(asar.listPackage(file).map((f) => f.replaceAll('\\', '/').replace(/^\//, '')));
  const read = (name) => asar.extractFile(file, path.normalize(name)).toString('utf8');
  const { imports } = JSON.parse(/<script type="importmap">(.*?)<\/script>/s.exec(read('src/index.html'))[1]);
  const locate = (from, spec) => {
    if (spec.startsWith('.')) return path.posix.join(path.posix.dirname(from), spec);
    const key = Object.keys(imports).filter((k) => spec === k || (k.endsWith('/') && spec.startsWith(k)))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) throw new Error(`${from} imports unknown module ${spec}`);
    return path.posix.join('src', imports[key] + spec.slice(key.length));
  };
  const seen = new Set();
  const visit = (name, from) => {
    if (seen.has(name)) return;
    seen.add(name);
    if (!packed.has(name)) throw new Error(`Missing from the package: ${name}, needed by ${from}`);
    if (name.endsWith('murugan-model.js')) return;   // data only
    for (const m of read(name).matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      visit(locate(name, m[1] || m[2]), name);
    }
  };
  visit('src/main.js', 'src/index.html');
  for (const { id } of JSON.parse(read('src/characters.json'))) {
    if (!packed.has(`assets/characters/${id}.png`)) throw new Error(`Missing picture for character ${id}`);
  }
  console.log(`  • package check passed: ${seen.size} page scripts`);
};
