export type Vector = [number, number, number];
// `flight` is how many seconds the arrow takes. Spirals travel further, so they take longer.
export type Link = { from: string; to: string; flight?: number };
export type Connection = Link & { started: number };

// Seconds for each step: dot, arrow in flight, ripple and rest, fade.
const steps = { dot:.7,flight:2.4,rest:1.9,fade:1.4 };
const life = ({ flight=steps.flight }: Link) => steps.dot+flight+steps.rest+steps.fade;
const spacing = 3;
const ease = (value: number) => value<.5 ? 2*value*value : 1-(2-2*value)**2/2;
const clamp = (value: number) => Math.max(0,Math.min(1,value));

export function stage({ started,flight=steps.flight }: Connection, clock: number) {
  const age = clock-started;
  const landed = age-steps.dot-flight;
  return { dot:clamp(age/.35),reach:ease(clamp((age-steps.dot)/flight)),ripple:landed>0 && landed<steps.rest ? landed/steps.rest : null,
    fade:1-clamp((landed-steps.rest)/steps.fade) };
}

export function arc(a: Vector, b: Vector): Vector[] {
  const angle = Math.acos(Math.max(-1,Math.min(1,a[0]*b[0]+a[1]*b[1]+a[2]*b[2])));
  if (Math.sin(angle)<.001) return [];
  return Array.from({ length:65 },(_,index): Vector => {
    const t = index/64;
    const height = 1+Math.min(.16,.05+.16*angle)*Math.sin(Math.PI*t);
    const first = height*Math.sin((1-t)*angle)/Math.sin(angle), second = height*Math.sin(t*angle)/Math.sin(angle);
    return [first*a[0]+second*b[0],first*a[1]+second*b[1],first*a[2]+second*b[2]];
  });
}

// Plays at most three of the real links at once, preferring ones that face the viewer and are not already showing.
export function advance(current: Connection[], clock: number, links: Link[], facing: (code: string) => number): Connection[] {
  const same = (a: Link, b: Link) => a.from === b.from && a.to === b.to;
  const live = current.filter(item => clock-item.started<life(item) && links.some(link => same(link,item)));
  const newest = live.at(-1);
  const waiting = links.filter(link => !live.some(item => same(link,item)));
  if (!waiting.length || live.length>=3 || newest && clock-newest.started<spacing) return live.length === current.length ? current : live;
  const [next] = waiting.map(link => ({ link,rank:(facing(link.from)>.1 ? 1 : 0)+(facing(link.to)>.1 ? 1 : 0)+Math.random() })).sort((x,y) => y.rank-x.rank);
  return [...live,{ ...next.link,started:clock }];
}
