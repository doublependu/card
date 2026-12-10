import { makeConfig } from '@card/shared/vite.js';

export default makeConfig({
  id: 'shengji',
  title: 'Tractor',
  pinyin: 'Shengji',
  chinese: '升级',
  // All three name this two-deck game (Pagat, Wikipedia); 升级 ("level up") also names the whole family
  aka: [{ name: 'Tuolaji', chinese: '拖拉机' }, { name: 'Shengji', chinese: '升级' }, { name: '80 Points', chinese: '八十分' }],
  tagline: 'Trumps, points and levels with a partner',
  accent: '#b8862b',
  port: 5207
});
