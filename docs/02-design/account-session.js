(() => {
  'use strict';

  const key = 'elton-decor:demo-account';
  const defaultPhoto = 'assets/customer-avatar.webp';

  window.demoAccount = {
    read() {
      try {
        const session = JSON.parse(sessionStorage.getItem(key));
        return session && typeof session.phone === 'string' ? session : null;
      } catch {
        return null;
      }
    },
    save(session) {
      try {
        sessionStorage.setItem(key, JSON.stringify(session));
      } catch {
        return false;
      }
      syncAccountHeader(session);
      return true;
    },
    clear() {
      sessionStorage.removeItem(key);
    },
    photoSource(session) {
      return typeof session?.photo === 'string' && session.photo.startsWith('data:image/jpeg;base64,')
        ? session.photo
        : defaultPhoto;
    },
  };

  const signIn = document.querySelector('[data-account-entry]');
  const register = document.querySelector('[data-account-register]');
  const avatar = document.querySelector('[data-account-avatar]');
  if (!signIn || !register || !avatar) return;

  function syncAccountHeader(session) {
    if (!signIn || !register || !avatar) return;
    const signedIn = Boolean(session);
    signIn.hidden = signedIn;
    register.hidden = signedIn;
    avatar.hidden = !signedIn;
    const photo = window.demoAccount.photoSource(session);
    const image = avatar.querySelector('img');
    if (image.getAttribute('src') !== photo) image.src = photo;
  }

  syncAccountHeader(window.demoAccount.read());
  window.addEventListener('pageshow', () => syncAccountHeader(window.demoAccount.read()));
})();
