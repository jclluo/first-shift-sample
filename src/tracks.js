// 《接线》 and 《化冻》 share a four-note motif. Synthesize only the pitches we need.
function compose(thaw) {
  // 4/4, eighth-note positions within a bar. A shared D-A-E-F figure.
  const beat = 60/(thaw ? 72 : 84), notes = [];
  const rows = thaw ? [
    [38,53,57,64, '0:74 3:81 5:76 6:77'],
    [34,53,57,62, '2:72 5:69'],
    [41,52,57,60, '1:69 4:72 7:76'],
    [36,52,55,62, '0:74 4:67'],
    [38,53,57,64, '1:62 3:69 5:64 6:65'],
    [34,50,53,60, '0:69 3:72 6:74'],
    [43,53,58,62, '2:77 4:76 5:74'],
    [36,52,55,62, '1:72 6:67 7:69'],
    [41,52,57,60, '0:72 3:79 5:74 6:76'],
    [40,52,55,60, '2:72 4:67 7:64'],
    [38,53,57,60, '0:65 2:69 3:72 6:76'],
    [33,52,55,60, '1:74 4:72'],
    [34,53,57,62, '0:70 3:77 5:72 6:74'],
    [41,52,57,60, '0:76 2:77 5:81'],
    [43,50,58,65, '1:79 4:77 6:74'],
    [36,53,55,62, '0:72 5:67'],
    [38,53,57,64, '0:74 3:81 5:76 6:77'],
    [34,53,57,60, '2:72 4:69 7:65'],
    [36,52,55,62, '1:67 3:72 5:76 7:74'],
    [41,53,57,60, '0:69 2:72 4:65']
  ] : [
    [38,53,57,64, '0:62 3:69 5:64 6:65'],
    [38,53,57,60, '2:60 5:57'],
    [36,52,55,62, '1:60 3:67 5:62 6:64'],
    [43,53,57,62, '2:62 6:57'],
    [38,53,57,64, '0:62 3:69 5:64 6:65'],
    [41,52,57,60, '1:69 4:72 7:69'],
    [36,52,55,62, '0:67 3:64 6:62'],
    [43,50,53,57, '1:57 4:55'],
    [34,50,53,60, '0:58 3:65 5:60 6:62'],
    [41,52,57,60, '1:60 4:57 6:60'],
    [43,53,58,62, '0:62 2:65 3:69 6:67'],
    [36,52,55,62, '1:64 4:60'],
    [33,52,55,60, '3:57 5:64 6:67'],
    [34,50,53,57, '0:65 4:62 7:60'],
    [43,50,53,57, '1:57 3:62 6:65'],
    [33,52,55,62, '0:64 5:60'],
    [38,53,57,64, '0:62 3:69 5:64 6:65'],
    [36,52,55,62, '1:67 4:72 6:67'],
    [43,50,53,57, '0:65 3:62 5:57 7:60'],
    [38,53,57,64, '0:62']
  ];
  // Middle eight, a quieter answer and a new return to the original coda.
  const bridge = [
    [43,50,58,65,'0:67 2:69 5:70'], [40,52,55,62,'1:67 4:64'],
    [41,53,57,60,'0:65 3:60 6:69'], [36,52,55,62,'3:67 6:64'],
    [34,53,57,62,'0:65 3:69 5:70 7:74'], [33,52,55,60,'2:72 5:67'],
    [38,53,57,64,'0:69 3:65 6:64'], [38,50,57,60,'2:62'],
    [41,53,57,64,'1:57 4:60'], [36,52,55,62,'2:64 6:62'],
    [34,50,53,60,'1:65 4:62 7:60'], [43,53,58,62,'3:58'],
    [38,53,57,60,'0:57 3:62 6:65'], [41,52,57,60,'1:69 5:72'],
    [36,52,55,62,'0:67 3:64 5:60 7:62'], [33,52,57,61,'2:64 6:61']
  ];
  if (!thaw) bridge.push([34,53,57,62,'1:62 4:65'],[43,53,58,62,'1:67 4:70'],
    [36,52,55,62,'1:72 4:67 7:64'],[33,52,57,61,'0:69 5:61']);
  rows.splice(16,0,...bridge);
  rows.forEach(([root,a,b,c,phrase],i) => {
    function put(k, voice, midi, level, pan=0, offset=0) {
      notes.push({time:(8*i+k)*beat/2 + offset,voice,midi,level,pan});
    }
    const end=i===rows.length-1, part=i%4, soft=i===15||i>=24&&i<28||end;
    const line=phrase.split(' ').map(x=>x.split(':').map(Number));
    line.forEach(([k,p],j)=>{
      const v=[1,.78,.65,.86][j];
      put(k,'key',thaw && i>=16 && i<24 ? p+12 : p,(thaw ? .48:.58)*v,.19,.023 + .009*Math.sin(i*3+j));
      if(thaw && (j===0||j===3) && i%4!==3) put(k,'glass',p<71?p+12:p,.24*v,-.36,.041);
    });
    if (thaw) {
      put(0,'round',root,.8);
      put(0,'warm',a,.32,-.45,.045);
      put(0,'warm',b,.29,.4,.11);
      if(!soft) put(2,'warm',c,.19,-.18,.017);
      if(part!==3&&!end) put(5,'round',root+12,.32,-.13,.03);
      if([1,5,9,13,17].includes(i)) put(7,'glass',c+12,.13,.55);
    } else {
      put(0,'pluck',root,.89);
      if(!soft) {
        put([3,4,3,5][part],'pluck',part===2?root+12:root+7,.48,-.09,.007);
        if(part===0||part===2) put(6,'pluck',root,.58);
        if(part===1) put(7,'pluck',root+12,.33,.15);
        put(1,'wood',a,.31,-.38,.018);
        put(1,'wood',b,.23,-.17,.034);
        if(i>2 && part!==3) put(4.5,'wood',c,.19,-.38,.01);
        if(i>=8&&i<15) put(7,'key',b+12,.16,.5,.015);
        for(const k of (i<3?[2,6]:part===3?[0,2,4]:[0,2,3.5,5,6])) {
          put(k,'tick',k===2||k===6?72:63,k===2||k===6 ? .16 : .074,k%2 ? .32 : -.23,.009);
        }
      }
    }
  });
  return {notes:notes.sort((a,b)=>a.time-b.time),length:beat*4*rows.length};
}

function synth(voice, midi, rate) {
  // Each row gives frequency ratio, strength and 1/e decay in seconds.
  const [attack, duration, modes] = {
    pluck: [.004,1.25,[[1,.69,.31],[2.002,.48,.16],[3.007,.27,.102],[4.012,.10,.073],[6.027,.07,.038],[9.08,.045,.024]]],
    wood: [.005,.66,[[1,.79,.118],[2.003,.29,.081],[3.95,.17,.046],[5.39,.065,.026]]],
    key: [.009,2.7,[[1,.67,.59],[.9984,.18,.42],[2.001,.24,.28],[3.002,.11,.135],[4.011,.046,.086],[7.02,.02,.04]]],
    round: [.022,2.9,[[1,.69,.74],[2.001,.32,.46],[3.003,.14,.21],[5.01,.05,.086]]],
    warm: [.29,3.94,[[.997,.47,1.01],[1.002,.46,1.11],[1.999,.21,.79],[3.003,.09,.46],[4.002,.023,.4]]],
    glass: [.007,3.2,[[1,.63,.71],[1.003,.26,.47],[2.72,.16,.25],[4.07,.069,.18],[5.43,.019,.087]]],
    tick: [.001,.086,[[1,.48,.019],[1.71,.22,.009],[2.34,.25,.011],[4.12,.13,.005],[5.36,.12,.003]]]
  }[voice];
  const freq=440*2**((midi-69)/12), data=new Float32Array(Math.ceil(duration*rate));
  for(const [ratio,level,tau] of modes) {
    let amp=level, w=2*Math.PI*freq*ratio/rate, fall=Math.exp(-1/(tau*rate));
    for (let j=0;j<data.length;j++) {
      data[j]+=Math.sin(w*j)*amp;
      amp*=fall;
    }
  }
  for(let j=0;j<data.length;j++) {
    data[j]*=Math.min(1,j/(attack*rate))*Math.min(1,(data.length-1-j)/(.055*rate));
  }
  return data;
}

// 《夜班电车》: syncopated muted keys. 《温室来信》: slow rising broken chords.
function interlude(garden) {
  const beat = 60/(garden ? 72 : 80), notes = [];
  const harmony = {
    d:[38,53,57,64], b:[34,53,57,62], f:[41,52,57,60],
    c:[36,52,55,62], g:[43,53,58,62], a:[33,52,55,60], e:[40,52,55,60]
  };
  const bars = garden ? ['fbcd','gbcf','deaf','bgac','dfgc','bgda','fcbg','dafc','gbcf']
                      : ['aadc','fgda','bdgc','feca','ggda','fcbg','ddac','gbcf','aagd','bcda'];
  const phrases = garden ? [
    [[0,69],[4,72],[7,76]], [[2,74],[5,69]], [[1,67],[4,64],[6,62]], [[3,65]],
    [[0,70],[3,74],[6,77]], [[1,76],[5,72]], [[2,69],[6,67]], [[0,65],[5,60]]
  ] : [
    [[0,57],[3,60],[4.5,64]], [[2,67],[5,64],[7,60]], [[1,62],[4,65]], [[3,64],[6,60]],
    [[0,65],[2.5,69],[5,72]], [[1,70],[4.5,67]], [[0,69],[3,65],[5,62]], [[2,60],[6,57]]
  ];
  const form = bars.join('');
  [...form].forEach((ch,i)=>{
    const [root,a,b,c] = harmony[ch], end = i===form.length-1, section=Math.floor(i/8);
    const put = (k,voice,midi,level,pan=0)=>notes.push({time:(i*4+k/2)*beat,voice,midi,level,pan});
    put(0,'round',root,garden?.65:.76);
    if (garden) {
      put(0,'warm',a,.32,-.28);
      put(.25,'warm',b,.24,.38);
      if (!end) [c,b,a].forEach((m,j)=>put([1,3.5,6][j],'key',m,.24-.04*j,.35-.3*j));
      if (section===2 || i%4===2) put(4,'glass',c+12,.145,.38);
    } else if (!end) {
      put(3,'wood',b,.42,-.4); put(3.08,'wood',c,.31,.25);
      if (i%4!==3) put(5,'pluck',root+12,.39,.12);
      if (section!==2) for(const k of [1,3.5,6]) put(k,'tick',k===6?60:55,.095,k===1?.3:-.3);
      if (section===3) put(1,'warm',a,.23,-.38);
    }
    const line=end ? [[0,garden?65:57]] : phrases[(i+section*3)%8];
    line.forEach(([k,m],j)=>{
      const up = garden ? section===2?-12:0 : section===1||section===3?12:0;
      put(k+.035,garden && section!==2?'glass':'key',m+up,(garden?.31:.48)*(1-j*.15),-.16);
      if (!end && section===3 && !j) put(6.5,'wood',b+12,.16,.46);
    });
  });
  return {notes:notes.sort((a,b)=>a.time-b.time),length:beat*4*form.length};
}
export const trackNames = ['接线','化冻','夜班电车','温室来信'];
export const scores = [compose(false),compose(true),interlude(false),interlude(true)];

// Each AudioContext owns a small sample cache. The original room and its dry
// signal both pass through the same final gain, so the fade also stops echoes.
export function createShiftScore(ctx, out, tone, wet, thawSeconds) {
  const samples = new Map(), bus = ctx.createGain(), send = ctx.createGain();
  send.gain.value = 0.22;
  send.connect(wet);
  // Crossing the frost line changes only the final mix, never the transport.
  const zone = ctx.createGain();
  bus.connect(zone);
  zone.connect(out);
  tone.connect(bus);
  let frozen = false, request, unlocked = false;
  const order = [0,2,3,1];
  let previous, world, scene = '', next = 0, start = 0, pos = 0, active, deadline = 0;

  function fade(value, seconds, g = bus.gain) {
    const t = ctx.currentTime;
    const current = g.value;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
    else g.cancelScheduledValues?.(t);
    g.setValueAtTime(current, t);
    g.linearRampToValueAtTime(value, t + seconds);
  }

  function play(note, at) {
    const key = note.voice + note.midi;
    if (!samples.has(key)) {
      const rate = 22050, wave = synth(note.voice, note.midi, rate);
      const sample = ctx.createBuffer(1, wave.length, rate);
      sample.getChannelData(0).set(wave);
      samples.set(key, sample);
    }
    const source = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    source.buffer = samples.get(key);
    gain.gain.value = 0.32 * note.level;
    pan.pan.value = note.pan;
    source.connect(gain);
    gain.connect(pan);
    pan.connect(tone);
    pan.connect(send);
    source.onended = () => { source.disconnect(); gain.disconnect(); pan.disconnect(); };
    source.start(at);
  }

  function tick(st) {
    const t = ctx.currentTime, claims = st.claims ?? 0;
    const menu = st.mode === 'title' || st.mode === 'end';
    const changed = world !== st.world;
    const gained = !changed && previous != null && claims > previous && !st.halt;
    if (changed || menu) {
      next = 0;
      active = null;
      if (changed) { scene = ''; unlocked = claims > 0; }
    }
    world = st.world;
    previous = menu ? undefined : claims;
    const quiet = st.silent || ['ride','dive','down'].includes(st.mode);
    const frost = !menu && !quiet && (st.claimed === false || ['frozen','hold'].includes(st.mode));
    if (!quiet && frost !== frozen) {
      frozen = frost;
      fade(frozen ? 0 : 1, frozen ? 4 : 2.5, zone.gain);
    }
    if (quiet) {
      if (scene !== 'quiet') fade(0, 0.46);
      active = null;
      return scene = 'quiet';
    }
    if (menu) {
      if (scene !== st.mode) fade(1, 0.6);
      return scene = st.mode;
    }
    if (gained) {
      fade(1, 0.12);
      if (!unlocked) next = order.indexOf(1);
      unlocked = true;
      active = null;
      deadline = t + thawSeconds;
      return scene = 'thaw';
    }
    if (st.request && request !== st.request && scores[st.request.track]) {
      request = st.request;
      next = order.indexOf(request.track);
      scene = 'home'; active = null; deadline = t;
    }
    if (scene === 'thaw' && t < deadline) return scene;
    if (scene !== 'home') {
      if (scene !== 'thaw') {
        deadline = scene === '' ? t : t + 3;
        if (scene !== 'quiet') fade(0, 0.46);
      }
      scene = 'home';
    }
    if (t < deadline) return scene;
    if (active && t >= start + active.length) {
      active = null;
      deadline = t + 20 + Math.random()*25;
      return scene;
    }
    if (!active) {
      active = scores[order[next]];
      next = (next + 1) % (unlocked ? 4 : 3);
      pos = 0;
      start = t + 0.025;
      fade(1, 1.5);
    }
    // Schedule a short lookahead. Skip notes missed while the tab was asleep.
    while (pos < active.notes.length && start + active.notes[pos].time <= t + 0.12) {
      const note = active.notes[pos++], at = start + note.time;
      if (at >= t - 0.04) play(note, Math.max(t, at));
    }
    return scene;
  }
  return tick;
}
