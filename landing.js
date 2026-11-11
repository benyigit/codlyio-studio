import { examples } from './landing-data.js';

const language = document.documentElement.lang === 'en' ? 'en' : 'tr';
const t = (tr, en) => language === 'en' ? en : tr;
const pick = value => value[language === 'en' ? 1 : 0];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function savePreference(name, value) {
  try { localStorage.setItem(name, value); } catch { /* Preference storage is optional. */ }
  if (/(^|\.)codlyio\.com$/i.test(location.hostname)) {
    document.cookie = `${name}=${encodeURIComponent(value)}; domain=.codlyio.com; path=/; max-age=31536000; SameSite=Lax; Secure`;
  }
}

function syncTheme() {
  const light = document.documentElement.classList.contains('light-theme');
  document.querySelectorAll('[data-theme-toggle]').forEach(button => {
    button.setAttribute('aria-label', light ? t('Koyu temaya geç', 'Switch to dark theme') : t('Açık temaya geç', 'Switch to light theme'));
    button.querySelector('[data-theme-label]').textContent = light ? t('Koyu tema', 'Dark theme') : t('Açık tema', 'Light theme');
  });
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f7f7f5' : '#111211');
}
syncTheme();
document.querySelectorAll('[data-theme-toggle]').forEach(button => button.addEventListener('click', () => {
  const light = document.documentElement.classList.toggle('light-theme');
  savePreference('codly-studio-theme', light ? 'light' : 'dark');
  syncTheme();
}));
document.querySelectorAll('[data-language]').forEach(link => link.addEventListener('click', () => savePreference('codly-studio-language', link.dataset.language)));
// Keep the explicit locale URL stable for crawlers. Share it with Studio on entry.
document.querySelectorAll('a[href^="https://studio.codlyio.com"]').forEach(link => link.addEventListener('click', () => savePreference('codly-studio-language', language)));
document.querySelectorAll('[data-back-top]').forEach(button => button.addEventListener('click', () => {
  window.scrollTo({top:0, behavior:reducedMotion.matches ? 'instant' : 'smooth'});
  document.querySelector('.brand')?.focus({preventScroll:true});
}));

const mobileMenu = document.querySelector('.mobile-menu');
mobileMenu?.querySelectorAll('a').forEach(link => link.addEventListener('click', () => { mobileMenu.open = false; }));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && mobileMenu?.open) {
    mobileMenu.open = false;
    mobileMenu.querySelector('summary').focus();
  }
});
document.addEventListener('click', event => {
  if (mobileMenu?.open && !mobileMenu.contains(event.target)) mobileMenu.open = false;
});

const demo = document.querySelector('[data-demo]');
if (demo) {
  const stages = [...demo.querySelectorAll('[data-stage]')];
  function showStage(stage, focus = false) {
    stages.forEach(tab => {
      const active = tab.dataset.stage === stage;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
      if (active && focus) tab.focus();
    });
  }
  stages.forEach((tab,index) => {
    tab.addEventListener('click', () => showStage(tab.dataset.stage));
    tab.addEventListener('keydown', event => {
      let next;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') next = (index + 1) % stages.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = stages.length - 1;
      if (next !== undefined) { event.preventDefault(); showStage(stages[next].dataset.stage, true); }
    });
  });
  demo.querySelector('[data-show-output]').addEventListener('click', () => showStage('output', true));
  function textElement(tag, text, className) {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  demo.querySelectorAll('[data-example]').forEach(button => button.addEventListener('click', () => {
    const item = examples.find(example => example.id === button.dataset.example);
    if (!item) return;
    demo.querySelectorAll('[data-example]').forEach(control => control.setAttribute('aria-pressed', String(control === button)));
    demo.querySelector('[data-brief]').textContent = pick(item.brief);
    demo.querySelector('[data-plan-title]').textContent = pick(item.title);
    demo.querySelector('[data-team]').replaceChildren(...item.team.map(([name,tr,en]) => {
      const row = document.createElement('div'); row.className = 'teammate';
      const copy = document.createElement('span');
      copy.append(textElement('b',name), textElement('small',t(tr,en)));
      row.append(textElement('span',name[0],'initial'),copy);
      return row;
    }));
    demo.querySelector('[data-tasks]').replaceChildren(...item.tasks.map(([tr,en,name],index) => {
      const row = document.createElement('li');
      row.append(textElement('span',String(index+1).padStart(2,'0'),'task-number'),textElement('span',t(tr,en)),textElement('small',name));
      return row;
    }));
    demo.querySelector('[data-output-title]').textContent = pick(item.output);
    demo.querySelector('[data-output-format]').textContent = pick(item.format);
    const check = demo.querySelector('[data-output-bullets] .icon');
    demo.querySelector('[data-output-bullets]').replaceChildren(...item.bullets.map(bullet => {
      const row = document.createElement('li');
      if (check) row.append(check.cloneNode(true));
      row.append(document.createTextNode(pick(bullet)));
      return row;
    }));
    showStage('plan');
    demo.querySelector('[data-demo-status]').textContent = `${pick(item.label)}: ${t('ekip ve iş planı güncellendi.','team and plan updated.')}`;
    const content = demo.querySelector('.demo-content');
    content.classList.remove('is-changing');
    if (!reducedMotion.matches) requestAnimationFrame(() => content.classList.add('is-changing'));
  }));
}

// Native details remain usable without JavaScript; only coordinate the department accordion.
document.querySelectorAll('.department').forEach(detail => detail.addEventListener('toggle', () => {
  if (detail.open) document.querySelectorAll('.department').forEach(other => { if (other !== detail) other.open = false; });
}));

let scrollPending = false;
function updateProgress() {
  const max = document.documentElement.scrollHeight - innerHeight;
  document.documentElement.style.setProperty('--reading-progress', String(max > 0 ? Math.min(1,Math.max(0,scrollY/max)) : 0));
  scrollPending = false;
}
addEventListener('scroll', () => { if (!scrollPending) { scrollPending = true; requestAnimationFrame(updateProgress); } }, {passive:true});
addEventListener('resize', updateProgress, {passive:true});
updateProgress();

if ('IntersectionObserver' in window && !reducedMotion.matches) {
  const targets = document.querySelectorAll('.section-head, .journal-head, .journal-card, .connections-copy, .apps-section, .faq-section > div:first-child');
  const observer = new IntersectionObserver(entries => entries.forEach(entry => {
    if (entry.isIntersecting) { entry.target.classList.add('is-visible'); observer.unobserve(entry.target); }
  }), {threshold:.06, rootMargin:'0px 0px 60px 0px'});
  targets.forEach(target => { target.setAttribute('data-reveal',''); observer.observe(target); });
  document.documentElement.classList.add('motion-ready');
}
