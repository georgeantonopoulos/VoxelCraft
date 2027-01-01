// The valley moves only for those who like it to, and only where data is not dear; the picture is there for everybody.
const dawn = document.getElementById('dawn'), still = matchMedia('(prefers-reduced-motion: reduce)');
const live = () => {
  if (still.matches || navigator.connection?.saveData) { dawn.pause(); dawn.classList.remove('on'); return; }
  if (!dawn.src) dawn.src = 'media/dawn.mp4';
  dawn.play().then(() => dawn.classList.add('on'), () => {});
};
dawn.addEventListener('loadeddata', () => { if (!still.matches) dawn.classList.add('on'); });
still.addEventListener('change', live);
// Out of sight it rests.
new IntersectionObserver(([e]) => (e.isIntersecting ? live() : dawn.pause())).observe(dawn);

const film = document.getElementById('film'), trailer = document.getElementById('trailer');
document.getElementById('watch').addEventListener('click', () => {
  if (!trailer.src) trailer.src = 'media/trailer.mp4';
  film.showModal();
  dawn.pause();
  trailer.play().catch(() => {});
});
film.addEventListener('close', () => { trailer.pause(); live(); });
// Safari does not know `closedby`: a click beside the film closes it there too.
film.addEventListener('click', (e) => { if (e.target === film) film.close(); });
