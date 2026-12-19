const $ = id => document.getElementById(id);
const ids = ['effect', 'bass', 'wobble', 'reverb', 'speed', 'vol'];
const fmt = {
	  effect: v => v + ' Hz', bass: v => v + ' dB', wobble: v => v,
	  reverb: v => v + '%', speed: v => v + 'x', vol: v => Math.round(v * 100) + '%'
};
const player = $('player');
let file, url, ctx, fx;
const AC = window.AudioContext || window.webkitAudioContext;

const get = () => ({
	  cutoff: +$('effect').value, bass: +$('bass').value, wobble: +$('wobble').value,
	  mix: $('reverb').value / 100, speed: +$('speed').value, vol: +$('vol').value
});

function update() {
	  ids.forEach(id => $(id + 'Val').textContent = fmt[id]($(id).value));
	  const s = get();
	  player.playbackRate = s.speed;
	  player.preservesPitch = player.mozPreservesPitch = player.webkitPreservesPitch = false;
	  if (!fx) return;
	  fx.bass.gain.value = s.bass;
	  fx.low.frequency.value = s.cutoff;
	  fx.wob.gain.value = s.wobble;
	  fx.dry.gain.value = 1 - s.mix;
	  fx.wet.gain.value = s.mix;
	  fx.master.gain.value = s.vol;
}

function impulse(c, dur = 1, decay = 2.5) {
	  const n = (c.sampleRate * dur) | 0, b = c.createBuffer(2, n, c.sampleRate);
	  for (let ch = 0; ch < 2; ch++) {
		      const d = b.getChannelData(ch);
		      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** decay;
		    }
	  return b;
}

function graph(c, input, s) {
	  const gain = v => { const n = c.createGain(); n.gain.value = v; return n; };
	  const filt = (type, f, g = 0) => {
		      const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.gain.value = g; return n;
		    };
	  const bass = filt('lowshelf', 120, s.bass), low = filt('lowpass', s.cutoff);
	  const lfo = c.createOscillator(), wob = gain(s.wobble);
	  lfo.frequency.value = 0.2;
	  lfo.connect(wob).connect(low.frequency);
	  lfo.start();
	  const dry = gain(1 - s.mix), wet = gain(s.mix), master = gain(s.vol), conv = c.createConvolver();
	  conv.buffer = impulse(c);
	  input.connect(bass).connect(low);
	  low.connect(dry).connect(master);
	  low.connect(conv).connect(wet).connect(master);
	  master.connect(c.destination);
	  return { bass, low, wob, dry, wet, master };
}

$('songs').onchange = e => {
	  const f = e.target.files[0];
	  if (!f) return;
	  file = f;
	  if (url) URL.revokeObjectURL(url);
	  player.src = url = URL.createObjectURL(f);
	  update();
};

player.onplay = async () => {
	  if (!fx) {
		      ctx = new AC({ latencyHint: 'playback' });
		      fx = graph(ctx, ctx.createMediaElementSource(player), get());
		    }
	  if (ctx.state === 'suspended') await ctx.resume();
	  update();
};

$('export').onclick = async function () {
	  if (!file) return alert('Please choose a song first!');
	  const btn = this, label = btn.textContent;
	  btn.textContent = 'Rendering...'; btn.disabled = true;
	  try {
		      const dec = new AC();
		      let buf;
		      try { buf = await dec.decodeAudioData(await file.arrayBuffer()); }
		      catch { throw new Error('Could not decode this audio file. Try a standard MP3, WAV, or OGG file.'); }
		      finally { dec.close(); }
		      const s = get();
		      const len = Math.ceil((buf.duration / s.speed + (s.mix ? 1 : 0)) * buf.sampleRate);
		      const off = new OfflineAudioContext(buf.numberOfChannels, len, buf.sampleRate);
		      const src = off.createBufferSource();
		      src.buffer = buf;
		      src.playbackRate.value = s.speed;
		      graph(off, src, s);
		      src.start();
		      const a = document.createElement('a');
		      a.href = URL.createObjectURL(wav(await off.startRendering()));
		      a.download = file.name.replace(/\.[^/.]+$/, '') + '-edited.wav';
		      document.body.appendChild(a); a.click(); a.remove();
		      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
		    } catch (e) { alert(e.message || 'Export failed.'); }
	  btn.textContent = label; btn.disabled = false;
};

function wav(buf) {
	  const ch = buf.numberOfChannels, n = buf.length, size = n * ch * 2, sr = buf.sampleRate;
	  const v = new DataView(new ArrayBuffer(44 + size));
	  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
	  const u32 = (o, x) => v.setUint32(o, x, true), u16 = (o, x) => v.setUint16(o, x, true);
	  str(0, 'RIFF'); u32(4, 36 + size); str(8, 'WAVE'); str(12, 'fmt '); u32(16, 16); u16(20, 1);
	  u16(22, ch); u32(24, sr); u32(28, sr * ch * 2); u16(32, ch * 2); u16(34, 16);
	  str(36, 'data'); u32(40, size);
	  const d = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
	  let o = 44;
	  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
		      const x = Math.max(-1, Math.min(1, d[c][i]));
		      v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true); o += 2;
		    }
	  return new Blob([v], { type: 'audio/wav' });
}

ids.forEach(id => $(id).oninput = update);
update();
