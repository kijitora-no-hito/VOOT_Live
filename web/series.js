'use strict';
// A series of matches (first to N wins) as one programme: the score of the
// series, statistics of every round, and a studio scene between matches where
// three voices look back at the series over replays. With a video file the
// talk between the matches can be skipped, also in a recording.
const Series=(()=>{
 const el=id=>document.getElementById(id);
 const on=el('seriesCast'),target=el('seriesTarget'),perMatch=el('seriesRounds'),every=el('seriesEvery'),cut=el('seriesCut'),ai=el('seriesAi'),status=el('seriesState');
 const video=el('localPreview'),screen=el('screen'),studio=el('studio'),clip=el('studioClip'),board=el('studioBoard'),caption=el('studioLine'),curtain=el('seriesCurtain');
 const host=window.chrome?.webview;
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const saved=[[on,'series-on'],[target,'series-target'],[perMatch,'series-rounds'],[every,'series-every'],[cut,'series-cut'],[ai,'series-ai']];
 for(const [input,name] of saved){
   const value=localStorage.getItem(name);
   if(value!=null){
     if(input.type==='checkbox')input.checked=value==='true';
     else if(input.tagName!=='SELECT'||[...input.options].some(o=>o.value===value))input.value=value;
   }
   input.addEventListener('change',()=>localStorage.setItem(name,input.type==='checkbox'?String(input.checked):input.value));
 }
 // edge: a health difference below this is "even". lead: seconds of footage
 // shown before a hit in a studio replay. scanRate: speed of the search for
 // the next match.
 const edge=3,lead=2.6,tail=1.3,slow=.6,scanRate=4;
 let source=null,matches=[],score=[0,0],match=null,round=null,key='',lastStart=-Infinity,due=null,busy=false,over=false,talked=0;
 let names=['',''],english=false,run=0,expectPlay=false,opened=false,filmed=0,lastSeek=-Infinity,beganAt=-Infinity,wantOpen=false;
 const goal=()=>Math.max(1,Math.min(99,Math.round(Number(target.value))||11));
 const roundsToWin=()=>Math.max(1,Math.min(5,Number(perMatch.value)||2));
 const L=(ja,en)=>english?en:ja;

 function reset(){
   matches=[];score=[0,0];match=round=null;key='';lastStart=-Infinity;due=null;over=false;talked=0;opened=false;
   show();
 }
 // The running score in a corner of the picture, while matches are shown.
 const badge=el('seriesBadge'),badgeOn=el('seriesBadgeOn'),badgePos=el('seriesBadgePos');
 try{badgePos.value=localStorage.getItem('series-badge')||'tr';badgeOn.checked=localStorage.getItem('series-badge-on')!=='false'}catch{}
 if(badgePos.selectedIndex<0)badgePos.value='tr';
 badgePos.addEventListener('change',()=>{try{localStorage.setItem('series-badge',badgePos.value)}catch{}show()});
 badgeOn.addEventListener('change',()=>{try{localStorage.setItem('series-badge-on',String(badgeOn.checked))}catch{}show()});
 on.addEventListener('change',()=>show());
 let badgeKey='';
 function showBadge(){
   const visible=on.checked&&badgeOn.checked&&!!source;
   const key=visible?[badgePos.value,names[0],names[1],score[0],score[1],goal(),english,over].join('\u0001'):'';
   if(key===badgeKey)return;
   badgeKey=key;badge.hidden=!visible;
   if(!visible)return;
   badge.className=badgePos.value;
   badge.querySelector('small').textContent=L(goal()+'本先取','FIRST TO '+goal())+(over?L('　決着','  FINAL'):'');
   badge.querySelector('.me').textContent=names[0]||'1P';
   badge.querySelector('.foe').textContent=names[1]||'2P';
   badge.querySelector('i').textContent=score[0]+' - '+score[1];
 }
 function show(){
   showBadge();
   const text=matches.length||match?L('シリーズ ','Series ')+score[0]+' - '+score[1]+L('（'+goal()+'本先取）',' (first to '+goal()+')')+(over?L('　終了',' final'):''):'';
   if(status.textContent!==text)status.textContent=text;
 }
 // The winner of a round whose result was never shown: whoever had more left.
 function closeRound(now,live=false){
   const r=round;
   if(!r||r.winner!=null)return;
   if(!r.last){match.rounds.pop();return}
   const d=r.last.pair[0]-r.last.pair[1];
   r.winner=d>0?'me':d<0?'foe':'draw';r.style='';r.guessed=true;r.end=r.last.t;
   decide(now,live);
 }
 const roundWins=m=>[0,1].map(i=>m.rounds.filter(r=>r.winner===(i?'foe':'me')).length);
 // A round settled by what was left: the win lamps of the next round say
 // who really took it.
 function checkGuess(r){
   const m=match;
   if(!m||m.winner!=null||!r.tally||!round)return;
   const before=m.rounds.filter(x=>x.winner!=null&&x.n<round.n),open=before.filter(x=>x.guessed&&!x.checked);
   if(open.length!==1||r.tally[0]+r.tally[1]!==before.length)return;
   const wins=[0,1].map(i=>before.filter(x=>x.winner===(i?'foe':'me')).length);
   if(wins[0]+wins[1]!==before.length)return;
   if(wins[0]!==r.tally[0])open[0].winner=r.tally[0]>wins[0]?'me':'foe';
   open[0].checked=true;
 }
 // The match was called on a guessed round, yet its next round begins: the
 // guess was wrong and the match goes on.
 function reopen(r){
   const m=match,g=m?.rounds.findLast(x=>x.guessed&&!x.checked);
   if(!m||m.winner==null||!g||!due||due.from!==m.end||r.number!==m.rounds.at(-1).n+1)return;
   const kept=g.winner;
   g.winner=kept==='me'?'foe':'me';
   const wins=roundWins(m);
   if(wins.some(n=>n>=roundsToWin())){g.winner=kept;return}
   g.checked=true;
   score[m.winner]--;
   m.winner=null;m.end=null;m.wins=wins;m.score=null;
   over=false;due=null;
 }
 function decide(now,live){
   const m=match;
   if(!m||m.winner!=null)return;
   const wins=[0,1].map(i=>m.rounds.filter(r=>r.winner===(i?'foe':'me')).length);
   const w=wins[0]>=roundsToWin()?0:wins[1]>=roundsToWin()?1:-1;
   if(w<0)return;
   m.winner=w;m.end=now;m.wins=wins;score[w]++;
   m.score=score.slice();
   if(over)return;
   over=score[w]>=goal();
   const n=Number(every.value)||0;
   const talk=over||n>0&&matches.length-talked>=n;
   if(!live||!on.checked){if(talk)talked=matches.length;return}
   // Let the result be called and seen before the picture changes.
   const plan={at:now+8,from:now,resume:null,over,talk,script:null,ai:null};
   if(talk){
     plan.script=over?endScript():midScript();
     plan.ai=rewrite(plan.script);
   }
   due=plan;
 }
 function track(now,pair,r){
   if(!r.started||r.awaitingStart||r.start==null)return;
   const id=r.number+'/'+r.start;
   if(id!==key){
     // The next round is already under way: the studio comes now, and the
     // round is then shown again from its start.
     reopen(r);
     if(due&&r.start>due.from){due.at=now;due.resume=Math.max(due.from,r.start-1.2);return}
     key=id;
     closeRound(now);
     round=null;
     // Footage that was already counted, after a jump back.
     if(r.start<=lastStart)return;
     lastStart=r.start;
     if(!match||match.winner!=null||r.number<=(match.rounds.at(-1)?.n??0)){
       if(over)reset();
       match={no:matches.length+1,start:r.start,end:null,winner:null,wins:[0,0],rounds:[],
         machines:[machine('me'),machine('foe')],stage:val('stage')};
       matches.push(match);
     }
     round={n:r.number,start:r.start,end:null,winner:null,style:'',lead:[0,0],even:0,turns:0,hits:[],last:null,side:-1};
     match.rounds.push(round);
   }
   const q=round;
   if(!q||q.winner!=null)return;
   checkGuess(r);
   if(pair&&!r.done&&!r.replay&&!Playback.replaying){
     const p=q.last;
     if(p){
       const dt=now-p.t,d=p.pair[0]-p.pair[1];
       if(dt>0&&dt<3){if(d>=edge)q.lead[0]+=dt;else if(d<=-edge)q.lead[1]+=dt;else q.even+=dt}
       for(const i of [0,1]){
         const loss=p.pair[i]-pair[i];
         if(loss<=0)continue;
         // One attack can take the gauge down in several steps.
         const prev=q.hits.at(-1);
         if(prev&&prev.side===i&&now-prev.until<.8){prev.damage+=loss;prev.until=now}
         else q.hits.push({at:now,until:now,side:i,damage:loss,gap:p.pair[i]-p.pair[1-i]});
       }
     }
     const d=pair[0]-pair[1],side=d>=edge?0:d<=-edge?1:-1;
     if(side>=0){if(q.side>=0&&side!==q.side)q.turns++;q.side=side}
     q.last={t:now,pair:pair.slice()};
   }
   if(r.done&&['me','foe','draw'].includes(r.winner)){
     q.winner=r.winner;q.style=r.resultCall?.winStyle||'';q.end=now;
     decide(now,true);
   }
 }
 // names: how both sides are shown. Called for every evaluated frame.
 function update(now,pair,r,active,shown,en){
   names=shown;english=en;
   // A recording that starts before any match is decided is a programme of
   // its own: the series begins again, with its opening inside the file.
   if(Recorder.active&&Recorder.session!==filmed){
     filmed=Recorder.session;
     if(on.checked&&!matches.some(m=>m.winner!=null)){abort();reset()}
   }
   if(busy)return;
   if(vid!==source){source=vid;reset()}
   if(!active)return;
   // A recorded series opens in the studio, before its first match. Playing
   // the video without recording does not start the programme.
   if(!Recorder.active)wantOpen=false;
   if(!opened&&wantOpen&&on.checked&&Playback.file&&!video.paused&&!matches.length){
     opened=true;wantOpen=false;
     if(!r.started||r.done){
       const script=openScript();
       void interlude({opening:true,talk:true,over:false,resume:null,script,ai:rewrite(script)});
       return;
     }
   }
   track(now,pair,r);
   if(due&&(!on.checked||!Playback.file))due=null;
   if(due&&now>=due.at&&!Playback.replaying&&!video.paused){const plan=due;due=null;void interlude(plan)}
   show();
 }

 // ---- statistics -------------------------------------------------------
 const turned=h=>h.gap>0&&h.damage>h.gap;
 // A gauge flickers by a point or two between frames. That is not a hit.
 const real=h=>h.damage>=3;
 function tally(list){
   const s=[0,1].map(()=>({wins:0,rounds:0,ko:0,lead:0,big:0,chip:0,chipSum:0,max:0,dealt:0}));
   let even=0,turns=0,rounds=0;
   for(const m of list){
     if(m.winner!=null)s[m.winner].wins++;
     for(const r of m.rounds){
       rounds++;even+=r.even;turns+=r.turns;
       const w=r.winner==='me'?0:r.winner==='foe'?1:-1;
       if(w>=0){s[w].rounds++;if(['heavy','chip','normal'].includes(r.style))s[w].ko++}
       for(const i of [0,1])s[i].lead+=r.lead[i];
       for(const h of r.hits.filter(real)){
         const by=s[1-h.side];
         by.dealt+=h.damage;by.max=Math.max(by.max,h.damage);
         if(h.damage>=20)by.big++;else if(h.damage<10){by.chip++;by.chipSum+=h.damage}
       }
     }
   }
   return {s,even,turns,rounds,matches:list.length};
 }
 const sec=v=>Math.round(v);
 function record(){
   const total=tally(matches);
   return {
     app:'VOOT LIVE',saved:new Date().toISOString(),firstTo:goal(),roundsToWinMatch:roundsToWin(),players:names.slice(),score:score.slice(),finished:over,
     totals:{matches:total.matches,rounds:total.rounds,leadChanges:total.turns,evenSeconds:sec(total.even),
       players:total.s.map((p,i)=>({name:names[i],matchWins:p.wins,roundWins:p.rounds,knockouts:p.ko,leadSeconds:sec(p.lead),
         bigHits:p.big,smallHits:p.chip,smallHitDamage:p.chipSum,biggestHit:p.max,damageDealt:p.dealt}))},
     matches:matches.map(m=>({no:m.no,winner:m.winner==null?null:names[m.winner],roundWins:m.wins,stage:m.stage,machines:m.machines,
       from:sec(m.start),to:m.end==null?null:sec(m.end),
       rounds:m.rounds.map(r=>({round:r.n,winner:r.winner==='me'?names[0]:r.winner==='foe'?names[1]:r.winner,finish:r.style,guessed:!!r.guessed,
         leadSeconds:r.lead.map(sec),evenSeconds:sec(r.even),leadChanges:r.turns,
         hits:r.hits.filter(real).map(h=>({at:Math.round(h.at*10)/10,by:names[1-h.side],damage:h.damage,tookLead:turned(h)}))}))}))
   };
 }
 function markdown(data){
   const [a,b]=data.totals.players,row=(label,x,y)=>'| '+label+' | '+x+' | '+y+' |';
   const out=['# VOOT LIVE '+L('シリーズ記録','series record'),'',
     data.players[0]+' '+data.score[0]+' - '+data.score[1]+' '+data.players[1]+L('（'+data.firstTo+'本先取）',' (first to '+data.firstTo+')'),'',
     L('数字は体力ゲージの読み取りから集計した目安です。','Figures are estimates read from the health gauges.'),'',
     '| | '+a.name+' | '+b.name+' |','|---|---:|---:|',
     row(L('試合の勝ち','Matches won'),a.matchWins,b.matchWins),row(L('ラウンドの勝ち','Rounds won'),a.roundWins,b.roundWins),
     row(L('KO勝ち','Knockouts'),a.knockouts,b.knockouts),row(L('リードしていた時間（秒）','Seconds in front'),a.leadSeconds,b.leadSeconds),
     row(L('20以上のダメージ（回）','Hits of 20 or more'),a.bigHits,b.bigHits),row(L('10未満のダメージ（回）','Hits under 10'),a.smallHits,b.smallHits),
     row(L('最大ダメージ','Biggest hit'),a.biggestHit,b.biggestHit),row(L('与えたダメージ合計','Damage dealt'),a.damageDealt,b.damageDealt),'',
     L('リードの入れ替わり：','Lead changes: ')+data.totals.leadChanges+L('回　互角の時間：','  Even: ')+data.totals.evenSeconds+L('秒','s'),'',
     '## '+L('各試合','Matches'),'','| # | '+L('勝者','Winner')+' | '+L('ラウンド','Rounds')+' | '+L('ステージ','Stage')+' | '+L('リード秒','Lead s')+' | '+L('入れ替わり','Changes')+' |','|---:|---|---|---|---|---:|'];
   for(const m of data.matches){
     const lead=[0,1].map(i=>m.rounds.reduce((n,r)=>n+r.leadSeconds[i],0));
     out.push('| '+m.no+' | '+(m.winner??'-')+' | '+m.roundWins.join('-')+' | '+(m.stage||'')+' | '+lead.join(' / ')+' | '+m.rounds.reduce((n,r)=>n+r.leadChanges,0)+' |');
   }
   return out.join('\n')+'\n';
 }
 function download(name,text,type){
   const link=document.createElement('a');
   link.href=URL.createObjectURL(new Blob([text],{type}));link.download=name;
   document.body.append(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(link.href),60_000);
 }
 function save(){
   if(!matches.length)return false;
   const d=new Date(),pad=n=>String(n).padStart(2,'0');
   const stem='VOOT_LIVE_series_'+d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'_'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds());
   const data=record();
   download(stem+'.json',JSON.stringify(data,null,1),'application/json');
   download(stem+'.md',markdown(data),'text/markdown');
   return true;
 }

 // ---- the talk ---------------------------------------------------------
 // Each line: who (0 play-by-play, 1 analyst, 2 caller), text, and what the
 // big screen shows from this line on: a board, or a replay clip.
 const scoreBoard=sub=>({type:'score',sub});
 function resultsBoard(list,title){
   return {type:'table',title,head:['',L('勝者','Winner'),L('ラウンド','Rounds'),L('リード秒','Lead (s)'),L('逆転','Lead changes')],
     rows:list.map(m=>({side:m.winner,cells:[L('第'+m.no+'試合','Match '+m.no),m.winner==null?'-':names[m.winner],m.wins.join(' - '),
       [0,1].map(i=>sec(m.rounds.reduce((n,r)=>n+r.lead[i],0))).join(' / '),m.rounds.reduce((n,r)=>n+r.turns,0)]}))};
 }
 function statsBoard(t,title){
   const [a,b]=t.s,rows=[[L('リードしていた時間','Time in front'),sec(a.lead)+L('秒','s'),sec(b.lead)+L('秒','s')],
     [L('20以上の大ダメージ','Hits of 20+'),a.big+L('回',''),b.big+L('回','')],
     [L('10未満のこつこつ','Hits under 10'),a.chip+L('回',''),b.chip+L('回','')],
     [L('最大ダメージ','Biggest hit'),a.max,b.max],[L('KOで取ったラウンド','Rounds by KO'),a.ko,b.ko]];
   return {type:'table',title,head:['',names[0],names[1]],versus:true,rows:rows.map(cells=>({cells}))};
 }
 function clips(list,count){
   const all=[];
   for(const m of list)for(const r of m.rounds)for(const h of r.hits)if(h.damage>=15)all.push({m,r,h,value:h.damage+(turned(h)?12:0)});
   all.sort((x,y)=>y.value-x.value);
   const picked=[];
   for(const c of all){
     if(picked.length>=count)break;
     if(!picked.some(p=>p.r===c.r))picked.push(c);
   }
   return picked.sort((x,y)=>x.h.at-y.h.at);
 }
 function clipLines(list,count,out){
   for(const [i,c] of clips(list,count).entries()){
     const by=names[1-c.h.side],where=L('第'+c.m.no+'試合 ラウンド'+c.r.n,'Match '+c.m.no+', round '+c.r.n);
     out.push({who:0,clip:{at:c.h.at,label:where+'　'+by+' '+c.h.damage},
       text:i?L('もう一つ。'+where.replace(' ','、')+'、'+by+'の'+c.h.damage+'ダメージ。','One more. '+where+': '+c.h.damage+' from '+by+'.')
         :L('リプレイを見ましょう。'+where.replace(' ','、')+'、'+by+'の'+c.h.damage+'ダメージです。','Let’s see a replay. '+where+': '+c.h.damage+' from '+by+'.')});
     out.push({who:1,text:turned(c.h)?L('この一撃でリードが入れ替わりました。大きかったですね。','That hit turned the round around. A big one.')
       :c.h.damage>=30?L('体力の三割以上を一度に取っています。これは効きます。','That is nearly a third of the gauge in one go.')
       :L('ここでしっかり取り切りました。','A clean hit, and taken in full.')});
   }
 }
 function flowLines(t,out,span){
   const [a,b]=t.s,[A,B]=names;
   if(a.lead+b.lead>=5){
     const front=a.lead>=b.lead?0:1,ratio=Math.max(a.lead,b.lead)/Math.max(1,Math.min(a.lead,b.lead));
     out.push({who:0,board:statsBoard(t,span),text:L('リードしていた時間は、'+A+'が'+sec(a.lead)+'秒、'+B+'が'+sec(b.lead)+'秒。',A+' was in front for '+sec(a.lead)+' seconds, '+B+' for '+sec(b.lead)+'.')});
     const winner=a.wins===b.wins?-1:a.wins>b.wins?0:1;
     out.push({who:1,text:ratio<1.3?L('前に出ている時間はほぼ互角ですね。','Time in front is almost even.')
       :winner>=0&&winner!==front?L('リードの時間は'+names[front]+'が長いのに、勝ち星は'+names[winner]+'。終盤の逆転が効いています。',names[front]+' led for longer, but '+names[winner]+' took the matches. The late turnarounds decided it.')
       :L(names[front]+'が主導権を握る時間が長いですね。',names[front]+' has been dictating for longer.')});
   }
   if(a.big+b.big+a.chip+b.chip){
     out.push({who:2,board:out.some(l=>l.board?.type==='table'&&l.board.versus)?undefined:statsBoard(t,span),
       text:L('20以上の大ダメージは、'+A+'が'+a.big+'回、'+B+'が'+b.big+'回！','Hits of twenty or more: '+a.big+' for '+A+', '+b.big+' for '+B+'!')});
     const big=a.big===b.big?-1:a.big>b.big?0:1,chip=a.chip===b.chip?-1:a.chip>b.chip?0:1;
     out.push({who:1,text:big>=0&&chip>=0&&big!==chip?L(names[chip]+'は10未満のダメージを'+t.s[chip].chip+'回。こつこつ削る'+names[chip]+'と、一発で取る'+names[big]+'、という構図です。',names[chip]+' landed '+t.s[chip].chip+' small hits. It is steady chipping from '+names[chip]+' against the big single hits of '+names[big]+'.')
       :big>=0&&chip===big?L(names[big]+'は大きな一撃も、細かい削りも上回っています。',names[big]+' is ahead on the big hits and on the small ones.')
       :L('細かい削りは'+A+'が'+a.chip+'回、'+B+'が'+b.chip+'回です。','Small hits: '+a.chip+' for '+A+', '+b.chip+' for '+B+'.')});
   }
 }
 function openScript(){
   const N=goal(),n=Number(every.value)||0,[A,B]=names;
   return [
     {who:0,board:scoreBoard(L(N+'本先取','First to '+N)),text:L('VOOT LIVEの時間です。'+A+' 対 '+B+'、'+N+'本先取のシリーズをお届けします。','This is VOOT LIVE. '+A+' against '+B+', and the first to '+N+' wins the series.')},
     {who:1,text:L('先に'+N+'勝したほうがシリーズの勝者です。'+(n?'放送席では'+(n>1?n+'試合ごとに':'1試合ごとに')+'、ここまでの流れを振り返っていきます。':'どちらが流れをつかむのか、注目です。'),
       'Whoever gets to '+N+' first takes it. '+(n?'We will look back from the booth every '+(n>1?n+' matches.':'match.'):'Let’s see who takes control.'))},
     {who:2,text:L('両選手、準備はいいか！　シリーズ、開幕！','Both players are ready! The series starts now!')},
     {who:0,text:L('それでは第1試合です。','Here is match one.')}
   ];
 }
 function midScript(){
   const N=goal(),k=matches.length,recent=matches.slice(talked),[A,B]=names,out=[];
   const part=tally(recent);
   out.push({who:0,board:scoreBoard(L('第'+k+'試合まで終了','After match '+k)),
     text:L('放送席です。第'+k+'試合まで終わって、'+A+' '+score[0]+'勝、'+B+' '+score[1]+'勝。'+N+'本先取のシリーズです。','Welcome back to the booth. After match '+k+', it is '+A+' '+score[0]+', '+B+' '+score[1]+'. First to '+N+' takes the series.')});
   const [x,y]=[part.s[0].wins,part.s[1].wins];
   const close=recent.reduce((best,m)=>{const n=m.rounds.reduce((c,r)=>c+r.turns,0);return n>(best?.n??2)?{m,n}:best},null);
   out.push({who:1,board:resultsBoard(recent,L('ここ'+recent.length+'試合','The last '+recent.length+(recent.length>1?' matches':' match'))),
     text:(x===y?L('この'+recent.length+'試合は'+x+'勝'+y+'敗の五分。','These '+recent.length+' matches were split '+x+' to '+y+'.')
       :L('この'+recent.length+'試合は'+names[x>y?0:1]+'の'+Math.max(x,y)+'勝'+Math.min(x,y)+'敗。',names[x>y?0:1]+' took '+Math.max(x,y)+' of these '+recent.length+'.'))
       +(close?L('第'+close.m.no+'試合はリードが'+close.n+'回入れ替わる接戦でした。',' Match '+close.m.no+' saw the lead change '+close.n+' times.'):'')});
   flowLines(part,out,L('ここ'+recent.length+'試合の内訳','The last '+recent.length+(recent.length>1?' matches':' match')));
   clipLines(recent,2,out);
   const need=[N-score[0],N-score[1]],front=score[0]===score[1]?-1:score[0]>score[1]?0:1,gap=Math.abs(score[0]-score[1]);
   const stakes=scoreBoard(L(N+'本先取',' First to '+N));
   if(need[0]===1&&need[1]===1)out.push({who:2,board:stakes,text:L('両者あと1勝！　次が最終戦です！','Both need just one more! The next match decides it!')});
   else if(Math.min(...need)===1){
     out.push({who:0,board:stakes,text:L(names[front]+'はあと1勝でシリーズ勝利です。',names[front]+' is one win from the series.')});
     out.push({who:1,text:L(names[1-front]+'はもう一つも落とせません。次は大事な試合です。',names[1-front]+' cannot drop another. The next one is a must-win.')});
   }else if(front<0)out.push({who:1,board:stakes,text:L('星は五分。次の1勝で流れが決まりそうです。次は大事な試合ですよ。','All square. The next win could set the tone, so this is a big one.')});
   else if(gap>=3)out.push({who:1,board:stakes,text:L(names[1-front]+'は'+gap+'勝差を追う展開。ここで流れを止めたい、次は大事な試合です。',names[1-front]+' trails by '+gap+'. This is the match to stop the run.')});
   else out.push({who:1,board:stakes,text:L(names[front]+'が'+gap+'勝リード、あと'+need[front]+'勝。'+names[1-front]+'は離されたくないところです。',names[front]+' leads by '+gap+' and needs '+need[front]+' more. '+names[1-front]+' has to stay in touch.')});
   out.push({who:0,text:L('それでは第'+(k+1)+'試合です。','Now, match '+(k+1)+'.')});
   return out;
 }
 function endScript(){
   const N=goal(),k=matches.length,w=score[0]>=score[1]?0:1,l=1-w,t=tally(matches),out=[];
   const W=names[w],Lo=names[l];
   out.push({who:2,board:{type:'final',side:w},text:L('シリーズ決着！　'+W+'が'+score[w]+'対'+score[l]+'で、'+N+'本先取を達成！','That is the series! '+W+' gets to '+N+', '+score[w]+' to '+score[l]+'!')});
   out.push({who:0,board:resultsBoard(matches.slice(-8),L('試合結果','Results')),text:L('全'+k+'試合、合わせて'+t.rounds+'ラウンドの戦いでした。','It took '+k+' matches and '+t.rounds+' rounds in all.')});
   out.push({who:1,text:L('リードの入れ替わりは合計'+t.turns+'回。スコア以上に中身の詰まったシリーズでした。','The lead changed hands '+t.turns+' times. It was closer than the score says.')});
   flowLines(t,out,L('シリーズ全体','The whole series'));
   clipLines(matches,2,out);
   const p=t.s[l];
   out.push({who:0,board:{type:'final',side:w,honour:true},text:L(W+'、シリーズ勝利おめでとうございます。','Congratulations to '+W+' on winning the series.')});
   out.push({who:1,text:p.chip>t.s[w].chip?L(Lo+'も、こつこつ'+p.chip+'回のダメージを重ねて最後まで食らいつきました。',Lo+' kept coming to the end with '+p.chip+' small hits.')
     :p.max>0?L(Lo+'も、最大'+p.max+'ダメージの一撃で何度も見せ場を作りました。',Lo+' had moments too, with a biggest hit of '+p.max+'.')
     :L(Lo+'も最後まで食らいつきました。',Lo+' fought to the very end.')});
   out.push({who:2,text:L('両選手、ナイスファイト！','Great fight, both of you!')});
   out.push({who:0,text:L('以上、VOOT LIVEでした。','That is all from VOOT LIVE.')});
   return out;
 }

 // ---- the user's own AI tool rewrites the talk --------------------------
 let asked=0;
 const asks=new Map();
 function ask(engine,prompt,check=false){
   return new Promise(resolve=>{
     if(!host){resolve(null);return}
     const id=++asked;
     const timer=setTimeout(()=>{asks.delete(id);resolve(null)},95_000);
     asks.set(id,reply=>{clearTimeout(timer);resolve(reply)});
     host.postMessage({aiTalk:{id,engine,prompt,check}});
   });
 }
 function aiReply(reply){
   const done=asks.get(reply?.id);
   if(done){asks.delete(reply.id);done(reply)}
 }
 // Only the wording changes. The speakers, boards and replays stay as built.
 async function rewrite(script){
   const engine=ai.value;
   if(!engine||!host)return false;
   const draft=script.map(l=>({who:l.who,text:l.text})),data=record();
   for(const m of data.matches)for(const r of m.rounds)r.hits=r.hits.filter(h=>h.damage>=15);
   const prompt=english?
     'You write the script for a broadcast booth of a fighting-game series (Cyber Troopers Virtual-On Oratorio Tangram). Below are the statistics of the series so far and a draft of the talk.\nRewrite only the "text" of every line as a light, natural conversation. Keep the same number of lines and the same speaker ("who") in the same order, and keep each line about the same subject, because pictures are attached to the lines.\nRules: never invent a fact or a number that is not in the data. At most 160 characters per line. Never belittle a player. Do not use any tool. Answer with a JSON array only: [{"who":0,"text":"..."}].\nSpeakers: 0 = play-by-play, 1 = analyst, 2 = caller (the excitable one).\nData: '+JSON.stringify(data)+'\nDraft: '+JSON.stringify(draft)
     :'あなたは対戦ゲーム番組の放送作家です。以下は「電脳戦機バーチャロン オラトリオ・タングラム」の対戦シリーズのここまでの集計と、放送席の台本の下書きです。\n各行の text だけを、自然で軽い掛け合いに書き直してください。行数と話者（who）の順番は変えず、各行の話題も変えないでください（行ごとに画面の映像が決まっています）。\n規則：データにない事実や数字を作らない。1行は80文字以内。選手を貶さない。ツールは使わない。出力は JSON 配列のみ：[{"who":0,"text":"…"}]。\n話者：0＝実況、1＝解説、2＝コーラー（盛り上げ役）。\nデータ：'+JSON.stringify(data)+'\n下書き：'+JSON.stringify(draft);
   const reply=await ask(engine,prompt);
   if(!reply?.text){
     note(reply?.error==='missing'?engine+' コマンドが見つかりません。定型文の台本を使います。':'AI の台本を受け取れませんでした。定型文の台本を使います。');
     return false;
   }
   try{
     const text=reply.text,from=text.indexOf('['),to=text.lastIndexOf(']');
     const lines=JSON.parse(text.slice(from,to+1));
     const limit=english?240:120;
     if(!Array.isArray(lines)||lines.length!==script.length||lines.some(l=>typeof l?.text!=='string'||!l.text.trim()||l.text.length>limit))throw Error();
     for(const [i,l] of lines.entries())if(!script[i].said)script[i].text=l.text.trim().replace(/\s+/g,' ');
     return true;
   }catch{
     note('AI の台本を読み取れませんでした。定型文の台本を使います。');
     return false;
   }
 }
 function note(message){
   const box=el('playbackNote');
   box.textContent=message;box.hidden=!message;
 }
 ai.addEventListener('change',async()=>{
   if(!ai.value)return;
   const engine=ai.value,reply=await ask(engine,'',true);
   if(ai.value===engine&&reply?.error==='missing')note(engine+' コマンドが見つかりません。インストールとサインインを済ませると使えます。');
 });

 // Names for the three seats. An empty field shows the name of the voice.
 const nameFields=[0,1,2].map(i=>el('castName'+i));
 try{
   const kept=JSON.parse(localStorage.getItem('cast-names')||'[]');
   for(const [i,field] of nameFields.entries())if(typeof kept[i]==='string')field.value=kept[i].slice(0,16);
 }catch{}
 for(const field of nameFields)field.addEventListener('input',()=>localStorage.setItem('cast-names',JSON.stringify(nameFields.map(f=>f.value.trim()))));
 // ---- the studio --------------------------------------------------------
 const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const roleNames=()=>[L('実況','Play-by-play'),L('解説','Analyst'),L('コーラー','Caller')];
 function voiceNames(){
   const pick=id=>(el(id).selectedOptions[0]?.textContent||'').replace(/^VOICEVOX：/,'').replace(/[（(].*$/,'').replace(/^Microsoft\s+/i,'').split(/ (?:Desktop|Online|-)/)[0].trim();
   const caller=el('callerVoice').value&&!english?pick('callerVoice'):pick('rangeSpeaker')||pick('analyst');
   return [pick('speaker'),pick('analyst'),caller];
 }
 function layout(){
   const size=screen.clientWidth/100+'px';
   studio.style.fontSize=size;curtain.style.fontSize=size;
 }
 new ResizeObserver(layout).observe(screen);
 function seats(){
   const voices=voiceNames(),roles=roleNames(),people=voices.map((v,i)=>nameFields[i].value.trim()||v);
   for(const [i,seat] of [...studio.querySelectorAll('.stSeat')].entries()){
     seat.querySelector('i').textContent=[...(people[i]||roles[i])][0]||'';
     seat.querySelector('b').textContent=people[i]||roles[i];
     seat.querySelector('small').textContent=roles[i];
   }
   el('studioScore').innerHTML='<small>SERIES</small><div class="me"><b>'+esc(names[0])+'</b><i>'+score[0]+'</i></div><div class="foe"><b>'+esc(names[1])+'</b><i>'+score[1]+'</i></div><small>'+esc(L(goal()+'本先取','First to '+goal()))+'</small>';
   el('studioTitle').textContent=L('VOOT LIVE　放送席','VOOT LIVE  STUDIO');
 }
 function showBoard(b){
   let html='';
   if(b.type==='score')html='<div class="stBig"><span class="me">'+esc(names[0])+'</span><b>'+score[0]+'<em>-</em>'+score[1]+'</b><span class="foe">'+esc(names[1])+'</span></div><p>'+esc(b.sub||'')+'</p>';
   else if(b.type==='final')html='<p class="stCrown">'+esc(b.honour?L('両選手、ナイスファイト！','GREAT FIGHT!'):L('シリーズ勝利','SERIES WINNER'))+'</p>'+(b.honour?'<div class="stBoth"><span class="me">'+esc(names[0])+'</span><em>&amp;</em><span class="foe">'+esc(names[1])+'</span></div>':'<div class="stWinner '+(b.side?'foe':'me')+'">'+esc(names[b.side])+'</div>')+'<div class="stBig small"><span class="me">'+esc(names[0])+'</span><b>'+score[0]+'<em>-</em>'+score[1]+'</b><span class="foe">'+esc(names[1])+'</span></div>';
   else html='<h3>'+esc(b.title||'')+'</h3><table class="'+(b.versus?'versus':'')+'"><thead><tr>'+b.head.map((h,i)=>'<th class="'+(b.versus&&i?(i===1?'me':'foe'):'')+'">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'
     +b.rows.map(r=>'<tr class="'+(r.side===0?'me':r.side===1?'foe':'')+'">'+r.cells.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
   board.innerHTML=html;board.hidden=false;
   board.classList.remove('in');void board.offsetWidth;board.classList.add('in');
 }
 function stopClip(){
   clip.pause();clip.hidden=true;el('studioReplay').hidden=true;
 }
 async function startClip(c){
   const src=video.currentSrc||video.src;
   if(!src)return false;
   if(clip.dataset.src!==src){clip.dataset.src=src;clip.src=src}
   clip.muted=true;clip.playbackRate=slow;
   const from=Math.max(0,c.at-lead);
   await new Promise(resolve=>{
     const done=()=>{clearTimeout(timer);clip.removeEventListener('seeked',done);resolve()};
     const timer=setTimeout(done,2500);
     clip.addEventListener('seeked',done);
     clip.currentTime=from;
   });
   el('studioReplay').textContent='REPLAY　'+c.label;
   el('studioReplay').hidden=false;clip.hidden=false;board.hidden=true;
   clip.play().catch(()=>{});
   return true;
 }
 async function clipEnd(c,alive){
   const until=performance.now()+9000;
   while(alive()&&!clip.paused&&clip.currentTime<c.at+tail&&performance.now()<until)await wait(80);
   clip.pause();
 }
 function talking(who,text){
   for(const [i,seat] of [...studio.querySelectorAll('.stSeat')].entries())seat.classList.toggle('on',i===who);
   caption.className='who'+who;
   caption.querySelector('b').textContent=who<0?'':nameFields[who].value.trim()||roleNames()[who];
   caption.querySelector('span').textContent=text;
   caption.hidden=!text;
 }
 async function showStudio(plan,alive){
   const script=plan.script;
   layout();seats();talking(-1,'');stopClip();board.hidden=true;
   studio.hidden=false;void studio.offsetWidth;studio.classList.add('show');
   await wait(700);
   for(const [i,item] of script.entries()){
     if(!alive())return;
     // The first line needs no rewriting. The others wait a little for it.
     if(i===1&&plan.ai)await Promise.race([plan.ai,wait(30_000)]);
     if(!alive())return;
     item.said=true;
     let playing=false;
     if(item.clip)playing=await startClip(item.clip);
     else if(item.board){stopClip();showBoard(item.board)}
     if(!alive())return;
     talking(item.who,item.text);
     const began=performance.now();
     const heard=await SpeechOutput.sayAs(item.who,english?item.text:pronounceLine(item.text));
     if(!alive())return;
     // Without a voice the line stays long enough to be read.
     if(!heard)await wait(Math.max(0,1200+item.text.length*(english?55:120)-(performance.now()-began)));
     if(playing)await clipEnd(item.clip,alive);
     await wait(380);
   }
   if(!alive())return;
   talking(-1,'');
   studio.classList.remove('show');
   await wait(650);
   studio.hidden=true;stopClip();
 }
 // The talk between two matches is passed at speed, unseen and unheard, until
 // the next match is recognised. The recording waits meanwhile.
 // margin: how far after `from` the next match must begin to count.
 async function skipAhead(from,alive,margin=.5){
   const volume=video.volume,rate=video.playbackRate;
   Recorder.pause();
   curtain.querySelector('b').textContent=L('次の試合へ','NEXT MATCH');
   curtain.hidden=false;
   video.volume=0;video.playbackRate=scanRate;
   expectPlay=true;
   video.play().catch(()=>{});
   let found=null,ended=false;
   while(alive()){
     await wait(90);
     if(video.ended||video.duration-video.currentTime<.6){ended=true;break}
     if(video.paused){expectPlay=true;video.play().catch(()=>{})}
     const brief=lastCall?.kind==='briefing'&&lastCall.t>from+margin?lastCall.t:null;
     const begun=roundInfo.started&&!roundInfo.done&&roundInfo.start>from+margin?roundInfo.start:null;
     if(brief!=null||begun!=null){found=Math.max(from,Math.min(brief??Infinity,begun??Infinity)-1.2);break}
   }
   if(!alive()){video.volume=volume;video.playbackRate=rate;return}
   video.playbackRate=rate;
   if(found==null){
     video.pause();video.volume=volume;curtain.hidden=true;
     Recorder.resume();
     if(ended&&Recorder.active)Recorder.stop();
     return;
   }
   await jump(found);
   video.volume=volume;
 }
 // Go to a point of the video behind the curtain, outside the recording.
 async function jump(to){
   Recorder.pause();
   curtain.querySelector('b').textContent=L('次の試合へ','NEXT MATCH');
   curtain.hidden=false;
   await new Promise(resolve=>{
     const done=()=>{clearTimeout(timer);video.removeEventListener('seeked',done);resolve()};
     const timer=setTimeout(done,3000);
     video.addEventListener('seeked',done);
     expectPlay=true;
     Playback.seek(to);
   });
   await wait(300);
   curtain.hidden=true;
   Recorder.resume();
 }
 async function interlude(plan){
   busy=true;if(plan.talk)beganAt=performance.now();
   const mine=++run,alive=()=>mine===run;
   const from=video.currentTime;
   SpeechOutput.hush(true);
   video.pause();
   try{
     if(plan.talk){
       talked=matches.length;
       await showStudio(plan,alive);
     }
     if(!alive())return;
     if(plan.over){
       save();
       if(Recorder.active){await wait(600);Recorder.stop()}
       return;
     }
     if(plan.resume!=null)await jump(plan.resume);
     // After the opening the first match may begin right where the video stands.
     else if(cut.checked)await skipAhead(from,alive,plan.opening?-1:.5);
     else{expectPlay=true;video.play().catch(()=>{})}
   }finally{
     if(alive()){SpeechOutput.hush(false);busy=false;key=''}
   }
 }
 // The user took over: put everything back at once.
 function abort(){
   if(!busy)return;
   run++;busy=false;due=null;key='';
   studio.classList.remove('show');studio.hidden=true;curtain.hidden=true;stopClip();
   video.playbackRate=1;if(!video.volume)video.volume=1;
   Recorder.resume();
   SpeechOutput.hush(false);
 }
 video.addEventListener('play',()=>{
   if(expectPlay){expectPlay=false;return}
   // The studio is about to come up: the video waits behind it.
   if(busy&&studio.hidden&&curtain.hidden&&performance.now()-beganAt<1500){video.pause();return}
   if(!busy||studio.hidden)return;
   // A jump in the video starts it again: the studio carries on. Pressing
   // play is the user's way to leave the studio.
   if(performance.now()-lastSeek<1500){video.pause();return}
   abort();
 });
 video.addEventListener('seeking',()=>{lastSeek=performance.now()});
 // The record button starts everything from where the video stands: the
 // recording, the programme with its opening, and the video itself. Before
 // the video was ever read there are no names yet; then update() opens the
 // series as soon as it plays.
 window.addEventListener('voot-record-start',()=>{
   filmed=Recorder.session;
   if(!Playback.file)return;
   const fresh=on.checked&&!matches.some(m=>m.winner!=null);
   if(fresh){
     abort();reset();
     if(source!=null&&source===vid&&!(roundInfo.started&&!roundInfo.done)){
       opened=true;
       const script=openScript();
       void interlude({opening:true,talk:true,over:false,resume:null,script,ai:rewrite(script)});
       return;
     }
     wantOpen=true;
   }
   if(!busy&&video.paused){expectPlay=true;video.play().catch(()=>{})}
 });
 // The video ran out with a round still open: what was left settles it.
 video.addEventListener('ended',()=>{
   if(busy||!on.checked||!round||round.winner!=null)return;
   closeRound(video.currentTime,true);
   if(due){const plan=due;due=null;void interlude(plan)}
 });
 on.addEventListener('change',()=>{if(!on.checked)abort()});
 // ---- pictures of the three voices --------------------------------------
 // One picture for each seat, dropped onto its slot in the settings. They
 // are kept in this app's own storage on this PC and shown in the studio.
 const slots=[...document.querySelectorAll('.castDrop')],figures=[...studio.querySelectorAll('.stSeat')],picker=el('castFile'),castNote=el('castNote');
 const urls=[null,null,null];
 let picking=0;
 const shelf=new Promise((resolve,reject)=>{
   const q=indexedDB.open('voot-live-cast',1);
   q.onupgradeneeded=()=>q.result.createObjectStore('portraits');
   q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
 });
 const kept=async(mode,work)=>{
   const db=await shelf;
   return new Promise((resolve,reject)=>{
     const q=work(db.transaction('portraits',mode).objectStore('portraits'));
     q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
   });
 };
 function showPortrait(i,blob){
   if(urls[i])URL.revokeObjectURL(urls[i]);
   urls[i]=blob?URL.createObjectURL(blob):null;
   const small=slots[i].querySelector('img'),big=figures[i].querySelector('img');
   for(const img of [small,big]){img.hidden=!blob;if(blob)img.src=urls[i];else img.removeAttribute('src')}
   slots[i].querySelector('button').hidden=!blob;
   figures[i].classList.toggle('fig',!!blob);
   // A full-length picture stands behind the desk. A bust sits on its edge.
   if(blob)big.onload=()=>figures[i].classList.toggle('bust',big.naturalHeight<big.naturalWidth*1.6);
   studio.classList.toggle('cast',urls.some(Boolean));
 }
 async function setPortrait(i,file){
   if(!file||i<0||i>2)return false;
   if(!/^image\/(png|webp|jpeg|gif)$/.test(file.type)||file.size>40*1024*1024){
     castNote.textContent='PNG、WebP、JPEG、GIF の画像（40MBまで）を使えます。';return false;
   }
   try{
     const picture=await createImageBitmap(file);
     // Large enough for a 4K picture, small enough to keep.
     const scale=Math.min(1,1600/Math.max(picture.width,picture.height));
     const canvas=document.createElement('canvas');
     canvas.width=Math.max(1,Math.round(picture.width*scale));canvas.height=Math.max(1,Math.round(picture.height*scale));
     canvas.getContext('2d').drawImage(picture,0,0,canvas.width,canvas.height);
     picture.close();
     const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
     if(!blob)throw new Error('encode');
     await kept('readwrite',s=>s.put(blob,i));
     showPortrait(i,blob);
     castNote.textContent='';
     return true;
   }catch{
     castNote.textContent='この画像は読み込めませんでした。';return false;
   }
 }
 async function clearPortrait(i){
   try{await kept('readwrite',s=>s.delete(i))}catch{}
   showPortrait(i,null);
 }
 for(const [i,slot] of slots.entries()){
   slot.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';slot.classList.add('over')}});
   slot.addEventListener('dragleave',()=>slot.classList.remove('over'));
   slot.addEventListener('drop',async e=>{
     e.preventDefault();slot.classList.remove('over');
     // Several pictures at once fill this seat and the ones after it.
     const files=[...e.dataTransfer.files];
     for(const [k,file] of files.slice(0,3-i).entries())await setPortrait(i+k,file);
   });
   const choose=()=>{picking=i;picker.value='';picker.click()};
   slot.addEventListener('click',e=>{if(e.target.tagName!=='BUTTON')choose()});
   slot.addEventListener('keydown',e=>{if(e.target===slot&&(e.key==='Enter'||e.key===' ')){e.preventDefault();choose()}});
   slot.querySelector('button').addEventListener('click',()=>void clearPortrait(i));
 }
 picker.addEventListener('change',()=>void setPortrait(picking,picker.files[0]));
 const portraits=(async()=>{
   for(const i of [0,1,2]){
     try{const blob=await kept('readonly',s=>s.get(i));if(blob)showPortrait(i,blob)}catch{}
   }
 })();
 // ---- a thumbnail for the video site -------------------------------------
 // 1280x720: a moment of the series (its biggest hit, or the picture now)
 // behind the two names. The result is shown only when asked for.
 async function frameFor(g,w,h){
   const src=video.currentSrc||video.src;
   if(!Playback.file||!src||!video.videoWidth)return false;
   const best=clips(matches,1)[0];
   let from=video;
   if(best){
     if(clip.dataset.src!==src){clip.dataset.src=src;clip.src=src}
     clip.muted=true;
     await new Promise(resolve=>{
       const done=()=>{clearTimeout(timer);clip.removeEventListener('seeked',done);resolve()};
       const timer=setTimeout(done,3000);
       clip.addEventListener('seeked',done);
       clip.currentTime=Math.max(0,best.h.at-.6);
     });
     if(clip.readyState>=2)from=clip;
   }
   const scale=Math.max(w/from.videoWidth,h/from.videoHeight),dw=from.videoWidth*scale,dh=from.videoHeight*scale;
   g.drawImage(from,(w-dw)/2,(h-dh)/2,dw,dh);
   return true;
 }
 async function thumbnail(){
   const w=1280,h=720,canvas=document.createElement('canvas');
   canvas.width=w;canvas.height=h;
   const g=canvas.getContext('2d'),font='"Yu Gothic UI","Meiryo",sans-serif';
   g.fillStyle='#0b1230';g.fillRect(0,0,w,h);
   const pictured=await frameFor(g,w,h).catch(()=>false);
   // Red from the left, blue from the right, dark where the words go.
   let shade=g.createLinearGradient(0,0,w,0);
   shade.addColorStop(0,'rgba(224,31,60,.55)');shade.addColorStop(.38,'rgba(224,31,60,0)');shade.addColorStop(.62,'rgba(47,107,255,0)');shade.addColorStop(1,'rgba(47,107,255,.55)');
   g.fillStyle=shade;g.fillRect(0,0,w,h);
   shade=g.createLinearGradient(0,0,0,h);
   shade.addColorStop(0,'rgba(3,6,20,.72)');shade.addColorStop(.3,'rgba(3,6,20,'+(pictured?.12:.3)+')');shade.addColorStop(.55,'rgba(3,6,20,.35)');shade.addColorStop(1,'rgba(3,6,20,.94)');
   g.fillStyle=shade;g.fillRect(0,0,w,h);
   g.lineJoin='round';g.textBaseline='alphabetic';
   const fit=(text,size,max,weight=900)=>{
     do g.font=weight+' '+size+'px '+font;while(g.measureText(text).width>max&&(size-=4)>24);
     return size;
   };
   const write=(text,x,y,color,stroke=14)=>{
     g.strokeStyle='#04071a';g.lineWidth=stroke;g.strokeText(text,x,y);
     g.fillStyle=color;g.fillText(text,x,y);
   };
   // The badge.
   g.fillStyle='#ffd23c';g.beginPath();g.moveTo(0,28);g.lineTo(430,28);g.lineTo(398,104);g.lineTo(0,104);g.closePath();g.fill();
   g.font='italic 900 56px '+font;g.textAlign='left';g.fillStyle='#0a1030';g.fillText('VOOT LIVE',34,86);
   g.font='900 44px '+font;write(L('自動実況つき','AUTO COMMENTARY'),452,84,'#fff',10);
   // The two names, one line each side of VS.
   const [A,B]=names,size=Math.min(fit(A,190,540),fit(B,190,540));
   g.font='900 '+size+'px '+font;
   g.textAlign='right';write(A,w/2-70,520,'#ff8f9b',20);
   g.textAlign='left';write(B,w/2+70,520,'#8fb8ff',20);
   g.textAlign='center';g.font='italic 900 96px '+font;write('VS',w/2,512,'#ffd23c',16);
   const result=el('thumbResult').checked&&matches.length;
   const line=result?score[0]+' - '+score[1]+(over?L('　決着！',' FINAL'):L('　第'+matches.length+'試合まで','  after '+matches.length)):L(goal()+'本先取',' FIRST TO '+goal());
   fit(line,150,w-120);write(line,w/2,672,'#fff',18);
   const machines=(match||matches[0])?.machines?.filter(Boolean).map(name=>english?EnglishCast.pilot(name):name);
   if(machines?.length===2&&machines[0]!==machines[1]){
     const y=520-Math.round(size*.98)-8;
     g.font='900 40px '+font;
     g.textAlign='right';write(machines[0],w/2-70,y,'#ffd9dd',10);
     g.textAlign='left';write(machines[1],w/2+70,y,'#d9e6ff',10);
   }
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));
   if(!blob)return false;
   const d=new Date(),pad=n=>String(n).padStart(2,'0');
   const name='VOOT_LIVE_thumbnail_'+d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'_'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds())+'.jpg';
   const link=document.createElement('a');
   link.href=URL.createObjectURL(blob);link.download=name;
   document.body.append(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(link.href),60_000);
   note('サムネイルを保存しました：'+name+'（ダウンロードフォルダー）');
   return true;
 }
 el('seriesThumb').onclick=()=>{
   if(busy){note('放送席の場面が終わってから作成してください。');return}
   void thumbnail().then(ok=>{if(!ok)note('サムネイルを作成できませんでした。')},()=>note('サムネイルを作成できませんでした。'));
 };
 el('seriesReset').onclick=()=>{abort();reset()};
 el('seriesSave').onclick=()=>{if(!save())note('まだ記録する試合がありません。')};
 // The record button blinks while a programme can be started: the series is
 // on, a video file is open, nothing is being recorded and no match is
 // decided yet, so the recording would begin with the opening.
 const recButton=el('recordVideo'),recTitle=recButton.title;
 function cue(){
   const ready=on.checked&&!!Playback.file&&!Recorder.active&&!recButton.disabled&&!matches.some(m=>m.winner!=null);
   if(ready===recButton.classList.contains('cue'))return;
   recButton.classList.toggle('cue',ready);
   if(!Recorder.active)recButton.textContent=ready?'● 番組を開始（録画）':'● 録画';
   recButton.title=ready?'今の位置から、録画・番組のオープニング・再生をまとめて始めます。先に下のバーで始める位置を合わせてください。ダウンロードフォルダーに保存します':recTitle;
 }
 setInterval(cue,400);on.addEventListener('change',cue);
 return {update,aiReply,save,reset,record,thumbnail,setPortrait,clearPortrait,portraits,get busy(){return busy},get score(){return score.slice()},get matches(){return matches}};
})();
