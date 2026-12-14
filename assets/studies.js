(() => {
  'use strict';
  const find = id => document.getElementById(id);
  function choose(group,onSelect) {
    const buttons = Array.from(group.querySelectorAll('button'));
    function select(index) {
      buttons.forEach((button,i)=>button.setAttribute('aria-pressed',i===index?'true':'false'));
      onSelect(index,buttons[index]);
    }
    buttons.forEach((button,i)=>{
      button.addEventListener('click',event=>{
        select(i);
        if (event.detail) button.blur();
      });
      button.addEventListener('keydown',event=>{
        const last=buttons.length-1;
        const options={ArrowRight:Math.min(i+1,last),ArrowLeft:Math.max(i-1,0),Home:0,End:last};
        if(!Object.hasOwn(options,event.key))return;
        event.preventDefault();event.stopPropagation();
        const target=options[event.key];
        buttons[target].focus({preventScroll:true});select(target);
      });
    });
  }
  // A photo overlay must not pass arrow keys to the slide navigator.
  document.querySelectorAll('#pore-gallery, #ar-photo-view').forEach(photos => {
    photos.addEventListener('keydown', event => event.stopPropagation());
    photos.addEventListener('click', event => {
      if (event.target !== photos) return;
      const box = photos.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) photos.close();
    });
  });
  document.querySelector('.pore-photos')?.addEventListener('click', () => find('pore-gallery').showModal());
  const viewer = find('ar-photo-view');
  document.querySelectorAll('.ar-photo').forEach(button => {
    button.addEventListener('click', () => {
      const caption = button.nextElementSibling;
      const reference = caption.querySelector('a').cloneNode(true);
      const image = button.firstElementChild.cloneNode(true);
      image.removeAttribute('loading');
      viewer.querySelector('h3').textContent = caption.querySelector('strong').textContent;
      viewer.querySelector('.ar-photo-full').replaceChildren(image);
      viewer.querySelector('p').textContent = image.getAttribute('alt') || image.getAttribute('aria-label');
      const footer = viewer.querySelector('footer');
      footer.replaceChildren(reference, ' · ' + reference.title);
      if (reference.dataset.license) {
        const licence = document.createElement('a');
        licence.href = 'https://creativecommons.org/licenses/by/4.0/';
        licence.target = '_blank';
        licence.rel = 'noopener';
        licence.textContent = reference.dataset.license;
        footer.append(' · ',licence);
      }
      viewer.showModal();
    });
  });
  // The small experimental film loops independently of the simulation tabs.
  const film = document.querySelector('.lab-film');
  if (film) {
    const video = film.querySelector('video');
    const toggle = film.querySelector('button');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let wanted = !reduced.matches, inView = false;
    video.controls = false;
    toggle.hidden = false;
    function paint() {
      const on = !video.paused;
      toggle.classList.toggle('is-playing', on);
      toggle.setAttribute('aria-label', on ? 'Pause experiments' : 'Play experiments');
    }
    function update() {
      if (inView && wanted && !document.hidden) video.play().catch(paint);
      else video.pause();
    }
    video.addEventListener('play', paint);
    video.addEventListener('pause', paint);
    toggle.addEventListener('click', () => { wanted = video.paused; update(); });
    document.addEventListener('visibilitychange', update);
    reduced.addEventListener('change', () => { wanted = !reduced.matches; update(); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        inView = entry.intersectionRatio >= .25;
        update();
      }, {threshold:[0,.25]}).observe(film);
    } else { inView = true; update(); }
  }
  const views=find('adaptive').querySelector('[data-views]');
  choose(views.querySelector('.study-tabs'),(_,active)=>{
    const id=active.getAttribute('aria-controls');
    views.querySelectorAll('.study-panel').forEach(panel=>{
      if (panel.id!==id && !panel.hidden) panel.querySelector('video')?.pause();
      panel.hidden=panel.id!==id;
    });
  });
})();
