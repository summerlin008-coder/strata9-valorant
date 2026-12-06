#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const errors = [];
const requireDist = process.argv.includes('--require-dist');

// 1. Verify zero licensed GRID files or real .env secrets tracked in git (NUL-delimited)
try {
  const raw = execFileSync('git', ['ls-files', '-z'], { cwd: root });
  const tracked = raw.toString('utf8').split('\0').filter(Boolean);

  for (const file of tracked) {
    if (
      /\.(zst|jsonl|parquet|sqlite|duckdb)$/i.test(file) ||
      file.includes('stl-hackathon-2026-grid-starter')
    ) {
      errors.push(`Licensed GRID file tracked in git: ${file}`);
    }
    if (/^\.env($|\.)/.test(path.basename(file)) && path.basename(file) !== '.env.example') {
      errors.push(`Secret environment file tracked in git: ${file}`);
    }
  }
} catch (err) {
  errors.push(`Failed to inspect git ls-files -z: ${err.message}`);
}

// 2. Verify required governance, design & provenance files exist
for (const reqFile of ['DESIGN.md', '.env.example', 'README.md', 'AI_SHOWCASE.md']) {
  if (!fs.existsSync(path.join(root, reqFile))) {
    errors.push(`Missing required repository artifact: ${reqFile}`);
  }
}

// 3. Static check of sampleData.ts provenance guard (runtime coverage verified by Vitest sampleData.test.ts)
const samplePath = path.join(root, 'src/engine/sampleData.ts');
if (!fs.existsSync(samplePath)) {
  errors.push('Missing required built-in preview module: src/engine/sampleData.ts');
} else {
  const sampleText = fs.readFileSync(samplePath, 'utf8');
  if (sampleText.includes("'grid-real'") || sampleText.includes('"grid-real"')) {
    errors.push('src/engine/sampleData.ts must never tag synthetic previews as grid-real');
  }
  if (!/export const BUILTIN_SERIES\b/.test(sampleText)) {
    errors.push('Missing BUILTIN_SERIES export in src/engine/sampleData.ts');
  }
}

// 4. Scan src/, scripts/, config/docs, and dist/ (if built) for leaked secrets or placeholder slop
const scanFiles = [];
function walk(dir, targetArr, skipDirs = new Set(['node_modules', 'dist', '.git'])) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skipDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, targetArr, skipDirs);
    else if (
      /\.(ts|tsx|css|md|mjs|js|html)$/i.test(entry.name) &&
      entry.name !== 'verify_truth.mjs'
    ) {
      targetArr.push(full);
    }
  }
}
walk(path.join(root, 'src'), scanFiles);
walk(path.join(root, 'scripts'), scanFiles);
for (const topFile of [
  'README.md',
  'AI_SHOWCASE.md',
  'DESIGN.md',
  '.env.example',
  'index.html',
  'vite.config.ts',
  'vitest.config.ts',
  'package.json',
]) {
  scanFiles.push(path.join(root, topFile));
}

const secretPatterns = [
  /sk-[A-Za-z0-9]{20,}/,
  /AIza[0-9A-Za-z_-]{30,}/,
  /ghp_[A-Za-z0-9]{25,}/,
  /BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY/,
];
const slopPatterns = [
  /\bLorem ipsum\b/i,
  /\bfake_tx\b/i,
  /\bmock_signature\b/i,
  /\bTODO_PLACEHOLDER\b/,
  /\bTBD\b/,
];

for (const f of scanFiles) {
  if (!fs.existsSync(f)) continue;
  const content = fs.readFileSync(f, 'utf8');
  const rel = path.relative(root, f);
  for (const pat of secretPatterns) {
    if (pat.test(content)) {
      errors.push(`Potential secret pattern (${pat}) detected in ${rel}`);
    }
  }
  for (const pat of slopPatterns) {
    if (pat.test(content)) {
      errors.push(`Placeholder text (${pat}) detected in ${rel}`);
    }
  }
}

// 5. Scan ALL files in built dist/ BEFORE extension filtering (required when --require-dist is passed)
const distDir = path.join(root, 'dist');
const distAllFiles = [];
function isContainedInsideDist(resolvedFile) {
  const rel = path.relative(distDir, resolvedFile);
  return Boolean(rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}
function walkAllFiles(dir, targetArr) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      errors.push(`Symlink not allowed in dist/: ${path.relative(root, full)}`);
      continue;
    }
    if (entry.isDirectory()) {
      walkAllFiles(full, targetArr);
    } else {
      targetArr.push(full);
    }
  }
}
if (fs.existsSync(distDir)) {
  if (fs.lstatSync(distDir).isSymbolicLink()) {
    errors.push('Symlinked dist/ root directory is not allowed');
  } else {
    walkAllFiles(distDir, distAllFiles);
  }
}

const allowedDistExtensions = /\.(html|js|mjs|css|png|jpg|jpeg|webp|svg|ico|woff2?|json|txt)$/i;
for (const f of distAllFiles) {
  const rel = path.relative(root, f);
  const base = path.basename(f);
  if (!fs.statSync(f).isFile()) {
    errors.push(`Non-regular file inside dist/: ${rel}`);
    continue;
  }
  if (
    /\.(zst|jsonl|parquet|sqlite|duckdb)$/i.test(base) ||
    /^\.env($|\.)/i.test(base) ||
    /\.env$/i.test(base) ||
    rel.includes('stl-hackathon-2026-grid-starter')
  ) {
    errors.push(`Disallowed licensed/secret artifact in dist/: ${rel}`);
    continue;
  }
  if (!allowedDistExtensions.test(base)) {
    errors.push(`Unexpected unallowlisted artifact extension in dist/: ${rel}`);
    continue;
  }
  if (/\.(png|jpg|jpeg|webp|ico|woff2?)$/i.test(base)) continue;
  const content = fs.readFileSync(f, 'utf8');
  for (const pat of secretPatterns) {
    if (pat.test(content)) {
      errors.push(`Built artifact secret pattern (${pat}) detected in ${rel}`);
    }
  }
  for (const pat of slopPatterns.slice(0, 4)) {
    if (pat.test(content)) {
      errors.push(`Built artifact placeholder text (${pat}) detected in ${rel}`);
    }
  }
}

if (requireDist) {
  if (distAllFiles.length === 0) {
    errors.push('Built dist/ output is missing or empty while --require-dist was set');
  } else {
    const distIndex = path.join(distDir, 'index.html');
    if (!fs.existsSync(distIndex) || !fs.statSync(distIndex).isFile()) {
      errors.push('Built dist/index.html is missing');
    } else {
      const indexHtml = fs.readFileSync(distIndex, 'utf8');
      const assetRefs = [...indexHtml.matchAll(/(?:src|href)=["'][^"']*\/?(assets\/[^"']+)["']/g)].map(
        (m) => m[1]
      );
      const jsRefs = new Set(assetRefs.filter((r) => /\.js$/i.test(r)));
      const cssRefs = new Set(assetRefs.filter((r) => /\.css$/i.test(r)));
      if (jsRefs.size === 0 || cssRefs.size === 0) {
        errors.push(
          `Built dist/index.html missing required JS (${jsRefs.size}) or CSS (${cssRefs.size}) bundle refs`
        );
      }
      const inventoriedSet = new Set(distAllFiles.map((f) => path.resolve(f)));
      for (const relAsset of assetRefs) {
        const assetPath = path.resolve(distDir, relAsset);
        if (!isContainedInsideDist(assetPath) || !inventoriedSet.has(assetPath)) {
          errors.push(`Built dist/index.html references uninventoried or escaping asset: ${relAsset}`);
        }
      }
      // Verify worker bundle emitted cleanly under dist/assets/ AND referenced inside entry JS bundle
      let totalReferencedWorkers = 0;
      for (const relJs of jsRefs) {
        const jsPath = path.resolve(distDir, relJs);
        if (isContainedInsideDist(jsPath) && inventoriedSet.has(jsPath)) {
          const jsSrc = fs.readFileSync(jsPath, 'utf8');
          const referencedWorkers = [
            ...jsSrc.matchAll(/["']((?:\.?\/|assets\/)?gridParse\.worker-[A-Za-z0-9_-]+\.js)["']/g),
          ].map((m) => m[1]);
          for (const rawRef of referencedWorkers) {
            totalReferencedWorkers++;
            const wPath = rawRef.startsWith('assets/')
              ? path.resolve(distDir, rawRef)
              : path.resolve(path.dirname(jsPath), rawRef);
            if (!isContainedInsideDist(wPath) || !inventoriedSet.has(wPath)) {
              errors.push(`Built ${relJs} references missing or escaping worker bundle: ${rawRef}`);
            }
          }
        }
      }
      if (totalReferencedWorkers === 0) {
        errors.push('Built JS entry bundle references zero emitted gridParse.worker-*.js worker bundles');
      }
    }
    for (const reqMap of ['maps/ascent.png', 'maps/haven.png']) {
      const mapPath = path.join(distDir, reqMap);
      if (!fs.existsSync(mapPath) || !fs.statSync(mapPath).isFile()) {
        errors.push(`Built dist/ missing required map blueprint: ${reqMap}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error('verify:truth FAILED:\n' + errors.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}

console.log(
  `OK: verify:truth passed (${scanFiles.length} source/config/doc files + ${distAllFiles.length} dist artifacts checked, zero tracked .zst/.env secrets).`
);
