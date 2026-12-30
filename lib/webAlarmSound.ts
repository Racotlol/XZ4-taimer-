let audioContext: AudioContext | null = null;
let alarmSource: AudioBufferSourceNode | null = null;
let alarmGain: GainNode | null = null;
let cachedAlarmBuffer: AudioBuffer | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined" || typeof window.AudioContext === "undefined") return null;

  try {
    audioContext ??= new window.AudioContext();
    return audioContext;
  } catch {
    return null;
  }
}

function getAlarmBuffer(context: AudioContext): AudioBuffer {
  if (cachedAlarmBuffer) return cachedAlarmBuffer;

  const sampleRate = context.sampleRate;
  const duration = 1.55;
  const buffer = context.createBuffer(1, Math.ceil(sampleRate * duration), sampleRate);
  const samples = buffer.getChannelData(0);
  const notes = [
    { frequency: 880, start: 0.03, length: 0.24 },
    { frequency: 880, start: 0.39, length: 0.24 },
    { frequency: 660, start: 0.91, length: 0.36 },
  ];

  for (const note of notes) {
    const firstSample = Math.floor(note.start * sampleRate);
    const lastSample = Math.min(samples.length, Math.floor((note.start + note.length) * sampleRate));
    for (let index = firstSample; index < lastSample; index += 1) {
      const elapsed = (index - firstSample) / sampleRate;
      const remaining = (lastSample - index) / sampleRate;
      const envelope = Math.min(1, elapsed / 0.015, remaining / 0.035);
      const phase = (index / sampleRate) * note.frequency * Math.PI * 2;
      samples[index] += Math.sin(phase) * envelope * 0.36;
    }
  }

  cachedAlarmBuffer = buffer;
  return buffer;
}

/** Call directly from the start button so browsers allow sound when the timer expires. */
export function primeWebAlarmSound(): void {
  const context = getAudioContext();
  if (context?.state === "suspended") void context.resume().catch(() => undefined);
}

export function startWebAlarmSound(): void {
  const context = getAudioContext();
  if (!context || alarmSource) return;
  if (context.state === "suspended") void context.resume().catch(() => undefined);

  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = getAlarmBuffer(context);
  source.loop = true;
  gain.gain.setValueAtTime(0.58, context.currentTime);
  source.connect(gain);
  gain.connect(context.destination);
  source.start();
  alarmSource = source;
  alarmGain = gain;
}

export function stopWebAlarmSound(): void {
  if (!alarmSource) return;
  try {
    alarmGain?.gain.setTargetAtTime(0, audioContext?.currentTime ?? 0, 0.025);
    alarmSource.stop((audioContext?.currentTime ?? 0) + 0.08);
    alarmSource.disconnect();
    alarmGain?.disconnect();
  } catch {
    // The source may already have stopped if the browser suspended or discarded the page.
  } finally {
    alarmSource = null;
    alarmGain = null;
  }
}
