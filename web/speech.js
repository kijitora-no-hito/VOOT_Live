'use strict';
// Settings never leave this WebView. Only synthesized audio is played here.
const SpeechOutput=(()=>{
 const el=id=>document.getElementById(id);
 const engine=el('voiceEngine'),speaker=el('speaker'),status=el('voiceStatus'),voice=el('voice');
 const host=window.chrome?.webview;
 const analyst=el('analyst');
 const roles=[speaker,analyst],roleNames=['実況','解説'];
 const language=el('language');
 language.value=localStorage.getItem('cast-language')==='en'?'en':'ja';
 let english=language.value==='en';
 const locale=()=>english?'英語':'日本語';
 const key=(i,source=engine.value)=>roles[i].id+'-'+source+(english?'-en':'');
 const localVoices=()=>Array.from(window.speechSynthesis?.getVoices()||[]).filter(v=>v.localService&&(english ? /^en(?:-|$)/i : /^ja(?:-|$)/i).test(v.lang));
 const voiceId=v=>v.voiceURI||v.name||'';
 const person=v=>v.name||voiceId(v);
 const notify=(s,error=false)=>{
   status.textContent=s;status.classList.toggle('invalid',error);
   voice.title=s;
 };
 let pending=null,serial=0,listing=null,active=null,player=null,modelReady=false;
 let waitingForVoices,voices=[],preferred=[];
 let revision=0,request=0,lastError='';
 function applyEngine(){
   engine.disabled=english;
   engine.value=!english&&['windows','voicevox','voicepeak'].includes(localStorage.speechEngine)?localStorage.speechEngine:'windows';
 }
 applyEngine();
 const software=()=>engine.selectedOptions[0].textContent;
 // Different styles of one VOICEVOX speaker still count as the same person.
 function choices(i,list,saved){
   const select=roles[i];
   select.replaceChildren(...list.map(([id,name])=>new Option(name,id)));
   if(list.some(([id])=>id===saved))select.value=saved;
   if(!list.length)select.add(new Option(i&&voices.length?(engine.value==='windows'?'字幕のみ':'Windows 音声'):'話者なし',''));
   select.disabled=!list.length;
 }
 function chooseAnalyst(saved){
   const primary=voices.find(row=>row[0]===speaker.value);
   choices(1,voices.filter(row=>row[2]!==primary?.[2]),saved);
 }
 function options(list){
   voices=list.map(([id,name,owner])=>[id,name,owner||name]);
   choices(0,voices,localStorage.getItem(key(0)));
   chooseAnalyst(localStorage.getItem(key(1)));
   if(!voices.length)updateRange();
 }
 function readyMessage(){
   updateRange();
   if(analyst.disabled){
     notify(engine.value==='windows'?locale()+'音声が1人分のため、解説は字幕で表示します。':'解説には別の話者のWindows音声を使います。',true);
   }else notify('実況と解説を別の声で読み上げます。');
 }
 function windowsList(){
   if(engine.value!=='windows')return;
   const voices=localVoices();
   options(voices.map(v=>[voiceId(v),v.name||locale()+'音声',person(v)]));
   clearTimeout(waitingForVoices);
   if(voices.length)readyMessage();else notify(locale()+'音声を確認しています。');
   if(!voices.length)waitingForVoices=setTimeout(()=>{
     if(engine.value==='windows'&&!localVoices().length)notify('Windowsの'+locale()+'音声が見つかりません。字幕で続けます。',true);
   },1800);
 }
 // A request id and a cancellation signal prevent delayed speech from resuming
 // after a camera change, an impact, a pause or a change of voice.
 let busy=false,queued=null,previewing=false,part=0;
 const volume=el('voiceVolume');
 const savedVolume=Number(localStorage.getItem('cast-volume')??100);
 volume.value=Number.isFinite(savedVolume)?savedVolume:100;
 function showVolume(){
   const label=volume.value+'%';
   el('volumePercent').value=label;
   volume.setAttribute('aria-valuetext',label);
 }
 showVolume();
 volume.oninput=()=>{
   showVolume();localStorage.setItem('cast-volume',volume.value);
   if(!volume.valueAsNumber)stop();
   else if(player)player.volume=volume.valueAsNumber/100;
 };
 const enabled=()=>voice.checked&&!voice.disabled;
 // SAPI is independent of the browser queue. Match both Windows catalogs
 // by person's name, so "Haruka Desktop" and "Haruka" cannot be paired.
 const range=el('rangeCast'),rangeSpeaker=el('rangeSpeaker'),rangeStatus=el('rangeVoiceStatus');
 range.checked=localStorage.getItem('cast-range')!=='false';
 let catalog=[],rangeActive=false;
 const rangeKey=()=>english?'range-speaker-en':'range-speaker-ja';
 const identity=name=>name.toLowerCase().replace(/^microsoft\s+/,'').split(/ (?:desktop|online|[-(])/)[0];
 // While recording, Windows voices are rendered to WAV by the host and played
 // through the recorder, so that the narration becomes part of the file.
 let ttsSeq=0,hosted=null,thirdHandle=null;
 const ttsWaits=new Map();
 function hostWav(voiceIndex,text,rate,pitch=0){
   return new Promise(resolve=>{
     if(!host){resolve(null);return}
     const id=++ttsSeq;
     const timer=setTimeout(()=>{ttsWaits.delete(id);resolve(null)},4000);
     ttsWaits.set(id,audio=>{clearTimeout(timer);resolve(audio?Uint8Array.from(atob(audio),c=>c.charCodeAt(0)).buffer:null)});
     host.postMessage({tts:{id,voice:voiceIndex,text,rate,pitch}});
   });
 }
 // Sports style raises the voice on an exclaimed line.
 const hype=text=>typeof SportsCast==='object'&&SportsCast.on&&/[!！]/.test(text);
 function ttsReply(data){
   const done=ttsWaits.get(data.ttsId);
   if(done){ttsWaits.delete(data.ttsId);done(data.audio)}
 }
 const sapiFor=name=>catalog.find(v=>v.lang===(english?'en':'ja')&&identity(v.name)===identity(name));
 const sapiRate=()=>english?2:4;
 function third(text,pitch=0){
   const id=Number(rangeSpeaker.value),cue={rangeVoice:{id,volume:volume.valueAsNumber,text,pitch}};
   if(!Recorder.active){host.postMessage(cue);return}
   hostWav(id,text,sapiRate(),pitch).then(bytes=>{
     if(!bytes){host.postMessage(cue);return}
     thirdHandle?.stop();thirdHandle=Recorder.play(bytes,volume.valueAsNumber/100);
   });
 }
 function stopRange(){
   if(rangeActive)host?.postMessage({rangeVoice:null});
   rangeActive=false;
   thirdHandle?.stop();thirdHandle=null;
 }
 function updateRange(list=catalog){
   catalog=list;
   const unavailable=new Set();
   if(engine.value==='windows'){
     for(const select of roles){
       const name=voices.find(row=>row[0]===select.value)?.[1];
       if(name)unavailable.add(identity(name));
     }
   }
   const previous=rangeSpeaker.value;
   rangeSpeaker.replaceChildren();
   for(const {name,id,lang} of catalog){
     const key=identity(name);
     if(lang!==(english?'en':'ja')||unavailable.has(key))continue;
     unavailable.add(key);
     rangeSpeaker.add(new Option(name.replace(/^Microsoft /,'').split(' - ')[0],String(id)));
   }
   const saved=localStorage.getItem(rangeKey());
   const selected=catalog.find(v=>v.name===saved);
   if(selected&&Array.from(rangeSpeaker.options).some(o=>o.value===String(selected.id)))rangeSpeaker.value=String(selected.id);
   if(!rangeSpeaker.length)rangeSpeaker.add(new Option('別の声がありません',''));
   rangeSpeaker.disabled=!range.checked||!rangeSpeaker.value;
   if(rangeSpeaker.disabled||rangeSpeaker.value!==previous)stopRange();
   rangeStatus.textContent=!range.checked?'距離の同時読み上げはオフです。':rangeSpeaker.disabled?
     '別のWindows音声が見つからないため、実況2を休止しています。':'対戦中に1秒ごとに間合いを確認し、変化したときだけ別の声で伝えます。';
 }
 const rangeEnabled=()=>!!host&&enabled()&&!previewing&&volume.valueAsNumber>0&&range.checked&&!rangeSpeaker.disabled&&!!rangeSpeaker.value;
 // The caller shares the third voice. Its call is never cut by a range cue.
 let callerUntil=0;
 // In Japanese the caller can also be a VOICEVOX character such as ずんだもん.
 const callerVoice=el('callerVoice');
 async function listCallerVoices(){
   const saved=localStorage.getItem('caller-voice')||'';
   const options=[new Option('実況2と同じ声','')];
   try{
     const list=await (await vox('speakers',AbortSignal.timeout(3000))).json();
     for(const v of list)for(const s of v.styles)if(Number.isInteger(s.id)&&(!s.type||s.type==='talk'))options.push(new Option('VOICEVOX：'+v.name+'（'+s.name+'）',String(s.id)));
   }catch{}
   callerVoice.replaceChildren(...options);
   if(options.some(o=>o.value===saved))callerVoice.value=saved;
 }
 callerVoice.onchange=()=>localStorage.setItem('caller-voice',callerVoice.value);
 async function voxCaller(text,level){
   try{
     const signal=AbortSignal.timeout(4000),id=callerVoice.value;
     const query=await (await vox('audio_query?'+new URLSearchParams({text,speaker:id}),signal,{method:'POST'})).json();
     query.speedScale=1.2;
     if(typeof query.intonationScale==='number')query.intonationScale=level>1?1.8:1.5;
     if(level>1&&typeof query.pitchScale==='number')query.pitchScale+=.04;
     if(level>1&&typeof query.volumeScale==='number')query.volumeScale=1.3;
     const blob=await (await vox('synthesis?speaker='+encodeURIComponent(id),signal,{
       method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(query)
     })).blob();
     const gain=volume.valueAsNumber/100;
     if(Recorder.active){thirdHandle?.stop();thirdHandle=Recorder.play(await blob.arrayBuffer(),gain);return}
     const audio=new Audio(URL.createObjectURL(blob));
     audio.volume=gain;audio.onended=audio.onerror=()=>URL.revokeObjectURL(audio.src);
     await audio.play();
   }catch{}
 }
 // level 2 is a big call: a higher, louder voice.
 function sayCaller(text,level=1){
   if(hushed)return false;
   if(!text||!enabled()||previewing||!volume.valueAsNumber)return false;
   if(!english&&callerVoice.value){callerUntil=performance.now()+1800;void voxCaller(text,level);return true}
   if(!host||!rangeSpeaker.value)return false;
   rangeActive=true;callerUntil=performance.now()+1800;
   third(text,level>1?5:2);
   return true;
 }
 function sayRange(text){
   if(hushed)return false;
   if(!text||!rangeEnabled()||performance.now()<callerUntil)return false;
   rangeActive=true;
   third(text);
   return true;
 }
 range.onchange=()=>{localStorage.setItem('cast-range',String(range.checked));updateRange()};
 rangeSpeaker.onchange=()=>{
   stopRange();
   const voice=catalog.find(v=>String(v.id)===rangeSpeaker.value);
   if(voice)localStorage.setItem(rangeKey(),voice.name);
 };
 function rangeError(){
   rangeActive=false;
   rangeStatus.textContent='実況2を再生できません。別の声を選んでください。';
 }
 function current(token){
   if(token!==serial)return false;
   if(enabled()||previewing&&!voice.disabled)return true;
   stop();
   return false;
 }
 function clearPending(newRound=false){
   if(el('expressive').checked)return stop();
   if(newRound||queued?.priority===1)queued=null;
 }
 function stop(keepRange=false){
   if(keepRange!==true)stopRange();
   busy=false;queued=null;previewing=false;part=0;
   serial++;
   if(active){active.abort();active=null}
   if(hosted){const h=hosted;hosted=null;h.stop()}
   if(player){
     player.muted=true;player.onended=player.onerror=null;
     player.pause();player.removeAttribute('src');player=null;
   }
   window.speechSynthesis?.cancel();
 }
 voice.addEventListener('input',()=>{if(!voice.checked)stop()});
 window.addEventListener('pagehide',stop);
 function peak(payload,signal){
   return new Promise((resolve,reject)=>{
     if(!host||signal.aborted){reject(new Error('VOICEPEAKに接続できません。'));return}
     const id=++request;
     const cancel=()=>{
       if(pending?.id!==id)return;
       host.postMessage({peak:{action:'stop'}});
       pending=null;reject(new Error('読み上げを中止しました。'));
     };
     const finish=result=>{
       signal.removeEventListener('abort',cancel);pending=null;
       if(result.error)reject(new Error(result.error));else resolve(result);
     };
     pending={id,finish};
     signal.addEventListener('abort',cancel,{once:true});
     host.postMessage({peak:{id,...payload}});
   });
 }
 function reply(data){if(pending&&data.peakId===pending.id)pending.finish(data)}
 async function vox(path,signal,init={}){
   const r=await fetch('http://127.0.0.1:50021/'+path,{...init,signal,redirect:'error',cache:'no-store',credentials:'omit'});
   if(!r.ok)throw Error('VOICEVOXが応答しません。');
   return r;
 }
 async function refresh(){
   listing?.abort();
   const task=new AbortController(),token=++revision;
   listing=task;modelReady=false;lastError='';
   if(engine.value==='windows'){windowsList();return}
   options([]);speaker.options[0].text='確認中…';
   notify(software()+'の話者を確認しています。');
   const timer=setTimeout(()=>task.abort(),engine.value==='voicevox'?3000:8200);
   try{
     const list=engine.value==='voicevox'?
       (await (await vox('speakers',task.signal)).json()).flatMap(v=>v.styles
         .filter(s=>Number.isInteger(s.id)&&(!s.type||s.type==='talk'))
         .map(s=>[String(s.id),v.name+'（'+s.name+'）',v.speaker_uuid||v.name])):
       (await peak({action:'list'},task.signal)).speakers.map(v=>[v,v]);
     if(token!==revision)return;
     if(!list.length)throw Error('読み上げ用の話者がいません。');
     options(list);modelReady=true;
     readyMessage();
   }catch(e){
     if(token!==revision)return;
     options([]);
     lastError=engine.value==='voicevox'?'VOICEVOXを起動し、話者を再取得してください。':
       task.signal.aborted?'VOICEPEAKが応答しません。':e.message;
     notify(lastError+' Windows音声で続けます。',true);
   }finally{clearTimeout(timer)}
 }
 function windows(text,i,token,next,until=Date.now()+1600){
   if(!current(token))return;
   const available=localVoices();
   if(!available.length&&Date.now()<until){
     setTimeout(()=>windows(text,i,token,next,until),150);return;
   }
   const pick=(role,list)=>{
     const id=preferred[role]||(engine.value==='windows'?roles[role].value:localStorage.getItem(key(role,'windows')));
     return list.find(v=>voiceId(v)===id)||list[0];
   };
   const first=pick(0,available);
   const pair=[first,pick(1,available.filter(v=>person(v)!==person(first)))];
   // Never retry with the other role's voice, including external-engine failures.
   const third=rangeEnabled()?catalog.find(v=>String(v.id)===rangeSpeaker.value):null;
   const choices=available.filter(v=>(!pair[1-i]||person(v)!==person(pair[1-i]))&&(!third||identity(person(v))!==identity(third.name)));
   choices.sort((a,b)=>Number(b===pair[i])-Number(a===pair[i]));
   function attempt(){
     if(!current(token))return;
     const v=choices.shift();
     if(!v){
       notify(roleNames[i]+'に使える別の'+locale()+'音声がありません。字幕で続けます。',true);
       next();return;
     }
     const sapi=Recorder.active&&sapiFor(person(v));
     if(sapi){
       hostWav(sapi.id,text,sapiRate()+(hype(text)?1:0),hype(text)?4:0).then(bytes=>{
         if(!current(token))return;
         if(!bytes){utter(v);return}
         preferred[i]=voiceId(v);
         const h=hosted=Recorder.play(bytes,volume.valueAsNumber/100);
         h.done.then(ok=>{if(hosted===h)hosted=null;if(ok&&current(token))next()});
       });
       return;
     }
     utter(v);
   }
   function utter(v){
     const u=new SpeechSynthesisUtterance(text);
     u.volume=volume.valueAsNumber/100;
     u.voice=v;u.lang=v.lang;u.rate=english?1.12:1.5;
     if(el('expressive').checked&&/[！!]/.test(text))u.pitch=1.09;
     if(hype(text)){u.pitch=1.3;u.rate*=1.06}
     u.onstart=()=>{
       if(!current(token)){
         if(!enabled()&&!previewing)window.speechSynthesis?.cancel();
         return;
       }
       preferred[i]=voiceId(v);
       if(engine.value==='windows'&&roles[i].value!==preferred[i]){
         if(!voices.some(row=>row[0]===preferred[i]))windowsList();
         roles[i].value=preferred[i];
         if(!i)chooseAnalyst(analyst.value);
         notify(roleNames[i]+'に '+(v.name||'別の'+locale()+'音声')+' を使います。');
       }
     };
     u.onend=next;
     u.onerror=e=>{if(e.error!=='canceled'&&e.error!=='interrupted')attempt()};
     try{window.speechSynthesis.speak(u)}catch{attempt()}
   }
   attempt();
 }
 async function synthesize(text,id,signal,speed=1.5){
   if(engine.value==='voicepeak'){
     const result=await peak({action:'speak',speaker:id,text},signal);
     return new Blob([Uint8Array.from(atob(result.audio),c=>c.charCodeAt(0))],{type:'audio/wav'});
   }
   const query=await (await vox('audio_query?'+new URLSearchParams({text,speaker:id}),signal,{method:'POST'})).json();
   signal.throwIfAborted();
   query.speedScale=speed;
   if(el('expressive').checked&&/[！!]/.test(text)&&typeof query.intonationScale==='number')query.intonationScale=1.15;
   if(hype(text)&&typeof query.intonationScale==='number')query.intonationScale=1.5;
   return (await vox('synthesis?speaker='+encodeURIComponent(id),signal,{
     method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(query)
   })).blob();
 }
 function say(headline,analysis='',preview=false,priority=1){
   if(hushed&&!preview)return;
   // Only an explicit audition can speak with automatic reading switched off.
   if(!volume.valueAsNumber||voice.disabled||(!preview&&!enabled()))return;
   // A round result (priority 3) cuts in at once instead of waiting its turn.
   // An important call (priority 2) also cuts the analyst's line short.
   if(busy&&!preview&&!el('expressive').checked&&priority<3&&!(priority===2&&part===1)){
     // Keep one relevant follow-up. Do not build a backlog of stale calls.
     if(priority>0&&(!queued||priority>=queued.priority))queued={headline,analysis,priority,at:performance.now()};
     return;
   }
   stop(!preview);
   busy=true;previewing=preview;
   const token=++serial;
   function deliver(i){
     if(!current(token))return;
     // With a call waiting, the analyst gives up the turn.
     if(i>1||i&&queued){
       busy=false;previewing=false;part=0;
       const next=queued;queued=null;
       // A call that waited too long describes a moment that has passed.
       if(next&&performance.now()-next.at<(next.priority>1?4000:2200))say(next.headline,next.analysis,false,next.priority);
       return;
     }
     part=i;
     const text=i?analysis:headline;
     const next=()=>deliver(i+1);
     if(!text)return next();
     const local=()=>windows(text,i,token,next);
     if(engine.value==='windows')return local();
     const run=async()=>{
       if(!modelReady&&listing&&!lastError)await ready;
       if(!current(token))return;
       if(!modelReady||roles[i].disabled)return local();
       const task=new AbortController();active=task;
       const timer=setTimeout(()=>task.abort(),preview?8000:3400);
       let url,finished=false;
       const dispose=()=>{if(url){URL.revokeObjectURL(url);url=null}};
       task.signal.addEventListener('abort',dispose,{once:true});
       const complete=failed=>{
         if(finished||!current(token))return;
         finished=true;dispose();player=null;active=null;
         if(failed){
           notify(software()+'で再生できません。'+roleNames[i]+'はWindows音声で続けます。',true);
           local();
         }else next();
       };
       try{
         const blob=await synthesize(text,roles[i].value,task.signal);
         if(!current(token))return;
         if(!blob.size||task.signal.aborted)throw Error('empty');
         if(Recorder.active){
           const h=hosted=Recorder.play(await blob.arrayBuffer(),volume.valueAsNumber/100);
           h.done.then(ok=>{if(hosted===h)hosted=null;if(ok)complete(false)});
           return;
         }
         url=URL.createObjectURL(blob);
         const audio=player=new Audio(url);
         audio.volume=volume.valueAsNumber/100;
         audio.onended=()=>complete(false);
         audio.onerror=()=>complete(true);
         await audio.play();
       }catch{complete(true)}finally{clearTimeout(timer)}
     };
     void run();
   }
   deliver(0);
 }
 // A line of the studio talk: one of three voices (0 play-by-play, 1 analyst,
 // 2 caller), at a talking pace. Resolves when the line has been said, or at
 // once when it cannot be. hush(true) keeps the match commentary silent.
 let hushed=false;
 function hush(value){hushed=!!value;if(hushed)stop()}
 function sayAs(role,text){
   return new Promise(resolve=>{
     if(!text||!volume.valueAsNumber||voice.disabled||!voice.checked){resolve(false);return}
     stop();
     busy=true;
     const token=++serial;
     let settled=false;
     const guard=setInterval(()=>{if(token!==serial)finish(false)},120);
     function finish(ok){
       if(settled)return;
       settled=true;clearInterval(guard);
       if(token===serial){busy=false;part=0}
       resolve(ok);
     }
     const i=Math.min(role,1),next=()=>finish(true);
     const local=()=>windows(text,i,token,next);
     if(engine.value==='windows')return local();
     void(async()=>{
       if(!modelReady&&listing&&!lastError)await ready;
       if(token!==serial)return;
       const id=role===2&&engine.value==='voicevox'&&callerVoice.value?callerVoice.value:roles[i].value;
       if(!modelReady||role<2&&roles[i].disabled)return local();
       const task=new AbortController();active=task;
       const timer=setTimeout(()=>task.abort(),12000);
       try{
         const blob=await synthesize(text,id,task.signal,1.18);
         if(token!==serial)return;
         if(!blob.size)throw Error('empty');
         const gain=volume.valueAsNumber/100;
         if(Recorder.active){
           const h=hosted=Recorder.play(await blob.arrayBuffer(),gain);
           h.done.then(ok=>{if(hosted===h)hosted=null;finish(ok)});
           return;
         }
         const url=URL.createObjectURL(blob),audio=player=new Audio(url);
         audio.volume=gain;
         audio.onended=()=>{URL.revokeObjectURL(url);if(player===audio)player=null;finish(true)};
         audio.onerror=()=>{URL.revokeObjectURL(url);if(player===audio)player=null;finish(false)};
         await audio.play();
       }catch{if(token===serial)local()}finally{clearTimeout(timer);if(active===task)active=null}
     })();
   });
 }
 let ready;
 function reset(){
   stop();preferred=[];
   if(el('info').textContent.startsWith('日本語音声を再生できません'))el('info').textContent='';
 }
 function change(){
   reset();if(!english)localStorage.speechEngine=engine.value;ready=refresh();
 }
 function setLanguage(value){
   reset();english=value==='en';localStorage.setItem('cast-language',english?'en':'ja');applyEngine();ready=refresh();
 }
 engine.onchange=el('reloadSpeakers').onclick=change;
 for(const [i,select] of roles.entries())select.onchange=()=>{
   reset();
   if(!i)chooseAnalyst(analyst.value);
   for(const [j,role] of roles.entries())if(!role.disabled)localStorage.setItem(key(j),role.value);
   readyMessage();
 };
 el('testSpeech').onclick=()=>english?say('Round one. What’s the opening move?', 'Watch the distance between them.',true):say('実況です。開幕の選択は？','解説です。最初の一手に注目です。',true);
 window.speechSynthesis?.addEventListener?.('voiceschanged',windowsList);
 ready=refresh();
 void listCallerVoices();
 el('reloadSpeakers').addEventListener('click',()=>void listCallerVoices());
 return {say,sayAs,hush,stop,clearPending,reset,reply,ttsReply,setLanguage,updateRange,rangeError,rangeEnabled,sayRange,sayCaller,stopRange};
})();
