// Join the modules into one self-contained page: dist/tributary.html.
//
// The source uses a small, regular subset of ES modules (named imports and
// exports, no renaming), so joining them is a matter of ordering the files and
// dropping the keywords. Anything outside that subset stops the build.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, relative, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const IMPORT = /^import\s*\{([^}]*)\}\s*from\s*'(\.[^']+)';\n?/gm;

function load(file, seen = new Map()) {
  if (seen.has(file)) return seen;
  const text = readFileSync(file, 'utf8');
  const imports = [];
  const body = text.replace(IMPORT, (_, names, from) => {
    imports.push({ from: resolve(dirname(file), from), names: names.split(',').map((s) => s.trim()).filter(Boolean) });
    return '';
  });
  seen.set(file, null); // hold the place; the real entry goes in after its imports
  for (const i of imports) load(i.from, seen);
  seen.delete(file);
  const exports = [];
  const code = body.replace(/^export (async function\*?|function\*?|class|const|let) (\w+)/gm, (_, kind, name) => {
    exports.push(name);
    return `${kind} ${name}`;
  });
  const left = code.match(/^\s*(import|export)\b.*/m);
  if (left) throw new Error(`${relative(root, file)}: cannot join "${left[0].trim()}"`);
  const top = [...code.matchAll(/^(?:async )?(?:function\*?|class|const|let|var) (\w+)/gm)].map((m) => m[1]);
  seen.set(file, { imports, code: code.trim(), exports, top });
  return seen;
}

function check(modules) {
  const owner = new Map();
  for (const [file, m] of modules) {
    for (const name of m.top) {
      if (owner.has(name)) throw new Error(`${name} is declared in both ${relative(root, owner.get(name))} and ${relative(root, file)}`);
      owner.set(name, file);
    }
    for (const i of m.imports) {
      for (const name of i.names) {
        if (!modules.get(i.from).exports.includes(name)) throw new Error(`${relative(root, file)} imports ${name}, which ${relative(root, i.from)} does not export`);
      }
    }
  }
}

export function build() {
  const all = load(join(root, 'src/web/app.js'));
  check(all);
  const isCore = (file) => file.startsWith(join(root, 'src/core'));
  const show = ([file, m]) => `// ---- ${relative(root, file)} ----\n\n${m.code}`;
  const core = [...all].filter(([f]) => isCore(f));
  const web = [...all].filter(([f]) => !isCore(f));
  const names = core.flatMap(([, m]) => m.exports);
  // The core is one function, so that the page can also run it in a worker
  // made from its own source text.
  const coreScript = `function tributaryCore() {\n'use strict';\n${core.map(show).join('\n\n')}\n\nreturn { ${names.join(', ')} };\n}`;
  const used = names.filter((name) => web.some(([, m]) => m.imports.some((i) => i.names.includes(name))));
  const appScript = `{\n'use strict';\nconst { ${used.join(', ')} } = tributaryCore();\n\n${web.map(show).join('\n\n')}\n}`;
  for (const s of [coreScript, appScript]) if (/<\/script/i.test(s)) throw new Error('a script contains </script');
  const page = readFileSync(join(root, 'src/web/index.html'), 'utf8');
  const css = readFileSync(join(root, 'src/web/style.css'), 'utf8');
  return page
    .replace('/*CSS*/', () => `\n${css}`)
    .replace('/*CORE*/', () => coreScript)
    .replace('/*APP*/', () => appScript);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const html = build();
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'dist/tributary.html'), html);
  console.log(`dist/tributary.html, ${(html.length / 1024).toFixed(0)} KB`);
}
