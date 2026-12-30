'use strict';

const get = id => document.getElementById(id);
const data = JSON.parse(get('data').textContent);
const translations = new Map(Object.entries(data.translations));
const profileFallback = new Map(Object.entries(data.profileFallback));
const characters = new Map(data.characters.map(c => [c.id,c]));
const units = new Map(data.units.map(u => [u.id,u]));
const alternates = data.units.filter(u => u.kind !== 'reference');
const raceTerms = data.terms.filter(term => term.subtype === 'race');
const baseUrl = 'https://github.com/ImaterialC/PriconneRe-TL/blob/' + data.source +
            '/docs/glossary/';
for (const c of characters.values()) c.cards = [units.get(c.reference)];
for (const u of alternates) {
  const members = u.members.map(id => characters.get(id));
  if (u.kind === 'group') u.en = members.map(c => c.en).join(' & ');
  for (const c of members) c.cards.push(u);
}

function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

function normalize(text) {
  return String(text).normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'")
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/\s+/g, ' ').trim();
}


function japanese(tag, text, style = '') {
  const el = node(tag, style, text.replace(/\\n/g, '\n'));
  el.lang = 'ja';
  return el;
}

function action(label, click, style = '') {
  const button = node('button', style, label);
  button.addEventListener('click',click);
  return button;
}

function labels(c) {
  return [c.jp,c.en,c.id,...(c.aliases_jp || []),...(c.avoid || [])];
}

function linkedNames(c) {
  return [...c.dbNames,...c.related.flatMap(labels)];
}

function uniqueNames(values) {
  const mapped = new Map();
  for (const value of values) {
    if (!value || /^[-ー]+$/.test(value)) continue;
    const key = normalize(value).replace(/\s/g,'');
    if (!mapped.has(key)) mapped.set(key,value);
  }
  return [...mapped.values()];
}

function background(u) {
  const p = u.profile;
  return uniqueNames([p.background_name,p.unlock_name]).filter(name => normalize(name) !== normalize(u.jp));
}

function realNames(c) {
  const names = uniqueNames([...c.dbNames,...background(units.get(c.reference))]);
  return names.filter(name => normalize(name) !== normalize(c.jp));
}

function givenNames(c) {
  return (c.related || []).filter(alias => alias.subtype?.startsWith('real_world_') ||
    [1178,1179].includes(alias.id) || c.dbNames?.includes(alias.jp));
}

// A costume shares its character's biography. Never borrow a member's
// biography for a group, or another unit's battle description or skills.
function resolveProfile(u) {
  const owner = u.kind === 'group' ? null : characters.get(u.glossary);
  const base = owner ? units.get(owner.reference) : u;
  const p = {...u.profile};
  const usable = value => value != null && !/^(?:[-ー]+|test|[?？]+)?$/i.test(String(value).trim());
  const shared = [];
  for (const key of ['catch_copy','self_text','voice','guild','race','age','blood_type',
                     'height','weight','favorite']) {
    if (!usable(p[key])) p[key] = usable(base.profile[key]) ? base.profile[key] : '';
    if (base !== u && p[key] && p[key] === base.profile[key]) shared.push(key);
  }
  if (!usable(p.birth_month) || !usable(p.birth_day)) {
    p.birth_month = base.profile.birth_month;
    p.birth_day = base.profile.birth_day;
  }
  return {p,owner,base,shared};
}

function searchable(values) {
  return values.filter(Boolean).map(v => normalize(v).replace(/\s/g,''));
}

function unitTerms(u) {
  const {p,owner} = resolveProfile(u);
  const facts = [...(owner ? realNames(owner) : []),p.voice,p.guild,p.race,p.favorite,
    p.catch_copy,p.self_text,p.comment];
  return {unit:u, direct:searchable([u.id,u.glossary,u.jp,u.en,p.kana]),
    related:searchable(facts.flatMap(v => [v,(translations.get(v) || profileFallback.get(v))?.[0]])),
    family:searchable(u.members.flatMap(id => {
        const c = characters.get(id);
        return [...labels(c),...linkedNames(c)];
      })),
    skills:u.skills.map(([,id]) => {
      const name = data.skills[id][0];
      return {id,terms:searchable([id,name,translations.get(name)?.[0]])};
    })};
}

const unitIndex = new Map(data.units.map(u => [u.id, unitTerms(u)]));
const audit = createAudit(data.audit);
const indexes = {
  characters: data.characters.map(c => ({entry:c, direct:searchable(labels(c)),
    related:searchable([...linkedNames(c),audit.searchText(c.id)]), cards:c.cards.map(u => unitIndex.get(u.id))})),
  alternates: alternates.map(u => ({entry:u, direct:[],related:[],cards:[unitIndex.get(u.id)]}))
};
const filters = {
  characters: [
    ['all','All characters',() => true],
    ['variants','With variants',c => c.cards.length > 1],
    ['group','In a group',c => c.cards.some(u => u.kind === 'group')],
    ['alias','Real / alias',c => c.related.length || c.aliases_jp?.length || c.dbNames.length ||
      c.cards.some(u => u.kind !== 'group' && background(u).length)],
    ['real','Real name',c => realNames(c).length || givenNames(c).length],
    ['avoid','With avoid',c => c.avoid?.length]
  ],
  alternates: [
    ['all','All units',() => true],
    ['variant','Individual units',u => u.kind === 'variant'],
    ['group','Groups',u => u.kind === 'group']
  ]
};

for (const key of ['story','locations','terms']) {
  indexes[key] = data[key].map(entry => ({
    entry,direct:searchable(labels(entry)),related:searchable([...(entry.related || []).flatMap(labels),audit.searchText(entry.id)]),cards:[]
  }));
  filters[key] = [['all','All entries',() => true],['avoid','With avoid',c => c.avoid?.length]];
}
filters.story.push(['npc','NPCs only',c => c.subtype === 'npc_name']);
filters.story.push(['art','With portrait',c => data.icons.story[c.id]],
  ['missing','Needs portrait',c => !data.icons.story[c.id]]);

function findMatch(item, term) {
  let best = {rank:Infinity,unit:item.cards[0]?.unit,section:'Profile'};
  if (!term) return {...best,rank:0};
  const exact = /^\d+$/.test(term);
  function compare(values, priority, unit, section = 'Profile', skillId) {
    const rank = values.includes(term) ? priority :
      (!exact && values.some(v => v.includes(term)) ? priority + 4 : Infinity);
    if (rank < best.rank) best = {rank,unit,section,skillId};
  }
  compare(item.direct,0,best.unit);
  compare(item.related,1,best.unit);
  for (const {unit,direct,related,family,skills} of item.cards) {
    // A partial member name should not bring every teammate into Characters.
    if (mode === 'alternates' || unit.kind !== 'group' || direct.includes(term)) {
      compare(direct,1,unit);
    }
    if (mode === 'alternates' || unit.kind !== 'group' || related.includes(term)) {
      compare(related,2,unit);
    }
    if (mode === 'alternates') compare(family,2,unit);
    for (const skill of skills) compare(skill.terms,2,unit,'Skills',skill.id);
  }
  return best;
}

const en = new Intl.Collator('en', {sensitivity:'base'});
const jp = new Intl.Collator('ja');
const orders = {
  id: (a,b) => (a.reference || a.id) - (b.reference || b.id),
  en: (a,b) => en.compare(a.en,b.en),
  reverse: (a,b) => en.compare(b.en,a.en),
  jp: (a,b) => jp.compare(a.jp,b.jp)
};
const palette = [
  ['#d9cef3','#684996'], ['#f6cdd6','#9c455e'], ['#bcdfee','#2a648a'],
  ['#bce5d9','#26695d'], ['#f1dbac','#926122'], ['#c9d6f4','#425f99']
];
const query = get('query');
const filter = get('filter');
const order = get('order');
const opened = new Set();

function field(label, style, value) {
  const cell = node('div', 'field ' + style);
  cell.append(node('span', 'cell-label', label), value);
  return cell;
}

let mode = 'characters';

function changeMode(next) {
  mode = next;
  opened.clear();
  for (const key of Object.keys(filters)) {
    const button = get(key);
    button.setAttribute('aria-pressed', String(key === mode));
    button.querySelector('span').textContent = indexes[key].length;
  }
  const auditing = mode === 'audit';
  get('audit').setAttribute('aria-pressed',String(auditing));
  get('auditView').hidden = !auditing;
  for (const tool of [filter.parentNode,order.parentNode,document.querySelector('.views'),
      document.querySelector('.poll-note')]) tool.hidden = auditing;
  query.placeholder = auditing ? 'Search glossary fields, names, notes or IDs…' : 'Search names, units, skills or IDs…';
  query.setAttribute('aria-label',query.placeholder);
  if (auditing) {
    audit.select('all');
    return;
  }
  filter.replaceChildren(...filters[mode].map(([key,label]) => new Option(label,key)));
  const headers = mode === 'alternates' ?
    ['Suggest on character','',''] : ['Official Global','Other Avoid',mode === 'characters' ? 'Community' : ''];
  get('fourth').hidden = mode === 'alternates';
  get('fifth').hidden = mode !== 'characters';
  get('catalog').classList.toggle('readonly',mode !== 'characters' && mode !== 'alternates');
  const domain = {story:'characters',alternates:'units'}[mode] || mode;
  get('source').href = baseUrl + domain + '.json';
  order.options[0].textContent = ['characters','alternates'].includes(mode) ? 'Unit ID' : 'Glossary ID';
  ['third','fourth','fifth'].forEach((key,i) => get(key).textContent = headers[i]);
  get('catalog').classList.toggle('alternate',mode === 'alternates');
  render();
}

function seeCharacter(id, suggest = false) {
  query.value = '#' + id;
  changeMode('characters');
  const button = get('toggle-' + id);
  const article = button.closest('article');
  if (suggest) {
    article.querySelector('.suggest').click();
    article.querySelector('.suggestion').scrollIntoView({block:'center'});
  } else {
    button.click();
    button.focus({preventScroll:true});
    article.scrollIntoView({block:'start'});
  }
}

function portrait(entry, id, group = 'unit') {
  const badge = node('span','portrait',Array.from(entry.en || '✦')[0].toUpperCase());
  const [wash,letter] = palette[(entry.id - 1) % palette.length];
  badge.style.setProperty('--wash',wash);
  badge.style.setProperty('--letter',letter);
  badge.setAttribute('aria-hidden','true');
  const source = data.icons[group][id];
  if (source) {
    const img = node('img');
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('load',() => badge.classList.add('artwork'));
    img.addEventListener('error',() => img.remove());
    img.src = source;
    badge.append(img);
  }
  return badge;
}

function namePanel(c, panel) {
  const real = node('div','related');
  const aliases = node('div','related');
  const names = c.reference ? realNames(c) : (c.dbNames || []);
  const given = givenNames(c);
  for (const jp of names) {
    if (jp !== c.jp && !c.related.some(r => r.jp === jp)) real.append(japanese('span',jp,'tag'));
  }
  for (const jp of c.aliases_jp || []) aliases.append(japanese('span',jp,'tag'));
  for (const alias of c.related || []) {
    const container = given.includes(alias) ? real : aliases;
    const item = node('div','alias');
    item.append(japanese('span',alias.jp),node('small','','#' + alias.id),candidate(alias,alias.en));
    for (const other of alias.avoid || []) item.append(node('small','','Avoid'),candidate(alias,other));
    container.append(item);
  }
  for (const [label,group] of [['Real Name',real],['Aliases',aliases]]) {
    if (group.childElementCount) {
      group.prepend(node('b','',label));
      panel.append(group);
    }
  }
}

function masterText(tag, original, showOriginal, profileField = false) {
  if (!original) return node(tag,'','—');
  const translation = translations.get(original) || (profileField && profileFallback.get(original));
  if (!showOriginal && translation) {
    const el = node(tag,'master-text',translation[0]);
    el.lang = 'en';
    el.title = translation[1];
    return el;
  }
  const el = japanese(tag,original,'master-text');
  if (!showOriginal && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(original)) {
    const badge = node('span','jp-fallback','JP');
    badge.lang = 'en';
    badge.title = 'Original Japanese · No unique local TXT match';
    badge.setAttribute('aria-label',badge.title);
    el.prepend(badge);
  }
  return el;
}

function profile(u, showOriginal) {
  const {p,owner,base,shared} = resolveProfile(u);
  const area = node('div','bio');
  const story = node('div','story');
  function passage(key, title, tag) {
    if (!p[key]) return;
    const block = node('div','profile-passage');
    const label = node('small','profile-label',title);
    const source = shared.includes(key) ? base : u;
    if (source !== u) label.append(node('span','shared-by',source.en));
    label.title = (key === 'comment' ? 'unit_data.' : 'unit_profile.') + key + ' · #' + source.id;
    block.append(label,masterText(tag,p[key],showOriginal,true));
    story.append(block);
  }
  passage('catch_copy','Story headline','strong');
  passage('self_text','Character quote','blockquote');
  passage('comment','Battle description','p');
  const facts = node('dl','facts');
  function fact(label, value, suffix = '', translated) {
    if (!value || value === '-') return;
    const item = node('div');
    const amount = /^\d+(\.\d+)?$/.test(value) ? value + suffix : String(value);
    const render = (tag,text) => /[・\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)
      ? masterText(tag,text,showOriginal,true) : node(tag,'',text);
    const dd = translated && !showOriginal ? node('dd','',translated.en) : render('dd',amount);
    if (translated) dd.title = 'Glossary #' + translated.id + ' · ' + translated.jp;
    item.append(render('dt',label),dd);
    facts.append(item);
  }
  if (owner) {
    const names = realNames(owner);
    const given = givenNames(owner);
    for (const name of names) fact('Real Name',name,'',given.find(a => a.jp === name));
    for (const alias of given) {
      if (!names.includes(alias.jp)) fact('Given name',alias.jp,'',alias);
    }
  }
  if (p.overrides) {
    for (const [label,value] of p.overrides) fact(label,value);
  } else {
    fact('Guild',p.guild);
    fact('Voice',p.voice);
    const races = raceTerms.filter(term => term.jp === p.race);
    const useGlossary = !translations.has(p.race) && !profileFallback.has(p.race) && races.length === 1;
    fact('Race',p.race,'',useGlossary ? races[0] : null);
    fact('Age',p.age);
    if (p.birth_month && p.birth_day && p.birth_month !== '-' && p.birth_day !== '-') {
      const month = Number(p.birth_month);
      const day = Number(p.birth_day);
      const date = month && day ? new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric'})
        .format(new Date(2000,month - 1,day)) : '?';
      fact('Birthday',showOriginal ? p.birth_month + '月' + p.birth_day + '日' : date);
    }
    fact('Blood type',p.blood_type);
    fact('Height',p.height,' cm');
    fact('Weight',p.weight,' kg');
    fact('Interests',p.favorite);
  }
  fact('Position',p.search_area_width);
  area.append(story,facts);
  return area;
}

function skillChains(u) {
  const chains = new Map();
  for (const stage of u.skills) {
    const family = stage[0].replace(/_(?:evolution|revolution)/,'');
    if (!chains.has(family)) chains.set(family,[]);
    chains.get(family).push(stage);
  }
  return chains;
}

function skillEffects(u, slot, showOriginal) {
  const box = node('div','effects');
  const effect = data.effects[u.effects?.[slot]];
  box.append(node('small','','Skill effects'));
  if (!effect) {
    box.append(node('p','effect-note','No matching effect data in this snapshot.'));
    return box;
  }
  const translated = !showOriginal && effect.en;
  const text = translated || effect.jp.join('\n');
  const body = node('div','master-text');
  body.lang = translated ? 'en' : 'ja';
  if (translated) body.title = effect.source;
  else if (!showOriginal) body.append(node('span','jp-fallback','JP'));
  for (const part of text.split(/(\{\d+\})/)) {
    if (/^\{\d+\}$/.test(part)) {
      const field = node('span','effect-value',part);
      field.title = 'Value supplied in battle';
      body.append(field);
    } else body.append(part);
  }
  box.append(body);
  if (translated && effect.shared) {
    box.append(node('p','effect-note','Shared effect text · Conflicting details omitted.'));
  }
  return box;
}

function skillList(u, showOriginal, choices, matchId) {
  const list = node('div','skills');
  if (u.effects) {
    const legend = node('div','skill-legend effect-note');
    legend.append(node('span','effect-value','{1}'),' Values in braces are supplied in battle.');
    list.append(legend);
  }
  for (const [family,stages] of skillChains(u)) {
    const key = u.id + '/' + family;
    const label = family.replace('sp_','Special ').replace('union_burst','Union Burst')
      .replace('main_skill_','Skill ').replace('ex_skill_1','EX Skill').replace('skill_','Skill ');
    const tile = node('div','skill');
    const heading = node('div','skill-head');
    const art = node('div');
    const title = node('div');
    const meta = node('small');
    const path = node('div','skill-path');
    const info = node('div');
    const buttons = [];
    function select(index) {
      const [slot,id] = stages[index];
      const [,description,iconId] = data.skills[id];
      choices.set(key,index);
      meta.textContent = label + ' · #' + id;
      art.replaceChildren(portrait({id,en:'✦'},iconId,'skill'));
      buttons.forEach((button,i) => button.setAttribute('aria-pressed',String(i === index)));
      info.replaceChildren(masterText('p',description,showOriginal),skillEffects(u,slot,showOriginal));
    }
    if (stages.length === 1) {
      path.append(masterText('strong',data.skills[stages[0][1]][0],showOriginal));
    } else {
      path.setAttribute('role','group');
      path.setAttribute('aria-label',label + ' evolution');
      stages.forEach(([,id],i) => {
        const step = node('span','skill-step');
        if (i) {
          const arrow = node('span','stage-arrow','→');
          arrow.setAttribute('aria-hidden','true');
          step.append(arrow);
        }
        const button = action('',() => select(i),'stage');
        button.append(masterText('span',data.skills[id][0],showOriginal));
        buttons.push(button);
        step.append(button);
        path.append(step);
      });
    }
    title.append(meta,path);
    heading.append(art,title);
    tile.append(heading,info);
    select(choices.get(key) ?? Math.max(0,stages.findIndex(([,id]) => id === matchId)));
    list.append(tile);
  }
  if (!u.skills.length) list.append(node('p','','No skill slots in this snapshot.'));
  return list;
}

function details(entry, match) {
  const panel = node('section','detail');
  panel.id = 'detail-' + entry.id;
  panel.setAttribute('aria-label','Details for ' + entry.en);
  if (!entry.kind && !entry.reference) {
    namePanel(entry,panel);
    panel.append(audit.entry(entry.id));
    if (mode === 'story') {
      const [source,art,story,turns] = entry.artSource || [];
      let caption = 'Initials · No matching portrait in this export.';
      if (source === 'story') {
        caption = 'CDN · Story portrait #' + art + ' · Inferred from ' + turns +
          ' matching speaker turns · Example story #' + story;
      } else if (source) {
        caption = 'CDN · ' + source + ' · Unit #' + art + ' · Exact Japanese name';
      } else if (entry.artAmbiguous) {
        caption = 'Initials · ' + entry.artAmbiguous + ' different portraits need review.';
      }
      panel.append(node('small','art-source',caption));
    }
    const source = node('a','','View glossary source');
    source.href = get('source').href;
    source.target = '_blank';
    source.rel = 'noopener';
    source.append(icon('link'));
    panel.append(source);
    return panel;
  }
  const picker = node('div','picker');
  const heading = node('div','unit-head');
  const tabs = node('div','switcher');
  const content = node('div');
  const choices = new Map();
  let showOriginal = false;
  const language = node('span');
  const compare = action('',() => {
    showOriginal = !showOriginal;
    showContent();
  },'compare');
  compare.append(icon('compare-icon'),language);
  let selected = match.unit;
  let section = entry.reference && match.unit.id === entry.reference && match.section !== 'Skills'
    ? 'Glossary' : match.section;

  function showContent() {
    compare.hidden = section === 'Glossary';
    language.textContent = showOriginal ? 'Original JP' : 'Fan Translation';
    compare.title = showOriginal ? 'Switch to Fan Translation' : 'Switch to original Japanese';
    compare.setAttribute('aria-label',language.textContent + ' · ' + compare.title);
    content.replaceChildren(section === 'Glossary' ? audit.entry(entry.id)
      : section === 'Skills' ? skillList(selected,showOriginal,choices,match.skillId) : profile(selected,showOriginal));
  }

  function show() {
    const u = selected;
    const p = u.profile;
    const title = node('div','unit-title');
    title.append(node('h3','',u.en),japanese('span',u.jp + '  ·  #' + u.id));
    const stats = node('div','related');
    const type = ({1:'Physical',2:'Magic'})[p.atk_type];
    if (type) stats.append(node('span','tag',type));
    if (p.rarity) stats.append(node('span','tag','★ ' + p.rarity));
    if (entry.kind || u.kind === 'group') {
      for (const id of u.members) {
        if (entry.id === id) continue;
        stats.append(action(characters.get(id).en + ' ↗',() => seeCharacter(id),'member'));
      }
    }
    const label = node('div','unit-label');
    label.append(portrait(u,u.id),title);
    heading.replaceChildren(label,stats);
    for (const button of picker.children) {
      button.setAttribute('aria-pressed',String(button.value === String(u.id)));
    }
    for (const button of tabs.children) {
      if (button === compare) continue;
      button.setAttribute('aria-pressed',String(button.value === section));
      button.textContent = button.value === 'Skills' ? 'Skills · ' + skillChains(u).size : button.value;
    }
    showContent();
  }

  if (!entry.kind) {
    namePanel(entry,panel);
    if (entry.cards.length > 1) {
      for (const card of entry.cards) {
        const button = action(card.en,() => {
          selected = card;
          if (section === 'Glossary') section = 'Profile';
          show();
        });
        button.prepend(portrait(card,card.id));
        button.value = card.id;
        button.title = card.jp + ' · #' + card.id;
        picker.append(button);
      }
      panel.append(picker);
    }
  }
  const sections = entry.kind ? ['Profile','Skills'] : ['Glossary','Profile','Skills'];
  for (const label of sections) {
    const button = action(label,() => {
      section = label;
      if (label === 'Glossary') selected = units.get(entry.reference);
      show();
    });
    button.value = label;
    tabs.append(button);
  }
  tabs.append(compare);
  panel.append(heading,tabs,content);
  show();
  return panel;
}

// Preview only. No network, account identifiers or durable vote records.
const polls = new Map();
function pollFor(entry) {
  const domain = ['terms','locations'].includes(mode) ? mode : 'characters';
  const key = domain + '/' + entry.id;
  if (!polls.has(key)) polls.set(key,{choices:new Map(),suggestions:[]});
  return polls.get(key);
}

function candidate(entry, text) {
  const poll = pollFor(entry);
  const line = node('span','candidate');
  const controls = node('span','reactions');
  line.append(node('span','spelling',text),controls);
  const refresh = () => {
    for (const button of controls.children) {
      const active = button.value === poll.choices.get(text);
      button.setAttribute('aria-pressed',String(active));
      button.querySelector('span').textContent = active ? '1' : '0';
    }
  };
  for (const [key,label] of [['up','Support'],['down','Oppose']]) {
    const button = action('',() => {
      if (poll.choices.get(text) === key) poll.choices.delete(text);
      else poll.choices.set(text,key);
      refresh();
    },key);
    button.value = key;
    button.title = label + ' ' + text + ' · Poll preview';
    button.setAttribute('aria-label',label + ' ' + text + ' for ' + entry.jp);
    button.append(icon('thumb'),node('span'));
    controls.append(button);
  }
  refresh();
  return line;
}

function community(entry, badge, row) {
  const poll = pollFor(entry);
  const box = node('section','community');
  const list = node('div','proposals');
  const form = node('form','suggestion');
  const input = node('input');
  input.required = true;
  input.maxLength = 80;
  input.placeholder = 'Suggest an English spelling…';
  input.setAttribute('aria-label','English spelling for ' + entry.jp);
  input.autocomplete = 'off';
  const add = node('button','','Add locally');
  add.type = 'submit';
  const message = node('span','feedback');
  message.setAttribute('role','status');
  form.append(input,add,message);
  box.append(node('h4','','Community suggestions'),list,form);
  function draw() {
    list.replaceChildren(...poll.suggestions.map(value => candidate(entry,value)));
    badge.textContent = poll.suggestions.length ? '+ ' + poll.suggestions.length : '+ Suggest';
  }
  form.addEventListener('submit',event => {
    event.preventDefault();
    const text = input.value.trim().replace(/\s+/g,' ');
    if (!text || /[\p{Cc}\p{Cf}]/u.test(input.value) || !/\p{Script=Latin}/u.test(text)) {
      message.textContent = 'Enter an English spelling without control characters.';
      return;
    }
    const key = value => value.normalize('NFKC').replace(/\s+/g,' ').trim();
    const all = [entry.en,...(entry.avoid || []),...poll.suggestions];
    const duplicate = all.find(value => key(value) === key(text));
    if (duplicate) {
      message.textContent = 'Already listed. Vote on the existing spelling.';
      const existing = [...row.querySelectorAll('.candidate'),...list.children]
        .find(el => el.querySelector('.spelling').textContent === duplicate);
      existing?.querySelector('button').focus();
      return;
    }
    const similar = value => normalize(value).replace(/[\s\p{P}]+/gu,'');
    const review = all.some(value => similar(text) === similar(value));
    poll.suggestions.push(text);
    draw();
    message.textContent = review ? 'Similar spelling. Review case and punctuation.' : 'Added to this preview.';
    input.value = '';
    list.lastElementChild.querySelector('button').focus();
  });
  draw();
  return box;
}

function renderEntry(entry, match) {
  const article = node('article');
  const row = node('div','row columns');
  const identity = node('div','identity');
  const initial = mode === 'story' ? portrait(entry,entry.id,'story')
    : portrait(entry,entry.reference || (entry.kind && entry.id));
  const name = node('div');
  const japanese = node('strong','',entry.jp);
  japanese.lang = 'ja';
  let meta = '#' + entry.id;
  if (entry.kind) meta = 'Unit #' + entry.id + ' · ' + skillChains(entry).size + ' skills';
  else if (entry.reference) {
    meta += ' · Unit ' + entry.reference;
    if (entry.cards.length > 1) meta += ' · +' + (entry.cards.length - 1);
  } else if (mode === 'story') {
    meta += ' · ' + (entry.subtype === 'npc_name' ? 'NPC' : entry.id === 1026 ? 'Protagonist' : 'Story');
  }
  name.append(japanese, node('small','',meta));
  if (entry.reference && match.unit.id !== entry.reference) {
    name.append(node('small','match',match.unit.en));
  }
  identity.append(initial,name);
  const toggle = node('button','expand');
  toggle.id = 'toggle-' + entry.id;
  toggle.setAttribute('aria-label','Details for ' + entry.en + ', ' + entry.jp + ', ID ' + entry.id);
  toggle.append(icon('chevron'));
  row.append(identity,field('Fan Translation','fan',entry.kind
    ? node('span','spelling',entry.en) : candidate(entry,entry.en)));
  if (entry.kind) {
    const members = node('div','member-links');
    for (const id of entry.members) {
      const c = characters.get(id);
      const link = action(c.en + ' ↗',() => seeCharacter(id,true),'member');
      link.setAttribute('aria-label','Suggest a spelling for ' + c.en + ' in Characters');
      members.append(link);
    }
    row.append(field('Suggest on character','',members));
  } else {
    const global = node('span','unknown','—');
    global.title = 'Official Global spelling unverified';
    global.setAttribute('aria-label',global.title);
    const avoid = node('span','avoid');
    for (const text of new Set(entry.avoid || [])) {
      if (text !== entry.en) avoid.append(candidate(entry,text));
    }
    if (!avoid.childElementCount) avoid.append(node('span','unknown','—'));
    row.append(field('Official Global','',global),field('Other Avoid','',avoid));
  }
  let suggest;
  if (entry.reference) {
    const count = pollFor(entry).suggestions.length;
    suggest = action(count ? '+ ' + count : '+ Suggest',() => {
      expand(true);
      panel.querySelector('.suggestion input').focus();
    },'suggest');
    suggest.setAttribute('aria-label','Suggest a spelling for ' + entry.jp);
    row.append(field('Community','',suggest));
  }
  row.append(toggle);
  article.append(row);
  let panel;
  function expand(show) {
    if (show && !panel) {
      panel = details(entry,match);
      if (suggest) panel.prepend(community(entry,suggest,row));
      article.append(panel);
      toggle.setAttribute('aria-controls',panel.id);
    }
    if (panel) panel.hidden = !show;
    toggle.setAttribute('aria-expanded',String(show));
    article.classList.toggle('open',show);
    if (show) opened.add(entry.id);
    else opened.delete(entry.id);
  }
  expand(opened.has(entry.id));
  row.addEventListener('click',event => {
    if (event.target.closest('button') && !toggle.contains(event.target)) return;
    expand(!opened.has(entry.id));
  });
  return article;
}

function render() {
  const term = normalize(query.value).replace(/^#(?=\d+$)/,'').replace(/\s/g,'');
  if (mode === 'audit') {
    audit.draw(term);
    return;
  }
  const include = filters[mode].find(([key]) => key === filter.value)[2];
  const results = [];
  const index = indexes[mode];
  for (const item of index) {
    if (!include(item.entry)) continue;
    const match = findMatch(item,term);
    if (Number.isFinite(match.rank)) results.push({entry:item.entry,match});
  }
  const compare = orders[order.value];
  results.sort((a,b) => a.match.rank - b.match.rank || compare(a.entry,b.entry) || a.entry.id - b.entry.id);
  const active = !!query.value || filter.value !== 'all';
  get('count').textContent = active ? results.length + ' of ' + index.length : '';
  get('reset').hidden = !active;
  get('empty').hidden = results.length !== 0;
  get('catalog').hidden = results.length === 0;
  get('entries').replaceChildren(...results.map(({entry,match}) => renderEntry(entry,match)));
}

function clearFilters() {
  query.value = '';
  if (mode === 'audit') {
    audit.select('all');
    query.focus();
    return;
  }
  filter.value = 'all';
  opened.clear();
  render();
  query.focus();
}

let cards = false;
const small = matchMedia('(max-width:760px)');
function layout() {
  get('catalog').classList.toggle('grid', cards || small.matches);
  get('rows').setAttribute('aria-pressed',String(!cards));
  get('cards').setAttribute('aria-pressed',String(cards));
}
get('rows').onclick = () => {cards = false; layout();};
get('cards').onclick = () => {cards = true; layout();};
small.addEventListener('change',layout);
query.addEventListener('input',render);
filter.onchange = order.onchange = render;
get('reset').onclick = get('showall').onclick = clearFilters;
const dialog = document.querySelector('dialog');
get('guide').onclick = () => dialog.showModal();
document.addEventListener('keydown', event => {
  if (dialog.open || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.key === '/' && !event.target.matches('input,select,textarea')) {
    event.preventDefault();
    query.focus();
    query.select();
  }
});
get('theme').onclick = () => {
  const dark = document.documentElement.classList.toggle('dark');
  get('theme').setAttribute('aria-label', 'Switch to ' + (dark ? 'light' : 'dark') + ' mode');
  get('theme').replaceChildren(icon(dark ? 'sun' : 'moon'));
};
for (const key of Object.keys(indexes)) get(key).onclick = () => changeMode(key);
get('audit').onclick = () => changeMode('audit');
get('total').textContent = units.size + ' units';
get('origin').textContent = 'CDN · ' + Object.keys(data.icons.unit).length + ' unit portraits · ' +
  Object.keys(data.icons.story).length + ' story portraits · ' +
  Object.keys(data.icons.skill).length + ' skill icons';
get('source').querySelector('code').textContent = data.source.slice(0,7);
get('revision').textContent = 'PriconneRe-TL · ' + data.domain + ' · ' + data.source +
  ' · Export v' + data.exportVersion + ' · ' + new Date(data.generated).toUTCString();
layout();
function openBookmark() {
  const id = Number(location.hash.match(/^#entry-(\d+)$/)?.[1]);
  if (!id) return false;
  const group = alternates.find(u => u.kind === 'group' && u.glossary === id);
  const target = group?.id || id;
  const section = Object.keys(indexes).find(key => indexes[key].some(item => item.entry.id === target));
  query.value = '#' + target;
  changeMode(section || 'audit');
  const button = get('toggle-' + target);
  if (button) {
    button.click();
    button.closest('article').scrollIntoView({block:'start'});
  }
  return true;
}
window.addEventListener('hashchange',openBookmark);
if (!openBookmark()) changeMode('characters');
