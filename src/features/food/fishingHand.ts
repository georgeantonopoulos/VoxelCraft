import { Line } from './fishing';

/** The line of the player. `use` is what the button does; FishingLine puts it there. */
export const fishing = {
  line: new Line(),
  use: (): void => {},
  out: (): boolean => fishing.line.state !== 'in',
};
