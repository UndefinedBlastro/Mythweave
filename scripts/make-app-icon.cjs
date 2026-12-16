const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const size = 256;
const ss = 3;
const bg = [23, 35, 32];
const gold = [211, 178, 116];
const sage = [135, 155, 131];
const pixels = Buffer.alloc(size * size * 4);
const lines = [
  [[128,79],[61,54],9,gold], [[61,54],[61,186],9,gold], [[61,186],[128,211],9,gold],
  [[128,79],[195,54],9,gold], [[195,54],[195,186],9,gold], [[195,186],[128,211],9,gold],
  [[128,79],[128,211],7,gold], [[81,86],[81,166],7,gold], [[175,86],[175,166],7,gold],
  [[81,166],[128,183],6,gold], [[175,166],[128,183],6,gold],
  [[99,111],[116,111],6,sage], [[99,132],[116,132],6,sage], [[140,111],[157,111],6,sage], [[140,132],[157,132],6,sage],
];
function distToSegment(px,py,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((px-a[0])*dx+(py-a[1])*dy)/(dx*dx+dy*dy)));return Math.hypot(px-a[0]-t*dx,py-a[1]-t*dy)}
function roundedBox(x,y){const cx=Math.max(10+58,Math.min(246-58,x)),cy=Math.max(10+58,Math.min(246-58,y));return Math.hypot(x-cx,y-cy)<=58;}
for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  let coverage=0, color=bg;
  for(let sy=0;sy<ss;sy++)for(let sx=0;sx<ss;sx++){
    const px=x+(sx+.5)/ss,py=y+(sy+.5)/ss;
    if(px>=10&&px<246&&py>=10&&py<246&&roundedBox(px,py))coverage++;
  }
  let rgba=[...bg,Math.round(coverage/(ss*ss)*255)];
  for(const [a,b,w,c] of lines){let hit=0;for(let sy=0;sy<ss;sy++)for(let sx=0;sx<ss;sx++)if(distToSegment(x+(sx+.5)/ss,y+(sy+.5)/ss,a,b)<=w/2)hit++;if(hit){const alpha=hit/(ss*ss);rgba=c.map((v,i)=>Math.round(v*alpha+rgba[i]*(1-alpha))).concat(Math.round(alpha*255+rgba[3]*(1-alpha)));}}
  pixels.set(rgba,(y*size+x)*4);
}
const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc(buf){let c=0xffffffff;for(const b of buf)c=crcTable[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
function chunk(name,data){const type=Buffer.from(name),len=Buffer.alloc(4),check=Buffer.alloc(4);len.writeUInt32BE(data.length);check.writeUInt32BE(crc(Buffer.concat([type,data])));return Buffer.concat([len,type,data,check]);}
const rows=Buffer.alloc(size*(1+size*4));for(let y=0;y<size;y++){const offset=y*(1+size*4);rows[offset]=0;pixels.copy(rows,offset+1,y*size*4,(y+1)*size*4);}
const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(size,0);ihdr.writeUInt32BE(size,4);ihdr[8]=8;ihdr[9]=6;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(rows,{level:9})),chunk('IEND',Buffer.alloc(0))]);
const header=Buffer.alloc(22);header.writeUInt16LE(0,0);header.writeUInt16LE(1,2);header.writeUInt16LE(1,4);header[6]=0;header[7]=0;header.writeUInt16LE(1,10);header.writeUInt16LE(32,12);header.writeUInt32LE(png.length,14);header.writeUInt32LE(22,18);
const target=path.resolve(__dirname,'../assets/mythweave.ico');fs.writeFileSync(target,Buffer.concat([header,png]));console.log(`Wrote ${target}`);
