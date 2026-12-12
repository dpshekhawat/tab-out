/**
 * Pre-paint theme initializer — keeps dark mode default with zero flash.
 * Loaded synchronously in <head> before style.css.
 */
(function () {
  try {
    if (localStorage.getItem('tab-out-theme') === 'light') {
      document.documentElement.dataset.theme = 'light';
    } else {
      delete document.documentElement.dataset.theme;
    }
  } catch {
    delete document.documentElement.dataset.theme;
  }
})();
