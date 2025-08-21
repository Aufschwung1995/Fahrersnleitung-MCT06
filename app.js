
let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e)=>{
  e.preventDefault(); deferredPrompt = e;
  const btn = document.getElementById('installBtn');
  btn.hidden = false;
  btn.onclick = async ()=>{ deferredPrompt.prompt(); deferredPrompt = null; btn.hidden = true; };
});

const pdfState = { pdf: null, pages: [], chunks: [], inverted: {}, ready: false };

const ui = {
  loadStatus: document.getElementById('loadStatus'),
  fileIn: document.getElementById('fileIn'),
  drop: document.querySelector('.dropzone'),
  url: document.getElementById('pdfUrl'),
  btnLoadUrl: document.getElementById('btnLoadUrl'),
  toc: document.getElementById('toc'),
  q: document.getElementById('q'),
  btnSearch: document.getElementById('btnSearch'),
  results: document.getElementById('searchResults'),
  chatlog: document.getElementById('chatlog'),
  ask: document.getElementById('ask'),
  btnAsk: document.getElementById('btnAsk'),
  modal: document.getElementById('viewerModal'),
  modalTitle: document.getElementById('viewerTitle'),
  modalCanvas: document.getElementById('viewerCanvas'),
  btnClose: document.getElementById('closeModal'),
  btnZoomIn: document.getElementById('zoomIn'),
  btnZoomOut: document.getElementById('zoomOut'),
};

function status(msg){ ui.loadStatus.textContent = msg; }
function tokenize(s){ return s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9äöüß\- ]/g,' ').split(/\s+/).filter(Boolean); }
function chunkText(text, page, size=600, overlap=80){
  const out=[]; for(let i=0;i<text.length;i+=size-overlap){ const piece=text.slice(i,i+size); out.push({text:piece,page,i}); if(i+size>=text.length) break; } return out;
}
function indexChunks(chunks){
  const inv={}; chunks.forEach((c,idx)=>{ const seen=new Set(); for(const t of tokenize(c.text)){ if(seen.has(t)) continue; seen.add(t); (inv[t] ||= new Set()).add(idx); }}); return inv;
}
function scoreQuery(query, chunks){
  const qTokens=tokenize(query); const counts=new Map();
  for(const qt of qTokens){ const hit=pdfState.inverted[qt]; if(!hit) continue; for(const idx of hit){ counts.set(idx,(counts.get(idx)||0)+1); } }
  const arr=[...counts.entries()].map(([idx,score])=>({idx,score})).sort((a,b)=>b.score-a.score);
  return arr.map(x=>({score:x.score, chunk: chunks[x.idx]}));
}
function highlight(text, query){
  let esc=text.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])); tokenize(query).forEach(t=>{ const re=new RegExp(`\\b(${t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')})\\b`,'gi'); esc=esc.replace(re,'<mark>$1</mark>'); }); return esc;
}
function addMsg(cls, html){ const div=document.createElement('div'); div.className='msg '+cls; div.innerHTML=html; ui.chatlog.appendChild(div); ui.chatlog.scrollTop=ui.chatlog.scrollHeight; }

async function extractAllText(pdf){
  const pages=[]; for(let n=1;n<=pdf.numPages;n++){ const page=await pdf.getPage(n); const txt=await page.getTextContent(); const str=txt.items.map(i=>i.str).join(' '); pages.push({num:n,text:str}); } return pages;
}
function guessHeadings(pages){
  const chips=new Map(); const hints=['Inhalt','Einleitung','Sicherheit','Bedienung','Schicht','Pausen','Zuschlag','Tarif','KASSE','FREI','BESETZT','Druck','Bericht','Kontrollzähler','Fehler','Wartung'];
  pages.forEach(p=>{ for(const h of hints){ if(p.text.toLowerCase().includes(h.toLowerCase())){ chips.set(h,(chips.get(h)||new Set()).add(p.num)); } } });
  return [...chips.entries()].map(([h,set])=>({title:h,pages:[...set].slice(0,6)}));
}
function renderTOC(entries){
  ui.toc.innerHTML=''; entries.forEach(e=>{ const span=document.createElement('span'); span.className='chip'; span.textContent=e.title; span.title='Seiten: '+e.pages.join(', ');
    span.onclick=()=>{ ui.q.value=e.title; doSearch(); }; ui.toc.appendChild(span); });
}

async function loadPdfFromUrl(url){ status('Lade PDF …'); const task=pdfjsLib.getDocument({url,withCredentials:false}); const pdf=await task.promise; await onPdfReady(pdf); }
async function loadPdfFromFile(file){ status('Lese Datei …'); const arr=await file.arrayBuffer(); const task=pdfjsLib.getDocument({data:arr}); const pdf=await task.promise; await onPdfReady(pdf); }
async function onPdfReady(pdf){
  pdfState.pdf=pdf; status(`PDF erkannt: ${pdf.numPages} Seiten. Extrahiere Text …`);
  const pages=await extractAllText(pdf); pdfState.pages=pages; const chunks=pages.flatMap(p=>chunkText(p.text,p.num)); pdfState.chunks=chunks; pdfState.inverted=indexChunks(chunks); pdfState.ready=true;
  status('Fertig. Du kannst jetzt suchen oder Fragen stellen.');
  document.getElementById('quick').classList.remove('hidden'); document.getElementById('searchSec').classList.remove('hidden'); document.getElementById('chatSec').classList.remove('hidden');
  renderTOC(guessHeadings(pages));
}

async function renderPagePreview(pageNum, imgEl, scale=0.6){
  try{ const page=await pdfState.pdf.getPage(pageNum); const viewport=page.getViewport({scale}); const canvas=document.createElement('canvas'); const ctx=canvas.getContext('2d');
    canvas.width=Math.floor(viewport.width); canvas.height=Math.floor(viewport.height); await page.render({canvasContext:ctx,viewport}).promise; imgEl.src=canvas.toDataURL('image/png');
  }catch(e){ imgEl.alt='Vorschau fehlgeschlagen'; }
}

let viewerState={page:1,scale:1.5};
async function openViewer(pageNum){ if(!pdfState.ready) return; viewerState.page=pageNum; viewerState.scale=1.5; document.getElementById('viewerTitle').textContent='Seite '+pageNum; document.getElementById('viewerModal').classList.remove('hidden'); await renderToModal(); }
async function renderToModal(){
  const page=await pdfState.pdf.getPage(viewerState.page); const viewport=page.getViewport({scale:viewerState.scale}); const canvas=document.getElementById('viewerCanvas'); const ctx=canvas.getContext('2d');
  canvas.width=Math.floor(viewport.width); canvas.height=Math.floor(viewport.height); await page.render({canvasContext:ctx,viewport}).promise;
}
document.getElementById('closeModal').addEventListener('click', ()=> document.getElementById('viewerModal').classList.add('hidden'));
document.getElementById('zoomIn').addEventListener('click', async ()=>{ viewerState.scale=Math.min(viewerState.scale+0.25,4); await renderToModal(); });
document.getElementById('zoomOut').addEventListener('click', async ()=>{ viewerState.scale=Math.max(viewerState.scale-0.25,0.5); await renderToModal(); });
document.getElementById('viewerModal').addEventListener('click', (e)=>{ if(e.target.id==='viewerModal') e.currentTarget.classList.add('hidden'); });

async function doSearch(){
  if(!pdfState.ready){ status('Bitte zuerst eine PDF laden.'); return; }
  const query=ui.q.value.trim(); if(!query) return;
  const scored=scoreQuery(query, pdfState.chunks).slice(0,8);
  ui.results.innerHTML='';
  if(scored.length===0){ ui.results.innerHTML='<p class="hint">Keine Treffer. Versuche andere Begriffe.</p>'; return; }
  const tasks=[];
  for(const s of scored){
    const div=document.createElement('div'); div.className='result';
    const img=document.createElement('img'); img.alt='Seitenvorschau';
    const thumb=document.createElement('div'); thumb.className='thumb';
    const ph=document.createElement('div'); ph.className='ph'; ph.textContent='Vorschau wird erstellt …'; thumb.appendChild(ph); thumb.appendChild(img);
    const meta=document.createElement('div'); meta.innerHTML=`<div class="where">Seite ${s.chunk.page}</div><div>${highlight(s.chunk.text, query)}</div>`;
    const btn=document.createElement('button'); btn.className='openPage'; btn.textContent='Seite öffnen'; btn.addEventListener('click', ()=> openViewer(s.chunk.page));
    const right=document.createElement('div'); right.appendChild(meta); right.appendChild(btn);
    div.appendChild(thumb); div.appendChild(right); ui.results.appendChild(div);
    tasks.push((async()=>{ await renderPagePreview(s.chunk.page,img,0.6); ph.remove(); img.addEventListener('click', ()=> openViewer(s.chunk.page)); })());
  }
  await Promise.allSettled(tasks);
}

ui.btnSearch.addEventListener('click', doSearch);
ui.q.addEventListener('keydown', (e)=>{ if(e.key==='Enter') doSearch(); });

async function doAsk(){
  if(!pdfState.ready){ status('Bitte zuerst eine PDF laden.'); return; }
  const q=ui.ask.value.trim(); if(!q) return; addMsg('user', q); ui.ask.value='';
  const hits=scoreQuery(q, pdfState.chunks).slice(0,3);
  if(hits.length===0){ addMsg('bot', 'Ich habe dazu keine Stelle gefunden. Probiere andere Wörter.'); return; }
  const wrap=document.createElement('div');
  for(const h of hits){
    const div=document.createElement('div'); div.className='result';
    const img=document.createElement('img'); img.alt='Seitenvorschau';
    const thumb=document.createElement('div'); thumb.className='thumb';
    const ph=document.createElement('div'); ph.className='ph'; ph.textContent='Vorschau wird erstellt …'; thumb.appendChild(ph); thumb.appendChild(img);
    const meta=document.createElement('div'); meta.innerHTML=`<div class="where">Seite ${h.chunk.page}</div><div>${highlight(h.chunk.text, q)}</div>`;
    const btn=document.createElement('button'); btn.className='openPage'; btn.textContent='Seite öffnen'; btn.addEventListener('click', ()=> openViewer(h.chunk.page));
    const right=document.createElement('div'); right.appendChild(meta); right.appendChild(btn);
    div.appendChild(thumb); div.appendChild(right); wrap.appendChild(div);
    renderPagePreview(h.chunk.page,img,0.6).then(()=> ph.remove()); img.addEventListener('click', ()=> openViewer(h.chunk.page));
  }
  addMsg('bot', wrap.innerHTML);
}

if('serviceWorker' in navigator){ window.addEventListener('load', ()=> navigator.serviceWorker.register('./service-worker.js')); }

document.getElementById('btnLoadUrl').addEventListener('click', ()=>{
  const url=document.getElementById('pdfUrl').value.trim(); if(!url) return; loadPdfFromUrl(url).catch(err=> status('Fehler beim Laden: '+err.message));
});
document.getElementById('fileIn').addEventListener('change', (e)=>{
  const f=e.target.files[0]; if(f) loadPdfFromFile(f).catch(err=> status('Fehler: '+err.message));
});
const drop=document.querySelector('.dropzone');
drop.addEventListener('dragover', (e)=>{ e.preventDefault(); drop.style.borderColor='#1a73e8'; });
drop.addEventListener('dragleave', ()=>{ drop.style.borderColor='#c8d1ee'; });
drop.addEventListener('drop', (e)=>{ e.preventDefault(); drop.style.borderColor='#c8d1ee'; const f=e.dataTransfer.files[0]; if(f) loadPdfFromFile(f).catch(err=> status('Fehler: '+err.message)); });
