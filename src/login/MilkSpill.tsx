import { useLayoutEffect, useRef } from "react";

type Grain = {
  x: number; y: number; vx: number; vy: number;
  homeX: number; homeY: number; goalX: number; goalY: number;
  fromX: number; fromY: number; start: number; duration: number; bend: number;
  radius: number; aspect: number; angle: number; seed: number;
  slot: number; halo: boolean;
};

const TAU = 2 * Math.PI;
const basin = new Path2D("M -5 0 C 16 1 24 4 36 5 S 73 11 83 20 S 97 34 95 44 S 100 62 97 73 S 96 85 91 94 S 85 98 85 104 H -5 Z");

function fieldPoint(box: DOMRect, bounds: DOMRect, fraction: number, margin: number) {
  const corner = Math.min(9, box.height / 2, box.width / 2);
  const horizontal = box.width - 2 * corner, vertical = box.height - 2 * corner;
  const arc = Math.PI * corner / 2;
  let d = fraction * (2 * (horizontal + vertical) + 4 * arc);
  const cx = [box.width-corner, box.width-corner, corner, corner];
  const cy = [corner, box.height-corner, box.height-corner, corner];
  for (let side = 0; side < 4; side++) {
    const length = side % 2 ? vertical : horizontal;
    if (d <= length + arc || side === 3) {
      const angle = (side-1)*Math.PI/2 + Math.max(0, d-length)/corner;
      const nx = Math.cos(angle), ny = Math.sin(angle);
      const left = Math.max(0, length-d);
      return {
        x: box.left-bounds.left + cx[side] + nx*(corner+margin) + ny*left,
        y: box.top-bounds.top + cy[side] + ny*(corner+margin) - nx*left,
      };
    }
    d -= length + arc;
  }
  throw new Error("Invalid field perimeter");
}

export function MilkSpill() {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const column = canvas.parentElement!;
    const logo = column.querySelector(".brand-logo")!;
    const ctx = canvas.getContext("2d")!;
    // Accumulate soft particle densities at half resolution, then threshold their sum.
    const density = document.createElement("canvas");
    const layer = density.getContext("2d", { willReadFrequently: true })!;
    const sprite = document.createElement("canvas");
    sprite.width = sprite.height = 48;
    const brush = sprite.getContext("2d")!;
    const falloff = brush.createRadialGradient(24,24,0,24,24,24);
    falloff.addColorStop(0,"#ffff");
    falloff.addColorStop(.48,"#fffd");
    falloff.addColorStop(1,"#fff0");
    brush.fillStyle = falloff;
    brush.fillRect(0,0,48,48);
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let grains: Grain[] = [];
    let width = 0, height = 0, frame = 0, last = 0;
    let focused: Element | null = null;
    let previous: {x: number; y: number; time: number} | null = null;

    function paint() {
      ctx.clearRect(0,0,width,height);
      // A second pass gives the gathered cream depth even over the resting pool.
      for (const mobile of [false,true]) {
        layer.clearRect(0,0,density.width,density.height);
        for (const p of grains) {
          if ((p.slot >= 0) !== mobile) continue;
          const speed = Math.hypot(p.vx,p.vy);
          const stretch = p.aspect + Math.min(.7,speed*.001);
          const r = p.radius * .5;
          layer.save();
          layer.translate(p.x*.5,p.y*.5);
          layer.rotate(speed > 18 ? Math.atan2(p.vy,p.vx) : p.angle);
          layer.drawImage(sprite,-r*stretch,-r/stretch,2*r*stretch,2*r/stretch);
          layer.restore();
        }
        const pixels = layer.getImageData(0,0,density.width,density.height);
        const data = pixels.data;
        for (let i=3;i<data.length;i+=4) {
          const mass = data[i];
          if (!mass) continue;
          const tint = mass/255;
          data[i-3] = mobile ? 255 : 248;
          data[i-2] = mobile ? 249 : 223 + 8*tint;
          data[i-1] = mobile ? 231 : 188 + 13*tint;
          data[i] = Math.min(255,Math.max(0,(mass-105)*6)) * (mobile && !focused ? .45 : .96);
        }
        layer.putImageData(pixels,0,0);
        ctx.drawImage(density,0,0,density.width*2,density.height*2);
      }
    }

    function tick(now: number) {
      frame = 0;
      const dt = Math.min(.032, Math.max(.001,(now-last)/1000));
      last = now;
      let moving = false;
      for (const p of grains) {
        const t = p.duration ? Math.min(1,Math.max(0,(now-p.start)/p.duration)) : 1;
        const ease = t*t*(3-2*t);
        const x = p.fromX + (p.goalX-p.fromX)*ease + p.bend*Math.sin(Math.PI*t);
        const y = p.fromY + (p.goalY-p.fromY)*ease;
        const stiffness = 110 + 45*p.seed;
        const damping = Math.exp(-17*dt);
        p.vx = (p.vx+(x-p.x)*stiffness*dt)*damping;
        p.vy = (p.vy+(y-p.y)*stiffness*dt)*damping;
        p.x += p.vx*dt;
        p.y += p.vy*dt;
        if (!motion.matches && (t<1 || Math.hypot(p.goalX-p.x,p.goalY-p.y)>.14 || Math.hypot(p.vx,p.vy)>1)) {
          moving = true;
        } else {
          p.x=p.goalX; p.y=p.goalY; p.vx=p.vy=0;
        }
      }
      paint();
      if (moving) frame=requestAnimationFrame(tick);
    }
    function wake() {
      if (frame) return;
      last=performance.now();
      frame=requestAnimationFrame(tick);
    }
    function retarget() {
      focused=column.querySelector(".login-credentials input:focus");
      const box=focused?.getBoundingClientRect(), bounds=canvas.getBoundingClientRect();
      const now=performance.now();
      for (const p of grains) {
        if (p.slot<0) continue;
        const margin=p.halo ? 12+10*p.seed : 5+2.5*Math.sin(TAU*7*p.slot);
        const dest=box ? fieldPoint(box,bounds,p.slot,margin) : {x:p.homeX,y:p.homeY};
        p.fromX=p.x; p.fromY=p.y; p.goalX=dest.x; p.goalY=dest.y;
        const group=Math.floor(p.slot*19);
        p.start=now+((group*7)%19)*23+p.seed*42;
        p.duration=220+170*p.seed;
        p.bend=(Math.sin(group*4.7)*22+8*Math.cos(TAU*p.slot))*Math.min(1,Math.hypot(p.goalX-p.x,p.goalY-p.y)/40);
      }
      wake();
    }
    function resize() {
      const bounds=canvas.getBoundingClientRect();
      width=bounds.width; height=bounds.height;
      const top=logo.getBoundingClientRect().bottom-bounds.top+8;
      const ratio=Math.min(devicePixelRatio,2);
      canvas.width=Math.round(width*ratio); canvas.height=Math.round(height*ratio);
      ctx.setTransform(ratio,0,0,ratio,0,0);
      density.width=Math.ceil(width/2); density.height=Math.ceil(height/2);
      let state=1973;
      const random=() => ((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
      grains=[];
      function add(x:number,y:number,radius:number,slot=-1,halo=false) {
        grains.push({x,y,homeX:x,homeY:y,goalX:x,goalY:y,fromX:x,fromY:y,
          vx:0,vy:0,start:0,duration:0,bend:0,radius,slot,halo,
          aspect:1+random()*.23,angle:random()*TAU,seed:random()});
      }
      const spacing=Math.max(11,Math.min(19,width/32));
      const inside=(x:number,y:number)=>layer.isPointInPath(basin,x/width*100,(y-top)/(height-top)*100);
      for (let row=0;top+row*spacing*.82<height+spacing;row++) {
        for (let col=-1;col*spacing<width;col++) {
          const x=(col+(row%2)*.5+(random()-.5)*.32)*spacing;
          const y=top+(row*.82+(random()-.5)*.27)*spacing;
          if (inside(x,y)) add(x,y,spacing*(1.12+.19*random()));
        }
      }
      for (const [u,v,r] of [[.70,.101,5],[.729,.11,2.6],[.92,.226,7],[.95,.245,2.8],[.983,.823,4],[.924,.961,5]]) {
        add(u*width,top+v*(height-top),r);
      }
      const pool=grains.slice();
      const input=column.querySelector("input")?.getBoundingClientRect();
      const count=Math.ceil(2*((input?.width??width*.8)+(input?.height??42))/4.8);
      for (let i=0;pool.length && i<count;i++) {
        const home=pool[Math.floor(random()*pool.length)];
        const halo=i%6===0;
        add(home.x+random()*5,home.y+random()*4,halo ? 2.8+random()*3 : 7+random()*2,i/count,halo);
      }
      retarget();
      if (frame) cancelAnimationFrame(frame);
      tick(performance.now());
    }
    function move(event:PointerEvent) {
      if (motion.matches || event.pointerType==="touch") return;
      const bounds=canvas.getBoundingClientRect();
      const x=event.clientX-bounds.left,y=event.clientY-bounds.top,time=event.timeStamp;
      const start=previous;
      previous={x,y,time};
      if (!start) return;
      const dx=x-start.x,dy=y-start.y,distance=Math.hypot(dx,dy);
      if (distance<1) return;
      const nx=-dy/distance,ny=dx/distance;
      const speed=Math.min(1,distance/Math.max(1,time-start.time)/1.8);
      const reach=16+29*speed;
      let hit=false;
      for (const p of grains) {
        const along=Math.max(0,Math.min(1,((p.x-start.x)*dx+(p.y-start.y)*dy)/(distance*distance)));
        const ox=p.x-start.x-along*dx,oy=p.y-start.y-along*dy;
        const separation=Math.hypot(ox,oy);
        if (separation>=reach) continue;
        const side=ox*nx+oy*ny>=0 ? 1 : -1;
        const push=side*(1-separation/reach)*(3+39*speed);
        p.x+=nx*push; p.y+=ny*push;
        p.vx+=nx*push*5; p.vy+=ny*push*5;
        hit=true;
      }
      if (hit) wake();
    }
    function focusChanged() {
      if (column.querySelector(".login-credentials input:focus")!==focused) retarget();
    }
    // focusout precedes focusin on a direct transfer; read the final native focus once.
    let disposed=false;
    function onFocus() { queueMicrotask(()=>{ if (!disposed) focusChanged(); }); }
    function leave() { previous=null; }
    const observer=new ResizeObserver(resize);
    observer.observe(column); observer.observe(logo);
    resize();
    column.addEventListener("pointermove",move);
    column.addEventListener("pointerleave",leave);
    column.addEventListener("focusin",onFocus);
    column.addEventListener("focusout",onFocus);
    motion.addEventListener("change",retarget);
    return ()=>{
      disposed=true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      column.removeEventListener("pointermove",move);
      column.removeEventListener("pointerleave",leave);
      column.removeEventListener("focusin",onFocus);
      column.removeEventListener("focusout",onFocus);
      motion.removeEventListener("change",retarget);
    };
  }, []);
  return <canvas ref={ref} className="milk-spill" aria-hidden="true" />;
}
