// Aparición al hacer scroll
const seen = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); }
}), { rootMargin: '0px 0px -8% 0px' });
document.querySelectorAll('.reveal').forEach(el => seen.observe(el));

// Barra de avance
const bar = document.querySelector('.progress');
addEventListener('scroll', () => {
  const max = document.documentElement.scrollHeight - innerHeight;
  bar.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
}, { passive: true });

// Color de página y tipografía
const paper = document.querySelector('.paper');
document.querySelectorAll('[data-set]').forEach(b => b.addEventListener('click', () => {
  paper.dataset[b.dataset.set] = b.dataset.v;
  b.parentElement.querySelectorAll('button').forEach(o => o.setAttribute('aria-pressed', o === b));
}));
