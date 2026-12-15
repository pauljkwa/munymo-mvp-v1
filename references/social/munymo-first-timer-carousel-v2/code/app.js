
(() => {
  const pages = [...document.querySelectorAll('.page')];
  const stage = document.getElementById('stage');
  const counter = document.getElementById('counter');
  const dotsBox = document.getElementById('dots');
  const playBtn = document.getElementById('play');
  const autoplay = document.getElementById('autoplay');
  const prevBtn = document.getElementById('prev');
  const nextBtn = document.getElementById('next');
  let index = 0;

  pages.forEach((page, i) => {
    const dot = document.createElement('button');
    dot.className = 'dot';
    dot.type = 'button';
    dot.setAttribute('aria-label', `Go to page ${i + 1}`);
    dot.addEventListener('click', () => show(i));
    dotsBox.appendChild(dot);
  });

  function fit() {
    const bar = document.querySelector('.app-bar').getBoundingClientRect().height;
    const controls = document.querySelector('.controls').getBoundingClientRect().height;
    const availableW = Math.max(280, window.innerWidth - 48);
    const availableH = Math.max(360, window.innerHeight - bar - controls - 34);
    stage.style.setProperty('--scale', Math.min(availableW / 1080, availableH / 1350));
  }

  function replay() {
    const page = pages[index];
    page.classList.remove('animate');
    void page.offsetWidth;
    page.classList.add('animate');
    playBtn.textContent = 'Replay annotations';
  }

  function show(next, animate = false) {
    index = (next + pages.length) % pages.length;
    pages.forEach((page, i) => {
      page.classList.toggle('active', i === index);
      page.classList.remove('animate');
      page.setAttribute('aria-hidden', i === index ? 'false' : 'true');
    });
    [...dotsBox.children].forEach((dot, i) => dot.classList.toggle('active', i === index));
    counter.textContent = `${String(index + 1).padStart(2, '0')} / ${String(pages.length).padStart(2, '0')}`;
    playBtn.textContent = 'Play annotations';
    if (animate || autoplay.checked) replay();
  }

  playBtn.addEventListener('click', replay);
  prevBtn.addEventListener('click', () => show(index - 1));
  nextBtn.addEventListener('click', () => show(index + 1));
  autoplay.addEventListener('change', () => { if (autoplay.checked) replay(); });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(index - 1);
    if (e.key === 'ArrowRight') show(index + 1);
    if (e.key === ' ') { e.preventDefault(); replay(); }
  });

  let startX = null;
  stage.addEventListener('pointerdown', (e) => { startX = e.clientX; });
  stage.addEventListener('pointerup', (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    startX = null;
    if (Math.abs(dx) > 50) show(index + (dx < 0 ? 1 : -1));
  });
  stage.addEventListener('pointercancel', () => { startX = null; });

  window.addEventListener('resize', fit);
  fit();
  show(0);
})();
