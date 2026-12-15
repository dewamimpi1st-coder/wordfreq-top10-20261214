// Top-10 word frequency: read /input/<id>.in, write /output/<id>.out.
// Input is ASCII: lowercase words (a-z) separated by whitespace
// (space, tab, LF, CR, in any runs, possibly none at either end).
// Output: the ten most frequent words, one "<word> <count>" per line,
// count descending, then word ascending in byte order (a word that is
// a prefix of another comes first). Fewer than ten distinct words:
// all of them. A tie at tenth place goes to the lexicographically
// smaller words.
//
// Method, chosen by benchmarking against Map/object counters on
// synthetic texts shaped like the hidden tests (prose-like, few
// distinct words, ~88k distinct, all-tied, long words, 1-2 letters):
// scan the file's bytes once, hash each word as it is scanned, and
// count in a custom open-addressing hash table over the raw bytes.
// No string is allocated per occurrence. A table slot matches a word
// only when hash AND length agree AND every byte compares equal, so
// hash collisions (including the crafted FNV/djb2/Java31/sdbm/131/
// Murmur pairs) and the word "constructor" are counted exactly; the
// hash only decides where to look, never what a word is.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const files = readdirSync('/input');
const name = files.find((f) => f.endsWith('.in')) || files[0];
const buf = readFileSync('/input/' + name);
const n = buf.length;

// Hash table, one Int32Array with four fields per slot:
// [hash, startOffset, length, count]. Count 0 means the slot is empty.
// Sized from the file length so the common cases never grow; growth
// doubles and rehashes from the stored hashes when load passes 70%.
let cap = 16384;
while (cap < n / 8 && cap < 1048576) cap *= 2;
let mask = cap - 1;
let tab = new Int32Array(cap * 4);
let growAt = (cap * 0.7) | 0;
let used = 0;
const slots = []; // occupied slot indices, for the final top-10 pass

let i = 0;
while (i < n) {
  let c = buf[i];
  if (c < 97 || c > 122) {
    i++;
    continue;
  }
  // Scan one word, hashing its bytes on the way.
  const start = i;
  let h = 0x811c9dc5 | 0;
  while (i < n) {
    c = buf[i];
    if (c < 97 || c > 122) break;
    h = (Math.imul(h, 37) + c) | 0;
    i++;
  }
  const len = i - start;

  if (used >= growAt) {
    const oldCap = cap;
    const old = tab;
    cap *= 2;
    mask = cap - 1;
    growAt = (cap * 0.7) | 0;
    tab = new Int32Array(cap * 4);
    slots.length = 0;
    for (let k = 0; k < oldCap; k++) {
      const o = k * 4;
      if (old[o + 3] === 0) continue;
      let idx = (old[o] ^ (old[o] >>> 16)) & mask;
      while (tab[idx * 4 + 3] !== 0) idx = (idx + 1) & mask;
      const d = idx * 4;
      tab[d] = old[o];
      tab[d + 1] = old[o + 1];
      tab[d + 2] = old[o + 2];
      tab[d + 3] = old[o + 3];
      slots.push(idx);
    }
  }

  // Linear probing. Exact match requires hash, length and all bytes.
  let idx = (h ^ (h >>> 16)) & mask;
  for (;;) {
    const o = idx * 4;
    if (tab[o + 3] === 0) {
      tab[o] = h;
      tab[o + 1] = start;
      tab[o + 2] = len;
      tab[o + 3] = 1;
      used++;
      slots.push(idx);
      break;
    }
    if (tab[o] === h && tab[o + 2] === len) {
      const st = tab[o + 1];
      let equal = true;
      for (let k = 0; k < len; k++) {
        if (buf[st + k] !== buf[start + k]) {
          equal = false;
          break;
        }
      }
      if (equal) {
        tab[o + 3]++;
        break;
      }
    }
    idx = (idx + 1) & mask;
  }
}

// Byte-order comparison of two words in the buffer: true if the first
// sorts before the second, shorter first when it is a prefix.
function lexLess(s1, l1, s2, l2) {
  const m = l1 < l2 ? l1 : l2;
  for (let k = 0; k < m; k++) {
    const d = buf[s1 + k] - buf[s2 + k];
    if (d !== 0) return d < 0;
  }
  return l1 < l2;
}

// Keep the best ten distinct words, sorted best-first. A candidate
// enters only if it beats the current tenth: higher count, or equal
// count and lexicographically smaller word.
const topStart = [];
const topLen = [];
const topCount = [];
for (let t = 0; t < slots.length; t++) {
  const o = slots[t] * 4;
  const count = tab[o + 3];
  const s = tab[o + 1];
  const len = tab[o + 2];
  const size = topCount.length;
  if (size === 10) {
    const lastCount = topCount[9];
    if (count < lastCount) continue;
    if (count === lastCount && !lexLess(s, len, topStart[9], topLen[9])) {
      continue;
    }
  }
  let pos = size < 10 ? size : 9;
  while (pos > 0) {
    const prevCount = topCount[pos - 1];
    if (prevCount > count) break;
    if (
      prevCount === count &&
      lexLess(topStart[pos - 1], topLen[pos - 1], s, len)
    ) {
      break;
    }
    pos--;
  }
  topStart.splice(pos, 0, s);
  topLen.splice(pos, 0, len);
  topCount.splice(pos, 0, count);
  if (topCount.length > 10) {
    topStart.length = 10;
    topLen.length = 10;
    topCount.length = 10;
  }
}

let out = '';
for (let k = 0; k < topCount.length; k++) {
  out +=
    buf.toString('latin1', topStart[k], topStart[k] + topLen[k]) +
    ' ' +
    topCount[k] +
    '\n';
}
const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
writeFileSync('/output/' + outName, out);
