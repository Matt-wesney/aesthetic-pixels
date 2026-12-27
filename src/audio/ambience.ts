import { CoastPlayer, CoastCues } from './coast.ts';
import type { Light } from '../preferences.ts';
import coastUrl from './assets/coast.mp3';
import { acousticState, ContactPlayer, SurfCues } from './contacts.ts';
import contactUrl from './assets/contact.mp3';
import vaultUrl from './assets/vault.mp3';
import frothUrl from './assets/froth.mp3';
import lapUrl from './assets/lap.mp3';
import {bowPressure} from '../sim/nose-ride.ts';
import railUrl from './assets/rail.mp3';
import coveUrl from './assets/cove-surf.mp3';
import outsideLine from './assets/outside-line.mp3';
import ripCurrentRelay from './assets/rip-current-relay.mp3';
import reefUrl from './assets/reef-break.mp3';
import headlandUrl from './assets/headland.mp3';
import limiterSource from './peak-limiter.js?raw';
import cutTheEngine from './assets/cut-the-engine.mp3';
import cambioDeMano from './assets/cambio-de-mano.mp3';
import { type SurfState } from '../sim/surf.ts';

const soundtrack = [outsideLine, ripCurrentRelay, cutTheEngine, cambioDeMano];

async function decode(context: AudioContext, url: string): Promise<AudioBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not load the recording.');
  return context.decodeAudioData(await response.arrayBuffer());
}

interface Layer {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class OceanAudio {
  private context?: AudioContext;
  private master?: GainNode;
  private sum?: GainNode;
  private levels = {music: 1, coast: 1, board: 1};
  private coastBus?: GainNode;
  private boardBus?: GainNode;
  private sea?: BiquadFilterNode;
  private recordingBus?: MediaStreamAudioDestinationNode;
  private cove?: Layer;
  private reef?: Layer;
  private headland?: AudioBuffer;
  private nextHeadland = 4;
  private song?: AudioBufferSourceNode;
  private musicGain?: GainNode;
  private nextSong = Math.floor(Math.random() * soundtrack.length);
  private rail?: Layer;
  private details?: CoastPlayer;
  private detailCues = new CoastCues();
  private contacts?: ContactPlayer;
  private cues = new SurfCues();
  private vault?: Layer;
  private froth?: Layer;
  private lap?: Layer;
  private wallPan?: StereoPannerNode;
  private railPan?: StereoPannerNode;
  private loading?: Promise<void>;
  private requested = false;
  private paused = false;
  private disposed = false;
  private volume = 0.65;
  private version = 0;
  private nextMix = 0;
  private suspendTimer?: ReturnType<typeof setTimeout>;

  async setEnabled(enabled: boolean): Promise<boolean> {
    if (this.disposed) return false;
    const version = ++this.version;
    this.requested = enabled;
    this.applyVolume();
    if (!enabled) return false;
    try {
      if (!this.context) {
        this.context = new AudioContext({ latencyHint: 'interactive' });
        this.master = this.context.createGain();
        this.master.gain.value = 0;
        this.master.connect(this.context.destination);
      }
      // Resume during the button gesture, before decoding the recordings.
      const resume = this.context.resume();
      this.loading ??= this.loadLayers(this.context).catch(error => {
        this.loading = undefined;
        throw error;
      });
      await Promise.all([resume, this.loading]);
      if (version !== this.version || this.disposed) return this.requested;
      this.applyVolume();
      return true;
    } catch {
      if (version === this.version) {
        this.requested = false;
        this.applyVolume();
      }
      return this.requested;
    }
  }

  private async loadLayers(context: AudioContext) {
    this.sum = context.createGain();
    let protection: AudioNode;
    const url = URL.createObjectURL(new Blob([limiterSource], {type:'text/javascript'}));
    try {
      await context.audioWorklet.addModule(url);
      protection = new AudioWorkletNode(context,'ocean-peak-limiter',{outputChannelCount:[2]});
    } catch {
      // Offline viewers without AudioWorklet use an oversampled soft ceiling.
      const guard = context.createWaveShaper();
      const curve = new Float32Array(8193);
      for (let i=0;i<curve.length;i++) {
        const x = 2*i/(curve.length-1)-1, a = Math.abs(x);
        curve[i] = Math.sign(x)*(a<=.5 ? a : .5+.2*Math.tanh((a-.5)/.2));
      }
      guard.curve = curve;
      guard.oversample = '4x';
      protection = guard;
    } finally {
      URL.revokeObjectURL(url);
    }
    if (this.disposed) return;
    this.sum.connect(protection).connect(this.master!);
    const rumble = context.createBiquadFilter();
    rumble.type = 'highpass';
    rumble.frequency.value = 43;
    rumble.Q.value = .707;
    this.sea = context.createBiquadFilter();
    this.sea.type = 'highshelf';
    this.sea.frequency.value = 4700;
    this.sea.gain.value = -2.8;
    this.sea.connect(rumble).connect(this.sum);
    const [surf, rail, contacts, reef, headland, vault, froth, lap] = await Promise.all([coveUrl, railUrl, contactUrl, reefUrl, headlandUrl, vaultUrl, frothUrl, lapUrl].map(url => decode(context, url)));
    if (this.disposed) return;
    this.coastBus = context.createGain();
    this.coastBus.gain.value = this.levels.coast;
    this.coastBus.connect(this.sea);
    this.boardBus = context.createGain();
    this.boardBus.gain.value = this.levels.board;
    this.boardBus.connect(this.sea);
    const layer = (buffer: AudioBuffer, level: number, destination: AudioNode = this.coastBus!): Layer => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = context.createGain();
      gain.gain.value = level;
      source.connect(gain).connect(destination);
      source.start();
      return { source, gain };
    };
    this.cove = layer(surf, .32);
    this.reef = layer(reef, .32);
    this.headland = headland;
    this.musicGain = context.createGain();
    this.musicGain.gain.value = .62 * this.levels.music;
    this.musicGain.connect(this.sum);
    this.railPan = context.createStereoPanner();
    this.railPan.connect(this.boardBus);
    this.rail = layer(rail, 0, this.railPan);
    this.contacts = new ContactPlayer(context, contacts, this.boardBus);
    this.wallPan = context.createStereoPanner();
    this.wallPan.connect(this.coastBus);
    this.vault = layer(vault, 0, this.wallPan);
    this.froth = layer(froth, 0);
    this.lap = layer(lap, 0, this.boardBus);
    // A failed optional bank should never silence the base ocean mix.
    void decode(context, coastUrl).then(buffer => {
      if (!this.disposed) this.details = new CoastPlayer(context, buffer, this.boardBus!, this.coastBus!);
    }).catch(error => console.warn('Additional surf effects unavailable',error));
    await this.playNextSong(context);
  }

  private async playNextSong(context: AudioContext) {
    for (let attempt = 0; attempt < soundtrack.length && !this.disposed; attempt++) {
      const url = soundtrack[this.nextSong];
      this.nextSong = (this.nextSong + 1) % soundtrack.length;
      let buffer: AudioBuffer;
      try {
        buffer = await decode(context, url);
      } catch {
        continue;
      }
      if (this.disposed) return;
      const song = context.createBufferSource();
      song.buffer = buffer;
      song.connect(this.musicGain!);
      song.onended = () => {
        song.disconnect();
        this.song = undefined;
        void this.playNextSong(context);
      };
      this.song = song;
      song.start();
      return;
    }
  }

  setMix(music: number, coast: number, board: number) {
    this.levels = {music, coast, board};
    if (!this.context) return;
    const now = this.context.currentTime;
    this.musicGain?.gain.setTargetAtTime(.62 * music, now, .025);
    this.coastBus?.gain.setTargetAtTime(coast, now, .025);
    this.boardBus?.gain.setTargetAtTime(board, now, .025);
  }

  setVolume(value: number) {
    if (!Number.isFinite(value)) return;
    const next = Math.max(0, Math.min(1, value));
    if (this.volume === next) return;
    this.volume = next;
    this.applyVolume();
  }

  update(input: SurfState, light: Light = 'day') {
    const ctx = this.context;
    if (!ctx || this.paused || !this.requested || ctx.state !== 'running') return;
    const state = acousticState(input);
    if (this.details) this.detailCues.update(state, light, this.details.play);
    if (this.contacts) this.cues.update(state, this.contacts.play);
    if (ctx.currentTime < this.nextMix) return;
    this.nextMix = ctx.currentTime + .04;
    const motion = Math.min(1, Math.hypot(state.vx, state.vz) / 8);
    const isRiding = state.mode === 'ride' || state.mode === 'kickout';
    const cover=state.cover??0;
    const foam = state.whitewater ?? 0;
    const now = ctx.currentTime;
    this.wallPan?.pan.setTargetAtTime(-state.breakDirection*(.42-.32*cover), now, .16);
    this.vault?.gain.gain.setTargetAtTime(.66*cover, now, .09);
    this.vault?.source.playbackRate.setTargetAtTime(.86+.22*motion-.13*cover, now, .22);
    this.froth?.gain.gain.setTargetAtTime(.47*foam + .13*cover, now, .12);
    this.froth?.source.playbackRate.setTargetAtTime(.82+.35*foam, now, .15);
    this.lap?.gain.gain.setTargetAtTime(isRiding ? 0 : .48*(1-.75*motion), now, .22);
    const lip=state.endless ? state.breaking*Math.max(0,1-state.face/9) : state.breaking*state.energy;
    // The curtain rolls over the high frequencies first. Keep music outside
    // this filter, then let the rail cut through as the surfer emerges.
    this.sea?.gain.setTargetAtTime(-2.8-9*cover,ctx.currentTime,.14);
    this.sea?.frequency.setTargetAtTime(4700-3200*cover,ctx.currentTime,.19);
    this.reef?.gain.gain.setTargetAtTime(.32+.08*motion+.18*lip+.19*cover+.26*(state.whitewater??0),ctx.currentTime,.23);
    if (this.headland && ctx.currentTime >= this.nextHeadland) {
      const breeze = ctx.createBufferSource(), pan = ctx.createStereoPanner(), level = ctx.createGain();
      breeze.buffer = this.headland;
      pan.pan.value = .35;
      level.gain.value = .32;
      breeze.connect(pan).connect(level).connect(this.coastBus!);
      breeze.onended = () => { breeze.disconnect(); pan.disconnect(); level.disconnect(); };
      breeze.start();
      this.nextHeadland = ctx.currentTime + this.headland.duration + 19 + Math.random() * 33;
    }
    const noseWash=bowPressure(state.nose)*.50;
    const turn=state.turn??0,pressure=Math.abs(turn);
    this.rail?.gain.gain.setTargetAtTime(isRiding ? motion * (.12 + .17*Math.abs(state.railAngle) + .23*state.spray + noseWash + .25*pressure) : 0,ctx.currentTime,pressure>.1?.06:.15);
    this.rail?.source.playbackRate.setTargetAtTime(.81+.25*motion+.145*state.spray-.21*pressure,ctx.currentTime,.10);
    this.railPan?.pan.setTargetAtTime(state.bank*.44-turn*.64,ctx.currentTime,.12);
    this.cove?.gain.gain.setTargetAtTime((.32 + motion * .05)*(1-.54*cover-.34*foam), ctx.currentTime, .65);
  }

  feedback(kind: 'glass'|'button'|'paper') {
    if (this.requested && !this.paused && this.context?.state==='running') this.details?.interface(kind);
  }

  pause(paused: boolean) {
    if (this.paused === paused || this.disposed) return;
    this.paused = paused;
    if (!paused && this.requested && this.context) void this.context.resume().catch(() => {});
    this.applyVolume();
  }

  private applyVolume() {
    clearTimeout(this.suspendTimer);
    const ctx = this.context;
    if (!ctx || !this.master || ctx.state === 'closed') return;
    const active = this.requested && !this.paused;
    const gain = this.master.gain;
    gain.cancelScheduledValues(ctx.currentTime);
    gain.setTargetAtTime(active ? this.volume : 0, ctx.currentTime, active ? 0.24 : 0.055);
    if (!active) this.suspendTimer = setTimeout(() => {
      if ((!this.requested || this.paused) && ctx.state === 'running') void ctx.suspend().catch(() => {});
    }, 400);
  }

  /** Only the game mix is captured. Each recorder owns its cloned track. */
  recordingTrack(): MediaStreamTrack | undefined {
    if (!this.requested || !this.master || !this.context) return;
    if (!this.recordingBus) {
      this.recordingBus = this.context.createMediaStreamDestination();
      this.master.connect(this.recordingBus);
    }
    return this.recordingBus.stream.getAudioTracks()[0]?.clone();
  }

  dispose() {
    this.disposed = true;
    this.requested = false;
    ++this.version;
    clearTimeout(this.suspendTimer);
    if (this.song) {
      this.song.onended = null;
      this.song.stop();
      this.song.disconnect();
    }
    this.musicGain?.disconnect();
    this.coastBus?.disconnect();
    this.boardBus?.disconnect();
    this.details?.stop();
    this.contacts?.stop();
    this.wallPan?.disconnect();
    for (const layer of [this.cove, this.rail, this.reef, this.vault, this.froth, this.lap]) {
      layer?.source.stop();
      layer?.source.disconnect();
      layer?.gain.disconnect();
    }
    this.recordingBus?.stream.getTracks().forEach(track => track.stop());
    this.railPan?.disconnect();
    this.sea?.disconnect();
    this.sum?.disconnect();
    this.master?.disconnect();
    if (this.context && this.context.state !== 'closed') void this.context.close().catch(() => {});
  }
}
