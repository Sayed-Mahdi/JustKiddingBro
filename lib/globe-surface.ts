type Atlas = { width: number; height: number; pixels: Uint8ClampedArray; codes: string[] };
type View = { longitude: number; latitude: number; zoom: number; time: number; still: boolean; activeOnly: boolean; selected?: string; active: Set<string> };

let request: Promise<Atlas> | undefined;

async function pixels(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas unavailable");
  context.drawImage(image,0,0);
  const data = context.getImageData(0,0,canvas.width,canvas.height);
  canvas.width = canvas.height = 0;
  return data;
}

function atlas() {
  request ??= Promise.all([
    pixels("/world/surface.webp"),
    pixels("/world/surface-ids.png"),
    fetch("/world/surface-codes.json").then(response => {
      if (!response.ok) throw new Error("Globe data unavailable");
      return response.json() as Promise<string[]>;
    }),
  ]).then(([colors,ids,codes]) => {
    if (colors.width !== ids.width || colors.height !== ids.height) throw new Error("Mismatched globe textures");
    for (let index=0; index<colors.data.length; index+=4) colors.data[index+3] = ids.data[index];
    return { width:colors.width,height:colors.height,pixels:colors.data,codes };
  }).catch(error => { request = undefined; throw error; });
  return request;
}

class GlobeSurface {
  private context: CanvasRenderingContext2D;
  private size = 0;
  private zoom = 0;
  private radius = 0;
  private axis = new Float32Array(0);
  private depth = new Float32Array(0);
  private lighting = new Float32Array(0);
  private hits = new Uint8Array(0);
  private gain = new Float32Array(256);
  private image?: ImageData;

  constructor(private atlas: Atlas) {
    const context = document.createElement("canvas").getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    this.context = context;
  }

  private resize(size: number, zoom: number) {
    this.size = size;
    this.zoom = zoom;
    this.radius = size*.424*zoom;
    this.context.canvas.width = this.context.canvas.height = size;
    this.image = this.context.createImageData(size,size);
    this.hits = new Uint8Array(size*size);
    this.axis = Float32Array.from({ length:size }, (_, index) => (index+.5-size/2)/this.radius);
    this.depth = new Float32Array(size*size);
    this.lighting = new Float32Array(size*size);
    for (let y=0; y<size; y++) {
      const ny = -this.axis[y];
      for (let x=0; x<size; x++) {
        const nx = this.axis[x];
        const index = y*size+x;
        const distance = Math.hypot(nx,ny);
        const alpha = Math.min(1,Math.max(0,(1-distance)*this.radius+.45));
        this.image.data[index*4+3] = Math.round(255*alpha);
        if (!alpha) continue;
        const z = Math.sqrt(Math.max(0,1-nx*nx-ny*ny));
        this.depth[index] = z;
        this.lighting[index] = .72+.28*z-.102*nx+.065*ny;
      }
    }
  }

  draw(target: CanvasRenderingContext2D, width: number, view: View) {
    // Bound the inner raster size so high-density mobile screens avoid per-frame megapixel work.
    const size = Math.min(360,Math.ceil(width*1.12));
    if (size !== this.size || view.zoom !== this.zoom) this.resize(size,view.zoom);
    const image = this.image!;
    const { width:mapWidth,height:mapHeight,pixels,codes } = this.atlas;
    const face = image.data;
    const cosLat = Math.cos(view.latitude), sinLat = Math.sin(view.latitude);
    const horizontalBias = .5+(view.longitude%(2*Math.PI))/(2*Math.PI);
    this.gain.fill(view.activeOnly ? .28 : .85);
    this.gain[0] = 1;
    for (let id=1; id<codes.length; id++) {
      const code = codes[id];
      if (view.active.has(code)) {
        this.gain[id] = view.still ? 1 : 1.045+.067*Math.sin(view.time/540+id*.72);
      } else if (code === view.selected && !view.activeOnly) {
        this.gain[id] = .93;
      }
    }
    for (let y=0; y<size; y++) {
      const ny = -this.axis[y];
      const latitudeY = ny*cosLat;
      const longitudeY = ny*sinLat;
      for (let x=0; x<size; x++) {
        const index = y*size+x;
        const out = index*4;
        if (!face[out+3]) continue;
        const nz = this.depth[index];
        const longitude = Math.atan2(this.axis[x],nz*cosLat-longitudeY);
        const latitude = Math.asin(Math.max(-1,Math.min(1,latitudeY+nz*sinLat)));
        let u = Math.floor((horizontalBias+longitude/(2*Math.PI))*mapWidth);
        if (u<0) u+=mapWidth;
        else if (u>=mapWidth) u-=mapWidth;
        const v = Math.min(mapHeight-1,Math.floor((.5-latitude/Math.PI)*mapHeight));
        const texel = (v*mapWidth+u)*4;
        const id = pixels[texel+3];
        this.hits[index] = id;
        const gain = this.gain[id];
        const light = this.lighting[index]*gain;
        const tint = 1-Math.min(1,gain);
        face[out] = pixels[texel]*light+30*tint;
        face[out+1] = pixels[texel+1]*light+30*tint;
        face[out+2] = pixels[texel+2]*light+30*tint;
      }
    }
    this.context.putImageData(image,0,0);
    target.imageSmoothingEnabled = true;
    target.drawImage(this.context.canvas,0,0,width,width);
  }

  countryAt(x: number, y: number, width: number, active?: Set<string>) {
    const px = Math.floor(x/width*this.size), py = Math.floor(y/width*this.size);
    if (px<0 || py<0 || px>=this.size || py>=this.size) return undefined;
    const code = this.atlas.codes[this.hits[py*this.size+px]];
    return code && (!active || active.has(code)) ? code : undefined;
  }
}

export async function createGlobeSurface() {
  return new GlobeSurface(await atlas());
}
