const songsInput = document.getElementById('songs');
const player = document.getElementById('player');
const exportBtn = document.getElementById('export');

const effectSlider = document.getElementById('effect');
const effectVal = document.getElementById('effectVal');

const bassSlider = document.getElementById('bass');
const bassVal = document.getElementById('bassVal');

const wobbleSlider = document.getElementById('wobble');
const wobbleVal = document.getElementById('wobbleVal');

const reverbSlider = document.getElementById('reverb');
const reverbVal = document.getElementById('reverbVal');

const speedSlider = document.getElementById('speed');
const speedVal = document.getElementById('speedVal');

const volSlider = document.getElementById('vol');
const volVal = document.getElementById('volVal');

let currentFile = null;
let currentSongURL = null;

let audioCtx = null;
let sourceNode = null;
let bassNode = null;
let lowPassNode = null;
let lfoOsc = null;
let lfoGain = null;
let dryGain = null;
let wetGain = null;
let convolverNode = null;
let masterGain = null;

function getSettings() {
  const cutoff = Number(effectSlider.value);
  const bass = Number(bassSlider.value);
  const wobble = Number(wobbleSlider.value);

  const rawReverb = Number(reverbSlider.value);
  const reverbMix = Number(reverbSlider.max) <= 1 ? rawReverb : rawReverb / 100;

  const speed = Number(speedSlider.value);
  const volume = Number(volSlider.value);

  return { cutoff, bass, wobble, reverbMix, speed, volume };
}

function updateLabelsAndAudio() {
  const { cutoff, bass, wobble, reverbMix, speed, volume } = getSettings();

  effectVal.textContent = `${cutoff} Hz`;
  bassVal.textContent = `${bass} dB`;
  wobbleVal.textContent = `${wobble}`;
  reverbVal.textContent = `${Math.round(reverbMix * 100)}%`;
  speedVal.textContent = `${speed}x`;
  volVal.textContent = `${Math.round(volume * 100)}%`;

  player.playbackRate = speed;
  player.preservesPitch = false;
  player.mozPreservesPitch = false;
  player.webkitPreservesPitch = false;

  if (!audioCtx) return;

  bassNode.gain.value = bass;
  lowPassNode.frequency.value = cutoff;
  lfoGain.gain.value = wobble;
  dryGain.gain.value = 1 - reverbMix;
  wetGain.gain.value = reverbMix;
  masterGain.gain.value = volume;
}

updateLabelsAndAudio();

[effectSlider, bassSlider, wobbleSlider, reverbSlider, speedSlider, volSlider].forEach(
  (slider) => {
    slider.addEventListener('input', updateLabelsAndAudio);
  }
);

function createImpulseResponse(ctx, duration = 2, decay = 2.5) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, sampleRate);

  for (let channel = 0; channel < 2; channel++) {
    const channelData = impulse.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      const envelope = Math.pow(1 - i / length, decay);
      channelData[i] = (Math.random() * 2 - 1) * envelope;
    }
  }

  return impulse;
}

function buildEffectsGraph(ctx, inputNode, settings) {
  const bass = ctx.createBiquadFilter();
  bass.type = 'lowshelf';
  bass.frequency.value = 120;
  bass.gain.value = settings.bass;

  const lowPass = ctx.createBiquadFilter();
  lowPass.type = 'lowpass';
  lowPass.frequency.value = settings.cutoff;

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 0.2;

  const wobbleGain = ctx.createGain();
  wobbleGain.gain.value = settings.wobble;

  lfo.connect(wobbleGain);
  wobbleGain.connect(lowPass.frequency);
  lfo.start(0);

  const dry = ctx.createGain();
  dry.gain.value = 1 - settings.reverbMix;

  const wet = ctx.createGain();
  wet.gain.value = settings.reverbMix;

  const convolver = ctx.createConvolver();
  convolver.buffer = createImpulseResponse(ctx);

  const master = ctx.createGain();
  master.gain.value = settings.volume;

  inputNode.connect(bass);
  bass.connect(lowPass);

  lowPass.connect(dry);
  dry.connect(master);

  lowPass.connect(convolver);
  convolver.connect(wet);
  wet.connect(master);

  master.connect(ctx.destination);

  return { bass, lowPass, lfo, wobbleGain, dry, wet, convolver, master };
}

songsInput.addEventListener('change', () => {
  const file = songsInput.files[0];
  if (!file) return;

  currentFile = file;

  if (currentSongURL) {
    URL.revokeObjectURL(currentSongURL);
  }

  currentSongURL = URL.createObjectURL(file);
  player.src = currentSongURL;

  updateLabelsAndAudio();
});

player.addEventListener('play', async () => {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContextClass();

    sourceNode = audioCtx.createMediaElementSource(player);

    const nodes = buildEffectsGraph(audioCtx, sourceNode, getSettings());
    bassNode = nodes.bass;
    lowPassNode = nodes.lowPass;
    lfoOsc = nodes.lfo;
    lfoGain = nodes.wobbleGain;
    dryGain = nodes.dry;
    wetGain = nodes.wet;
    convolverNode = nodes.convolver;
    masterGain = nodes.master;
  }

  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }

  updateLabelsAndAudio();
});

exportBtn.addEventListener('click', async () => {
  if (!currentFile) {
    alert('Please choose a song first!');
    return;
  }

  const originalText = exportBtn.textContent;
  exportBtn.textContent = 'Rendering...';
  exportBtn.disabled = true;

  try {
    const arrayBuffer = await currentFile.arrayBuffer();

    const decodeCtx = new (window.AudioContext || window.webkitAudioContext)();
    let decodedBuffer;
    try {
      decodedBuffer = await decodeCtx.decodeAudioData(arrayBuffer);
    } catch (decodeErr) {
      throw new Error('Could not decode this audio file. Try a standard MP3, WAV, or OGG file.');
    } finally {
      await decodeCtx.close();
    }

    const settings = getSettings();

    const reverbTailSeconds = settings.reverbMix > 0 ? 2 : 0;
    const outputDuration = decodedBuffer.duration / settings.speed + reverbTailSeconds;
    const sampleRate = decodedBuffer.sampleRate;
    const totalSamples = Math.ceil(outputDuration * sampleRate);

    const offlineCtx = new OfflineAudioContext(
      decodedBuffer.numberOfChannels,
      totalSamples,
      sampleRate
    );

    const offlineSource = offlineCtx.createBufferSource();
    offlineSource.buffer = decodedBuffer;
    offlineSource.playbackRate.value = settings.speed;

    buildEffectsGraph(offlineCtx, offlineSource, settings);

    offlineSource.start(0);
    const renderedBuffer = await offlineCtx.startRendering();

    const wavBlob = audioBufferToWav(renderedBuffer);
    const downloadURL = URL.createObjectURL(wavBlob);

    const baseName = currentFile.name.replace(/\.[^/.]+$/, '');
    const link = document.createElement('a');
    link.href = downloadURL;
    link.download = `${baseName}-edited.wav`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(downloadURL);
  } catch (err) {
    alert(err.message || 'Export failed.');
  } finally {
    exportBtn.textContent = originalText;
    exportBtn.disabled = false;
  }
});

function audioBufferToWav(buffer) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numSamples = buffer.length;
  const bytesPerSample = 2;
  const dataSize = numSamples * numChannels * bytesPerSample;

  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  function writeString(offset, str) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');

  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);

  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}
