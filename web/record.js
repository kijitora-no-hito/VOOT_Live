'use strict';
// Records the picture area exactly as shown (video plus every overlay) with
// the video's sound and the narration, into one file. Nothing leaves this PC.
const Recorder=(()=>{
 const el=id=>document.getElementById(id);
 const button=el('recordVideo'),video=el('localPreview'),screen=el('screen');
 const mp4=['video/mp4;codecs="avc1.640033,mp4a.40.2"','video/mp4;codecs="avc1.64002A,mp4a.40.2"','video/mp4;codecs="avc1.42E01F,mp4a.40.2"','video/mp4'],vp9=['video/webm;codecs="vp9,opus"'],vp8=['video/webm;codecs="vp8,opus"','video/webm'];
 // auto: as before. light: half the frames and bits, for weaker PCs.
 // vp9, vp8: WebM, for PCs whose H.264 recording comes out broken.
 const formats={auto:{types:[...mp4,...vp9,...vp8],fps:60,bits:16_000_000,size:[1920,1080]},light:{types:[...mp4,...vp8],fps:30,bits:6_000_000,size:[1280,720]},vp9:{types:[...vp9,...vp8,...mp4],fps:60,bits:12_000_000,size:[1920,1080]},vp8:{types:[...vp8,...mp4],fps:30,bits:6_000_000,size:[1280,720]}};
 const formatPick=el('recFormat'),softPick=el('recSoft'),softNote=el('recSoftNote'),host=window.chrome?.webview;
 let soft={active:false,next:false},watch=0,got=0,gpuPending=false;
 // The adapter this page is drawn with, as the browser reports it. The
 // recording is compressed by the same adapter unless the CPU does it.
 const gpuPick=el('recGpu'),gpuNote=el('recGpuNote');
 const gpu=(()=>{
   try{
     const gl=document.createElement('canvas').getContext('webgl');
     const info=gl?.getExtension('WEBGL_debug_renderer_info');
     const raw=info?String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)):'';
     gl?.getExtension('WEBGL_lose_context')?.loseContext();
     const inner=/^ANGLE \((.*)\)$/.exec(raw)?.[1]??raw;
     const parts=inner.split(',').map(p=>p.trim());
     return (parts[1]||parts[0]||'').replace(/\s+Direct3D.*$/,'').replace(/\s+\(0x[0-9A-Fa-f]+\)/,'').trim();
   }catch{return ''}
 })();
 function gpuLine(){gpuNote.textContent=(gpu?'いま使っているGPU：'+gpu+'。':'')+(gpuPending?'VOOT LIVE を起動し直すと切り替わります。':'')}
 try{formatPick.value=localStorage.getItem('rec-format')||'auto'}catch{}
 if(!formats[formatPick.value])formatPick.value='auto';
 formatPick.onchange=()=>{try{localStorage.setItem('rec-format',formatPick.value)}catch{}};
 const codecName=type=>type.includes('avc1')||type.startsWith('video/mp4')?'mp4（H.264）':type.includes('vp9')?'WebM（VP9）':'WebM（VP8）';
 if(host){
   host.addEventListener('message',e=>{
     const s=e.data?.softEncode;if(!s)return;
     soft=s;softPick.checked=s.next;
     softNote.textContent=s.next!==s.active?'VOOT LIVE を起動し直すと切り替わります。':s.active?'CPUで圧縮しています。':'';
   });
   softPick.onchange=()=>host.postMessage({softEncode:softPick.checked});
   host.postMessage({softEncode:null});
   host.addEventListener('message',e=>{
     const g=e.data?.gpuChoice;if(!g)return;
     for(const o of [...gpuPick.options].slice(1))o.remove();
     for(const name of g.list||[])gpuPick.add(new Option(name,name));
     gpuPick.value=g.next;gpuPending=g.next!==g.active;gpuLine();
   });
   gpuPick.onchange=()=>host.postMessage({gpuChoice:gpuPick.value});
   host.postMessage({gpuChoice:null});
 }else softPick.disabled=gpuPick.disabled=true;
 gpuLine();
 let ctx=null,sink=null,recorder=null,capture=null,chunks=[],active=false,startedAt=0,timer=0,last=null;
 // A long recording is written to disk piece by piece through the app, so
 // that it never has to fit in memory. file: its name, sent: bytes written.
 let problem='',detail='',feed=null,drawn=0,pen=null,paint=null,size=[1920,1080],fps=60,retries=0,lastFrame=0,guard=0,reviving=false;
 let session=0,file='',sent=0,writing=Promise.resolve(),direct=false,held=false,finished=null;
 const supported=!!navigator.mediaDevices?.getDisplayMedia&&typeof window.MediaRecorder==='function'&&typeof window.MediaStreamTrackProcessor==='function';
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
 function release(){
   capture?.getTracks().forEach(t=>t.stop());capture=null;
   if(feed){feed.cancel().catch(()=>{});feed=null}
 }
 // Takes this page as moving pictures and keeps painting its picture area onto the
 // canvas. Called again when the capture has gone silent: the recorder only
 // knows the canvas, so the file continues.
 // A large capture size makes the browser draw the page finer while it is
 // captured, so a small window still gives a sharp 1080p picture. The light
 // formats leave the page as it is, which costs less.
 async function attach(){
   const stream=await navigator.mediaDevices.getDisplayMedia({video:size[0]>1280?{frameRate:{ideal:fps,max:fps},width:{ideal:3840},height:{ideal:2160}}:{frameRate:{ideal:fps,max:fps}},audio:false,preferCurrentTab:true,selfBrowserSurface:'include'});
   const track=stream.getVideoTracks()[0];
   let reader;
   try{reader=new MediaStreamTrackProcessor({track,maxBufferSize:2}).readable.getReader()}
   catch(error){stream.getTracks().forEach(t=>t.stop());throw error}
   release();
   capture=stream;feed=reader;lastFrame=performance.now();
   track.addEventListener('ended',()=>{if(capture===stream)stop()},{once:true});
   void (async()=>{
     const [W,H]=size;
     let box=null,boxAt=0;
     try{
       for(;;){
         const {value:frame,done}=await reader.read();
         if(done)break;
         const fw=frame.displayWidth,fh=frame.displayHeight,now=performance.now();
         if(fw&&fh&&feed===reader){
           // The frame is the whole page. The picture area is cut out here:
           // the browser's own cropping delivers nothing at some display
           // scalings.
           if(!box||now-boxAt>100){box=screen.getBoundingClientRect();boxAt=now}
           const kx=fw/innerWidth,ky=fh/innerHeight;
           const sx=Math.max(0,box.left*kx),sy=Math.max(0,box.top*ky);
           const w=Math.min(fw-sx,box.width*kx),h=Math.min(fh-sy,box.height*ky);
           if(w>=2&&h>=2){
             const k=Math.min(W/w,H/h),dw=Math.round(w*k),dh=Math.round(h*k);
             if(dw<W||dh<H)pen.fillRect(0,0,W,H);
             pen.drawImage(frame,sx,sy,w,h,(W-dw)>>1,(H-dh)>>1,dw,dh);
             paint.requestFrame();drawn++;
           }
           lastFrame=now;
         }
         frame.close();
       }
     }catch{}
   })();
 }
 // The capture sometimes delivers no picture at all. The page repaints at
 // least every second while recording, so three silent seconds mean that.
 async function revive(){
   if(!active||reviving||performance.now()-lastFrame<3000)return;
   reviving=true;retries++;
   try{await attach()}catch{lastFrame=performance.now()+4000}
   reviving=false;
 }
 async function start(){
   if(active||!supported)return false;
   try{
     const format=formats[formatPick.value]||formats.auto;
     const type=format.types.find(t=>MediaRecorder.isTypeSupported(t));
     if(!type)throw Error('no format');
     // The captured picture changes size when the page layout changes, and
     // right after the start. A recording whose picture size changes on the
     // way comes out broken, so every frame is redrawn onto a canvas of one
     // fixed size and the canvas is what gets recorded.
     const [W,H]=size=format.size;fps=format.fps;
     const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
     pen=canvas.getContext('2d',{alpha:false});
     paint=canvas.captureStream(0).getVideoTracks()[0];
     drawn=0;retries=0;pen.fillRect(0,0,W,H);paint.requestFrame();
     await attach();
     graph();
     if(ctx.state!=='running')await ctx.resume();
     const mixed=new MediaStream([paint,...sink.stream.getAudioTracks()]);
     recorder=new MediaRecorder(mixed,{mimeType:type,videoBitsPerSecond:format.bits,audioBitsPerSecond:192_000});
     chunks=[];
     const d=new Date(),pad=n=>String(n).padStart(2,'0');
     file='VOOT_LIVE_'+d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'_'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds())+(type.startsWith('video/mp4')?'.mp4':'.webm');
     sent=0;direct=!!window.chrome?.webview;held=false;writing=Promise.resolve();
     finished=new Promise(resolve=>{recorder.addEventListener('stop',()=>writing.then(resolve),{once:true})});
     recorder.ondataavailable=e=>{
       if(!e.data.size)return;
       got+=e.data.size;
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
     recorder.onerror=()=>{problem='録画の圧縮でエラーが起きました。';stop()};
     // A recorder that accepts the format but produces nothing: say so early
     // instead of leaving an empty file after a long recording.
     got=0;problem='';clearTimeout(watch);
     watch=setTimeout(()=>{if(active&&!got&&!held){problem='録画のデータが作られませんでした。';stop()}},8000);
     recorder.start(1000);
     active=true;startedAt=performance.now();session++;
     button.setAttribute('aria-pressed','true');document.body.classList.add('recording');
     label();timer=setInterval(label,500);
     clearInterval(guard);guard=setInterval(revive,1000);
     detail=codecName(recorder.mimeType||type)+'、'+W+'×'+H+'、毎秒'+format.fps+'コマ'+(soft.active?'、CPUで圧縮':gpu?'、GPU：'+gpu:'');
     say('録画中です（'+detail+'）。映像の枠内に見えているものが、そのまま動画になります。');
     return true;
   }catch(error){
     release();
     say(error.name==='NotAllowedError'?'録画を開始できませんでした（画面の取り込みが許可されていません）。':'録画を開始できませんでした。詳細設定の「録画の形式」を変えて試してください。');
     return false;
   }
 }
 function stop(){
   if(!active)return;
   active=false;clearInterval(timer);clearTimeout(watch);clearInterval(guard);
   button.setAttribute('aria-pressed','false');document.body.classList.remove('recording');label();
   try{recorder.stop()}catch{}
   release();
 }
 // The pause leaves no gap in the file: the picture continues from the resume.
 function pause(){if(active&&!held&&recorder.state==='recording'){recorder.pause();held=true}}
 function resume(){if(active&&held&&recorder.state==='paused'){recorder.resume();held=false}}
 const advice='詳細設定の「録画の形式」を変えるか、「録画をCPUで圧縮」をオンにして起動し直してください。';
 function save(){
   const type=recorder.mimeType||'video/mp4',name=file;
   if(problem||!got){say((problem||'録画のデータが作られませんでした。')+advice);if(!got)return}
   if(direct&&sent){
     last={name,size:sent};
     if(!problem)say('録画を保存しました：'+name+'（ダウンロードフォルダー、'+detail+'）');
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
 return {start,stop,pause,resume,play,get active(){return active},get session(){return session},get drawn(){return drawn},get gpu(){return gpu},get retries(){return retries},get held(){return held},get last(){return last},get finished(){return finished}};
})();
