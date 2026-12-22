// Calculations run here so that the interface stays responsive.
import type { Project } from '../../core/model.ts';
import { compareModels, efficiency, explain, prepare, productivity, threeStage, type Comparison, type Efficiency, type Explained, type Variant, type Prepared, type Productivity, type ThreeStage } from '../../core/analysis.ts';

export type What = 'check' | 'efficiency' | 'productivity' | 'explain' | 'three' | 'compare';
/** The usual alternatives; the one that is chosen already is left out. */
export const VARIANTS = (p: Project): Variant[] => {
  const o = p.options;
  const l: Variant[] = [
    { measure: 'radial', orientation: 'in', rts: 'vrs', super: false },
    { measure: 'radial', orientation: 'in', rts: 'crs', super: false },
    { measure: 'radial', orientation: 'out', rts: 'vrs', super: false },
    { measure: 'sbm', orientation: 'non', rts: 'vrs', super: false },
    { measure: 'sbm', orientation: 'non', rts: 'crs', super: false },
    ...(p.roles.bads.length ? [{ measure: 'ddf' as const, orientation: 'out' as const, rts: 'crs' as const, super: false }] : []),
  ];
  return l.filter((v) => !(v.measure === o.measure && v.orientation === o.orientation && v.rts === o.rts && v.super === o.super));
};
export interface Answers {
  check: Prepared;
  efficiency: Efficiency;
  productivity: Productivity;
  explain: Explained;
  three: ThreeStage;
  compare: Comparison;
}
export type Reply = { id: number; ok: true; value: unknown } | { id: number; ok: false; en: string; zh?: string } | { id: number; done: number; of: number };
const post = (r: Reply) => (self as unknown as { postMessage: (x: Reply) => void }).postMessage(r);

self.onmessage = (e: MessageEvent<{ id: number; what: What; p: Project }>) => {
  const { id, what, p } = e.data;
  try {
    const value = what === 'check' ? prepare(p) : what === 'efficiency' ? efficiency(p, undefined, (done, of) => post({ id, done, of })) : what === 'productivity' ? productivity(p) : what === 'explain' ? explain(p) : what === 'compare' ? compareModels(p, VARIANTS(p)) : threeStage(p);
    post({ id, ok: true, value });
  } catch (err) {
    const x = err as { message?: string; zh?: string };
    post({ id, ok: false, en: x.message ?? String(err), zh: x.zh });
  }
};
