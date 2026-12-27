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

test('a ride exercises rail, effort, board, surf and coastal layers without frame repeats',()=>{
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
 assert.ok(count<600);
});
