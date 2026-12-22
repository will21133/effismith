// Results that follow the project: one worker for each kind of result, restarted when a newer question arrives.
import { useEffect, useRef, useState } from 'react';
import type { Project } from '../../core/model.ts';
import type { Answers, Reply, What } from './worker.ts';

export interface Computed<T> {
  value: T | null;
  error: { message: string; zh?: string } | null;
  running: boolean;
  progress: number | null;
}
/** What a result depends on; names and notes do not matter. */
const keyOf = (p: Project, what: What) => JSON.stringify([what, p.roles, p.options, p.omit]);
const seen = new WeakMap<object, Map<string, unknown>>();

export function run<K extends What>(p: Project, what: K, progress?: (f: number) => void): { result: Promise<Answers[K]>; stop: () => void } {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const result = new Promise<Answers[K]>((ok, fail) => {
    w.onmessage = (e: MessageEvent<Reply>) => {
      const r = e.data;
      if ('done' in r) return progress?.(r.done / r.of);
      w.terminate();
      if (r.ok) ok(r.value as Answers[K]);
      else fail({ message: r.en, zh: r.zh });
    };
    w.onerror = (e) => (w.terminate(), fail({ message: e.message || 'The calculation stopped unexpectedly.' }));
    w.postMessage({ id: 1, what, p });
  });
  return { result, stop: () => w.terminate() };
}

export function useResult<K extends What>(p: Project, what: K, on = true): Computed<Answers[K]> {
  const key = keyOf(p, what);
  const memo = p.data ? (seen.get(p.data) ?? seen.set(p.data, new Map()).get(p.data)!) : null;
  const [st, setSt] = useState<{ key: string; data: unknown; value: Answers[K] | null; error: Computed<unknown>['error'] } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const latest = useRef('');
  latest.current = key;
  useEffect(() => {
    if (!on || !p.data) return;
    const old = memo!.get(key) as Answers[K] | undefined;
    if (old) return setSt({ key, data: p.data, value: old, error: null });
    setProgress(null);
    const job = run(p, what, (f) => latest.current === key && setProgress(f));
    const data = p.data;
    job.result.then(
      (value) => {
        memo!.set(key, value);
        if (memo!.size > 24) memo!.delete(memo!.keys().next().value!);
        if (latest.current === key) (setSt({ key, data, value, error: null }), setProgress(null));
      },
      (error) => latest.current === key && setSt({ key, data, value: null, error }),
    );
    return job.stop;
    // The key stands for everything in the project that matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, p.data, on]);
  const fresh = st && st.key === key && st.data === p.data;
  return { value: fresh ? st.value : null, error: fresh ? st.error : null, running: on && !!p.data && !fresh, progress: fresh ? null : progress };
}
