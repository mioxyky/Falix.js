import { randomUUID } from 'node:crypto';

const MAX_LENGTH = 200_000;

/** Journal en mémoire, lisible par morceaux grâce à un curseur. */
export class LogBuffer {
  #epoch = randomUUID().slice(0, 8);
  #text = '';
  #start = 0;

  append(value) {
    this.#text += value;
    const excess = this.#text.length - MAX_LENGTH;
    if (excess > 0) {
      this.#text = this.#text.slice(excess);
      this.#start += excess;
    }
  }

  /** Renvoie ce qui suit `cursor`, ou tout le journal si le curseur est périmé. */
  read(cursor) {
    const [epoch, offset] = String(cursor || '').split(':');
    const end = this.#start + this.#text.length;
    const position = Number(offset);
    const valid = epoch === this.#epoch && position >= this.#start && position <= end;
    return {
      text: valid ? this.#text.slice(position - this.#start) : this.#text,
      cursor: `${this.#epoch}:${end}`,
      reset: !valid
    };
  }
}
