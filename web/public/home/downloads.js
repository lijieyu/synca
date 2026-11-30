// Native disclosure remains usable even when JavaScript is unavailable.
const downloadMenus = [...document.querySelectorAll('.windows-download')];
for (const menu of downloadMenus) {
  menu.querySelector('summary').addEventListener('click', () => {
    for (const other of downloadMenus) if (other !== menu) other.open = false;
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.open) {
      event.preventDefault();
      menu.open = false;
      menu.querySelector('summary').focus({ preventScroll: true });
    }
  });
  menu.addEventListener('focusout', event => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
  });
}
document.addEventListener('click', event => {
  for (const menu of downloadMenus) if (!menu.contains(event.target)) menu.open = false;
});
