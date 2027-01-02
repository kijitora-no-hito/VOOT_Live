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
     gpuPick.value=g.next;gpuPending=g.next!==g.active&&!(g.active==='auto'&&g.next===gpu);gpuLine();
   });
   gpuPick.onchange=()=>host.postMessage({gpuChoice:gpuPick.value});
   el('recRepair').onclick=()=>{el('recRepairNote').textContent='';host.postMessage({repairRecording:true})};
   host.addEventListener('message',e=>{
     const r=e.data?.recordingRepaired;if(!r)return;
     el('recRepairNote').textContent=r.ok?'直しました：'+r.name:'直せませんでした：'+r.name+'（すでにシークできる形か、VOOT LIVE の録画ではありません）';
   });
   host.postMessage({gpuChoice:null});
 }else softPick.disabled=gpuPick.disabled=el('recRepair').disabled=true;
 gpuLine();
 let ctx=null,sink=null,recorder=null,capture=null,chunks=[],active=false,startedAt=0,timer=0,last=null;
 // A long recording is written to disk piece by piece through the app, so
 // that it never has to fit in memory. file: its name, sent: bytes written.
 let problem='',detail='',feed=null,drawn=0,pen=null,paint=null,size=[1920,1080],fps=60,retries=0,lastFrame=0,guard=0,reviving=false,sentAt=0,beat=0,kept=0,plainFeed=false,mixed=null,fellBack='';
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
 // How far the recording has come through the video file. Shown outside the
 // picture area, so it does not get into the recording.
 const progress=el('recProgress'),clock=v=>{v=Math.max(0,Math.floor(v));const h=Math.floor(v/3600),m=Math.floor(v%3600/60),s=v%60;return (h?h+':'+String(m).padStart(2,'0'):m)+':'+String(s).padStart(2,'0')};
 let from=null;
 function showProgress(){
   const total=video.duration,on=active&&typeof Playback==='object'&&Playback.file&&total>0&&isFinite(total);
   if(progress.hidden===on)progress.hidden=!on;
   if(!on){from=null;return}
   const at=Math.min(total,video.currentTime),part=at/total,now=performance.now();
   // The time left is judged from the pace so far, skipped parts included.
   // Only the time the video was moving counts: the booth scenes stand still.
   if(!from||at<from.at)from={at,last:now,gone:0};
   if(!video.paused)from.gone+=Math.min(2000,now-from.last);
   from.last=now;
   const gone=from.gone/1000,moved=at-from.at;
   const left=gone>=30&&moved>=20?(total-at)*gone/moved:NaN;
   const series=typeof Series==='object'&&el('seriesCast').checked?Series.score:null;
   const bar=progress.firstElementChild;
   bar.firstElementChild.style.width=(part*100).toFixed(1)+'%';bar.setAttribute('aria-valuenow',String(Math.round(part*100)));
   progress.lastElementChild.textContent='録画中　動画の '+Math.floor(part*100)+'%（'+clock(at)+' / '+clock(total)+'）'
     +(left>=0?'　最後まで 約'+(left<90?Math.max(1,Math.round(left/10)*10)+'秒':Math.round(left/60)+'分'):'')
     +(series?'　シリーズ '+series[0]+' - '+series[1]+'（'+el('seriesTarget').value+'本先取。決着すると、そこで録画が終わります）':'');
 }
 function label(){
   showProgress();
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
 // The frame is the whole page. The picture area is cut out here: the
 // browser's own cropping delivers nothing at some display scalings.
 let box=null,boxAt=0;
 function paintFrom(image,fw,fh,now){
   const [W,H]=size;
   if(!box||now-boxAt>100){box=screen.getBoundingClientRect();boxAt=now}
   const kx=fw/innerWidth,ky=fh/innerHeight;
   const sx=Math.max(0,box.left*kx),sy=Math.max(0,box.top*ky);
   const w=Math.min(fw-sx,box.width*kx),h=Math.min(fh-sy,box.height*ky);
   if(w<2||h<2)return;
   const k=Math.min(W/w,H/h),dw=Math.round(w*k),dh=Math.round(h*k);
   if(dw<W||dh<H)pen.fillRect(0,0,W,H);
   pen.drawImage(image,sx,sy,w,h,(W-dw)>>1,(H-dh)>>1,dw,dh);
   paint.requestFrame();drawn++;sentAt=now;
 }
 // plain: reads the capture through a video element on a timer, for PCs
 // where reading the frames directly stays silent.
 async function attach(plain=false){
   const stream=await navigator.mediaDevices.getDisplayMedia({video:size[0]>1280?{frameRate:{ideal:fps,max:fps},width:{ideal:3840},height:{ideal:2160}}:{frameRate:{ideal:fps,max:fps}},audio:false,preferCurrentTab:true,selfBrowserSurface:'include'});
   const track=stream.getVideoTracks()[0];
   let handle;
   try{
     if(plain){
       const view=document.createElement('video');
       view.muted=true;view.playsInline=true;view.style.cssText='position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
       document.body.append(view);view.srcObject=new MediaStream([track]);view.play().catch(()=>{});
       let seen=-1;
       const tick=setInterval(()=>{
         if(feed!==handle)return;
         if(view.paused)view.play().catch(()=>{});
         if(view.readyState<2||!view.videoWidth)return;
         const now=performance.now();
         if(view.currentTime!==seen){seen=view.currentTime;lastFrame=now}
         paintFrom(view,view.videoWidth,view.videoHeight,now);
       },Math.round(1000/fps));
       handle={cancel(){clearInterval(tick);view.srcObject=null;view.remove();return Promise.resolve()}};
     }else{
       const reader=new MediaStreamTrackProcessor({track,maxBufferSize:2}).readable.getReader();
       handle=reader;
       void (async()=>{
         try{
           for(;;){
             const {value:frame,done}=await reader.read();
             if(done)break;
             const now=performance.now();
             if(frame.displayWidth&&frame.displayHeight&&feed===reader){paintFrom(frame,frame.displayWidth,frame.displayHeight,now);lastFrame=now}
             frame.close();
           }
         }catch{}
       })();
     }
   }catch(error){stream.getTracks().forEach(t=>t.stop());throw error}
   release();
   capture=stream;feed=handle;lastFrame=performance.now();plainFeed=plain;
   track.addEventListener('ended',()=>{if(capture===stream)stop()},{once:true});
 }
 // The capture sometimes delivers no picture at all. The page repaints at
 // least every second while recording, so three silent seconds mean that.
 // The second try and later ones read the capture the plain way.
 async function revive(){
   const now=performance.now();
   if(!active||reviving||now-lastFrame<3000||retries>=6)return;
   reviving=true;retries++;
   try{await attach(retries>1||plainFeed)}catch{lastFrame=performance.now()+4000}
   reviving=false;
 }
 // Starts a recorder with the first format of the list. If it has produced
 // nothing after five seconds although frames were sent, that compressor
 // does not work on this PC: the next format takes over, into a new file.
 function roll(order,format){
   const type=order[0],[W,H]=format.size;
   const made=new MediaRecorder(mixed,{mimeType:type,videoBitsPerSecond:format.bits,audioBitsPerSecond:192_000});
   recorder=made;
   const d=new Date(),pad=n=>String(n).padStart(2,'0');
   file='VOOT_LIVE_'+d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'_'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds())+(type.startsWith('video/mp4')?'.mp4':'.webm');
   const name=file;
   sent=0;direct=!!window.chrome?.webview;held=false;writing=Promise.resolve();
   finished=new Promise(resolve=>{made.addEventListener('stop',()=>writing.then(resolve),{once:true})});
   made.ondataavailable=e=>{
     if(!e.data.size||recorder!==made)return;
     got+=e.data.size;
     if(!direct){chunks.push(e.data);return}
     const piece=e.data;
     writing=writing.then(async()=>{
       if(!direct){chunks.push(piece);return}
       try{
         const reply=await fetch('/rec?name='+name,{method:'POST',body:piece});
         if(!reply.ok)throw Error();
         sent+=piece.size;
       }catch{
         // Nothing written yet: keep the recording in memory as before.
         if(sent)say('録画をディスクに書き込めません。空き容量を確認してください。');
         else{direct=false;chunks.push(piece)}
       }
     });
   };
   made.onstop=()=>{if(recorder===made)void writing.then(save)};
   const failed=why=>{
     if(recorder!==made||!active)return;
     const rest=order.slice(1).filter(t=>codecName(t)!==codecName(type));
     if(got||!rest.length){problem=why;stop();return}
     fellBack=codecName(type);
     try{made.stop()}catch{}
     roll(rest,format);
     say('録画中です（'+detail+'）。'+fellBack+' では録画のデータが作られなかったので、形式を切り替えました。');
   };
   made.onerror=()=>failed('録画の圧縮でエラーが起きました。');
   clearTimeout(watch);
   watch=setTimeout(()=>{if(active&&recorder===made&&!got){if(held)return;failed('録画のデータが作られませんでした。')}},6000);
   made.start(1000);
   detail=codecName(made.mimeType||type)+'、'+W+'×'+H+'、毎秒'+format.fps+'コマ'+(soft.active?'、CPUで圧縮':gpu?'、GPU：'+gpu:'');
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
     drawn=0;retries=0;kept=0;pen.fillRect(0,0,W,H);paint.requestFrame();
     await attach();
     graph();
     if(ctx.state!=='running')await ctx.resume();
     mixed=new MediaStream([paint,...sink.stream.getAudioTracks()]);
     // The formats to fall back to when the first one produces nothing.
     const order=[type,...vp8,...vp9].filter((t,i,a)=>a.indexOf(t)===i&&MediaRecorder.isTypeSupported(t));
     chunks=[];got=0;problem='';fellBack='';
     roll(order,format);
     active=true;startedAt=performance.now();session++;
     button.setAttribute('aria-pressed','true');document.body.classList.add('recording');
     label();timer=setInterval(label,500);
     clearInterval(guard);guard=setInterval(revive,250);
     // The compressor gives nothing out until it has taken in a number of
     // frames, so a still page would look like a broken recorder. The last
     // picture is sent again at the frame rate while nothing moves. An untouched
     // canvas sends no frame, so one pixel is copied onto itself first.
     clearInterval(beat);
     const gap=1000/fps;
     beat=setInterval(()=>{const now=performance.now();if(active&&now-sentAt>=gap*1.5){pen.drawImage(pen.canvas,0,0,1,1,0,0,1,1);paint.requestFrame();sentAt=now;kept++}},gap);
     say('録画中です（'+detail+'）。映像の枠内に見えているものが、そのまま動画になります。');
     window.dispatchEvent(new Event('voot-record-start'));
     return true;
   }catch(error){
     release();
     say(error.name==='NotAllowedError'?'録画を開始できませんでした（画面の取り込みが許可されていません）。':'録画を開始できませんでした。詳細設定の「録画の形式」を変えて試してください。');
     return false;
   }
 }
 function stop(){
   if(!active)return;
   active=false;clearInterval(timer);clearTimeout(watch);clearInterval(guard);clearInterval(beat);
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
   if(problem||!got){say((problem||'録画のデータが作られませんでした。')+advice+'（取り込んだ絵：'+drawn+'コマ、取り込みのやり直し：'+retries+'回'+(plainFeed?'、別方式':'')+'）');if(!got)return}
   if(direct&&sent){
     last={name,size:sent};
     if(!problem)say('録画を保存しました：'+name+'（ダウンロードフォルダー、'+detail+'）');
     // The file was written piece by piece. The app now gives it one index,
     // so that players can seek in it.
     if(host&&name.endsWith('.mp4')){
       const note=problem?'':'録画を保存しました：'+name+'（ダウンロードフォルダー、'+detail+'）';
       if(note)say(note+'　仕上げ中です…');
       const heard=e=>{
         const r=e.data?.recordingFinished;if(!r||r.name!==name)return;
         host.removeEventListener('message',heard);
         last={name,size:sent,seekable:!!r.ok};
         if(note&&!active)say(note+(r.ok?'':'　シークできる形への仕上げはできませんでした。再生と YouTube へのアップロードはできます。'));
       };
       host.addEventListener('message',heard);
       host.postMessage({finishRecording:name});
     }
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
 return {start,stop,pause,resume,play,get active(){return active},get session(){return session},get drawn(){return drawn},get gpu(){return gpu},get retries(){return retries},get kept(){return kept},get plain(){return plainFeed},get detail(){return detail},get held(){return held},get last(){return last},get finished(){return finished}};
})();
