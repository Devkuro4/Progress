export function mountScreen(screen, nav, panel, bar, status, workspace) {
  const heading = document.querySelector('h1');
  const top = document.querySelector('header') || nav.parentElement;
  const identity = document.createElement('div');
  identity.className = 'progress-identity';
  const brand = document.createElement('a');
  brand.href = '/home.html';
  brand.textContent = 'Progress';
  identity.append(brand);
  if (screen !== 'home') {
    const breadcrumb = document.createElement('span');
    const title = { brainstorm:'Live Brainstorm', junctions:'Junctions', sprint:'Sprint', ship:'Ship',
      workspace:'Workspace', lantern:'Lantern', harbor:'Harbor', teams:'Teams', settings:'Settings' };
    breadcrumb.textContent = 'Home / ' + title[screen];
    identity.append(breadcrumb);
  }
  top.replaceChildren(identity,bar);
  top.classList.add('progress-header');
  mountDock(nav,screen);
  const original = new Map([...document.querySelectorAll('button')].map(button => [button.textContent.trim(), button]));
  const slots = {};
  let canvas;
  let sidebar;
  let celebration;
  if (screen === 'home') {
    const hero = heading.closest('section');
    const briefing = original.get('Start my day')?.parentElement;
    const timeline = hero.nextElementSibling?.nextElementSibling;
    hero.classList.add('home-hero');
    briefing?.classList.add('home-briefing');
    timeline?.classList.add('home-timeline');
    timeline?.previousElementSibling.classList.add('home-timeline-title');
    const main = document.createElement('main');
    main.className = 'home-content';
    hero.before(main);
    main.append(hero,timeline.previousElementSibling,timeline);
    sidebar = briefing;
    slots.greeting = heading.previousElementSibling;
    slots.cards = timeline;
    briefing?.querySelector('p')?.remove();
    const next = original.get('Start my day');
    if (next) next.before(status, panel);
    else hero.append(status, panel);
  } else {
    const aside = document.querySelector('aside');
    const main = aside.previousElementSibling;
    const [hero, ...cards] = main.children;
    const items = {
      workspace: { notes:2, research:1 },
      sprint: { focus:1, sessions:2 },
      ship: { projects:1, tasks:2 },
      lantern: { review:1, experiments:3 },
      harbor: { wellbeing:0, journal:1 },
      teams: { members:1 },
      settings: { profile:1 }
    };
    const descriptions = {
      workspace:'Keep notes and sources together, then work through ideas with your team.',
      brainstorm:'Work on the same mind map with your teammates.',
      junctions:'Compare and choose options',
      sprint:'Set a focus goal and record the time you spend on it.',
      ship:'Plan projects, assign tasks and track delivery.',
      lantern:'Review work and experiment',
      harbor:'Check in and reflect',
      teams:'Manage membership and see what teammates contributed.',
      settings:'Manage your profile and workspace preferences.'
    };
    const titleRow = heading.parentElement;
    for (const sibling of [...titleRow.children]) if (sibling !== heading) sibling.remove();
    titleRow.append(Object.assign(document.createElement('p'), {textContent:descriptions[screen]}));
    main.id = 'progress-main';
    main.parentElement.classList.add('progress-screen');
    main.parentElement.setAttribute('role','main');
    hero.classList.add('progress-hero');
    if (['brainstorm','junctions','teams','lantern','sprint'].includes(screen)) {
      main.parentElement.classList.add('progress-focused-screen');
      aside.remove();
    }
    aside.id = 'progress-sidebar';
    celebration = screen === 'brainstorm' ? aside.querySelector('.party') : null;
    aside.replaceChildren();
    sidebar = aside;
    for (const [key,index] of Object.entries(items[screen] || {})) {
      const originalCard = cards[index];
      const card = originalCard?.style.borderWidth ? originalCard.cloneNode(false) : document.createElement('section');
      card.removeAttribute('id');
      card.classList.add('progress-card');
      slots[key] = card;
    }
    if (['brainstorm','junctions'].includes(screen)) {
      const originalCanvas = cards.find(card => card.style.position === 'relative' && card.style.overflow === 'hidden') || cards.at(-1);
      canvas = originalCanvas?.cloneNode(false);
      if (canvas) {
        canvas.removeAttribute('id');
        canvas.style.height = '';
        canvas.style.overflow = '';
        canvas.style.flex = '';
        canvas.style.position = '';
      }
    }
    main.replaceChildren(hero, status, panel);
    panel.append(workspace);
    aside.classList.add('progress-aside');
    const actions = [...hero.querySelectorAll('button')];
    for (const action of actions) action.hidden = true;
  }
  return { slots, canvas, sidebar, original, celebration };
}

function mountDock(nav, screen) {
  const core = [['home','Home'],['workspace','Workspace'],['sprint','Sprint'],
    ['ship','Ship'],['teams','Teams'],['settings','Settings']];
  const tools = [['brainstorm','Live Brainstorm'],['junctions','Junctions'],['lantern','Lantern'],['harbor','Harbor']];
  const link = ([page,label]) => {
    const destination = document.createElement('a');
    destination.href = '/' + page + '.html';
    destination.textContent = label;
    if (page === screen) destination.setAttribute('aria-current','page');
    return destination;
  };
  const disclosure = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'More';
  if (tools.some(([page]) => page === screen)) summary.classList.add('current-tool');
  const links = document.createElement('div');
  links.className = 'dock-tools';
  links.append(...tools.map(link));
  disclosure.append(summary,links);
  nav.classList.remove('pnav');
  nav.classList.add('progress-dock');
  nav.replaceChildren(...core.map(link),disclosure);
  nav.setAttribute('aria-label','Progress navigation');
  document.body.append(nav);
  document.addEventListener('click',event => {
    if (!disclosure.contains(event.target)) disclosure.open = false;
  });
  disclosure.addEventListener('keydown',event => {
    if (event.key === 'Escape') {
      disclosure.open = false;
      summary.focus();
    }
  });
}
