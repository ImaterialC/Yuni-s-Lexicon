'use strict';

function createAudit(source) {
  const titles = {
    all:'All records', calls:'Calls to Yuuki', characters:'Characters', nicknames:'Nicknames',
    guilds:'Guilds', locations:'Locations', terms:'Terms', variants:'Variants',
    units:'Unit links', rules:'Translation rules', honorifics:'Honorifics', manifest:'Manifest'
  };
  const byId = new Map();
  const records = [];
  const calls = [];
  const words = key => key.replaceAll('_',' ').replace(/^./,c => c.toUpperCase());
  const isCall = r => r.subtype === 'protagonist_nickname' || r.entity_id === 1026;
  const compact = text => normalize(text).replace(/\s/g,'');
  function add(file, path, value, title, subtitle, description) {
    const record = {file,path,value,title,subtitle,description};
    record.search = compact([file,path,title,subtitle,description,JSON.stringify(value)].join(' '));
    records.push(record);
    return record;
  }
  for (const file of Object.keys(source.manifest.files)) {
    const contents = source[file];
    if (Array.isArray(contents)) {
      for (const r of contents) {
        const desc = r.voice?.calls_yuuki || r.speaker_hint || r.notes || r.subtype || r.category;
        const record = add(file,'#' + r.id,r,r.en,r.jp,desc);
        byId.set(r.id,record);
        if ((file === 'characters' && r.voice?.calls_yuuki) || (file === 'nicknames' && isCall(r))) {
          calls.push(record);
        }
      }
    } else if (file === 'units') {
      for (const [group,mapping] of Object.entries(contents)) {
        for (const [uid,value] of Object.entries(mapping)) {
          const id = value.entry_id ?? value;
          const owner = source.characters.find(c => c.id === id);
          add(file,group + '.' + uid,value,'Unit ' + uid,words(group),
            [value.display_en || owner?.en,owner?.jp,'#' + id].filter(Boolean).join(' · '));
        }
      }
    } else {
      for (const [key,value] of Object.entries(contents)) {
        add(file,key,value,words(key),'',typeof value === 'string' ? value :
          Array.isArray(value) ? value.length + ' items' : Object.keys(value).map(words).join(' · '));
      }
    }
  }
  add('manifest','schema_version · files',source.manifest,'Glossary v' + source.manifest.schema_version,
    '','Source file index');

  // Preserve exact keys, array order, empty values, booleans and nested policy objects.
  function fields(value) {
    if (value === null || typeof value !== 'object' || !Object.keys(value).length) {
      const text = typeof value === 'string' && value.length ? value : JSON.stringify(value);
      return node('span','audit-value',text);
    }
    if (Array.isArray(value)) {
      const list = node('ol','audit-list');
      for (const child of value) {
        const item = node('li');
        item.append(fields(child));
        list.append(item);
      }
      return list;
    }
    const details = node('dl','audit-fields');
    for (const [key,child] of Object.entries(value)) {
      const dd = node('dd');
      dd.append(fields(child));
      details.append(node('dt','',key),dd);
    }
    return details;
  }

  function highlights(r) {
    const box = node('dl','guidance');
    const v = r.voice || {};
    const appearances = r.subtype === 'npc_name' && r.notes?.startsWith('Appears in: ');
    for (const [key,value] of [
      ['Calls Yuuki',v.calls_yuuki],['Speaker hint',r.speaker_hint],['Target hint',r.target_hint],
      ['Translation guidance',v.tl_guidance],
      appearances ? ['Appears in',r.notes.slice('Appears in: '.length)] : ['Notes',r.notes],
      ['Tone',v.tone],
      ['First person',v.first_person_jp],['Speech markers',v.speech_markers_jp],
      ['Self-reference',r.self_ref_style],['Pronoun',r.pronoun],['Mode',r.mode],
      ['Enforcement',r.enforce],['Source',r.provenance]
    ]) {
      if (!value || (Array.isArray(value) && !value.length)) continue;
      const item = node('div');
      const content = node('dd');
      if (Array.isArray(value)) content.textContent = value.join(' · ');
      else content.append(fields(value));
      item.append(node('dt','',key),content);
      if (['Translation guidance','Notes','Appears in','Tone','Speech markers'].includes(key)) item.className = 'wide';
      box.append(item);
    }
    return box;
  }

  function disclosure(label, value) {
    const box = node('details','raw');
    box.append(node('summary','',label));
    box.addEventListener('toggle',() => {
      if (box.open && box.childElementCount === 1) box.append(fields(value));
    });
    return box;
  }

  function entry(id) {
    const record = byId.get(id);
    const box = node('section','audit-detail');
    const r = record.value;
    box.append(highlights(r));
    for (const alias of source.characters.filter(x => x.entity_id === id)) {
      box.append(disclosure(((alias.subtype?.startsWith('real_world_') || [1178,1179].includes(alias.id))
        ? 'Real Name #' : 'Alias #') + alias.id + ' · ' + alias.jp + ' · ' + alias.en,alias));
    }
    for (const nickname of source.nicknames.filter(x => x.entity_id === id)) {
      const label = ['Nickname #' + nickname.id,nickname.jp,nickname.en,nickname.speaker_hint]
        .filter(Boolean).join(' · ');
      box.append(disclosure(label,nickname));
    }
    box.append(disclosure('All fields · ' + record.file + '.json ' + record.path,r));
    return box;
  }

  let selected = 'all';
  const groups = {all:records,calls};
  for (const key of Object.keys(titles)) {
    if (!groups[key]) groups[key] = records.filter(r => r.file === key);
    const button = action(titles[key],() => select(key));
    button.value = key;
    button.append(node('span','',groups[key].length));
    get('domains').append(button);
  }
  function select(key) {
    selected = key;
    for (const button of get('domains').children) {
      button.setAttribute('aria-pressed',String(button.value === key));
    }
    get('source').href = baseUrl + (groups[key] === records || key === 'calls' ? 'manifest' : key) + '.json';
    render();
  }

  function recordRow(record) {
    const {file,path,value,title,subtitle,description} = record;
    const box = node('details','audit-row');
    const summary = node('summary');
    const name = node('span','record-name');
    name.append(node('b','',title));
    if (subtitle) name.append(node('span','',subtitle));
    const preview = selected === 'calls' && file === 'nicknames'
      ? value.speaker_hint || 'No speaker hint' : description;
    summary.append(name,node('span','excerpt',preview),node('small','',file + ' ' + path),icon('chevron'));
    box.append(summary);
    box.addEventListener('toggle',() => {
      if (!box.open || box.childElementCount > 1) return;
      const body = node('div','audit-body');
      const link = node('a','',file + '.json · ' + path);
      link.href = baseUrl + file + '.json';
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(icon('link'));
      const links = node('div','record-links');
      links.append(link);
      if (file === 'characters' || file === 'nicknames') {
        for (const id of value.members || [value.entity_id ?? value.id]) {
          if (characters.has(id)) {
            links.append(action(characters.get(id).en + ' ↗',() => seeCharacter(id),'member'));
          }
        }
      }
      body.append(links);
      if (file === 'characters' || file === 'nicknames') {
        body.append(highlights(value),disclosure('All source fields',value));
      } else body.append(fields(value));
      box.append(body);
    });
    return box;
  }

  function draw(term) {
    get('catalog').hidden = true;
    get('entries').replaceChildren();
    get('empty').hidden = true;
    const list = groups[selected];
    const found = term ? list.filter(record => record.search.includes(term)) : list;
    const count = found.length + ' of ' + list.length;
    get('count').textContent = count;
    get('reset').hidden = !query.value && selected === 'all';
    const hints = {
      all:'Nine glossary files and their manifest. Open a record to inspect its source fields.',
      calls:'Voice guidance by character, followed by nickname entries for Yuuki and their speaker hints.',
      characters:'Includes aliases, real names, NPCs and groups as individual glossary records.',
      units:'Each row is one reference or exception in units.json.',
      locations:'All locations defined in locations.json at this revision.',
      terms:'All terms defined in terms.json at this revision.'
    };
    get('auditHeading').replaceChildren(node('h2','',titles[selected] + ' · ' + count),
      node('p','',hints[selected] || selected + '.json · ' + data.source.slice(0,7)));
    get('auditRows').replaceChildren(...(found.length ? found.map(recordRow) :
      [node('p','no-records','No matching records. Clear filters or search all records.')]));
  }
  function searchText(id) {
    const r = byId.get(id)?.value;
    return [r?.notes,...Object.values(r?.voice || {})].filter(Boolean).join(' ');
  }
  return {entry,select,draw,searchText};
}
