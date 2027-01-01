import { setFlagsFromString } from 'node:v8';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

/** Node can run TypeScript by itself, but every process then takes its time to load what strips the types. Here that is done once for each version of a file, and kept in `.cache`. */
const home = new URL('../.cache/js/', import.meta.url), root = new URL('../', import.meta.url).href;
if (registerHooks && stripTypeScriptTypes) {
  mkdirSync(home, { recursive: true });
  registerHooks({
    load(url, context, next) {
      if (!url.startsWith(root) || !url.endsWith('.ts') || url.includes('/node_modules/')) return next(url, context);
      const text = readFileSync(fileURLToPath(url), 'utf8'), file = new URL(createHash('sha1').update(process.version).update(text).digest('hex'), home); let source;
      try { source = readFileSync(file, 'utf8'); } catch { const warn = process.emitWarning; process.emitWarning = () => {}; source = stripTypeScriptTypes(text); process.emitWarning = warn; try { const own = new URL(`${file.href}.${process.pid}`); writeFileSync(own, source); renameSync(own, file); } catch { /* then it is done again next time */ } }
      return { format: 'module', source, shortCircuit: true };
    },
  });
}

// One step of a machine is one very long function. Left alone, V8 compiles it at full strength again and again in every process, which costs more than it gives back in runs as short as these.
setFlagsFromString('--max-optimized-bytecode-size=30000');
