// The casino's games pack as its own script (named for the chunk: assets/casinoGames-*.js). casinoFloor.ts imports it
// in idle time after the start, or when she sits down first (core/lazy.ts).
export { registerCasinoGames } from './casino';
