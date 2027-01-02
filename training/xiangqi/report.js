// Shows the numbers under the pointer in the charts of a training report (report.py).
for (const plot of document.querySelectorAll('.plot')) {
  const { steps, x, lines } = JSON.parse(plot.dataset.chart);
  const svg = plot.querySelector('svg');
  const cross = plot.querySelector('.cross');
  const tip = plot.querySelector('.tip');

  const show = ({ clientX }) => {
    const box = svg.getBoundingClientRect();
    const scale = box.width / svg.viewBox.baseVal.width;
    const at = (clientX - box.left) / scale;
    let i = 0;
    x.forEach((place, j) => {
      if (Math.abs(place - at) < Math.abs(x[i] - at)) i = j;
    });
    cross.setAttribute('x1', x[i]);
    cross.setAttribute('x2', x[i]);
    cross.style.visibility = 'visible';
    const rows = lines.map(([name, color, ...values]) => {
      const row = document.createElement('div');
      const key = document.createElement('i');
      const value = document.createElement('b');
      key.className = color;
      value.textContent = values[i];
      row.append(key, value, ` ${name}`);
      return row;
    });
    tip.replaceChildren(`Step ${steps[i].toLocaleString('en')}`, ...rows);
    tip.hidden = false;
    // Next to the line, on the side with more room.
    const left = x[i] * scale;
    const beside = left > box.width / 2 ? left - tip.offsetWidth - 10 : left + 10;
    tip.style.left = `${Math.max(0, Math.min(box.width - tip.offsetWidth, beside))}px`;
  };
  plot.addEventListener('pointermove', show);
  plot.addEventListener('pointerdown', show);
  plot.addEventListener('pointerleave', () => {
    tip.hidden = true;
    cross.style.visibility = 'hidden';
  });
}

// In an experiment's report: the arm that the address names is open, the others closed, and its
// row in the table marked. Without this, each arm's details open with a tap all the same.
const arms = [...document.querySelectorAll('details.arm')];
const pick = (id) => {
  if (!arms.some((arm) => arm.id === id)) return;
  for (const arm of arms) arm.open = arm.id === id;
  for (const row of document.querySelectorAll('tr[data-arm]')) {
    row.classList.toggle('picked', row.dataset.arm === id);
  }
};
const fromAddress = () => pick(decodeURIComponent(window.location.hash.slice(1)));
window.addEventListener('hashchange', fromAddress);
for (const arm of arms) {
  arm.addEventListener('toggle', () => {
    if (!arm.open || window.location.hash === `#${arm.id}`) return;
    window.history.replaceState(null, '', `#${arm.id}`);
    pick(arm.id);
  });
}
pick(arms.find((arm) => arm.open)?.id);
fromAddress();
