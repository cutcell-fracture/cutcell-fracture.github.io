// Use the same Stage 3 PDF in browsers with or without an embedded PDF plug-in.
// The local PDF.js build (5.6.205) and its Apache 2.0 license are in ./pdfjs/.
import {getDocument, GlobalWorkerOptions, TextLayer} from './pdfjs/pdf.min.js';
GlobalWorkerOptions.workerSrc=new URL('./pdfjs/pdf.worker.min.js',import.meta.url).href;

export async function mount(box) {
  const source=box.dataset.file, view=box.querySelector('.sdoc-view');
  const style=document.createElement('link');
  style.rel='stylesheet';
  style.href=new URL('./stage3-reader.css',import.meta.url).href;
  const styles=new Promise((resolve,reject)=>{style.onload=resolve;style.onerror=reject;});
  document.head.append(style);
  const [doc]=await Promise.all([getDocument({url:new URL(source,document.baseURI).href}).promise,styles]);
  const first=await doc.getPage(1), paper=first.getViewport({scale:1});
  const count=doc.numPages;
  const toolbar=document.createElement('div'), pages=document.createElement('div');
  toolbar.className='report-tools';
  toolbar.innerHTML='<label>Page <input type="number" min="1" max="'+count+'" value="1"></label> / '+count+
    '<button type="button" aria-label="Zoom out">−</button><button type="button" title="Fit width">Fit width</button><button type="button" aria-label="Zoom in">+</button>';
  const input=toolbar.querySelector('input'),[minus,fit,plus]=toolbar.querySelectorAll('button');
  pages.className='report-pages';
  pages.tabIndex=0;
  pages.setAttribute('aria-label',box.dataset.title);
  const sheets=Array.from({length:count},(_,index)=>{
    const sheet=document.createElement('div');
    sheet.className='report-sheet';
    sheet.style.aspectRatio=paper.width+'/'+paper.height;
    sheet.setAttribute('aria-label','Page '+(index+1));
    pages.append(sheet);
    return sheet;
  });
  view.append(toolbar,pages);
  box.classList.add('is-pdf','report-reader');
  const toc=[...box.querySelectorAll('a[data-page]')];
  let zoom=1, active=0, revision=0;
  const visible=new Set();
  function sync() {
    const current=Math.max(1,Math.min(count,1+Math.floor((pages.scrollTop+pages.clientHeight*.34)/(sheets[0].offsetHeight+12))));
    if(current===active)return;
    active=current;
    if(document.activeElement!==input)input.value=current;
    const page=Math.max(...toc.map(a=>+a.dataset.page).filter(p=>p<=current));
    toc.forEach(a=>a.classList.toggle('is-on',+a.dataset.page===page));
  }
  function jump(n) {
    n=Math.min(count,Math.max(1,Math.round(n)||1));
    pages.scrollTop=sheets[n-1].offsetTop-12;
    input.value=n;
    sync();
  }
  async function render(sheet) {
    const id=revision, width=sheet.clientWidth;
    if(!width || sheet.renderedWidth===width)return;
    sheet.renderedWidth=width;
    try {
      const page=await doc.getPage(sheets.indexOf(sheet)+1);
      if(id!==revision || !visible.has(sheet))return;
      const viewport=page.getViewport({scale:width/paper.width});
      const ratio=Math.min(2,Math.max(1.5,devicePixelRatio||1),3000/viewport.height);
      const canvas=document.createElement('canvas'), layer=document.createElement('div');
      canvas.width=Math.round(viewport.width*ratio);
      canvas.height=Math.round(viewport.height*ratio);
      layer.className='report-text';
      layer.style.setProperty('--total-scale-factor',viewport.scale);
      await page.render({canvas,viewport,transform:[ratio,0,0,ratio,0,0]}).promise;
      if(id!==revision || !visible.has(sheet))return;
      sheet.replaceChildren(canvas,layer);
      await new TextLayer({textContentSource:page.streamTextContent(),container:layer,viewport}).render();
    } catch(error) {
      if(!sheet.querySelector('canvas')) {
        const link=document.createElement('a');
        link.textContent='Open this page in the PDF ↗';
        link.href=source+'#page='+(sheets.indexOf(sheet)+1);
        sheet.replaceChildren(link);
      }
    }
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries) {
      const sheet=entry.target;
      if(entry.isIntersecting){visible.add(sheet);render(sheet);}
      else {visible.delete(sheet);sheet.renderedWidth=0;sheet.replaceChildren();}
    }
  },{root:pages,rootMargin:'85% 0px'});
  sheets.forEach(s=>observer.observe(s));
  function resize(factor) {
    zoom=Math.max(.7,Math.min(2.5,factor));
    const old=active||1;
    revision++;
    pages.style.setProperty('--page-width',Math.floor((pages.clientWidth-24)*zoom)+'px');
    minus.disabled=zoom<=.7;plus.disabled=zoom>=2.5;
    jump(old);
    visible.forEach(sheet=>{sheet.renderedWidth=0;render(sheet);});
  }
  minus.onclick=()=>resize(zoom-.2);
  plus.onclick=()=>resize(zoom+.2);
  fit.onclick=()=>resize(1);
  input.onchange=()=>jump(+input.value);
  input.onkeydown=e=>{if(e.key==='Enter')input.blur();};
  toc.forEach(a=>a.addEventListener('click',e=>{
    if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    e.preventDefault();jump(+a.dataset.page);
    view.scrollIntoView({block:'nearest'});
  }));
  pages.addEventListener('scroll',sync,{passive:true});
  resize(1);
  jump(+new URLSearchParams(location.hash.slice(1)).get('page')||1);
  new ResizeObserver(()=>resize(zoom)).observe(pages);
}
