import {readFileSync,writeFileSync} from 'node:fs';

const catalog = JSON.parse(readFileSync('src/audio/coast.json','utf8'));
const categories = [
  ['Water',7], ['Board',5], ['Waves',5], ['Coast',5], ['Rider',4], ['Controls',3]
];
const groups = categories.flatMap(([name,count])=>Array(count).fill(name));
const encoded = readFileSync('src/audio/assets/coast.mp3').toString('base64');
writeFileSync('dist/sounds.html',`<!DOCTYPE html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Aftertide • Sound library</title>
<style>
*{box-sizing:border-box}body{margin:auto;padding:36px 5% 80px;max-width:1220px;background:#faf6e9;color:#153e45;font:16px/1.5 system-ui}
header,nav,footer{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header,footer{justify-content:space-between}
header{font-weight:750;letter-spacing:.14em;font-size:12px}a{color:inherit}
h1,h2{font:normal clamp(46px,7vw,86px)/1.1 Georgia;margin:30px 0 10px;letter-spacing:-.045em}
h2{font-size:30px;letter-spacing:-.025em;margin:24px 0 14px}p{max-width:680px;margin:10px 0 18px}
nav{position:sticky;top:0;padding:14px 0;background:#faf6e9;gap:6px;border-bottom:1px solid #bcbfae;z-index:1}
button,input{font:inherit;border:1px solid #bbc7bb;background:transparent;color:inherit;padding:7px 13px;border-radius:22px;font-size:14px}
button{cursor:pointer}button:hover{background:#e3eadc}button[aria-pressed=true]{color:#fff;background:#12575a}
input{min-width:120px;width:175px;flex:1}article{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px}
article button{text-align:left;padding:14px 12px;border-radius:9px;background:#fffcf3}
small{display:block;letter-spacing:.08em;opacity:.77;font-size:11px;margin-bottom:6px}
footer{padding:20px 0;border-bottom:1px solid #bcbfae}#stop{background:#ad4629;color:white}
@media(max-width:600px){body{padding-top:20px}nav{position:static}input{flex-basis:100%}article{grid-template-columns:1fr 1fr}}
</style>
<header>AFTERTIDE / PLOVER POINT <a href="./">Play Aftertide ↗</a></header>
<h1>Sounds of the point</h1>
<p>174 new effects from 29 source reels. Each group holds six edits for the game to rotate through. Select a sound to hear it in isolation.</p>
<nav><input id="search" type="search" placeholder="Find a sound" aria-label="Find a sound"></nav>
<footer><output aria-live="polite"></output><button id="stop">Stop playback</button></footer>
<main></main>
<script>
const catalog=${JSON.stringify(catalog)}, groups=${JSON.stringify(groups)};
const data='${encoded}';
const main=document.querySelector('main'), output=document.querySelector('output'), field=document.querySelector('input');
let ctx,decoded,voice,active,token=0,category='All';
function stopSound(){
 token++;
 if(voice)voice.stop();
 voice=null;
 if(active)active.setAttribute('aria-pressed','false');
 active=null;
}
async function listen(b,clip){
 const toggle=active===b;
 stopSound();
 if(toggle)return;
 const id=token;
 active=b;
 b.setAttribute('aria-pressed','true');
 try{
 ctx??=new AudioContext();
 await ctx.resume();
 decoded??=ctx.decodeAudioData(Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer);
 const buffer=await decoded;
 if(id!==token)return;
 voice=ctx.createBufferSource();
 voice.buffer=buffer;
 const volume=ctx.createGain();volume.gain.value=.6;
 voice.connect(volume).connect(ctx.destination);
 voice.onended=()=>{if(id===token){b.setAttribute('aria-pressed','false');active=voice=null}};
 voice.start(0,clip.start,clip.duration);
 }catch(e){stopSound();decoded=null;output.textContent='Could not play audio. Tap to try again.'}
}
function render(){
 stopSound();main.replaceChildren();
 document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-pressed',String(category===b.textContent)));
 let count=0;
 catalog.forEach(({group,clips},i)=>{
 if(category!=='All'&&category!==groups[i])return;
 const row=document.createElement('article');
 clips.forEach((clip,j)=>{
 if(!(group+' '+clip.name+' '+groups[i]).toLowerCase().includes(field.value.trim().toLowerCase()))return;
 count++;
 const b=document.createElement('button');
 b.innerHTML='<small>▶ &nbsp; '+String(6*i+j+1).padStart(3,'0')+' &nbsp; '+clip.duration.toFixed(2)+' s</small>'+clip.name;
 b.setAttribute('aria-pressed','false');
 b.onclick=()=>listen(b,clip);row.append(b)
 });
 if(row.children.length){const heading=document.createElement('h2');heading.textContent=group;main.append(heading,row)}
 });
 output.textContent=count+' of 174 sounds';
}
for(const label of ['All',...new Set(groups)]){
 const b=document.createElement('button');b.textContent=label;
 b.onclick=()=>{category=label;render()};document.querySelector('nav').append(b)
}
field.oninput=render;document.querySelector('#stop').onclick=stopSound;
document.addEventListener('keydown',e=>{if(e.key==='Escape')stopSound()});
render();
</script></html>`);
