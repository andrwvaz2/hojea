// Orquesta la lectura en voz alta: qué frase sigue, resaltado, cambio de página y de capítulo.
import { call } from './native.js';
import { spoken, rawIndex } from './sentences.js';
const AHEAD = 6;
export class Speaker {
  constructor(view, opt, hooks) { this.view = view; this.opt = opt; this.hooks = hooks; this.gen = 0; this.units = []; this.k = 0; this.sent = 0; this.playing = false; }
  async start(from) {
    this.units = await this.view.units();
    this.k = from != null ? from : this.view.unitHere(this.units);
    await this.play();
  }
  async play() {
    this.playing = true; this.hooks.change();
    const g = ++this.gen;
    while (this.k >= this.units.length) { // capítulo sin texto o terminado
      if (this.units.length && this.stopAtEnd) { this.stopAtEnd = false; this.stop(); return; }
      if (!await this.view.nextPart()) { this.stop(); this.hooks.end(); return; }
      if (g !== this.gen) return;
      this.units = await this.view.units(); this.k = 0;
      if (g !== this.gen) return;
    }
    this.sent = this.k; this.queue(true);
  }
  queue(flush) {
    const items = [];
    while (this.sent < this.units.length && this.sent < this.k + AHEAD) { items.push({ id: `${this.gen}:${this.sent}`, text: spoken(this.units[this.sent].text) }); this.sent++; }
    if (items.length) call('tts', Object.assign({ cmd: 'speak', items, flush }, this.opt()));
  }
  pause() { this.gen++; this.playing = false; call('tts', { cmd: 'pause' }); this.hooks.change(); }
  toggle() { if (this.playing) this.pause(); else { this.play(); } }
  step(d) { this.k = Math.max(0, this.k + d); if (this.playing) this.play(); else if (this.units[this.k]) this.view.showUnit(this.units[this.k]); }
  stop() { this.gen++; this.playing = false; this.over = true; call('tts', { cmd: 'end' }); this.view.showUnit(null); this.hooks.change(); }
  event(d) {
    if (d.cmd) { if (d.cmd === 'play') { if (!this.playing) this.play(); } else if (d.cmd === 'pause') { if (this.playing) this.pause(); } else if (d.cmd === 'stop') this.stop(); else this.step(d.cmd === 'next' ? 1 : -1); return; }
    const id = d.start || d.done || d.range || d.fail; if (!id) return;
    const [g, k] = id.split(':').map(Number); if (g !== this.gen) return;
    const u = this.units[k]; if (!u) return;
    if (d.start) {
      this.k = k;
      if (this.until && Date.now() > this.until) { this.until = 0; this.pause(); this.hooks.timeUp(); return; }
      this.view.showUnit(u); this.hooks.spoke(); this.queue(false);
    } else if (d.range) this.view.showUnit(u, rawIndex(u.text, d.at));
    else { if (d.fail) this.fails = (this.fails || 0) + 1; else this.fails = 0;
      if (this.fails > 3) { this.stop(); this.hooks.error('voz'); return; }
      if (k === this.units.length - 1) { this.k = k + 1; this.play(); } }
  }
}
