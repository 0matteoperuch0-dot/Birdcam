(function(){
"use strict";
function detect(prev,cur,w,h,sensitivity,center){
 const x0=center?Math.floor(w/4):0,y0=center?Math.floor(h/4):0,x1=center?Math.ceil(w*3/4):w,y1=center?Math.ceil(h*3/4):h;
 const s=Math.max(5,Math.min(95,Number(sensitivity)||85));
 if(!prev||prev.length!==cur.length)return {active:false,strong:false,percent:0};
 // Median brightness change compensates uniform exposure shifts; localized tiles retain small moving subjects.
 const hist=new Uint32Array(511);let n=0;
 for(let y=y0;y<y1;y+=2)for(let x=x0;x<x1;x+=2){hist[cur[y*w+x]-prev[y*w+x]+255]++;n++;}
 let half=n/2,offset=0;for(let i=0;i<hist.length;i++){half-=hist[i];if(half<=0){offset=i-255;break;}}
 const contrast=Math.round(34-s*.22),tile=12,cols=Math.ceil(w/tile),rows=Math.ceil(h/tile),counts=new Uint16Array(cols*rows),samples=new Uint16Array(cols*rows);
 const mask=new Uint8Array(w*h);let changed=0,peak=0,peakCount=0;
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
  const p=y*w+x,t=Math.floor(y/tile)*cols+Math.floor(x/tile);samples[t]++;
  if(Math.abs(cur[p]-prev[p]-offset)>=contrast){counts[t]++;changed++;mask[p]=1;}
 }
 for(let i=0;i<counts.length;i++){if(samples[i]&&counts[i]>=3){let f=counts[i]/samples[i];if(f>peak){peak=f;peakCount=counts[i];}}}
 const threshold=.46-s*.00425,global=changed/Math.max(1,(x1-x0)*(y1-y0));
 let clustered=false;
 if(s>=75&&peakCount>=7){for(let y=y0+1;y<y1-1&&!clustered;y++)for(let x=x0+1;x<x1-1;x++){const p=y*w+x;if(!mask[p])continue;const neighbors=mask[p-w-1]+mask[p-w]+mask[p-w+1]+mask[p-1]+mask[p+1]+mask[p+w-1]+mask[p+w]+mask[p+w+1];if(neighbors>=6){clustered=true;break;}}}
 const active=peak>=threshold&&peakCount>=Math.max(4,Math.round(20-s*.16));
 const strong=(peak>=threshold*1.65&&peakCount>=Math.max(7,Math.round(30-s*.22)))||(s>=85&&clustered&&((active&&peakCount>=10)||(s>=93&&peakCount>=7)));
 return {active:active||strong,strong,percent:Math.min(100,Math.round(Math.max(global,peak)*100))};
}
window.BirdCamMotion={detect};
})();