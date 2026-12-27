import test from 'node:test';
import assert from 'node:assert/strict';
import { SurfCues } from '../src/audio/contacts.ts';
import { SurfSimulation, PADDLE_CYCLE_SECONDS } from '../src/sim/surf.ts';

function scene() {
  const state = new SurfSimulation().state;
  const cues = new SurfCues();
  const sounds: string[] = [];
  const pans: number[] = [];
  function frame(dt = 1/60) {
    state.time += dt;
    cues.update(state, (name, _, pan) => { sounds.push(name); pans.push(pan); });
  }
  return { state, frame, sounds, pans };
}

test('cover and foam crossings use hysteresis and ignore timeline jumps', () => {
  const {state, frame, sounds} = scene();
  state.mode = 'ride';
  frame();
  for (const cover of [.6,.48,.55,.27,.12,.09]) { state.cover = cover; frame(); }
  for (const foam of [.55,.36,.51,.05]) { state.whitewater = foam; frame(); }
  state.time = -1;
  state.cover = 1;
  frame();
  state.cover = 0;
  frame(2);
  assert.deepEqual(sounds, ['carve','spray','drip','splash']);
});

test('one pull and release per alternating stroke, even on repeated frames', () => {
  const {state, frame, sounds, pans} = scene();
  state.mode = 'paddle';
  state.paddlePosture = 1;
  frame();
  for (let i=0;i<8;i++) { frame(PADDLE_CYCLE_SECONDS/8); frame(0); }
  assert.deepEqual(sounds, ['pull','drip','pull','drip']);
  assert.equal(pans[0], -pans[2]);
});

test('cross steps, stumble and loaded turn trigger once each', () => {
  const {state, frame, sounds} = scene();
  state.mode = 'ride';
  state.nose = {walk:0,support:1,strain:0,stumbled:false};
  frame();
  for(const walk of [.6,1,1.6,2,1.4]) { state.nose.walk = walk; frame(); }
  state.nose.stumbled = true;
  frame();
  state.turn = -.5;
  frame();
  frame();
  assert.deepEqual(sounds, ['deck','deck','deck','deck','splash','carve']);
});
