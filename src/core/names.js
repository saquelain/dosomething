// Names for the rivers on a finished sheet. All invented from common words.

import { Rng } from './rng.js';

const FIRST = [
  'Alder', 'Amber', 'Ash', 'Badger', 'Barley', 'Birch', 'Bitter', 'Black', 'Bracken', 'Bramble', 'Broken', 'Clay',
  'Cold', 'Copper', 'Crane', 'Crooked', 'Curlew', 'Dipper', 'Dry', 'Eel', 'Elder', 'Elm', 'Fallow', 'Fern', 'Flint',
  'Fox', 'Garnet', 'Goose', 'Gravel', 'Grey', 'Hare', 'Hazel', 'Heron', 'Hollow', 'Iron', 'Juniper', 'Kestrel',
  'Kettle', 'Lantern', 'Lark', 'Larch', 'Little', 'Long', 'Lost', 'Marl', 'Marten', 'Mill', 'Minnow', 'Moss', 'Mule',
  'Nettle', 'Oat', 'Otter', 'Owl', 'Pebble', 'Pine', 'Plover', 'Quartz', 'Quiet', 'Raven', 'Red', 'Reed', 'Rook',
  'Rowan', 'Rush', 'Salt', 'Sedge', 'Shale', 'Silver', 'Slate', 'Snipe', 'Sorrel', 'Stone', 'Swallow', 'Sweet',
  'Teal', 'Thistle', 'Thorn', 'Trout', 'Vole', 'Wether', 'White', 'Willow', 'Winter', 'Wren', 'Yarrow',
];
const LAST = [
  'bank', 'bourne', 'dale', 'fall', 'field', 'ford', 'gate', 'head', 'hollow', 'march', 'mead', 'mere', 'moor',
  'ridge', 'shaw', 'side', 'stead', 'ton', 'wash', 'water', 'well', 'wick', 'wood',
];

/**
 * One name per river, biggest first in standing: rivers, then creeks, then
 * brooks, by how much of the board they drain.
 */
export function riverNames(seed, sizes, cells) {
  const rng = new Rng(`names/${seed}`);
  const used = new Set();
  return sizes.map((size) => {
    let first;
    do first = rng.pick(FIRST); while (used.has(first));
    used.add(first);
    let stem = first;
    if (rng.chance(1, 3)) {
      const last = rng.pick(LAST);
      // Keep joins that read as one word: no doubled letters across the seam.
      if (first[first.length - 1] !== last[0]) stem = first + last;
    }
    const share = size / cells;
    const kind = share > 0.45 ? 'River' : share > 0.18 ? rng.pick(['Creek', 'Water']) : rng.pick(['Brook', 'Run', 'Beck']);
    return stem.endsWith('water') && kind === 'Water' ? `${stem} Creek` : `${stem} ${kind}`;
  });
}
