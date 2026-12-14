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
  const views=find('adaptive').querySelector('[data-views]');
  choose(views.querySelector('.study-tabs'),(_,active)=>{
    const id=active.getAttribute('aria-controls');
    views.querySelectorAll('.study-panel').forEach(panel=>{
      if (panel.id!==id && !panel.hidden) panel.querySelector('video')?.pause();
      panel.hidden=panel.id!==id;
    });
  });
})();
