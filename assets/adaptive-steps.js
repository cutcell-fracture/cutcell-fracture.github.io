/* Case 2. Rebuild the step-1200 refinement on the initial mesh. Only
   Coarsening plays the source video, in the same material coordinates. */
(() => {
  'use strict';
  const panel=document.getElementById('ar-trial');
  if(!panel)return;
  const $=s=>panel.querySelector(s), all=s=>Array.from(panel.querySelectorAll(s));
  const box=$('.refine-picture'), stage=$('.refine-step'), canvas=$('canvas'), ctx=canvas.getContext('2d');
  const play=$('[data-play]');
  const rules=all('.grid-rule li'), levels=all('.ar-levels button');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  // A separate decoder keeps the Case 2 tab's controls and position independent.
  const film=document.createElement('video');
  film.muted=true;film.playsInline=true;film.preload='auto';
  const still=document.createElement('canvas');
  const ease=t=>(t=Math.max(0,Math.min(t,1)),t*t*(3-2*t));
  const duration=[0,720,2780,2600,2430,2300,2330,480];
  const heading=['Initial mesh','Local damage indicator','Refine to 2h','Refine to h',
    'Buffer around the tip','New crack faces','1:2 transition','Coarsening'];
  let data, filmMap, width, height, span, freeze;
  let started=false, visible=false, ready=false, paused=false;
  let phase=0, mode='still', elapsed=0, lastTime, raf=0, pointer=null, previous=false, lastLabel='';
  let frameNo=0, requested=null;
  const canRun=()=>ready && visible && !panel.hidden && !document.hidden && !paused;
  const at=k=>(k+.5)/filmMap.fps;
  const getFrame=()=>Math.min(filmMap.steps.length-1,Math.floor(film.currentTime*filmMap.fps+.0001));
  const moving=()=>mode==='release';

  function prepare() {
    ({width,height,movie:filmMap}=data);
    freeze=filmMap.freeze;
    span=width+data.margin;
    $('.mesh-scale').style.width=10/(data.unit*span)+'%';
    data.grids=data.grids.map(path=>new Path2D(path));
    for(const cut of Object.values(data.voids))cut[0]=new Path2D(cut[0]);
    const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
    data.energy=new Float32Array(bytes(data.energy).buffer);
    const stops=[0,.18,.5,.79,1], rgb=[[255,255,255],[255,237,222],[253,157,112],[221,63,47],[149,14,22]];
    function raster(values,scale,convert) {
      const map=document.createElement('canvas');
      map.width=width*scale;map.height=height*scale;
      const brush=map.getContext('2d'), pixels=brush.createImageData(map.width,map.height);
      values.forEach((value,i)=>{
        const d=convert(value);
        let j=0;
        while(j<3 && d>stops[j+1])j++;
        const p=(d-stops[j])/(stops[j+1]-stops[j]);
        for(let c=0;c<3;c++)pixels.data[4*i+c]=rgb[j][c]*(1-p)+rgb[j+1][c]*p;
        pixels.data[4*i+3]=255;
      });
      brush.putImageData(pixels,0,0);
      return map;
    }
    data.field=raster(data.energy,1,h=>2*h/(data.scale+2*h));
    data.damage=raster(bytes(data.damage),2,v=>v/255);
    // Split complete quadtree parents in level order. Stagger only the
    // rendering within a level, never the stored locations or cell sizes.
    data.splits=data.splits.map(parents=>{
      const sizes=[...new Set(parents.map(p=>p[2]))];
      return parents.map(([x,y,s])=>{
        const distance=Math.hypot(x+s/2-data.notch[0],y+s/2-data.notch[1]);
        const level=sizes.indexOf(s), delay=Math.min(.4,distance/125);
        return [x+s/2,y+s/2,s/2,(level+delay)/sizes.length,.6/sizes.length];
      });
    });
  }
  const description=[
    'Step 1 mesh. The following rules rebuild the grid from the fields at step 1200.',
    'D is the maximum local damage indicator over the integration points of a cell.',
    'Draw the D = 0.2 boundary, then refine marked cells to 2h or smaller.',
    'Draw the D = 0.5 boundary, then refine marked cells to h.',
    'The outline encloses the growing cells and their 8h buffer.',
    'Eligible nodes with d ≥ 0.99 become void. The white gap marks the cut.',
    'Cells of size 4h and 8h bridge the change from 2h to 16h.',
    'Fine cells follow the tip as the mesh coarsens behind it.'
  ];
  function content(step) {
    const ending=mode==='end';
    const stamp=[phase,mode].join('/');
    if(box.dataset.load!==String(step)){
      box.dataset.load=step;
      $('output').textContent='Case 2 · Step '+step;
    }
    if(stamp===lastLabel)return;
    lastLabel=stamp;
    $('.refine-head h3').textContent=ending?'Crack reaches the right edge':heading[phase];
    canvas.setAttribute('aria-label',$('.refine-head h3').textContent+'. '+description[phase]);
  }

  function paint() {
    if(!ready || !canvas.clientWidth || film.seeking || film.readyState<2 || requested!==null)return;
    const step=phase===0?filmMap.steps[0]:filmMap.steps[frameNo];
    content(step);
    const px=span/canvas.clientWidth, small=canvas.clientWidth<530, font=small?11:Math.min(22,canvas.clientWidth*.022);
    const unit=canvas.width/span;
    ctx.setTransform(unit,0,0,canvas.height/height,0,0);
    ctx.globalAlpha=1;ctx.lineJoin='round';ctx.lineCap='butt';ctx.setLineDash([]);
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    ctx.fillStyle='white';ctx.fillRect(0,0,span,height);
    if(phase===7)ctx.drawImage(film,...filmMap.crop,0,0,span,height);

    function stroke(path,ink,weight,amount=1,dash=[]) {
      ctx.strokeStyle=ink;ctx.lineWidth=weight*px;ctx.globalAlpha=amount;
      ctx.setLineDash(dash.map(v=>v*px));ctx.stroke(path);
    }
    function fill(path,ink,a=1) {
      ctx.fillStyle=ink;ctx.globalAlpha=a;ctx.fill(path,'evenodd');
    }
    function rect(x,y,w,h) {
      const r=new Path2D();r.rect(x,y,w,h);return r;
    }
    function line(x,y,u,v,ink,weight=1.5) {
      const p=new Path2D();p.moveTo(x,y);p.lineTo(u,v);stroke(p,ink,weight);
    }
    function label(x,y,s,ink,background=true) {
      ctx.font='600 '+(font*px)+'px "Segoe UI",sans-serif';
      const w=ctx.measureText(s).width+font*px*.86, h=font*px*1.54;
      x=Math.max(w/2+.5,Math.min(span-w/2-.5,x));
      if(background) {
        const r=new Path2D();r.roundRect(x-w/2,y-h/2,w,h,px*4);
        fill(r,'#fffffff7');stroke(r,ink,1.2);
      }
      ctx.globalAlpha=1;ctx.fillStyle=ink;ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText(s,x,y+.03*font*px);
    }
    function trace(paths,progress) {
      const path=new Path2D();
      for(const points of paths) {
        path.moveTo(...points[0]);
        const limit=(points.length-1)*progress;
        for(let q=1;q<points.length && q-1<limit;q++) {
          const [a,b]=points[q-1],[x,y]=points[q],p=Math.min(1,limit-q+1);
          path.lineTo(a+(x-a)*p,b+(y-b)*p);
        }
      }
      return path;
    }
    function guide(k,ink,progress=1,opacity=1) {
      const d=small?[3,2]:[6,3], curve=trace(data.contours[k],progress);
      stroke(curve,'#fff',small?2.8:4.5,opacity*.98,d);
      stroke(curve,ink,small?1.4:2.35,opacity,d);
    }
    function dot(x,y,r,ink) {
      const circle=new Path2D();
      circle.arc(x,y,r*px,0,Math.PI*2);
      fill(circle,'white');stroke(circle,ink,small?1.5:2);
    }
    const time=reduce.matches?duration[phase]:elapsed;
    const ramp=(start,end)=>ease((time-start)/(end-start));
    const appear=ramp(0,phase===7?480:240);
    const [nx,ny]=data.notch;
    function splitMesh(k,begin,end) {
      const t=Math.min(1,Math.max(0,(time-begin)/(end-begin)));
      const ink='#223e60', pen=small ? .56:.91;
      stroke(data.grids[k+(t===1?1:0)],ink,pen,.81);
      if(t===0 || t===1)return;
      const done=new Path2D(),growing=new Path2D();
      for(const [x,y,r,delay,duration] of data.splits[k]) {
        const p=ease((t-delay)/duration);
        if(!p)continue;
        const path=p===1?done:growing;
        path.moveTo(x-p*r,y);path.lineTo(x+p*r,y);
        path.moveTo(x,y-p*r);path.lineTo(x,y+p*r);
      }
      stroke(done,ink,pen,.81);
      stroke(growing,'#0b55ba',small ? 1:1.62,.98);
    }
    // A white stroke around the actual void polygons keeps both cut
    // faces visible at screen resolution. This is not the physical opening.
    function drawVoid(p) {
      if(!p)return;
      const [path,end]=data.voids[step];
      ctx.save();ctx.beginPath();
      ctx.rect(0,0,Math.min(width,nx+(end+1-nx)*p),height);ctx.clip();
      fill(path,'#fff');
      stroke(path,'#fff',Math.max(1.04/px,2.35));
      ctx.restore();
    }
    if(phase<7) {
      // D and nodal d are two different fields from the same accepted step.
      const useDamage=phase===5?ramp(0,540):phase===6?1:0;
      if(phase && useDamage<1) {
        ctx.imageSmoothingEnabled=false;
        // Keep D vivid when it is introduced, then lighten it so the
        // new h-edges remain visible against the dark crack core.
        ctx.globalAlpha=phase===1?ramp(0,700):phase===2?1-.56*ramp(680,1220):.44;
        ctx.drawImage(data.field,0,0,width,height);
      }
      if(useDamage>0) {
        ctx.globalAlpha=useDamage;ctx.imageSmoothingEnabled=true;
        ctx.drawImage(data.damage,0,0,width,height);
      }
      ctx.save();ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();
      if(phase<=1)stroke(data.grids[0],'#243e60',small ? .56:.91,.81);
      else if(phase<=3)splitMesh(phase-2,1220,duration[phase]-100);
      else if(phase===4)splitMesh(2,890,2360);
      else if(phase===5)splitMesh(3,860,1800);
      else splitMesh(4,850,2040);
      ctx.restore();
      line(width,0,width,height,'#243e60',.86);
      if(phase<6)line(0,ny,nx,ny,'#26313f',small?1.8:2.8);
      if(phase===0) {
        line(nx,ny-1,nx+6,ny-14,'#304e71',1.25);
        label(nx+6,ny-15,'Notch tip','#29486e');
      }
    }
    if(phase===1 && pointer) {
      const [i,j]=pointer, energy=data.energy[j*width+i],d=2*energy/(data.scale+2*energy);
      const tx=Math.max(20,Math.min(width-20,i)),ty=j<height/2?height-6:6;
      line(i+.5,j+.5,tx,ty,'#184365');
      dot(i+.5,j+.5,4,'#184365');
      label(tx,ty,'H = '+(energy>999?energy.toExponential(1):energy.toFixed(2))+' MPa   ·   D '+(d>.9995?'≈ 1':'= '+d.toFixed(3)),'#173557');
    } else if(phase===2 || phase===3) {
      const k=phase-2, ink=k?'#392262':'#075aa6';
      if(k)guide(0,'#075aa6',1,.72);
      guide(k,ink,ramp(70,1000));
      const [x,y]=data.anchors[k],tx=x+(small?26:19),ty=y-16;
      if(time>630) {
        line(x,y,tx,ty,ink,1.4);
        label(tx,ty,k?'D > 0.5':'D > 0.2',ink);
      }
    } else if(phase===4) {
      // Only the outer envelope of the nested square dilations. The
      // ruler starts at the leading active 2h cell, on the same scanline.
      const [a,b,row]=data.span, ink='#373a3e';
      const outline=trace(data.buffer,ramp(40,850));
      stroke(outline,'white',small?2.8:4.1,.95);
      stroke(outline,ink,small?1.35:2);
      if(time>810) {
        const ruler=new Path2D();
        ruler.moveTo(a,row);ruler.lineTo(b,row);
        for(const p of [a,b]){ruler.moveTo(p,row-1.3);ruler.lineTo(p,row+1.3);}
        stroke(ruler,'white',3.8);stroke(ruler,ink,1.65);
        label(b+(small?11:7),row,'8h',ink);
      }
    } else if(phase===5) {
      drawVoid(ramp(500,1800));
    } else if(phase===6) {
      drawVoid(1);
      const [[x,y,h]]=data.strip;
      const parent=rect(x+h,y+h-16,16,16);
      stroke(parent,'#135896',small?1.1:1.7,1-ramp(1020,1570),[5,3]);
      if(time<930) {
        fill(parent,'#4188e1',.15);
        label(x+h+8,y+h-8,'16h','#164c83',false);
      }
      data.strip.forEach(([i,j,s],k)=>{
        if(k>0 && time<1990)return;
        const cell=rect(i,j,s,s), ink='#164c83';
        fill(cell,'#3f8add',.34);stroke(cell,ink,small?1:1.5);
        if(k===2)return;
        const cx=i+s/2,cy=j+s/2;
        if(s>=8 && (!small||s>=16))label(cx,cy,s+'h',ink,false);
        else {
          const tx=cx+(k===0?(small?-14:-8):k===1?3:9),ty=y+h+(small?14:10);
          line(cx,j+s,tx,ty,ink,1.2);label(tx,ty,s+'h',ink);
        }
      });
    }
    if(phase===7)drawVoid(1);
    if(previous && appear<1) {
      ctx.globalAlpha=1-appear;
      ctx.drawImage(still,0,0,span,height);
    } else previous=false;
    $('.refine-loading').hidden=true;box.dataset.ready='true';
    box.dataset.settled=String(!moving() && time>=duration[phase]);
  }

  function controls() {
    const group=[-1,0,1,1,1,1,2,3][phase];
    rules.forEach((li,i)=>{
      li.classList.toggle('is-active',group===i);
      li.querySelector('button').setAttribute('aria-pressed',String(group===i));
    });
    levels.forEach((b,k)=>b.setAttribute('aria-pressed',String(phase===k+2)));
    box.dataset.phase=phase;box.dataset.mode=mode;
    const running=moving() && !paused;
    play.textContent=running?'Ⅱ Pause':'▶ Play';
    play.setAttribute('aria-label',running?'Pause video':'Play video');
  }
  function remember() {
    previous=box.dataset.ready==='true' && !reduce.matches && canvas.clientWidth>0;
    if(previous){
      still.width=canvas.width;still.height=canvas.height;
      still.getContext('2d').drawImage(canvas,0,0);
    }
  }
  function align(k) {
    film.pause();
    frameNo=k;
    if(!film.seeking && getFrame()===k) { requested=null;return; }
    requested=k;
    film.currentTime=at(k);
  }
  function select(i) {
    const from=phase;
    phase=i;paused=false;pointer=null;
    elapsed=0;mode='still';lastLabel='';
    box.dataset.settled='false';
    if(!ready) {controls();return;}
    remember();
    const skip=reduce.matches;
    // Only Coarsening or the single video control starts time playback.
    if(from===7||from>=i||i===0)previous=false;
    if(i===7)mode='release';
    if(skip||i===0)elapsed=duration[i];
    align(freeze);controls();paint();run();
  }
  function updateMovie() {
    if(!moving() || !canRun() || requested!==null || film.seeking || !film.paused || film.ended)return;
    film.playbackRate=.75;
    film.play().catch(e=>{
      if(e.name==='AbortError' || !moving())return;
      paused=true;controls();
      play.title='Press Play to continue the video.';
    });
  }
  function tick(now) {
    raf=0;
    if(!canRun() || requested!==null || film.seeking)return;
    if(lastTime!==undefined)elapsed+=Math.min(100,now-lastTime);
    lastTime=now;
    if(moving()) {
      frameNo=getFrame();
      if(film.ended || frameNo===filmMap.steps.length-1) {
        film.pause();mode='end';elapsed=1600;controls();
      }
    }
    if(requested!==null)return;
    if(moving() || box.dataset.settled!=='true' || mode==='end')paint();
    if(moving() || box.dataset.settled!=='true')
      raf=requestAnimationFrame(tick);
  }
  function run() {
    cancelAnimationFrame(raf);raf=0;lastTime=undefined;
    if(!canRun()){film.pause();return;}
    if(requested!==null || film.seeking)return;
    updateMovie();
    raf=requestAnimationFrame(tick);
  }
  film.addEventListener('seeked',()=>{
    if(film.seeking || !ready)return;
    if(requested!==null)frameNo=requested;
    requested=null;paint();run();
  });
  film.addEventListener('ended',run);
  function resize() {
    if(!canvas.clientWidth)return;
    const ratio=Math.min(3,Math.max(2,devicePixelRatio||1));
    const w=Math.round(canvas.clientWidth*ratio),h=Math.round(canvas.clientHeight*ratio);
    if(canvas.width!==w || canvas.height!==h) {
      canvas.width=w;canvas.height=h;previous=false;
    }
    paint();
  }
  async function load() {
    if(started)return;
    started=true;
    try {
      const videoReady=new Promise((resolve,reject)=>{
        film.addEventListener('loadeddata',resolve,{once:true});
        film.addEventListener('error',()=>reject(new Error('Case 2 movie unavailable')),{once:true});
      });
      film.src=document.querySelector('#ar-case-2 video').src;
      const [response]=await Promise.all([fetch(stage.dataset.src),videoReady]);
      if(!response.ok)throw new Error('Tension data unavailable');
      data=await response.json();
      prepare();
      if(film.videoWidth!==1920 || film.videoHeight!==1080 ||
          Math.abs(film.duration*filmMap.fps-filmMap.steps.length)>1)throw new Error('Wrong Case 2 source');
      resize();ready=true;select(phase);
    } catch(err) {
      ready=false;$('.refine-loading').textContent='Cannot load the close-up. Open Case 2 to view the full movie.';
      console.error(err);
    }
  }
  function focusRule(i) {
    select(i);
    if(matchMedia('(max-width:980px)').matches && !expanded())
      $('.show').scrollIntoView({block:'start',behavior:reduce.matches?'instant':'smooth'});
  }
  function jumpRule(i) {
    const target=i===1 && phase>=2 && phase<5?phase+1:[1,2,6,7][i];
    focusRule(target);
  }
  rules.forEach((li,i)=>li.addEventListener('click',e=>{
    const level=levels.indexOf(e.target.closest('.ar-levels button'));
    if(level>=0)focusRule(2+level);else jumpRule(i);
  }));
  document.addEventListener('keydown',e=>{
    if(panel.hidden||e.ctrlKey||e.altKey||e.metaKey||e.repeat||!/^[0-4]$/.test(e.key))return;
    if(!document.querySelector('.secbar a.on[href="#adaptive"]') && !expanded())return;
    if(e.key==='0')select(0);else jumpRule(Number(e.key)-1);
  });
  canvas.addEventListener('pointermove',e=>{
    if(phase!==1||mode!=='still'||!ready)return;
    const r=canvas.getBoundingClientRect();
    const i=Math.floor((e.clientX-r.left)*span/r.width);
    pointer=i<0 || i>=width?null:[i,
             Math.min(height-1,Math.max(0,Math.floor((e.clientY-r.top)*height/r.height)))];
    paint();
  });
  canvas.addEventListener('pointerleave',()=>{pointer=null;if(phase===1)paint();});
  play.addEventListener('click',()=>{
    if(!moving()){select(7);return;}
    paused=!paused;controls();run();
  });
  const expand=$('[data-expand]');
  const expanded=()=>document.fullscreenElement===stage || stage.hasAttribute('popover');
  function sizeChanged() {
    expand.title=expanded()?'Exit full screen':'Full screen';
    expand.setAttribute('aria-label',expand.title);
    resize();
  }
  function closeView() {
    if(document.fullscreenElement===stage)document.exitFullscreen();
    if(stage.hasAttribute('popover')) {
      stage.hidePopover();stage.removeAttribute('popover');sizeChanged();
      expand.focus({preventScroll:true});
    }
  }
  expand.hidden=!document.fullscreenEnabled && !stage.showPopover;
  expand.addEventListener('click',async()=>{
    if(expanded()){closeView();return;}
    if(document.fullscreenEnabled) {
      try {await stage.requestFullscreen();return;} catch { /* embedded browser */ }
    }
    if(stage.showPopover) {
      stage.setAttribute('popover','manual');stage.showPopover();sizeChanged();
      expand.focus({preventScroll:true});
    }
  });
  document.addEventListener('keydown',e=>{
    if(!stage.hasAttribute('popover'))return;
    if(e.key==='Escape') {e.preventDefault();closeView();}
    if(['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','PageUp','PageDown',' '].includes(e.key))e.stopPropagation();
  });
  stage.addEventListener('wheel',e=>{
    if(stage.hasAttribute('popover')) {e.stopPropagation();e.preventDefault();}
  },{passive:false});
  document.addEventListener('fullscreenchange',sizeChanged);
  controls();
  new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    if(visible)load();
    run();
  },{threshold:.05}).observe(box);
  new MutationObserver(()=>{if(!panel.hidden)resize();run();}).observe(panel,{attributes:true,attributeFilter:['hidden']});
  new ResizeObserver(resize).observe(canvas);
  document.addEventListener('visibilitychange',run);
  reduce.addEventListener('change',()=>{if(reduce.matches)select(phase);});
})();
