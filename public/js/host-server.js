import { createRace, simulate, snapshot } from './race.js';
import { STEP } from './physics.js';
import { fire } from './powers.js';

// Runs the authoritative 60 Hz race simulation in the room creator's browser.
export class HostServer {
  constructor({ onStart, onState, onEvents, onResults }) {
    this.onStart = onStart;
    this.onState = onState;
    this.onEvents = onEvents;
    this.onResults = onResults;
    this.race = null;
    this.paused = false;
    this.quick = false;
    this.next = 0;
    this.interval = null;
  }

  get active() {
    return this.race !== null;
  }

  start({ profiles, bots, quick }) {
    this.stop();
    const r = createRace(profiles, bots);
    if (bots) {
      // Start human drivers at the back of the pack for a rolling field of targets.
      for (const c of r.cars) {
        const grid = (c.index + r.cars.length - profiles.length) % r.cars.length;
        c.s = -5 - 7 * Math.floor(grid / 2) - (grid % 2) * 2;
        c.x = (grid % 2 ? 1 : -1) * 3.2;
        c.rank = grid + 1;
      }
    }
    this.race = r;
    this.paused = false;
    this.quick = !!quick;
    this.next = performance.now() + STEP * 1000;
    const roster = r.cars.map(({ id, name, color, bot }) => ({ id, name, color, bot }));
    this.onStart({ roster, state: snapshot(r) });
    this.interval = setInterval(() => this.tick(), 8);
  }

  stop() {
    if (this.interval !== null) {
      clearInterval(this.interval);
      this.interval = null;
    }
    this.race = null;
    this.paused = false;
    this.quick = false;
  }

  input(id, bits) {
    const r = this.race;
    if (!r || r.done || !Number.isInteger(bits)) return;
    const c = r.cars.find(car => car.id === id);
    if (c) c.input = bits & 31;
  }

  action(id, key) {
    const r = this.race;
    if (!r || r.done || this.paused) return;
    const c = r.cars.find(car => car.id === id);
    if (!c || c.finish || c.wreck) return;
    if (key === 'prev' || key === 'next') c.slot = (c.slot + (key === 'prev' ? 2 : 1)) % 3;
    if (key === 'fire' || key === 'back') fire(r, c, key === 'back');
  }

  pause(paused) {
    if (!this.quick || !this.race || this.race.coasting) return;
    this.paused = paused === true;
    this.next = performance.now() + STEP * 1000;
    this.onState(snapshot(this.race));
  }

  disconnect(id) {
    if (!this.race) return;
    const car = this.race.cars.find(c => c.id === id);
    if (car) {
      car.disconnected = true;
      car.input = 0;
    }
  }

  tick() {
    const r = this.race;
    if (!r || this.paused) return;
    const now = performance.now();
    let publish = false;
    this.next = Math.max(now - 250, this.next);
    while (this.next <= now && !r.done) {
      this.next += STEP * 1000;
      simulate(r);
      if (r.coasting) {
        for (let stride = 1; stride < 12 && !r.done; stride++) simulate(r);
      }
      if (r.coasting || r.tick % 3 === 0) publish = true;
    }
    if (r.events.length) {
      const events = r.events.slice();
      r.events.length = 0;
      this.onEvents(events);
    }
    if (r.done) {
      const finalState = snapshot(r);
      this.stop();
      this.onResults(finalState);
    } else if (publish) {
      this.onState(snapshot(r));
    }
  }
}
