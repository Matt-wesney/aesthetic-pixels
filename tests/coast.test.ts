import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EndlessRun} from '../src/sim/endless.ts';
import {acousticState} from '../src/audio/contacts.ts';
import {CoastCues} from '../src/audio/coast.ts';

test('all six edits per family have names and isolated playback windows',()=>{
 const catalog=JSON.parse(readFileSync(new URL('../src/audio/coast.json',import.meta.url),'utf8'));
 const names=new Set();
 let end=-1;
 assert.equal(catalog.length,29);
 for(const family of catalog){
  assert.equal(family.clips.length,6);
  for(const c of family.clips){
   assert.ok(c.name && !names.has(c.name));
   names.add(c.name);
   assert.ok(c.start-end>.09 && c.duration>.02);
   end=c.start+c.duration;
  }
 }
});

test('a ride exercises rail, effort, board, surf and coastal layers without frame repeats',t=>{
 let seed=42;
 t.mock.method(Math,'random',()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296));
 const run=new EndlessRun(1), cues=new CoastCues(), heard=new Set<string>();
 let count=0;
 const play=(name:string)=>{heard.add(name);count++};
 for(let k=0;k<60*90;k++){
  run.step({steer:Math.sin(k*.05),drift:false,roomy:true,nose:k%900>700},1/60);
  const s=acousticState(run.state);
  cues.update(s,'day',play);
  const before=count;
  cues.update(s,'day',play);
  assert.equal(count,before);
 }
 for(const name of ['wind','shingle','wax','slice','flex','breath','fin','mist','cord','suit'])assert.ok(heard.has(name),name);
 assert.ok(count<300);
});


test('changing rails varies the foreground and gives each texture time to rest',t=>{
 let seed=12;
 t.mock.method(Math,'random',()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296));
 const run=new EndlessRun(1), cues=new CoastCues(), last=new Map<string,number>();
 const s=run.state;
 let shifts=0;
 for(let k=0;k<60*60;k++){
  s.time=k/60;
  s.railAngle=.34*Math.sin(s.time*3);
  s.waterSpeed=7;
  s.face=4;
  let accents=0;
  cues.update(s,'day',name=>{
   if(!['slice','flex','suit','fin','cord','drops','mist'].includes(name))return;
   assert.ok(s.time-(last.get(name)??-Infinity)>2.2,name);
   last.set(name,s.time);
   if(name==='suit')shifts++;
   accents++;
  });
  assert.ok(accents<=1);
 }
 assert.ok(shifts>2);
 assert.ok(last.size>=5);
});
