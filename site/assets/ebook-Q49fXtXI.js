import{s as k,a as v,b as M}from"./index-Wnxutq_J.js";const m=t=>String(t??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"),E=t=>m(t).replace(/\n+/g,"<br/>"),G={see:"See",smell:"Smell",taste:"Taste",touch:"Touch",hear:"Hear"},W={"image/jpeg":"jpg","image/png":"png","image/gif":"gif","image/webp":"webp","image/svg+xml":"svg"},N=new Set(["wallpaper","comic-panel"]);function B(t,g,a="bodymatter"){return`<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head><meta charset="utf-8"/><title>${m(t)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body epub:type="${a}">
${g}
</body>
</html>`}async function _(t){try{if(t.dataUrl?.startsWith("data:")){const[a,c]=t.dataUrl.split(","),u=/data:([^;,]+)/.exec(a)?.[1]??"image/jpeg",r=atob(c),o=new Uint8Array(r.length);for(let i=0;i<r.length;i+=1)o[i]=r.charCodeAt(i);return{bytes:o,mime:u}}const g=t.blob instanceof Blob?t.blob:t.src?await(await fetch(t.src)).blob():null;return g?{bytes:new Uint8Array(await g.arrayBuffer()),mime:g.type||"image/jpeg"}:null}catch{return null}}const K=t=>new Promise((g,a)=>{const c=new Image;c.crossOrigin="anonymous",c.onload=()=>g(c),c.onerror=a,c.src=t});async function q(t,g,a){const r=document.createElement("canvas");r.width=1200,r.height=1800;const o=r.getContext("2d"),i=o.createLinearGradient(0,0,0,1800);i.addColorStop(0,"#2b2140"),i.addColorStop(1,"#120d1c"),o.fillStyle=i,o.fillRect(0,0,1200,1800);let s=null;a&&(s=await K(a).catch(()=>null));const l=1120;if(s){const f=Math.max(1200/s.naturalWidth,l/s.naturalHeight);o.drawImage(s,(1200-s.naturalWidth*f)/2,(l-s.naturalHeight*f)/2,s.naturalWidth*f,s.naturalHeight*f);const y=o.createLinearGradient(0,l-260,0,l);y.addColorStop(0,"rgba(18,13,28,0)"),y.addColorStop(1,"rgba(18,13,28,1)"),o.fillStyle=y,o.fillRect(0,l-260,1200,260)}o.fillStyle="#f6efe2",o.textAlign="center",o.textBaseline="alphabetic",o.font='bold 96px Georgia, "Iowan Old Style", serif';const b=t.split(/\s+/),$=[];let d="";for(const f of b){const y=d?`${d} ${f}`:f;o.measureText(y).width>1040&&d?($.push(d),d=f):d=y}d&&$.push(d),$.slice(0,3).forEach((f,y)=>o.fillText(f,1200/2,(s?l+60:640)+y*112)),o.font="italic 44px Georgia, serif",o.fillStyle="#cbbfe0",o.fillText(g,1200/2,1650,1040);const w=await new Promise(f=>r.toBlob(f,"image/jpeg",.88));return w?new Uint8Array(await w.arrayBuffer()):null}function z(t){return new Date(t).toLocaleDateString([],{weekday:"long",day:"numeric",month:"long",year:"numeric"})}function F(t,g=[]){const a=new Map(t.map((i,s)=>[i.id,s])),c=g.filter(i=>a.has(i.startId)).sort((i,s)=>a.get(i.startId)-a.get(s.startId)),u=[];if(c.length){const i=a.get(c[0].startId);i>0&&u.push({title:"Prologue",label:"",from:0,to:i}),c.forEach((l,b)=>{const $=a.get(l.startId),d=a.has(l.endId)?a.get(l.endId)+1:b+1<c.length?a.get(c[b+1].startId):t.length,w=b+1<c.length?Math.min(d,a.get(c[b+1].startId)):d;u.push({title:l.title||`Chapter ${l.n}`,label:`Chapter ${l.n??b+1}`,summary:l.summary,imageId:l.imageId,from:$,to:w})});const s=u.at(-1).to;return s<t.length&&u.push({title:"Still being written",label:`Chapter ${(c.at(-1).n??c.length)+1}`,from:s,to:t.length}),u.filter(l=>l.to>l.from)}let r=0,o=0;for(let i=1;i<=t.length;i+=1)(i===t.length||new Date(t[i].createdAt).toDateString()!==new Date(t[r].createdAt).toDateString()||i-r>=80)&&(o+=1,u.push({title:z(t[r].createdAt),label:`Chapter ${o}`,from:r,to:i}),r=i);return u}async function Z(t){const g=t.userName||"You",a=t.messages.filter(e=>e.sender==="user"||e.sender==="character"||e.sender==="system").map(e=>{const n=e.versions?.[e.versionIndex??0]??e.versions?.[0]??{};return{...e,text:k(n.text??"").trim()}}).filter(e=>e.text||e.image);if(!a.length)throw new Error("There are no messages to put in a book yet.");const c=e=>e.sender==="user"?g:t.characters.find(n=>n.id===e.characterId)?.name??"Someone",u=(t.images??[]).filter(e=>e.conversationId===t.conversation?.id&&!N.has(e.kind)&&(e.blob||e.dataUrl||e.src)).sort((e,n)=>e.createdAt-n.createdAt),r={},o=[],i=new Map;async function s(e){if(i.has(e.id))return i.get(e.id);const n=await _(e);if(!n||!W[n.mime])return i.set(e.id,null),null;const p=`images/${e.id.replace(/[^\w-]/g,"")}.${W[n.mime]}`;return r[`OEBPS/${p}`]=n.bytes,o.push(`<item id="i-${e.id.replace(/[^\w-]/g,"")}" href="${p}" media-type="${n.mime}"/>`),i.set(e.id,p),p}const l=new Set((t.conversation?.chapters??[]).map(e=>e.imageId).filter(Boolean)),b=new Map;for(const e of u){if(l.has(e.id))continue;let n=e.messageId&&a.some(p=>p.id===e.messageId)?e.messageId:null;n||(n=[...a].reverse().find(p=>p.createdAt<=e.createdAt)?.id??a[0].id),b.has(n)||b.set(n,[]),b.get(n).push(e)}const $=F(a,t.conversation?.chapters??[]),d=[];for(let e=0;e<$.length;e+=1){const n=$[e],p=[`<section epub:type="chapter" id="c${e+1}">`,`<h1>${n.label?`<span class="num">${m(n.label)}</span>`:""}${m(n.title)}</h1>`];if(n.imageId){const x=(t.images??[]).find(h=>h.id===n.imageId),S=x?await s(x):null;S&&p.push(`<figure class="opener"><img src="${S}" alt="${m(n.title)}"/></figure>`)}n.summary&&p.push(`<p class="summary">${E(n.summary)}</p>`);let A="";for(const x of a.slice(n.from,n.to)){const S=new Date(x.createdAt).toDateString();if(S!==A&&((A||n.label===""||!/^\w+day,/.test(n.title))&&p.push(`<p class="day">${m(z(x.createdAt))}</p>`),A=S),x.sender==="system"?p.push(`<p class="scene">${E(x.text)}</p>`):x.text&&p.push(`<p class="msg ${x.sender==="user"?"me":"them"}"><span class="who">${m(c(x))}</span> ${E(x.text)}</p>`),t.includeSensory)for(const h of x.sensory??[]){const I=h.versions?(h.versions[h.versionIndex]??h.versions[0])?.text:h.text;I&&p.push(`<p class="sense"><span>${m(G[h.sense]??h.sense)}</span> ${E(k(I))}</p>`)}for(const h of b.get(x.id)??[]){const I=await s(h);if(!I)continue;const O=h.caption||(h.kind==="comic"?h.title:"")||"";p.push(`<figure class="${h.kind==="comic"?"comic":"pic"}"><img src="${I}" alt="${m(O||"Picture")}"/>${O?`<figcaption>${m(O)}</figcaption>`:""}</figure>`)}}p.push("</section>");const j=`ch${e+1}.xhtml`;r[`OEBPS/${j}`]=v(B(n.title,p.join(`
`))),d.push({file:j,title:n.label&&!/^Chapter/.test(n.title)?`${n.label}: ${n.title}`:n.title})}const w=t.title||"Our story",f=(t.members??[]).map(e=>e.name),y=f.length?`${g} & ${f.join(", ")}`:g,T=u.find(e=>l.has(e.id))?.src??u.find(e=>e.kind!=="comic")?.src??null,D=await q(w,y,T).catch(()=>null);D&&(r["OEBPS/images/cover.jpg"]=D,o.push('<item id="cover-image" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>'));const C=new Date(a[0].createdAt),P=new Date(a.at(-1).createdAt);r["OEBPS/cover.xhtml"]=v(B(w,D?`<div class="cover"><img src="images/cover.jpg" alt="${m(w)}"/></div>`:`<div class="cover-text"><h1>${m(w)}</h1><p>${m(y)}</p></div>`,"cover")),r["OEBPS/title.xhtml"]=v(B(w,`<section class="titlepage" epub:type="titlepage"><h1>${m(w)}</h1><p class="by">${m(y)}</p><p class="dates">${m(C.toLocaleDateString([],{month:"long",day:"numeric",year:"numeric"}))}${C.toDateString()===P.toDateString()?"":` – ${m(P.toLocaleDateString([],{month:"long",day:"numeric",year:"numeric"}))}`}</p><p class="note">A story told in text messages.</p></section>`,"frontmatter")),r["OEBPS/nav.xhtml"]=v(B("Contents",`<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${d.map(e=>`<li><a href="${e.file}">${m(e.title)}</a></li>`).join("")}</ol></nav>`,"frontmatter")),r["OEBPS/style.css"]=v(R);const H=`urn:uuid:${crypto.randomUUID?.()??`${Date.now()}-${Math.random().toString(16).slice(2)}`}`,U=new Date().toISOString().replace(/\.\d+Z$/,"Z");r["OEBPS/content.opf"]=v(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${H}</dc:identifier>
<dc:title>${m(w)}</dc:title>
<dc:creator>${m(y)}</dc:creator>
<dc:language>en</dc:language>
<meta property="dcterms:modified">${U}</meta>
${D?'<meta name="cover" content="cover-image"/>':""}
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="css" href="style.css" media-type="text/css"/>
<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>
<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>
${d.map((e,n)=>`<item id="ch${n+1}" href="${e.file}" media-type="application/xhtml+xml"/>`).join(`
`)}
${o.join(`
`)}
</manifest>
<spine>
<itemref idref="cover" linear="no"/>
<itemref idref="title"/>
<itemref idref="nav"/>
${d.map((e,n)=>`<itemref idref="ch${n+1}"/>`).join(`
`)}
</spine>
</package>`);const L=M({mimetype:[v("application/epub+zip"),{level:0}],"META-INF/container.xml":v(`<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),...r});return{blob:new Blob([L],{type:"application/epub+zip"}),chapters:d.length,pictures:[...i.values()].filter(Boolean).length}}const R=`
body { font-family: Georgia, "Iowan Old Style", serif; line-height: 1.5; margin: 0 5%; }
h1 { font-weight: normal; text-align: center; margin: 2em 0 1em; font-size: 1.8em; }
h1 .num { display: block; font-size: 0.45em; letter-spacing: 0.2em; text-transform: uppercase; color: #777; margin-bottom: 0.6em; }
.summary { font-style: italic; text-align: center; color: #555; margin: 0 8% 2em; }
.day { text-align: center; font-size: 0.8em; letter-spacing: 0.12em; text-transform: uppercase; color: #888; margin: 2em 0 1em; }
.msg { margin: 0 0 0.7em; text-indent: 0; }
.msg .who { font-variant: small-caps; font-weight: bold; letter-spacing: 0.03em; }
.msg.them .who { color: #6a1b9a; }
.msg.me .who { color: #1a56c4; }
.scene { font-style: italic; text-align: center; color: #555; margin: 1.2em 6%; }
.sense { font-size: 0.9em; font-style: italic; color: #666; margin: 0 0 0.7em 1.5em; }
.sense span { font-style: normal; font-variant: small-caps; }
figure { margin: 1.4em 0; text-align: center; page-break-inside: avoid; }
figure img { max-width: 100%; max-height: 80vh; }
figure.opener img { width: 100%; }
figcaption { font-style: italic; font-size: 0.9em; color: #555; margin-top: 0.4em; }
.cover { text-align: center; margin: 0; padding: 0; }
.cover img { max-width: 100%; max-height: 100vh; }
.cover-text, .titlepage { text-align: center; margin-top: 30%; }
.titlepage h1 { font-size: 2.2em; margin: 0 0 0.6em; }
.titlepage .by { font-style: italic; font-size: 1.2em; }
.titlepage .dates, .titlepage .note { color: #777; font-size: 0.9em; }
nav ol { list-style: none; padding: 0; }
nav li { margin: 0.5em 0; }
`;export{F as planChapters,Z as toEpub};
