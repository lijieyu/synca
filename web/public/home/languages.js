const languageMenu = document.querySelector('.languages details');

function closeLanguageMenuOutside(event) {
  if (languageMenu.open && !languageMenu.contains(event.target)) {
    languageMenu.open = false;
  }
}

document.addEventListener('click', closeLanguageMenuOutside);
document.addEventListener('focusin', closeLanguageMenuOutside);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && languageMenu.open) {
    languageMenu.open = false;
    languageMenu.querySelector('summary').focus();
  }
});
window.addEventListener('pagehide', () => { languageMenu.open = false; });
