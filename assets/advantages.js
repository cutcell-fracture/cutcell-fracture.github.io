(() => {
  'use strict';
  const section = document.getElementById('advantages');
  const {plate, field: frameData} = window.ThesisComparison;
  const get = q => section.querySelector(q);
  const base = section.dataset.base + 'media/';
  const tabs = Array.from(section.querySelectorAll('.av-list button'));
  const panes = Array.from(get('.av-layout').children);
  const plateWipe=get('.av-plate .av-wipe'), wipe=get('.av-grids .av-wipe');
  const [cut, fitted] = wipe.querySelectorAll('img');
  const wipes = Array.from(section.querySelectorAll('.av-wipe'));
  const play = get('.av-tools .vplay'), slider = get('.av-tools input'), note = get('output');
  const steps = get('.av-steps'), stepButtons = Array.from(steps.querySelectorAll('button'));
  const caption = get('.av-caption');
  const heights = [45,46,46.5,47,47.5,48,48.5,49,49.5,50,51];
  const captions = [
    'Drag the blue line across a pore.',
    'Drag the blue line across the crack tip.',
    '',
    'Drag the blue line as the hole moves.'
  ];
  const actions = ['Position of porous plate divider','Pin displacement','Stages of crack surface extraction','Hole centre height'];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let scene=1, pos=0, running=!reduced, tour=!reduced, visible=false;
  let clock=0, hold=0, request=0, currentHeight=0;
  const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));

  // Both meshes use the same plate, displacement and physical window. COMSOL
  // stores one snapshot per four adaptive steps. Interpolate nodal damage only
  // between its snapshots, leaving both meshes and all saved steps untouched.
  const adaptiveDemo = (() => {
    const cut = get('.av-acut'), fitted = get('.av-afit');
    const geometry = {width:65,height:120,notch:[0,64.75,10,65.25],
      holes:[[36.5,51,10],[20,20,5],[20,100,5]]};
    let started=false, failed=false, draw=null, pending=0;
    async function bytes(name) {
      const embedded = document.getElementById('av-'+name);
      if (location.protocol!=='file:' || !embedded)
        return Mesh.fetchBytes(section.dataset.base+'adaptive/data/'+name+'.bin');
      const gz=Uint8Array.from(atob(embedded.textContent.trim()),s=>s.charCodeAt(0));
      const stream=new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    }
    // A 2D renderer for browsers with WebGL disabled. Average the four (or three)
    // nodal values within each element of the same saved mesh for the colour.
    function softwareView(host, data, fixed) {
      const canvas=document.createElement('canvas');
      canvas.width=1700; canvas.height=850;
      canvas.style.cssText='display:block;width:100%;height:100%';
      host.append(canvas);
      const ctx=canvas.getContext('2d'), k=50;
      let cells=[], layer;
      const colors=Array.from({length:101},(_,i)=>{
        const d=i/100, rgb=c=>[1,3,5].map(j=>parseInt(c.slice(j,j+2),16));
        const hi=Mesh.PHASE.findIndex(c=>c[0]>=d)||1;
        const [[x,a],[y,b]]=Mesh.PHASE.slice(hi-1,hi+1);
        const m=rgb(b),s=(d-x)/(y-x);
        return 'rgba('+rgb(a).map((v,j)=>Math.round(v+s*(m[j]-v))).join(',')+','+Math.min(1,3*d)+')';
      });
      function mesh() {
        cells=[];
        const dense=new Path2D(), lines=new Path2D();
        function element(path,h,index,count) {
          (h<.13?dense:lines).addPath(path);
          cells.push({path,index,count});
        }
        if (fixed) {
          const p=data.pos;
          for (let i=0,n;i<data.count;i+=n) {
            n=i<data.meta.quads*6?6:3;
            const x=p[2*i],y=p[2*i+1];
            if (x<0||x>45||y<49||y>78) continue;
            const path=new Path2D();
            path.moveTo(x,y);
            for (const j of n===6?[i+1,i+2,i+5]:[i+1,i+2]) path.lineTo(p[2*j],p[2*j+1]);
            path.closePath();element(path,data.size[i],i,n);
          }
        } else {
          const buffer=new ArrayBuffer(data.leaves.size*16),f=new Float32Array(buffer);
          data.pack(buffer);data.damage=new Uint8Array(buffer);
          for (let i=0;i<f.length;i+=4) {
            const x=f[i],y=f[i+1],h=f[i+2];
            if(x>39||x+h<5||y>72||y+h<55) continue;
            const path=new Path2D();
            path.rect(x,y,h,h);element(path,h,i*4+12,4);
          }
        }
        ctx.fillStyle='#fff';ctx.fillRect(5,55,34,17);
        ctx.lineWidth=.034;ctx.fillStyle=ctx.strokeStyle='#a6a7aa';
        ctx.fill(dense);ctx.stroke(dense);
        ctx.strokeStyle='#545860';ctx.stroke(lines);
        if(fixed) layer=ctx.getImageData(0,0,canvas.width,canvas.height);
      }
      ctx.setTransform(k,0,0,-k,-5*k,72*k);
      return {draw(){
        if (layer) ctx.putImageData(layer,0,0); else mesh();
        const d=data.damage, paint=[];
        for(const {path,index:i,count:n} of cells) {
          const v=Math.round((d[i]+d[i+1]+d[i+2]+(n===3?0:d[i+n-1]))/(n===3?7.65:10.2));
          if (v) (paint[v]??=new Path2D()).addPath(path);
        }
        ctx.lineWidth=.022;
        paint.forEach((path,i)=>{
          ctx.fillStyle=ctx.strokeStyle=colors[i];ctx.fill(path);ctx.stroke(path);
        });
        ctx.beginPath();ctx.arc(36.5,51,10,0,2*Math.PI);ctx.closePath();
        ctx.rect(0,64.75,10,.5);ctx.fillStyle='#d9d9dc';ctx.fill();
        ctx.strokeStyle='#676a70';ctx.lineWidth=.05;ctx.stroke();
      }};
    }
    async function setup() {
      const [left,right] = await Promise.all([bytes('comsol'),bytes('quarter')]);
      const c=new Mesh.ComsolData(left), a=new Mesh.AdaptiveStream(new Uint8Array(right));
      const first=a.loads.indexOf(.20), last=a.loads.indexOf(.56);
      const opts={geometry,still:true};
      let ref,live;
      if (Mesh.supported()) {
        ref=new Mesh.Viewer(fitted,opts);live=new Mesh.Viewer(cut,opts);
        ref.contours=live.contours=false;
        ref.showComsol(c);
        live.showAdaptive(a);
        const viewport=[5,55,39,72];
        function fit() {
          if (!cut.clientWidth || !cut.clientHeight) return;
          for (const view of [ref,live]) {view.resize();view.fitRect(viewport,false);}
        }
        new ResizeObserver(fit).observe(cut);
        fit();
      } else {
        ref=softwareView(fitted,c,true);live=softwareView(cut,a,false);
      }
      const lo=new Uint8Array(c.nodeDamage.length), hi=new Uint8Array(lo.length);
      let pair=-1;
      draw=p=>{
        const k=first+Math.round((last-first)*clamp(p,0,1));
        if (k!==a.at) {
          a.goto(k);
          const i=Math.floor(k/4)-1, t=(k%4)/4;
          if (i!==pair) {
            c.goto(i); lo.set(c.nodeDamage);
            c.goto(i+1); hi.set(c.nodeDamage);
            pair=i;
          }
          for (let j=0;j<c.node.length;j++) {
            const n=c.node[j];
            c.damage[j]=Math.round(lo[n]+(hi[n]-lo[n])*t);
          }
          c.version++;
          ref.draw();live.draw();
        }
        return 'Δ = '+a.loads[k].toFixed(3)+' mm';
      };
      draw(pending);
    }
    function render(p) {
      pending=p;
      if (draw) return draw(p);
      if (failed) return 'Mesh unavailable';
      if (!started && window.Mesh) {
        started=true;
        setup().catch(err=>{failed=true;console.warn('Adaptive comparison',err);});
      }
      return null;
    }
    return {render};
  })();

  // The two layers share a millimetre coordinate system. Only the clip moves.
  function drawPlate() {
    const {pores,w,h}=plate;
    const [right,left]=Array.from(plateWipe.querySelectorAll('canvas'),c=>c.getContext('2d'));
    if (!plateWipe.clientWidth) return;
    const width=clamp(plateWipe.clientWidth*2,600,2560);
    for (const {canvas} of [left,right]) {canvas.width=width; canvas.height=width/2;}
    const k=width/w, pen=Math.max(1/44.8,.63/k);
    const holes=new Path2D(), solid=new Path2D();
    solid.rect(0,0,w,h);
    for (const [x,y,r] of pores) {
      holes.moveTo(x+r,y); holes.arc(x,y,r,0,2*Math.PI); holes.closePath();
    }
    solid.addPath(holes);
    for (const ctx of [left,right]) {
      ctx.setTransform(k,0,0,k,0,0);
      ctx.fillStyle='#fff'; ctx.fillRect(0,0,w,h);
      ctx.lineJoin='round'; ctx.lineCap='round';
    }
    const decode=s=>new Uint16Array(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer);
    const pts=decode(plate.points), edges=decode(plate.edges);
    // Keep the graded edge weights legible at presentation size.
    left.strokeStyle='#526279';
    let offset=0;
    plate.cuts.forEach((end,j)=>{
      left.beginPath();
      for(let i=offset;i<end*2;i+=2) {
        const a=edges[i]*2,b=edges[i+1]*2;
        left.moveTo(pts[a]/1000,pts[a+1]/1000);
        left.lineTo(pts[b]/1000,pts[b+1]/1000);
      }
      left.lineWidth=[.78,.96,1.20,1.42][j]/k;
      left.stroke();offset=end*2;
    });
    left.fillStyle='#fff';left.fill(holes);
    // At desktop size each illustrative square spans about five screen pixels.
    const s=w/160, grid=new Path2D(), marked=new Path2D();
    for (let i=0;i<=160;i++) {grid.moveTo(i*s,0);grid.lineTo(i*s,h);}
    for (let j=0;j<=80;j++) {grid.moveTo(0,j*s);grid.lineTo(w,j*s);}
    for (const [x,y,r] of pores) {
      for (let i=Math.floor((x-r)/s);i<=(x+r)/s;i++) {
        for (let j=Math.floor((y-r)/s);j<=(y+r)/s;j++) {
          const dx=Math.abs((i+.5)*s-x),dy=Math.abs((j+.5)*s-y);
          if (Math.hypot(Math.max(0,dx-s/2),Math.max(0,dy-s/2))<r && Math.hypot(dx+s/2,dy+s/2)>r)
            marked.rect(i*s,j*s,s,s);
        }
      }
    }
    right.fillStyle='#fac7c0'; right.fill(marked);
    right.lineWidth=1.4*pen; right.strokeStyle='#dce2ea'; right.stroke(grid);
    right.save(); right.clip(solid,'evenodd');
    right.lineWidth=1.7*pen; right.strokeStyle='#69798d'; right.stroke(grid); right.restore();
    left.lineWidth=1.78/k; left.strokeStyle='#263d58'; left.stroke(holes);
    right.lineWidth=2.8*pen; right.strokeStyle='#bc3932'; right.stroke(holes);
  }
  new ResizeObserver(drawPlate).observe(plateWipe);
  // graded_t0125_00625_w00625_h5_ring05_movie, snapshot_0.440000.npz.
  // 0.0625 mm lattice, columns 352..384, rows 1045..1031, x origin -0.021625 mm.
  // Keep raw phi for thresholding. Clamp only the colour scale. The left-hand geometry
  // comes from COMSOL's stage3_y51_quarter_both_cracks mesh at the same location.
  // Its triangles and quads are each split into four for display.
  // Both meshes overlay this one field. Only the classification is animated.
  const damageDemo=(()=>{
    const cart=get('.av-opening'), fittedView=get('.av-damage');
    const {cols,rows,load,d,pts,edges}=frameData;
    const threshold=.99, ink='#16283f', blue='#104da7', stride=cols+1;
    // Subdivide the display grid using the same bilinear Q4 field as the
    // damage colours. The solver snapshot and the fitted mesh stay unchanged.
    const refine=2, nx=cols*refine, ny=rows*refine;
    const captions=[
      'Both meshes show the same damage field at Δ = '+load.toFixed(2)+' mm.',
      'Trace the d = 0.99 contour on the square grid.',
      'Mark nodes with d > 0.99 as void. All nodes stay in place.',
      'Full cells become cut or empty. The contour forms two crack faces.'
    ];
    const grid=new Path2D(), fittedMesh=new Path2D(), fittedNodes=new Path2D();
    const nodes=new Path2D(), solidNodes=new Path2D(),voidNodes=new Path2D();
    const cut=new Path2D(), empty=new Path2D(), removed=new Path2D(), faces=new Path2D();
    function sample(x,y) {
      const a=Math.min(cols-1,Math.floor(x)),b=Math.min(rows-1,Math.floor(y));
      const s=x-a,t=y-b,i=b*stride+a;
      return (1-t)*((1-s)*d[i]+s*d[i+1])+t*((1-s)*d[i+stride]+s*d[i+stride+1]);
    }
    const values=Array.from({length:(nx+1)*(ny+1)},(_,i)=>
      sample((i%(nx+1))/refine,Math.floor(i/(nx+1))/refine));
    const at=(x,y)=>values[y*(nx+1)+x];
    const ease=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
    function dot(path,x,y,r) {
      path.moveTo(x+r,y);path.arc(x,y,r,0,2*Math.PI);
    }
    // Follow the bilinear level set between the two edge intersections
    // inside each cut square. This snapshot has no saddle ambiguities.
    function classify(x,y) {
      const corners=[[0,0],[1,0],[1,1],[0,1]];
      const phi=corners.map(([u,v])=>at(x+u,y+v)-threshold);
      const count=phi.filter(s=>s>0).length;
      if(!count) return;
      if(count===4){empty.rect(x,y,1,1);return;}
      cut.rect(x,y,1,1);
      const hits=[],inside=[];
      for(let i=0;i<4;i++) {
        const j=(i+1)%4, a=corners[i],b=corners[j];
        if(phi[i]>0) inside.push(a);
        if((phi[i]>0)===(phi[j]>0)) continue;
        const t=phi[i]/(phi[i]-phi[j]);
        const pt=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
        hits.push(pt);inside.push(pt);
      }
      const [p,q]=hits;
      const A=phi[0],B=phi[1]-A,C=phi[3]-A,D=phi[2]-A-B-C;
      const alongX=Math.abs(q[0]-p[0])>=Math.abs(q[1]-p[1]);
      const arc=[];
      faces.moveTo(x+p[0],y+p[1]);
      for(let j=1;j<16;j++) {
        let u=p[0]+(q[0]-p[0])*j/16, v=p[1]+(q[1]-p[1])*j/16;
        if(alongX) v=-(A+B*u)/(C+D*u);else u=-(A+C*v)/(B+D*v);
        arc.push([u,v]);faces.lineTo(x+u,y+v);
      }
      faces.lineTo(x+q[0],y+q[1]);
      // The part on the void side is white. Keep the background grid
      // and draw the original nodes last, including the ones in the gap.
      if(inside.indexOf(q)===inside.indexOf(p)+1) inside.splice(inside.indexOf(q),0,...arc);
      else inside.push(...arc.reverse());
      removed.moveTo(x+inside[0][0],y+inside[0][1]);
      for(const [u,v] of inside.slice(1)) removed.lineTo(x+u,y+v);
      removed.closePath();
    }
    function buildPaths() {
      for(const [a,b] of edges){fittedMesh.moveTo(...pts[a]);fittedMesh.lineTo(...pts[b]);}
      for(const [x,y] of pts) dot(fittedNodes,x,y,.041);
      for(let i=0;i<=nx;i++) {
        grid.moveTo(i,0);grid.lineTo(i,ny);
        for(let j=0;j<=ny;j++) {
          dot(nodes,i,j,.108);
          if(at(i,j)>threshold) dot(voidNodes,i,j,.17);
          else dot(solidNodes,i,j,.108);
          if(i<nx && j<ny) classify(i,j);
        }
      }
      for(let j=0;j<=ny;j++) {grid.moveTo(0,j);grid.lineTo(nx,j);}
    }
    function makeCanvas(w,h) {
      const c=document.createElement('canvas');c.width=w;c.height=h;return c;
    }
    function field() {
      const w=cols*36,h=rows*36,sheet=makeCanvas(w,h),ctx=sheet.getContext('2d');
      const img=ctx.createImageData(w,h),rgb=img.data;
      const ramp=[[255,255,255],[255,245,238],[255,223,202],[255,181,151],[251,120,89],[220,51,45],[144,12,37]];
      for(let j=0,k=0;j<h;j++) {
        const y=(j+.5)/36;
        for(let i=0;i<w;i++) {
          const value=sample((i+.5)/36,y);
          const r=clamp(10*value-4,0,6),l=Math.min(5,Math.floor(r)),u=r-l;
          for(let c=0;c<3;c++) rgb[k++]=ramp[l][c]*(1-u)+ramp[l+1][c]*u;
          rgb[k++]=255;
        }
      }
      ctx.putImageData(img,0,0);return sheet;
    }
    let heat=null,layers=[],previous=-1,step=-1;
    function paint(canvas,stage) {
      const ctx=canvas.getContext('2d'),s=canvas.width/(cols+.4);
      ctx.setTransform(s,0,0,canvas.height/(rows+.4),.2*s,.2*s);
      const fill=(path,color)=>{ctx.fillStyle=color;ctx.fill(path);};
      const stroke=(path,color,width)=>{ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke(path);};
      ctx.lineCap='round';ctx.lineJoin='round';
      ctx.fillStyle='#fff';ctx.fillRect(-.3,-.3,cols+.6,rows+.6);
      ctx.drawImage(heat,0,0,cols,rows);
      if(stage<0) {
        ctx.save();ctx.beginPath();ctx.rect(0,0,cols,rows);ctx.clip();
        stroke(fittedMesh,'rgba(27,42,63,.64)',.026);
        fill(fittedNodes,'rgba(22,40,63,.77)');ctx.restore();return;
      }
      ctx.scale(1/refine,1/refine);
      if(stage===3) {
        fill(cut,'#ffdb78');fill(empty,'#fff');fill(removed,'#fff');
      }
      stroke(grid,'rgba(28,48,73,.64)',.055);
      if(stage>0) {stroke(faces,'#fff',.29);stroke(faces,blue,.18);}
      if(stage<2) {stroke(nodes,'#fff9',.048);fill(nodes,ink);}
      else {
        stroke(solidNodes,'#fff9',.048);fill(solidNodes,ink);
        fill(voidNodes,'#fff');stroke(voidNodes,ink,.079);
      }
    }
    function blend(v) {
      const i=Math.min(2,Math.floor(v)),t=v-i,ctx=cart.getContext('2d');
      ctx.drawImage(layers[i],0,0);
      if(t>0){ctx.globalAlpha=t;ctx.drawImage(layers[i+1],0,0);ctx.globalAlpha=1;}
      previous=v;
    }
    function resize() {
      if(!heat||!cart.clientWidth)return;
      const w=clamp(Math.round(cart.clientWidth*devicePixelRatio*2),648,2592);
      if(layers.length && w===cart.width)return;
      const h=Math.round(w/2.25);
      for(const c of [cart,fittedView]){c.width=w;c.height=h;}
      paint(fittedView,-1);
      layers=Array.from({length:4},(_,i)=>{const c=makeCanvas(w,h);paint(c,i);return c;});
      if(previous>=0) blend(previous);
    }
    new ResizeObserver(resize).observe(cart);
    // Autoplay fades between views. Clicking a step shows its finished frame.
    const starts=[0,.18,.415,.66], ready=[0,.26,.50,.76];
    function render(p) {
      if(!heat){buildPaths();heat=field();resize();}
      let next=0;
      while(next+1<starts.length && p>=starts[next+1]) next++;
      const v=p>=ready[next] ? next : next-1+ease((p-starts[next])/(ready[next]-starts[next]));
      if(layers.length && v!==previous) blend(v);
      if(next!==step || !caption.textContent) {
        caption.textContent=captions[next];step=next;
        stepButtons.forEach((button,i)=>{
          button.classList.toggle('done',i<step);
          if(i===step) button.setAttribute('aria-current','step');
          else button.removeAttribute('aria-current');
        });
      }
    }
    function select(i) {
      show(i===ready.length-1 ? 1 : ready[i]);
      manual();
    }
    return {render,select};
  })();

  function design(h) {
    if (h===currentHeight) return;
    currentHeight=h;
    const tag=h.toFixed(1).replace('.','_')+'.webp';
    cut.src=base+'ml/cut_'+tag;
    fitted.src=base+'ml/fitted_'+tag;
    note.textContent='Hole height '+h.toFixed(1)+' mm';
  }
  function divide(el,p) {
    const split=clamp(p,0,100);
    el.style.setProperty('--split',split+'%');
    el.setAttribute('aria-valuenow',Math.round(split));
    el.setAttribute('aria-valuetext',Math.round(split)+'% left, '+(100-Math.round(split))+'% right');
    if (el===plateWipe) {
      slider.value=Math.round(split*10);
      slider.setAttribute('aria-valuetext',Math.round(split)+'% body-fitted mesh');
    }
  }
  let loading=false, retry=0;
  function paintSimulation() {
    if (scene!==2) return;
    const value=adaptiveDemo.render(pos);
    loading=!value;
    note.textContent=value || 'Loading…';
    slider.setAttribute('aria-valuetext',note.textContent);
    if (loading) retry=setTimeout(paintSimulation,70);
  }
  function show(p) {
    pos=clamp(p,0,1);
    if (scene===3) {damageDemo.render(pos);return;}
    let value;
    if (scene===1) {
      note.textContent="94 pores";
      value=Math.round(100*pos)+'% body-fitted mesh';
    }

    else if (scene===4) design(heights[Math.round(pos*(heights.length-1))]);
    else if (!loading) paintSimulation();
    slider.value=Math.round(pos*1000);
    slider.setAttribute('aria-valuetext',value || note.textContent);
  }
  function start(n,asTour=false) {
    clearTimeout(retry); loading=false;
    // Keep shared demo links aligned with the view after a click, key or tour.
    if (n!==scene && visible && location.protocol!=='file:') {
      const url=new URL(location.href);
      url.searchParams.set('demo',String(n));
      url.hash='advantages';
      history.replaceState(history.state,'',url);
    }
    scene=n; tour=asTour; hold=0; running=n!==1 && (asTour || !reduced);
    tabs.forEach((btn,i)=>btn.setAttribute('aria-pressed',i+1===n));
    panes.forEach((pane,i)=>pane.hidden=i+1!==n);
    steps.hidden=n!==3;
    slider.hidden=note.hidden=n===3;
    caption.setAttribute('aria-live',n===3?'polite':'off');
    caption.textContent=captions[n-1];
    divide(wipes[n-1],n===2?39:n===3?43.06:50);
    if (n===4) currentHeight=0;
    slider.setAttribute('aria-label',actions[n-1]);
    show(n===1 ? .5 : reduced ? [.5,.72,1,.5][n-1] : 0);
    sync();
  }
  function sync() {
    cancelAnimationFrame(request);
    const on=scene!==1 && running && visible && !document.hidden;
    play.classList.toggle('playing',on);
    play.setAttribute('aria-label',on?'Pause':pos===1?'Replay':'Play');
    if (scene===1) {
      play.setAttribute('aria-label','Play remaining comparisons');
      play.title='Play remaining comparisons';
    } else play.removeAttribute('title');
    if (!on) return;
    clock=performance.now();
    request=requestAnimationFrame(tick);
  }
  function tick(now) {
    const dt=Math.max(0,Math.min(100,now-clock));
    clock=now;
    if (pos<1) {
      if (!loading) show(pos+dt/[0,9100,11000,8700][scene-1]);
    } else {
      hold+=dt;
      if (hold>=1500) {
        if (tour && scene<4) start(scene+1,true);
        else { running=false; sync(); }
        return;
      }
    }
    request=requestAnimationFrame(tick);
  }
  tabs.forEach((button,i)=>button.addEventListener('click',()=>start(i+1)));
  window.addEventListener('keydown',e=>{
    if (!visible || e.ctrlKey || e.metaKey || e.altKey || e.repeat || !/^[1-4]$/.test(e.key)) return;
    if (e.target.matches('textarea,select,[contenteditable="true"]')) return;
    start(+e.key);
  });
  play.addEventListener('click',()=>{
    if (scene===1) {start(2,true);return;}
    if (!running && pos>=1) {
      if (tour && scene===4) { start(1); return; }
      hold=0;show(0);
    }
    running=!running; sync();
  });
  function manual() {running=tour=false; hold=0; sync();}
  stepButtons.forEach((button,i)=>{
    button.addEventListener('click',e=>{
      damageDemo.select(i);
      if(e.detail) button.blur();
    });
    button.addEventListener('keydown',e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
      e.preventDefault();e.stopPropagation();
      const last=stepButtons.length-1;
      const index=e.key==='Home'?0:e.key==='End'?last:clamp(i+(e.key==='ArrowLeft'?-1:1),0,last);
      stepButtons[index].focus({preventScroll:true});
      damageDemo.select(index);
    });
  });
  slider.addEventListener('input',()=>{
    if(scene===3) return;
    manual();show(slider.value/1000);if(scene===1) divide(plateWipe,100*pos);
  });
  for (const el of wipes) {
    function slide(e) {
      const r=el.getBoundingClientRect();
      divide(el,(e.clientX-r.left)*100/r.width);
    }
    el.addEventListener('pointerdown',e=>{
      tour=false;
      if (el===plateWipe) manual();
      el.setPointerCapture(e.pointerId);slide(e);
    });
    el.addEventListener('pointermove',e=>{if(el.hasPointerCapture(e.pointerId))slide(e);});
    el.addEventListener('keydown',e=>{
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
      e.preventDefault();e.stopPropagation();
      tour=false;
      if (el===plateWipe) manual();
      const split=Number(el.getAttribute('aria-valuenow'));
      divide(el,e.key==='Home'?0:e.key==='End'?100:split+(e.key==='ArrowLeft'?-4:4));
    });
    el.addEventListener('pointerup',()=>el.blur());
  }
  document.addEventListener('visibilitychange',sync);
  const previewCase=Number(new URLSearchParams(location.search).get('demo'));
  if ([1,2,3,4].includes(previewCase)) start(previewCase);
  else start(1);
  new IntersectionObserver(entries=>{
    visible=entries[0].intersectionRatio>=.45;
    sync();
  },{threshold:[0,.45]}).observe(section);
})();
