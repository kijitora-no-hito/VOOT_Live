'use strict';
// A step-by-step tutorial for making a video from a file. It is a small
// panel beside the real controls: each step points at the control to use,
// notices when the step is done, and the user can go back and forth freely.
const Tutorial=(()=>{
 const el=id=>document.getElementById(id);
 const video=el('localPreview'),opener=el('tutorialOpen');
 const panel=document.createElement('aside');
 panel.id='tutorial';panel.hidden=true;panel.setAttribute('aria-label','チュートリアル');
 panel.innerHTML='<header><small id="tutCount"></small><button type="button" id="tutClose" title="チュートリアルを閉じる" aria-label="チュートリアルを閉じる">×</button></header><h2 id="tutTitle" tabindex="-1"></h2><div id="tutBody"></div><p id="tutDone" role="status"></p><div id="tutActs"></div><footer><button type="button" id="tutBack">戻る</button><button type="button" id="tutNext">次へ</button></footer>';
 document.body.append(panel);
 const count=el('tutCount'),title=el('tutTitle'),body=el('tutBody'),doneNote=el('tutDone'),acts=el('tutActs'),back=el('tutBack'),next=el('tutNext');
 const filled=id=>!!el(id).value.trim();
 // Recording from the tutorial: the series starts over and the video plays.
 async function film(fromStart){
   if(Recorder.active||!Playback.file)return;
   if(fromStart){video.pause();Playback.seek(0);if(el('seriesCast').checked)el('seriesReset').click()}
   await Recorder.start();
 }
 const all={
   file:{title:'動画ファイルを開く',tab:null,targets:['fileSource'],
     text:'<p>対戦を録画した動画ファイル（mp4 など）を開きます。上の「動画ファイル」を押して選ぶか、ウィンドウにファイルをドラッグ＆ドロップします。</p><p>YouTube に上げた自分の動画は、YouTube Studio の「コンテンツ」からダウンロードすると mp4 になります。</p>',
     done:()=>Playback.file,doneText:'動画を開きました。設定のあいだ、再生は止めてあります。',auto:true,
     acts:[['動画ファイルを選ぶ',()=>{if(!Playback.file)el('fileSource').click()}]],
     onDone:()=>video.pause()},
   crop:{title:'対戦画面の範囲を確かめる',tab:'screenTab',targets:['singleView','splitViews'],
     text:'<p>動画の画面いっぱいが対戦画面なら、何もせず「次へ」で進みます。</p><p>配信の飾り枠やコメント欄が入っている動画は、「1画面を囲む」を押してから、映像の上で対戦画面の端から端までをドラッグで囲みます。</p>'},
   names:{title:'選手の名前を入れる',tab:'matchTab',targets:['meName','foeName'],
     text:'<p>実況で呼ぶ名前です。左が画面上段（1P・赤）、右が下段（2P・青）の選手です。空のままなら機体名で呼びます。</p><p>読み方が表示と違うときは、下の「読み」にひらがなで入れます。機体とステージは再生中に自動で判別します。</p>',
     done:()=>filled('meName')&&filled('foeName'),doneText:'二人の名前が入っています。'},
   voice:{title:'言語と声を選ぶ',tab:'detailTab',targets:['language','voiceEngine','castStyle','callerCast'],
     text:'<p>実況の言語は下の「日本語 / English」で切り替えます。</p><p>「読み上げソフト」は Windows 音声のほか、VOICEVOX（先に起動しておきます）を選べます。「実況スタイル」をスポーツ実況にすると熱い口調に、「コーラー」をオンにするとダメージと決着を大きく告げます。</p>'},
   series:{title:'シリーズ番組をオンにする',tab:'detailTab',targets:['seriesCast','seriesTarget','seriesRounds','seriesEvery'],
     text:'<p>「シリーズ番組」をオンにして、何本先取か、1試合が何ラウンド先取か、放送席を入れる間隔を選びます。</p><p>オープニング、数試合ごとの放送席、決着後のまとめが自動で入り、試合の合間は飛ばします。</p>',
     done:()=>el('seriesCast').checked,doneText:'シリーズ番組はオンです。',
     acts:[['シリーズ番組をオンにする',()=>{if(!el('seriesCast').checked)el('seriesCast').click()}]]},
   cast:{title:'放送席の三人を決める（任意）',tab:'detailTab',targets:['castDrops'],
     text:'<p>放送席に出す立ち絵と名前です。画像ファイルを枠にドラッグ＆ドロップするか、枠を押して選びます。設定しなくても、丸いアイコンで進行します。</p><p>三人の声は、上の「実況の声」「解説の声」「コーラーの声」です。</p>'},
   record:{title:'録画を始める',tab:null,targets:['recordVideo'],
     text:'<p>下のボタンを押すと、録画・番組（オープニング）・再生がまとめて始まります。途中から始めたいときは、先に映像の下のバーで位置を合わせて「今の位置から録画」を押します。画面の「● 番組を開始（録画）」ボタンでも同じです。</p><p>映像の枠の中に見えているものが、動画の音と読み上げつきで、そのまま動画になります。</p><p>録画中はこの案内を隠します。止めるときは「■ 録画停止」を押します。シリーズ番組は、決着後のまとめが終わると自動で止まります。</p><p>録画中は VOOT LIVE を前面に置いたままにしてください。</p>',
     done:()=>Recorder.active,
     acts:[['● 録画して先頭から再生',()=>film(true)],['今の位置から録画',()=>film(false)]]},
   finish:{title:'できあがり',tab:null,targets:[],
     text:()=>'<p>'+(Recorder.last?'録画を保存しました：<b>'+Recorder.last.name.replace(/[&<>]/g,'')+'</b>':'録画した動画は「VOOT_LIVE_日時.mp4」という名前で保存されます。')+'</p><p>保存先はダウンロードフォルダーです。</p>'+(flow==='series'?'<p>動画サイト用のサムネイルは、詳細設定の「サムネイルを作成」で作れます。試合ごとの集計は「シリーズの記録を保存」で保存できます。</p>':'')+'<p>操作が分からなくなったら、上の「チュートリアル」からいつでもやり直せます。</p>',
     acts:()=>flow==='series'?[['サムネイルを作成',()=>el('seriesThumb').click()]]:[]},
 };
 const flows={clip:['file','crop','names','voice','record','finish'],series:['file','crop','names','voice','series','cast','record','finish']};
 let flow='',at=0,timer=0,hot=[],wasDone=false,filming=false;
 const current=()=>flow?all[flows[flow][at]]:null;
 const mark=id=>{const e=el(id);return e?.type==='checkbox'?e.closest('label')||e:e};
 function unmark(){for(const e of hot)e.classList.remove('tutHot');hot=[]}
 function point(step){
   unmark();
   if(step.tab&&el(step.tab).getAttribute('aria-selected')!=='true')el(step.tab).click();
   hot=step.targets.map(mark).filter(Boolean);
   if(hot[0]&&!hot[0].offsetParent&&el('expandVideo').getAttribute('aria-pressed')==='true')el('expandVideo').click();
   for(const e of hot)e.classList.add('tutHot');
   hot[0]?.scrollIntoView({block:'center',behavior:'smooth'});
   // The panel keeps out of the way of what it points at.
   const box=hot[0]?.getBoundingClientRect();
   panel.classList.toggle('left',!!box&&box.left+box.width/2>innerWidth/2);
 }
 function button(label,run,main){
   const b=document.createElement('button');b.type='button';b.textContent=label;if(main)b.className='main';
   b.onclick=()=>void run();return b;
 }
 function show(){
   acts.replaceChildren();doneNote.textContent='';
   back.hidden=next.hidden=!flow;
   if(!flow){
     unmark();panel.classList.remove('left');
     count.textContent='チュートリアル';title.textContent='何を作りますか？';
     body.innerHTML='<p>動画ファイルから、実況つきの動画を作るまでを順番に案内します。途中で閉じても設定は残ります。</p>';
     acts.append(button('対戦の動画に実況をつけて録画する',()=>begin('clip'),true),button('○本先取のシリーズを、放送席つきの番組にする',()=>begin('series'),true));
     if(!el('obsSetup').hidden)acts.append(button('配信や YouTube をその場で実況する（ガイドを開く）',()=>{close();el('obsSetup').click()}));
     return;
   }
   const step=current(),last=at===flows[flow].length-1;
   count.textContent='チュートリアル　'+(at+1)+' / '+flows[flow].length;
   title.textContent=step.title;
   body.innerHTML=typeof step.text==='function'?step.text():step.text;
   const list=typeof step.acts==='function'?step.acts():step.acts||[];
   acts.append(...list.map(([label,run],i)=>button(label,run,i===0)));
   back.textContent=at?'戻る':'最初に戻る';next.textContent=last?'閉じる':'次へ';
   point(step);wasDone=!!step.done?.();check();
 }
 function check(){
   const step=current();
   // Nothing of the tutorial may get into the picture being recorded.
   if(Recorder.active!==filming){
     filming=Recorder.active;
     if(filming){
       panel.classList.add('filming');unmark();
     }else{
       panel.classList.remove('filming');
       if(step===all.record){at=flows[flow].length-1;show();return}
       if(step)point(step);
     }
   }
   if(!step||filming)return;
   const done=!!step.done?.();
   doneNote.textContent=done&&step.doneText?'✓ '+step.doneText:'';
   if(done&&!wasDone){
     step.onDone?.();
     if(step.auto&&at<flows[flow].length-1){at++;show();return}
   }
   wasDone=done;
 }
 function begin(name){flow=name;at=0;show();title.focus()}
 function open(){
   for(const d of document.querySelectorAll('dialog[open]'))d.close();
   flow='';at=0;filming=Recorder.active;panel.classList.toggle('filming',filming);
   panel.hidden=false;show();
   clearInterval(timer);timer=setInterval(check,400);
 }
 function close(){panel.hidden=true;unmark();clearInterval(timer);timer=0}
 back.onclick=()=>{if(at)at--;else flow='';show()};
 next.onclick=()=>{if(at<flows[flow].length-1){at++;show()}else close()};
 el('tutClose').onclick=close;
 opener.onclick=()=>{if(panel.hidden)open();else close()};
 return {open,close,get shown(){return !panel.hidden}};
})();
