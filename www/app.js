/* Informação de Falha – Motor, Transmissão e Diferencial
 * Formulário offline com histórico no aparelho, PDF, Excel (.xlsx) e envio por e-mail.
 */
(function () {
'use strict';

const $ = id => document.getElementById(id);
const FIELDS = ['dataHora','frente','frota','modelo','horimetro','os','componente','descricao','atividade','suspeita','acao','responsavel'];
const REQUIRED = ['dataHora','frente','frota','modelo','horimetro','componente','descricao','acao','responsavel'];
const LABELS = {
  dataHora:'Data e horário', frente:'Frente de serviço', frota:'Frota', modelo:'Modelo', horimetro:'Horímetro atual',
  os:'Nº da OS', componente:'Componente danificado', descricao:'Descrição da falha',
  atividade:'Atividade realizada no momento da quebra', suspeita:'Suspeita inicial da causa',
  acao:'Ação imediata realizada', responsavel:'Responsável pelo atendimento'
};
const K = {draft:'infoFalha.draft', recips:'infoFalha.recips', cfg:'infoFalha.cfg', resp:'infoFalha.resp'};
const MAX_ANEXO = 18 * 1048576;

const C = window.Capacitor;
const isNative = !!(C && C.isNativePlatform && C.isNativePlatform());

/* ======================= armazenamento ======================= */
const store = {
  get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} },
  del(k){ try{ localStorage.removeItem(k); }catch(e){} }
};

// Histórico em IndexedDB (aguenta fotos; fica na memória do aparelho)
const db = (() => {
  let p = null;
  function open(){
    if (p) return p;
    p = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('Este navegador não permite armazenamento local.'));
      const r = indexedDB.open('infoFalhaDB', 1);
      r.onupgradeneeded = () => { const s = r.result.createObjectStore('registros', {keyPath:'id'}); s.createIndex('criadoEm','criadoEm'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return p;
  }
  async function tx(mode, fn){
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction('registros', mode); const s = t.objectStore('registros');
      const out = fn(s); t.oncomplete = () => res(out ? out.result : undefined); t.onerror = () => rej(t.error);
    });
  }
  return {
    put: rec => tx('readwrite', s => s.put(rec)),
    del: id => tx('readwrite', s => s.delete(id)),
    get: id => tx('readonly', s => s.get(id)),
    all: () => tx('readonly', s => s.getAll())
  };
})();
if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(()=>{}); }

let recips = store.get(K.recips, []);
let cfg = store.get(K.cfg, {url:'', token:''});
let media = [];          // {kind:'image'|'video', name, dataUrl?, w?, h?, file?, url, size}
let horiFoto = null;     // foto do horímetro {name,dataUrl,w,h}
let currentId = null;    // id do registro em edição (para não duplicar no histórico)
let currentCreated = null;
let pending = null;      // {rec?, files:[{blob,name,mime}], subject, text, kind}
let LOGO = null;

/* ======================= utilidades ======================= */
function toast(msg, ms){ const t=$('toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove('show'), ms||2800); }
function nowLocal(){ const d=new Date(); d.setMinutes(d.getMinutes()-d.getTimezoneOffset()); return d.toISOString().slice(0,16); }
function fmtDT(v){ if(!v) return '—'; const [d,t]=v.split('T'); const [y,m,dd]=d.split('-'); return `${dd}/${m}/${y} às ${t||''}`; }
function fmtISO(iso){ if(!iso) return ''; const d=new Date(iso); return d.toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
function slug(s){ return (s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,30); }
function isEmail(s){ return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s); }
function fmtMB(b){ return (b/1048576).toFixed(1).replace('.',',')+' MB'; }
function uid(){ return Date.now().toString(36)+Math.random().toString(36).slice(2,7); }
const val = id => ($(id).value||'').trim();
const dash = s => (s && String(s).trim()) || '—';
const noEmoji = s => String(s).replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{203C}]/gu,'').trim();

function blobToB64(blob){ return new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(String(r.result).split(',')[1]); r.onerror=rej; r.readAsDataURL(blob); }); }

async function copy(t){
  try{ await navigator.clipboard.writeText(t); return true; }
  catch(e){ const ta=document.createElement('textarea'); ta.value=t; document.body.appendChild(ta); ta.select();
    let ok=false; try{ ok=document.execCommand('copy'); }catch(_){} ta.remove(); return ok; }
}

/* ======================= nativo (APK Capacitor) ======================= */
function nativeCall(plugin, method, opts){
  if (C.Plugins && C.Plugins[plugin] && typeof C.Plugins[plugin][method]==='function') return C.Plugins[plugin][method](opts);
  return C.nativePromise(plugin, method, opts);
}
async function nativeWrite(file){
  const data = await blobToB64(file.blob);
  const r = await nativeCall('Filesystem','writeFile',{path:file.name, data, directory:'CACHE', recursive:true});
  return r.uri;
}
async function nativeShare(files, title, text){
  const uris = []; for (const f of files) uris.push(await nativeWrite(f));
  return nativeCall('Share','share',{title, text, files:uris, dialogTitle:title});
}

/* ======================= salvar / compartilhar arquivos ======================= */
async function saveFiles(files){
  if (isNative){ await nativeShare(files, 'Salvar arquivos', ''); return; }
  files.forEach((f,i)=>setTimeout(()=>{
    const a=document.createElement('a'); a.href=URL.createObjectURL(f.blob); a.download=f.name;
    document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 5000);
  }, i*600));
}
function webCanShare(files){
  try{ return !!(navigator.canShare && navigator.canShare({files: files.map(f=>new File([f.blob], f.name, {type:f.mime}))})); }catch(e){ return false; }
}

/* ======================= rascunho ======================= */
function saveDraft(){ const d={}; FIELDS.forEach(f=>d[f]=$(f).value); d._id=currentId; d._created=currentCreated; d._hori=horiFoto; store.set(K.draft,d); }
function loadDraft(){
  const d = store.get(K.draft, null);
  if (d){ FIELDS.forEach(f=>{ if(d[f]) $(f).value=d[f]; }); currentId=d._id||null; currentCreated=d._created||null; horiFoto=d._hori||null; }
  if(!$('dataHora').value) $('dataHora').value = nowLocal();
  if(!$('responsavel').value) $('responsavel').value = store.get(K.resp,'');
  $('editBox').classList.toggle('hidden', !currentId);
}
FIELDS.forEach(f=>$(f).addEventListener('input', ()=>{ $(f).classList.remove('invalid'); saveDraft(); }));

document.querySelectorAll('.chips').forEach(box=>{
  box.addEventListener('click', e=>{
    const b=e.target.closest('.chip'); if(!b) return;
    const inp=$(box.dataset.target); const cur=inp.value.trim(); const t=b.textContent;
    inp.value = cur ? (cur.toLowerCase().startsWith(t.toLowerCase()) ? cur : t+' – '+cur) : t+' – ';
    inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); saveDraft();
  });
});

/* ======================= destinatários ======================= */
function renderRecips(){
  const box=$('recips'); box.innerHTML='';
  if(!recips.length){ box.innerHTML='<div class="empty">Nenhum destinatário. Adicione ao menos um e-mail.</div>'; return; }
  recips.forEach((r,i)=>{
    const el=document.createElement('div'); el.className='recip';
    el.innerHTML=`<span>${esc(r)}</span><button type="button" aria-label="Remover">✕</button>`;
    el.querySelector('button').onclick=()=>{ recips.splice(i,1); store.set(K.recips,recips); renderRecips(); };
    box.appendChild(el);
  });
}
function addEmail(){
  const raw=$('novoEmail').value; if(!raw.trim()) return;
  const list=raw.split(/[;,\s]+/).map(s=>s.trim().toLowerCase()).filter(Boolean);
  const bad=list.filter(e=>!isEmail(e));
  if(bad.length){ $('novoEmail').classList.add('invalid'); toast('E-mail inválido: '+bad.join(', ')); return; }
  list.forEach(e=>{ if(!recips.includes(e)) recips.push(e); });
  store.set(K.recips,recips); $('novoEmail').value=''; $('novoEmail').classList.remove('invalid'); renderRecips();
}
$('btnAddEmail').onclick=addEmail;
$('novoEmail').addEventListener('keydown', e=>{ if(e.key==='Enter'){ e.preventDefault(); addEmail(); } });

/* ======================= fotos e vídeos ======================= */
$('btnCam').onclick=()=>$('inCam').click();
$('btnGal').onclick=()=>$('inGal').click();
$('inCam').onchange=e=>handleFiles(e.target.files, e.target);
$('inGal').onchange=e=>handleFiles(e.target.files, e.target);

function loadImage(src){
  return new Promise((res,rej)=>{ const im=new Image(); im.onload=()=>res(im); im.onerror=()=>rej(new Error('img')); im.src=src; });
}
async function processImage(file){
  const url=URL.createObjectURL(file); const im=await loadImage(url);
  const max=1400, s=Math.min(1, max/Math.max(im.naturalWidth, im.naturalHeight));
  const w=Math.round(im.naturalWidth*s), h=Math.round(im.naturalHeight*s);
  const c=document.createElement('canvas'); c.width=w; c.height=h;
  const ctx=c.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,w,h); ctx.drawImage(im,0,0,w,h);
  URL.revokeObjectURL(url);
  return {name:file.name||'foto.jpg', dataUrl:c.toDataURL('image/jpeg',0.8), w, h};
}
/* foto do horímetro */
function renderHori(){
  $('horiPrev').classList.toggle('hidden', !horiFoto);
  $('btnHori').classList.toggle('hidden', !!horiFoto);
  if(horiFoto) $('horiImg').src=horiFoto.dataUrl;
  saveDraft();
  $('horimetro').placeholder = horiFoto ? 'Digite o valor (ou deixe só a foto)' : 'Ex.: 8.452,6';
}
$('btnHori').onclick=()=>$('inHori').click();
$('horiTrocar').onclick=()=>$('inHori').click();
$('horiRemover').onclick=()=>{ horiFoto=null; renderHori(); };
$('inHori').onchange=async e=>{
  const f=e.target.files&&e.target.files[0]; e.target.value='';
  if(!f) return;
  try{ const r=await processImage(f); horiFoto={...r, name:'horimetro.jpg'}; renderHori(); $('horimetro').classList.remove('invalid'); toast('Foto do horímetro adicionada'); if(!val('horimetro')) $('horimetro').focus(); }
  catch(err){ toast('Não foi possível ler a foto'); }
};
async function handleFiles(files, input){
  for(const file of Array.from(files||[])){
    try{
      if(file.type.startsWith('image/')){
        const url=URL.createObjectURL(file); const im=await loadImage(url);
        const max=1400, s=Math.min(1, max/Math.max(im.naturalWidth, im.naturalHeight));
        const w=Math.round(im.naturalWidth*s), h=Math.round(im.naturalHeight*s);
        const c=document.createElement('canvas'); c.width=w; c.height=h;
        const ctx=c.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,w,h); ctx.drawImage(im,0,0,w,h);
        URL.revokeObjectURL(url);
        const dataUrl=c.toDataURL('image/jpeg',0.75);
        media.push({kind:'image', name:file.name||'foto.jpg', dataUrl, w, h, url:dataUrl});
      } else if(file.type.startsWith('video/')){
        media.push({kind:'video', name:file.name||'video.mp4', file, url:URL.createObjectURL(file), size:file.size});
      }
    }catch(err){ toast('Não foi possível ler: '+file.name); }
  }
  input.value=''; renderMedia();
}
function renderMedia(){
  const box=$('thumbs'); box.innerHTML='';
  media.forEach((m,i)=>{
    const el=document.createElement('div'); el.className='thumb';
    el.innerHTML = m.kind==='image' ? `<img src="${m.url}" alt="">` :
      (m.file ? `<video src="${m.url}" muted playsinline preload="metadata"></video><span class="tag">▶ ${fmtMB(m.size)}</span>` : `<span class="tag" style="top:30%;bottom:auto">▶ ${esc(m.name)}<br>(não salvo)</span>`);
    const x=document.createElement('button'); x.type='button'; x.className='x'; x.textContent='✕';
    x.onclick=()=>{ if(m.kind==='video' && m.file) URL.revokeObjectURL(m.url); media.splice(i,1); renderMedia(); };
    el.appendChild(x); box.appendChild(el);
  });
  const nf=media.filter(m=>m.kind==='image').length, vids=media.filter(m=>m.kind==='video'&&m.file);
  const vs=vids.reduce((a,m)=>a+m.size,0);
  $('mediaInfo').innerHTML = (nf||vids.length) ? `${nf} foto(s) no PDF · ${vids.length} vídeo(s) anexo(s)${vids.length?' ('+fmtMB(vs)+')':''}${vs>MAX_ANEXO?' — <b style="color:#B42318">vídeos grandes demais para o e-mail (limite ~18 MB).</b>':''}`
    : 'Fotos vão dentro do PDF e ficam salvas no histórico. Vídeos seguem só como anexo do e-mail.';
}

/* ======================= registro ======================= */
function validate(needRecips){
  let first=null;
  REQUIRED.forEach(f=>{ const ok=!!val(f) || (f==='horimetro' && !!horiFoto); $(f).classList.toggle('invalid',!ok); if(!ok && !first) first=f; });
  if(first){ $(first).scrollIntoView({behavior:'smooth',block:'center'}); setTimeout(()=>$(first).focus({preventScroll:true}),350); toast('Preencha os campos obrigatórios (*)'); return false; }
  if(needRecips && !recips.length){ $('novoEmail').scrollIntoView({behavior:'smooth',block:'center'}); toast('Adicione pelo menos um destinatário'); return false; }
  return true;
}
function collectRecord(){
  if(!currentId){ currentId=uid(); currentCreated=new Date().toISOString(); saveDraft(); }
  $('editBox').classList.remove('hidden');
  const dados={}; FIELDS.forEach(f=>dados[f]=val(f));
  return {
    id: currentId, criadoEm: currentCreated || new Date().toISOString(), atualizadoEm: new Date().toISOString(),
    dados,
    fotos: media.filter(m=>m.kind==='image').map(m=>({name:m.name, dataUrl:m.dataUrl, w:m.w, h:m.h})),
    fotoHorimetro: horiFoto ? {...horiFoto} : null,
    videos: media.filter(m=>m.kind==='video').map(m=>m.name),
    status: 'Gerado', enviadoEm: null, destinatarios: []
  };
}
async function saveRecord(rec){
  try{ const old = await db.get(rec.id);
    if (old && rec.status==='Gerado' && old.status!=='Gerado'){ rec.status=old.status; rec.enviadoEm=old.enviadoEm; rec.destinatarios=old.destinatarios; }
    await db.put(rec); }
  catch(e){ toast('Não foi possível salvar no histórico: '+e.message, 4000); }
}

function buildText(rec){
  const d=rec.dados, nf=rec.fotos.length, nv=rec.videos.length;
  const ev = (nf||nv) ? `${nf} foto(s) no PDF${nv?` e ${nv} vídeo(s) em anexo`:''}.` : 'Nenhuma evidência anexada.';
  return [
`🚨INFO DE FALHA - MANUTENÇÃO AUTOMOTIVA | TEREOS🚨`,
`‼️MOTOR/ TRANSMISSÃO/DIFERENCIAL‼️`,
`📋 Identificação`,
`• Data e horário: ${fmtDT(d.dataHora)}`,
`• Frente de serviço: ${dash(d.frente)}`,
`• Frota: ${dash(d.frota)}`,
`• Modelo: ${dash(d.modelo)}`,
`• Horímetro atual: ${d.horimetro ? d.horimetro : (rec.fotoHorimetro ? 'ver foto' : '—')}${rec.fotoHorimetro ? ' (📷 foto do horímetro no PDF)' : ''}`,
`• Nº da OS: ${dash(d.os)}`,
``,
`⚙️ Informações da falha`,
`• Componente danificado: ${dash(d.componente)}`,
`• Descrição da falha: ${dash(d.descricao)}`,
`• Atividade realizada no momento da quebra: ${dash(d.atividade)}`,
`• Suspeita inicial da causa: ${dash(d.suspeita)}`,
``,
`🛠️ Tratativa`,
`• Ação imediata realizada: ${dash(d.acao)}`,
`• Responsável pelo atendimento: ${dash(d.responsavel)}`,
``,
`📸 Evidências`,
ev,
``,
`⚠️ Preservar o componente danificado para posterior análise de falha.`,
``,
`Anexos: relatório em PDF e planilha Excel (.xlsx).`
  ].join('\n');
}
function buildHtml(text, titulo){
  const lines=text.split('\n').map(l=>{
    if(!l) return '<div style="height:8px"></div>';
    const m=l.match(/^• ([^:]+):\s?(.*)$/);
    if(m) return `<div style="margin:2px 0">• <b>${esc(m[1])}:</b> ${esc(m[2])}</div>`;
    return `<div style="font-weight:700;margin:4px 0">${esc(l)}</div>`;
  }).join('');
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1D2433;max-width:640px">
  <div style="background:#D20A11;color:#fff;padding:10px 14px;border-radius:8px;font-weight:700">${esc(titulo||'Informação de Falha – Motor, Transmissão e Diferencial')}</div>
  <div style="padding:12px 4px">${lines}</div></div>`;
}
const subjectOf = rec => `🚨 Info de Falha | Frota ${rec.dados.frota||'—'} | ${rec.dados.componente||'—'}${rec.dados.os?' | OS '+rec.dados.os:''}`;
function baseName(rec){
  const d=(rec.dados.dataHora||nowLocal()).slice(0,10);
  return `Info_Falha_Frota-${slug(rec.dados.frota)||'X'}${rec.dados.os?'_OS-'+slug(rec.dados.os):''}_${d}`;
}

/* ======================= Excel (.xlsx) ======================= */
const XLSX_COLS = [
  ['ID',10],['Data e horário',17],['Frente de serviço',20],['Frota',10],['Modelo',20],['Horímetro atual',13],['Nº da OS',12],
  ['Componente danificado',28],['Descrição da falha',50],['Atividade no momento da quebra',32],['Suspeita inicial da causa',32],
  ['Ação imediata realizada',40],['Responsável pelo atendimento',24],['Foto do horímetro',12],['Fotos (qtd.)',10],['Vídeos',24],
  ['Status do envio',22],['Enviado em',17],['Destinatários',40],['Registrado em',17]
];
function xlsxRow(r){
  const d=r.dados;
  return [r.id, fmtDT(d.dataHora).replace(' às ',' '), d.frente, d.frota, d.modelo, d.horimetro, d.os, d.componente, d.descricao,
    d.atividade, d.suspeita, d.acao, d.responsavel, r.fotoHorimetro ? 'Sim' : 'Não', r.fotos.length, r.videos.join(', '),
    r.status, fmtISO(r.enviadoEm), (r.destinatarios||[]).join(', '), fmtISO(r.criadoEm)];
}
function buildXlsx(records, nome){
  if(!window.XLSX) throw new Error('Biblioteca do Excel não carregou. Recarregue o app.');
  const rows=[XLSX_COLS.map(c=>c[0]), ...records.map(xlsxRow)];
  const ws=XLSX.utils.aoa_to_sheet(rows);
  ws['!cols']=XLSX_COLS.map(c=>({wch:c[1]}));
  ws['!autofilter']={ref: XLSX.utils.encode_range({s:{r:0,c:0}, e:{r:Math.max(rows.length-1,1), c:XLSX_COLS.length-1}})};
  ws['!freeze']={xSplit:0, ySplit:1};
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Falhas');
  wb.Props={Title:'Informação de Falha – Motor, Transmissão e Diferencial'};
  const out=XLSX.write(wb,{bookType:'xlsx', type:'array', compression:true});
  return {blob:new Blob([out],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), name:nome, mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
}

/* ======================= PDF ======================= */
async function ensureLogo(){
  if (LOGO) return LOGO;
  const im=$('logoImg'); if(!im.complete) await new Promise(r=>{ im.onload=r; im.onerror=r; });
  try{ const c=document.createElement('canvas'); c.width=im.naturalWidth; c.height=im.naturalHeight;
    c.getContext('2d').drawImage(im,0,0); LOGO=c.toDataURL('image/jpeg',0.9); }catch(e){ LOGO=null; }
  return LOGO;
}
async function buildPdf(rec){
  if(!window.jspdf) throw new Error('Biblioteca de PDF não carregou. Recarregue o app.');
  const logo=await ensureLogo();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({unit:'mm', format:'a4'});
  const W=210, H=297, M=14, CW=W-2*M, d=rec.dados;
  const RED=[210,10,17], INK=[29,36,51], MUT=[102,112,133], LINE=[227,231,238];
  let y=0;
  const p = k => noEmoji(dash(d[k]));

  function header(){
    if(logo) doc.addImage(logo,'JPEG',M,10,40,12);
    doc.setTextColor(...INK); doc.setFont('helvetica','bold'); doc.setFontSize(14);
    doc.text('INFORMAÇÃO DE FALHA', W-M, 15, {align:'right'});
    doc.setFont('helvetica','normal'); doc.setFontSize(9.5); doc.setTextColor(...MUT);
    doc.text('Motor / Transmissão / Diferencial  •  Manutenção Automotiva', W-M, 20.5, {align:'right'});
    doc.setDrawColor(...RED); doc.setLineWidth(1.2); doc.line(M,26,W-M,26);
    y=33;
  }
  function need(h){ if(y+h>H-16){ doc.addPage(); header(); } }
  function section(t){
    need(16);
    doc.setFillColor(...RED); doc.roundedRect(M,y,CW,8,1.5,1.5,'F');
    doc.setTextColor(255,255,255); doc.setFont('helvetica','bold'); doc.setFontSize(10.5);
    doc.text(t.toUpperCase(), M+3.5, y+5.5); y+=11;
  }
  function cellGrid(items){
    const cw=(CW-4)/2, pad=2.8;
    for(let i=0;i<items.length;i+=2){
      const row=items.slice(i,i+2);
      doc.setFontSize(10.5);
      const h=Math.max(...row.map(([,v])=>doc.splitTextToSize(v,cw-2*pad).length*4.6+9.5)); need(h+2);
      row.forEach(([lab,v],j)=>{
        const x=M+j*(cw+4);
        doc.setDrawColor(...LINE); doc.setFillColor(250,251,252); doc.setLineWidth(.3); doc.roundedRect(x,y,cw,h,1.5,1.5,'FD');
        doc.setFont('helvetica','bold'); doc.setFontSize(8); doc.setTextColor(...MUT); doc.text(lab.toUpperCase(), x+pad, y+4.8);
        doc.setFont('helvetica','normal'); doc.setFontSize(10.5); doc.setTextColor(...INK);
        doc.text(doc.splitTextToSize(v,cw-2*pad), x+pad, y+9.8);
      });
      y+=h+3;
    }
  }
  function block(lab,v){
    doc.setFontSize(10.5);
    const lines=doc.splitTextToSize(v,CW-6);
    let idx=0, first=true;
    do{
      need(first?16:12);
      const avail=Math.max(1,Math.floor((H-16-y-9.5)/4.6));
      const part=lines.slice(idx, idx+avail); idx+=part.length;
      const h=part.length*4.6+9.5;
      doc.setDrawColor(...LINE); doc.setFillColor(250,251,252); doc.setLineWidth(.3); doc.roundedRect(M,y,CW,h,1.5,1.5,'FD');
      doc.setFont('helvetica','bold'); doc.setFontSize(8); doc.setTextColor(...MUT); doc.text((lab+(first?'':' (cont.)')).toUpperCase(), M+3, y+4.8);
      doc.setFont('helvetica','normal'); doc.setFontSize(10.5); doc.setTextColor(...INK); doc.text(part, M+3, y+9.8);
      y+=h+3; first=false;
    } while(idx<lines.length);
  }

  header();
  section('Identificação');
  cellGrid([
    ['Data e horário', fmtDT(d.dataHora)], ['Frente de serviço', p('frente')],
    ['Frota', p('frota')], ['Modelo', p('modelo')],
    ['Horímetro atual', d.horimetro ? p('horimetro') : (rec.fotoHorimetro ? 'Ver foto abaixo' : '—')], ['Nº da OS', p('os')]
  ]);
  if(rec.fotoHorimetro){
    const f=rec.fotoHorimetro; let hh=58, ww=hh*f.w/f.h; if(ww>CW*0.62){ ww=CW*0.62; hh=ww*f.h/f.w; }
    need(hh+12);
    doc.setDrawColor(...LINE); doc.setFillColor(250,251,252); doc.setLineWidth(.3); doc.roundedRect(M,y,CW,hh+10,1.5,1.5,'FD');
    doc.setFont('helvetica','bold'); doc.setFontSize(8); doc.setTextColor(...MUT); doc.text('FOTO DO HORÍMETRO', M+2.8, y+4.8);
    doc.addImage(f.dataUrl,'JPEG',M+2.8,y+7,ww,hh,undefined,'FAST');
    doc.setDrawColor(...LINE); doc.rect(M+2.8,y+7,ww,hh);
    const tx=M+2.8+ww+6, tw=CW-ww-12;
    if(tw>30){
      doc.setFont('helvetica','bold'); doc.setFontSize(8); doc.setTextColor(...MUT); doc.text('VALOR INFORMADO', tx, y+12);
      doc.setFont('helvetica','bold'); doc.setFontSize(16); doc.setTextColor(...INK); doc.text(doc.splitTextToSize(d.horimetro ? noEmoji(d.horimetro) : 'Ver foto', tw), tx, y+19.5);
      doc.setFont('helvetica','normal'); doc.setFontSize(8.5); doc.setTextColor(...MUT);
      doc.text(doc.splitTextToSize(`Frota ${noEmoji(d.frota||'—')} • ${fmtDT(d.dataHora)}`, tw), tx, y+27);
    }
    y+=hh+13;
  }
  y+=2; section('Informações da falha');
  ['componente','descricao','atividade','suspeita'].forEach(k=>block(LABELS[k], p(k)));
  y+=2; section('Tratativa');
  ['acao','responsavel'].forEach(k=>block(LABELS[k], p(k)));

  need(14);
  doc.setFillColor(255,248,225); doc.setDrawColor(248,185,0); doc.setLineWidth(.5); doc.roundedRect(M,y,CW,10,1.5,1.5,'FD');
  doc.setFont('helvetica','bold'); doc.setFontSize(10); doc.setTextColor(122,78,0);
  doc.text('ATENÇÃO: Preservar o componente danificado para posterior análise de falha.', M+3.5, y+6.5);
  y+=15;

  const imgs=rec.fotos, vids=rec.videos;
  if(imgs.length) need(95);
  section('Evidências');
  doc.setFont('helvetica','normal'); doc.setFontSize(9.5); doc.setTextColor(...MUT);
  if(!imgs.length && !vids.length){ doc.text('Nenhuma foto ou vídeo anexado.', M, y+2); y+=8; }
  if(vids.length){ need(8); doc.text(doc.splitTextToSize(`Vídeos enviados como anexo do e-mail: ${vids.join(', ')}`, CW).slice(0,2), M, y+2); y+=9; }
  const colW=(CW-5)/2, maxH=70;
  for(let i=0;i<imgs.length;i+=2){
    const pair=imgs.slice(i,i+2);
    const dims=pair.map(m=>{ let w=colW, h=w*m.h/m.w; if(h>maxH){ h=maxH; w=h*m.w/m.h; } return {w,h}; });
    const rowH=Math.max(...dims.map(x=>x.h));
    need(rowH+9);
    pair.forEach((m,j)=>{
      const cx=M+j*(colW+5), dm=dims[j], x=cx+(colW-dm.w)/2;
      doc.addImage(m.dataUrl,'JPEG',x,y,dm.w,dm.h,undefined,'FAST');
      doc.setDrawColor(...LINE); doc.setLineWidth(.3); doc.rect(x,y,dm.w,dm.h);
      doc.setFontSize(8); doc.setTextColor(...MUT); doc.text(`Foto ${i+j+1}`, cx+colW/2, y+rowH+4, {align:'center'});
    });
    y+=rowH+8;
  }

  const n=doc.getNumberOfPages(), ger=new Date().toLocaleString('pt-BR');
  for(let i=1;i<=n;i++){
    doc.setPage(i); doc.setDrawColor(...LINE); doc.setLineWidth(.3); doc.line(M,H-12,W-M,H-12);
    doc.setFont('helvetica','normal'); doc.setFontSize(8); doc.setTextColor(...MUT);
    doc.text(`Frota ${noEmoji(d.frota||'—')}  •  Registro ${rec.id}  •  Gerado em ${ger}`, M, H-7.5);
    doc.text(`Página ${i} de ${n}`, W-M, H-7.5, {align:'right'});
  }
  return {blob:doc.output('blob'), name:baseName(rec)+'.pdf', mime:'application/pdf'};
}

async function filesFor(rec){
  const pdf=await buildPdf(rec);
  const xlsx=buildXlsx([rec], baseName(rec)+'.xlsx');
  return [pdf, xlsx];
}

/* ======================= envio ======================= */
async function sendScript(job){
  const anexos=[]; let total=0;
  for(const f of job.files){
    total+=f.blob.size;
    if(total>MAX_ANEXO) throw new Error('Os anexos passam do limite (~18 MB). Remova vídeos ou use vídeos mais curtos.');
    anexos.push({name:f.name, mime:f.mime, data:await blobToB64(f.blob)});
  }
  const payload={ token:cfg.token||'', to:recips, subject:job.subject, text:job.text, html:buildHtml(job.text, job.titulo), anexos };
  const r=await fetch(cfg.url,{method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body:JSON.stringify(payload)});
  let j=null; try{ j=await r.json(); }catch(e){}
  if(!j || !j.ok) throw new Error((j&&j.erro) || 'O script não confirmou o envio (HTTP '+r.status+').');
}

async function markSent(rec, status){
  if(!rec) return;
  rec.status=status; rec.enviadoEm=new Date().toISOString(); rec.destinatarios=recips.slice();
  await saveRecord(rec);
}

// fluxo comum: job = {rec?, files, subject, text, titulo?}
async function dispatch(job, btn){
  pending=job;
  if(cfg.url){
    const old=btn && btn.innerHTML; if(btn){ btn.disabled=true; btn.innerHTML='<span class="spin"></span> Enviando…'; }
    try{
      await sendScript(job);
      await markSent(job.rec, 'Enviado (automático)');
      openEnvio(true, `<div class="ok">✅ E-mail enviado para ${recips.length} destinatário(s) com ${job.files.map(f=>esc(f.name.split('.').pop().toUpperCase())).filter((v,i,a)=>a.indexOf(v)===i).join(' + ')} em anexo.</div>`);
    }catch(e){
      openEnvio(false, `<div class="err">Falha no envio automático: ${esc(e.message)}<br>Você pode enviar manualmente abaixo.</div>`);
    }finally{ if(btn){ btn.disabled=false; btn.innerHTML=old; } }
    return;
  }
  openEnvio(false, '');
}

function openEnvio(sent, msgHtml){
  $('envMsg').innerHTML=msgHtml;
  $('envTitulo').textContent = sent ? 'Enviado!' : 'Pronto para enviar';
  $('envTexto').textContent = sent ? (pending && pending.rec ? 'Registro salvo no histórico.' : 'Planilha do histórico enviada.') : (pending && pending.rec ? 'Arquivos gerados e registro salvo no histórico. Escolha como enviar:' : 'Planilha gerada. Escolha como enviar:');
  $('envBtns').classList.toggle('hidden', sent);
  const isForm = !!(pending && pending.isForm);
  $('envNovo').classList.toggle('hidden', !isForm);
  $('envFechar').textContent = sent ? 'Fechar' : 'Voltar';
  const canShare = isNative || (pending && webCanShare(pending.files));
  $('envShare').classList.toggle('hidden', !canShare);
  $('envMailto').classList.toggle('hidden', isNative);
  $('ovEnvio').classList.add('show');
}
$('envFechar').onclick=()=>$('ovEnvio').classList.remove('show');
$('envNovo').onclick=()=>{ $('ovEnvio').classList.remove('show'); clearForm(false); };

$('envShare').onclick=async()=>{
  const job=pending; if(!job) return;
  await copy(recips.join(', '));
  toast('Destinatários copiados — cole no campo "Para"', 3500);
  try{
    if(isNative){ await nativeShare(job.files, job.subject, job.text); }
    else{
      const all=job.files.map(f=>new File([f.blob], f.name, {type:f.mime}));
      let data={files:all, title:job.subject, text:job.text};
      if(!navigator.canShare(data)) data={files:all.slice(0,2), title:job.subject, text:job.text};
      await navigator.share(data);
    }
    await markSent(job.rec, 'Enviado (manual)');
  }catch(e){ if(e && e.name!=='AbortError') toast('Não foi possível compartilhar: '+(e.message||e), 4000); }
};
$('envMailto').onclick=async()=>{
  const job=pending; if(!job) return;
  await saveFiles(job.files);
  const body=job.text+'\n\n(Anexar os arquivos baixados: '+job.files.map(f=>f.name).join(', ')+')';
  const href=`mailto:${recips.map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(job.subject)}&body=${encodeURIComponent(body)}`;
  await markSent(job.rec, 'Enviado (manual)');
  setTimeout(()=>{ location.href=href; }, job.files.length*600+400);
};
$('envBaixar').onclick=async()=>{ if(pending) { try{ await saveFiles(pending.files); }catch(e){ if(e&&e.name!=='AbortError') toast(e.message||String(e)); } } };
$('envCopyTo').onclick=async()=>{ toast(await copy(recips.join(', ')) ? 'Destinatários copiados' : 'Não foi possível copiar'); };

/* ======================= ações do formulário ======================= */
$('btnEnviar').onclick=async()=>{
  if(!validate(true)) return;
  store.set(K.resp, val('responsavel'));
  const btn=$('btnEnviar'), old=btn.innerHTML; btn.disabled=true; btn.innerHTML='<span class="spin"></span> Gerando arquivos…';
  let rec, files;
  try{
    rec=collectRecord(); await saveRecord(rec);
    files=await filesFor(rec);
    media.filter(m=>m.kind==='video'&&m.file).forEach(m=>files.push({blob:m.file, name:m.name, mime:m.file.type||'video/mp4'}));
  }catch(e){ btn.disabled=false; btn.innerHTML=old; toast(e.message,4000); return; }
  btn.disabled=false; btn.innerHTML=old;
  await dispatch({rec, files, subject:subjectOf(rec), text:buildText(rec), isForm:true}, btn);
};
$('btnPdf').onclick=async()=>{
  if(!validate(false)) return;
  try{
    const rec=collectRecord(); await saveRecord(rec);
    const pdf=await buildPdf(rec);
    if(isNative){ await saveFiles([pdf]); return; }
    const w=window.open(URL.createObjectURL(pdf.blob),'_blank'); if(!w) saveFiles([pdf]);
  }catch(e){ if(e&&e.name!=='AbortError') toast(e.message||String(e),4000); }
};
$('btnXlsx').onclick=async()=>{
  if(!validate(false)) return;
  try{ const rec=collectRecord(); await saveRecord(rec); await saveFiles([buildXlsx([rec], baseName(rec)+'.xlsx')]); }
  catch(e){ if(e&&e.name!=='AbortError') toast(e.message||String(e),4000); }
};
$('btnCopiar').onclick=async()=>{ toast(await copy(buildText(collectRecordLite())) ? 'Texto copiado — pronto para colar no WhatsApp' : 'Não foi possível copiar'); };
function collectRecordLite(){ const dados={}; FIELDS.forEach(f=>dados[f]=val(f)); return {dados, fotoHorimetro:horiFoto, fotos:media.filter(m=>m.kind==='image'), videos:media.filter(m=>m.kind==='video').map(m=>m.name)}; }
$('btnSairEdit').onclick=()=>clearForm(false);

function clearForm(silent){
  FIELDS.forEach(f=>{ if(f!=='responsavel') $(f).value=''; $(f).classList.remove('invalid'); });
  media.forEach(m=>{ if(m.kind==='video'&&m.file) URL.revokeObjectURL(m.url); }); media=[]; renderMedia();
  horiFoto=null; renderHori();
  $('dataHora').value=nowLocal(); currentId=null; currentCreated=null; $('editBox').classList.add('hidden');
  store.del(K.draft); saveDraft();
  window.scrollTo({top:0,behavior:'smooth'}); if(!silent) toast('Novo registro iniciado');
}

/* ======================= histórico ======================= */
let histAll=[];
async function openHist(){
  try{ histAll=(await db.all()).sort((a,b)=>(b.dados.dataHora||'').localeCompare(a.dados.dataHora||'') || b.criadoEm.localeCompare(a.criadoEm)); }
  catch(e){ histAll=[]; toast(e.message); }
  renderHist(); $('ovHist').classList.add('show');
}
function filtered(){
  const q=$('histBusca').value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
  if(!q) return histAll;
  return histAll.filter(r=>(Object.values(r.dados).join(' ')+' '+r.status).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').includes(q));
}
function renderHist(){
  const list=filtered(), box=$('histList'); box.innerHTML='';
  $('histCount').textContent = `${list.length} de ${histAll.length} registro(s) salvos neste aparelho`;
  if(!list.length){ box.innerHTML='<div class="empty" style="text-align:center;padding:30px 0">Nenhum registro ainda.</div>'; return; }
  list.forEach(r=>{
    const d=r.dados, ok=/^Enviado/.test(r.status);
    const el=document.createElement('div'); el.className='hitem';
    el.innerHTML=`<div class="t">Frota ${esc(d.frota||'—')} · ${esc(d.componente||'—')}</div>
      <div class="s">${esc(fmtDT(d.dataHora))}${d.os?' · OS '+esc(d.os):''} · ${esc(d.responsavel||'')}<br>
      <span class="badge ${ok?'b-ok':'b-man'}">${esc(r.status)}${r.enviadoEm?' · '+esc(fmtISO(r.enviadoEm)):''}</span> ${r.fotoHorimetro?'· ⏱️ foto horímetro ':''}${r.fotos.length?'· 📷 '+r.fotos.length:''}</div>
      <div class="d">${esc(d.descricao||'')}</div>
      <div class="acts">
        <button data-a="pdf">📄 PDF</button><button data-a="xlsx">📊 Excel</button><button data-a="send">✉️ Enviar</button>
        <button data-a="edit">✏️ Abrir</button><button data-a="del">🗑️</button>
      </div>`;
    el.querySelector('.acts').addEventListener('click', e=>{ const b=e.target.closest('button'); if(b) histAction(b.dataset.a, r, b); });
    box.appendChild(el);
  });
}
async function histAction(a, r, btn){
  try{
    if(a==='pdf'){ const pdf=await buildPdf(r); if(isNative) return saveFiles([pdf]); const w=window.open(URL.createObjectURL(pdf.blob),'_blank'); if(!w) saveFiles([pdf]); }
    else if(a==='xlsx'){ await saveFiles([buildXlsx([r], baseName(r)+'.xlsx')]); }
    else if(a==='send'){
      if(!recips.length){ $('ovHist').classList.remove('show'); validate(true); return; }
      const files=await filesFor(r);
      await dispatch({rec:r, files, subject:subjectOf(r), text:buildText(r)}, btn);
      setTimeout(openHist, 300);
    }
    else if(a==='edit'){
      FIELDS.forEach(f=>$(f).value=r.dados[f]||'');
      media=r.fotos.map(f=>({kind:'image', name:f.name, dataUrl:f.dataUrl, w:f.w, h:f.h, url:f.dataUrl}))
        .concat(r.videos.map(n=>({kind:'video', name:n})));
      horiFoto = r.fotoHorimetro ? {...r.fotoHorimetro} : null; renderHori();
      currentId=r.id; currentCreated=r.criadoEm; saveDraft(); renderMedia();
      $('editBox').classList.remove('hidden'); $('ovHist').classList.remove('show'); window.scrollTo({top:0});
      toast('Registro aberto no formulário');
    }
    else if(a==='del'){
      if(!window.confirm(`Excluir o registro da frota ${r.dados.frota||'—'}? Não dá para desfazer.`)) return;
      await db.del(r.id); if(currentId===r.id) clearForm(true); await openHist(); toast('Registro excluído');
    }
  }catch(e){ if(e&&e.name!=='AbortError') toast(e.message||String(e),4000); }
}
$('btnHist').onclick=openHist;
$('histFechar').onclick=()=>$('ovHist').classList.remove('show');
$('histBusca').addEventListener('input', renderHist);
function histName(){ return `Historico_Falhas_${new Date().toISOString().slice(0,10)}.xlsx`; }
$('histXlsx').onclick=async()=>{
  const list=filtered(); if(!list.length) return toast('Nenhum registro para exportar');
  try{ await saveFiles([buildXlsx(list, histName())]); }catch(e){ if(e&&e.name!=='AbortError') toast(e.message||String(e),4000); }
};
$('histEmail').onclick=async()=>{
  const list=filtered(); if(!list.length) return toast('Nenhum registro para enviar');
  if(!recips.length){ $('ovHist').classList.remove('show'); validate(true); return; }
  const text=`📊 HISTÓRICO DE FALHAS – MOTOR / TRANSMISSÃO / DIFERENCIAL\n\n• Registros: ${list.length}\n• Período: ${fmtDT(list[list.length-1].dados.dataHora)} a ${fmtDT(list[0].dados.dataHora)}\n• Gerado em: ${new Date().toLocaleString('pt-BR')}\n\nPlanilha Excel (.xlsx) em anexo.`;
  try{
    const files=[buildXlsx(list, histName())];
    await dispatch({files, subject:`📊 Histórico de Falhas | ${list.length} registro(s)`, text, titulo:'Histórico de Falhas – Motor, Transmissão e Diferencial'}, $('histEmail'));
  }catch(e){ toast(e.message||String(e),4000); }
};

/* ======================= configurações ======================= */
function renderMode(){
  $('modeTxt').innerHTML = cfg.url ? 'Modo: <b>envio automático</b> (Google Apps Script)' : 'Modo: <b>pelo seu app de e-mail</b> · toque em ⚙️ para envio automático';
}
$('btnCfg').onclick=async()=>{
  $('cfgUrl').value=cfg.url||''; $('cfgToken').value=cfg.token||''; $('cfgMsg').innerHTML='';
  $('cfgStorage').textContent='';
  try{ const n=(await db.all()).length; let t=`Histórico: ${n} registro(s) neste aparelho.`;
    if(navigator.storage&&navigator.storage.estimate){ const e=await navigator.storage.estimate(); t+=` Espaço usado: ${fmtMB(e.usage||0)}.`; }
    $('cfgStorage').textContent=t; }catch(e){}
  $('ovCfg').classList.add('show');
};
$('cfgFechar').onclick=()=>$('ovCfg').classList.remove('show');
$('cfgSalvar').onclick=()=>{
  const u=$('cfgUrl').value.trim();
  if(u && !/^https:\/\/script\.google(usercontent)?\.com\//.test(u)){ $('cfgMsg').innerHTML='<div class="err">O link deve começar com https://script.google.com/</div>'; return; }
  cfg={url:u, token:$('cfgToken').value.trim()}; store.set(K.cfg,cfg); renderMode();
  $('ovCfg').classList.remove('show'); toast(u?'Envio automático ativado':'Envio automático desativado');
};
$('cfgTestar').onclick=async()=>{
  const u=$('cfgUrl').value.trim(); if(!u){ $('cfgMsg').innerHTML='<div class="err">Informe o link.</div>'; return; }
  $('cfgMsg').innerHTML='<p>Testando…</p>';
  try{
    const r=await fetch(u,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({ping:true, token:$('cfgToken').value.trim()})});
    const j=await r.json();
    $('cfgMsg').innerHTML = j.ok ? `<div class="ok">✅ Conectado. Cota de e-mails restante hoje: ${j.cota ?? '—'}</div>` : `<div class="err">${esc(j.erro||'Erro')}</div>`;
  }catch(e){ $('cfgMsg').innerHTML='<div class="err">Não conectou. Confira se o script foi implantado como App da Web com acesso "Qualquer pessoa".</div>'; }
};
document.querySelectorAll('.ov').forEach(o=>o.addEventListener('click',e=>{ if(e.target===o) o.classList.remove('show'); }));

/* ======================= início ======================= */
loadDraft(); renderRecips(); renderMedia(); renderHori(); renderMode();
if('serviceWorker' in navigator && !isNative && location.protocol==='https:'){
  navigator.serviceWorker.register('sw.js').catch(()=>{});
}
})();
