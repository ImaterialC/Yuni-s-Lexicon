'use strict';
const get = id => document.getElementById(id);
const {rows, source, policy} = JSON.parse(get('data').textContent);
const sections = {
  all:'All', characters:'Characters', groups:'Group units', names:'Linked names',
  story:'NPCs & Story', nicknames:'Nicknames', guilds:'Guilds',
  locations:'Locations', terms:'Terms', variants:'Variant terms'
};
const byId = new Map(rows.map(row => [row.id, row]));
const related = new Map(rows.map(row => [row.id, new Set(row.links)]));
for (const row of rows) for (const id of row.links) related.get(id).add(row.id);
const normalize = value => value.normalize('NFKC').toLowerCase().replace(/\s/g, '');
const index = new Map(rows.map(row => [row.id, [
  row.id, row.unit, row.jp, row.en, row.address, row.speaker_hint, row.target_hint, row.plural_en,
  ...row.aliases, ...row.avoid, ...row.links.flatMap(id => [byId.get(id).jp, byId.get(id).en])
].filter(Boolean).map(value => normalize(String(value)))]));
const palette = [['#d9cef3','#684996'],['#f6cdd6','#9c455e'],['#bcdfee','#2a648a'],
  ['#bce5d9','#26695d'],['#f1dbac','#926122'],['#c9d6f4','#425f99']];
const limit = 40;
let section = 'characters', page = 0, cards = false;
const opened = new Set();
const query = get('query');
const small = matchMedia('(max-width:760px)');

function node(tag, style = '', value = '') {
  const el = document.createElement(tag);
  el.className = style;
  el.textContent = value;
  return el;
}
function detail(row) {
  const box = node('div','detail');
  function line(label, value) {
    if (!value) return;
    const p = node('p');
    p.append(node('strong','',label), value);
    box.append(p);
  }
  line('Section', sections[row.section]);
  if (row.subtype) line('Usage',row.subtype.replaceAll('_',' '));
  line('Aliases',row.aliases.join(' · '));
  line('Calls Yuuki',row.address);
  line('Speaker hint',row.speaker_hint);
  line('Target hint',row.target_hint);
  line('Plural',row.plural_en);
  for (const id of related.get(row.id)) {
    const entry = byId.get(id);
    const link = node('a','member',entry.jp + ' · ' + entry.en + ' ↗');
    link.href = '#entry-' + id;
    line(entry.subtype?.startsWith('real_world_') ? 'Real name' : sections[entry.section],link);
  }
  const link = node('a','','Link to this entry ↗');
  link.href = '#entry-' + row.id;
  box.append(link);
  return box;
}
function entry(row) {
  const article = node('article');
  article.id = 'entry-' + row.id;
  const header = node('div','row columns');
  const identity = node('div','identity');
  const portrait = node('span','portrait',Array.from(row.en)[0].toUpperCase());
  const [wash,letter] = palette[row.id % palette.length];
  portrait.style.setProperty('--wash',wash);
  portrait.style.setProperty('--letter',letter);
  portrait.setAttribute('aria-hidden','true');
  if (row.portrait) {
    const image = new Image();
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.onload = () => portrait.classList.add('artwork');
    image.onerror = () => {
      portrait.classList.remove('artwork');
      image.remove();
    };
    portrait.append(image);
    image.src = row.portrait;
  }
  const name = node('div');
  const jp = node('strong','',row.jp);
  jp.lang = 'ja';
  name.append(jp,node('small','','#' + row.id + (row.unit ? ' · Unit ' + row.unit : ' · ' + sections[row.section])));
  identity.append(portrait,name);
  header.append(identity);
  function field(label, style, value) {
    const cell = node('div','field ' + style);
    cell.append(node('span','cell-label',label),node('span','',value));
    header.append(cell);
  }
  field('Fan Translation','fan',row.en);
  field('Official Global','unknown','—');
  field('Other Avoid','avoid',row.avoid.join(', ') || '—');
  const toggle = node('button','expand','⌄');
  toggle.setAttribute('aria-label','Details for ' + row.en);
  toggle.setAttribute('aria-controls','details-' + row.id);
  header.append(toggle);
  const panel = detail(row);
  panel.id = 'details-' + row.id;
  function expand(show) {
    panel.hidden = !show;
    article.classList.toggle('open',show);
    toggle.setAttribute('aria-expanded',String(show));
    if (show) opened.add(row.id);
    else opened.delete(row.id);
  }
  header.onclick = () => expand(panel.hidden);
  expand(opened.has(row.id));
  article.append(header,panel);
  return article;
}
function render() {
  const term = normalize(query.value).replace(/^#(?=\d+$)/,'');
  const order = get('order').value;
  const matches = rows.filter(row => (section === 'all' || section === row.section) &&
    index.get(row.id).some(value => value.includes(term)));
  const collator = new Intl.Collator(order === 'jp' ? 'ja' : 'en',{numeric:true});
  matches.sort((a,b) => {
    const exact = Number(index.get(b.id).includes(term)) - Number(index.get(a.id).includes(term));
    return exact || collator.compare(a[order],b[order]) || a.id - b.id;
  });
  for (const button of get('tabs').children) button.setAttribute('aria-pressed',String(button.value === section));
  get('count').textContent = matches.length.toLocaleString('en') + ' results';
  get('catalog').hidden = !matches.length;
  get('empty').hidden = !!matches.length;
  get('entries').replaceChildren(...matches.slice(page * limit,(page + 1) * limit).map(entry));
  get('pager').hidden = matches.length <= limit;
  get('position').textContent = (page + 1) + ' / ' + Math.ceil(matches.length / limit);
  get('prev').disabled = page === 0;
  get('next').disabled = (page + 1) * limit >= matches.length;
}
function select(key) {
  section = key;
  page = 0;
  render();
}
function followLink() {
  const row = byId.get(Number(location.hash.match(/^#entry-(\d+)$/)?.[1]));
  if (!row) return;
  query.value = row.id;
  opened.add(row.id);
  select(row.section);
  get('entry-' + row.id).querySelector('button').focus();
}
for (const [key,label] of Object.entries(sections)) {
  const button = node('button','',label);
  button.value = key;
  button.append(node('span','',key === 'all' ? rows.length : rows.filter(row => row.section === key).length));
  button.onclick = () => select(key);
  get('tabs').append(button);
}
function layout() {
  get('catalog').classList.toggle('grid',cards || small.matches);
  get('rows').setAttribute('aria-pressed',String(!cards));
  get('cards').setAttribute('aria-pressed',String(cards));
}
get('rows').onclick = () => { cards = false; layout(); };
get('cards').onclick = () => { cards = true; layout(); };
small.addEventListener('change', layout);
get('theme').onclick = () => get('theme').setAttribute('aria-pressed',String(document.documentElement.classList.toggle('dark')));
get('guide').onclick = () => document.querySelector('dialog').showModal();
for (const line of policy) get('policy').append(node('li','',line));
get('source').href = 'https://github.com/ImaterialC/PriconneRe-TL/tree/' + source + '/docs/glossary';
get('source').textContent = 'PriconneRe-TL · v4 · ' + source.slice(0,8) + ' ↗';
get('total').textContent = rows.length + ' entries';
query.oninput = get('order').onchange = () => select(section);
get('reset').onclick = () => { query.value = ''; select(section); query.focus(); };
get('showall').onclick = () => { if (section === 'all') query.value = ''; select('all'); };
for (const [id,delta] of [['prev',-1],['next',1]]) get(id).onclick = () => {
  page += delta;
  render();
  get('tabs').scrollIntoView();
};
document.addEventListener('keydown',event => {
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey &&
      !document.querySelector('dialog').open && event.target !== query) {
    event.preventDefault();
    query.select();
    query.focus();
  }
});
window.addEventListener('hashchange',followLink);
layout();
render();
followLink();
