
// Minimal PWA install prompt
let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e)=>{
  e.preventDefault(); deferredPrompt = e;
  const btn = document.getElementById('installBtn');
  btn.hidden = false;
  btn.onclick = async ()=>{ deferredPrompt.prompt(); deferredPrompt = null; btn.hidden = true; };
});

// PDF + IR basics
const pdfState = {
  pdf: null,
  pages: [],        // [{num, text}]
  chunks: [],       // [{text, page, i}]
  inverted: {},     // token -> Set of chunk indexes
  ready: false
};

const ui = {
  loadStatus: document.getElementById('loadStatus'),
  fileIn: document.getElementById('fileIn'),
  drop: document.querySelector('.dropzone'),
  url: document.getElementById('pdfUrl'),
  btnLoadUrl: document.getElementById('btnLoadUrl'),
  toc: document.getElementById('toc'),
  quickSec: document.getElementById('quick'),
  searchSec: document.getElementById('searchSec'),
  chatSec: document.getElementById('chatSec'),
  q: document.getElementById('q'),
  btnSearch: document.getElementById('btnSearch'),
  results: document.getElementById('searchResults'),
  chatlog: document.getElementById('chatlog'),
  ask: document.getElementById('ask'),
  btnAsk: document.getElementById('btnAsk')
};

function status(msg){ ui.loadStatus.textContent = msg; }
function show(id, on=true){ (on?document.getElementById(id).classList.remove('hidden'):document.getElementById(id).classList.add('hidden')); }

// Helpers
function tokenize(s){
  return s.toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z0-9äöüß\- ]/g,' ')
    .split(/\s+/).filter(Boolean);
}

function chunkText(text, page, size=600, overlap=80){
  const out = [];
  for(let i=0;i<text.length;i+=size-overlap){
    const piece = text.slice(i, i+size);
    out.push({text: piece, page, i});
    if(i+size>=text.length) break;
  }
  return out;
}

function indexChunks(chunks){
  const inv = {};
  chunks.forEach((c, idx)=>{
    const seen = new Set();
    for(const t of tokenize(c.text)){
      if(seen.has(t)) continue;
      seen.add(t);
      (inv[t] ||= new Set()).add(idx);
    }
  });
  return inv;
}

function scoreQuery(query, chunks){
  const qTokens = tokenize(query);
  const counts = new Map(); // chunkIdx -> score
  for(const qt of qTokens){
    const hit = pdfState.inverted[qt];
    if(!hit) continue;
    for(const idx of hit){
      counts.set(idx, (counts.get(idx)||0) + 1);
    }
  }
  const arr = [...counts.entries()].map(([idx,score])=>({idx,score}));
  arr.sort((a,b)=> b.score - a.score);
  // Expand with simple tie-breaker by shortness
  return arr.map(x=>({score:x.score, chunk: chunks[x.idx]}));
}

function highlight(text, query){
  let esc = text.replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
  tokenize(query).forEach(t=>{
    const re = new RegExp(`\\b(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})\\b`, 'gi');
    esc = esc.replace(re, '<mark>$1</mark>');
  });
  return esc;
}

function addMsg(cls, html){
  const div = document.createElement('div');
  div.className = 'msg ' + cls;
  div.innerHTML = html;
  ui.chatlog.appendChild(div);
  ui.chatlog.scrollTop = ui.chatlog.scrollHeight;
}

async function extractAllText(pdf){
  const pages = [];
  for(let n=1; n<=pdf.numPages; n++){
    const page = await pdf.getPage(n);
    const txt = await page.getTextContent();
    const str = txt.items.map(i=>i.str).join(' ');
    pages.push({num:n, text:str});
  }
  return pages;
}

function guessHeadings(pages){
  // Heuristic: find recurring uppercase lines and typical section words
  const chips = new Map();
  const sectionHints = ['Inhalt','Einleitung','Sicherheit','Bedienung','Schicht','Pausen','Zuschlag','Tarif','KASSE','FREI','BESETZT','Druck','Bericht','Kontrollzähler','Fehler','Wartung'];
  pages.forEach(p=>{
    for(const h of sectionHints){
      if(p.text.toLowerCase().includes(h.toLowerCase())){
        chips.set(h, (chips.get(h)||new Set()).add(p.num));
      }
    }
  });
  return [...chips.entries()].map(([h, set])=>({title:h, pages:[...set].slice(0,6)}));
}

function renderTOC(entries){
  ui.toc.innerHTML = '';
  entries.forEach(e=>{
    const span = document.createElement('span');
    span.className = 'chip';
    span.textContent = e.title;
    span.title = 'Seiten: ' + e.pages.join(', ');
    span.onclick = ()=>{
      ui.q.value = e.title;
      doSearch();
    };
    ui.toc.appendChild(span);
  });
}

// Load from URL or File
async function loadPdfFromUrl(url){
  status('Lade PDF …');
  const task = pdfjsLib.getDocument({url, withCredentials:false});
  const pdf = await task.promise;
  await onPdfReady(pdf);
}

async function loadPdfFromFile(file){
  status('Lese Datei …');
  const arr = await file.arrayBuffer();
  const task = pdfjsLib.getDocument({data: arr});
  const pdf = await task.promise;
  await onPdfReady(pdf);
}

async function onPdfReady(pdf){
  pdfState.pdf = pdf;
  status(`PDF erkannt: ${pdf.numPages} Seiten. Extrahiere Text …`);
  const pages = await extractAllText(pdf);
  pdfState.pages = pages;
  const chunks = pages.flatMap(p => chunkText(p.text, p.num));
  pdfState.chunks = chunks;
  pdfState.inverted = indexChunks(chunks);
  pdfState.ready = true;

  status('Fertig. Du kannst jetzt suchen oder Fragen stellen.');
  // UI on
  document.getElementById('quick').classList.remove('hidden');
  document.getElementById('searchSec').classList.remove('hidden');
  document.getElementById('chatSec').classList.remove('hidden');

  renderTOC(guessHeadings(pages));
}

// UI wiring
ui.btnLoadUrl.addEventListener('click', ()=>{
  const url = ui.url.value.trim();
  if(!url) return;
  loadPdfFromUrl(url).catch(err=> status('Fehler beim Laden: '+ err.message));
});

ui.fileIn.addEventListener('change', (e)=>{
  const f = e.target.files[0];
  if(f) loadPdfFromFile(f).catch(err=> status('Fehler: '+ err.message));
});

ui.drop.addEventListener('dragover', (e)=>{ e.preventDefault(); ui.drop.style.borderColor = '#1a73e8'; });
ui.drop.addEventListener('dragleave', ()=>{ ui.drop.style.borderColor = '#c8d1ee'; });
ui.drop.addEventListener('drop', (e)=>{
  e.preventDefault();
  ui.drop.style.borderColor = '#c8d1ee';
  const f = e.dataTransfer.files[0];
  if(f) loadPdfFromFile(f).catch(err=> status('Fehler: '+ err.message));
});

async function doSearch(){
  if(!pdfState.ready){ status('Bitte zuerst eine PDF laden.'); return; }
  const query = ui.q.value.trim();
  if(!query) return;
  const scored = scoreQuery(query, pdfState.chunks).slice(0, 8);
  ui.results.innerHTML = '';
  if(scored.length===0){
    ui.results.innerHTML = '<p class="hint">Keine Treffer. Versuche andere Begriffe.</p>';
    return;
  }
  for(const s of scored){
    const div = document.createElement('div');
    div.className = 'result';
    div.innerHTML = `<div class="where">Seite ${s.chunk.page}</div><div>${highlight(s.chunk.text, query)}</div>`;
    ui.results.appendChild(div);
  }
}

ui.btnSearch.addEventListener('click', doSearch);
ui.q.addEventListener('keydown', (e)=>{ if(e.key==='Enter') doSearch(); });

async function doAsk(){
  if(!pdfState.ready){ status('Bitte zuerst eine PDF laden.'); return; }
  const q = ui.ask.value.trim();
  if(!q) return;
  addMsg('user', q);
  ui.ask.value = '';
  const hits = scoreQuery(q, pdfState.chunks).slice(0, 3);
  if(hits.length===0){ addMsg('bot', 'Ich habe dazu keine Stelle gefunden. Probiere andere Wörter.'); return; }
  const html = hits.map(h=> `<div class="result"><div class="where">Seite ${h.chunk.page}</div><div>${highlight(h.chunk.text, q)}</div></div>`).join('');
  addMsg('bot', html);
}

ui.btnAsk.addEventListener('click', doAsk);
ui.ask.addEventListener('keydown', (e)=>{ if(e.key==='Enter') doAsk(); });

// Service Worker
if('serviceWorker' in navigator){
  window.addEventListener('load', ()=> navigator.serviceWorker.register('./service-worker.js'));
}
