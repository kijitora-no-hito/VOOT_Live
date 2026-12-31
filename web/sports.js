'use strict';
// Sports-broadcast wording for the play-by-play line, plus a caller: a third
// voice and an on-screen pop that announce damage and round results, in the
// manner of a darts caller. The analyst line keeps its calm wording.
const SportsCast=(()=>{
 const el=id=>document.getElementById(id);
 const style=el('castStyle'),caller=el('callerCast'),floor=el('callerFloor'),pop=el('callerPop');
 style.value=localStorage.getItem('cast-style')==='sports'?'sports':'standard';
 caller.checked=localStorage.getItem('cast-caller')==='true';
 if(['5','10','15','20'].includes(localStorage.getItem('cast-caller-floor')))floor.value=localStorage.getItem('cast-caller-floor');
 style.addEventListener('change',()=>localStorage.setItem('cast-style',style.value));
 caller.addEventListener('change',()=>{localStorage.setItem('cast-caller',String(caller.checked));floor.disabled=!caller.checked});
 floor.addEventListener('change',()=>localStorage.setItem('cast-caller-floor',floor.value));
 floor.disabled=!caller.checked;

 const pick=(c,list)=>list[Math.floor(c.t*5+(c.variant||0))%list.length];
 const bigHit=10,hugeHit=20;
 // i is the side that took the hit. The line is about the attacker.
 function impactLine(c,en){
   if(c.emotion==='trade')return pick(c,en?['They trade blows!','Both land! What an exchange!','Hit for hit!']:['相打ちだ！','両者ヒット！','打ち合いだぁ！']);
   if(c.emotion==='close')return pick(c,en?['It lands!','That’s a hit!','Contact!']:['ヒット！','入ったぁ！','当てた！']);
   if(!c.impact)return '';
   const {i,type,loss,gap,damage}=c.impact;
   const a=en?EnglishCast.who(1-i):sideName(1-i);
   const turned=loss>gap;
   // A big hit gets its own shout, then what it did to the score.
   if(damage>=bigHit){
     const huge=damage>=hugeHit;
     const shout=pick(c,en?(huge?
       ['OH MY GOODNESS! '+a+'!','MASSIVE hit by '+a+'!','DEVASTATING! '+a+'!','WOW! What a hit, '+a+'!']:
       ['BOOM! Big hit, '+a+'!','HUGE! '+a+' connects!','What a shot, '+a+'!','BANG! '+a+'!']):
       (huge?
       ['うおおーっ！　'+a+'、特大の一撃！','信じられない！　'+a+'！','効いたぁーっ！　'+a+'！','なんという破壊力、'+a+'！']:
       ['入ったぁーっ！　'+a+'！','ドカンと決めた、'+a+'！','これは大きい！　'+a+'！','きたぁーっ！　'+a+'！']));
     const effect=type==='firstBig'?(en?' First blood!':'　先制！'):
       type==='recover'?(turned?(en?' Lead change!':'　逆転だぁ！'):(en?' Comeback on!':'　反撃開始！')):
       type==='lead'?(en?' Deadlock broken!':'　均衡が破れた！'):
       type==='extend'?(en?' Pulling away!':'　差が広がる！'):'';
     return shout+effect;
   }
   const lines=en?{
     firstBig:['First blood, and it’s a big one from '+a+'!',a+' opens with a massive hit!','What a start for '+a+'!'],
     firstSmall:['First blood to '+a+'!',a+' strikes first!',a+' gets on the board first!'],
     lead:[a+' breaks the deadlock!',a+' edges in front!','And '+a+' takes the lead!'],
     extend:[a+' is pulling away!','Another one for '+a+'! The lead grows!',a+' piles it on!'],
     recover:turned?['What a turnaround! '+a+' takes the lead!',a+' flips it! Unbelievable!','The lead changes hands! It’s '+a+'!']:
       [a+' hits back!',a+' is not done yet!',a+' claws some back!'],
     pass:[a+' sneaks in front!','And now '+a+' leads!','The lead changes hands! '+a+'!'],
     level:[a+' draws level!','All square! '+a+' ties it up!','We are level! '+a+' catches up!'],
     catch:[a+' is closing the gap!',a+' keeps chipping at that lead!','Here comes '+a+'!'],
     chip:[a+' keeps the scoreboard ticking!',a+' chips away!','More points for '+a+'!']
   }:{
     firstBig:[a+'、先制の一撃ーっ！','開幕から入ったぁ！　'+a+'、大きな先制！','いきなり決めた！　'+a+'！'],
     firstSmall:[a+'、先制！','まずは'+a+'が先手を取った！','先に当てたのは'+a+'！'],
     lead:[a+'、ここで前に出たぁ！','均衡を破ったのは'+a+'！',a+'、リードを奪った！'],
     extend:[a+'、さらに突き放す！','止まらない'+a+'！　リードを広げた！','追加点だ、'+a+'！'],
     recover:turned?['逆転！　逆転です、'+a+'！',a+'がひっくり返したぁ！','大逆転！　'+a+'！']:
       [a+'、取り返した！',a+'が食らいつく！','まだ終わらない、'+a+'！'],
     pass:[a+'、ここで逆転！','わずかに前に出た、'+a+'！','リードが入れ替わった！　'+a+'！'],
     level:[a+'、追いついた！','これで同点！　'+a+'！','並んだ！　'+a+'が並びました！'],
     catch:[a+'、差を詰める！','じわじわ迫る'+a+'！',a+'が追い上げる！'],
     chip:[a+'、削っていく！',a+'がコツコツ積み上げる！','手堅くポイントを重ねます、'+a+'！']
   };
   return lines[type]?pick(c,lines[type]):'';
 }
 // The winner's name comes first. After an early call (the caller or the
 // cut-in line has already named the winner) only the summary follows.
 function winLine(c,en){
   const n=roundInfo.number||1;
   if(roundInfo.winner==='draw')return en?'Time! And it’s a draw!':'タイムアップ！　なんと引き分け！';
   const i=Number(roundInfo.winner==='foe'),w=en?EnglishCast.who(i):sideName(i);
   if(roundInfo.earlyWin?.winner===roundInfo.winner){
     const after=en?{
       heavy:'A thunderous finish! Round '+n+' goes to '+w+'!',
       chip:'Ground out to the very end! Round '+n+' to '+w+'!',
       normal:'Round '+n+' goes to '+w+'!'
     }:{
       heavy:'最後は豪快な一撃でした！　'+w+'、'+n+'本目！',
       chip:'最後まで削り切りました！　'+w+'、'+n+'本目！',
       normal:w+'、'+n+'本目を取りました！'
     };
     return after[c.winStyle]||after.normal;
   }
   const lines=en?{
     heavy:'It’s over! '+w+' wins it! A thunderous finish to round '+n+'!',
     chip:'That’s it! '+w+' takes round '+n+', grinding it out!',
     photo:'Time! '+w+' takes it by the narrowest of margins!',
     clear:'Time! '+w+' wins round '+n+' in command!',
     time:'Time! '+w+' holds on for round '+n+'!',
     normal:'It’s over! '+w+' takes round '+n+'!'
   }:{
     heavy:'決まったぁーっ！　'+w+'の勝ち！　豪快な一撃で'+n+'本目！',
     chip:'決着ーっ！　'+w+'の勝ち！　削り切って'+n+'本目！',
     photo:'タイムアップ！　'+w+'の勝ち！　僅差でした！',
     clear:'タイムアップ！　'+w+'、危なげなく'+n+'本目！',
     time:'タイムアップ！　'+w+'が逃げ切った！',
     normal:'決着ーっ！　'+w+'、'+n+'本目！'
   };
   return lines[c.winStyle]||lines.normal;
 }
 // The cut-in line when the caller is off.
 function decided(side,en,at){
   const w=en?EnglishCast.who(side):sideName(side);
   if(style.value!=='sports')return en?'That settles it. '+w+' takes the round.':'ここで決着。'+w+'が取りました。';
   return pick({t:at},en?['That’s it! '+w+' wins the round!','It’s all over! '+w+' takes it!','And that’s the round! '+w+'!']:
     ['ここで決着ーっ！　'+w+'の勝ち！','決まったぁーっ！　勝ったのは'+w+'！','勝負あり！　'+w+'！']);
 }
 // What the booth says as an instant replay starts: [play-by-play, analyst].
 // The wording follows what the hit did, and never repeats the last one.
 let lastReplayLine='';
 function replayLines(c,en,turn){
   const {i,type,loss,gap,damage}=c.impact;
   const a=en?EnglishCast.who(1-i):sideName(1-i),n=Math.round(damage);
   const turned=gap>0&&loss>gap,first=type==='firstBig'||type==='firstSmall',huge=damage>=hugeHit;
   const common=en?['Let’s see that again!','Here’s the replay!','Watch this one more time!','Take another look at that!']:
     ['今のシーン、もう一度見てみましょう！','ここでリプレイです！','今の一撃、スローでどうぞ！','さあ、もう一度ご覧ください！'];
   const special=turned?(en?['Here’s the moment the lead changed!','Let’s look at the hit that turned it around!']:
       ['逆転の瞬間、もう一度見てみましょう！','試合をひっくり返した一撃、リプレイです！']):
     first?(en?['Here’s that opening blow again!','Let’s see how '+a+' drew first blood!']:
       ['先制の場面、もう一度見てみましょう！',a+'の先制打、リプレイです！']):
     huge?(en?['What a hit that was! Let’s see it again!','That was enormous! Here it is in slow motion!']:
       ['とんでもない一撃でした、もう一度！','今の特大ダメージ、スローで見てみましょう！']):
     type==='extend'?(en?['Here’s how '+a+' pulled away!']:[a+'が突き放した場面、もう一度！']):
     type==='recover'?(en?['Here’s the answer from '+a+'!']:[a+'の反撃、もう一度見てみましょう！']):[];
   // The situation's own wording and the general one take turns.
   const pool=special.length&&turn%2===0?special:common;
   let line=pool[Math.floor(turn/2)%pool.length];
   if(line===lastReplayLine)line=(pool.length>1?pool:common)[(Math.floor(turn/2)+1)%(pool.length>1?pool:common).length];
   lastReplayLine=line;
   const note=en?(turned?'Those '+n+' points put '+a+' in front.':first?a+' strikes first for '+n+'.':
       type==='extend'?a+' stretches the lead by '+n+'.':type==='recover'?a+' takes '+n+' back.':n+' points of damage from '+a+'.'):
     (turned?'この'+n+'点で'+a+'が逆転しました。':first?a+'が先に'+n+'点を奪った場面です。':
       type==='extend'?'この'+n+'点で'+a+'がリードを広げました。':type==='recover'?a+'が'+n+'点を取り返した場面です。':a+'の一撃、'+n+'点のダメージです。');
   if(style.value!=='sports')line=line.replace(/[!！]$/,en?'.':'。');
   return [line,note];
 }
 function headline(c,en){
   const n=roundInfo.number||1;
   switch(c.kind){
     case 'impact':return !en&&typeof mentionsMove==='function'&&mentionsMove(c.msg[0])?'':impactLine(c,en);
     case 'win':return winLine(c,en);
     case 'round':return pick(c,en?['Round '+n+'! Here we go!','Round '+n+' is underway!','Round '+n+'! Let’s get it on!']:
       ['さあ第'+n+'ラウンド、スタートです！','第'+n+'ラウンド、始まった！','運命の第'+n+'ラウンド、いよいよ開始！']);
     case 'clock':return Number.isFinite(c.seconds)?pick(c,en?[c.seconds+' seconds on the clock!','Just '+c.seconds+' seconds to go!']:
       ['残り'+c.seconds+'秒！','あと'+c.seconds+'秒！　時間がない！']):'';
     case 'danger':return pick(c,en?['Both on the brink!','One hit ends it!','Nothing left in the tank for either side!']:
       ['どちらも後がない！','両者ギリギリ！　一発で決まります！','もう一発も受けられない！']);
     case 'last':return en?'The last shot misses! No time left!':'最後の一撃は届かない！';
     case 'burst':return pick(c,en?['Oh my!','What a scramble!','Incredible!']:['うおおっと！','激しい！','すごい攻防だ！']);
   }
   return '';
 }
 // pair is [play-by-play, analyst] in the current language, already filtered
 // by the caption switches. Only a shown play-by-play line is restyled.
 function lines(c,pair,en){
   if(style.value!=='sports'||!c||!pair[0])return pair;
   const key=en?'sportsEn':'sportsJa';
   // The camera announcement shares the first line of a match: keep it.
   c[key]??=c.viewIntro||c.tech||c.quickId?'':headline(c,en);
   return [c[key]||pair[0].replace(en?/\.$/:/。$/,en?'!':'！'),pair[1]];
 }

 const ones=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
 const tens=['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
 const words=n=>n>=100?'one hundred':n<20?ones[n]:tens[Math.floor(n/10)]+(n%10?'-'+ones[n%10]:'');
 let popTimer,flashTimer;
 const flash=el('impactFlash');
 const called=new Map();
 // tier: 0 small hit, 1 big hit, 2 huge hit. A tag is the small line under it.
 function show(text,side,wide,tier=0,tag=''){
   const main=document.createElement('span'),sub=document.createElement('small');
   main.textContent=text;sub.textContent=tag;
   pop.replaceChildren(main,...(tag?[sub]:[]));
   pop.className=(side===0?'me':side===1?'foe':'')+(wide?' wide':'')+(tier?' tier'+tier:'');
   pop.style.fontSize=Math.round(el('screen').clientWidth*(wide?.055:[.12,.17,.22][tier]))+'px';
   pop.hidden=false;
   // Restart the animation when two calls follow each other.
   void pop.offsetWidth;pop.classList.add('show');
   clearTimeout(popTimer);popTimer=setTimeout(()=>{pop.hidden=true},wide?2600:tier?2000:1500);
   if(tier||wide){
     flash.className=(side===0?'me':side===1?'foe':'')+(tier===2||wide?' strong':'');
     flash.hidden=false;void flash.offsetWidth;flash.classList.add('show');
     clearTimeout(flashTimer);flashTimer=setTimeout(()=>{flash.hidden=true},900);
   }
 }
 function cue(c,en){
   if(!caller.checked||!c)return;
   let shown,spoken,side,wide=false,tier=0,tag='';
   if(c.kind==='impact'&&c.impact&&!['trade','close'].includes(c.emotion)){
     const n=Math.min(100,Math.round(c.impact.damage));
     if(!(n>=Number(floor.value)))return;
     side=1-c.impact.i;
     tier=n>=hugeHit?2:n>=bigHit?1:0;
     const turned=c.impact.gap>0&&c.impact.loss>c.impact.gap;
     tag=turned?(en?'LEAD CHANGE!':'逆転！'):tier===2?(en?'MASSIVE!':'特大ダメージ！'):tier===1?(en?'BIG HIT!':'大ダメージ！'):'';
     shown=n+(en?'!':'！');
     spoken=en?words(n)+'!':n+'！';
   }else if(c.kind==='win'){
     if(roundInfo.winner!=='draw'){callWin(Number(roundInfo.winner==='foe'),en,c.t);return}
     if(roundInfo.calledWin==='draw')return;
     roundInfo.calledWin='draw';
     wide=true;shown=en?'DRAW!':'ドロー！';spoken=en?'Time! It’s a draw!':'ドロー！';
   }else return;
   // The same call object is rendered many times, and a copy can replace it.
   const key=c.kind+'/'+c.t,now=performance.now();
   // A replay holds the same call on screen for several seconds.
   if(now-(called.get(key)??-Infinity)<60000)return;
   if(called.size>60)called.clear();
   called.set(key,now);
   show(shown,side,wide,tier,tag);
   SpeechOutput.sayCaller(spoken,tier||wide?2:1);
   writeHistory(c.t,{headline:(en?'Caller　':'コーラー　')+shown,analysis:''},'distance');
 }
 // The result of a round, once per round and winner. An early call uses it
 // before the game's own confirmation: the name leads, so it is heard first.
 function callWin(side,en,at=t){
   if(!caller.checked)return false;
   if(roundInfo.calledWin===side)return true;
   roundInfo.calledWin=side;
   const name=en?EnglishCast.who(side):sideName(side);
   const shown=(en?'GAME SHOT!　':'ゲームセット！　')+name;
   show(shown,side,true);
   SpeechOutput.sayCaller(en?name+'! Game, shot, and the round!':pronounceLine(name+'！　ゲームセット！'),2);
   writeHistory(at,{headline:(en?'Caller　':'コーラー　')+shown,analysis:''},'distance');
   return true;
 }
 return {lines,cue,callWin,decided,replayLines,words,get on(){return style.value==='sports'}};
})();
