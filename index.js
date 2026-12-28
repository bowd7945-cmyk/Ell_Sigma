'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),{spawn}=require('child_process'),readline=require('readline/promises');
const {default:makeWASocket,DisconnectReason,useMultiFileAuthState,downloadMediaMessage,getAggregateVotesInPollMessage,generateWAMessageFromContent,prepareWAMessageMedia,proto}=require('@whiskeysockets/baileys');
const stickerFormatter=require('wa-sticker-formatter');
const loadSoundSticker=async()=>{
 const esm=await import('wa-sticker-formatter');
 const candidates=[esm.Sticker,esm.default?.Sticker,stickerFormatter.Sticker,stickerFormatter.default?.Sticker,esm.default,stickerFormatter.default];
 return candidates.find(value=>typeof value==='function');
};
const StickerTypes=stickerFormatter.StickerTypes||stickerFormatter.default?.StickerTypes;
const patchBaileysProto=stickerFormatter.patchBaileysProto||stickerFormatter.default?.patchBaileysProto;
if (typeof patchBaileysProto === 'function') patchBaileysProto(proto);

const sharp=require('sharp'),ffmpeg=require('ffmpeg-static'),pino=require('pino'),crypto=require('crypto');
const FOOT='\n\nCreate by Ell_Sigma | v27.0',DATA='./data',AUTH='./auth_info';
fs.mkdirSync(DATA,{recursive:true});
const reply=t=>String(t)+FOOT, clean=j=>String(j||'').replace(/:\\d+@/,'@');
const fileFor=j=>path.join(DATA,j.replace(/[^a-z0-9_-]/gi,'_')+'.json');
const load=j=>{try{return JSON.parse(fs.readFileSync(fileFor(j),'utf8'))}catch{return null}};
const save=(j,g)=>fs.writeFileSync(fileFor(j),JSON.stringify(g,null,2));
const cool=new Map(),pollTimers=new Map(),activePolls=new Map(),seenMessages=new Map();
async function finishVoting(sock,jid,g){
 if(!g||g.status!=='voting'||g.poll_closed)return;
 g.poll_closed=true;g.status='between_rounds';
 let results=[];
 try{if(g.poll_creation_message&&Array.isArray(g.poll_updates))results=getAggregateVotesInPollMessage({message:g.poll_creation_message,pollUpdates:g.poll_updates})||[]}catch(e){console.error('[POLL AGGREGATE]',e.message)}
 const active=new Set(g.poll_participants||[]),counts=[];
 for(const item of results){
  const voters=(item.voters||[]).map(clean).filter(id=>active.has(id)&&!g.eliminated_players.includes(id));
  counts.push({name:item.name,count:voters.length,voters});
 }
 counts.sort((a,b)=>b.count-a.count);
 const top=counts[0]?.count||0, tied=counts.filter(x=>x.count===top&&top>0);
 let message='⏱️ Waktu voting ronde '+g.round+' selesai.\n\n'+counts.map(x=>'• '+x.name+': '+x.count+' suara').join('\n');
 if(!top)message+='\n\nTidak ada suara sah. Tidak ada eliminasi.';
 else if(tied.length!==1)message+='\n\n⚖️ Hasil seri. Tidak ada pemain yang dieliminasi.';
 else{
  const loser=counts[0],entry=Object.entries(g.players).find(([id,p])=>active.has(id)&&p.username===loser.name);
  if(entry){g.eliminated_players.push(entry[0]);message+='\n\n❌ '+loser.name+' TERELIMINASI otomatis!';}
  else message+='\n\nTidak dapat mencocokkan nama pemain; eliminasi dibatalkan.';
 }
 const finishedPollId=g.poll_message_id;g.poll_updates=[];g.poll_creation_message=null;g.poll_message_id=null;g.poll_participants=[];activePolls.delete(String(finishedPollId||''));save(jid,g);
 const timer=pollTimers.get(jid);if(timer)clearTimeout(timer);pollTimers.delete(jid);
 await sock.sendMessage(jid,{text:reply(message+'\n\nHost dapat memulai ronde berikutnya dengan .gamestart. Pemain tereliminasi tidak akan masuk polling berikutnya.')});
}
function scheduleVotingEnd(sock,jid,g){
 const old=pollTimers.get(jid);if(old)clearTimeout(old);
 const delay=Math.max(0,(g.poll_deadline||Date.now()+60000)-Date.now());
 pollTimers.set(jid,setTimeout(()=>finishVoting(sock,jid,g).catch(e=>console.error('[POLL FINISH]',e)),delay));
}
function allowed(id){const n=Date.now();if(n-(cool.get(id)||0)<5000)return false;cool.set(id,n);return true}
function unwrapMessage(message){let x=message||{};for(let i=0;i<5;i++){const next=x.ephemeralMessage?.message||x.viewOnceMessage?.message||x.viewOnceMessageV2?.message||x.viewOnceMessageV2Extension?.message||x.documentWithCaptionMessage?.message;if(!next)break;x=next}return x}
function textOf(m){const x=unwrapMessage(m.message);return x.conversation||x.extendedTextMessage?.text||x.imageMessage?.caption||x.videoMessage?.caption||x.documentMessage?.caption||''}
function validName(n){return /[A-Za-zÀ-ÖØ-öø-ÿ]/u.test(n)&&/^[\p{L}\p{N}_ -]{2,20}$/u.test(n)}
function ff(args){return new Promise((ok,no)=>{const p=spawn(ffmpeg,args),err=[];p.stderr.on('data',d=>err.push(d));p.on('error',no);p.on('close',c=>c===0?ok():no(Error(Buffer.concat(err).toString().slice(-600))))})}
async function media(sock,m,jid){
 const x=unwrapMessage(m.message),a=x.imageMessage||x.videoMessage||x.documentMessage;
 if(!a)return false;
 const mime=a.mimetype||'',img=mime.startsWith('image/')&&!mime.includes('gif'),vid=mime.startsWith('video/')||mime==='image/gif'||!!x.videoMessage;
 if(!img&&!vid)return false;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ellsigma-'));
 try{
  const b=await downloadMediaMessage(m,'buffer',{}, {logger:pino({level:'silent'})});
  if(!b||!b.length)throw Error('Media kosong atau gagal diunduh');
  const input=path.join(dir,'input'),st=path.join(dir,'sticker.webp');fs.writeFileSync(input,b);
  if(img){await sharp(input).rotate().resize(512,512,{fit:'contain',background:{r:0,g:0,b:0,alpha:0}}).webp({quality:100,lossless:true,effort:6}).toFile(st);
   await sock.sendMessage(jid,{sticker:fs.readFileSync(st),packname:'Ell_Sigma v27.0',author:'Create by Ell_Sigma'},{quoted:m});
  }else{
   // Normalize WhatsApp HD/HEVC/variable-frame-rate videos to a broadly compatible H.264 MP4 first.
   // This changes only the temporary processing copy; the user's original media is untouched.
   const normalized=path.join(dir,'normalized.mp4');
   await ff(['-y','-i',input,'-t','30','-map','0:v:0','-map','0:a:0?','-vf','fps=15,scale=512:512:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black','-c:v','libx264','-preset','veryfast','-crf','28','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k','-ac','1','-ar','48000','-movflags','+faststart',normalized]);
   const normalizedBuffer=fs.readFileSync(normalized);
   const SoundStickerClass=await loadSoundSticker();
   if(typeof SoundStickerClass!=='function')throw Error('Class Sticker tidak ditemukan. Ekspor modul: '+Object.keys(stickerFormatter).join(', '));
   if(!StickerTypes?.FULL)throw Error('StickerTypes tidak ditemukan pada modul wa-sticker-formatter.');
   const stickerJob=new SoundStickerClass(normalizedBuffer,{pack:'Ell_Sigma v27.0',author:'Create by Ell_Sigma',type:StickerTypes.FULL,maxDuration:30,maxSize:950*1024,fps:15});
   if(typeof stickerJob.toSoundSticker!=='function')throw Error('API toSoundSticker tidak tersedia pada class '+(SoundStickerClass.name||'Sticker')+'. Pastikan paket wa-sticker-formatter 5.0.0 terpasang.');
   const sound=await stickerJob.toSoundSticker();
   const upload={upload:sock.waUploadToServer};
   const {audioMessage}=await prepareWAMessageMedia({audio:sound.audio,mimetype:'audio/ogg; codecs=opus',ptt:false,seconds:sound.seconds},upload);
   const {stickerMessage}=await prepareWAMessageMedia({sticker:sound.sticker,isAnimated:true,width:sound.width,height:sound.height},upload);
   const content={audioStickerMessage:{message:{stickerMessage:{...stickerMessage,audioMessage:{...audioMessage,waveform:sound.waveform}}}}};
   const outgoing=generateWAMessageFromContent(jid,content,{userJid:sock.user.id});
   await sock.relayMessage(jid,outgoing.message,{messageId:outgoing.key.id});
  }
 }catch(e){console.error('[MEDIA ERROR]',e?.stack||e);const reason=String(e?.message||e||'Unknown error').slice(0,240);await sock.sendMessage(jid,{text:reply('Gagal membuat stiker. Detail error: '+reason)},{quoted:m})}
 finally{fs.rmSync(dir,{recursive:true,force:true})}
 return true;
}
const GAME_RULES={tebakpelaku:["TEBAK PELAKU",4,"Diskusi lalu voting nama pemain. Suara terbanyak tereliminasi."],quiz:["QUIZ CEPAT",2,"Bot memberi pertanyaan. Jawab dengan .jawab [jawaban]. Jawaban benar mendapat poin."],tebakkata:["TEBAK KATA",2,"Bot memberi teka-teki. Jawab dengan .jawab [jawaban]."],sambungkata:["SAMBUNG KATA",2,"Bergiliran mengetik .kata [kata]. Kata baru dimulai dari huruf terakhir kata sebelumnya."]};
const QUIZ=[["Planet terbesar di tata surya?","jupiter"],["Hewan darat tercepat?","cheetah"],["Samudra terluas?","pasifik"],["Ibukota Jepang?","tokyo"],["12 x 8 = ?","96"],["Benua terbesar?","asia"],["Alat pengukur suhu?","termometer"]];
const RIDDLES=[["Aku punya jarum tetapi tidak bisa menjahit. Aku menunjukkan waktu.","jam"],["Aku punya halaman dan berisi cerita.","buku"],["Aku punya gigi tetapi tidak bisa makan. Aku merapikan rambut.","sisir"],["Aku punya kaki tetapi tidak bisa berjalan. Kamu duduk di atasku.","kursi"],["Aku muncul malam hari di langit.","bulan"]];
function assignTeams(g){const ids=Object.keys(g.players).sort(()=>Math.random()-.5);ids.forEach((id,i)=>{g.players[id].team=g.mode==='solo'?'Pemain '+(i+1):g.mode==='duo'?'Duo '+(Math.floor(i/2)+1):'Tim '+(i%2+1)})}
function sendQuestion(sock,jid,g){const item=g.game==='quiz'?QUIZ[g.questionIndex%QUIZ.length]:RIDDLES[g.questionIndex%RIDDLES.length];sock.sendMessage(jid,{text:reply((g.game==='quiz'?'❓ QUIZ':'🧩 TEBAK KATA')+' — RONDE '+g.round+'/5\n\n'+item[0]+'\n\nJawab: .jawab [jawaban]')})}
async function gameCommand(sock,m,jid,sender,t){
 let g=load(jid);const send=s=>sock.sendMessage(jid,{text:reply(s)},{quoted:m});
 if(t==='.games'){await send('🎮 DAFTAR GAME ELL_SIGMA\n\n• tebakpelaku — diskusi & voting eliminasi\n• quiz — adu cepat menjawab pertanyaan\n• tebakkata — pecahkan teka-teki\n• sambungkata — sambung kata bergiliran\n\nMODE:\n• solo — semua bermain sendiri\n• duo — berpasangan acak\n• tim — dibagi menjadi 2 tim\n\nContoh: .game quiz duo');return true}
 const mt=t.match(/^\.game\s+([a-z]+)(?:\s+(solo|duo|tim))?$/i);
 if(mt){
  if(g&&g.status!=='ended'){await send('Masih ada game aktif. Host bisa mengakhiri dengan .gameend.');return true}
  const game=mt[1].toLowerCase(),mode=(mt[2]||'solo').toLowerCase(),info=GAME_RULES[game];
  if(!info){await send('Game tidak ditemukan. Ketik .games untuk daftar game.');return true}
  g={chat_jid:jid,session_id:crypto.randomUUID(),game,mode,creator:sender,status:'registering',players:{},eliminated_players:[],round:0,questionIndex:0,lastWord:''};save(jid,g);
  await send('🎮 PENDAFTARAN DIBUKA!\n\nGame: '+info[0]+'\nMode: '+mode.toUpperCase()+'\nMinimal: '+info[1]+' pemain\n\nCARA MAIN:\n'+info[2]+'\n\nALUR:\n1. Semua calon peserta ketik MENGERTI.\n2. Setelah semua siap, host ketik .gamelock.\n3. Bot meminta semua peserta mengisi nama dengan .nama [nama].\n4. Setelah semua nama lengkap, host ketik .gamestart.\n\nContoh: .nama Rafael');
  return true;
 }
 if(!g)return false;
 if(t.toUpperCase()==='MENGERTI'){
  if(g.status!=='registering'){await send('Pendaftaran belum dibuka atau sudah ditutup.');return true}
  if(g.players[sender]){await send('Kamu sudah masuk daftar peserta.');return true}
  g.players[sender]={ready:true,username:null,score:0};save(jid,g);await send('✅ Kamu masuk daftar peserta ('+Object.keys(g.players).length+'). Tunggu host mengetik .gamelock. Jangan isi nama dulu.');return true;
 }
 if(t==='.gamelock'){
  if(sender!==g.creator){await send('Hanya host yang bisa menutup pendaftaran.');return true}
  if(g.status!=='registering'){await send('Pendaftaran tidak sedang dibuka.');return true}
  if(Object.keys(g.players).length<GAME_RULES[g.game][1]){await send('Pemain belum cukup. Minimal '+GAME_RULES[g.game][1]+' orang.');return true}
  g.status='naming';save(jid,g);await send('🔒 PENDAFTARAN DITUTUP!\n\nSemua peserta yang mengetik MENGERTI sekarang isi nama:\n.nama NamaKamu\n\nContoh: .nama Rafael\nNama harus unik. Setelah semua nama masuk, host ketik .gamestart.');return true;
 }
 if(/^\.nama\s+/i.test(t)){
  if(g.status!=='naming'){await send('Bot belum meminta nama. Tunggu host menutup pendaftaran.');return true}
  if(!g.players[sender]){await send('Kamu belum terdaftar. Ketik MENGERTI saat pendaftaran dibuka.');return true}
  const name=t.replace(/^\.nama\s+/i,'').trim();
  if(!validName(name)){await send('Nama harus 2–20 karakter dan mengandung huruf. Contoh: .nama Rafael');return true}
  if(Object.entries(g.players).some(([id,p])=>id!==sender&&p.username?.toLowerCase()===name.toLowerCase())){await send('Nama sudah dipakai. Pilih nama lain.');return true}
  g.players[sender].username=name;save(jid,g);const done=Object.values(g.players).filter(p=>p.username).length,total=Object.keys(g.players).length;
  await send('✅ Nama tersimpan: '+name+' ('+done+'/'+total+').');if(done===total)await sock.sendMessage(jid,{text:reply('🎉 Semua nama sudah lengkap! Host bisa mengetik .gamestart.')});return true;
 }
 if(t==='.gamestart'){
  if(sender!==g.creator){await send('Hanya host yang bisa memulai.');return true}
  if(g.status==='between_rounds'&&g.game==='tebakpelaku'){
   const alive=Object.entries(g.players).filter(([id])=>!g.eliminated_players.includes(id));
   if(alive.length<=1){g.status='ended';save(jid,g);await send('🏆 GAME SELESAI!\nPemenang: '+(alive[0]?.[1]?.username||'Tidak ada'));return true}
   g.status='voting';g.round++;g.poll_updates=[];g.poll_closed=false;g.poll_deadline=Date.now()+60000;
   const poll=await sock.sendMessage(jid,{poll:{name:'🗳️ VOTING RONDE '+g.round+' — TEBAK PELAKU',values:alive.map(([,p])=>p.username),selectableCount:1}});
   g.poll_message_id=poll.key.id;g.poll_participants=alive.map(([id])=>id);g.poll_creation_message=poll.message;activePolls.set(String(poll.key.id),g);save(jid,g);scheduleVotingEnd(sock,jid,g);
   await send('Voting ronde '+g.round+' dibuka 60 detik. Pemain yang sudah tereliminasi tidak ikut polling.');return true;
  }
  if(g.status!=='naming'){await send('Tutup pendaftaran dan lengkapi nama peserta terlebih dahulu.');return true}
  const players=Object.entries(g.players);if(players.length<GAME_RULES[g.game][1]){await send('Pemain belum cukup.');return true}
  if(players.some(([,p])=>!p.username)){await send('Belum semua peserta mengisi nama.');return true}
  assignTeams(g);g.status='playing';g.round=0;save(jid,g);
  const roster=Object.values(g.players).map(p=>'• '+p.username+' — '+p.team).join('\n');
  await sock.sendMessage(jid,{text:reply('🚀 GAME DIMULAI!\n'+GAME_RULES[g.game][0]+' | MODE '+g.mode.toUpperCase()+'\n\nPEMBAGIAN PEMAIN:\n'+roster)});
  if(g.game==='tebakpelaku'){
   g.status='voting';g.round=1;g.poll_updates=[];g.poll_closed=false;g.poll_deadline=Date.now()+60000;
   const poll=await sock.sendMessage(jid,{poll:{name:'🗳️ VOTING RONDE 1 — TEBAK PELAKU',values:players.map(([,p])=>p.username),selectableCount:1}});
   g.poll_message_id=poll.key.id;g.poll_participants=players.map(([id])=>id);g.poll_creation_message=poll.message;activePolls.set(String(poll.key.id),g);save(jid,g);scheduleVotingEnd(sock,jid,g);await sock.sendMessage(jid,{text:reply('Voting dibuka 60 detik. Suara terbanyak tereliminasi.')});
  }else if(g.game==='quiz'||g.game==='tebakkata'){g.round=1;g.questionIndex=0;save(jid,g);sendQuestion(sock,jid,g)}
  else{g.turnOrder=players.map(([id])=>id);g.turnIndex=0;g.lastWord='';save(jid,g);await sock.sendMessage(jid,{text:reply('🔤 SAMBUNG KATA DIMULAI!\nGiliran pertama: '+g.players[g.turnOrder[0]].username+'\nKetik .kata [kata]. Kata berikutnya harus dimulai dengan huruf terakhir kata sebelumnya.')})}
  return true;
 }
 if(g.status==='playing'&&/^\.jawab\s+/i.test(t)&&(g.game==='quiz'||g.game==='tebakkata')){
  const p=g.players[sender];if(!p){await send('Hanya peserta terdaftar yang boleh menjawab.');return true}
  const item=g.game==='quiz'?QUIZ[g.questionIndex%QUIZ.length]:RIDDLES[g.questionIndex%RIDDLES.length];
  if(t.replace(/^\.jawab\s+/i,'').trim().toLowerCase()!==item[1]){await send('❌ Belum tepat. Coba lagi!');return true}
  p.score=(p.score||0)+1;g.questionIndex++;g.round++;save(jid,g);await send('✅ Benar, '+p.username+'! +1 poin untuk '+p.team+'.');
  if(g.round>5){g.status='ended';save(jid,g);const teams=[...new Set(Object.values(g.players).map(p=>p.team))].map(team=>({team,score:Object.values(g.players).filter(p=>p.team===team).reduce((n,p)=>n+(p.score||0),0)})).sort((x,y)=>y.score-x.score);await sock.sendMessage(jid,{text:reply('🏆 GAME SELESAI!\n'+teams.map(x=>x.team+': '+x.score+' poin').join('\n')+'\n\n'+Object.values(g.players).map(p=>p.username+': '+p.score+' poin').join('\n'))})}
  else sendQuestion(sock,jid,g);return true;
 }
 if(g.status==='playing'&&g.game==='sambungkata'&&/^\.kata\s+/i.test(t)){
  const current=g.turnOrder[g.turnIndex%g.turnOrder.length],word=t.replace(/^\.kata\s+/i,'').trim().toLowerCase();
  if(sender!==current){await send('Belum giliranmu. Sekarang giliran '+g.players[current].username+'.');return true}
  if(!/^[a-z]{2,20}$/.test(word)){await send('Kirim satu kata tanpa spasi. Contoh: .kata apel');return true}
  if(g.lastWord&&word[0]!==g.lastWord.slice(-1)){g.turnIndex++;save(jid,g);await send('❌ Tidak nyambung! Giliran dilewati.');return true}
  g.lastWord=word;g.players[sender].score++;g.turnIndex++;save(jid,g);const next=g.turnOrder[g.turnIndex%g.turnOrder.length];await send('✅ '+g.players[sender].username+': '+word+'\nGiliran berikutnya: '+g.players[next].username);return true;
 }
 if(t==='.gamestatus'){await send('Game: '+GAME_RULES[g.game]?.[0]+'\nMode: '+g.mode+'\nStatus: '+g.status+'\nPeserta: '+Object.keys(g.players).length+'\nNama lengkap: '+Object.values(g.players).filter(p=>p.username).length);return true}
 if(t==='.gameend'&&sender===g.creator){g.status='ended';g.poll_closed=true;const timer=pollTimers.get(jid);if(timer)clearTimeout(timer);pollTimers.delete(jid);save(jid,g);await send('Sesi game diakhiri host.');return true}
 return false;
}
async function handle(sock,m){
 const jid=m.key.remoteJid;if(!jid||m.key.fromMe)return;
 const group=jid.endsWith('@g.us'),sender=clean(m.key.participant||jid),t=textOf(m).trim();
 if(t.toLowerCase()==='.ss'){
  if(!(await media(sock,m,jid))){
   await sock.sendMessage(jid,{text:reply('Kirim foto atau video dengan caption .ss agar aku ubah menjadi stiker. Video akan dibuat menjadi sound sticker jika format dan durasinya didukung.')},{quoted:m});
  }
  return;
 }
 if(t==='.menu'){
  await sock.sendMessage(jid,{text:reply('👋 Selamat datang di Ell_Sigma.\nBot sederhana untuk stiker dan permainan grup.\n\nFITUR\n🎨 .ss — ubah foto/video menjadi stiker\n🎮 .games — daftar permainan\n📣 .callgroup — tag anggota grup\n\nKetik .games untuk melihat daftar permainan.')},{quoted:m});
  return;
 }
 if(t==='.games'){await gameCommand(sock,m,jid,sender,t);return}
 if(!group&&/^\\.game\\s+/i.test(t)){
  await sock.sendMessage(jid,{text:reply('🎮 Game multiplayer Ell_Sigma harus dijalankan di grup WhatsApp agar semua pemain bisa bergabung.\n\nCara memulai:\n1. Buka grup tempat kamu ingin bermain.\n2. Ketik .game tebakpelaku\n3. Semua pemain ketik MENGERTI di grup itu.\n4. Host lanjutkan dengan .gamelock setelah minimal 4 pemain siap.\n\nKetik .games untuk melihat daftar game.')},{quoted:m});
  return;
 }
 if(group&&t){
  if(await gameCommand(sock,m,jid,sender,t))return;
  if(t==='.callgroup'||t==='.call'){
   if(!allowed(sender+':call'))return;
   const meta=await sock.groupMetadata(jid),mentions=meta.participants.map(p=>p.id);
   await sock.sendMessage(jid,{text:reply('📞 Semua anggota ditandai untuk bergabung ke panggilan grup. Baileys tidak menyediakan API resmi untuk memulai panggilan VoIP atau membuat call link otomatis; mulai panggilan dari WhatsApp.') ,mentions},{quoted:m});return;
  }
 }
}
async function connect(){
 const {state,saveCreds}=await useMultiFileAuthState(AUTH);
 const sock=makeWASocket({auth:state,logger:pino({level:process.env.LOG_LEVEL||'silent'}),browser:['Ell_Sigma','Chrome','1.0.0'],markOnlineOnConnect:false,syncFullHistory:false,getMessage:async key=>{for(const f of fs.readdirSync(DATA)){if(!f.endsWith('.json'))continue;try{const g=JSON.parse(fs.readFileSync(path.join(DATA,f),'utf8'));if(g.poll_message_id===key.id&&g.poll_creation_message)return g.poll_creation_message}catch{}}return undefined}});
 if(!state.creds.registered){
  const rl=readline.createInterface({input:process.stdin,output:process.stdout});
  let phone='';
  try{phone=(await rl.question('Masukkan nomor WhatsApp (contoh 62812xxxx): ')).replace(/\D/g,'');}
  finally{rl.close();}
  if(!/^\d{10,15}$/.test(phone))throw new Error('Nomor tidak valid. Gunakan kode negara, contoh 62812xxxx.');
  const code=await sock.requestPairingCode(phone);
  console.log('\n================================');
  console.log('KODE PAIRING ELL_SIGMA:',code);
  console.log('Buka WhatsApp > Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon.');
  console.log('================================\n');
 }
 sock.ev.on('creds.update',saveCreds);
  sock.ev.on('messages.update', async (updates) => {
    for (const { key, update } of updates) {
      if (!update.pollUpdates?.length) continue;
      let g = activePolls.get(String(key.id));
      if (!g) {
        for (const f of fs.readdirSync(DATA)) {
          if (!f.endsWith('.json')) continue;
          try {
            const candidate = JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
            if (candidate.poll_message_id === key.id) {
              g = candidate;
              activePolls.set(String(key.id), g);
              break;
            }
          } catch {}
        }
      }
      if (!g || g.status !== 'voting' || g.poll_closed) continue;
      g.poll_updates = Array.isArray(g.poll_updates) ? g.poll_updates : [];
      g.poll_updates.push(...update.pollUpdates);
      save(g.chat_jid || key.remoteJid, g);
    }
  });
 sock.ev.on('connection.update',u=>{if(u.connection==='open'){console.log('Ell_Sigma v27.0 connected');for(const f of fs.readdirSync(DATA)){if(!f.endsWith('.json'))continue;try{const g=JSON.parse(fs.readFileSync(path.join(DATA,f),'utf8'));if(g.status==='voting'&&!g.poll_closed){const jid=g.chat_jid;if(jid){if(g.poll_message_id)activePolls.set(String(g.poll_message_id),g);scheduleVotingEnd(sock,jid,g)}}}catch{}}}if(u.connection==='close'){const c=u.lastDisconnect?.error?.output?.statusCode;console.log('Connection closed:',c);if(c!==DisconnectReason.loggedOut)setTimeout(connect,3000);else console.log('Logged out: pair again to reconnect')}}); 
 sock.ev.on('messages.upsert',async({messages,type})=>{for(const m of messages||[]){try{const id=m?.key?.id;if(id){const now=Date.now(),last=seenMessages.get(id)||0;if(now-last<30000)continue;seenMessages.set(id,now);if(seenMessages.size>500)for(const [k,v] of seenMessages)if(now-v>60000)seenMessages.delete(k)}if(!m?.key?.fromMe)console.log('[INCOMING]',type||'unknown',m?.key?.remoteJid||'unknown',Object.keys(unwrapMessage(m?.message)).join(','));await handle(sock,m)}catch(e){console.error('[MESSAGE]',e?.stack||e)}}});
}
connect().catch(e=>{console.error(e);process.exit(1)});
