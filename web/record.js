'use strict';
// Records the picture area exactly as shown (video plus every overlay) with
// the video's sound and the narration, into one file. Nothing leaves this PC.
const Recorder=(()=>{
 const el=id=>document.getElementById(id);
 const button=el('recordVideo'),video=el('localPreview'),screen=el('screen');
 const types=['video/mp4;codecs="avc1.640033,mp4a.40.2"','video/mp4;codecs="avc1.42E01F,mp4a.40.2"','video/mp4','video/webm;codecs="vp9,opus"','video/webm'];
 let ctx=null,sink=null,recorder=null,capture=null,chunks=[],active=false,startedAt=0,timer=0,last=null;
 // A long recording is written to disk piece by piece through the app, so
 // that it never has to fit in memory. file: its name, sent: bytes written.
 let session=0,file='',sent=0,writing=Promise.resolve(),direct=false,held=false,finished=null;
 const supported=!!navigator.mediaDevices?.getDisplayMedia&&typeof window.MediaRecorder==='function'&&typeof window.CropTarget==='function';
 // The element source is permanent, so the video keeps playing through this
 // graph after the first recording as well.
 function graph(){
   if(ctx)return;
   ctx=new AudioContext();
   sink=ctx.createMediaStreamDestination();
   const source=ctx.createMediaElementSource(video);
   source.connect(ctx.destination);source.connect(sink);
 }
 // Narration decoded from WAV bytes. Heard live and written to the file.
 function play(bytes,volume=1){
   let source=null,stopped=false,finish;
   const done=new Promise(resolve=>{finish=resolve});
   const handle={done,stop(){stopped=true;try{source?.stop()}catch{}finish(false)}};
   if(!ctx){finish(false);return handle}
   ctx.decodeAudioData(bytes).then(buffer=>{
     if(stopped)return;
     const gain=ctx.createGain();gain.gain.value=volume;
     source=ctx.createBufferSource();source.buffer=buffer;
     source.connect(gain);gain.connect(ctx.destination);gain.connect(sink);
     source.onended=()=>finish(!stopped);
     source.start();
   },()=>finish(false));
   return handle;
 }
 function label(){
   if(!active){button.textContent='● 録画';return}
   const s=Math.floor((performance.now()-startedAt)/1000);
   button.textContent='■ 録画停止 '+Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
 }
 function say(message){
   const note=el('playbackNote');
   note.textContent=message;note.hidden=!message;
 }
 async function start(){
   if(active||!supported)return false;
   let stream;
   try{
     stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:60,max:60}},audio:false,preferCurrentTab:true,selfBrowserSurface:'include'});
     const track=stream.getVideoTracks()[0];
     await track.cropTo(await CropTarget.fromElement(screen));
     graph();
     if(ctx.state!=='running')await ctx.resume();
     const type=types.find(t=>MediaRecorder.isTypeSupported(t));
     const mixed=new MediaStream([track,...sink.stream.getAudioTracks()]);
     recorder=new MediaRecorder(mixed,{mimeType:type,videoBitsPerSecond:16_000_000,audioBitsPerSecond:192_000});
     chunks=[];capture=stream;
     const d=new Date(),pad=n=>String(n).padStart(2,'0');
     file='VOOT_LIVE_'+d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'_'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds())+(type.startsWith('video/mp4')?'.mp4':'.webm');
     sent=0;direct=!!window.chrome?.webview;held=false;writing=Promise.resolve();
     finished=new Promise(resolve=>{recorder.addEventListener('stop',()=>writing.then(resolve),{once:true})});
     recorder.ondataavailable=e=>{
       if(!e.data.size)return;
       if(!direct){chunks.push(e.data);return}
       const piece=e.data;
       writing=writing.then(async()=>{
         if(!direct){chunks.push(piece);return}
         try{
           const reply=await fetch('/rec?name='+file,{method:'POST',body:piece});
           if(!reply.ok)throw Error();
           sent+=piece.size;
         }catch{
           // Nothing written yet: keep the recording in memory as before.
           if(sent)say('録画をディスクに書き込めません。空き容量を確認してください。');
           else{direct=false;chunks.push(piece)}
         }
       });
     };
     recorder.onstop=()=>void writing.then(save);
     track.addEventListener('ended',()=>stop(),{once:true});
     recorder.start(1000);
     active=true;startedAt=performance.now();session++;
     button.setAttribute('aria-pressed','true');document.body.classList.add('recording');
     label();timer=setInterval(label,500);
     say('録画中です。映像の枠内に見えているものが、そのまま動画になります。');
     return true;
   }catch(error){
     stream?.getTracks().forEach(t=>t.stop());
     say(error.name==='NotAllowedError'?'録画を開始できませんでした（画面の取り込みが許可されていません）。':'録画を開始できませんでした。');
     return false;
   }
 }
 function stop(){
   if(!active)return;
   active=false;clearInterval(timer);
   button.setAttribute('aria-pressed','false');document.body.classList.remove('recording');label();
   try{recorder.stop()}catch{}
   capture?.getTracks().forEach(t=>t.stop());capture=null;
 }
 // The pause leaves no gap in the file: the picture continues from the resume.
 function pause(){if(active&&!held&&recorder.state==='recording'){recorder.pause();held=true}}
 function resume(){if(active&&held&&recorder.state==='paused'){recorder.resume();held=false}}
 function save(){
   const type=recorder.mimeType||'video/mp4',name=file;
   if(direct&&sent){
     last={name,size:sent};
     say('録画を保存しました：'+name+'（ダウンロードフォルダー）');
     return;
   }
   const blob=new Blob(chunks,{type});chunks=[];
   last={blob,name,size:blob.size};
   const link=document.createElement('a');
   link.href=URL.createObjectURL(blob);link.download=name;
   document.body.append(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(link.href),60_000);
   say('録画を保存しました：'+name+'（ダウンロードフォルダー）');
 }
 button.disabled=!supported;
 if(!supported)button.title='この環境では録画を使えません。';
 button.onclick=()=>{if(active)stop();else void start()};
 window.addEventListener('pagehide',stop);
 return {start,stop,pause,resume,play,get active(){return active},get session(){return session},get held(){return held},get last(){return last},get finished(){return finished}};
})();
