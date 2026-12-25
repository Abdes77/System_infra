// The short sound of a found code. Made, not loaded: the content policy has no `media-src`. Where
// there is no sound there is silence, never an error.

const LENGTH_S = 0.08;
const PITCH_HZ = 1200;
const LOUDNESS = 0.1;

export interface Sound {
  play(): void;
  /** Lets go of the sound, after the one that is being played. */
  end(): void;
}

/** To be called in the press of a button: a browser gives no sound to a page nobody touched. */
export function prepareSound(): Sound {
  let context: AudioContext | undefined;
  // Before the browser allows it, or while a call has taken it away (`interrupted` in Safari), a
  // sound would wait and come at any later time.
  let allowed = false;
  try {
    context = new AudioContext();
    context.resume().then(
      () => {
        allowed = true;
      },
      () => {},
    );
  } catch {
    // No sound here.
  }
  let playing = false;
  let over = false;

  const close = () => {
    context?.close().catch(() => {});
    context = undefined;
  };

  return {
    play() {
      if (over || !allowed || !context) return;
      if (context.state === 'suspended' || context.state === 'interrupted') return;
      try {
        const tone = context.createOscillator();
        const volume = context.createGain();
        tone.frequency.value = PITCH_HZ;
        volume.gain.value = LOUDNESS;
        tone.connect(volume).connect(context.destination);
        tone.onended = () => {
          playing = false;
          if (over) close();
        };
        tone.start();
        tone.stop(context.currentTime + LENGTH_S);
        playing = true;
      } catch {
        // Silence.
      }
    },
    end() {
      over = true;
      if (!playing) close();
    },
  };
}
