/// <reference lib="webworker" />
import { runBatch, type SimOptions } from './sim';
import type { TuneState } from './store';

self.onmessage = (ev: MessageEvent<{ tune: TuneState; opt: SimOptions }>) => {
  try {
    const res = runBatch(ev.data.tune, ev.data.opt, (done, total) => self.postMessage({ type: 'progress', done, total }));
    self.postMessage({ type: 'done', result: res });
  } catch (e) {
    self.postMessage({ type: 'error', message: String((e as Error)?.message ?? e) });
  }
};
