// An invented data set: bus companies over four years.
import { projectSchema, type Project } from './model.ts';
import { rng } from './random.ts';

export function exampleProject(lang: 'en' | 'zh'): Project {
  const zh = lang === 'zh';
  const r = rng(20);
  const z = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const names = zh ? ['东湖', '南山', '西岭', '北港', '江城', '海滨', '青川', '云岭', '平原', '石桥', '松林', '河口', '长湾', '白塔', '金沙', '绿洲', '星光', '银杏', '梧桐', '晨曦', '远山', '临江'] : ['Alder', 'Birch', 'Cedar', 'Dover', 'Elm', 'Fern', 'Glen', 'Hazel', 'Iris', 'Juniper', 'Kestrel', 'Laurel', 'Maple', 'North', 'Oak', 'Poplar', 'Quay', 'Rowan', 'Stone', 'Tide', 'Union', 'Vale'];
  const firms = names.map((n) => ({ n: zh ? `${n}公交` : `${n} Buses`, size: Math.exp(5 + 0.55 * z()), skill: Math.max(0.55, 1 - Math.abs(0.17 * z())), density: Math.round(25 + 60 * r()), hills: Math.round(100 * r()) / 10 }));
  const cols = zh ? ['公司', '年份', '司机', '车辆', '燃油', '客运量', '准点班次', '碳排放', '人口密度', '坡度'] : ['Company', 'Year', 'Drivers', 'Buses', 'Fuel', 'Passengers', 'Trips on time', 'CO2', 'Density', 'Hills'];
  const values: (string | number)[][] = cols.map(() => []);
  for (let t = 0; t < 4; t++)
    for (const f of firms) {
      const drivers = f.size * Math.exp(0.1 * z());
      const buses = 0.42 * f.size * Math.exp(0.12 * z());
      const fuel = 3.1 * f.size * Math.exp(0.1 * z() + 0.02 * (f.hills - 5));
      const e = Math.min(1, f.skill * Math.exp(0.015 * t + 0.04 * z()));
      const out = 1.025 ** t * e * drivers ** 0.42 * buses ** 0.3 * fuel ** 0.24 * Math.exp(0.004 * (f.density - 55));
      const row = [f.n, 2021 + t, Math.round(drivers), Math.round(buses), Math.round(fuel * 10) / 10, Math.round(100 * out) / 10, Math.round(62 * out ** 0.97 * Math.exp(0.07 * z())), Math.round(26 * fuel * (1.6 - 0.6 * e) * Math.exp(0.05 * z())) / 10, f.density + t, f.hills];
      row.forEach((v, i) => values[i].push(v));
    }
  return projectSchema.parse({
    app: 'effismith',
    name: zh ? '示例：公交公司的效率' : 'Example: efficiency of bus companies',
    notes: zh ? '虚构数据，仅用于演示。' : 'Invented data, for demonstration only.',
    data: { source: zh ? '示例数据.csv' : 'example.csv', columns: cols.map((name, i) => ({ name, values: values[i] })) },
    roles: { unit: cols[0], period: cols[1], inputs: cols.slice(2, 5), outputs: cols.slice(5, 7), bads: [], env: cols.slice(8, 10) },
  });
}
