import { parseGridInput } from '../engine/gridParser';
import type { WalkabilityMask } from '../engine/losEngine';
import {
  classifyJsonlFeedBytes,
  DEFAULT_MAX_DECODED_BYTES,
  DEFAULT_MAX_LINE_BYTES,
  parseRealGridSeries,
  peekGridMapId,
  validateDecodedLineBounds,
} from '../engine/realGridParser';
import type { MapId, MatchSeries } from '../types/telemetry';

export interface GridWorkerStartMessage {
  type: 'start';
  id: number;
  feedBytes: Uint8Array;
  supBytes: Uint8Array | null;
  isZst: boolean;
  gameNumber: number;
  walkMasks: Partial<Record<MapId, WalkabilityMask>>;
}

export interface GridWorkerMaskReplyMessage {
  type: 'mask-reply';
  id: number;
  mapId: MapId;
  mask: WalkabilityMask | null;
}

export type GridWorkerInMessage = GridWorkerStartMessage | GridWorkerMaskReplyMessage;

export type GridWorkerOutMessage =
  | { type: 'need-mask'; id: number; mapId: MapId }
  | { type: 'done'; id: number; series?: MatchSeries; parserBranch?: 'official' | 'compact' }
  | { type: 'error'; id: number; error: string };

const pendingMaskResolvers = new Map<string, (mask: WalkabilityMask | null) => void>();

function requestMaskFromMainThread(id: number, mapId: MapId): Promise<WalkabilityMask | null> {
  return new Promise((resolve) => {
    const key = `${id}:${mapId}`;
    pendingMaskResolvers.set(key, resolve);
    const msg: GridWorkerOutMessage = { type: 'need-mask', id, mapId };
    self.postMessage(msg);
  });
}

self.onmessage = async (ev: MessageEvent<GridWorkerInMessage>) => {
  const data = ev.data;
  if (data.type === 'mask-reply') {
    const key = `${data.id}:${data.mapId}`;
    const resolve = pendingMaskResolvers.get(key);
    if (resolve) {
      pendingMaskResolvers.delete(key);
      resolve(data.mask);
    }
    return;
  }

  const { id, feedBytes, supBytes, isZst, gameNumber, walkMasks } = data;
  try {
    const localMasks: Partial<Record<MapId, WalkabilityMask | null>> = { ...walkMasks };
    const sharedBudget = {
      usedBytes: 0,
      maxBytes: DEFAULT_MAX_DECODED_BYTES,
      maxLineBytes: DEFAULT_MAX_LINE_BYTES,
    };
    let isOfficialGrid = isZst;

    if (!isZst) {
      isOfficialGrid =
        classifyJsonlFeedBytes(feedBytes, DEFAULT_MAX_DECODED_BYTES, sharedBudget) ===
        'official';
    }

    if (isOfficialGrid) {
      const detectedMap = peekGridMapId(
        feedBytes,
        gameNumber,
        DEFAULT_MAX_DECODED_BYTES,
        sharedBudget
      );
      if (detectedMap && !(detectedMap in localMasks)) {
        localMasks[detectedMap] = await requestMaskFromMainThread(id, detectedMap);
      }
      const loaded = parseRealGridSeries(feedBytes, {
        gameNumber,
        supplementInput: supBytes,
        tournament: 'Uploaded Official GRID Series',
        sharedBudget,
        getWalkMask: (mId) => localMasks[mId] ?? null,
      });
      const doneMsg: GridWorkerOutMessage = {
        type: 'done',
        id,
        series: loaded,
        parserBranch: 'official',
      };
      self.postMessage(doneMsg);
      return;
    }

    validateDecodedLineBounds(feedBytes, sharedBudget);
    const text = new TextDecoder('utf-8').decode(feedBytes);
    const fallback = parseGridInput(text);
    const doneMsg: GridWorkerOutMessage = {
      type: 'done',
      id,
      series: fallback.series.rounds.length > 0 ? fallback.series : undefined,
      parserBranch: 'compact',
    };
    self.postMessage(doneMsg);
  } catch (err) {
    const errMsg: GridWorkerOutMessage = {
      type: 'error',
      id,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(errMsg);
  }
};
