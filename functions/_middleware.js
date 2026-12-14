/**
 * functions/_middleware.js — routage SPA + SEO dynamique (Cloudflare Pages)
 *
 * ⚠️ IMPORTANT LORS D'UNE MISE À JOUR :
 * REMPLACER TOUT LE CONTENU du fichier (Ctrl+A → Suppr → Coller).
 * Ne JAMAIS coller ce code à la suite de l'ancien : la fonction
 * « onRequest » ne doit être exportée qu'UNE SEULE fois dans ce
 * fichier, sinon le build Cloudflare échoue avec l'erreur
 * « Multiple exports with the same name "onRequest" ».
 */
/* Un texte est visible si non dépublié et si sa date de publication
   (quand elle existe et est lisible) est passée — même règle que le site */
const isLive=p=>{
  if(!p||p.published===false)return false;
  if(p.publishDate){const t=Date.parse(p.publishDate);if(!Number.isNaN(t)&&t>Date.now())return false;}
  return true;
};
/* Date d'un texte : publishDate (ISO) sinon le champ « date » saisi à la main
   (formats rencontrés : 07/12/25 23:49 · 02/12/2025 13:44 · 31 octobre 2025).
   Renvoie un objet Date ou null si rien n'est lisible (jamais « aujourd'hui »). */
const MOIS={janvier:0,'février':1,fevrier:1,mars:2,avril:3,mai:4,juin:5,juillet:6,'août':7,aout:7,septembre:8,octobre:9,novembre:10,'décembre':11,decembre:11};
const postDate=p=>{
  if(p&&p.publishDate){const t=Date.parse(p.publishDate);if(!Number.isNaN(t))return new Date(t);}
  const s=String((p&&p.date)||'').trim().toLowerCase();
  let m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if(m){let y=+m[3];if(y<100)y+=2000;return new Date(Date.UTC(y,+m[2]-1,+m[1],+(m[4]||12),+(m[5]||0)));}
  m=s.match(/^(\d{1,2})(?:er)?\s+([a-zéû]+)\s+(\d{4})/);
  if(m&&MOIS[m[2]]!==undefined)return new Date(Date.UTC(+m[3],MOIS[m[2]],+m[1],12));
  return null;
};
/* Sections : noms, adresses et visibilité réglés dans L'Horloger (sections-config.json) */
const SECTION_DEFAULTS=[
  ['blog','heures','Heures','daily','0.9'],['audio','minutes','Minutes','weekly','0.7'],['univers','secondes','Secondes','weekly','0.7'],
  ['oeuvres','saisons','Saisons','monthly','0.6'],['apropos','un-instant','Un instant','monthly','0.5'],['contact','entretemps','Entretemps','monthly','0.5']
];
const readSections=async(readAsset)=>{
  let sc={};
  try{const r=await readAsset('/data/sections-config.json');if(r.ok)sc=await r.json();}catch(e){}
  return SECTION_DEFAULTS.map(([key,route,name,cf,pr])=>({
    key,cf,pr,
    route:String(sc['route_'+key]||route).replace(/^\/+|\/+$/g,'')||route,
    name:String(sc['name_'+key]||name),
    show:sc['show_'+key]!==false
  }));
};
const escAttr=s=>String(s||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
/* Remplace titre, description, canonical et Open Graph dans le HTML servi */
const setMeta=(html,o)=>{
  const t=escAttr(o.title),d=o.desc!=null?escAttr(o.desc):null,u=escAttr(o.url);
  html=html.replace(/<title>[^<]*<\/title>/,`<title>${t}</title>`);
  html=html.replace(/<meta property="og:title"[^>]*>/,`<meta property="og:title" content="${t}">`);
  html=html.replace(/<meta name="twitter:title"[^>]*>/,`<meta name="twitter:title" content="${t}">`);
  html=html.replace(/<meta property="og:url"[^>]*>/,`<meta property="og:url" content="${u}">`);
  html=html.replace(/<link rel="canonical"[^>]*>/,`<link rel="canonical" href="${u}">`);
  if(d!==null){
    html=html.replace(/<meta name="description"[^>]*>/,`<meta name="description" content="${d}">`);
    html=html.replace(/<meta property="og:description"[^>]*>/,`<meta property="og:description" content="${d}">`);
    html=html.replace(/<meta name="twitter:description"[^>]*>/,`<meta name="twitter:description" content="${d}">`);
  }
  if(o.img){
    const i=escAttr(o.img);
    html=html.replace(/<meta property="og:image"[^>]*>/,`<meta property="og:image" content="${i}">`);
    html=html.replace(/<meta name="twitter:image"[^>]*>/,`<meta name="twitter:image" content="${i}">`);
  }
  if(o.ogType) html=html.replace(/<meta property="og:type"[^>]*>/,`<meta property="og:type" content="${escAttr(o.ogType)}">`);
  return html;
};
export async function onRequest(context) {
  const url = new URL(context.request.url);
  const path = url.pathname;
  if(path.startsWith('/api/')||path.startsWith('/admin')) return context.next();

  /* Lecture des fichiers statiques du site : via le binding ASSETS quand il
     existe (pas de sous-requête réseau vers soi-même), sinon fetch classique */
  const readAsset = (p) => {
    const req = new Request(new URL(p, url.origin).toString());
    return (context.env && context.env.ASSETS) ? context.env.ASSETS.fetch(req) : fetch(req);
  };

  if(path==='/sitemap.xml'){
    try{
      const d=await readAsset('/data/posts.json').then(r=>r.json());
      const posts=(d.posts||[]).filter(isLive);
      const b='https://jydielintime.com',now=new Date().toISOString().split('T')[0];
      let x='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
      x+=`<url><loc>${b}/</loc><changefreq>daily</changefreq><priority>1.0</priority><lastmod>${now}</lastmod></url>\n`;
      /* Sections visibles seulement, à leur adresse réglée dans L'Horloger */
      (await readSections(readAsset)).filter(s=>s.show).forEach(s=>{
        x+=`<url><loc>${b}/${encodeURI(s.route)}</loc><changefreq>${s.cf}</changefreq><priority>${s.pr}</priority></url>\n`;
      });
      posts.forEach(p=>{
        /* Pas de date lisible : pas de lastmod (plutôt qu'une fausse date du jour) */
        const pd=postDate(p);
        const lm=pd?`<lastmod>${pd.toISOString().split('T')[0]}</lastmod>`:'';
        x+=`<url><loc>${b}/article/${encodeURI(p.slug)}</loc>${lm}<changefreq>monthly</changefreq><priority>0.8</priority></url>\n`;
      });
      x+='</urlset>';
      return new Response(x,{headers:{'content-type':'application/xml;charset=utf-8','cache-control':'public,max-age=3600'}});
    }catch(e){return context.next();}
  }

  if(path==='/feed.xml'){
    try{
      const d=await readAsset('/data/posts.json').then(r=>r.json());
      /* Les 20 plus récents, triés par date réelle (les textes sans date lisible en dernier) */
      const posts=(d.posts||[]).filter(isLive).map((p,i)=>({p,i,t:(postDate(p)||{getTime:()=>-1}).getTime()}))
        .sort((a,b)=>(b.t-a.t)||(a.i-b.i)).map(o=>o.p).slice(0,20);
      const b='https://jydielintime.com';
      const esc=s=>(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      let r='<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n<channel>\n';
      r+=`<title>JyDiel In-Time</title>\n<link>${b}</link>\n<description>Poésie, prière et méditation par J.Y.D.</description>\n<language>fr</language>\n`;
      r+=`<atom:link href="${b}/feed.xml" rel="self" type="application/rss+xml"/>\n`;
      r+=`<lastBuildDate>${new Date().toUTCString()}</lastBuildDate>\n`;
      posts.forEach(p=>{
        const pd=postDate(p);
        r+=`<item>\n<title>${esc(p.title)}</title>\n<link>${b}/article/${p.slug}</link>\n`;
        r+=`<guid isPermaLink="true">${b}/article/${p.slug}</guid>\n`;
        r+=`<description>${esc(p.excerpt||(p.body||'').substring(0,200))}</description>\n`;
        if(pd) r+=`<pubDate>${pd.toUTCString()}</pubDate>\n`;
        if(p.tag) r+=`<category>${esc(p.tag)}</category>\n`;
        r+='</item>\n';
      });
      r+='</channel>\n</rss>';
      return new Response(r,{headers:{'content-type':'application/rss+xml;charset=utf-8','cache-control':'public,max-age=3600'}});
    }catch(e){return context.next();}
  }

  if(path.match(/\.\w{2,5}$/)&&!path.startsWith('/article/')) return context.next();

  const redir={'/blog':'/heures','/univers':'/secondes','/apropos':'/un-instant','/contact':'/entretemps','/audio':'/minutes','/oeuvres':'/saisons'};
  const clean=path.replace(/\/+$/,'');
  if(redir[clean]) return Response.redirect(new URL(redir[clean],url.origin).toString(),301);

  const B='https://jydielintime.com',SITE='JyDiel In-Time';
  const sections=await readSections(readAsset);
  const sec=sections.find(s=>'/'+s.route===clean)||null;
  const spa=['/heures','/minutes','/secondes','/saisons','/un-instant','/entretemps','/confidentialite'];
  const isSpa=!!sec||spa.includes(clean)||path.startsWith('/article/')||path.startsWith('/custom-');
  /* Adresse inconnue : même page (le site affiche « Cet instant n'existe pas »),
     mais avec un vrai code 404 et noindex, au lieu d'un faux 200 (« soft 404 »).
     Exceptions : l'accueil et les dossiers d'outils (L'Horloger, admin). */
  const known=isSpa||clean===''||clean==='/'||clean==='/index.html'||/^\/(horloger|admin|api|media|images|docs|tools|icons)(\/|$)/.test(clean);
  if(!known){
    const r404=await readAsset('/index.html');
    let h404=await r404.text();
    h404=h404.replace(/<meta name="robots"[^>]*>/,'<meta name="robots" content="noindex">');
    return new Response(h404,{status:404,headers:{'content-type':'text/html;charset=utf-8','cache-control':'public,max-age=300'}});
  }
  if(!isSpa) return context.next();

  const res=await readAsset('/index.html');
  let html=await res.text();
  let status=200;
  /* Section masquée dans L'Horloger : accessible par son adresse mais non indexée */
  if(sec&&!sec.show) html=html.replace(/<meta name="robots"[^>]*>/,'<meta name="robots" content="noindex">');

  /* Chaque section a son propre titre et sa propre adresse canonique (avant :
     toutes déclaraient l'accueil comme canonique et n'étaient pas indexées). */
  if(sec) html=setMeta(html,{title:`${sec.name} — ${SITE}`,url:`${B}/${encodeURI(sec.route)}`});
  else if(clean==='/confidentialite') html=setMeta(html,{title:`Confidentialité — ${SITE}`,url:`${B}/confidentialite`});
  else if(path.startsWith('/custom-')) html=setMeta(html,{title:`${clean.replace('/custom-','').replace(/-/g,' ')} — ${SITE}`,url:`${B}${encodeURI(clean)}`});

  /* Articles : balises propres pour tous les visiteurs (robots, aperçus de partage, navigateurs) */
  if(path.startsWith('/article/')){
    try{
      const slug=decodeURIComponent(path.replace('/article/','').replace(/\/+$/,''));
      const pd=await readAsset('/data/posts.json').then(r=>r.json());
      const p=(pd.posts||[]).find(x=>x.slug===slug&&isLive(x));
      if(!p){
        /* Texte inexistant ou pas encore publié : 404 + noindex (le site affiche « Article introuvable ») */
        status=404;
        html=html.replace(/<meta name="robots"[^>]*>/,'<meta name="robots" content="noindex">');
      }
      if(p){
        const desc=String(p.excerpt||'Poésie, prière et méditation').replace(/\s+/g,' ').trim().substring(0,200);
        const img=p.cover||p.thumb||'/images/clock.jpg';
        const imgUrl=img.startsWith('http')?img:B+(img.startsWith('/')?img:'/'+img);
        const aUrl=B+'/article/'+encodeURI(slug);
        html=setMeta(html,{title:`${p.title||SITE} — ${SITE}`,desc,url:aUrl,img:imgUrl,ogType:'article'});
        /* Données structurées BlogPosting pour les moteurs */
        const ld={
          '@context':'https://schema.org','@type':'BlogPosting',
          headline:p.title||'',description:p.excerpt||'',image:imgUrl,url:aUrl,
          inLanguage:'fr',
          datePublished:p.publishDate||undefined,
          author:{'@type':'Person',name:p.author||'J.Y.D.'},
          publisher:{'@type':'Organization',name:'JyDiel In-Time',url:'https://jydielintime.com'}
        };
        const ldJson=JSON.stringify(ld).replace(/</g,'\\u003c');
        html=html.replace('</head>',`<script type="application/ld+json">${ldJson}</script>\n</head>`);
      }
    }catch(e){}
  }
  return new Response(html,{status,headers:{'content-type':'text/html;charset=utf-8','cache-control':'public,max-age=300'}});
}
