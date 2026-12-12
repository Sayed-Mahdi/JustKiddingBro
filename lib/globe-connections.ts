export type Vector = [number, number, number];
export type Connection = { from: string; to: string; started: number };

// Seconds for each step: dot, arrow in flight, ripple and rest, fade.
const steps = { dot:.7,flight:2.4,rest:1.9,fade:1.4 };
export const connectionLife = steps.dot+steps.flight+steps.rest+steps.fade;
const spacing = 3;
const ease = (value: number) => value<.5 ? 2*value*value : 1-(2-2*value)**2/2;
const clamp = (value: number) => Math.max(0,Math.min(1,value));

export function stage({ started }: Connection, clock: number) {
  const age = clock-started;
  const landed = age-steps.dot-steps.flight;
  return { dot:clamp(age/.35),reach:ease(clamp((age-steps.dot)/steps.flight)),ripple:landed>0 && landed<steps.rest ? landed/steps.rest : null,
    fade:1-clamp((landed-steps.rest)/steps.fade) };
}

export function arc(a: Vector, b: Vector): Vector[] {
  const angle = Math.acos(Math.max(-1,Math.min(1,a[0]*b[0]+a[1]*b[1]+a[2]*b[2])));
  if (Math.sin(angle)<.001) return [];
  return Array.from({ length:65 },(_,index): Vector => {
    const t = index/64;
    const height = 1+Math.min(.34,.05+.16*angle)*Math.sin(Math.PI*t);
    const first = height*Math.sin((1-t)*angle)/Math.sin(angle), second = height*Math.sin(t*angle)/Math.sin(angle);
    return [first*a[0]+second*b[0],first*a[1]+second*b[1],first*a[2]+second*b[2]];
  });
}

// Keeps at most three connections, preferring countries that face the viewer and were not just used.
export function advance(current: Connection[], clock: number, codes: string[], facing: (code: string) => number): Connection[] {
  const live = current.filter(item => clock-item.started<connectionLife && codes.includes(item.from) && codes.includes(item.to));
  const newest = live.at(-1);
  if (codes.length<2 || live.length>=3 || newest && clock-newest.started<spacing) return live.length === current.length ? current : live;
  const used = new Set(live.flatMap(item => [item.from,item.to]));
  const free = codes.filter(code => !used.has(code));
  const pool = (free.length>=2 ? free : live.length ? [] : codes).map(code => ({ code,rank:(facing(code)>.25 ? 1 : 0)+Math.random() })).sort((x,y) => y.rank-x.rank);
  return pool.length<2 ? live : [...live,{ from:pool[0].code,to:pool[1].code,started:clock }];
}
