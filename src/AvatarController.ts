import * as THREE from 'three';
import { type AvatarAnimationName, ONE_SHOT_CLIPS } from './types/avatar';

export class AvatarController {
  public mixer: THREE.AnimationMixer;
  public actions: Partial<Record<AvatarAnimationName, THREE.AnimationAction>> = {};
  public currentClip: AvatarAnimationName | null = null;
  private onFinishQueue: AvatarAnimationName | null = null;

  constructor(model: THREE.Object3D, animations: THREE.AnimationClip[]) {
    // Fix hair/eyelash alpha sorting and prevent skinned mesh clipping
    model.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat?.name === 'Ch31_hair' || mat?.name === 'Ch22_hair') {
          mat.depthWrite = false;
        }
      }
    });

    this.mixer = new THREE.AnimationMixer(model);

    animations.forEach((rawClip) => {
      const clip = rawClip.clone();

      // Zero out horizontal X/Z root-motion translation so all clips stay centered at (0, y, 0)
      clip.tracks = clip.tracks.map((track) => {
        if (track.name.endsWith('.position')) {
          const clonedTrack = track.clone();
          const values = clonedTrack.values;
          for (let i = 0; i < values.length; i += 3) {
            values[i] = 0;     // Center X on model origin
            // Keep values[i + 1] (Y) so vertical hip height and bow dips remain intact
            values[i + 2] = 0; // Center Z on model origin
          }
          return clonedTrack;
        }
        return track;
      });

      const action = this.mixer.clipAction(clip);
      const rawName = clip.name.trim() as AvatarAnimationName;
      this.actions[rawName] = action;

      // Also register underscore-normalized alias (e.g. "standing idle" -> "standing_idle")
      const normalizedName = clip.name
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '_') as AvatarAnimationName;
      if (!this.actions[normalizedName]) {
        this.actions[normalizedName] = action;
      }
    });

    this.mixer.addEventListener('finished', () => {
      if (this.onFinishQueue) {
        const next = this.onFinishQueue;
        this.onFinishQueue = null;
        this.playImmediate(next, null, 0.15);
      }
    });

    this.playImmediate('standing_idle', null, 0);
    this.mixer.update(0.016);
  }

  private normalizeName(name: AvatarAnimationName): AvatarAnimationName {
    return name.trim().toLowerCase().replace(/\s+/g, '_') as AvatarAnimationName;
  }

  private resolveAction(name: AvatarAnimationName): THREE.AnimationAction | undefined {
    return this.actions[name] || this.actions[this.normalizeName(name)];
  }

  private playImmediate(
    name: AvatarAnimationName,
    nextAfterFinish: AvatarAnimationName | null = null,
    fadeDuration = 0.15
  ) {
    const normalized = this.normalizeName(name);
    if (
      this.currentClip === normalized &&
      !ONE_SHOT_CLIPS.includes(normalized) &&
      !nextAfterFinish
    ) {
      return;
    }

    const nextAction = this.resolveAction(name);
    if (!nextAction) return;

    // Stop or fade out all other actions so stale clips never freeze the pose
    Object.values(this.actions).forEach((action) => {
      if (!action || action === nextAction) return;
      if (fadeDuration > 0 && action.isRunning()) {
        action.fadeOut(fadeDuration);
      } else {
        action.stop();
      }
    });

    nextAction.reset();
    nextAction.enabled = true;
    nextAction.timeScale = 1.0;
    nextAction.setEffectiveWeight(1);
    if (fadeDuration > 0) {
      nextAction.fadeIn(fadeDuration);
    }

    const isOneShot = ONE_SHOT_CLIPS.includes(normalized) || Boolean(nextAfterFinish);
    if (isOneShot) {
      nextAction.setLoop(THREE.LoopOnce, 1);
      nextAction.clampWhenFinished = true;
      this.onFinishQueue = nextAfterFinish;
    } else {
      nextAction.setLoop(THREE.LoopRepeat, Infinity);
      nextAction.clampWhenFinished = false;
      this.onFinishQueue = null;
    }

    nextAction.play();
    this.currentClip = normalized;
  }

  public play(
    name: AvatarAnimationName,
    nextAfterFinish: AvatarAnimationName | null = null,
    fadeDuration = 0.15
  ) {
    const normalized = this.normalizeName(name);
    this.playImmediate(normalized, nextAfterFinish, fadeDuration);
  }

  public isMovingState(): boolean {
    return this.currentClip === 'walking';
  }

  public getMovementSpeedMultiplier(): number {
    return this.currentClip === 'walking' ? 1.0 : 0;
  }

  public update(delta: number) {
    this.mixer.update(delta);
  }
}