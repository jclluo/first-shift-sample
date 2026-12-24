import { sound, cinemaBus } from './audio.js';

const sources = ['first-shift-pv.mp4', 'first-shift-pv-h264.mp4'];
function preferred(video) {
  return video.canPlayType && !video.canPlayType('video/mp4; codecs="av01.0.05M.10, opus"') ? 1 : 0;
}
let prepared;
export function preloadTrailer() {
  if (prepared) return;
  prepared = document.createElement('video');
  prepared.preload = 'auto';
  prepared.src = sources[preferred(prepared)];
}
export function trailerElement() {
  const video = prepared || document.createElement('video');
  prepared = null;
  return video;
}

// Every attempt owns its callbacks. A rejected play() from an old source must
// never close the next one. Only visible, stalled playback spends the timeout.
export function startTrailer(video, finished) {
  const first = preferred(video);
  const order = [sources[first],sources[1-first]];
  let active = true, attempt = -1, last = 0, timer;
  const hidden = () => globalThis.document?.hidden;
  function watch() {
    clearTimeout(timer);
    if (active && !hidden()) timer = setTimeout(fail, last > 0 ? 15000 : 45000);
  }
  function fail() {
    if (!active) return;
    if (attempt + 1 < sources.length) load(attempt + 1);
    else finished();
  }
  function play() {
    if (!active || hidden() || video.ended) return;
    const id = attempt;
    video.play().catch(error => {
      if (!active || attempt !== id || hidden() || error?.name === 'AbortError') return;
      if (error?.name === 'NotAllowedError' && !video.muted) { video.muted = true; play(); }
      else fail();
    });
  }
  function visibility() {
    watch();
    if (hidden()) video.pause();
    else play();
  }
  function load(id) {
    attempt = id;
    const resumeAt = last;
    last = 0;
    video.onloadedmetadata = () => {
      if (active && attempt === id && resumeAt > 0 && resumeAt < video.duration) video.currentTime = resumeAt;
    };
    video.onended = () => { if (active && attempt === id) finished(); };
    video.onerror = () => { if (active && attempt === id && video.error) fail(); };
    video.onpause = () => { if (active && video.paused && !video.ended && !video.error) play(); };
    video.ontimeupdate = () => {
      if (!active || attempt !== id || video.currentTime <= last) return;
      if (video.videoWidth === 0 && video.readyState >= 2) { fail(); return; }
      last = video.currentTime;
      watch();
    };
    if (video.getAttribute?.('src') !== order[id] || video.error) video.src = order[id];
    watch();
    play();
  }
  cinemaBus(false);
  video.playsInline = true;
  video.disablePictureInPicture = true;
  video.muted = sound.muted;
  video.volume = .78;
  globalThis.document?.addEventListener('visibilitychange', visibility);
  load(0);
  return () => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    globalThis.document?.removeEventListener('visibilitychange', visibility);
    video.onloadedmetadata = video.onended = video.onerror = video.ontimeupdate = video.onpause = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
    cinemaBus(true);
  };
}
export function docket(data,stamp) {
 return '<article class="packet"><header>市政热网调度室　 /　 山谷扇区 <span>SFT—4016　　存根 01</span></header>'+
 '<h2>早班交接批注 · 第 4,016 天</h2><div class="results">'+[['解冻区域',data.sectors+' / 4'],['回收机芯',data.cores+' 枚'],['本班耗时',stamp]].map(([a,b])=>'<section>'+a+'<strong>'+b+'</strong></section>').join('')+'</div>'+
 '<p>这一片暖过来了。但气象站还没修好，冬管局的工单还有 2,317 张。春天已经在门外了——下个班次，往城里走。</p>'+
 '<div class="chop">交接完毕</div><small>正式版规划　 /　 广域建造与警戒防卫 · 凌汛湾空运网 · 1–4 人协作 · 破冰移动工厂列车<br>以上为后续内容预览，本次出勤可在山谷继续自由建厂。</small></article>'+
 '<nav><button data-act="close" class="pri">继续自由建厂</button><button data-act="replay">重看片尾</button><button data-act="log">复制试玩记录 · 反馈</button><button data-act="menu">回到开场</button></nav>'
}
