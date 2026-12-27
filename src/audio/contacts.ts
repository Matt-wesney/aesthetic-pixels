import { PADDLE_CYCLE_SECONDS, type SurfState as SimulationState } from '../sim/surf.ts';
import { bowPressure } from '../sim/nose-ride.ts';

type SurfState = SimulationState & {
  cover?: number;
  whitewater?: number;
  turn?: number;
  crouch?: number;
};

// Older swells report signed crest distance and rail angle instead of
// separate cover, wash and turn loads. Keep the simulation untouched.
export function acousticState(s: SurfState): SurfState {
  if (!s.endless || s.cover !== undefined) return s;
  const proximity = Math.max(0, 1-Math.abs(s.face)/4);
  const wash = Math.max(0, 1-Math.abs(s.face-1)/1.6);
  return {
    ...s,
    cover: proximity*s.breaking,
    whitewater: wash*s.breaking,
    turn: Math.sign(s.railAngle)*Math.max(0, Math.abs(s.railAngle)-.15),
  };
}

// Start slot and variant count in contact.mp3. Each slot is two seconds,
// including a silent guard interval for resampling and MP3 frame padding.
const banks = {
  deck: [0,8], pull: [8,6], drip: [14,6], splash: [20,3],
  spray: [23,5], carve: [28,3], slosh: [31,5],
} as const;
type Bank = keyof typeof banks;
type Play = (bank: Bank, gain: number, pan: number, rate?: number, delay?: number) => void;

export class ContactPlayer {
  private last = new Map<Bank, number>();
  private voices = new Set<AudioBufferSourceNode>();

  private ctx: AudioContext;
  private buffer: AudioBuffer;
  private bus: AudioNode;

  constructor(ctx: AudioContext, buffer: AudioBuffer, bus: AudioNode) {
    this.ctx = ctx;
    this.buffer = buffer;
    this.bus = bus;
  }

  play: Play = (bank, gain, pan, rate = 1, delay = 0) => {
    if (this.voices.size >= 18) return;
    const [first, count] = banks[bank];
    const previous = this.last.get(bank);
    let index = Math.floor(Math.random() * (previous === undefined ? count : count-1));
    if (previous !== undefined && index >= previous) index++;
    this.last.set(bank, index);
    const source = this.ctx.createBufferSource();
    const level = this.ctx.createGain();
    const stereo = this.ctx.createStereoPanner();
    const start = this.ctx.currentTime + delay;
    const speed = rate * (.955 + .09*Math.random());
    source.buffer = this.buffer;
    source.playbackRate.value = speed;
    level.gain.value = gain;
    stereo.pan.value = pan;
    if (bank === 'carve' || bank === 'spray') {
      stereo.pan.setValueAtTime(pan*.25, start);
      stereo.pan.linearRampToValueAtTime(pan, start + .4/speed);
    }
    source.connect(level).connect(stereo).connect(this.bus);
    this.voices.add(source);
    source.onended = () => {
      this.voices.delete(source);
      source.disconnect();
      level.disconnect();
      stereo.disconnect();
    };
    source.start(start, 2*(first+index), 1.96);
  };

  stop() {
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
  }
}

function snapshot(s: SurfState) {
  return {
    time: s.time, mode: s.mode, step: Math.round(s.nose?.walk ?? 0),
    stumble: !!s.nose?.stumbled, turn: Math.abs(s.turn ?? 0),
    spray: s.spray, cover: s.cover ?? 0, foam: s.whitewater ?? 0,
    load: s.crouch ?? 0, pressure: bowPressure(s.nose),
    stroke: Math.floor(s.time * 2 / PADDLE_CYCLE_SECONDS),
  };
}

// Detect edges on simulation time. SurfState itself is mutated in place.
export class SurfCues {
  private previous?: ReturnType<typeof snapshot>;
  private nextSpray = 0;
  private inside = false;
  private broken = false;
  private tucked = false;

  update(s: SurfState, play: Play) {
    const p = this.previous;
    const n = this.previous = snapshot(s);
    if (!p || n.time < p.time || n.time-p.time > .5) {
      this.inside = n.cover > .45;
      this.broken = n.foam > .45;
      this.tucked = n.load > .7;
      this.nextSpray = 0;
      return;
    }
    const side = s.breakDirection;
    if (n.mode !== p.mode) {
      switch (s.mode) {
        case 'catch': play('slosh', .31, -.25*side, .87); break;
        case 'popup':
          play('deck', .21, -.14, .87);
          play('deck', .26, .13, 1.07, .24);
          break;
        case 'ride': play('spray', .23, .37*side, 1.16); break;
        case 'kickout': play('carve', .34, -.6*side, .92); break;
        case 'recovery': play('splash', p.mode === 'kickout' ? .32 : .47, .2*side); break;
        case 'float': play('drip', .11, -.32*side, .84); break;
      }
    }
    if (s.paddlePosture > .9 && n.stroke !== p.stroke && (s.mode === 'approach' || s.mode === 'paddle')) {
      const arm = n.stroke % 2 ? .39 : -.39;
      play('pull', .33, arm);
      play('drip', .12, arm*1.4, 1.14, .34);
    }
    if (s.mode !== 'ride') return;

    if (n.step !== p.step) play('deck', .245, n.step%2 ? .12 : -.12, .92 + .055*n.step);
    if (n.stumble && !p.stumble) {
      play('deck', .3, 0, .77);
      play('splash', .39, -.18*side, 1.18, .06);
    } else if (n.pressure > .42 && p.pressure <= .42) play('slosh', .22, 0, 1.25);

    if (n.load > .78) this.tucked = true;
    if (this.tucked && n.load < .34) {
      this.tucked = false;
      if (!n.step) play('deck', .105, 0, .81);
    }
    if (!this.inside && n.cover > .53) {
      this.inside = true;
      if (n.foam < .3) play('carve', .17, -.55*side, .69);
    } else if (this.inside && n.cover < .18) {
      this.inside = false;
      play('spray', .28, .56*side, 1.24);
      play('drip', .12, -.36*side, 1.07, .32);
    }
    if (!this.broken && n.foam > .47) {
      this.broken = true;
      play('splash', .44, -.33*side, .91);
    } else if (n.foam < .14) this.broken = false;

    if (n.turn > .125 && p.turn <= .125 && n.time >= this.nextSpray && n.foam < .35 && !this.inside) {
      play('carve', .15 + .13*n.spray, -Math.sign(s.turn!)*.69, 1.12-.23*n.load);
      this.nextSpray = n.time + 1.35 + Math.random()*.62;
    } else if (n.time > this.nextSpray && n.foam < .3 && n.spray > .68 && p.spray <= .68) {
      play('spray', .16, -.54*Math.sign(s.railAngle), 1.19);
      this.nextSpray = n.time + .95;
    }
  }
}

