/**
 * AudioManager - Centralized Audio System
 *
 * Single source of truth for all audio playback in VoxelCraft.
 * Prevents duplicate sound triggers and manages audio pooling.
 *
 * Architecture:
 * - Singleton pattern: one global instance
 * - Pool-based: each sound has multiple instances for overlapping playback
 * - Event-driven: listens to vc-audio-* custom events
 * - Category-based volume control: SFX, Ambient, UI, Music
 *
 * Usage:
 *   // Dispatch event from anywhere in the codebase
 *   window.dispatchEvent(new CustomEvent('vc-audio-play', {
 *     detail: { soundId: 'rock_hit', options: { pitch: 1.2 } }
 *   }));
 */

import { SoundCategory } from './types';
import { ProceduralAmbience, type FootstepSurface, type WoodworkSound } from './ambience/ProceduralAmbience';
import type { WaterSoundKind } from './ambience/WaterSounds';
import type { BatsHeard, Cry, Howl } from './ambience/AnimalVoices';
import type { BellStroke, ChimeStroke } from './ambience/MadeSounds';
import type { VisitorHeard } from './ambience/VisitorSounds';
import type { MusicCue } from './ambience/GroveMusic';
import type {
  SoundDefinition,
  PlayOptions,
  AudioPool,
  AudioInstance,
  AudioPlayEventDetail,
  AudioStopEventDetail,
  AudioAmbientEventDetail
} from './types';

export class AudioManager {
  private static instance: AudioManager | null = null;

  // Audio pools by sound ID
  private pools: Map<string, AudioPool> = new Map();

  // Volume controls
  private masterVolume: number = 1.0;
  private categoryVolumes: Map<SoundCategory, number> = new Map();

  // Active looping sounds (ambient)
  private loopingSounds: Map<string, HTMLAudioElement> = new Map();

  // Dedicated looping elements, one per ambient sound id (never pooled)
  private ambientElements: Map<string, HTMLAudioElement> = new Map();

  // Reference count for ambient sounds (multiple sources can request same sound)
  private ambientRefCounts: Map<string, number> = new Map();

  // Initialization flag
  private initialized: boolean = false;

  /**
   * Procedural world soundscape (Web Audio). Started on the first user gesture
   * (browser autoplay policy) and driven by AmbienceDirector.
   */
  readonly ambience = new ProceduralAmbience();
  private readonly startAmbience = () => this.ambience.start();
  /** vc-music-cue: { kind: MusicCue } plays a short motif (discoveries, milestones). */
  /** vc-audio-footstep: { surface, loudness } from the player's stride. */
  private readonly handleFootstep = (e: Event) => {
    const d = (e as CustomEvent<{ surface?: FootstepSurface; loudness?: number }>).detail;
    if (d?.surface) this.ambience.footstep(d.surface, d.loudness ?? 0.7);
  };
  /** vc-audio-water: { kind: wade|stroke|tread|under|plunge, depth (plunge: strength), loudness } from the player. */
  private readonly handleWater = (e: Event) => {
    const d = (e as CustomEvent<{ kind?: WaterSoundKind; depth?: number; loudness?: number }>).detail;
    if (d?.kind) this.ambience.bodyInWater(d.kind, d.depth ?? 0.5, d.loudness ?? 0.8);
  };
  /** vc-audio-woodwork: { kind: 'saw' | 'sawDone' | 'split' | 'splitDone', loudness? } */
  private readonly handleWoodwork = (e: Event) => {
    const d = (e as CustomEvent<{ kind?: WoodworkSound; loudness?: number }>).detail;
    if (d?.kind) this.ambience.woodwork(d.kind, d.loudness ?? 1);
  };
  /** vc-audio-gather: { what: item type or 'tool', fromGround } as something is taken up. */
  private readonly handleGather = (e: Event) => {
    const d = (e as CustomEvent<{ what?: string; fromGround?: boolean }>).detail;
    if (d?.what) this.ambience.gather(d.what, d.fromGround === true);
  };
  /** vc-audio-howl: { x, y, z, seed, seconds, away } from a wolf, near or far. */
  private readonly handleHowl = (e: Event) => {
    const d = (e as CustomEvent<Omit<Howl, 'loudness'>>).detail;
    if (d && Number.isFinite(d.x) && Number.isFinite(d.away)) this.ambience.howl({ ...d, loudness: 1 });
  };
  /** vc-audio-chime: { x, y, z, note, loudness }, one shell on another. vc-audio-whistle: the player blows. vc-audio-bird: { pan, night, after, loudness } a bird answers. */
  private readonly handleChime = (e: Event) => {
    const d = (e as CustomEvent<ChimeStroke>).detail;
    if (d && Number.isFinite(d.x)) this.ambience.chime(d);
  };
  /** vc-audio-bell: { x, y, z, loudness }, one pull at the copper bell. */
  private readonly handleBell = (e: Event) => {
    const d = (e as CustomEvent<BellStroke>).detail;
    if (d && Number.isFinite(d.x)) this.ambience.bell(d);
  };
  private readonly handleWhistle = () => this.ambience.whistle();
  /** vc-audio-conch: the player blows the great shell. vc-audio-visitor: { x, y, z, part }, what came down is heard. */
  private readonly handleConch = () => this.ambience.conch();
  private readonly handleVisitor = (e: Event) => {
    const d = (e as CustomEvent<VisitorHeard>).detail;
    if (d && Number.isFinite(d.x)) this.ambience.visitor(d);
  };
  private readonly handleBird = (e: Event) => {
    const d = (e as CustomEvent<{ pan: number; night: boolean; after: number; loudness: number }>).detail;
    if (d) this.ambience.birdAnswers(d.pan, d.night, d.after, d.loudness);
  };
  /** vc-audio-bats: { x, y, z, wings, voices }, bats taking wing, passing by or quarrelling. */
  private readonly handleBats = (e: Event) => {
    const d = (e as CustomEvent<BatsHeard>).detail;
    if (d && Number.isFinite(d.x)) this.ambience.bats(d);
  };

  /** vc-audio-animal: { what: bark|huff|seep, x, y, z, seed }, a short call from where the animal is. */
  private readonly handleAnimal = (e: Event) => {
    const d = (e as CustomEvent<Cry>).detail;
    if (d && Number.isFinite(d.x)) this.ambience.cry(d);
  };
  private readonly handleMusicCue = (e: Event) => {
    const kind = (e as CustomEvent<{ kind?: MusicCue }>).detail?.kind;
    if (kind) this.ambience.cueMusic(kind);
  };

  // Bound event handlers (stored for proper removal)
  private boundHandlePlayEvent: (event: Event) => void;
  private boundHandleStopEvent: (event: Event) => void;
  private boundHandleAmbientEnterEvent: (event: Event) => void;
  private boundHandleAmbientExitEvent: (event: Event) => void;

  private constructor() {
    // Private constructor for singleton
    this.initializeCategoryVolumes();

    // Bind handlers once in constructor so they can be properly removed
    this.boundHandlePlayEvent = this.handlePlayEvent.bind(this);
    this.boundHandleStopEvent = this.handleStopEvent.bind(this);
    this.boundHandleAmbientEnterEvent = this.handleAmbientEnterEvent.bind(this);
    this.boundHandleAmbientExitEvent = this.handleAmbientExitEvent.bind(this);
  }

  /**
   * Get the singleton instance
   */
  static getInstance(): AudioManager {
    if (!AudioManager.instance) {
      AudioManager.instance = new AudioManager();
    }
    return AudioManager.instance;
  }

  /**
   * Initialize category volumes to default (1.0)
   */
  private initializeCategoryVolumes(): void {
    Object.values(SoundCategory).forEach(category => {
      this.categoryVolumes.set(category, 1.0);
    });
  }

  /**
   * Initialize the AudioManager with sound definitions
   * Must be called before any audio playback
   */
  initialize(soundDefinitions: SoundDefinition[]): void {
    if (this.initialized) {
      console.warn('[AudioManager] Already initialized, skipping');
      return;
    }

    // Register all sounds
    soundDefinitions.forEach(def => this.registerSound(def));

    // Setup event listeners
    this.setupEventListeners();

    this.initialized = true;
    console.log(`[AudioManager] Initialized with ${soundDefinitions.length} sounds`);
  }

  /**
   * Register a sound and create its audio pool
   */
  private registerSound(definition: SoundDefinition): void {
    if (this.pools.has(definition.id)) {
      console.warn(`[AudioManager] Sound '${definition.id}' already registered, skipping`);
      return;
    }

    // Create pool instances
    const instances: AudioInstance[] = [];
    for (let i = 0; i < definition.poolSize; i++) {
      const audio = new Audio(definition.url);
      audio.volume = definition.baseVolume * this.masterVolume *
                     (this.categoryVolumes.get(definition.category) ?? 1.0);
      audio.loop = definition.loop ?? false;

      instances.push({ audio, inUse: false });
    }

    this.pools.set(definition.id, {
      instances,
      currentIndex: 0,
      definition
    });
  }

  /**
   * Setup event listeners for audio events
   */
  private setupEventListeners(): void {
    window.addEventListener('vc-audio-play', this.boundHandlePlayEvent);
    window.addEventListener('vc-audio-stop', this.boundHandleStopEvent);
    window.addEventListener('vc-audio-ambient-enter', this.boundHandleAmbientEnterEvent);
    window.addEventListener('vc-audio-ambient-exit', this.boundHandleAmbientExitEvent);
    // The AudioContext may only start after a user gesture.
    window.addEventListener('vc-music-cue', this.handleMusicCue);
    window.addEventListener('vc-audio-footstep', this.handleFootstep);
    window.addEventListener('vc-audio-woodwork', this.handleWoodwork);
    window.addEventListener('vc-audio-gather', this.handleGather);
    window.addEventListener('vc-audio-howl', this.handleHowl);
    window.addEventListener('vc-audio-chime', this.handleChime);
    window.addEventListener('vc-audio-bell', this.handleBell);
    window.addEventListener('vc-audio-whistle', this.handleWhistle);
    window.addEventListener('vc-audio-conch', this.handleConch);
    window.addEventListener('vc-audio-visitor', this.handleVisitor);
    window.addEventListener('vc-audio-bird', this.handleBird);
    window.addEventListener('vc-audio-bats', this.handleBats);
    window.addEventListener('vc-audio-animal', this.handleAnimal);
    window.addEventListener('vc-audio-water', this.handleWater);
    window.addEventListener('pointerdown', this.startAmbience);
    window.addEventListener('keydown', this.startAmbience);
  }

  /**
   * Handle vc-audio-play event
   */
  private handlePlayEvent(event: Event): void {
    const customEvent = event as CustomEvent<AudioPlayEventDetail>;
    const { soundId, options } = customEvent.detail;
    this.play(soundId, options);
  }

  /**
   * Handle vc-audio-stop event
   */
  private handleStopEvent(event: Event): void {
    const customEvent = event as CustomEvent<AudioStopEventDetail>;
    const { soundId, fadeOut } = customEvent.detail;
    this.stop(soundId, fadeOut);
  }

  /**
   * Handle vc-audio-ambient-enter event (start looping sound)
   */
  private handleAmbientEnterEvent(event: Event): void {
    const customEvent = event as CustomEvent<AudioAmbientEventDetail>;
    const { soundId, fadeIn } = customEvent.detail;
    this.startAmbient(soundId, fadeIn);
  }

  /**
   * Handle vc-audio-ambient-exit event (stop looping sound)
   */
  private handleAmbientExitEvent(event: Event): void {
    const customEvent = event as CustomEvent<AudioAmbientEventDetail>;
    const { soundId, fadeOut } = customEvent.detail;
    this.stopAmbient(soundId, fadeOut);
  }

  /**
   * Play a sound with optional settings
   */
  play(soundId: string, options?: PlayOptions): void {
    const pool = this.pools.get(soundId);
    if (!pool) {
      console.warn(`[AudioManager] Sound '${soundId}' not registered`);
      return;
    }

    // Get next available instance from pool (round-robin)
    const instance = pool.instances[pool.currentIndex];
    pool.currentIndex = (pool.currentIndex + 1) % pool.instances.length;

    const { audio } = instance;
    const def = pool.definition;

    // Reset audio to start
    audio.currentTime = 0;

    // Apply volume (base * category * master * override)
    const volume = (options?.volume ?? def.baseVolume) *
                   this.masterVolume *
                   (this.categoryVolumes.get(def.category) ?? 1.0);
    audio.volume = Math.max(0, Math.min(1, volume));

    // Apply pitch variation
    if (options?.pitch !== undefined) {
      audio.playbackRate = options.pitch;
    } else if (def.pitchVariation > 0) {
      // Random pitch variation: baseRate ± variation
      const variation = (Math.random() * 2 - 1) * def.pitchVariation;
      audio.playbackRate = 1.0 + variation;
    } else {
      audio.playbackRate = 1.0;
    }

    // Handle delay
    if (options?.delay) {
      setTimeout(() => {
        audio.play().catch(err => {
          console.warn(`[AudioManager] Failed to play '${soundId}':`, err);
        });
      }, options.delay);
    } else {
      audio.play().catch(err => {
        console.warn(`[AudioManager] Failed to play '${soundId}':`, err);
      });
    }

    // TODO: Implement fade in if needed
    if (options?.fadeIn) {
      // Future enhancement: gradual volume increase
    }
  }

  /**
   * Stop a specific sound (mainly for looping sounds)
   */
  stop(soundId: string, fadeOut?: number): void {
    const pool = this.pools.get(soundId);
    if (!pool) return;

    // A hard stop also ends an ambient loop of this sound. Previously the loop
    // stayed registered while paused, so the next ambient-enter was ignored.
    const loop = this.loopingSounds.get(soundId);
    if (loop) {
      loop.pause();
      this.loopingSounds.delete(soundId);
      this.ambientRefCounts.delete(soundId);
    }

    // Stop all instances of this sound
    pool.instances.forEach(instance => {
      if (!instance.audio.paused) {
        if (fadeOut) {
          // TODO: Implement fade out
          instance.audio.pause();
        } else {
          instance.audio.pause();
        }
      }
    });
  }

  /**
   * Start an ambient looping sound (fire, wind, etc.)
   * Uses reference counting so multiple sources can request the same sound.
   */
  private startAmbient(soundId: string, fadeIn?: number): void {
    // Increment reference count
    const currentCount = this.ambientRefCounts.get(soundId) ?? 0;
    this.ambientRefCounts.set(soundId, currentCount + 1);

    // If already playing, just increment the ref count (done above)
    if (this.loopingSounds.has(soundId)) {
      return;
    }

    const pool = this.pools.get(soundId);
    if (!pool) {
      console.warn(`[AudioManager] Ambient sound '${soundId}' not registered`);
      return;
    }

    // Dedicated element per ambient sound. Borrowing pool.instances[0] let
    // one-shot play() calls (round-robin over the same pool) restart the loop,
    // and left `loop = true` on an instance later used for one-shots.
    const def = pool.definition;
    let audio = this.ambientElements.get(soundId);
    if (!audio) {
      audio = new Audio(def.url);
      this.ambientElements.set(soundId, audio);
    }

    audio.loop = true;
    audio.currentTime = 0;

    // Apply volume
    const volume = def.baseVolume *
                   this.masterVolume *
                   (this.categoryVolumes.get(def.category) ?? 1.0);
    audio.volume = Math.max(0, Math.min(1, volume));

    audio.play().catch(err => {
      console.warn(`[AudioManager] Failed to start ambient '${soundId}':`, err);
    });

    this.loopingSounds.set(soundId, audio);

    // TODO: Implement fade in
  }

  /**
   * Stop an ambient looping sound
   * Uses reference counting - only stops when all sources have released.
   */
  private stopAmbient(soundId: string, fadeOut?: number): void {
    // Decrement reference count
    const currentCount = this.ambientRefCounts.get(soundId) ?? 0;
    const newCount = Math.max(0, currentCount - 1);

    if (newCount > 0) {
      // Other sources still want this sound playing
      this.ambientRefCounts.set(soundId, newCount);
      return;
    }

    // No more references, actually stop the sound
    this.ambientRefCounts.delete(soundId);

    const audio = this.loopingSounds.get(soundId);
    if (!audio) return;

    if (fadeOut) {
      // TODO: Implement fade out
      audio.pause();
    } else {
      audio.pause();
    }

    this.loopingSounds.delete(soundId);
  }

  /**
   * Set master volume (affects all sounds)
   */
  setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));

    // Update all active sounds
    this.updateAllVolumes();
  }

  /**
   * Set volume for a specific category
   */
  setCategoryVolume(category: SoundCategory, volume: number): void {
    this.categoryVolumes.set(category, Math.max(0, Math.min(1, volume)));

    // Update all active sounds in this category
    this.updateAllVolumes();
  }

  /**
   * Mute a category (or all if no category specified)
   */
  mute(category?: SoundCategory): void {
    if (category) {
      this.setCategoryVolume(category, 0);
    } else {
      this.setMasterVolume(0);
    }
  }

  /**
   * Update volume for all audio instances
   */
  private updateAllVolumes(): void {
    this.pools.forEach(pool => {
      const baseVolume = pool.definition.baseVolume;
      const categoryVolume = this.categoryVolumes.get(pool.definition.category) ?? 1.0;
      const finalVolume = baseVolume * categoryVolume * this.masterVolume;

      pool.instances.forEach(instance => {
        instance.audio.volume = Math.max(0, Math.min(1, finalVolume));
      });
      const ambient = this.ambientElements.get(pool.definition.id);
      if (ambient) ambient.volume = Math.max(0, Math.min(1, finalVolume));
    });
  }

  /**
   * Cleanup (for hot reload or disposal)
   */
  dispose(): void {
    // Stop everything, including in-flight one-shots, and release the media
    // (removing src lets the browser drop decoded buffers).
    const release = (audio: HTMLAudioElement) => {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    };
    this.ambientElements.forEach(release);
    this.pools.forEach(pool => pool.instances.forEach(instance => release(instance.audio)));
    this.ambientElements.clear();
    this.loopingSounds.clear();
    this.ambientRefCounts.clear();

    // Clear all pools
    this.pools.clear();

    // Remove event listeners (using stored bound handlers)
    window.removeEventListener('vc-audio-play', this.boundHandlePlayEvent);
    window.removeEventListener('vc-audio-stop', this.boundHandleStopEvent);
    window.removeEventListener('vc-audio-ambient-enter', this.boundHandleAmbientEnterEvent);
    window.removeEventListener('vc-audio-ambient-exit', this.boundHandleAmbientExitEvent);
    window.removeEventListener('vc-music-cue', this.handleMusicCue);
    window.removeEventListener('vc-audio-footstep', this.handleFootstep);
    window.removeEventListener('vc-audio-woodwork', this.handleWoodwork);
    window.removeEventListener('vc-audio-gather', this.handleGather);
    window.removeEventListener('vc-audio-howl', this.handleHowl);
    window.removeEventListener('vc-audio-chime', this.handleChime);
    window.removeEventListener('vc-audio-bell', this.handleBell);
    window.removeEventListener('vc-audio-whistle', this.handleWhistle);
    window.removeEventListener('vc-audio-conch', this.handleConch);
    window.removeEventListener('vc-audio-visitor', this.handleVisitor);
    window.removeEventListener('vc-audio-bird', this.handleBird);
    window.removeEventListener('vc-audio-bats', this.handleBats);
    window.removeEventListener('vc-audio-animal', this.handleAnimal);
    window.removeEventListener('vc-audio-water', this.handleWater);
    window.removeEventListener('pointerdown', this.startAmbience);
    window.removeEventListener('keydown', this.startAmbience);
    this.ambience.dispose();

    this.initialized = false;
  }

  /**
   * Get debug statistics
   */
  getStats(): {
    totalSounds: number;
    totalInstances: number;
    activeLoops: number;
    categories: string[];
  } {
    let totalInstances = 0;
    this.pools.forEach(pool => {
      totalInstances += pool.instances.length;
    });

    return {
      totalSounds: this.pools.size,
      totalInstances,
      activeLoops: this.loopingSounds.size,
      categories: Array.from(this.categoryVolumes.keys())
    };
  }
}

// Export singleton instance for convenience
export const audioManager = AudioManager.getInstance();

// Expose to window for debugging
if (typeof window !== 'undefined') {
  (window as any).__audioManager = audioManager;
}
