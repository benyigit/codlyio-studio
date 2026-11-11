import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { examples } from '../landing-data.js';
import { articles } from './journal.mjs';

const origin = 'https://www.codlyio.com';
const studio = 'https://studio.codlyio.com';
const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const paths = {
  arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  diagonal: '<path d="M5 19 19 5M5 5h14v14"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  research: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5M7.5 10.5h6M10.5 7.5v6"/>',
  code: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16"/>',
  design: '<path d="m12 3 9 9-9 9-9-9zM12 3v18M3 12h18"/>',
  growth: '<path d="M4 20V10m8 10V4m8 16v-7M3 5l5-2"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h4"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM8 12l3 3 5-6"/>',
  moon: '<path d="M20 14.2A8 8 0 0 1 9.8 4 8.2 8.2 0 1 0 20 14.2Z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  desktop: '<rect x="3" y="4" width="18" height="12" rx="1"/><path d="M12 16v4M8 20h8"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 5h4M11 19h2"/>',
  menu: '<path d="M4 8h16M4 16h16"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>'
};
export const icon = (name, extra = '') => `<svg class="icon ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.arrow}</svg>`;
const choose = lang => (tr, en) => lang === 'en' ? en : tr;
const homePath = lang => lang === 'en' ? '/en' : '/';
const articlePath = (lang, slug) => `${lang === 'en' ? '/en' : ''}/journal/${slug}`;
const pick = (value, lang) => value[lang === 'en' ? 1 : 0];
const logo = () => '<img class="brand-mark" src="/brand-mark.png" width="32" height="32" alt=""><span class="brand-name">codlyio<span>studio</span></span>';

function head(lang, {title, description, path, alternate, article}) {
  const t = choose(lang);
  const structured = article ? {
    '@context':'https://schema.org', '@type':'BlogPosting', headline:pick(article.title, lang), description,
    mainEntityOfPage:origin + path, inLanguage:lang, datePublished:'2026-11-11', dateModified:'2026-11-11',
    author:{'@type':'Organization',name:'Codlyio',url:origin}, publisher:{'@type':'Organization','@id':origin + '/#organization',name:'Codlyio',url:origin,logo:{'@type':'ImageObject',url:origin + '/assets/brand/icon-512.png'}},
    image:origin + '/assets/marketing/social-card.png'
  } : {
    '@context':'https://schema.org', '@graph':[
      {'@type':'Organization','@id':origin + '/#organization',name:'Codlyio',url:origin,logo:origin + '/assets/brand/icon-512.png',email:'info@codlyio.com'},
      {'@type':'WebSite','@id':origin + '/#website',url:origin + '/',name:'Codlyio',alternateName:'Codlyio Studio',description:t('Yapay zekâ ekipleri ve iş akışları için çalışma alanı.','A workspace for AI teams and workflows.'),publisher:{'@id':origin + '/#organization'},inLanguage:['tr','en']},
      {'@type':'WebPage','@id':origin + path,url:origin + path,name:title,description,inLanguage:lang,isPartOf:{'@id':origin + '/#website'}}
    ]
  };
  return `<meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escape(title)}</title>
    <meta name="description" content="${escape(description)}">
    <meta name="robots" content="index,follow,max-image-preview:large">
    <meta name="theme-color" content="#f7f7f5">
    <link rel="canonical" href="${origin}${path}">
    <link rel="alternate" hreflang="tr" href="${origin}${lang === 'tr' ? path : alternate}">
    <link rel="alternate" hreflang="en" href="${origin}${lang === 'en' ? path : alternate}">
    <link rel="alternate" hreflang="x-default" href="${origin}${lang === 'tr' ? path : alternate}">
    <meta property="og:type" content="${article ? 'article' : 'website'}">
    <meta property="og:site_name" content="Codlyio">
    <meta property="og:title" content="${escape(title)}">
    <meta property="og:description" content="${escape(description)}">
    <meta property="og:url" content="${origin}${path}">
    <meta property="og:locale" content="${lang === 'tr' ? 'tr_TR' : 'en_US'}">
    <meta property="og:locale:alternate" content="${lang === 'tr' ? 'en_US' : 'tr_TR'}">
    <meta property="og:image" content="${origin}/assets/marketing/social-card.png">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="Codlyio Studio — Your AI team, your workspace">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escape(title)}">
    <meta name="twitter:description" content="${escape(description)}">
    <meta name="twitter:image" content="${origin}/assets/marketing/social-card.png">
    <link rel="icon" href="/favicon.ico" sizes="32x32">
    <link rel="icon" href="/assets/brand/favicon-96.png" type="image/png" sizes="96x96">
    <link rel="icon" href="/favicon.svg" type="image/svg+xml">
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
    <link rel="manifest" href="/site.webmanifest">
    <link rel="preload" href="/assets/fonts/dm-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
    <script>try{var p=document.cookie.split('; ').find(function(v){return v.startsWith('codly-studio-theme=')});var theme=p?p.split('=')[1]:localStorage.getItem('codly-studio-theme');document.documentElement.classList.toggle('light-theme',theme!=='dark')}catch(e){document.documentElement.classList.add('light-theme')}</script>
    <link rel="stylesheet" href="/assets/fonts/fonts.css">
    <link rel="stylesheet" href="/landing.css">
    <script type="application/ld+json">${JSON.stringify(structured).replace(/</g,'\\u003c')}</script>`;
}

function header(lang, isArticle = false) {
  const t = choose(lang), home = homePath(lang);
  const prefix = isArticle ? home : '';
  const links = [['#studio',t('Çalışma alanı','Workspace')],['#how-it-works',t('Nasıl çalışır','How it works')],['#journal',t('Notlar','Journal')]];
  return `<a class="skip-link" href="#main">${t('İçeriğe geç','Skip to content')}</a>
  <header class="site-header">
    <div class="header-inner page-width">
      <a class="brand" href="${home}" aria-label="${t('Codlyio ana sayfa','Codlyio home')}">${logo()}</a>
      <nav class="desktop-nav" aria-label="${t('Ana menü','Main navigation')}">${links.map(([href,label])=>`<a href="${prefix}${href}">${label}</a>`).join('')}</nav>
      <div class="header-actions"><a class="header-login" href="${studio}">${t('Giriş yap','Sign in')}</a><a class="button button-small" href="${studio}">${t('Studio’yu aç','Open Studio')}${icon('diagonal')}</a></div>
      <details class="mobile-menu"><summary aria-label="${t('Menüyü aç','Open menu')}">${icon('menu')}</summary><nav aria-label="${t('Mobil menü','Mobile navigation')}">${links.map(([href,label])=>`<a href="${prefix}${href}">${label}${icon('arrow')}</a>`).join('')}<a href="${studio}">${t('Giriş yap','Sign in')}${icon('diagonal')}</a></nav></details>
    </div><div class="reading-progress" aria-hidden="true"></div>
  </header>`;
}

function footer(lang, alternate, currentPath = homePath(lang)) {
  const t = choose(lang), home = homePath(lang);
  return `<footer class="site-footer" id="footer"><div class="page-width">
    <div class="footer-top"><a class="brand" href="${home}" aria-label="${t('Codlyio ana sayfa','Codlyio home')}">${logo()}</a><p>${t('İnsan yön verir. Ekip birlikte üretir.','People lead. The team works together.')}</p><a class="contact-link" href="mailto:info@codlyio.com">info@codlyio.com ${icon('diagonal')}</a></div>
    <div class="footer-middle"><nav aria-label="${t('Site bağlantıları','Site links')}"><a href="${home}#studio">Studio</a><a href="${home}#models">${t('Modeller ve bağlantılar','Models & connections')}</a><a href="${home}#apps">${t('Uygulamalar','Apps')}</a><a href="${home}#journal">${t('Notlar','Journal')}</a></nav><nav aria-label="${t('Yasal bilgiler','Legal information')}"><a href="/privacy">${t('Gizlilik','Privacy')}</a><a href="/terms">${t('Kullanım koşulları','Terms')}</a><a href="/cookies">${t('Çerezler','Cookies')}</a></nav><div class="footer-settings"><div class="language-picker" aria-label="${t('Dil seçimi','Select language')}">${icon('globe')}<a href="${lang === 'tr' ? currentPath : alternate}" lang="tr" hreflang="tr" data-language="tr" ${lang === 'tr' ? 'aria-current="page"' : ''}>Türkçe</a><span>/</span><a href="${lang === 'en' ? currentPath : alternate}" lang="en" hreflang="en" data-language="en" ${lang === 'en' ? 'aria-current="page"' : ''}>English</a></div><button class="theme-toggle" type="button" data-theme-toggle aria-label="${t('Koyu temaya geç','Switch to dark theme')}">${icon('moon')}<span data-theme-label>${t('Koyu tema','Dark theme')}</span></button></div></div>
    <div class="footer-wordmark" aria-hidden="true">codlyio</div>
    <div class="footer-bottom"><span>© 2026 Codlyio LLC.</span><span>Texas, USA</span><button class="back-top" type="button" data-back-top>${t('Başa dön','Back to top')}${icon('up')}</button></div>
  </div></footer>`;
}

function demoMarkup(lang) {
  const t = choose(lang), e = examples[0];
  return `<div class="workflow-demo" data-demo data-nosnippet>
    <div class="demo-top"><span class="mono">${t('ETKİLEŞİMLİ ÖRNEK','INTERACTIVE EXAMPLE')}</span><span class="demo-note">${t('Gerçek hesaplarında işlem yapmaz.','No actions on your real accounts.')}</span></div>
    <div class="example-picker" role="group" aria-label="${t('Bir örnek iş seç','Choose an example assignment')}">${examples.map((item,i)=>`<button type="button" data-example="${item.id}" aria-pressed="${i===0}"><span>${item.number}</span>${pick(item.label,lang)}${icon('diagonal')}</button>`).join('')}</div>
    <div class="demo-content"><div class="demo-brief"><div class="mono">${t('SENİN BRİFİN','YOUR BRIEF')}</div><p data-brief>${pick(e.brief,lang)}</p><div class="demo-team"><span class="mono">${t('BU İŞİN EKİBİ','THE TEAM FOR THIS JOB')}</span><div data-team>${e.team.map(([name,tr,en])=>`<div class="teammate"><span class="initial">${name[0]}</span><span><b>${name}</b><small>${t(tr,en)}</small></span></div>`).join('')}</div></div></div>
    <div class="demo-plan"><div class="plan-tabs" role="tablist" aria-label="${t('Örnek işin aşamaları','Example workflow stages')}"><button id="plan-tab" type="button" role="tab" aria-selected="true" aria-controls="plan-panel" data-stage="plan">${t('01 — İş planı','01 — Work plan')}</button><button id="output-tab" type="button" role="tab" aria-selected="false" aria-controls="output-panel" tabindex="-1" data-stage="output">${t('02 — Teslim','02 — Delivery')}</button></div>
    <div id="plan-panel" role="tabpanel" aria-labelledby="plan-tab"><p class="plan-title" data-plan-title>${pick(e.title,lang)}</p><ol class="plan-list" data-tasks>${e.tasks.map(([tr,en,name],i)=>`<li><span class="task-number">0${i+1}</span><span>${t(tr,en)}</span><small>${name}</small></li>`).join('')}</ol><div class="plan-bottom"><span>${icon('shield')}${t('Planı başlatmadan önce gözden geçir.','Review the plan before starting.')}</span><button class="text-button" type="button" data-show-output>${t('Örnek teslimi gör','See example delivery')}${icon('arrow')}</button></div></div>
    <div id="output-panel" role="tabpanel" aria-labelledby="output-tab" hidden><div class="delivery-sheet">${icon('file')}<p class="mono">${t('ÖRNEK TESLİM YAPISI','EXAMPLE DELIVERY OUTLINE')}</p><h3 data-output-title>${pick(e.output,lang)}</h3><p data-output-format>${pick(e.format,lang)}</p><ul data-output-bullets>${e.bullets.map(b=>`<li>${icon('check')}${pick(b,lang)}</li>`).join('')}</ul></div><p class="delivery-note">${t('Bu önizleme bir teslim şablonudur. Gerçek sonuçlar bağladığın model, kaynaklar ve verdiğin göreve göre oluşur.','This preview is a delivery outline. Actual results depend on the model, sources, and assignment you provide.')}</p></div>
    </div></div><p class="sr-only" role="status" data-demo-status></p>
  </div>`;
}

export function renderLanding(lang = 'tr') {
  const t = choose(lang), alternate = lang === 'tr' ? '/en' : '/';
  const title = t('Codlyio — Yapay Zekâ Ekibi ve İş Akışı Platformu','Codlyio — Your AI Team and Workflow Workspace');
  const description = t('Codlyio Studio’da yapay zekâ ekibini kur. Modellerini ve uygulamalarını bağla; araştırma, içerik ve geliştirme işlerini görevler, onaylar ve çıktılarla yönet.','Build your AI team in Codlyio Studio. Connect models and apps, then organize research, content, and development with tasks, approvals, and shared outputs.');
  const departments = [
    ['research','01',t('Araştırma & strateji','Research & strategy'),t('Kaynakları topla. Fikirleri karşılaştır. Bir sonraki karar için zemin hazırla.','Gather sources. Compare ideas. Build the foundation for your next decision.'),'Oliver · Emma · Daniel'],
    ['code','02',t('Geliştirme & kalite','Engineering & quality'),t('Gereksinimleri netleştir, uygulama taslakları ve inceleme listeleri hazırla.','Clarify requirements and prepare implementation drafts and review checklists.'),'Ethan · Liam · Grace'],
    ['design','03',t('Tasarım & içerik','Design & content'),t('Markanın dilini, görsel yönünü ve içerik planını aynı brief etrafında kur.','Build your brand voice, visual direction, and content plan around one brief.'),'Chloe · Noah · Ava · Leo'],
    ['growth','04',t('Büyüme & operasyon','Growth & operations'),t('Kampanya fikirlerini, destek notlarını ve günlük işleri ortak bir planda topla.','Bring campaign ideas, support notes, and daily operations into a shared plan.'),'Maya · Zoe · Lily · Jack']
  ];
  const faq = [
    [t('Codlyio tam olarak ne yapıyor?','What exactly does Codlyio do?'),t('Codlyio Studio, yapay zekâ modellerini görevleri ve uzmanlıkları olan dijital çalışanlar olarak düzenlediğin bir çalışma alanıdır. Yöneticiyle hedefini netleştirir; planları, görevleri, çıktıları ve işlem onaylarını aynı yerde takip edersin.','Codlyio Studio is a workspace where you organize AI models as digital teammates with roles and assignments. Set an outcome with the Manager, then follow plans, tasks, outputs, and action approvals in one place.')],
    [t('Başlamak için neyi bağlamam gerekiyor?','What do I need to connect to get started?'),t('Önce hesabını ve çalışma alanını oluştur. Ardından yönetici ve kullanmak istediğin çalışanlar için desteklenen bir model bağlantısı ayarla. Dış uygulamalarda iş yapılacaksa ilgili hesabı ayrıca bağlaman ve gerekli izinleri vermen gerekir.','First create an account and workspace. Then configure a supported model connection for the Manager and the teammates you want to use. Work involving external apps also requires connecting the relevant account and granting access.')],
    [t('Uygulamalarıma kendiliğinden erişir mi?','Can it access my apps automatically?'),t('Hayır. Uygulama hesabını sen bağlarsın. Erişim, o hesabın izinleriyle sınırlıdır; desteklenen dış işlemler için onay akışı bulunur. Bağlanabilirlik, uygulamanın sağlayıcı koşullarına ve Codlyio’daki bağlantı yapılandırmasına bağlıdır.','No. You connect each app account. Access is limited to that account’s permissions, and supported external actions have an approval flow. Availability depends on the provider’s requirements and the connection configuration in Codlyio.')],
    [t('Sayfadaki örnekler gerçek bir işi başlatıyor mu?','Do the examples on this page start real work?'),t('Hayır. Buradaki örnekler iş bölümü ve teslim yapısını anlatan etkileşimli bir turdur. Gerçek bir görev için Studio’da oturum açıp model ve gerektiğinde uygulama bağlantılarını ayarlamalısın.','No. These are interactive examples of task assignments and delivery structures. To run a real task, sign in to Studio and configure a model plus any app connections the work needs.')],
    [t('Mobil ve masaüstü uygulamalar hazır mı?','Are mobile and desktop apps available?'),t('Şu anda Studio’yu tarayıcıdan kullanabilirsin. macOS, Windows, iOS ve Android uygulamaları planlanıyor; henüz bir indirme veya çıkış tarihi duyurmadık.','You can use Studio in your browser now. macOS, Windows, iOS, and Android apps are planned; downloads and release dates have not been announced.')]
  ];
  return `<!doctype html><html lang="${lang}"><head>${head(lang,{title,description,path:homePath(lang),alternate})}</head><body>
  ${header(lang)}<main id="main">
  <section class="hero page-width" aria-labelledby="hero-title">
    <div class="hero-overline"><span class="mono">${t('YAPAY ZEKÂ EKİBİNİN ÇALIŞMA ALANI','A WORKSPACE FOR YOUR AI TEAM')}</span><span class="mono hero-index">CODLYIO / STUDIO</span></div>
    <div class="hero-layout"><h1 id="hero-title">${t('İşi sen tarif et.','Your next big idea.')}<br><em>${t('Birlikte ilerleyin.','A team behind it.')}</em></h1><div class="hero-aside"><p>${t('Araştıran, tasarlayan, geliştiren bir yapay zekâ ekibi. Aynı hedefe bakan çalışanlar. Her adımında söz sahibi olduğun bir çalışma alanı.','An AI team for research, design, and development. Teammates working toward one goal. A workspace where you stay involved at every step.')}</p><a class="hero-cta" href="${studio}"><span>${t('Ekibini kur','Build your team')}</span><span class="arrow-disc">${icon('diagonal')}</span></a><span class="hero-footnote">${t('Senin modellerin. Senin bağlantıların. Senin kararların.','Your models. Your connections. Your decisions.')}</span></div></div>
    <div class="hero-baseline"><span>${t('FİKİRDEN İŞE, AYNI MASADA.','FROM IDEA TO WORK, AT THE SAME TABLE.')}</span><a href="#studio">${t('Çalışma alanını keşfet','Explore the workspace')}${icon('arrow')}</a></div>
  </section>
  <section class="office-section page-width" id="studio" aria-labelledby="office-heading">
    <div class="office-caption"><div><span class="window-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>studio.codlyio.com</span></div><span class="mono">${t('ÇALIŞMA ALANI ÖNİZLEMESİ','WORKSPACE PREVIEW')}</span></div>
    <div class="office-stage"><img src="/assets/marketing/studio-office.webp" srcset="/assets/marketing/studio-office-small.webp 960w, /assets/marketing/studio-office.webp 1440w" sizes="(max-width: 760px) 100vw, 90vw" width="1440" height="850" alt="${t('Codlyio Studio ofisi: departman odaları, çalışma masaları, toplantı alanı ve dijital çalışanlar.','The Codlyio Studio office with department rooms, workstations, meeting spaces, and digital teammates.')}" fetchpriority="high"><div class="office-stamp"><img src="/brand-mark.png" width="24" height="24" alt=""><span>${t('Bir ofis. Ortak bir hedef.','One office. One shared goal.')}</span></div></div>
    <div class="office-bottom"><h2 id="office-heading">${t('Ekip görünür.','See the team.')} <em>${t('İş takip edilebilir.','Follow the work.')}</em></h2><p>${t('Görevler, çalışanlar ve çıktılar birbirinden kopmasın. İşin kimde olduğunu ve sırada ne bulunduğunu Studio’da bir arada gör.','Keep tasks, teammates, and outputs connected. See who owns the work and what comes next, together in Studio.')}</p></div>
  </section>
  <section class="workflow-section page-width section-space" id="how-it-works" aria-labelledby="workflow-heading"><div class="section-head"><span class="section-number mono">01 / ${t('İŞİN AKIŞI','THE WORKFLOW')}</span><div><h2 id="workflow-heading">${t('Bir hedef söyle.','Start with a goal.')}<br><em>${t('İşi parçalara ayıralım.','Give it a working plan.')}</em></h2><p>${t('Bir örnek seç. Kimlerin devreye girdiğini, hangi adımların izlendiğini ve nasıl bir teslim bekleyebileceğini gör.','Choose an example. See who gets involved, the steps in the plan, and the kind of delivery you can review.')}</p></div></div>${demoMarkup(lang)}</section>
  <section class="team-section section-space" id="team" aria-labelledby="team-heading"><div class="page-width"><div class="section-head"><span class="section-number mono">02 / ${t('AYNI EKİPTE','ON THE SAME TEAM')}</span><div><h2 id="team-heading">${t('Her işin','Every job deserves')}<br><em>${t('bir uzmanı var.','its own specialist.')}</em></h2><p>${t('Yöneticinin etrafında farklı uzmanlıklar. Çalışanların adını, talimatlarını ve kullandığı modeli işine göre düzenle.','Different specialties, coordinated by your Manager. Customize each teammate’s name, instructions, and model for the work.')}</p></div></div><div class="department-list">${departments.map(([symbol,no,name,copy,people],i)=>`<details class="department" ${i===0?'open':''}><summary><span class="dept-no mono">${no}</span>${icon(symbol)}<h3>${name}</h3><span class="department-toggle">${icon('plus')}</span></summary><div class="department-body"><p>${copy}</p><div><span class="mono">${t('BAŞLANGIÇ EKİBİ','STARTER TEAM')}</span><p class="people-names">${people}</p><a class="text-link" href="${studio}">${t('Çalışanlarını tanı','Meet your teammates')}${icon('diagonal')}</a></div></div></details>`).join('')}</div><div class="team-control">${icon('shield')}<span>${t('Uzmanlık, erişim yetkisi değildir. Model bağlantılarını ve uygulama izinlerini sen belirlersin.','Expertise is not access. You decide which models and app permissions to connect.')}</span></div></div></section>
  <section class="connections-section page-width section-space" id="models" aria-labelledby="connections-heading"><div class="connections-copy"><span class="mono">03 / ${t('SENİN ARAÇLARIN','YOUR TOOLS')}</span><h2 id="connections-heading">${t('Alıştığın araçlar.','Familiar tools.')}<br><em>${t('Ortak bir masa.','One shared desk.')}</em></h2><p>${t('Bir çalışana Claude, diğerine OpenAI ya da uyumlu bir model bağla. İhtiyaç duyduğun uygulamaları çalışma alanına ekle. Bağlantıları hesap ve çalışma alanı bazında yönet.','Connect Claude to one teammate and OpenAI or a compatible model to another. Bring the apps you need into your workspace. Manage connections by account and workspace.')}</p><a class="text-link" href="${studio}">${t('Bağlantılarını düzenle','Set up your connections')}${icon('diagonal')}</a></div><div class="connections-board"><div class="connection-center"><img src="/brand-mark.png" alt="" width="44" height="44"><span>codlyio</span><small>${t('ÇALIŞMA ALANIN','YOUR WORKSPACE')}</small></div><div class="app-orbit" aria-label="${t('Örnek uygulama bağlantıları','Example app connections')}">${[['gmail','Gmail'],['github','GitHub'],['notion','Notion'],['slack','Slack'],['google-calendar','Google Calendar'],['instagram','Instagram']].map(([file,name],i)=>`<div class="orbit-app orbit-${i}"><img src="/assets/integrations/${file}.svg" width="30" height="30" alt=""><span>${name}</span></div>`).join('')}</div><div class="model-names"><span>Anthropic</span><span>OpenAI</span><span>Gemini</span><span>${t('Yerel modeller','Local models')}</span></div></div><p class="connections-note">${t('Model hesabı ve gerekli bağlantı kurulumu gerekir. Uygulamaların kullanılabilirliği ve işlem kapsamı sağlayıcı izinlerine bağlıdır.','A model account and connection setup are required. App availability and supported actions depend on provider permissions.')}</p></section>
  <section class="journal-section page-width section-space" id="journal" aria-labelledby="journal-heading"><span id="blog" class="anchor-alias"></span><div class="journal-head"><div><span class="mono">${t('CODLYIO NOTLARI','THE CODLYIO JOURNAL')}</span><h2 id="journal-heading">${t('Çalışmaya dair','Notes on')} <em>${t('birkaç not.','working together.')}</em></h2></div><p>${t('Daha iyi brief’ler, daha net roller, daha anlamlı çıktılar.','Better briefs, clearer roles, more useful outputs.')}</p></div><div class="journal-grid">${articles.map((a,i)=>`<a class="journal-card" href="${articlePath(lang,a.slug)}"><div class="journal-art art-${a.art}" aria-hidden="true">${a.art==='team'?'<span class="art-person p-one">01</span><span class="art-person p-two">02</span><span class="art-person p-three">03</span><span class="art-desk"></span>':a.art==='workflow'?'<span class="art-line"></span><span class="art-node n-one">A</span><span class="art-node n-two">B</span><span class="art-node n-three">C</span>':'<span class="model-disc disc-one"></span><span class="model-disc disc-two"></span><span class="model-disc disc-three"></span>'}<span class="art-caption">CODLYIO — FIELD NOTES / 0${i+1}</span></div><div class="journal-meta mono"><span>${pick(a.category,lang)}</span><span>${t('3 DK','3 MIN')}</span></div><h3>${pick(a.title,lang)}</h3><p>${pick(a.description,lang)}</p><span class="text-link">${t('Notu oku','Read the note')}${icon('diagonal')}</span></a>`).join('')}</div></section>
  <section class="apps-section page-width" id="apps"><div><span class="mono">${t('SIRADAKİ ADIM','WHAT’S NEXT')}</span><h2>${t('Masan,','Your desk,')} <em>${t('yanında.','wherever you are.')}</em></h2><p>${t('Bugün tarayıcıda. Masaüstü ve mobil uygulamalar sırada.','In your browser today. Desktop and mobile apps are next.')}</p></div><div class="platform-list">${[['desktop','macOS'],['desktop','Windows'],['phone','iOS'],['phone','Android']].map(([type,name])=>`<div>${icon(type)}<strong>${name}</strong><span>${t('Planlanıyor','Planned')}</span></div>`).join('')}</div></section>
  <section class="faq-section page-width section-space" aria-labelledby="faq-heading"><div><span class="mono">${t('BAŞLAMADAN ÖNCE','BEFORE YOU BEGIN')}</span><h2 id="faq-heading">${t('Aklında','A few')}<br><em>${t('kalanlar.','good questions.')}</em></h2></div><div class="faq-list">${faq.map(([q,a])=>`<details><summary>${q}${icon('plus')}</summary><p>${a}</p></details>`).join('')}</div></section>
  <section class="closing-section"><div class="page-width"><span class="mono">${t('BİR SONRAKİ İŞİNE YER AÇ.','MAKE ROOM FOR YOUR NEXT IDEA.')}</span><a class="closing-link" href="${studio}"><h2>${t('Hadi,','Let’s')} <em>${t('işe koyulalım.','get to work.')}</em></h2><span>${icon('diagonal')}</span></a><div class="closing-bottom"><p>${t('Çalışma alanını oluştur. Modellerini bağla. İlk hedefini belirle.','Create your workspace. Connect your models. Set your first goal.')}</p><span>${t('Studio’yu aç','Open Studio')} ↗</span></div></div></section>
  </main>${footer(lang,alternate)}<script type="module" src="/landing.js"></script></body></html>`;
}

export function renderArticle(lang, article) {
  const t = choose(lang), path = articlePath(lang,article.slug), alternate = articlePath(lang === 'tr' ? 'en' : 'tr',article.slug);
  const title = pick(article.title,lang), description = pick(article.description,lang);
  return `<!doctype html><html lang="${lang}"><head>${head(lang,{title:title+' | Codlyio',description,path,alternate,article})}</head><body>${header(lang,true)}<main id="main" class="article-main page-width"><a class="text-link article-back" href="${homePath(lang)}#journal">${icon('arrow','reverse')} ${t('Tüm notlar','All notes')}</a><article><div class="article-meta mono"><span>${pick(article.category,lang)}</span><span>${t('11 KASIM 2026 · 3 DK OKUMA','11 NOVEMBER 2026 · 3 MIN READ')}</span></div><h1>${title}</h1><p class="article-intro">${description}</p><p class="article-byline">${t('Codlyio ekibinden çalışma notları.','Working notes from the Codlyio team.')}</p><div class="article-body">${article.sections.map(([heading,body],i)=>`<section><span class="mono">0${i+1}</span><div><h2>${pick(heading,lang)}</h2><p>${pick(body,lang)}</p></div></section>`).join('')}</div><aside class="article-cta"><div><span class="mono">CODLYIO STUDIO</span><h2>${t('Kendi ekibinle dene.','Try it with your own team.')}</h2></div><a class="button" href="${studio}">${t('Studio’yu aç','Open Studio')}${icon('diagonal')}</a></aside></article><nav class="related-notes" aria-label="${t('Diğer notlar','More notes')}">${articles.filter(a=>a.slug!==article.slug).map(a=>`<a href="${articlePath(lang,a.slug)}"><span class="mono">${pick(a.category,lang)}</span><span>${pick(a.title,lang)}</span>${icon('arrow')}</a>`).join('')}</nav></main>${footer(lang,alternate,path)}<script type="module" src="/landing.js"></script></body></html>`;
}

export function marketingPages() {
  const pages = new Map([['/',renderLanding('tr')],['/en',renderLanding('en')]]);
  for (const lang of ['tr','en']) for (const article of articles) pages.set(articlePath(lang,article.slug),renderArticle(lang,article));
  return pages;
}

export async function buildMarketing(output) {
  for (const [path,html] of marketingPages()) {
    const file = join(output,path === '/' ? 'index.html' : path.slice(1)+'.html');
    await mkdir(dirname(file),{recursive:true});
    await writeFile(file,html);
  }
  await writeFile(join(output,'sitemap.xml'),renderSitemap());
}

export function renderSitemap() {
  const routes = [...marketingPages().keys(),'/privacy','/terms','/cookies'];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${routes.map(path=>`  <url><loc>${origin}${path}</loc></url>`).join('\n')}\n</urlset>\n`;
}
