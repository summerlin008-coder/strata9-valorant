import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { parseRealGridSeries } from '../src/engine/realGridParser';
import { loadNodeWalkabilityMask } from './pngWalkMaskNode';

interface WorkerJob {
  canonicalDataDir: string;
  feedAbs: string;
  supAbs: string | null;
  gameNumber: number;
  mapsDir: string;
  tournament: string;
  stage?: string;
  date?: string;
  patch?: string;
  maxFileBytes: number;
  maxDecodedBytes: number;
}

/**
 * Validates and reads a regular file residing under a stationary trusted `canonicalRootDir`.
 * Opens with `O_NOFOLLOW` to reject leaf symlinks, checks `realpath` containment and matching
 * `(dev, ino)` across `lstat`/`fstat`, and reads strictly from the validated file descriptor.
 */
const isCanonicalSubpath = (realRoot: string, realFile: string): boolean => {
  const rel = path.relative(realRoot, realFile);
  return (
    rel.length > 0 &&
    rel !== '..' &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel)
  );
};

export function readContainedRegularFile(
  canonicalRootDir: string,
  candidatePath: string,
  maxBytes: number
): Uint8Array {
  const realRoot = fs.realpathSync(canonicalRootDir);
  const realFile = fs.realpathSync(candidatePath);
  if (!isCanonicalSubpath(realRoot, realFile)) {
    throw new Error(`Security violation: path resolves outside STL_DATA_DIR (${candidatePath})`);
  }
  const preLstat = fs.lstatSync(candidatePath);
  if (preLstat.isSymbolicLink()) {
    throw new Error(`Security violation: symlink leaf rejected (${candidatePath})`);
  }
  if (!preLstat.isFile()) {
    throw new Error(`Security violation: not a regular file (${candidatePath})`);
  }
  const flags =
    fs.constants.O_RDONLY |
    (fs.constants.O_NOFOLLOW ?? 0) |
    (fs.constants.O_NONBLOCK ?? 0);
  const fd = fs.openSync(realFile, flags);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) {
      throw new Error(`Security violation: not a regular file (${candidatePath})`);
    }
    if (stat.dev !== preLstat.dev || stat.ino !== preLstat.ino) {
      throw new Error(`Security violation: file changed during open (${candidatePath})`);
    }
    if (stat.size > maxBytes) {
      throw new Error(`File exceeds ${maxBytes} byte limit (${candidatePath})`);
    }
    const postReal = fs.realpathSync(candidatePath);
    if (!isCanonicalSubpath(realRoot, postReal) || postReal !== realFile) {
      throw new Error(`Security violation: canonical path drifted during read (${candidatePath})`);
    }
    const buf = Buffer.allocUnsafe(stat.size);
    let offset = 0;
    while (offset < stat.size) {
      const readNow = fs.readSync(fd, buf, offset, stat.size - offset, offset);
      if (readNow <= 0) break;
      offset += readNow;
    }
    if (offset !== stat.size) {
      throw new Error(`Unexpected EOF reading ${candidatePath}: read ${offset} of ${stat.size} bytes`);
    }
    return new Uint8Array(buf.buffer, buf.byteOffset, offset);
  } finally {
    fs.closeSync(fd);
  }
}

if (parentPort && workerData) {
  const job = workerData as WorkerJob;
  try {
    const feedBytes = readContainedRegularFile(job.canonicalDataDir, job.feedAbs, job.maxFileBytes);
    let supBytes: Uint8Array | null = null;
    if (job.supAbs) {
      try {
        supBytes = readContainedRegularFile(job.canonicalDataDir, job.supAbs, job.maxFileBytes);
      } catch (err: any) {
        if (!err || (err.code !== 'ENOENT' && err.code !== 'ENOTDIR')) {
          throw err;
        }
      }
    }

    const parsed = parseRealGridSeries(feedBytes, {
      gameNumber: job.gameNumber,
      supplementInput: supBytes,
      tournament: job.tournament,
      stage: job.stage,
      date: job.date,
      patch: job.patch,
      maxDecodedBytes: job.maxDecodedBytes,
      getWalkMask: (mId) => loadNodeWalkabilityMask(mId, job.mapsDir),
    });
    const jsonText = JSON.stringify(parsed);
    parentPort.postMessage({ ok: true, series: parsed, jsonText });
  } catch (err) {
    parentPort.postMessage({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
