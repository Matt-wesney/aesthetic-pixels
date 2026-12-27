import type { SurfState } from '../sim/surf.ts';
import type { Light } from '../preferences.ts';
import catalog from './coast.json' with { type: 'json' };

type Frame = SurfState & {turn?:number; cover?:number; whitewater?:number; crouch?:number};
const groups = [
  'mist','slice','tail','drops','runoff','bow','suction',
  'wax','wood','flex','cord','fin',
  'breaker','foam','air','tube','shingle',
  'gull','shorebird','harbor','wind','wings',
  'cloth','breath','skin','suit',
  'button','glass','paper',
] as const;
type Group = typeof groups[number];
type Emit = (group:Group, level:number, pan:number, delay?:number) => void;

export class CoastPlayer {
  private voices = new Set<AudioBufferSourceNode>();
  private remaining = new Map<Group, number[]>();
  private last = new Map<Group, number>();
  private lastUI = -1;
  constructor(
    ctx:AudioContext, audio:AudioBuffer,
    board:AudioNode, coast:AudioNode,
  ) {
    this.ctx=ctx; this.audio=audio; this.board=board; this.coast=coast;
  }
  private ctx:AudioContext;
  private audio:AudioBuffer;
  private board:AudioNode;
  private coast:AudioNode;

  // Draw without replacement and avoid a repeat across shuffle boundaries.
  private draw(group:Group) {
    let bag = this.remaining.get(group);
    if (!bag?.length) {
      bag = [0,1,2,3,4,5];
      this.remaining.set(group,bag);
    }
    let pick = Math.floor(Math.random()*bag.length);
    if (bag.length > 1 && bag[pick] === this.last.get(group)) pick = (pick+1)%bag.length;
    const index = bag.splice(pick,1)[0];
    this.last.set(group,index);
    return index;
  }

  play: Emit = (group, level, pan, delay=0) => {
    const bank = groups.indexOf(group);
    const ui = bank >= 26;
    if (this.voices.size >= (ui ? 14 : 11)) return;
    const clip = catalog[bank].clips[this.draw(group)];
    const ctx = this.ctx, start = ctx.currentTime + delay;
    const voice = ctx.createBufferSource(), gain = ctx.createGain(), spatial = ctx.createStereoPanner();
    voice.buffer = this.audio;
    voice.playbackRate.value = ui ? 1 : .965 + Math.random()*.07;
    const distant = bank >= 17 && bank <= 21;
    const travel = group === 'wings' || group === 'mist' || group === 'slice';
    spatial.pan.setValueAtTime(travel ? -.36*pan : pan, start);
    if (travel) spatial.pan.linearRampToValueAtTime(pan,start+clip.duration*.85);
    gain.gain.value = level;
    const bus = bank >= 12 && bank <= 21 ? this.coast : this.board;
    voice.connect(gain).connect(spatial);
    // High-frequency loss at the far side of the bay.
    const filter = distant ? ctx.createBiquadFilter() : null;
    if (filter) {
      filter.frequency.value = 4200 + 3600*(1-Math.abs(pan));
      filter.Q.value = .5;
      spatial.connect(filter).connect(bus);
    } else spatial.connect(bus);
    this.voices.add(voice);
    voice.onended = () => {
      this.voices.delete(voice);
      voice.disconnect(); gain.disconnect(); spatial.disconnect(); filter?.disconnect();
    };
    voice.start(start, clip.start, clip.duration);
  };

  interface(kind:'glass'|'button'|'paper') {
    if (this.ctx.currentTime-this.lastUI < .085) return;
    this.lastUI = this.ctx.currentTime;
    this.play(kind,.12,0);
  }

  stop() {
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
  }
}

function sample(s:Frame) {
  return {time:s.time, speed:s.waterSpeed, roll:s.railAngle, spray:s.spray,
    face:s.face, cover:s.cover??0, foam:s.whitewater??0, load:s.crouch??0,
    step:Math.round(s.nose?.walk??0), strain:s.nose?.strain??0,
    stumble:s.nose?.stumbled??false, mode:s.mode, direction:s.breakDirection};
}

export class CoastCues {
  private prev?: ReturnType<typeof sample>;
  private due = new Map<string,number>();
  private effort = 0;
  private lastRail = 0;

  update(s:Frame, light:Light, play:Emit) {
    const p = this.prev, n = this.prev = sample(s);
    const now = n.time;
    if (!p || now < p.time || now-p.time > .5 || p.direction !== n.direction) {
      this.due.clear();
      this.due.set('wildlife', now+5+Math.random()*7);
      this.due.set('wind', now+3+Math.random()*7);
      this.due.set('shore', now+8+Math.random()*10);
      this.lastRail = this.effort = 0;
      return;
    }
    if (now === p.time) return;
    const ready = (key:string, seconds:number) => {
      if (now < (this.due.get(key)??0)) return false;
      this.due.set(key,now+seconds);
      return true;
    };
    const side = s.breakDirection, rail = Math.sign(n.roll), force = Math.abs(n.roll);
    const open = n.cover < .28 && n.foam < .3;
    if (open && ready('wind',12+Math.random()*16)) play('wind',.105,-side*.57);
    if (open && ready('shore',16+Math.random()*16)) play('shingle',.105,.68*side);
    if (open && ready('wildlife',14+Math.random()*22)) {
      const pool:Group[] = light==='moon' ? ['harbor','wings','wind'] :
        light==='day' ? ['gull','shorebird','wings','shorebird'] : ['gull','harbor','wings'];
      const species = pool[Math.floor(Math.random()*pool.length)];
      play(species, species==='wings'?.09:.07, (Math.random()<.5?-1:1)*(.41+Math.random()*.45));
    }
    if (n.mode !== p.mode) {
      if (n.mode==='popup') play('skin',.135,0);
      if (n.mode==='paddle') play('suit',.12,0);
      if (n.mode==='recovery') play('runoff',.19,-.24,.38);
    }
    if (n.mode!=='ride' && n.mode!=='kickout') return;
    const dt = now-p.time;
    this.effort *= Math.exp(-dt/4);
    if (force>.22 && rail!==this.lastRail) {
      const reversal = this.lastRail!==0;
      this.lastRail = rail;
      if (ready('edge',.65)) {
        play(reversal?'slice':'fin',.17,-rail*.58);
        play(reversal?'flex':'suit',.115,rail*.19,.075);
        this.effort += reversal ? 1 : .42;
      }
    }
    if (force<.08 && Math.abs(p.roll)>=.08 && ready('release',1.4)) {
      play(n.spray>.3?'mist':'drops',.115,-Math.sign(p.roll)*.43);
      if (n.speed>6.5) play('cord',.085,.21,.12);
    }
    if (force>.28 && n.speed>6 && ready('fin',4+Math.random()*4)) play('fin',.092,-rail*.32);
    if (n.spray>.55 && p.spray<=.55 && ready('fan',1.6)) play('mist',.14,-rail*.74);
    if (n.step!==p.step && ready('foot',.22)) {
      play(n.step>p.step?'wax':'skin',.14,n.step%2?.14:-.14);
      if (n.step===1 || n.step===3) play('cloth',.09,0,.04);
      this.effort+=.35;
    }
    if (n.strain>.22 && p.strain<=.22 && ready('nose',1.4)) play('bow',.22,.1);
    if (n.stumble && !p.stumble) {
      play('wood',.16,0); play('runoff',.17,.28,.39);
      this.effort+=1.4;
    }
    if (n.load>.55 && p.load<=.55 && ready('crouch',1.1)) play('suit',.12,0);
    if (this.effort>1.65 && open && ready('breath',7)) {
      play('breath',.085,0,.16);
      this.effort *= .35;
    }
    if (n.cover>.42 && p.cover<=.42 && ready('roof',3)) play('tube',.23,-side*.43);
    if (n.cover<.2 && p.cover>=.2 && ready('exit',2.5)) play('runoff',.155,side*.37,.17);
    if (n.foam>.32 && p.foam<=.32 && ready('impact',2.4)) {
      play('breaker',.24,-side*.48); play('air',.16,side*.12,.22);
    }
    if (n.foam<.17 && p.foam>=.17 && ready('wash',2)) {
      play('suction',.125,-side*.13); play('foam',.16,side*.29,.21);
    }
    if (n.face*p.face<0 && Math.abs(n.face-p.face)<2 && ready('crest',2)) {
      play(n.speed>6?'tail':'bow',.145,side*.19);
      if (n.foam<.1) play('foam',.09,-side*.44,.19);
    }
  }
}

