'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),{spawn}=require('child_process'),readline=require('readline/promises');
const {default:makeWASocket,DisconnectReason,useMultiFileAuthState,downloadMediaMessage,getAggregateVotesInPollMessage,generateWAMessageFromContent,prepareWAMessageMedia,proto}=require('@whiskeysockets/baileys');
const {Sticker,StickerTypes,patchBaileysProto}=require('wa-sticker-formatter');
if (typeof patchBaileysProto === 'function') patchBaileysProto(proto);
const sharp=require('sharp'),ffmpeg=require('ffmpeg-static'),pino=require('pino'),crypto=require('crypto');
const FOOT='\n\nCreate by Ell_Sigma | v27.0',DATA='./data',AUTH='./auth_info',MAX=15*1024*1024;
fs.mkdirSync(DATA,{recursive:true});
const reply=t=>String(t)+FOOT, clean=j=>String(j||'').replace(/:\\d+@/,'@');
const fileFor=j=>path.join(DATA,j.replace(/[^a-z0-9_-]/gi,'_')+'.json');
const load=j=>{try{return JSON.parse(fs.readFileSync(fileFor(j),'utf8'))}catch{return null}};
const save=(j,g)=>fs.writeFileSync(fileFor(j),JSON.stringify(g,null,2));
const cool=new Map(),pollTimers=new Map(),activePolls=new Map();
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
function textOf(m){const x=m.message||{};return x.conversation||x.extendedTextMessage?.text||x.imageMessage?.caption||x.videoMessage?.caption||''}
function validName(n){return /[A-Za-zÀ-ÖØ-öø-ÿ]/u.test(n)&&/^[\p{L}\p{N}_ -]{2,20}$/u.test(n)}
function ff(args){return new Promise((ok,no)=>{const p=spawn(ffmpeg,args),err=[];p.stderr.on('data',d=>err.push(d));p.on('error',no);p.on('close',c=>c===0?ok():no(Error(Buffer.concat(err).toString().slice(-600))))})}
async function media(sock,m,jid){
 const x=m.message||{},a=x.imageMessage||x.videoMessage||x.documentMessage;
 if(!a)return false;
 const mime=a.mimetype||'',img=mime.startsWith('image/')&&!mime.includes('gif'),vid=mime.startsWith('video/')||mime==='image/gif'||!!x.videoMessage;
 if(!img&&!vid)return false;
 if(Number(a.fileLength||0)>MAX){await sock.sendMessage(jid,{text:reply('Maaf, ukuran media maksimal 15 MB.')},{quoted:m});return true}
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ellsigma-'));
 try{
  const b=await downloadMediaMessage(m,'buffer',{}, {logger:pino({level:'silent'})});
  if(!b||b.length>MAX)throw Error('Media melebihi 15 MB atau kosong');
  const input=path.join(dir,'input'),st=path.join(dir,'sticker.webp');fs.writeFileSync(input,b);
  if(img){await sharp(input).rotate().resize(512,512,{fit:'contain',background:{r:0,g:0,b:0,alpha:0}}).webp({quality:82}).toFile(st);
   await sock.sendMessage(jid,{sticker:fs.readFileSync(st),packname:'Ell_Sigma v27.0',author:'Create by Ell_Sigma'},{quoted:m});
  }else{
   const sound=await new Sticker(b,{pack:'Ell_Sigma v27.0',author:'Create by Ell_Sigma',type:StickerTypes.FULL,maxDuration:30,maxSize:950*1024,fps:15}).toSoundSticker();
   const upload={upload:sock.waUploadToServer};
   const {audioMessage}=await prepareWAMessageMedia({audio:sound.audio,mimetype:'audio/ogg; codecs=opus',ptt:false,seconds:sound.seconds},upload);
   const {stickerMessage}=await prepareWAMessageMedia({sticker:sound.sticker,isAnimated:true,width:sound.width,height:sound.height},upload);
   const content={audioStickerMessage:{message:{stickerMessage:{...stickerMessage,audioMessage:{...audioMessage,waveform:sound.waveform}}}}};
   const outgoing=generateWAMessageFromContent(jid,content,{userJid:sock.user.id});
   await sock.relayMessage(jid,outgoing.message,{messageId:outgoing.key.id});
  }
 }catch(e){console.error('[MEDIA]',e.message);await sock.sendMessage(jid,{text:reply('Gagal membuat stiker. Pastikan format didukung dan ukuran di bawah 15 MB.')},{quoted:m})}
 finally{fs.rmSync(dir,{recursive:true,force:true})}
 return true;
}
async function gameCommand(sock,m,jid,sender,t){
 let g=load(jid);
 if(/^\.game(?:\s|$)/i.test(t)){
  if(g&&g.status!=='ended'){await sock.sendMessage(jid,{text:reply('Masih ada sesi game aktif. Gunakan .gameend.')});return true}
  g={chat_jid:jid,session_id:crypto.randomUUID(),game:t.split(/\s+/).slice(1).join(' ')||'Tebak Pelaku',creator:sender,status:'registering',players:{},eliminated_players:[],round:0};
  save(jid,g);
  await sock.sendMessage(jid,{text:reply('🎮 PANDUAN GAME: '+g.game+'\nMode: Multiplayer (minimal 4 pemain)\n\n1. Diskusikan siapa pelaku.\n2. Saat voting, pilih nama pada polling resmi bot.\n3. Suara terbanyak tereliminasi.\n\nDaftar: ketik Mengerti [Username]\nContoh: Mengerti Budi\nUsername wajib mengandung huruf dan unik. Game dimulai setelah semua peserta mengonfirmasi.\nHost: .gamestart')});return true;
 }
 if(!g)return false;
 if(/^Mengerti\s+/i.test(t)){
  if(g.status!=='registering')return true;
  const name=t.replace(/^Mengerti\s+/i,'').trim();
  if(!validName(name)){await sock.sendMessage(jid,{text:reply('Maaf, username tidak boleh berupa angka saja. Silakan daftar ulang dengan nama yang mengandung huruf. Contoh: Mengerti Budi')},{quoted:m});return true}
  if(Object.entries(g.players).some(([id,p])=>id!==sender&&p.username.toLowerCase()===name.toLowerCase())){await sock.sendMessage(jid,{text:reply('Username sudah digunakan. Pilih nama lain.')},{quoted:m});return true}
  g.players[sender]={username:name,confirmed:true};save(jid,g);
  await sock.sendMessage(jid,{text:reply('✅ '+name+' terdaftar. Total pemain: '+Object.keys(g.players).length)},{quoted:m});return true;
 }
 if(t==='.gamestart'){
  if(sender!==g.creator){await sock.sendMessage(jid,{text:reply('Hanya host yang dapat memulai.')});return true}
  const players=Object.entries(g.players).filter(([id])=>!g.eliminated_players.includes(id));
  if(g.round===0&&players.length<4){await sock.sendMessage(jid,{text:reply('Minimal 4 pemain harus mendaftar untuk memulai game.')});return true}
  if(g.round>0&&players.length<2){g.status='ended';save(jid,g);const winner=players[0]?.[1]?.username||'Belum ada';await sock.sendMessage(jid,{text:reply('🏆 GAME SELESAI!\nPemenang: '+winner)});return true}
  if(players.some(([,p])=>!p.confirmed)){await sock.sendMessage(jid,{text:reply('Semua pemain wajib konfirmasi.')});return true}
  g.status='voting';g.round++;g.poll_updates=[];g.poll_closed=false;g.poll_deadline=Date.now()+60000;
  const poll=await sock.sendMessage(jid,{poll:{name:'🗳️ VOTING RONDE '+g.round+' — '+g.game,values:players.map(([,p])=>p.username),selectableCount:1}});
  g.poll_message_id=poll.key.id;g.poll_session_id=g.session_id;g.poll_participants=players.map(([id])=>id);g.poll_creation_message=poll.message;activePolls.set(String(poll.key.id),g);save(jid,g);
  scheduleVotingEnd(sock,jid,g);
  await sock.sendMessage(jid,{text:reply('🗳️ Polling resmi aktif selama 60 detik. Suara akan direkap otomatis dan pemain dengan suara terbanyak akan dieliminasi. Jika seri, tidak ada eliminasi.')});return true;
 }
 if(t==='.gamestatus'){await sock.sendMessage(jid,{text:reply('Game: '+g.game+'\nStatus: '+g.status+'\nPeserta: '+Object.keys(g.players).length+'\nTereliminasi: '+g.eliminated_players.length)});return true}
 if(t==='.gameend'&&sender===g.creator){g.status='ended';g.poll_closed=true;const timer=pollTimers.get(jid);if(timer)clearTimeout(timer);pollTimers.delete(jid);save(jid,g);await sock.sendMessage(jid,{text:reply('Sesi game diakhiri.')});return true}
 return false;
}
async function handle(sock,m){
 const jid=m.key.remoteJid;if(!jid||m.key.fromMe)return;
 const group=jid.endsWith('@g.us'),sender=clean(m.key.participant||jid),t=textOf(m).trim();
 if(group&&await media(sock,m,jid))return;
 if(t==='.menu'){
  await sock.sendMessage(jid,{text:reply('🤖 ELL_SIGMA WHATSAPP BOT v27.0\n\n🎮 GAME (grup)\n.game [nama]\nMengerti [Username]\n.gamestart\n.gamestatus\n.gameend\n\n🖼️ MEDIA\nKirim foto untuk stiker biasa atau video untuk sound sticker (animasi + audio asli dalam satu stiker).\n\n📞 CALL (grup)\n.callgroup')},{quoted:m});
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
 sock.ev.on('messages.upsert',async({messages,type})=>{if(type!=='notify')return;for(const m of messages){try{await handle(sock,m)}catch(e){console.error('[MESSAGE]',e)}}});
}
connect().catch(e=>{console.error(e);process.exit(1)});
