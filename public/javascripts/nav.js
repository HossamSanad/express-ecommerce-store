// Opens and closes the navbar menu on small screens.
// Bootstrap's own script needs jQuery; this is all the page uses of it.
document.querySelectorAll('[data-toggle-target]').forEach(function (button) {
  button.addEventListener('click', function () {
    var menu = document.getElementById(button.getAttribute('data-toggle-target'));
    var open = menu.classList.toggle('show');
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
});
