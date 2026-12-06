// The casino games pack. casinoFloor.ts calls registerCasinoGames(this) once; later units add theirs here.
import type { CasinoFloor } from '../casinoFloor';
import { slotsGame } from './slots';
import { blackjackGame } from './blackjack';
import { videoPokerGame } from './videoPoker';
import { rouletteGame } from './roulette';
import { crapsGame } from './craps';
import { baccaratGame } from './baccarat';
import { kenoGame } from './keno';
import { wheelGame } from './wheel';
import { pokerGame } from './poker';
import { telnetGame } from './telnet';

export function registerCasinoGames(floor: CasinoFloor): void {
  floor.register(slotsGame);
  floor.register(blackjackGame);
  floor.register(videoPokerGame);
  floor.register(rouletteGame);
  floor.register(crapsGame);
  floor.register(baccaratGame);
  floor.register(kenoGame);
  floor.register(wheelGame);
  floor.register(pokerGame);
  floor.register(telnetGame);
}
