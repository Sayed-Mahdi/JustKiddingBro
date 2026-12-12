// The Earth is drawn by the GPU onto a hidden canvas: satellite color, country ids for dimming, and borders as vector lines that stay sharp at any zoom.
type View = { longitude: number; latitude: number; zoom: number; selected?: string; active: Set<string> };
type Ids = { width: number; height: number; pixels: Uint8ClampedArray; codes: string[] };
export const globeRadius = .424;

const sphereVertex = `attribute vec2 corner; varying vec2 at; void main(){ at=corner; gl_Position=vec4(corner,0.,1.); }`;
const sphereFragment = `precision highp float;
varying vec2 at; uniform float radius; uniform float pixel; uniform mat3 turn; uniform sampler2D earth; uniform sampler2D ids; uniform sampler2D gains;
const float PI=3.14159265359;
void main(){
  vec2 p=at/radius; float d=length(p);
  float edge=clamp((1.-d)/pixel*radius+.5,0.,1.);
  if(edge<=0.) discard;
  vec3 n=vec3(p,sqrt(max(0.,1.-d*d)));
  vec3 g=turn*n;
  float lon=atan(g.x,g.z);
  vec2 uv=vec2(lon/(2.*PI)+.5,.5-asin(clamp(g.y,-1.,1.))/PI);
  // The far longitude wraps, so a second lookup with a different wrap point avoids a seam.
  vec2 alt=vec2(fract(uv.x+.5)-.5,uv.y);
  vec3 plain=texture2D(earth,uv).rgb, wrapped=texture2D(earth,alt).rgb;
  vec3 color=abs(uv.x-.5)<.25?plain:wrapped;
  float id=texture2D(ids,uv).r;
  vec2 gain=texture2D(gains,vec2((id*255.+.5)/256.,.5)).rg;
  color=mix(vec3(dot(color,vec3(.3,.59,.11)))*.55,color,gain.r)*(.35+.65*gain.r);
  color=mix(color,vec3(1.,.82,.25),gain.g*.5);
  float light=.62+.42*max(0.,dot(n,normalize(vec3(-.35,.45,.85))));
  float shade=smoothstep(0.,.42,n.z);
  gl_FragColor=vec4(color*light*(.55+.45*shade),1.)*edge;
}`;
const lineVertex = `attribute vec2 place; uniform mat3 turn; uniform float radius; varying float front;
void main(){ vec2 r=place*3.14159265359/32767.; float lat=r.y*.5;
  vec3 g=vec3(cos(lat)*sin(r.x),sin(lat),cos(lat)*cos(r.x)); vec3 n=g*turn; front=n.z; gl_Position=vec4(n.xy*radius,0.,1.); }`;
const lineFragment = `precision mediump float; varying float front; uniform vec4 ink; void main(){ if(front<.02) discard; gl_FragColor=ink*smoothstep(.02,.3,front); }`;

const get = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Globe data unavailable");
  return response;
};
async function picture(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}
let idRequest: Promise<Ids> | undefined;
function loadIds() {
  idRequest ??= Promise.all([picture("/world/surface-ids.png"),get("/world/surface-codes.json").then(response => response.json() as Promise<string[]>)]).then(([image,codes]) => {
    const context = Object.assign(document.createElement("canvas"),{ width:image.naturalWidth,height:image.naturalHeight }).getContext("2d",{ willReadFrequently:true });
    if (!context) throw new Error("Canvas unavailable");
    context.drawImage(image,0,0);
    const { data,width,height } = context.getImageData(0,0,image.naturalWidth,image.naturalHeight);
    const pixels = new Uint8ClampedArray(width*height);
    for (let index=0; index<pixels.length; index++) pixels[index] = data[index*4];
    return { width,height,pixels,codes };
  }).catch(error => { idRequest = undefined; throw error; });
  return idRequest;
}

class GlobeSurface {
  readonly canvas = document.createElement("canvas");
  private gl: WebGLRenderingContext;
  private sphere: WebGLProgram;
  private lines: WebGLProgram;
  private corners: WebGLBuffer;
  private places: WebGLBuffer;
  private gains: WebGLTexture;
  private earth: WebGLTexture;
  private detailed = false;
  private turn = new Float32Array(9);
  private zoom = 1;

  constructor(private ids: Ids, map: HTMLImageElement, private borders: Int16Array, private coastFrom: number) {
    const gl = this.canvas.getContext("webgl",{ alpha:true,antialias:true,premultipliedAlpha:true,preserveDrawingBuffer:true });
    if (!gl) throw new Error("WebGL unavailable");
    this.gl = gl;
    this.sphere = this.program(sphereVertex,sphereFragment);
    this.lines = this.program(lineVertex,lineFragment);
    this.corners = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER,this.corners);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    this.places = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER,this.places);
    gl.bufferData(gl.ARRAY_BUFFER,borders,gl.STATIC_DRAW);
    this.earth = this.texture(0);
    this.paint(map);
    this.texture(1);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    // Skip rows when the device cannot hold the full id map.
    const step = ids.width>gl.getParameter(gl.MAX_TEXTURE_SIZE) ? 2 : 1;
    const small = step === 1 ? ids.pixels : Uint8ClampedArray.from({ length:ids.width*ids.height/4 },(_,i) => ids.pixels[Math.floor(i/(ids.width/2))*2*ids.width+i%(ids.width/2)*2]);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,ids.width/step,ids.height/step,0,gl.LUMINANCE,gl.UNSIGNED_BYTE,new Uint8Array(small.buffer));
    this.gains = this.texture(2);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  }

  private program(vertex: string, fragment: string) {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      gl.attachShader(program,shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error("Globe unavailable: "+gl.getProgramInfoLog(program));
    return program;
  }

  private texture(unit: number) {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    for (const [name,value] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D,name,value);
    return texture;
  }

  private paint(map: HTMLImageElement) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,this.earth);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,map);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
    const sharper = gl.getExtension("EXT_texture_filter_anisotropic");
    if (sharper) gl.texParameteri(gl.TEXTURE_2D,sharper.TEXTURE_MAX_ANISOTROPY_EXT,4);
  }

  // The larger map is fetched only by someone who zooms in.
  async sharpen() {
    if (this.detailed || this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE)<4096) return false;
    this.detailed = true;
    try { this.paint(await picture("/world/earth-4096.webp")); return true; } catch { this.detailed = false; return false; }
  }

  draw(pixels: number, view: View) {
    const { gl,canvas,turn } = this;
    if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
    gl.viewport(0,0,pixels,pixels);
    gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.zoom = view.zoom;
    const radius = globeRadius*2*view.zoom;
    const [a,b,c,d] = [Math.cos(view.longitude),Math.sin(view.longitude),Math.cos(view.latitude),Math.sin(view.latitude)];
    // Columns turn a point on the visible disc into a point on the Earth.
    turn.set([a,0,-b, -d*b,c,-d*a, c*b,d,c*a]);
    const gain = new Uint8Array(256*3);
    for (let id=0; id<256; id++) {
      const code = this.ids.codes[id];
      // Inactive land keeps its natural color. Active countries are lit.
      gain[id*3] = 255;
      gain[id*3+1] = !code ? 0 : code === view.selected ? 255 : view.active.has(code) ? 130 : 0;
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D,this.gains);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,256,1,0,gl.RGB,gl.UNSIGNED_BYTE,gain);

    const bind = (program: WebGLProgram, buffer: WebGLBuffer, name: string, type: number) => {
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      const place = gl.getAttribLocation(program,name);
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place,2,type,false,0,0);
      gl.uniformMatrix3fv(gl.getUniformLocation(program,"turn"),false,turn);
      gl.uniform1f(gl.getUniformLocation(program,"radius"),radius);
    };
    bind(this.sphere,this.corners,"corner",gl.FLOAT);
    gl.uniform1f(gl.getUniformLocation(this.sphere,"pixel"),2/pixels);
    ["earth","ids","gains"].forEach((name,unit) => gl.uniform1i(gl.getUniformLocation(this.sphere,name),unit));
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    bind(this.lines,this.places,"place",gl.SHORT);
    const ink = gl.getUniformLocation(this.lines,"ink");
    gl.uniform4f(ink,.72,.72,.68,.72);
    gl.drawArrays(gl.LINES,0,this.coastFrom);
    gl.uniform4f(ink,.3,.33,.33,.38);
    gl.drawArrays(gl.LINES,this.coastFrom,this.borders.length/2-this.coastFrom);
    return canvas;
  }

  countryAt(x: number, y: number, width: number, active?: Set<string>) {
    const radius = width*globeRadius*this.zoom;
    const nx = (x-width/2)/radius, ny = (width/2-y)/radius;
    const depth = 1-nx*nx-ny*ny;
    if (depth<0) return undefined;
    const nz = Math.sqrt(depth), t = this.turn;
    const [gx,gy,gz] = [0,1,2].map(row => t[row]*nx+t[3+row]*ny+t[6+row]*nz);
    const { width:w,height:h,pixels,codes } = this.ids;
    const u = Math.min(w-1,Math.floor((Math.atan2(gx,gz)/(2*Math.PI)+.5)*w));
    const v = Math.min(h-1,Math.floor((.5-Math.asin(Math.max(-1,Math.min(1,gy)))/Math.PI)*h));
    const code = codes[pixels[v*w+u]];
    return code && (!active || active.has(code)) ? code : undefined;
  }

  dispose() { this.gl.getExtension("WEBGL_lose_context")?.loseContext(); }
}
export type Surface = GlobeSurface;

export async function createGlobeSurface() {
  const [ids,map,borders] = await Promise.all([loadIds(),picture("/world/earth-2048.webp"),get("/world/borders.bin").then(response => response.arrayBuffer())]);
  // The first four bytes say where land borders end and coastlines begin.
  return new GlobeSurface(ids,map,new Int16Array(borders,4),new DataView(borders).getUint32(0,true));
}
