/**
 * Analysis Web Worker. Runs the pipeline (pure TS) and posts
 * the result back. The UI thread never does DSP.
 */

import { analyze, analyzeHighQuality, type ExternalInputs } from './pipeline';
import { HQ_YIN, trackPitchYin } from './pitch';
import type { AnalysisResult, InputSource } from './types';

export interface AnalyzeRequest {
  type: 'analyze';
  id: number;
  samples: Float32Array;
  sampleRate: number;
  source: InputSource;
  /** 'high' = slower, more careful pass. */
  quality: 'normal' | 'high';
}

export type WorkerResponse =
  | { type: 'progress'; id: number; stage: string }
  | { type: 'result'; id: number; result: AnalysisResult }
  | { type: 'error'; id: number; message: string };

// The project compiles against lib.dom; describe just the worker scope we use.
interface WorkerScope {
  postMessage(message: WorkerResponse, transfer: Transferable[]): void;
  addEventListener(type: 'message', listener: (e: MessageEvent<AnalyzeRequest>) => void): void;
}
const ctx = self as unknown as WorkerScope;

function post(msg: WorkerResponse, transfer: Transferable[] = []): void {
  ctx.postMessage(msg, transfer);
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function run(req: AnalyzeRequest): Promise<void> {
  const { id, samples, sampleRate } = req;
  const progress = (stage: string): void => post({ type: 'progress', id, stage });

  progress('Tracking pitch…');
  const pitch = trackPitchYin(samples, sampleRate, req.quality === 'high' ? HQ_YIN : {});
  const ext: ExternalInputs = { pitch };

  progress(req.quality === 'high' ? 'High quality: comparing note readings…' : 'Notes, chords, key, tempo…');
  const result =
    req.quality === 'high'
      ? analyzeHighQuality(samples, sampleRate, ext, { source: req.source })
      : analyze(samples, sampleRate, ext, { source: req.source });
  post({ type: 'result', id, result });
}

ctx.addEventListener('message', (e: MessageEvent<AnalyzeRequest>) => {
  const req = e.data;
  if (req.type !== 'analyze') return;
  run(req).catch((err: unknown) => post({ type: 'error', id: req.id, message: errMsg(err) }));
});
