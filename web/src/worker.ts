// Calculations run here so that the interface stays responsive.
import type { Project } from '../../core/model.ts';
import { efficiency, explain, prepare, productivity, threeStage, type Efficiency, type Explained, type Prepared, type Productivity, type ThreeStage } from '../../core/analysis.ts';

export type What = 'check' | 'efficiency' | 'productivity' | 'explain' | 'three';
export interface Answers {
  check: Prepared;
  efficiency: Efficiency;
  productivity: Productivity;
  explain: Explained;
  three: ThreeStage;
}
export type Reply = { id: number; ok: true; value: unknown } | { id: number; ok: false; en: string; zh?: string } | { id: number; done: number; of: number };
const post = (r: Reply) => (self as unknown as { postMessage: (x: Reply) => void }).postMessage(r);

self.onmessage = (e: MessageEvent<{ id: number; what: What; p: Project }>) => {
  const { id, what, p } = e.data;
  try {
    const value = what === 'check' ? prepare(p) : what === 'efficiency' ? efficiency(p, undefined, (done, of) => post({ id, done, of })) : what === 'productivity' ? productivity(p) : what === 'explain' ? explain(p) : threeStage(p);
    post({ id, ok: true, value });
  } catch (err) {
    const x = err as { message?: string; zh?: string };
    post({ id, ok: false, en: x.message ?? String(err), zh: x.zh });
  }
};
